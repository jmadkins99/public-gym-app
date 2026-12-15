// What this test covers
// ----------------------
// History is a swipe deck of History cards (ticket #26, F14 and F15): one card
// per calendar date from the first session through today, on the shared swipe
// rail, opening on the newest session.
//
// The page clock is pinned to Wed 2026-11-25 20:00 Phoenix, so the dates below
// do not depend on when the suite runs. Seeded sessions:
//   Wed 11-18  Day 1                     (the first session: the deck's start)
//   Fri 11-20  Day 1 at 09:00, timed     (two sessions on one date)
//              Day 2 at 18:00
//   Wed 11-25 (today) has none, so it is a rest day.
//
//   1. Opening: History opens on Fri 11-20, the newest session, not on today
//      (a rest day). A future-dated, an undated and an unparseable session do
//      not count, checked on the helper directly.
//   2. One card per date: 8 cards, 11-18 through 11-25, the gap days reading
//      "No workout".
//   3. Two sessions on one date: both show on the 11-20 card, each with its
//      own day label and its own Edit gear, and the second gear edits the
//      second session (the Day 2 roster, not Day 1's).
//   4. Timing on the card: the timed session shows its per-exercise time and
//      its total; the untimed ones show none.
//   5. The controls: 1-day arrows and 7-day jumps move across rest days and
//      stop at both ends; a swipe moves one date.
//
// To verify this test is real: open History on today and 1 fails; keep one
// session per date (a Map overwrite) and 3 fails; take the date from
// `workout.week` and 2 fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { setNow } = require('web-test-kit/lib/clock');
const { seedPublicApp, jessiDefaultSchedule, DEFAULT_NS } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { bottomNav, swipe, historyPress, historyShown, HISTORY_ACTIVE } = require('../lib/deck');

const NOW = '2026-11-25T20:00:00-07:00';
// Phoenix wall-clock time on November `day`, as an ISO string (UTC-7, no DST).
const at = (day, hour, min = 0) => new Date(Date.UTC(2026, 10, day, hour + 7, min)).toISOString();

const ex = (id, name, category, order) => ({
    id, name, category, order, typeId: 'standard', sets: 3, minReps: 5, maxReps: 8, loadType: 'pin',
});
const config = () => ({
    version: 2,
    days: {
        1: [ex('a1', 'Chest Press', 'Push', 0), ex('a2', 'Incline Press', 'Push', 1)],
        2: [ex('b1', 'Lat Pulldown', 'Pull', 0)],
    },
    categories: ['Push', 'Pull'],
});
const row = (id, name, category, weight, reps, extra = {}) =>
    ({ id, name, category, type: 'standard', weight, reps, minReps: 5, maxReps: 8, ...extra });

const HISTORY = [
    { date: at(18, 12), day: 1, week: 1, submitted: true, plateauBusters: [],
      exercises: [row('a1', 'Chest Press', 'Push', '100', '6')] },
    { date: at(20, 9), day: 1, week: 2, submitted: true, plateauBusters: [],
      exercises: [row('a1', 'Chest Press', 'Push', '105', '6',
          { startedAt: at(20, 9, 0), loggedAt: at(20, 9, 6) })] },
    { date: at(20, 18), day: 2, week: 2, submitted: true, plateauBusters: [],
      exercises: [row('b1', 'Lat Pulldown', 'Pull', '120', '8')] },
];

const readCard = (page) => page.evaluate((sel) => {
    const card = document.querySelector(sel + ' .history-card');
    return {
        date: card.getAttribute('data-history-date'),
        rest: !!card.querySelector('.history-rest') && card.querySelector('.history-rest').textContent.trim(),
        sessions: Array.from(card.querySelectorAll('.history-item')).map((item) => ({
            label: item.querySelector('.history-day-label').firstChild.textContent.trim(),
            gears: item.querySelectorAll('button[aria-label="Edit workout"]').length,
            rows: Array.from(item.querySelectorAll('.history-exercise')).map((r) => [
                r.querySelector('.history-exercise-name').textContent.trim(),
                r.querySelector('.history-exercise-data > div').textContent.trim(),
                (r.querySelector('[data-history-time]') || {}).textContent || null,
            ]),
            total: (item.querySelector('[data-history-total]') || {}).textContent || null,
        })),
    };
}, HISTORY_ACTIVE);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844 });
        const errors = attachConsole(page);
        await setNow(page, NOW);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, {
            exerciseConfig: config(),
            schedule: jessiDefaultSchedule(),
            workoutHistory: HISTORY,
        });
        await page.evaluate((ns) =>
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now())), DEFAULT_NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        // === 1. Opens on the newest session ===============================
        const keys = await page.evaluate((a, b, c, d) => {
            const today = new Date();
            const s = (date) => ({ date, day: 1, exercises: [] });
            return [
                historyOpeningDateKey([s(a), s(b), s(null), s('not a date'), s(c)], today),
                historyOpeningDateKey([s(null), s(c)], today),
                historyOpeningDateKey([], today),
            ];
        }, at(18, 12), at(20, 9), at(30, 12), null);
        eq(keys, ['2026-11-20', '2026-11-25', '2026-11-25'],
            'the opening date is the newest session on or before today: a future-dated, an ' +
            'undated and an unparseable session do not count, and with none it is today');

        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });
        eq(await historyShown(page), '2026-11-20',
            'History opens on the newest session, not on today (a rest day)');

        // === 3 + 4. Two sessions on one date, with their timing ===========
        const friday = await readCard(page);
        eq(friday.sessions.map(s => [s.label, s.gears]), [['Push', 1], ['Pull', 1]],
            'both sessions of the date show, each with its own day label and its own Edit gear');
        eq(friday.sessions[0].rows, [
            ['Chest Press', '105lbs × 6', '6:00'],
            ['Incline Press', 'NA', null],
        ], 'the timed session lists its rows, with the exercise time under the weight');
        eq(friday.sessions[0].total, ' · 6m', 'and its total at the gym after the day label');
        eq(friday.sessions[1].rows, [['Lat Pulldown', '120lbs × 8', null]],
            'the second session lists its own rows, with no time since it was never timed');
        eq(friday.sessions[1].total, null, 'and no total');

        await page.evaluate((sel) => {
            const gears = document.querySelectorAll(sel + ' button[aria-label="Edit workout"]');
            gears[1].click();
        }, HISTORY_ACTIVE);
        await page.waitForSelector('.modal', { timeout: 8000 });
        const edited = await page.evaluate(() => document.querySelector('.modal').textContent);
        ok(/Lat Pulldown/.test(edited) && !/Chest Press/.test(edited),
            'the second gear edits the second session (Day 2), not the first');
        await page.evaluate(() => document.querySelector('.modal-overlay').click());
        await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });

        // === 5. The controls move across rest days ========================
        ok(await historyPress(page, 'Next day'), 'Next day is enabled from Fri');
        const sat = await readCard(page);
        eq([sat.date, sat.rest, sat.sessions.length], ['2026-11-21', 'No workout', 0],
            'the day after the last session is a rest day reading "No workout"');

        ok(await historyPress(page, 'Week →'), 'Week → is enabled');
        eq(await historyShown(page), '2026-11-25',
            'a 7-day jump past the end stops on today, the last card');
        eq([await historyPress(page, 'Next day'), await historyPress(page, 'Week →')], [false, false],
            'and neither forward control moves past today');
        ok((await readCard(page)).rest === 'No workout', 'today, with no session, is a rest day');

        ok(await historyPress(page, '← Week'), '← Week is enabled from today');
        eq(await historyShown(page), '2026-11-18', 'seven days back is the first session\'s date');
        eq([await historyPress(page, 'Previous day'), await historyPress(page, '← Week')], [false, false],
            'and neither back control moves before the first session');

        // === 2. One card per date, first session through today ============
        const seen = [];
        do { seen.push(await historyShown(page)); } while (await historyPress(page, 'Next day'));
        eq(seen, ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22',
            '2026-11-23', '2026-11-24', '2026-11-25'],
            'one card per calendar date, the gaps included, first session through today');

        // A swipe moves one date, like the arrows.
        await swipe(page, 220, 0, { steps: 4, settle: 500 });
        eq(await historyShown(page), '2026-11-24', 'swiping right goes to the previous date');
        await swipe(page, -220, 0, { steps: 4, settle: 500 });
        eq(await historyShown(page), '2026-11-25', 'swiping left goes to the next');

        // Back on the tab, the deck opens on the newest session again.
        await bottomNav(page, 'Workout');
        await bottomNav(page, 'History');
        eq(await historyShown(page), '2026-11-20', 'a fresh visit to History opens on the newest session again');

        eq(errors, [], `no console errors (got: ${JSON.stringify(errors)})`);
        console.log('PASS: History is a deck of date cards that opens on the newest session.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch((err) => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
