// What this test covers
// ----------------------
// Jessi's phone crossing from revision 19 (his Full Body program) to revision
// 20, Josh's Anterior/Posterior program, through the real app. The browser
// half of test 126.
//
// The seed is his device as it stands: one "Full Body" day of his old
// movements (his own ids, one he added himself), a submitted Full Body session
// from last week, and an UNSUBMITTED Full Body session from today.
//
// Pinned, on the first load of the new build:
//   1. Exactly the 22 table movements on two days, Anterior then Posterior, in
//      table order: no Full Body movement left over, nothing added.
//   2. The unsubmitted session from today is closed (submitted), so the new
//      Anterior Day does not log into the old Full Body session.
//   3. The old sessions are kept, byte for byte apart from that closing.
//   4. A second load changes nothing.
//
// To verify this test is real: leave JESSI_SPLIT_REVISION at 19. Nothing
// migrates and (1) fails.

const { start } = require('web-test-kit/lib/server');
const { launch, waitForApp, attachConsole } = require('../lib/browser');
const { readDeckNames } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { setNow } = require('web-test-kit/lib/clock');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT, publicAppSource } = require('../lib/paths');

const NS = 'gym-local:';
// His Day comes from his weekday map (Monday: Anterior), so the page clock is
// pinned to a Monday.
const MONDAY = '2026-11-23T12:00:00-07:00';

const ANTERIOR = ['Chest Flies', 'Low to High Flies', 'High to Low Flies', 'Chest Press',
    'Tricep Extensions', 'Lateral Raises', 'Overhead Tricep Extensions', 'Lu Raises', 'JM Press',
    'Leg Extensions', 'Squats'];
const POSTERIOR = ['Recline Curls', 'Preacher Curls', 'Supinations', 'Wrist Curls',
    'Sagittal Pulldowns', 'Frontal Pulldowns', 'Ab Crunches', 'Kelso Shrugs', 'Reverse Wrist Curls',
    'Stiff Legged Deadlift', 'Calf Raises'];

// His old Full Body ids (Chest Flies and Leg Extensions carry over by name).
const OLD = [
    ['8acc159e-fc2a-4d5a-9c61-e75908ca1928', 'Chest Flies'],
    ['93de12cc-1835-4d83-bf75-b4335a4ff35a', 'Incline Chest Press'],
    ['d989eb9d-921d-4135-8e72-57006d76e3e3', 'Recline Curls'],
    ['f6dde47c-e085-485a-b446-a4d1cfd566f1', 'Leg Press'],
    ['own-face-pulls', 'Face Pulls'],
];

const config = () => ({
    version: 2, categories: ['Full Body'], minimalistPrTracking: true,
    repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 19,
    days: { 1: OLD.map(([id, name], i) => ({
        id, name, category: 'Full Body', order: i, typeId: 'standard', sets: 1,
        minReps: 6, maxReps: 8, loadType: 'pin', increment: 1.25,
    })) },
});

const schedule = () => ({
    version: 2, totalWorkoutDays: 1, scheduleIsExplicit: true,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
});

// An ISO time `daysBack` days before MONDAY at `hour` (Phoenix, no DST).
const at = (daysBack, hour) => new Date(Date.parse(MONDAY) - daysBack * 864e5 + (hour - 12) * 36e5).toISOString();
const rows = (w) => OLD.slice(0, 3).map(([id, name]) => ({ id, name, weight: w, reps: '7' }));

const readState = (page) => page.evaluate((ns) => {
    const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
    return {
        rev: cfg.splitRevision,
        categories: cfg.categories,
        names: Object.keys(cfg.days).map(k => cfg.days[k].map(e => e.name)),
        history: JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory')),
    };
}, NS);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, MONDAY);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        const lastWeek = workoutEntry({ date: at(7, 9), day: 1, exercises: rows('30') });
        const today = workoutEntry({ date: at(0, 6), day: 1, submitted: false, exercises: rows('35').slice(0, 1) });
        await seedPublicApp(page, {
            exerciseConfig: config(), workoutHistory: [lastWeek, today], schedule: schedule(),
        });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        const s = await readState(page);
        eq(s.rev, Number(publicAppSource().match(/const JESSI_SPLIT_REVISION\s*=\s*(\d+)/)[1]), 'stamped');
        eq(s.categories, ['Anterior', 'Posterior'], 'named Anterior and Posterior');
        eq(s.names, [ANTERIOR, POSTERIOR], 'exactly the 22 table movements: no old one left, no extra');

        eq(s.history.length, 2, 'both old sessions are kept');
        eq(s.history.map(w => w.submitted), [true, true], "today's open Full Body session is closed");
        eq(s.history[0].exercises, lastWeek.exercises, 'the old rows are untouched');
        eq(s.history[1].exercises, today.exercises, "and so are today's");
        eq((await readDeckNames(page)).slice(0, 4), ANTERIOR.slice(0, 4), 'the deck opens on Anterior, Monday\'s Day');

        // A second load changes nothing.
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const s2 = await readState(page);
        eq(s2.history.map(w => [w.submitted, w.exercises]), s.history.map(w => [w.submitted, w.exercises]), "a second load leaves history alone");
        eq([s2.rev, s2.names], [s.rev, s.names], "a second load changes nothing");

        eq(errors, [], 'no console errors');
        console.log('PASS: a Full Body device crosses to exactly the Anterior/Posterior table.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
