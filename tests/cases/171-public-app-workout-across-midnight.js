// What this test covers
// ----------------------
// The training day ends at 4 am, not midnight (ticket #69, found by #47). A
// client who logs at 23:50 and carries on after midnight is still in the
// same workout:
//   1. A set logged at 00:10 joins the workout started at 23:50 instead of
//      starting a second session, so the saved history holds one record, dated
//      by its start, and History shows one card for it.
//   2. Submit Day at 00:12 finds that workout, submits it and raises no
//      alert (an alert used to say "Please log at least one exercise first!"
//      and froze the page).
//   3. Just before 04:00 a set still joins the unsubmitted workout from the
//      night before; at 04:00 the training day rolls over and the next set
//      starts a new one.
//
// Every page shares one browser profile, so each time of night is a fresh
// page with its own pinned clock over the same saved data.
//
// To verify this test is real: in trainingDay (js/trainingDay.js) shift by 5
// hours instead of 4 and (3) fails at 04:00; shift by 3 and (3) fails at
// 03:59; shift by 0 and (1) fails; rewrite the workout's date to the new
// set's time when it joins and (1) fails on the start instant.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { logCardById, submitDay, readHistorySessions, bottomNav } = require('../lib/deck');
const { eq, ok } = require('../lib/assert');
const { setNow, daysAgo } = require('../lib/clock');

const NS = 'gym-local:';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LATE = '2026-11-25T23:50:00-07:00';
const AFTER_MIDNIGHT = '2026-11-26T00:10:00-07:00';
const SUBMIT_AT = '2026-11-26T00:12:00-07:00';
const BEFORE_4 = '2026-11-26T03:59:00-07:00';
const AT_4 = '2026-11-26T04:00:00-07:00';

const ROSTER = { 1: ['a1', 'a2', 'a3', 'a4', 'a5'], 2: ['p1', 'p2', 'p3', 'p4', 'p5'] };

// Day 1 on every weekday: the Day never moves under the case.
function schedule() {
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: DAY_NAMES.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    };
}

function config() {
    const mk = (day, cat) => ROSTER[day].map((id, order) => ({
        id, name: cat + ' ' + (order + 1), category: cat, order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    }));
    return {
        version: 2, categories: ['Front', 'Back'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        days: { 1: mk(1, 'Front'), 2: mk(2, 'Back') },
    };
}

// One earlier session so every card has a weight to log.
function history() {
    const d = new Date(daysAgo(LATE, 7));
    return [1, 2].map(day => ({
        date: new Date(d.getTime() + day * 3600000).toISOString(), day, week: 1, submitted: true, plateauBusters: [],
        exercises: ROSTER[day].map(id => ({ id, name: id, type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 })),
    }));
}

const records = (page) => page.evaluate((ns) => {
    const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
    return h.filter(w => !w.submitted || w.exercises.some(e => e.loggedAt))
        .map(w => ({ date: w.date, submitted: !!w.submitted,
                     logged: w.exercises.filter(e => e.loggedAt).map(e => e.id) }));
}, NS);

// The workout's start is the 23:50 set, not a later rewrite: the clock ticks
// on from the pinned instant, so the stored start is a few seconds past it.
const startedAtLate = (iso) => {
    const ms = new Date(iso) - new Date(LATE);
    return ms >= 0 && ms < 5 * 60000;
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    const alerts = [];
    const at = async (now, { seed = false } = {}) => {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        page.on('dialog', async (d) => { alerts.push(d.message()); await d.dismiss(); });
        await setNow(page, now);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        if (seed) {
            await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: history(), schedule: schedule() });
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await page.reload({ waitUntil: 'networkidle0' });
        }
        await waitForApp(page);
        await waitFor(page, 'the deck to render', () => !!document.querySelector('.deck .card[data-exercise-id]'));
        return { page, errors };
    };
    const logged = async (page, n) => waitFor(page, `${n} logged sets in history`, (ns, n) => {
        const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
        return h.reduce((s, w) => s + w.exercises.filter(e => e.loggedAt).length, 0) === n;
    }, NS, n);

    try {
        // === Logged at 23:50 =============================================
        let { page } = await at(LATE, { seed: true });
        ok(await logCardById(page, 'a1'), 'logged a1 at 23:50');
        await logged(page, 1);
        await page.close();

        // === 1. A set at 00:10 joins that workout =======================
        let errors;
        ({ page, errors } = await at(AFTER_MIDNIGHT));
        ok(await logCardById(page, 'a2'), 'logged a2 at 00:10');
        await logged(page, 2);
        let recs = await records(page);
        eq(recs.length, 1, 'one workout, not a second session on the new date');
        eq(recs[0].logged, ['a1', 'a2'], 'holding both sets');
        ok(startedAtLate(recs[0].date), 'dated by when it started, 23:50 on the 25th, not rewritten to the 00:10 set');
        await bottomNav(page, 'History');
        const cards = await readHistorySessions(page, (i) => i.querySelectorAll('.history-exercise').length);
        eq(cards.length, 3, 'History shows the two seeded sessions and one card for the workout');
        eq(errors, [], 'no console errors');
        await page.close();

        // === 2. Submit Day at 00:12 ======================================
        ({ page } = await at(SUBMIT_AT));
        ok(await submitDay(page), 'Submit Day clicked at 00:12');
        await waitFor(page, 'the workout to be submitted', (ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
            return h.some(w => w.submitted && w.exercises.some(e => e.id === 'a1' && e.loggedAt));
        }, NS);
        eq(alerts, [], 'no alert');
        recs = await records(page);
        eq(recs.length, 1, 'still one workout');
        ok(recs[0].submitted, 'and it is submitted');
        ok(startedAtLate(recs[0].date), 'still dated by its start, 23:50 on the 25th');
        await page.close();

        // === 3. 04:00 rolls the training day over =======================
        // A fresh unsubmitted workout from the night before.
        ({ page } = await at(LATE));
        await page.evaluate((ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'));
            const w = h.find(x => x.submitted && x.exercises.some(e => e.loggedAt));
            w.submitted = false;
            localStorage.setItem(ns + 'gymWorkoutHistory', JSON.stringify(h));
        }, NS);
        await page.close();

        ({ page } = await at(BEFORE_4));
        ok(await logCardById(page, 'a3'), 'logged a3 at 03:59');
        await logged(page, 3);
        eq((await records(page)).length, 1, 'at 03:59 the set still joins the night before\'s workout');
        await page.close();

        ({ page } = await at(AT_4));
        ok(await logCardById(page, 'a4'), 'logged a4 at 04:00');
        await logged(page, 4);
        recs = await records(page);
        eq(recs.length, 2, 'at 04:00 the set starts a new workout');
        eq(recs.map(r => r.logged), [['a4'], ['a1', 'a2', 'a3']], 'the new one holds a4 and the old one keeps its three');
        await page.close();

        console.log('PASS: a workout across midnight stays one workout and submits; 4 am rolls the day over.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
