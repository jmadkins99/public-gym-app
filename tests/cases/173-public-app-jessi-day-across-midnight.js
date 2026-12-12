// What this test covers
// ----------------------
// Jessi's weekday Day and his day lock follow the 4 am training day (ticket
// #69), so his Day does not change partway through a late workout. His map
// (JESSI_SPLIT_SCHEDULE) says Tuesday Posterior, Wednesday Anterior:
//   1. At 00:10 on Wednesday, with no session, he is still on Tuesday's
//      Posterior; at 03:59 too; at 04:00 Wednesday's Anterior takes over.
//   2. An unsubmitted Posterior session started Tuesday 23:50 still locks his
//      Day at 00:10 Wednesday (the Settings toggle is locked and the deck is
//      on Posterior), and at 04:00 the lock is gone and the toggle is free.
//
// To verify this test is real: in getJessiLockedDay compare with the calendar
// date again (date.toDateString()) and (2) fails at 00:10; read the weekday in
// getJessiDefaultDay from date.getDay() again and (1) fails at 00:10.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE } = require('../lib/deck');
const { eq, ok } = require('../lib/assert');
const { setNow } = require('../lib/clock');

const NS = 'gym-local:';
const ROSTER = { 1: ['a1', 'a2', 'a3'], 2: ['p1', 'p2', 'p3'] };
const STARTED = '2026-11-24T23:50:00-07:00';          // Tuesday night
const AFTER_MIDNIGHT = '2026-11-25T00:10:00-07:00';
const BEFORE_4 = '2026-11-25T03:59:00-07:00';
const AT_4 = '2026-11-25T04:00:00-07:00';

function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: dayOfWeek === 'Tuesday' ? 1 : 2 })),
    };
}

function config() {
    const cats = { 1: 'Anterior', 2: 'Posterior' };
    const mk = (day) => ROSTER[day].map((id, order) => ({
        id, name: cats[day] + ' ' + (order + 1), category: cats[day], order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    }));
    return {
        version: 2, categories: ['Anterior', 'Posterior'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 99,
        days: { 1: mk(1), 2: mk(2) },
    };
}

const openSession = () => ({
    date: new Date(STARTED).toISOString(), day: 2, week: 1, submitted: false, plateauBusters: [],
    exercises: ROSTER[2].map((id, i) => ({
        id, name: id, type: 'standard', weight: i === 0 ? '100' : '', reps: i === 0 ? '6' : '', minReps: 5, maxReps: 8,
    })),
});

const activeDay = (page) => page.evaluate((sel) => {
    const card = document.querySelector(sel + ' .card[data-exercise-id]');
    const id = card && card.getAttribute('data-exercise-id');
    return id ? (id[0] === 'a' ? 1 : 2) : null;
}, ACTIVE);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    const open = async (now, history) => {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
        await setNow(page, now);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: history, schedule: schedule() });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await waitFor(page, 'the first card of the Day to render', (sel) => !!document.querySelector(sel + ' .card[data-exercise-id]'), ACTIVE);
        return { page, errors };
    };
    const toggleLocked = async (page) => {
        await page.evaluate(() => document.querySelector('.settings-btn').click());
        await waitFor(page, 'Settings to open', () => !!document.querySelector('[data-jessi-day-toggle]'));
        return page.evaluate(() => document.querySelector('[data-jessi-day-toggle]').hasAttribute('data-locked'));
    };

    try {
        // === 1. The map follows the training day ========================
        for (const [now, want, label] of [
            [AFTER_MIDNIGHT, 2, '00:10 Wednesday is still Tuesday\'s Posterior'],
            [BEFORE_4, 2, '03:59 Wednesday is still Tuesday\'s Posterior'],
            [AT_4, 1, '04:00 Wednesday is Wednesday\'s Anterior'],
        ]) {
            const { page, errors } = await open(now, []);
            eq(await activeDay(page), want, label);
            eq(errors, [], 'no console errors');
            await page.close();
        }

        // === 2. The lock follows it too ================================
        {
            const { page } = await open(AFTER_MIDNIGHT, [openSession()]);
            eq(await activeDay(page), 2, 'the Tuesday night session holds Posterior at 00:10');
            ok(await toggleLocked(page), 'and locks the Settings toggle');
            await page.close();
        }
        {
            const { page } = await open(AT_4, [openSession()]);
            eq(await activeDay(page), 1, 'at 04:00 the lock is gone and Wednesday\'s Anterior opens');
            ok(!(await toggleLocked(page)), 'and the toggle is free');
            await page.close();
        }

        console.log('PASS: Jessi\'s Day and lock follow the 4 am training day.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
