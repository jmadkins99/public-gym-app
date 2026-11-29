// What this test covers
// ----------------------
// The first sign-in import groups sessions by calendar day and Day, not by the
// UTC date of the saved timestamp (ticket #5; gym-tracker fixed the same bug
// in its PR #74, whose case 156 this one follows).
//
// A session's timestamp is UTC, so in Phoenix anything logged after 17:00 is
// already "tomorrow" in UTC. Grouping by the sliced UTC date merged a Monday
// 18:00 session with a Tuesday 09:00 one and silently dropped one of them.
// And because a client can train two Days on one date, the import must keep
// one session per calendar day AND Day, not one per date.
//
// The page clock is pinned to 20:00 Phoenix (after midnight UTC) and
// `migrateLocalToFirestore` is driven through a fake `firebase`. Six runs,
// each on a fresh fake cloud:
//   1. Monday 18:00 and Tuesday 09:00 both upload.
//   2. A cloud session from Monday blocks only the local Monday session; the
//      Tuesday one still uploads.
//   3. Day 1 and Day 2 on one calendar day both upload.
//   4. A cloud Day 1 on that day blocks only the local Day 1; Day 2 uploads.
//   5. Two local Day 1 sessions on one calendar day: the submitted one wins.
//      An old row with no day, no submitted flag and no entryId still imports.
//   6. Older row shapes: two rows from the oldest history migration (Day in
//      `workoutDayNumber`) on one date both upload, two rows with unparseable
//      dates both upload, and a local row whose entryId is already a cloud doc
//      never overwrites it.
//
// To verify this test is real: put `.slice(0, 10)` back into `sessionKeyOf`
// in migrateLocalToFirestore (storageRepo.js) and runs 1 and 2 fail; drop the
// Day from its key and runs 3 and 4 fail; drop the workoutDayNumber fallback,
// the raw-date fallback or the cloudIds check and run 6 fails.

const { start } = require('../lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('../lib/assert');
const { setNow, localDate, daysAgo } = require('../lib/clock');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NOW = '2026-11-25T20:00:00-07:00';   // 2026-11-26 03:00 UTC

// Local times on Phoenix calendar days (no daylight saving), derived from NOW.
const at = (n, hhmm) => localDate(daysAgo(NOW, n)) + 'T' + hhmm + ':00-07:00';
const MON_18 = at(2, '18:00');   // UTC: the next day, 01:00
const MON_10 = at(2, '10:00');
const TUE_09 = at(1, '09:00');   // UTC: the same day, 16:00
const TUE_15 = at(1, '15:00');
const TUE_19 = at(1, '19:00');   // UTC: the next day, 02:00
const DAY_MON = localDate(MON_18);
const DAY_TUE = localDate(TUE_09);
const DAY_OLD = localDate(daysAgo(NOW, 4));

// Runs one import against a fresh fake cloud (the local history is already
// seeded) and returns every workout the import wrote, with its doc id.
// `cloud` rows are stored under their entryId, or a made-up id without one.
const IMPORT_PROBE = async (cloud) => {
    const written = [];
    const stored = new Map();
    const makeDoc = (p) => ({
        set: (data) => { written.push({ path: p, data }); stored.set(p, data); return Promise.resolve(); },
        get: () => Promise.resolve({ exists: stored.has(p), data: () => stored.get(p) }),
        collection: (name) => makeCol(p + '/' + name),
        _path: p,
    });
    const makeCol = (p) => ({
        doc: (id) => makeDoc(p + '/' + id),
        get: () => Promise.resolve({
            docs: Array.from(stored.keys())
                .filter(k => k.indexOf(p + '/') === 0 && k.slice(p.length + 1).indexOf('/') === -1)
                .map(k => ({ id: k.slice(p.length + 1), data: () => stored.get(k) })),
        }),
    });
    window.firebase = {
        firestore: () => ({
            collection: (name) => makeCol(name),
            batch: () => {
                const ops = [];
                return {
                    set: (ref, data) => { ops.push([ref._path, data]); },
                    commit: () => {
                        ops.forEach(([p, d]) => { written.push({ path: p, data: d }); stored.set(p, d); });
                        return Promise.resolve();
                    },
                };
            },
        }),
    };
    cloud.forEach((w, i) => stored.set('publicUsers/u/workouts/' + (w.entryId || 'cloud-' + i), w));
    await migrateLocalToFirestore({ uid: 'u' });
    return written
        .filter(w => w.path.indexOf('/workouts/') !== -1)
        .map(w => ({ id: w.path.split('/').pop(), ...w.data }));
};

// The app saves timestamps as UTC ISO strings (toISOString), so seed the same.
const session = (date, { day = 1, submitted = true, weight = '160' } = {}) => workoutEntry({
    date: new Date(date).toISOString(), day, submitted,
    exercises: [{ id: 'jfront', name: 'Frontal Plane Pulldowns', weight, reps: '6' }],
});

const runImport = async (page, { cloud = [], local }) => {
    await seedPublicApp(page, { workoutHistory: local });
    return page.evaluate(IMPORT_PROBE, cloud);
};

const keyOf = (w) => localDate(w.date) + ' Day ' + w.day;

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, NOW);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitFor(page, 'the storage repo to be ready',
            () => typeof migrateLocalToFirestore === 'function' && !!window.repo);

        // The pinned instant is the next day in UTC, so the UTC day differs
        // from the calendar day here.
        eq(await page.evaluate(() => new Date().getUTCDate()), 26,
            'the pinned clock is already the 26th in UTC');
        eq(await page.evaluate(() => new Date().getDate()), 25,
            'the pinned clock is still the 25th on the page\'s calendar');

        // 1. Both days upload.
        const eveningAndMorning = await runImport(page,
            { local: [session(MON_18), session(TUE_09)] });
        eq(eveningAndMorning.map(w => localDate(w.date)).sort(), [DAY_MON, DAY_TUE],
            'Monday 18:00 and Tuesday 09:00 both upload');

        // 2. A cloud session blocks only the same calendar day.
        const cloudMonday = await runImport(page,
            { cloud: [session(MON_10)], local: [session(MON_18), session(TUE_09)] });
        eq(cloudMonday.map(w => localDate(w.date)), [DAY_TUE],
            'a cloud Monday blocks the local Monday and nothing else');

        // 3. Two Days on one calendar day both upload, one of them after 17:00.
        const twoDays = await runImport(page,
            { local: [session(TUE_09, { day: 1 }), session(TUE_19, { day: 2 })] });
        eq(twoDays.map(keyOf).sort(), [DAY_TUE + ' Day 1', DAY_TUE + ' Day 2'],
            'Day 1 and Day 2 on one calendar day both upload');

        // 4. A cloud Day 1 blocks only the local Day 1 on that day.
        const cloudDay1 = await runImport(page, {
            cloud: [session(TUE_15, { day: 1 })],
            local: [session(TUE_09, { day: 1 }), session(TUE_19, { day: 2 })],
        });
        eq(cloudDay1.map(keyOf), [DAY_TUE + ' Day 2'],
            'a cloud Day 1 blocks the local Day 1 and not Day 2');

        // 5. Duplicates on one day and Day: the submitted one wins; old rows import.
        const old = { date: daysAgo(NOW, 4),
            exercises: [{ id: 'jfront', name: 'Frontal Plane Pulldowns', weight: '150', reps: '5' }] };
        const duplicates = await runImport(page, { local: [
            session(TUE_09, { submitted: false, weight: '170' }),
            session(TUE_19, { weight: '175' }), old] });
        eq(duplicates.length, 2, 'one session per calendar day and Day uploads');
        eq(duplicates.find(w => localDate(w.date) === DAY_TUE).exercises[0].weight, '175',
            'the submitted session wins the duplicate day');
        const oldUp = duplicates.find(w => localDate(w.date) === DAY_OLD);
        eq(oldUp.exercises[0].weight, '150', 'an old row without newer fields still imports');
        eq(typeof oldUp.entryId, 'string', 'the old row gets an entryId on import');

        // 6. Older row shapes.
        const migrated = (date, n) => ({ date: new Date(date).toISOString(), workoutDayNumber: n,
            dayOfWeek: 'Tuesday', week: 1, submitted: true, exercises: [] });
        const oldShapes = await runImport(page, { local: [migrated(TUE_09, 1), migrated(TUE_19, 2)] });
        eq(oldShapes.map(w => w.workoutDayNumber).sort(), [1, 2],
            'two migrated rows with different Days on one date both upload');

        const badDates = await runImport(page, { local: [
            { ...session(TUE_09), date: '2026-13-01' }, { ...session(TUE_09), date: '2026-14-01' }] });
        eq(badDates.map(w => w.date).sort(), ['2026-13-01', '2026-14-01'],
            'two rows with different unparseable dates both upload');

        const sharedId = 'w-shared-entry';
        const clash = await runImport(page, {
            cloud: [{ ...session(TUE_09, { day: 1 }), entryId: sharedId }],
            local: [{ ...session(TUE_19, { day: 2 }), entryId: sharedId }, session(MON_18)],
        });
        eq(clash.map(w => w.id === sharedId), [false],
            'a local row never overwrites the cloud doc that shares its entryId');

        eq(errors, [], 'no console errors');
        console.log('PASS: first sign-in import groups sessions by calendar day and Day.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
