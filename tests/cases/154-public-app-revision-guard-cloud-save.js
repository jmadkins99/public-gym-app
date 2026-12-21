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
// `createFirestoreRepo` is driven through the shared fake `firebase`
// (lib/fakeFirestore.js), whose cloud holds a config at revision 20, and
// whose held calls make reads reply late or out of order and a set() never
// reply. Checks:
//   1. A save at revision 19 leaves the cloud at 20 (the device mirror still saves it).
//   2. Saves at 20 and at 21 go through.
//   3. A config with no splitRevision is written, even over a cloud revision.
//   4. A failing cloud read lets the write through.
//   5. Two saves issued back to back (19 then 20) land in call order even when
//      the cloud reads resolve newest-first: the cloud ends at 20.
//   6. A save whose cloud read is already pending (get() called) when clearAll()
//      runs does not write the config back afterwards.
//   7. A guarded save whose set() never resolves (fake offline) does not stop a
//      later save from calling set().
//   9. Two guarded saves queued before clearAll(): the second never reads the
//      cloud after the reset, and a replacement save after the reset lands.
//   8. A guarded save followed by an unguarded one (no splitRevision, such as
//      an import) lands in call order: the cloud ends at the unguarded one.
//
// To verify this test is real: in saveExerciseConfig, remove the comparison
// (always write) and check 1 fails; remove the serialising chain and check 5
// fails; remove the clearAll generation check and check 6 fails; make a chain
// link wait for its set() to settle and check 7 fails; write unguarded saves
// outside the chain and check 8 fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { installFakeFirestore } = require('../lib/fakeFirestore');

// Runs in the page. Fake cloud holds exerciseConfig `cloudConfig` (or nothing),
// the cloud read fails when `failRead`. Saves `config` and returns the cloud's
// config afterwards and the device mirror's config.
const SAVE_PROBE = async ({ cloudConfig, failRead, config }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    if (failRead) fake.modes.get = 'reject';
    const path = 'publicUsers/u/settings/exerciseConfig';
    if (cloudConfig) fake.stored.set(path, cloudConfig);

    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    repo.saveExerciseConfig(JSON.parse(JSON.stringify(config)));
    const deadline = Date.now() + 5000;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 5));
    }
    if (repo.status().pendingWrites > 0) {
        throw new Error('SAVE_PROBE timed out: pendingWrites still ' + repo.status().pendingWrites + ' after 5s');
    }
    const local = JSON.parse(storage.getItem('gymExerciseConfig'));
    return { cloud: fake.stored.get(path) || null, local };
};

// Runs in the page. Like SAVE_PROBE, but cloud reads are held until released:
// each get() sees the cloud's state when called and resolves only when this
// probe releases it, newest first, so reads resolve out of order.
// scenario 'order': save every config in `configs` back to back.
// scenario 'reset': save configs[0], call clearAll() while its read is pending.
const HELD_PROBE = async ({ scenario, cloudConfig, configs }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    fake.modes.get = 'hold';
    const path = 'publicUsers/u/settings/exerciseConfig';
    if (cloudConfig) fake.stored.set(path, cloudConfig);

    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    configs.forEach((c) => repo.saveExerciseConfig(JSON.parse(JSON.stringify(c))));
    if (scenario === 'reset') {
        // clearAll must run while the guarded get() is pending, or a generation
        // check placed only before get() would pass.
        const readDeadline = Date.now() + 5000;
        while (!fake.held.length && Date.now() < readDeadline) {
            await new Promise((r) => setTimeout(r, 5));
        }
        if (!fake.held.length) throw new Error('HELD_PROBE timed out: the guarded get() never started');
        await repo.clearAll();
    }
    const deadline = Date.now() + 5000;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) {
        if (fake.held.length) fake.held.pop().release(); // newest read first
        await new Promise((r) => setTimeout(r, 5));
    }
    if (repo.status().pendingWrites > 0) {
        throw new Error('HELD_PROBE timed out: pendingWrites still ' + repo.status().pendingWrites + ' after 5s');
    }
    return { cloud: fake.stored.get(path) || null, pendingWrites: repo.status().pendingWrites };
};

// Runs in the page. Fake offline: set() never resolves, like Firestore's before
// the server acknowledges. Saves every config in `configs` back to back and
// returns the markers whose set() got called, once all have been or 2s pass.
const OFFLINE_PROBE = async ({ configs }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    fake.modes.set = 'hold';
    const setMarkers = () => fake.calls.filter((c) => c.op === 'set').map((c) => c.data.marker);
    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    configs.forEach((c) => repo.saveExerciseConfig(JSON.parse(JSON.stringify(c))));
    const deadline = Date.now() + 2000;
    while (setMarkers().length < configs.length && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 5));
    }
    return setMarkers();
};

// Runs in the page. Two guarded saves are queued, the first get() is held,
// clearAll() runs, a replacement (unguarded) save follows, then the held get()
// is released. Returns the cloud config and how many get() calls the fake saw.
const RESET_QUEUE_PROBE = async ({ cloudConfig, first, second, replacement }) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    fake.modes.get = 'hold';
    const path = 'publicUsers/u/settings/exerciseConfig';
    if (cloudConfig) fake.stored.set(path, cloudConfig);
    const clone = (c) => JSON.parse(JSON.stringify(c));
    const repo = createFirestoreRepo({ uid: 'u', email: 'jessi@example.com' });
    repo.saveExerciseConfig(clone(first));
    repo.saveExerciseConfig(clone(second));
    const readDeadline = Date.now() + 5000;
    while (!fake.held.length && Date.now() < readDeadline) {
        await new Promise((r) => setTimeout(r, 5));
    }
    if (!fake.held.length) throw new Error('RESET_QUEUE_PROBE timed out: the first get() never started');
    await repo.clearAll();
    repo.saveExerciseConfig(clone(replacement));
    fake.held.shift().release(); // release the held first read
    const deadline = Date.now() + 5000;
    while (repo.status().pendingWrites > 0 && Date.now() < deadline) {
        while (fake.held.length) fake.held.shift().release(); // release any later read
        await new Promise((r) => setTimeout(r, 5));
    }
    if (repo.status().pendingWrites > 0) {
        throw new Error('RESET_QUEUE_PROBE timed out: pendingWrites still ' + repo.status().pendingWrites + ' after 5s');
    }
    return { cloud: fake.stored.get(path) || null, gets: fake.calls.filter((c) => c.op === 'get').length };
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
        await installFakeFirestore(page);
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

        const offline = await page.evaluate(OFFLINE_PROBE, {
            configs: [cfg(19, 'first'), cfg(20, 'second'), cfg(undefined, 'third')],
        });
        eq(offline, ['first', 'second', 'third'],
            'a save whose set() never resolves does not block later saves from calling set()');

        const mixed = await page.evaluate(HELD_PROBE, {
            scenario: 'order', cloudConfig: cfg(18, 'base'), configs: [cfg(19, 'first'), cfg(undefined, 'import')],
        });
        eq(mixed.pendingWrites, 0, 'the guarded and unguarded saves settled');
        eq(mixed.cloud, cfg(undefined, 'import'), 'a guarded then an unguarded save land in call order');

        const queued = await page.evaluate(RESET_QUEUE_PROBE, {
            cloudConfig: cfg(18, 'base'), first: cfg(19, 'first'), second: cfg(20, 'second'),
            replacement: cfg(undefined, 'replacement'),
        });
        eq(queued.gets, 1, 'a guarded save queued before clearAll does not read the cloud after the reset');
        eq(queued.cloud, cfg(undefined, 'replacement'), 'a replacement save after clearAll is written');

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
