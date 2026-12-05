// What this test covers
// ----------------------
// A save made right after Settings -> Reset stays in the device mirror
// (ticket #41).
//
// Reset on a signed-in device calls the Firestore repo's clearAll(), which
// deletes the cloud documents in one batch. The app opens setup at once, so a
// client can save a setup or settings change before that batch commit settles.
// The mirror (localStorage) used to be cleared only after the commit settled,
// which erased that save from the device while the cloud kept it (Firestore
// applies writes in call order). The mirror is now cleared when clearAll() is
// called.
//
// `createFirestoreRepo` is driven through the shared fake `firebase`
// (lib/fakeFirestore.js) with the batch commit held open. Checks:
//   1. After clearAll() (commit held), a scheduleConfig save, a setupCompleted
//      save and an exerciseConfig save are in the mirror once the commit is
//      released.
//   2. The cloud holds those saves after the batch delete.
//   3. A reset with no save after it leaves both the mirror and the cloud empty.
//
// To verify this test is real: in clearAll, clear the mirror only after the
// commit settles (`return batch.commit().catch(...).then(() => mirror.clearAll())`)
// and checks 1 fails.

const { start } = require('../lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { installFakeFirestore } = require('../lib/fakeFirestore');

// Runs in the page. The cloud and the mirror hold old data; reset with the
// commit held; optionally save after the reset; then release the commit.
const RESET_PROBE = async ({ saveAfter }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    const base = 'publicUsers/u/settings/';
    ['exerciseConfig', 'scheduleConfig', 'setupCompleted'].forEach((d) => fake.stored.set(base + d, { old: d }));
    storage.setItem('gymExerciseConfig', JSON.stringify({ old: 'exerciseConfig' }));
    storage.setItem('gymScheduleConfig', JSON.stringify({ old: 'scheduleConfig' }));
    storage.setItem('gymSetupCompleted', JSON.stringify({ old: 'setupCompleted' }));

    const repo = createFirestoreRepo({ uid: 'u', email: 'c@example.com' });
    fake.modes.commit = 'hold';
    const cleared = repo.clearAll();
    if (saveAfter) {
        repo.saveScheduleConfig({ after: 'scheduleConfig' });
        repo.saveSetupCompleted({ after: 'setupCompleted' });
        repo.saveExerciseConfig({ after: 'exerciseConfig' });
    }
    const deadline = Date.now() + 5000;
    while (!fake.held.length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
    if (!fake.held.length) throw new Error('RESET_PROBE timed out: the commit never started');
    fake.held.shift().release();
    await cleared;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
    const read = (k) => JSON.parse(storage.getItem(k));
    return {
        pendingWrites: repo.status().pendingWrites,
        mirror: { exerciseConfig: read('gymExerciseConfig'), scheduleConfig: read('gymScheduleConfig'), setupCompleted: read('gymSetupCompleted') },
        cloud: ['exerciseConfig', 'scheduleConfig', 'setupCompleted'].map((d) => fake.stored.get(base + d) || null),
    };
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    let browser;
    try {
        browser = await launch();
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await installFakeFirestore(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(page, 'the storage repo to be ready',
            () => typeof createFirestoreRepo === 'function' && !!window.repo);

        const after = await page.evaluate(RESET_PROBE, { saveAfter: true });
        eq(after.pendingWrites, 0, 'the saves after the reset settled');
        eq(after.mirror, {
            exerciseConfig: { after: 'exerciseConfig' },
            scheduleConfig: { after: 'scheduleConfig' },
            setupCompleted: { after: 'setupCompleted' },
        }, 'the mirror holds the saves made after the reset');
        eq(after.cloud, [{ after: 'exerciseConfig' }, { after: 'scheduleConfig' }, { after: 'setupCompleted' }],
            'the cloud holds the saves made after the reset');

        const bare = await page.evaluate(RESET_PROBE, { saveAfter: false });
        eq(bare.mirror, { exerciseConfig: null, scheduleConfig: null, setupCompleted: null },
            'a reset with no save after it empties the mirror');
        eq(bare.cloud, [null, null, null], 'a reset with no save after it empties the cloud');

        eq(errors, [], 'no page errors');
        console.log('PASS');
    } finally {
        try {
            if (browser) await browser.close();
        } finally {
            await server.stop();
        }
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
