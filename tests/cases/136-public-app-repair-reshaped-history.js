// What this test covers
// ----------------------
// Ticket #8. The oldest history migration, migrateWorkoutHistory, rewrote
// every row into a shape nothing in the app reads: the Day as
// `workoutDayNumber` instead of `day`, and each exercise's data moved into
// `values` with `type` renamed to `typeId`. It also kept running on current
// rows, because its "already migrated" guard looked for `dayOfWeek`, which
// logging never writes.
//
//   1. Rows in that reshaped form are repaired on load: History shows their
//      weights and the PR badge, Edit Workout's title names the Day, and the
//      card's "Last:" line and weight pre-fill come back. Every field the row
//      had is kept; the repair only adds.
//   2. The same rows arriving through Settings → Import are repaired too.
//   3. Current-shape history on a device with no gymSetupCompleted keeps its
//      rows and its schedule byte for byte through a load.
//   4. A bare, un-namespaced gymWorkoutHistory of old `day`-shaped rows ends
//      up in the namespace in the current shape.
//   5. History with nothing to repair is never written on load.
//   6. The repair itself, called directly: identity for current rows, added
//      fields only for reshaped ones, and idempotent.
//
// Mutation check: with repairReshapedHistory's call on load removed, part 1
// fails on its first assertion; with createDefaultSchedule's guard removed,
// part 3 fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { readDeckCard, bottomNav, HISTORY_ACTIVE } = require('../lib/deck');
const { setNow, daysAgo } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
// A Wednesday, so the explicit schedule below opens on Day 2.
const NOW = '2026-11-25T12:00:00-07:00';
const MON = daysAgo(NOW, 2);
const TUE = daysAgo(NOW, 1);

function config() {
    return {
        version: 2,
        categories: ['Push', 'Pull'],
        minimalistPrTracking: true,
        days: {
            1: [
                { id: 'chest', name: 'Chest Press', category: 'Push', order: 0, typeId: 'standard', minReps: 6, maxReps: 8 },
            ],
            2: [
                { id: 'lat', name: 'Lat Pulldown', category: 'Pull', order: 0, typeId: 'standard', minReps: 6, maxReps: 8 },
                { id: 'row', name: 'Seated Row', category: 'Pull', order: 1, typeId: 'standard', minReps: 6, maxReps: 8 },
            ],
        },
    };
}

// Not the Mon/Wed/Fri/Sat default createDefaultSchedule writes, so a
// replacement shows.
function schedule() {
    return {
        version: 2,
        scheduleIsExplicit: true,
        totalWorkoutDays: 2,
        workoutDays: [
            { dayOfWeek: 'Tuesday', workoutDayNumber: 1 },
            { dayOfWeek: 'Wednesday', workoutDayNumber: 2 },
            { dayOfWeek: 'Thursday', workoutDayNumber: 1 },
        ],
    };
}

// Exactly what migrateWorkoutHistory wrote, plus an unknown field per row and
// per exercise that the repair must keep.
function reshapedRow(date, weight) {
    return {
        date,
        dayOfWeek: 'Monday',
        workoutDayNumber: 2,
        week: 1,
        submitted: true,
        coachNote: 'keep me',
        exercises: [
            { id: 'lat', name: 'Lat Pulldown', category: 'Pull', typeId: 'standard',
              values: { weight, reps: '8' }, order: 0, mystery: 42 },
        ],
    };
}
const reshapedHistory = () => [reshapedRow(TUE, '110'), reshapedRow(MON, '100')];

// Today's shape, as logExercise writes it.
function currentRow(date, weight, entryId) {
    return {
        date,
        day: 2,
        week: 1,
        submitted: true,
        entryId,
        plateauBusters: [],
        exercises: [
            { id: 'lat', name: 'Lat Pulldown', category: 'Pull', weight, reps: '8',
              minReps: 6, maxReps: 8, repsFloor: 6, startedAt: date, loggedAt: date },
            { id: 'row', name: 'Seated Row', category: 'Pull', weight: '', reps: '' },
        ],
    };
}
const currentHistory = () => [currentRow(TUE, '110', 'w-tue'), currentRow(MON, '100', 'w-mon')];

// Counts every write of the history key, from before any app script runs.
function countHistoryWrites() {
    window.__historyWrites = 0;
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
        if (String(key).endsWith('gymWorkoutHistory')) window.__historyWrites++;
        return real.call(this, key, value);
    };
}

async function freshLoad(page, url, seed) {
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(seed.fn, ...(seed.args || []));
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

const readStore = (page) => page.evaluate((ns) => ({
    history: localStorage.getItem(ns + 'gymWorkoutHistory'),
    schedule: localStorage.getItem(ns + 'gymScheduleConfig'),
}), NS);

// The newest History entry's rows.
const readHistoryRows = (page) => page.evaluate((sel) => {
    const item = document.querySelector(sel + ' .history-item');
    if (!item) return null;
    return Array.from(item.querySelectorAll('.history-exercise')).map(row => ({
        name: row.querySelector('.history-exercise-name').textContent.trim(),
        data: row.querySelector('.history-exercise-data').textContent.trim(),
        badge: row.querySelector('[data-pr-badge]') ? window.pillView(row.querySelector('[data-pr-badge]')).visible : null,
    }));
}, HISTORY_ACTIVE);

async function checkRepairedScreens(page, label) {
    await bottomNav(page, 'History');
    await waitFor(page, 'a History entry', () => !!document.querySelector('.history-item'));
    const rows = await readHistoryRows(page);
    eq(rows, [
        { name: 'Lat Pulldown', data: '110lbs × 8', badge: 'PR' },
        { name: 'Seated Row', data: 'NA', badge: null },
    ], label + ': History lists the Day\'s roster with the repaired weights and the PR badge');

    await page.evaluate((sel) => {
        document.querySelector(sel + ' .history-item button[aria-label="Edit workout"]').click();
    }, HISTORY_ACTIVE);
    await waitFor(page, 'the Edit Workout modal', () => Array.from(document.querySelectorAll('.modal-title'))
        .some(t => t.textContent.trim().startsWith('Edit Workout')));
    const title = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.modal-title')).map(t => t.textContent.trim())
            .find(t => t.startsWith('Edit Workout')));
    eq(title, 'Edit Workout - Day 2', label + ': Edit Workout names the Day');
    await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => b.textContent.trim() === 'Cancel');
        if (btn) btn.click();
    });
    await waitFor(page, 'the modal to close', () => !document.querySelector('.modal-overlay'));

    await bottomNav(page, 'Workout');
    const card = await readDeckCard(page, 'Lat Pulldown');
    ok(card.last.indexOf('110') !== -1 && card.last.indexOf('8') !== -1,
        label + ': the card\'s "Last:" line shows 110 × 8, got: ' + JSON.stringify(card.last));
    ok(card.weightValue !== '',
        label + ': the weight input is pre-filled from the repaired rows');
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, NOW);
        await page.evaluateOnNewDocument(countHistoryWrites);
        const url = server.url + '/index.html';
        await page.goto(url, { waitUntil: 'networkidle0' });

        const seedNamespaced = {
            fn: (ns, cfg, hist, sched, setup) => {
                localStorage.setItem(ns + 'gymExerciseConfig', JSON.stringify(cfg));
                localStorage.setItem(ns + 'gymWorkoutHistory', JSON.stringify(hist));
                localStorage.setItem(ns + 'gymScheduleConfig', JSON.stringify(sched));
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                if (setup) {
                    localStorage.setItem(ns + 'gymSetupCompleted',
                        JSON.stringify({ version: 1, completed: true }));
                }
            },
        };

        // --- 1. Reshaped rows are repaired on load ---------------------------
        await freshLoad(page, url, { ...seedNamespaced,
            args: [NS, config(), reshapedHistory(), schedule(), true] });
        const repaired = JSON.parse((await readStore(page)).history);
        eq(repaired.map(w => w.day), [2, 2], '1: every reshaped row gains day from workoutDayNumber');
        const lat = repaired[0].exercises[0];
        eq({ weight: lat.weight, reps: lat.reps, type: lat.type }, { weight: '110', reps: '8', type: 'standard' },
            '1: the exercise gains flat weight, reps and type');
        eq({
            workoutDayNumber: repaired[0].workoutDayNumber,
            dayOfWeek: repaired[0].dayOfWeek,
            coachNote: repaired[0].coachNote,
            values: lat.values,
            typeId: lat.typeId,
            mystery: lat.mystery,
            order: lat.order,
        }, {
            workoutDayNumber: 2, dayOfWeek: 'Monday', coachNote: 'keep me',
            values: { weight: '110', reps: '8' }, typeId: 'standard', mystery: 42, order: 0,
        }, '1: the repair keeps every field the row and exercise already had');
        await checkRepairedScreens(page, '1');

        // --- 2. Reshaped rows arriving through Import ------------------------
        await freshLoad(page, url, { ...seedNamespaced,
            args: [NS, config(), [], schedule(), true] });
        await page.evaluate(() => document.querySelector('.settings-btn').click());
        await waitFor(page, 'the Settings file input', () => !!document.querySelector('input[type="file"]'));
        await page.evaluate((backup) => {
            const input = document.querySelector('input[type="file"]');
            const dt = new DataTransfer();
            dt.items.add(new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' }));
            input.files = dt.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }, { workoutHistory: reshapedHistory(), schedule: schedule(), exerciseConfig: config() });
        await waitFor(page, 'the imported history to be saved', (ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
            return h.length === 2;
        }, NS);
        const imported = JSON.parse((await readStore(page)).history);
        eq(imported.map(w => [w.day, w.exercises[0].weight]), [[2, '110'], [2, '100']],
            '2: imported reshaped rows are saved repaired');
        await page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('.modal-btn'))
                .find(b => b.textContent.trim() === 'Close');
            if (btn) btn.click();
        });
        await waitFor(page, 'the modal to close', () => !document.querySelector('.modal-overlay'));
        await checkRepairedScreens(page, '2');

        // --- 3. Current rows, no gymSetupCompleted ---------------------------
        await freshLoad(page, url, { ...seedNamespaced,
            args: [NS, config(), currentHistory(), schedule(), false] });
        const afterNoSetup = await readStore(page);
        eq(afterNoSetup.history, JSON.stringify(currentHistory()),
            '3: current-shape history is byte-identical after a load without gymSetupCompleted');
        eq(afterNoSetup.schedule, JSON.stringify(schedule()),
            '3: the existing schedule is not replaced by the default');

        // --- 4. Bare un-namespaced history ------------------------------------
        const oldDayRows = [
            { date: TUE, day: 2, week: 1, submitted: true,
              exercises: [{ id: 'lat', name: 'Lat Pulldown', category: 'Pull', type: 'standard', weight: '110', reps: '8' }] },
            { date: MON, day: 2, week: 1, submitted: true,
              exercises: [{ id: 'lat', name: 'Lat Pulldown', category: 'Pull', type: 'standard', weight: '100', reps: '8' }] },
        ];
        await freshLoad(page, url, {
            fn: (rows) => localStorage.setItem('gymWorkoutHistory', JSON.stringify(rows)),
            args: [oldDayRows],
        });
        const fromBare = JSON.parse((await readStore(page)).history);
        eq(fromBare, oldDayRows, '4: a bare gymWorkoutHistory lands in the namespace in the current shape');
        await page.evaluate(() => localStorage.removeItem('gymWorkoutHistory'));

        // --- 5. Nothing to repair: no write ----------------------------------
        await page.evaluate(() => localStorage.clear());
        await page.evaluate(seedNamespaced.fn, NS, config(), currentHistory(), schedule(), true);
        const seeded = (await readStore(page)).history;
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        // Nothing to wait for: the absence of a write is the assertion, so
        // give the load's effects a moment to have run.
        await new Promise(r => setTimeout(r, 500));
        eq(await page.evaluate(() => window.__historyWrites), 0,
            '5: a load with nothing to repair never writes history');
        eq((await readStore(page)).history, seeded, '5: stored history is byte-identical');

        // --- 6. The repair function itself -----------------------------------
        const unit = await page.evaluate((current, reshaped) => {
            const sameArray = repairReshapedHistory(current) === current;
            const once = repairReshapedHistory(reshaped);
            const twice = repairReshapedHistory(once);
            const partial = repairReshapedHistory([{
                date: 'x', day: 3, exercises: [
                    { id: 'a', weight: '50', values: { weight: '40', reps: '5' }, typeId: 'cardio' },
                ],
            }])[0].exercises[0];
            return {
                sameArray,
                idempotent: twice === once,
                notMutated: reshaped[0].day === undefined && reshaped[0].exercises[0].weight === undefined,
                partial,
                nonArray: repairReshapedHistory(null),
            };
        }, currentHistory(), reshapedHistory());
        eq(unit.sameArray, true, '6: current-shape history comes back as the same array');
        eq(unit.idempotent, true, '6: repairing repaired history changes nothing');
        eq(unit.notMutated, true, '6: the input rows are not mutated');
        eq(unit.partial, { id: 'a', weight: '50', values: { weight: '40', reps: '5' }, typeId: 'cardio', reps: '5', type: 'cardio' },
            '6: an existing flat field wins over values; only missing fields are added');
        eq(unit.nonArray, null, '6: a missing history passes through');

        eq(errors, [], 'no console errors');
        console.log('PASS: reshaped history rows are repaired, and current rows are left alone.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
