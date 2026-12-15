// What this test covers
// ----------------------
// Jessi's weekday map, and the rule for when a revision may rewrite it.
//
// Since revision 20 (Nov 2026) his program is two days again, Anterior and
// Posterior. His Day comes from the JESSI_SPLIT_SCHEDULE constant (ticket #60),
// not from this saved map, which only has to fit two days so nothing that
// reads it breaks.
// migrateJessiSplit rewrites the schedule only when it no longer fits the
// program (missing, the wrong number of days, or a weekday pointing past the
// last day). Pinned, through the real app:
//
//   1. A Full Body device (revision 19) holds a ONE-day map. Crossing to 20
//      rewrites it to a two-day map, all seven weekdays, no weekday past day 2.
//   2. A change he makes afterwards, taking Friday off, survives the next load,
//      because the map still fits the program.
//   3. A device whose saved map already fits two days (a revision-13 device
//      with its old Anterior/Posterior map) keeps that map exactly, while its
//      program still becomes the new two days from a clean slate.
//   4. On a Monday (clock pinned) his first Day is the constant's Anterior and
//      his deck shows no day pill.
//
// To verify this test is real: make migrateJessiSplit always return a
// schedule. (2) and (3) fail with the map rewritten.

const { start } = require('web-test-kit/lib/server');
const { launch, waitForApp, attachConsole } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { readDeckNames } = require('../lib/deck');
const { setNow } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT, publicAppSource } = require('../lib/paths');

const NS = 'gym-local:';
const MONDAY = '2026-11-23T12:00:00-07:00';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FULL_BODY_MAP = DAYS.map(d => [d, 1]);
// What a revision-13 device carries: a valid two-day map of his own.
const OLD_MAP = [['Monday', 2], ['Tuesday', 1], ['Wednesday', 2], ['Thursday', 1],
    ['Friday', 2], ['Saturday', 1], ['Sunday', 1]];

const ANTERIOR_FIRST = ['Chest Flies', 'Low to High Flies', 'High to Low Flies', 'Chest Press'];

const row = (category, order) => (name) => ({
    id: 'j-' + name.toLowerCase().replace(/\s+/g, '-'), name, category, order,
    typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
});

function fullBodyConfig() {
    const names = ['Chest Flies', 'Chest Press', 'Incline Chest Press', 'Recline Curls', 'Leg Extensions'];
    return {
        version: 2, categories: ['Full Body'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 19,
        days: { 1: names.map((n, i) => row('Full Body', i)(n)) },
    };
}
function rev13Config() {
    return {
        version: 2, categories: ['Anterior', 'Posterior'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 13,
        days: {
            1: ['Tricep Extensions', 'Chest Press'].map((n, i) => row('Anterior', i)(n)),
            2: ['Recline Curls', 'Calf Raises'].map((n, i) => row('Posterior', i)(n)),
        },
    };
}

const scheduleFrom = (map, total) => ({
    version: 2, totalWorkoutDays: total, scheduleIsExplicit: true,
    workoutDays: map.map(([dayOfWeek, workoutDayNumber]) => ({ dayOfWeek, workoutDayNumber })),
});

const readSaved = (page) => page.evaluate((ns) => {
    const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
    const sched = JSON.parse(localStorage.getItem(ns + 'gymScheduleConfig'));
    return {
        splitRevision: cfg.splitRevision,
        days: Object.keys(cfg.days).map(k => cfg.days[k].length),
        schedule: sched.workoutDays.map(d => [d.dayOfWeek, d.workoutDayNumber]),
        total: sched.totalWorkoutDays,
        explicit: sched.scheduleIsExplicit,
    };
}, NS);

async function reload(page) {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

async function seedAndLoad(page, config, schedule) {
    await seedPublicApp(page, { exerciseConfig: config, workoutHistory: [], schedule });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await reload(page);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, MONDAY);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        // --- 1. The one-day map is replaced by a two-day one --------------------
        await seedAndLoad(page, fullBodyConfig(), scheduleFrom(FULL_BODY_MAP, 1));
        const saved = await readSaved(page);
        const m = publicAppSource().match(/const JESSI_SPLIT_REVISION\s*=\s*(\d+)/);
        eq(saved.splitRevision, Number(m[1]), 'stamped with the current revision');
        eq(saved.days, [11, 11], 'two days of eleven');
        eq(saved.schedule.map(([d]) => d), DAYS, 'all seven weekdays');
        ok(saved.schedule.every(([, n]) => n === 1 || n === 2), 'none points past day 2');
        eq([saved.total, saved.explicit], [2, true], 'two days, explicit');

        // --- 4. Monday: the constant's Anterior first, no pills ---------------
        const pills = await page.evaluate(() =>
            Array.from(document.querySelectorAll('.day-pill')).map(p => p.textContent.trim()));
        eq(pills, [], 'his deck has no day pill');
        eq((await readDeckNames(page)).slice(0, 4), ANTERIOR_FIRST, 'on a Monday his first Day is Anterior');

        // --- 2. His own change afterwards sticks ---------------------------------
        await page.evaluate((ns) => {
            const s = JSON.parse(localStorage.getItem(ns + 'gymScheduleConfig'));
            s.workoutDays = s.workoutDays.filter(d => d.dayOfWeek !== 'Friday');
            localStorage.setItem(ns + 'gymScheduleConfig', JSON.stringify(s));
        }, NS);
        await reload(page);
        const after = await readSaved(page);
        eq(after.schedule.map(([d]) => d).includes('Friday'), false,
            'a day he takes off after the switch stays off: the map still fits the program');

        // --- 3. A map that already fits two days is left exactly as it is -------
        await seedAndLoad(page, rev13Config(), scheduleFrom(OLD_MAP, 2));
        const kept = await readSaved(page);
        eq(kept.days, [11, 11], 'the program is the new two days');
        eq(kept.schedule, OLD_MAP, 'his own two-day map is untouched');

        eq(errors, [], 'no console errors');
        console.log("PASS: Jessi's weekday map is rewritten only when it no longer fits his program.");
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
