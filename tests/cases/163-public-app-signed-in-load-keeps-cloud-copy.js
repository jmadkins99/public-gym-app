// What this test covers
// ----------------------
// Ticket #15: two ways a signed-in client's cloud copy could end up
// overwritten or deleted.
//
// A. A failed device copy. When a signed-in load reads the cloud copy but the
// device refuses the copy (a full phone), the app still gets the cloud's
// sessions, and later saves never throw because of the device. Driven at the
// repo seam (createFirestoreRepo) through the shared fake `firebase`, on a
// cloud holding sessions A, B and C and a device that only had an older
// version of A (same id, other weight), with every device write of the
// history refused for the whole run:
//   1. The load returns A, B and C as the cloud holds them, contents and all,
//      not the device's older A.
//   2. A later save of A, B, C and a new D throws nothing, uploads only D and
//      sends no cloud delete for B or C (the device never held them).
//
// B. Cloud workouts with no setup marker. The whole app runs signed in (its
// repo swapped for the Firestore repo on the fake cloud before the app
// mounts), the cloud holds two workouts and no settings/setupCompleted doc:
//   3. The setup wizard runs.
//   4. Once the wizard finishes, History shows the two cloud workouts.
//   5. Logging a session afterwards sends no cloud delete.
//
// To verify this test is real:
//   - In createFirestoreRepo's loadAll, return `local.workoutHistory` in place
//     of `history` and 1 and 2 go red.
//   - In createFirestoreRepo's loadAll, replace each cloud session with the
//     device copy of the same id (`history.map(w => local.workoutHistory.find(
//     l => l.entryId === w.entryId) || w)`) and 1 goes red on A's contents.
//   - In js/utils.js, drop the try/catch in `storage.setItem` and 1 goes red
//     (the load falls back to the device copy).
//   - In App.jsx's log handler (where `isExercisePRInWorkout` is called), drop
//     the `window.repo.saveHistory(updatedHistory)` and B's wait for the
//     logged session to reach the cloud times out. The load's own writes
//     don't count: only a workout doc written after the log does.
//   - In App.jsx, drop the `setWorkoutHistory(savedHistory)` in the wizard
//     branch of the load and 4 and 5 go red.

// Ian's program opens on the weekday's Day, and Frontal Plane Pulldowns is on
// Posterior (Tue/Thu/Sat/Sun). Pinned so the case does not depend on the day.
const TUESDAY = '2026-12-08T12:00:00-07:00';

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitFor, waitForApp } = require('../lib/browser');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { workoutEntry } = require('../lib/state');
const { installFakeFirestore } = require('../lib/fakeFirestore');
const { installQuota } = require('../lib/quota');
const { setNow } = require('web-test-kit/lib/clock');
const { bottomNav, historyPress, HISTORY_ACTIVE, ACTIVE, setWeightAndOpen, logCard } = require('../lib/deck');

const W = 'publicUsers/u/workouts/';
const session = (id, date, name, weight) => ({
    ...workoutEntry({ date, day: 1,
        exercises: [{ id: 'ex-' + id, name: name || 'Frontal Plane Pulldowns', weight: weight || '160', reps: '6' }] }),
    entryId: id,
});
const A = session('w-a', '2026-11-20T16:00:00.000Z');
// The device's older copy of A: same id, other weight.
const A_OLD = session('w-a', '2026-11-20T16:00:00.000Z', null, '100');
const B = session('w-b', '2026-11-22T16:00:00.000Z');
const C = session('w-c', '2026-11-24T16:00:00.000Z');
const D = session('w-d', '2026-11-26T16:00:00.000Z');

// Runs in the page. The device copy of the history is refused for the whole run.
const FAILED_COPY_PROBE = async ({ cloud, device, save }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    cloud.forEach((w) => fake.stored.set('publicUsers/u/workouts/' + w.entryId, w));
    storage.setItem('gymWorkoutHistory', JSON.stringify(device));

    const allowWrites = refuseHistoryWrites();
    try {
        const repo = createFirestoreRepo({ uid: 'u', email: 'client@example.com' });
        const loaded = await repo.loadAll();
        const before = fake.calls.length;
        let threw = null;
        try {
            repo.saveHistory(save.map((w) => ({ ...w })));
        } catch (e) {
            threw = String(e && e.message);
        }
        return {
            shown: (loaded.workoutHistory || []).slice().sort((x, y) => (x.entryId < y.entryId ? -1 : 1)),
            threw,
            writes: fake.calls.slice(before)
                .filter((c) => c.op === 'set' || c.op === 'delete')
                .map((c) => c.op + ' ' + c.path).sort(),
        };
    } finally {
        allowWrites();
    }
};

// Runs before the app's scripts on every document. When storageRepo.js
// assigns window.repoReady, swap in a Firestore repo on a fake cloud that
// holds `cloud` and no settings docs.
const SIGNED_IN_HOOK = (cloud) => {
    let ready;
    Object.defineProperty(window, 'repoReady', {
        configurable: true,
        get: () => ready,
        set: (original) => {
            ready = original.then(() => {
                const fake = makeFakeFirestore();
                cloud.forEach((w) => fake.stored.set('publicUsers/u/workouts/' + w.entryId, w));
                window.__fake = fake;
                window.firebase = fake.firebase;
                window.repo = createFirestoreRepo({ uid: 'u', email: 'client@example.com' });
                return window.repo;
            });
        },
    });
};

const typeInto = (page, selector, value) => page.evaluate((sel, v) => {
    const input = document.querySelector(sel);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}, selector, value);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        // A. A failed device copy.
        const pageA = await browser.newPage();
        const errorsA = attachConsole(pageA);
        await installFakeFirestore(pageA);
        await installQuota(pageA);
        await pageA.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(pageA, 'the storage repo to be ready',
            () => typeof createFirestoreRepo === 'function' && !!window.repo);
        const failed = await pageA.evaluate(FAILED_COPY_PROBE, {
            cloud: [A, B, C], device: [A_OLD], save: [A, B, C, D],
        });
        eq(failed.shown, [A, B, C],
            '1. a failed device copy still shows every cloud session as the cloud holds it');
        eq(failed.threw, null, '2. a save while the device refuses writes does not throw');
        eq(failed.writes, ['set ' + W + 'w-d'],
            '2. the save uploads only D and deletes no cloud session');
        eq(errorsA, [], 'no console errors in A');
        await pageA.close();

        // B. Cloud workouts, no setup marker.
        const cloud = [
            session('w-x', '2026-11-20T16:00:00.000Z', 'Cloud Only Press'),
            session('w-y', '2026-11-22T16:00:00.000Z', 'Cloud Only Press'),
        ];
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844 });
        const errors = attachConsole(page);
        await setNow(page, TUESDAY);
        await installFakeFirestore(page);
        await page.evaluateOnNewDocument(SIGNED_IN_HOOK, cloud);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        await waitFor(page, '3. the setup wizard to render',
            () => Array.from(document.querySelectorAll('button'))
                .some((b) => /have a coach/i.test(b.textContent)));
        await page.evaluate(() => {
            Array.from(document.querySelectorAll('button'))
                .find((b) => /have a coach/i.test(b.textContent)).click();
        });
        await waitFor(page, 'the coach-code input to appear',
            () => !!document.querySelector('input[type="text"]'));
        await typeInto(page, 'input[type="text"]', 'D2O0O1M7');
        await page.evaluate(() => {
            Array.from(document.querySelectorAll('button'))
                .find((b) => !b.disabled && /load|submit|continue|start|next/i.test(b.textContent)).click();
        });
        await waitForApp(page, 20000);

        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });
        // History is one card per date: read the newest, then step back one.
        const readCard = () => page.evaluate((sel) => document.querySelector(sel).textContent, HISTORY_ACTIVE);
        const newest = await readCard();
        ok(/November 22/.test(newest) && /Cloud Only Press/.test(newest),
            `4. History shows the newer cloud workout once the wizard finishes (got "${newest}")`);
        // The date between them has no workout, so it takes two steps.
        ok(await historyPress(page, 'Previous day'), 'there is an earlier History card');
        ok(await historyPress(page, 'Previous day'), 'there is a second earlier History card');
        const older = await readCard();
        ok(/November 20/.test(older) && /Cloud Only Press/.test(older),
            `4. History shows the older cloud workout too (got "${older}")`);

        await bottomNav(page, 'Workout');
        // A new client has no weight or reps yet; fill both so LOG accepts the card.
        await setWeightAndOpen(page, 'Frontal Plane Pulldowns', 50);
        await page.select(ACTIVE + ' select[data-field="reps"]', '6');
        await waitFor(page, 'the first card to accept LOG',
            (sel) => { const b = document.querySelector(sel + ' .log-btn'); return !!b && !b.disabled; }, ACTIVE);
        const callsBefore = await page.evaluate(() => window.__fake.calls.length);
        const logged = await logCard(page);
        ok(logged, 'the first card was logged');
        // A direct child of the workouts collection, written after the log.
        await waitFor(page, 'the logged session to reach the cloud as a workout doc',
            (prefix, from) => window.__fake.calls.slice(from).some((c) => c.op === 'set'
                && c.path.startsWith(prefix) && c.path.indexOf('/', prefix.length) === -1), W, callsBefore);
        const deletes = await page.evaluate(() =>
            window.__fake.calls.filter((c) => c.op === 'delete').map((c) => c.path));
        eq(deletes, [], '5. logging a session deletes nothing from the cloud');
        const kept = await page.evaluate(() => Array.from(window.__fake.stored.keys()).sort());
        ok(kept.includes(W + 'w-x') && kept.includes(W + 'w-y'), 'the cloud still holds both workouts');
        eq(errors, [], 'no console errors in B');

        console.log('PASS: a signed-in load keeps the cloud copy and never deletes it.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
