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
// shows, so the `shownIds` check on the delete is a second line of defence
// that no load path reaches today; section 1 pins the deletes that remain.
// To verify this test is real: in createFirestoreRepo's saveHistory, stop
// removing a deleted id from the cloud (drop the `track(...delete...)`) and
// 1 and 3 fail.

const { start } = require('../lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { workoutEntry } = require('../lib/state');
const { installFakeFirestore } = require('../lib/fakeFirestore');

// Runs in the page. Builds a fake cloud holding `cloud`, a device copy holding
// `device`, loads a Firestore repo (making the device copy fail when
// `failDeviceCopy`), then applies each history in `saves` in turn. Returns the
// entryIds the load showed and the cloud writes and deletes of each save.
const REPO_PROBE = async ({ cloud, device, failDeviceCopy, saves }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    cloud.forEach((w) => fake.stored.set('publicUsers/u/workouts/' + w.entryId, w));
    storage.setItem('gymWorkoutHistory', JSON.stringify(device));

    const realSetItem = Storage.prototype.setItem;
    if (failDeviceCopy) {
        Storage.prototype.setItem = function (key, value) {
            if (String(key).endsWith('gymWorkoutHistory')) {
                throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
            }
            return realSetItem.call(this, key, value);
        };
    }
    let loaded;
    const repo = createFirestoreRepo({ uid: 'u', email: 'client@example.com' });
    try {
        loaded = await repo.loadAll();
    } finally {
        Storage.prototype.setItem = realSetItem;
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
