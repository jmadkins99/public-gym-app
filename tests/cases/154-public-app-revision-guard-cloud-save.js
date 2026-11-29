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
//   5. Two saves issued back to back (19 then 20) land in call order even when
//      the cloud reads resolve newest-first: the cloud ends at 20.
//   6. A save whose cloud read is still pending when clearAll() runs does not
//      write the config back afterwards.
//
// To verify this test is real: in saveExerciseConfig, remove the comparison
// (always write) and check 1 fails; remove the serialising chain and check 5
// fails; remove the clearAll generation check and check 6 fails.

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
    const deadline = Date.now() + 5000;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 5));
    }
    const local = JSON.parse(storage.getItem('gymExerciseConfig'));
    return { cloud: stored.get(path) || null, local };
};

// Runs in the page. Like SAVE_PROBE, but cloud reads are held until released:
// each get() captures the cloud's state when called and resolves only when this
// probe releases it, newest first, so reads resolve out of order.
// scenario 'order': save every config in `configs` back to back.
// scenario 'reset': save configs[0], call clearAll() while its read is pending.
const HELD_PROBE = async ({ scenario, cloudConfig, configs }) => {
    const stored = new Map();
    const pending = [];
    const makeDoc = (p) => ({
        path: p,
        set: (data) => { stored.set(p, data); return Promise.resolve(); },
        delete: () => { stored.delete(p); return Promise.resolve(); },
        get: () => {
            const seen = stored.get(p);
            const snap = { exists: stored.has(p), data: () => seen };
            return new Promise((resolve) => pending.push(() => resolve(snap)));
        },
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
    window.firebase = { firestore: () => ({
        collection: (name) => makeCol(name),
        batch: () => {
            const paths = [];
            return {
                delete: (ref) => { paths.push(ref.path); },
                commit: () => { paths.forEach((x) => stored.delete(x)); return Promise.resolve(); },
            };
        },
    }) };
    const path = 'publicUsers/u/settings/exerciseConfig';
    if (cloudConfig) stored.set(path, cloudConfig);

    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    configs.forEach((c) => repo.saveExerciseConfig(JSON.parse(JSON.stringify(c))));
    let cleared = Promise.resolve();
    if (scenario === 'reset') cleared = repo.clearAll();
    await cleared;
    const deadline = Date.now() + 5000;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) {
        if (pending.length) pending.pop()(); // newest read first
        await new Promise((r) => setTimeout(r, 5));
    }
    return { cloud: stored.get(path) || null, pendingWrites: repo.status().pendingWrites };
};

const cfg = (rev, marker) => {
    const c = { marker, days: {} };
    if (rev !== undefined) c.splitRevision = rev;
    return c;
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    let browser;
    try {
        browser = await launch();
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

        const ordered = await page.evaluate(HELD_PROBE, {
            scenario: 'order', cloudConfig: cfg(18, 'base'), configs: [cfg(19, 'first'), cfg(20, 'second')],
        });
        eq(ordered.pendingWrites, 0, 'both ordered saves settled');
        eq(ordered.cloud, cfg(20, 'second'), 'saves land in call order even when reads resolve newest-first');

        const reset = await page.evaluate(HELD_PROBE, {
            scenario: 'reset', cloudConfig: cfg(18, 'base'), configs: [cfg(19, 'late')],
        });
        eq(reset.pendingWrites, 0, 'the save pending at clearAll settled');
        eq(reset.cloud, null, 'a save pending when clearAll runs does not write the config back');

        eq(errors.filter(e => !/offline|write failed|read failed/.test(e)), [], 'no console errors');
        console.log('PASS: a stale revision never overwrites a newer cloud config.');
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
