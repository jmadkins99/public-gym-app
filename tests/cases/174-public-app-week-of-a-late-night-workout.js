// What this test covers
// ----------------------
// A workout's week agrees between the save and the reload (ticket #69). The
// first set of a workout started Monday 02:00 belongs to the training day
// Sunday, but the week is a calendar week: the save used to number it from the
// training day (Sunday, the week before), and the load-time recalculation, which
// reads the stored date, then moved it to the week of Monday.
//   1. The workout saved at Monday 02:00 carries the week of Monday (week 2,
//      the history's first workout being in week 1).
//   2. After a reload the load-time recalculation leaves it there.
//
// To verify this test is real: in logExercise (App.jsx) number the week from
// today (the training day) instead of the new Date(timestamp) and (1) fails
// with week 1.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { logCardById } = require('../lib/deck');
const { eq, ok } = require('../lib/assert');
const { setNow } = require('../lib/clock');

const NS = 'gym-local:';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONDAY_2AM = '2026-11-23T02:00:00-07:00';
const FIRST_WORKOUT = '2026-11-18T12:00:00-07:00';     // Wednesday of the week before
const IDS = ['a1', 'a2', 'a3'];

const schedule = () => ({
    version: 2, scheduleIsExplicit: true, totalWorkoutDays: 1,
    workoutDays: DAY_NAMES.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
});

const config = () => ({
    version: 2, categories: ['Front'], minimalistPrTracking: true,
    repsDropdown: { min: 5, max: 8 },
    days: { 1: IDS.map((id, order) => ({
        id, name: 'Front ' + (order + 1), category: 'Front', order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    })) },
});

const history = () => [{
    date: new Date(FIRST_WORKOUT).toISOString(), day: 1, week: 1, submitted: true, plateauBusters: [],
    exercises: IDS.map(id => ({ id, name: id, type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 })),
}];

const newestWeek = (page) => page.evaluate((ns) => {
    const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
    const w = h.find(x => !x.submitted);
    return w ? w.week : null;
}, NS);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, MONDAY_2AM);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: history(), schedule: schedule() });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await waitFor(page, 'the deck to render', () => !!document.querySelector('.deck .card[data-exercise-id]'));

        ok(await logCardById(page, 'a1'), 'logged a1 at Monday 02:00');
        await waitFor(page, 'the workout to be saved', (ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
            return h.some(w => !w.submitted && w.exercises.some(e => e.loggedAt));
        }, NS);
        eq(await newestWeek(page), 2, 'saved in the week of Monday, week 2');

        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await waitFor(page, 'the deck to render', () => !!document.querySelector('.deck .card[data-exercise-id]'));
        eq(await newestWeek(page), 2, 'and the reload leaves it in week 2');
        eq(errors, [], 'no console errors');
        await page.close();

        console.log('PASS: a Monday 2 am workout is numbered in Monday\'s week on save and on reload.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
