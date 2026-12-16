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
// `migrateLocalToFirestore` is driven through the shared fake `firebase`
// (lib/fakeFirestore.js). Six runs, each on a fresh fake cloud:
//   1. Monday 18:00 and Tuesday 09:00 both upload.
//   2. A cloud session from Monday blocks only the local Monday session; the
//      Tuesday one still uploads.
//   3. Day 1 and Day 2 on one calendar day both upload.
//   4. A cloud Day 1 on that day blocks only the local Day 1; Day 2 uploads.
//   5. Two pairs of local Day 1 sessions on one calendar day: the submitted
//      one wins whether it comes first and earlier or last and later.
//      An old row with no day, no submitted flag and no entryId still imports.
//   6. Older row shapes: two rows from the oldest history migration (Day in
//      `workoutDayNumber`) on one date both upload, two rows with unparseable
//      dates both upload, and a local row whose entryId is already a cloud doc
//      never overwrites it.
// Every run checks the cloud docs the import leaves, not only its writes:
// each cloud row and each expected upload is its own stored doc with its
// date, Day and contents, stored under its entryId (ticket #45).
//
// To verify this test is real: put `.slice(0, 10)` back into `sessionKeyOf`
// in migrateLocalToFirestore (storageRepo.js) and runs 1 and 2 fail; drop the
// Day from its key and runs 3 and 4 fail; drop the workoutDayNumber fallback,
// the raw-date fallback or the cloudIds check and run 6 fails; write every
// upload to the first one's doc id and run 1 fails. In the pick loop of
// migrateLocalToFirestore, keeping the first row, the last row, the oldest row
// or the newest row for a calendar day and Day each fail run 5 (one of its two
// pairs), so only preferring the submitted session passes.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitFor } = require('../lib/browser');
const { eq } = require('web-test-kit/lib/assert');
const { setNow, localDate, daysAgo } = require('web-test-kit/lib/clock');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { installFakeFirestore } = require('../lib/fakeFirestore');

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
// seeded) and returns `written`, every workout the import wrote (with its doc
// id), and `docs`, every doc the cloud then holds directly in the workouts
// collection, as `{ id, data }`. An import that deletes any cloud doc fails
// the run.
// `cloudDocs` are `[id, row]` pairs to store before the import.
const IMPORT_PROBE = async (cloudDocs) => {
    const fake = makeFakeFirestore();
    window.firebase = fake.firebase;
    const col = 'publicUsers/u/workouts/';
    cloudDocs.forEach(([id, w]) => fake.stored.set(col + id, w));
    await migrateLocalToFirestore({ uid: 'u' });
    const deleted = fake.calls.filter(c => c.op === 'delete').map(c => c.path);
    if (deleted.length) throw new Error('the import deleted cloud docs: ' + deleted.join(', '));
    return {
        written: fake.calls
            .filter(c => c.op === 'set' && c.path.indexOf('/workouts/') !== -1)
            .map(c => Object.assign({}, c.data, { id: c.path.split('/').pop() })),
        docs: Array.from(fake.stored.entries())
            .filter(([path]) => path.indexOf(col) === 0 && path.slice(col.length).indexOf('/') === -1)
            .map(([path, data]) => ({ id: path.slice(col.length), data })),
    };
};

// The app saves timestamps as UTC ISO strings (toISOString), so seed the same.
const session = (date, { day = 1, submitted = true, weight = '160' } = {}) => workoutEntry({
    date: new Date(date).toISOString(), day, submitted,
    exercises: [{ id: 'jfront', name: 'Frontal Plane Pulldowns', weight, reps: '6' }],
});

// JSON with every object's keys sorted, so two workouts that differ only in key
// order compare equal. The kit's eq compares in key order.
const canonical = (v) => JSON.stringify(v, (key, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
        ? Object.fromEntries(Object.keys(val).sort().map(k => [k, val[k]])) : val);

// A workout's contents without its entryId, which the import adds to a row
// that lacks one.
const contentsOf = (w) => {
    const rest = Object.assign({}, w);
    delete rest.entryId;
    return canonical(rest);
};

// Seeds `local`, runs the import and returns the workouts it wrote. Then
// checks the cloud it leaves: every `cloud` row is unchanged under its own
// id, and every row in `expectedUploads` (the local rows expected to upload)
// is its own stored doc, under its entryId, with its date, Day and contents.
// Nothing else is stored.
// `cloud` rows are stored under their entryId, or a made-up id without one.
const runImport = async (page, label, { cloud = [], local, expectedUploads }) => {
    await seedPublicApp(page, { workoutHistory: local });
    const cloudDocs = cloud.map((w, i) => [w.entryId || 'cloud-' + i, w]);
    const { written, docs } = await page.evaluate(IMPORT_PROBE, cloudDocs);
    const cloudIds = cloudDocs.map(([id]) => id);
    eq(cloudDocs.map(([id]) => {
        const doc = docs.find(d => d.id === id);
        return doc ? canonical(doc.data) : 'missing ' + id;
    }), cloudDocs.map(([, w]) => canonical(w)), label + ': every cloud doc is unchanged');
    eq(written.filter(w => w.id !== w.entryId).map(w => w.id + ' holds ' + w.entryId), [],
        label + ': each written record\'s stored id is its entryId');
    const uploaded = docs.filter(d => cloudIds.indexOf(d.id) === -1);
    eq(uploaded.filter(d => d.data.entryId !== d.id).map(d => d.id + ' holds ' + d.data.entryId), [],
        label + ': each uploaded doc is stored under its own entryId');
    eq(uploaded.map(d => contentsOf(d.data)).sort(), expectedUploads.map(contentsOf).sort(),
        label + ': each expected session is its own stored cloud doc');
    return written;
};

const keyOf = (w) => localDate(w.date) + ' Day ' + w.day;

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, NOW);
        await installFakeFirestore(page);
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
        const mon18 = session(MON_18);
        const tue09 = session(TUE_09);
        const eveningAndMorning = await runImport(page, 'run 1',
            { local: [mon18, tue09], expectedUploads: [mon18, tue09] });
        eq(eveningAndMorning.map(w => localDate(w.date)).sort(), [DAY_MON, DAY_TUE],
            'Monday 18:00 and Tuesday 09:00 both upload');

        // 2. A cloud session blocks only the same calendar day.
        const cloudMonday = await runImport(page, 'run 2',
            { cloud: [session(MON_10)], local: [mon18, tue09], expectedUploads: [tue09] });
        eq(cloudMonday.map(w => localDate(w.date)), [DAY_TUE],
            'a cloud Monday blocks the local Monday and nothing else');

        // 3. Two Days on one calendar day both upload, one of them after 17:00.
        const tue09Day1 = session(TUE_09, { day: 1 });
        const tue19Day2 = session(TUE_19, { day: 2 });
        const twoDays = await runImport(page, 'run 3',
            { local: [tue09Day1, tue19Day2], expectedUploads: [tue09Day1, tue19Day2] });
        eq(twoDays.map(keyOf).sort(), [DAY_TUE + ' Day 1', DAY_TUE + ' Day 2'],
            'Day 1 and Day 2 on one calendar day both upload');

        // 4. A cloud Day 1 blocks only the local Day 1 on that day.
        const cloudDay1 = await runImport(page, 'run 4', {
            cloud: [session(TUE_15, { day: 1 })],
            local: [tue09Day1, tue19Day2],
            expectedUploads: [tue19Day2],
        });
        eq(cloudDay1.map(keyOf), [DAY_TUE + ' Day 2'],
            'a cloud Day 1 blocks the local Day 1 and not Day 2');

        // 5. Duplicates on one day and Day: the submitted one wins, in both
        // orders. On Tuesday it comes first and is the earlier one; on Monday
        // it comes last and is the later one. So keeping the first, last,
        // oldest or newest row fails one of the two pairs. Old rows import.
        const old = { date: daysAgo(NOW, 4),
            exercises: [{ id: 'jfront', name: 'Frontal Plane Pulldowns', weight: '150', reps: '5' }] };
        const tueSubmitted = session(TUE_09, { weight: '180' });
        const tueDraft = session(TUE_19, { submitted: false, weight: '165' });
        const monDraft = session(MON_10, { submitted: false, weight: '170' });
        const monSubmitted = session(MON_18, { weight: '175' });
        const duplicates = await runImport(page, 'run 5', {
            local: [tueSubmitted, tueDraft, monDraft, monSubmitted, old],
            expectedUploads: [tueSubmitted, monSubmitted, old],
        });
        eq(duplicates.length, 3, 'one session per calendar day and Day uploads');
        eq(duplicates.find(w => localDate(w.date) === DAY_TUE).exercises[0].weight, '180',
            'the submitted session wins when it comes first and is the earlier one');
        eq(duplicates.find(w => localDate(w.date) === DAY_MON).exercises[0].weight, '175',
            'the submitted session wins when it comes last and is the later one');
        const oldUp = duplicates.find(w => localDate(w.date) === DAY_OLD);
        eq(oldUp.exercises[0].weight, '150', 'an old row without newer fields still imports');
        eq(typeof oldUp.entryId === 'string' && oldUp.entryId.length > 0, true,
            'the old row gets a non-empty entryId on import');

        // 6. Older row shapes.
        const migrated = (date, n) => ({ date: new Date(date).toISOString(), workoutDayNumber: n,
            dayOfWeek: 'Tuesday', week: 1, submitted: true, exercises: [] });
        const migratedRows = [migrated(TUE_09, 1), migrated(TUE_19, 2)];
        const oldShapes = await runImport(page, 'run 6, migrated rows',
            { local: migratedRows, expectedUploads: migratedRows });
        eq(oldShapes.map(w => w.workoutDayNumber).sort(), [1, 2],
            'two migrated rows with different Days on one date both upload');

        const badDateRows = [{ ...tue09, date: '2026-13-01' }, { ...tue09, date: '2026-14-01' }];
        const badDates = await runImport(page, 'run 6, unparseable dates',
            { local: badDateRows, expectedUploads: badDateRows });
        eq(badDates.map(w => w.date).sort(), ['2026-13-01', '2026-14-01'],
            'two rows with different unparseable dates both upload');

        const sharedId = 'w-shared-entry';
        const clash = await runImport(page, 'run 6, shared entryId', {
            cloud: [{ ...tue09Day1, entryId: sharedId }],
            local: [{ ...tue19Day2, entryId: sharedId }, mon18],
            expectedUploads: [mon18],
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
