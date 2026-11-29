// A fake `firebase` for cases that drive the Firestore repo (createFirestoreRepo,
// migrateLocalToFirestore) without a network.
//
//   await installFakeFirestore(page);   // before page.goto
//   // then, inside a page.evaluate probe:
//   const fake = makeFakeFirestore();
//   window.firebase = fake.firebase;
//   fake.stored.set('publicUsers/u/settings/exerciseConfig', config);
//
// installFakeFirestore defines `window.makeFakeFirestore` with
// evaluateOnNewDocument, so it survives reloads. It does not touch
// `window.firebase`; a probe swaps a fresh fake in for each run.
//
// The fake holds an in-memory cloud, `fake.stored`: a Map from a document's
// path ('publicUsers/u/workouts/w-a') to its data. It supports what the repo
// uses: `collection(name).doc(id)` (and nested `collection`), a document's
// `get`, `set` and `delete`, a collection's `get` and `orderBy` (direct
// children only, unordered), and `batch()` with `set`, `delete` and `commit`.
//
// Every call is recorded in `fake.calls`, oldest first, as
// `{ op, path, data }`. `op` is 'get' (a document read), 'list' (a collection
// read), 'set', 'delete' or 'commit'. A batch's writes are recorded as 'set'
// and 'delete' with `batch: true` when its commit is called, followed by the
// 'commit' itself.
//
// A call takes effect when it is called, as Firestore applies a write to its
// local cache at once and a read sees the cloud as it was then. Only the
// returned promise is controlled, per op, by `fake.modes[op]`:
//   'resolve'  settles at once (the default)
//   'reject'   rejects at once with Error('offline')
//   'hold'     stays pending; the call is pushed onto `fake.held` as
//              `{ op, path, release(), fail(err) }`. Release them in any
//              order to make replies arrive late or out of order, or never
//              release one to fake an offline write that is never
//              acknowledged.

function FAKE_FIRESTORE_JS() {
    window.makeFakeFirestore = () => {
        const stored = new Map();
        const calls = [];
        const held = [];
        const modes = { get: 'resolve', list: 'resolve', set: 'resolve', delete: 'resolve', commit: 'resolve' };
        const copy = (data) => (data === undefined ? undefined : JSON.parse(JSON.stringify(data)));

        // The promise for one call, settled as modes[op] says.
        const reply = (op, path, value) => {
            const mode = modes[op];
            if (mode === 'reject') return Promise.reject(new Error('offline'));
            if (mode === 'hold') {
                return new Promise((resolve, reject) => held.push({
                    op, path, release: () => resolve(value), fail: (err) => reject(err || new Error('offline')),
                }));
            }
            if (mode !== 'resolve') throw new Error('makeFakeFirestore: unknown mode for ' + op + ': ' + mode);
            return Promise.resolve(value);
        };
        const snapshot = (path) => {
            const data = copy(stored.get(path));
            return { exists: stored.has(path), id: path.split('/').pop(), data: () => copy(data) };
        };
        const write = (op, path, data) => {
            if (op === 'set') stored.set(path, copy(data));
            else stored.delete(path);
        };

        const makeDoc = (path) => ({
            path,
            get: () => { calls.push({ op: 'get', path }); return reply('get', path, snapshot(path)); },
            set: (data) => { calls.push({ op: 'set', path, data }); write('set', path, data); return reply('set', path); },
            delete: () => { calls.push({ op: 'delete', path }); write('delete', path); return reply('delete', path); },
            collection: (name) => makeCol(path + '/' + name),
        });
        const makeCol = (path) => {
            const col = {
                path,
                doc: (id) => makeDoc(path + '/' + id),
                get: () => {
                    calls.push({ op: 'list', path });
                    const docs = Array.from(stored.keys())
                        .filter((k) => k.indexOf(path + '/') === 0 && k.slice(path.length + 1).indexOf('/') === -1)
                        .map(snapshot);
                    return reply('list', path, { docs, empty: docs.length === 0, size: docs.length });
                },
            };
            col.orderBy = () => col;
            return col;
        };
        const batch = () => {
            const ops = [];
            return {
                set: (ref, data) => { ops.push({ op: 'set', path: ref.path, data: copy(data) }); },
                delete: (ref) => { ops.push({ op: 'delete', path: ref.path }); },
                commit: () => {
                    ops.forEach((o) => { calls.push({ ...o, batch: true }); write(o.op, o.path, o.data); });
                    calls.push({ op: 'commit' });
                    return reply('commit');
                },
            };
        };

        const db = { collection: (name) => makeCol(name), batch };
        return { firebase: { firestore: () => db }, stored, calls, held, modes };
    };
}

async function installFakeFirestore(page) {
    await page.evaluateOnNewDocument(FAKE_FIRESTORE_JS);
}

module.exports = { installFakeFirestore };
