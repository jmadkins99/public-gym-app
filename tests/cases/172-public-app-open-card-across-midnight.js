// What this test covers
// ----------------------
// An open card keeps its start time across midnight (ticket #69). The anchor
// that times a set is stamped with the training day, which ends at 4 am:
//   1. A card opened at 23:58 is still open after a reload at 00:01, on the
//      same deck position, and logging it writes the original start, so its
//      duration spans the midnight.
//   2. A card opened at 00:30, after midnight, is still open at 01:00: the
//      anchor is stamped with the training day, not the calendar date.
//   3. At 04:00 the training day rolls over: an anchor stamped the night
//      before is dropped, so a reload opens nothing, as it did at midnight
//      before this change.
//
// Each time is a fresh page with its own pinned clock over the shared saved
// data, since a page's clock is fixed once installed.
//
// To verify this test is real: make the exerciseStartTimes
// loader in App.jsx compare with new Date().toDateString() again and (1) fails with
// the deck back on card one; stamp saveStartTimes with new Date().toDateString()
// and (2) fails with the deck back on card one.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { goToCardById, revealCard, isRevealed, logCard, deckPosition, startAnchors } = require('../lib/deck');
const { eq, ok } = require('../lib/assert');
const { setNow, daysAgo } = require('../lib/clock');

const NS = 'gym-local:';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const OPEN_AT = '2026-11-25T23:58:00-07:00';
const RELOAD_AT = '2026-11-26T00:01:00-07:00';
const OPEN_AFTER = '2026-11-26T00:30:00-07:00';
const RELOAD_AFTER = '2026-11-26T01:00:00-07:00';
const FOUR_AM = '2026-11-26T04:00:00-07:00';
const IDS = ['a1', 'a2', 'a3', 'a4', 'a5'];

function schedule() {
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 1,
        workoutDays: DAY_NAMES.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    };
}

function config() {
    return {
        version: 2, categories: ['Front'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        days: { 1: IDS.map((id, order) => ({
            id, name: 'Front ' + (order + 1), category: 'Front', order,
            typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
        })) },
    };
}

function history() {
    return [{
        date: daysAgo(OPEN_AT, 7), day: 1, week: 1, submitted: true, plateauBusters: [],
        exercises: IDS.map(id => ({ id, name: id, type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 })),
    }];
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    const at = async (now, { seed = false } = {}) => {
        const page = await browser.newPage();
        const errors = attachConsole(page);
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

    try {
        // === 1. Opened at 23:58, back at 00:01 ============================
        let { page, errors } = await at(OPEN_AT, { seed: true });
        await goToCardById(page, 'a3');
        await revealCard(page);
        ok(await isRevealed(page), 'opened a3 at 23:58');
        const anchor = (await startAnchors(page, NS)).a3;
        ok(anchor, 'the swipe up stamped an anchor');
        await page.close();

        ({ page, errors } = await at(RELOAD_AT));
        eq(await deckPosition(page), '3 of 5', 'after the reload at 00:01 the deck is back on card three');
        ok(await isRevealed(page), 'and it is still open');
        eq((await startAnchors(page, NS)).a3, anchor, 'with the original start stamp');
        ok(await logCard(page), 'logged a3');
        await waitFor(page, 'a3 to reach history', (ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
            return h.some(w => w.exercises.some(e => e.id === 'a3' && e.loggedAt));
        }, NS);
        const row = await page.evaluate((ns) => {
            const h = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'));
            return h.flatMap(w => w.exercises).find(e => e.id === 'a3' && e.loggedAt);
        }, NS);
        eq(row.startedAt, anchor, 'the log is timed from the 23:58 swipe');
        ok(new Date(row.loggedAt) - new Date(row.startedAt) >= 150000, 'so its duration spans the midnight');
        eq(errors, [], 'no console errors');
        await page.close();

        // === 2. Opened at 00:30, back at 01:00 ============================
        ({ page } = await at(OPEN_AFTER));
        await goToCardById(page, 'a5');
        await revealCard(page);
        ok(await isRevealed(page), 'opened a5 at 00:30');
        const anchorAfter = (await startAnchors(page, NS)).a5;
        ok(anchorAfter, 'the swipe up stamped an anchor');
        await page.close();

        ({ page } = await at(RELOAD_AFTER));
        eq(await deckPosition(page), '5 of 5', 'after the reload at 01:00 the deck is back on card five');
        ok(await isRevealed(page), 'and it is still open');
        eq((await startAnchors(page, NS)).a5, anchorAfter, 'with the original start stamp');
        await page.close();

        // === 3. At 04:00 the anchor is dropped ===========================
        ({ page } = await at(FOUR_AM));
        await page.evaluate((ns, date, stamp) => {
            localStorage.setItem(ns + 'exerciseStartTimes', JSON.stringify({ date, times: { a4: stamp } }));
        }, NS, 'Wed Nov 25 2026', anchor);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await waitFor(page, 'the deck to render', () => !!document.querySelector('.deck .card[data-exercise-id]'));
        eq(await deckPosition(page), '1 of 5', 'at 04:00 last night\'s anchor is not resumed');
        await page.close();

        console.log('PASS: an open card survives midnight with its start time and is dropped at 4 am.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
