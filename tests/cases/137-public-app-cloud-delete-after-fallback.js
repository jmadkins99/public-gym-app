// What this test covers
// ----------------------
// A history save never deletes a cloud workout that the current load didn't
// show to the app (ticket #11).
//
// The Firestore repo's load reads every cloud workout, then keeps a copy on
// the device. If keeping that copy fails (a full localStorage), the load falls
// back to the history the device already had, which may be out of date. The
// repo used to remember every cloud workout as "saved" before the copy
// failed, so the next history save treated each cloud workout missing from
// the old copy as deleted and removed it from the cloud.
//
// `createFirestoreRepo` is driven through the shared fake `firebase`
// (lib/fakeFirestore.js), which records every cloud write and delete. Two
// page loads of the repo, each on a fresh fake cloud holding sessions A, B
// and C, check three things:
//   1. The device copy fails during load and the device only had A. The next
//      save (A plus a new session D) sends no cloud delete.
//   2. Later in that same fallback load, a session the app was shown (A) or
//      saved itself (D) is still deleted when a save leaves it out.
//   3. On the second, normal load, a save that leaves B out deletes B from the cloud,
//      and nothing else. (Edit Workout has no delete-session control; every
//      history removal reaches the cloud through this same save.)
//
// Each call is compared by its full path (publicUsers/u/workouts/<id>), so a
// delete of the same id in another collection does not pass for the workout's.
//
// Since ticket #15 a failed device copy no longer changes what the load
// shows, so sections 1 to 3 no longer reach the `shownIds` check on the
// delete. A fourth probe does, through a second load on the same repo whose
// cloud read fails (offline) and falls back to the device copy, which holds
// only A: B and C stay in the repo's saved copies but are not shown, and
//   4. a save of A and a new D deletes nothing from the cloud, and a later
//      save without A deletes A (shown) and neither B nor C.
// To verify this test is real: in createFirestoreRepo's saveHistory, stop
// removing a deleted id from the cloud (drop the `track(...delete...)`) and
// 1 and 3 fail; drop `shownIds.has(entryId)` from the delete's condition
// and 4 fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { workoutEntry } = require('../lib/state');
const { installFakeFirestore } = require('../lib/fakeFirestore');
const { installQuota } = require('../lib/quota');

// Runs in the page. Builds a fake cloud holding `cloud`, a device copy holding
// `device`, loads a Firestore repo (making the device copy fail when
// `failDeviceCopy`), then applies each history in `saves` in turn. Returns the
// entryIds the load showed and the cloud writes and deletes of each save.
const REPO_PROBE = async ({ cloud, device, failDeviceCopy, saves }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    cloud.forEach((w) => fake.stored.set('publicUsers/u/workouts/' + w.entryId, w));
    storage.setItem('gymWorkoutHistory', JSON.stringify(device));

    const allowWrites = failDeviceCopy ? refuseHistoryWrites() : () => {};
    let loaded;
    const repo = createFirestoreRepo({ uid: 'u', email: 'client@example.com' });
    try {
        loaded = await repo.loadAll();
    } finally {
        allowWrites();
    }

    const perSave = saves.map((history) => {
        const before = fake.calls.length;
        repo.saveHistory(history.map(w => ({ ...w })));
        return fake.calls.slice(before)
            .filter(c => c.op === 'set' || c.op === 'delete')
            .map(c => c.op + ' ' + c.path)
            .sort();
    });
    return { shown: (loaded.workoutHistory || []).map(w => w.entryId), perSave };
};

// Runs in the page. A normal load of a cloud holding `cloud` (the device copy
// then holds it all), then the cloud read goes offline and the device copy is
// cut back to `device`; a second load falls back to it. Applies each history
// in `saves` and returns what the second load showed and each save's writes.
const OFFLINE_RELOAD_PROBE = async ({ cloud, device, saves }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    cloud.forEach((w) => fake.stored.set('publicUsers/u/workouts/' + w.entryId, w));
    const repo = createFirestoreRepo({ uid: 'u', email: 'client@example.com' });
    await repo.loadAll();
    fake.modes.list = 'reject';
    storage.setItem('gymWorkoutHistory', JSON.stringify(device));
    const loaded = await repo.loadAll();
    const perSave = saves.map((history) => {
        const before = fake.calls.length;
        repo.saveHistory(history.map(w => ({ ...w })));
        return fake.calls.slice(before)
            .filter(c => c.op === 'set' || c.op === 'delete')
            .map(c => c.op + ' ' + c.path)
            .sort();
    });
    return { shown: (loaded.workoutHistory || []).map(w => w.entryId), perSave };
};

const W = 'publicUsers/u/workouts/';
const session = (id, date) => ({
    ...workoutEntry({ date, day: 1,
        exercises: [{ id: 'jfront', name: 'Frontal Plane Pulldowns', weight: '160', reps: '6' }] }),
    entryId: id,
});
const A = session('w-a', '2026-11-20T16:00:00.000Z');
const B = session('w-b', '2026-11-22T16:00:00.000Z');
const C = session('w-c', '2026-11-24T16:00:00.000Z');
const D = session('w-d', '2026-11-26T16:00:00.000Z');

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await installFakeFirestore(page);
        await installQuota(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(page, 'the storage repo to be ready',
            () => typeof createFirestoreRepo === 'function' && !!window.repo);

        // 1 and 2. The device copy fails; the load falls back to the old copy.
        const fallback = await page.evaluate(REPO_PROBE, {
            cloud: [A, B, C], device: [A], failDeviceCopy: true,
            saves: [[A, B, C, D], [B, C, D], [B, C]],
        });
        eq(fallback.shown.slice().sort(), ['w-a', 'w-b', 'w-c'],
            'the failed device copy still shows every cloud session (ticket #15)');
        eq(fallback.perSave[0], ['set ' + W + 'w-d'],
            'the first save after the failed copy uploads D and deletes no cloud workout');
        eq(fallback.perSave[1], ['delete ' + W + 'w-a'],
            'a session the load showed is still deleted when a save leaves it out');
        eq(fallback.perSave[2], ['delete ' + W + 'w-d'],
            'a session saved after the failed copy is still deleted when a save leaves it out');

        // 3. A normal load: removing a session still deletes it from the cloud.
        const normal = await page.evaluate(REPO_PROBE, {
            cloud: [A, B, C], device: [], failDeviceCopy: false,
            saves: [[A, C]],
        });
        eq(normal.shown.slice().sort(), ['w-a', 'w-b', 'w-c'], 'a normal load shows every cloud session');
        eq(normal.perSave[0], ['delete ' + W + 'w-b'],
            'after a normal load, a save without B deletes B from the cloud and nothing else');

        // 4. An offline second load shows only the device's A; the cloud's B and C stay.
        const offline = await page.evaluate(OFFLINE_RELOAD_PROBE, {
            cloud: [A, B, C], device: [A], saves: [[A, D], [D]],
        });
        eq(offline.shown, ['w-a'], 'the offline second load shows only the device copy, A');
        eq(offline.perSave[0], ['set ' + W + 'w-d'],
            'a save after the offline load uploads D and deletes neither B nor C, which it never showed');
        eq(offline.perSave[1], ['delete ' + W + 'w-a'],
            'a save without A deletes A, which the load showed, and still neither B nor C');

        eq(errors, [], 'no console errors');
        console.log('PASS: a save never deletes a cloud workout the load did not show.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
