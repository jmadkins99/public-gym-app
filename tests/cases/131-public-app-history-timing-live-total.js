// What this test covers
// ----------------------
// Case 130 for the PUBLIC app, on the History card (ticket #26: the card
// replaced the stopwatch modal): the card of TODAY'S UNSUBMITTED day reports
// time at the gym so far — first Weight Breakdown tap to now, ticking while
// the card is on screen — until 30 minutes pass with no log, and every other
// session, including a submitted one from today, still ends at its last log.
//
// The two apps carry their own copies of getSessionTiming and History, so the
// personal app's case says nothing about this one. The page's clock is frozen
// at noon today and moved only by the test, so the expected strings do not
// depend on the hour the suite runs at. Today's two sessions share one card.
//
//   1. Unsubmitted, today: 11:00 -> noon = "1h 0m 0s so far". Breaking the
//      live branch reads "40m" (the last log, 11:40).
//   2. Five seconds later it reads "1h 0m 5s so far" with no interaction: it
//      ticks.
//   3. Past 30 minutes since the last log (12:10:06) it falls back to the
//      last log, "40m", with no "so far". Dropping the cutoff reads
//      "1h 10m 6s".
//   4. Submitted, today: 07:00 -> 07:30 = "30m". Dropping the `submitted`
//      check reads a live figure.
//   5. The per-exercise times are the same either way: the live end moves the
//      total only.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp, jessiDefaultSchedule, DEFAULT_NS } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { bottomNav, HISTORY_ACTIVE } = require('../lib/deck');
const { pinnedDate } = require('../lib/default-clock');

function todayAt(hour, min = 0) {
    const d = pinnedDate();
    d.setHours(hour, min, 0, 0);
    return d;
}
const NOW = todayAt(12).getTime();
const iso = (hour, min) => todayAt(hour, min).toISOString();

const IN_PROGRESS = [
    { id: 'ex-a', name: 'Chest Press', category: 'Push', type: 'standard',
      weight: '200', reps: '6', startedAt: iso(11, 0), loggedAt: iso(11, 20) },
    { id: 'ex-b', name: 'Chest Flies', category: 'Push', type: 'standard',
      weight: '165', reps: '6', startedAt: iso(11, 35), loggedAt: iso(11, 40) },
];

const SUBMITTED = [
    { id: 'ex-a', name: 'Chest Press', category: 'Push', type: 'standard',
      weight: '195', reps: '6', startedAt: iso(7, 0), loggedAt: iso(7, 10) },
    { id: 'ex-b', name: 'Chest Flies', category: 'Push', type: 'standard',
      weight: '160', reps: '6', startedAt: iso(7, 25), loggedAt: iso(7, 30) },
];

function config() {
    return {
        version: 2,
        days: {
            1: [
                { id: 'ex-a', name: 'Chest Press', category: 'Push', typeId: 'standard',
                  sets: 1, minReps: 6, maxReps: 8, order: 0, loadType: 'plate-two-sided' },
                { id: 'ex-b', name: 'Chest Flies', category: 'Push', typeId: 'standard',
                  sets: 1, minReps: 6, maxReps: 8, order: 1, loadType: 'pin' },
            ],
        },
        categories: ['Push'],
    };
}

// The sessions on today's card, earliest first: [submitted, in progress].
const readSessions = (page) => page.evaluate((sel) =>
    Array.from(document.querySelectorAll(sel + ' .history-item')).map(item => ({
        total: (item.querySelector('[data-history-total]') || {}).textContent || null,
        times: Array.from(item.querySelectorAll('[data-history-time]')).map(t => [
            t.getAttribute('data-history-time'), t.textContent.trim(),
        ]),
    })), HISTORY_ACTIVE);

// Move the page's clock on, then wait for the card's next tick to show it.
async function advanceTo(page, ms, expectedTotal) {
    await page.evaluate((ms) => window.__advanceClock(ms), ms);
    await page.waitForFunction((sel, t) => {
        const item = document.querySelectorAll(sel + ' .history-item')[1];
        const el = item && item.querySelector('[data-history-total]');
        return !!el && el.textContent === t;
    }, { timeout: 8000 }, HISTORY_ACTIVE, expectedTotal)
        .catch(async () => {
            const got = await readSessions(page);
            throw new Error(`total never reached ${JSON.stringify(expectedTotal)}; ` +
                `last read ${JSON.stringify(got[1] && got[1].total)}`);
        });
    return readSessions(page);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);

        // Freeze the page's "now", movable only by __advanceClock; dates built
        // from a value are untouched.
        await page.evaluateOnNewDocument((fixed) => {
            const RealDate = Date;
            let offset = 0;
            class FrozenDate extends RealDate {
                constructor(...args) {
                    if (args.length === 0) super(fixed + offset);
                    else super(...args);
                }
                static now() { return fixed + offset; }
            }
            window.Date = FrozenDate;
            window.__advanceClock = (ms) => { offset += ms; };
        }, NOW);

        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        await seedPublicApp(page, {
            exerciseConfig: config(),
            schedule: jessiDefaultSchedule(),
            workoutHistory: [
                { date: iso(11, 0), day: 1, week: 1, submitted: false,
                  plateauBusters: [], exercises: IN_PROGRESS },
                { date: iso(7, 0), day: 1, week: 1, submitted: true,
                  plateauBusters: [], exercises: SUBMITTED },
            ],
        });
        await page.evaluate((ns) =>
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now())), DEFAULT_NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });

        const [submitted, live] = await readSessions(page);
        eq([!!submitted, !!live], [true, true], 'both of today\'s workouts are on today\'s card');

        // === 1. Today, unsubmitted: runs to now ==========================
        eq(live.total, ' · 1h 0m 0s so far',
            'an unsubmitted day today runs from the first tap to now, and says it is running');
        eq(live.times, [['ex-a', '20:00'], ['ex-b', '5:00']],
            'the per-exercise times are unchanged by the live end');

        // === 2. It ticks =================================================
        const ticked = await advanceTo(page, 5000, ' · 1h 0m 5s so far');
        eq(ticked[1].times, live.times, 'still the same times five seconds on');

        // === 3. 30 minutes with no log: back to the last log =============
        // 12:00:05 + 10m01s = 12:10:06, which is 30m06s after the 11:40 log.
        const stale = await advanceTo(page, 10 * 60000 + 1000, ' · 40m');
        eq(stale[1].times, live.times,
            'past 30 minutes with no log the total is the finished session again, same times');

        // === 4. Today, submitted: ends at the last log ===================
        eq(stale[0].total, ' · 30m',
            'a submitted day ends at its last log, whatever the time now');
        eq(stale[0].times, [['ex-a', '10:00'], ['ex-b', '5:00']],
            'the submitted day\'s times are as logged');

        eq(errors.length, 0, `no console errors (got: ${JSON.stringify(errors)})`);
        console.log('PASS: public-app History card reads time so far mid-workout and the last log once submitted.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch((err) => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
