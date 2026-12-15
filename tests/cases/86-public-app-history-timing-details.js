// What this test covers
// ----------------------
// Per-exercise timing on a History card in the PUBLIC app (ticket #26: the
// week list's stopwatch button and Time modal are gone, and timing lives on
// the card itself).
//
// The Day Breakdown that pops on Submit Day only ever finds TODAY'S workout,
// so the card is the only place the per-movement numbers can be read again once
// the day has rolled over — saved, and otherwise unreadable.
//
// Properties, and the second is the one a naive implementation gets wrong:
//
//   1. A workout with NO timestamps shows no times and no total. Every session
//      Jessi has logged to date is in that state, and history is never
//      migrated, so this is the normal case rather than an edge one.
//      getSessionTiming returning null is what hides them.
//
//   2. A card with two sessions on one date shows each session's OWN timing:
//      a measured movement reads its real span, an un-anchored one is marked
//      with an asterisk and the asterisk is explained, and the untimed session
//      beside it shows none of that. An implementation that times "the date"
//      rather than the session gets the second one wrong.
//
//   3. Each session's Edit gear opens the editor on its own session, and the
//      old stopwatch button is gone.
//
const path = require('path');
const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp, jessiDefaultSchedule, DEFAULT_NS } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { bottomNav, HISTORY_ACTIVE } = require('../lib/deck');

// Two sessions in the current week: one carrying timestamps, one not. Anchor
// them to this week's Monday instead of "hours ago" so the case does not fall
// across a week boundary when it runs on Monday.
const now = pinnedDate();
const weekStart = new Date(now);
weekStart.setHours(12, 0, 0, 0);
weekStart.setDate(weekStart.getDate() + (weekStart.getDay() === 0 ? -6 : 1 - weekStart.getDay()));
const at = (dayOffset, minutesAfterNoon = 0) =>
    new Date(weekStart.getTime() + dayOffset * 86400000 + minutesAfterNoon * 60000).toISOString();

const TIMED = [
    { id: 'ex-a', name: 'Chest Press', category: 'Push', type: 'standard',
      weight: '100', reps: '8',
      startedAt: at(0, 110), loggedAt: at(0, 116) }, // 6 minutes, measured
    { id: 'ex-b', name: 'Shoulder Press', category: 'Push', type: 'standard',
      weight: '60', reps: '8',
      loggedAt: at(0, 120) },                         // no anchor -> estimated
];

const UNTIMED = [
    { id: 'ex-a', name: 'Chest Press', category: 'Push', type: 'standard',
      weight: '95', reps: '7' },
    { id: 'ex-b', name: 'Shoulder Press', category: 'Push', type: 'standard',
      weight: '55', reps: '7' },
];

function config() {
    return {
        version: 2,
        days: {
            1: [
                { id: 'ex-a', name: 'Chest Press', category: 'Push', typeId: 'standard',
                  sets: 3, minReps: 5, maxReps: 8, order: 0, loadType: 'plate-two-sided' },
                { id: 'ex-b', name: 'Shoulder Press', category: 'Push', typeId: 'standard',
                  sets: 3, minReps: 5, maxReps: 8, order: 1, loadType: 'pin' },
            ],
            2: [
                { id: 'ex-c', name: 'Seated Row', category: 'Pull', typeId: 'standard',
                  sets: 3, minReps: 5, maxReps: 8, order: 0, loadType: 'pin' },
            ],
        },
        categories: ['Push', 'Pull'],
    };
}

// The sessions on the card on screen, in card order (earliest first).
const cardSessions = (page) => page.evaluate((sel) =>
    Array.from(document.querySelectorAll(sel + ' .history-item')).map(item => ({
        buttons: Array.from(item.querySelectorAll('.history-date button'))
            .map(b => b.getAttribute('aria-label')),
        total: (item.querySelector('[data-history-total]') || {}).textContent || null,
        times: Array.from(item.querySelectorAll('[data-history-time]')).map(t => [
            t.getAttribute('data-history-time'), t.textContent.trim(),
        ]),
        note: (item.querySelector('.history-time-note') || {}).textContent || null,
    })), HISTORY_ACTIVE);

// Opens the gear of the nth session on the card and reads the first weight the
// editor was opened on, then closes it.
async function editedWeight(page, nth) {
    await page.evaluate((sel, n) => {
        document.querySelectorAll(sel + ' .history-item')[n]
            .querySelector('button[aria-label="Edit workout"]').click();
    }, HISTORY_ACTIVE, nth);
    await page.waitForSelector('.modal input[placeholder="Weight"]', { timeout: 8000 });
    const weight = await page.evaluate(() =>
        document.querySelector('.modal input[placeholder="Weight"]').value);
    await page.evaluate(() => document.querySelector('.modal-overlay').click());
    await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
    return weight;
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        await seedPublicApp(page, {
            exerciseConfig: config(),
            schedule: jessiDefaultSchedule(),
            workoutHistory: [
                { date: at(0, 120), day: 1, week: 1, submitted: true,
                  plateauBusters: [], exercises: TIMED },
                { date: at(0, 60), day: 1, week: 1, submitted: true,
                  plateauBusters: [], exercises: UNTIMED },
            ],
        });
        await page.evaluate((ns) =>
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now())), DEFAULT_NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });

        // === 1. Which sessions show times ================================
        // Both sit on one card; the earlier one (UNTIMED) comes first.
        const [untimed, timed] = await cardSessions(page);
        eq([untimed.buttons, timed.buttons], [['Edit workout'], ['Edit workout']],
            'both sessions of the date show, each with only its Edit gear — no stopwatch button');
        eq([untimed.total, untimed.times, untimed.note], [null, [], null],
            'a workout with no timestamps shows no total and no times — which is every ' +
            'session logged before this shipped');

        // === 2. Each session reports its own timing ======================
        eq(timed.times.length, 2, 'both movements of the timed session carry a time');
        eq(timed.times[0][0], 'ex-a', 'in the roster order');
        ok(/^6:00$/.test(timed.times[0][1]) && !/[*]/.test(timed.times[0][1]),
            `the measured movement reports its real span, not as an estimate (got "${timed.times[0][1]}")`);
        ok(/[*]/.test(timed.times[1][1]),
            `the un-anchored movement is marked with an asterisk (got "${timed.times[1][1]}")`);
        ok(/estimated/i.test(timed.note || ''),
            'and the asterisk is explained rather than left as a bare symbol');
        ok(/ · \d+m/.test(timed.total || ''), `and the session shows its total (got "${timed.total}")`);

        // === 3. Each gear edits its own session ==========================
        eq(await editedWeight(page, 0), '95', 'the first gear edits the untimed session');
        eq(await editedWeight(page, 1), '100', 'the second gear edits the timed session');

        eq(errors, [], `no console errors (got: ${JSON.stringify(errors)})`);
        console.log('PASS: a History card shows each session own timing.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
