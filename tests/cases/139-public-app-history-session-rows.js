// What this test covers
// ----------------------
// History and the Edit modal render a past session through one function,
// getSessionRows. It uses today's roster for the session's day only when every
// id the session stored belongs to that day; otherwise it renders the
// session's own stored rows, so a program that changed shape under old
// sessions (Jessi's Full Body day 1 against a later Anterior day 1) neither
// hides what was logged nor invents NA rows for movements it never had.
//
//   * a session that fits its day shows the roster, unlogged rows as NA;
//   * a session that doesn't fit shows its stored rows, with a renamed
//     movement under its current name (matched by id) and a movement with no
//     current match under its stored name;
//   * Edit shows the same rows as History;
//   * old rows lacking newer fields (no type, no min/max reps) still render.
//
// Mutation that proves it real: make getSessionRows always return today's
// roster (drop the "every stored id belongs to that day" check) and the
// non-fitting session loses its stored rows, so the second case fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { bottomNav, readHistorySessions, historyPress, HISTORY_ACTIVE } = require('../lib/deck');
const { eq } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');

const dayOffset = (days, hour) => {
    const d = pinnedDate();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
};

const ex = (id, name, order) => ({
    id, name, category: 'Push', order, type: 'standard', minReps: 5, maxReps: 8,
});

const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: {
        1: [ex('a1', 'Chest Press', 0), ex('a2', 'Incline Press', 1)],
        2: [ex('b1', 'Lat Pulldown', 0)],
    },
});

const schedule = () => ({
    version: 2,
    scheduleIsExplicit: true,
    totalWorkoutDays: 2,
    workoutDays: [
        'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
    ].map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
});

const FITS = {
    date: dayOffset(-1, 9), day: 1, week: 1, submitted: true, plateauBusters: [],
    exercises: [
        { id: 'a1', name: 'Chest Press', category: 'Push', type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 },
    ],
};

// A Full Body session on day 1: a1 was renamed since, f1 is gone, and the
// last row is an old one with none of the newer fields.
const DOES_NOT_FIT = {
    date: dayOffset(-2, 9), day: 1, week: 1, submitted: true, plateauBusters: [],
    exercises: [
        { id: 'f1', name: 'Squat', category: 'Legs', type: 'standard', weight: '200', reps: '5', minReps: 5, maxReps: 8 },
        { id: 'a1', name: 'Old Press Name', category: 'Push', type: 'standard', weight: '90', reps: '7', minReps: 5, maxReps: 8 },
        { id: 'f2', name: 'Retired Lift', weight: '50', reps: '8' },
    ],
};

// Newest date first: History is a deck of date cards, so this walks it.
const historyRows = (page) => readHistorySessions(page, (item) =>
    Array.from(item.querySelectorAll('.history-exercise')).map(r => [
        r.querySelector('.history-exercise-name').textContent.trim(),
        r.querySelector('.history-exercise-data').textContent.trim(),
    ]));

// Opens Edit on the nth session counting back from the newest, and closes it.
async function editRows(page, nth) {
    while (await historyPress(page, 'Next day')) { /* to today */ }
    for (let seen = -1; ; ) {
        const here = await page.evaluate((sel) =>
            !!document.querySelector(sel + ' .history-item'), HISTORY_ACTIVE);
        if (here && ++seen === nth) break;
        if (!await historyPress(page, 'Previous day')) throw new Error('no session ' + nth);
    }
    await page.evaluate((sel) => {
        document.querySelector(sel + ' .history-item button[aria-label="Edit workout"]').click();
    }, HISTORY_ACTIVE);
    await page.waitForSelector('.modal', { timeout: 8000 });
    const names = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.modal > div[style*="border"]'))
            .map(d => d.firstElementChild.textContent.trim()));
    await page.evaluate(() => document.querySelector('.modal-overlay').click());
    await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
    return names;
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
            workoutHistory: [FITS, DOES_NOT_FIT],
            schedule: schedule(),
        });
        await page.evaluate(() =>
            localStorage.setItem('gym-local:lastBackupReminder', String(Date.now())));
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-item', { timeout: 8000 });

        const [fits, doesNotFit] = await historyRows(page);
        eq(fits, [['Chest Press', '100lbs × 6'], ['Incline Press', 'NA']],
            'a session that fits its day renders the roster, unlogged rows as NA');
        eq(doesNotFit, [['Squat', '200lbs × 5'], ['Chest Press', '90lbs × 7'], ['Retired Lift', '50lbs × 8']],
            'a session that does not fit renders its stored rows: renamed by id, stored name when unmatched, no NA');

        eq(await editRows(page, 0), ['Chest Press', 'Incline Press'],
            'Edit on a session that fits shows the same rows as History');
        eq(await editRows(page, 1), ['Squat', 'Chest Press', 'Retired Lift'],
            'Edit on a session that does not fit shows the same rows as History');

        eq(errors, [], 'no console errors');
        console.log('PASS: History and Edit render each session with the rows it was logged with.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
