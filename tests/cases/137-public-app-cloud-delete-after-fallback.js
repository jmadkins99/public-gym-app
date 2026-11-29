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
// `createFirestoreRepo` is driven through a fake `firebase` that records every
// cloud write and delete. Two page loads of the repo, each on a fresh fake
// cloud holding sessions A, B and C, check three things:
//   1. The device copy fails during load and the device only had A. The next
//      save (A plus a new session D) sends no cloud delete.
//   2. Later in that same fallback load, a session the app was shown (A) or
//      saved itself (D) is still deleted when a save leaves it out.
//   3. On the second, normal load, a save that leaves B out deletes B from the cloud,
//      and nothing else. (Edit Workout has no delete-session control; every
//      history removal reaches the cloud through this same save.)
//
// To verify this test is real: in createFirestoreRepo's saveHistory, drop the
// `shownIds` check on the delete and run 1 fails.

const { start } = require('../lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { workoutEntry } = require('../lib/state');

// Runs in the page. Builds a fake cloud holding `cloud`, a device copy holding
// `device`, loads a Firestore repo (making the device copy fail when
// `failDeviceCopy`), then applies each history in `saves` in turn. Returns the
// entryIds the load showed and the cloud writes and deletes of each save.
const REPO_PROBE = async ({ cloud, device, failDeviceCopy, saves }) => {
    const stored = new Map();
    let ops = [];
    const makeDoc = (p) => ({
        set: (data) => { ops.push('set ' + p.split('/').pop()); stored.set(p, data); return Promise.resolve(); },
        delete: () => { ops.push('delete ' + p.split('/').pop()); stored.delete(p); return Promise.resolve(); },
        get: () => Promise.resolve({ exists: stored.has(p), data: () => stored.get(p) }),
        collection: (name) => makeCol(p + '/' + name),
    });
    const makeCol = (p) => {
        const col = {
            doc: (id) => makeDoc(p + '/' + id),
            get: () => Promise.resolve({
                docs: Array.from(stored.keys())
                    .filter(k => k.indexOf(p + '/') === 0 && k.slice(p.length + 1).indexOf('/') === -1)
                    .map(k => ({ id: k.slice(p.length + 1), data: () => stored.get(k) })),
            }),
        };
        col.orderBy = () => col;
        return col;
    };
    window.firebase = { firestore: () => ({ collection: (name) => makeCol(name) }) };
    cloud.forEach((w) => stored.set('publicUsers/u/workouts/' + w.entryId, w));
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
        ops = [];
        repo.saveHistory(history.map(w => ({ ...w })));
        return ops.slice().sort();
    });
    return { shown: (loaded.workoutHistory || []).map(w => w.entryId), perSave };
};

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
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(page, 'the storage repo to be ready',
            () => typeof createFirestoreRepo === 'function' && !!window.repo);

        // 1 and 2. The device copy fails; the load falls back to the old copy.
        const fallback = await page.evaluate(REPO_PROBE, {
            cloud: [A, B, C], device: [A], failDeviceCopy: true,
            saves: [[A, D], [D], []],
        });
        eq(fallback.shown, ['w-a'], 'the failed device copy falls back to the old device history');
        eq(fallback.perSave[0], ['set w-d'],
            'the first save after the fallback uploads D and deletes no cloud workout');
        eq(fallback.perSave[1], ['delete w-a'],
            'a session the fallback load showed is still deleted when a save leaves it out');
        eq(fallback.perSave[2], ['delete w-d'],
            'a session saved after the fallback is still deleted when a save leaves it out');

        // 3. A normal load: removing a session still deletes it from the cloud.
        const normal = await page.evaluate(REPO_PROBE, {
            cloud: [A, B, C], device: [], failDeviceCopy: false,
            saves: [[A, C]],
        });
        eq(normal.shown.slice().sort(), ['w-a', 'w-b', 'w-c'], 'a normal load shows every cloud session');
        eq(normal.perSave[0], ['delete w-b'],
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
