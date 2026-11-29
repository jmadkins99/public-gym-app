// What this test covers
// ----------------------
// A settings save never lowers Jessi's `splitRevision` in the cloud (ticket #34).
//
// Jessi is signed in, so his exercise config lives in Firestore and each save
// overwrites that document whole. A tab or device that loaded his config before
// a program migration (revision 20) could still save and write the old
// program back over the new one. The Firestore repo's saveExerciseConfig now
// reads the cloud copy first and skips the cloud write when the cloud's numeric
// splitRevision is higher than the incoming one.
//
// `createFirestoreRepo` is driven through a fake `firebase` whose cloud holds
// a config at revision 20. Checks:
//   1. A save at revision 19 leaves the cloud at 20 (the device mirror still saves it).
//   2. Saves at 20 and at 21 go through.
//   3. A config with no splitRevision is written, even over a cloud revision.
//   4. A failing cloud read lets the write through.
//
// To verify this test is real: in saveExerciseConfig, remove the comparison
// (always write) and check 1 fails.

const { start } = require('../lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

// Runs in the page. Fake cloud holds exerciseConfig `cloudConfig` (or nothing),
// the cloud read fails when `failRead`. Saves `config` and returns the cloud's
// config afterwards and the device mirror's config.
const SAVE_PROBE = async ({ cloudConfig, failRead, config }) => {
    const stored = new Map();
    const makeDoc = (p) => ({
        set: (data) => { stored.set(p, data); return Promise.resolve(); },
        delete: () => { stored.delete(p); return Promise.resolve(); },
        get: () => failRead
            ? Promise.reject(new Error('offline'))
            : Promise.resolve({ exists: stored.has(p), data: () => stored.get(p) }),
        collection: (name) => makeCol(p + '/' + name),
    });
    const makeCol = (p) => {
        const col = {
            doc: (id) => makeDoc(p + '/' + id),
            get: () => Promise.resolve({ docs: [] }),
        };
        col.orderBy = () => col;
        return col;
    };
    window.firebase = { firestore: () => ({ collection: (name) => makeCol(name) }) };
    const path = 'publicUsers/u/settings/exerciseConfig';
    if (cloudConfig) stored.set(path, cloudConfig);

    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    repo.saveExerciseConfig(JSON.parse(JSON.stringify(config)));
    await new Promise((r) => setTimeout(r, 200));
    const local = JSON.parse(storage.getItem('gymExerciseConfig'));
    return { cloud: stored.get(path) || null, local };
};

const cfg = (rev, marker) => {
    const c = { marker, days: {} };
    if (rev !== undefined) c.splitRevision = rev;
    return c;
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(page, 'the storage repo to be ready',
            () => typeof createFirestoreRepo === 'function' && !!window.repo);

        const run = (cloudConfig, config, failRead) =>
            page.evaluate(SAVE_PROBE, { cloudConfig, config, failRead: !!failRead });

        const stale = await run(cfg(20, 'new'), cfg(19, 'old'));
        eq(stale.cloud, cfg(20, 'new'), 'a save at revision 19 leaves the cloud at revision 20');
        eq(stale.local, cfg(19, 'old'), 'the device mirror still saves the refused config');

        const same = await run(cfg(20, 'new'), cfg(20, 'edit'));
        eq(same.cloud, cfg(20, 'edit'), 'a save at the cloud revision goes through');

        const newer = await run(cfg(20, 'new'), cfg(21, 'next'));
        eq(newer.cloud, cfg(21, 'next'), 'a save at a higher revision goes through');

        const plain = await run(cfg(20, 'new'), cfg(undefined, 'plain'));
        eq(plain.cloud, cfg(undefined, 'plain'), 'a config without splitRevision is written');

        const empty = await run(null, cfg(19, 'first'));
        eq(empty.cloud, cfg(19, 'first'), 'a save with no cloud config is written');

        const failing = await run(cfg(20, 'new'), cfg(19, 'old'), true);
        eq(failing.cloud, cfg(19, 'old'), 'a failing cloud read lets the write through');

        eq(errors.filter(e => !/offline|write failed|read failed/.test(e)), [], 'no console errors');
        console.log('PASS: a stale revision never overwrites a newer cloud config.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
