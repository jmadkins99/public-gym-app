// What this test covers
// ----------------------
// Ticket #12: a full device (every localStorage write throws a quota error)
// must not stop the app loading. Writes that run during load, the week
// renumbering of history, the cached first-workout Monday and the local saves
// themselves, log a warning and are tried again on a later save or load.
//
// The device is seeded normally, then every localStorage.setItem is made to
// throw QuotaExceededError (a sessionStorage flag read by an init script, so
// it holds across the reload) and the page is reloaded. The seeded history has
// a session two weeks before another, both stamped week 1, so the load must
// renumber it and try to save the result; that save fails.
//
//   1. The workout screen appears (the load finishes) with no page errors.
//   2. The History tab shows every seeded session (each has its own weight,
//      so a hidden older one is noticed), and nothing more.
//   3. Writes really were attempted and refused (throws were counted), a
//      warning was logged, and the stored history is untouched.
//
// To verify this is real: take the guard out of `storage.setItem` in
// js/utils.js. The load then dies on the first refused write (the case times
// out at waitForApp or reports a page error). Make the week renumbering in
// App.jsx keep only the newest session (`workoutHistory.slice(-1).map(` for
// `workoutHistory.map(` where `migratedHistory` is built): the load still
// works and the newest session still shows, so only 2 goes red.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp, DEFAULT_NS } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { bottomNav, readHistorySessions } = require('../lib/deck');
const { pinnedDate } = require('../lib/default-clock');

const monday = pinnedDate();
monday.setHours(12, 0, 0, 0);
monday.setDate(monday.getDate() + (monday.getDay() === 0 ? -6 : 1 - monday.getDay()));
const at = (dayOffset) => new Date(monday.getTime() + dayOffset * 86400000).toISOString();

const WEIGHTS = ['90', '100'];
const session = (date, weight) => ({
    date, day: 1, week: 1, submitted: true, plateauBusters: [],
    exercises: [{ id: 'ex-a', name: 'Chest Press', category: 'Push', type: 'standard',
        weight, reps: '8', minReps: 5, maxReps: 8 }],
});
const HISTORY = [session(at(-14), WEIGHTS[0]), session(at(0), WEIGHTS[1])];
const CONFIG = {
    version: 2,
    categories: ['Push'],
    days: { 1: [{ id: 'ex-a', name: 'Chest Press', category: 'Push', typeId: 'standard',
        sets: 3, minReps: 5, maxReps: 8, order: 0, loadType: 'pin' }] },
};
const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        const warnings = [];
        page.on('console', msg => { if (msg.type() === 'warn') warnings.push(msg.text()); });

        // The device is full only once sessionStorage says so.
        await page.evaluateOnNewDocument(() => {
            window.__quotaThrows = 0;
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (this === window.localStorage && window.sessionStorage.getItem('__full') === '1') {
                    window.__quotaThrows++;
                    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
                }
                return real.call(this, k, v);
            };
        });

        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: CONFIG, schedule: SCHEDULE, workoutHistory: HISTORY });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            localStorage.removeItem(ns + 'firstWorkoutMonday');
            sessionStorage.setItem('__full', '1');
        }, DEFAULT_NS);
        const before = await page.evaluate((ns) => localStorage.getItem(ns + 'gymWorkoutHistory'), DEFAULT_NS);

        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });
        // Every seeded session shows, on its own date's card.
        const shown = await readHistorySessions(page, (item) => item.textContent);
        eq(shown.length, HISTORY.length, `History shows exactly the ${HISTORY.length} seeded sessions (got ${JSON.stringify(shown)})`);
        WEIGHTS.forEach((weight) => ok(shown.some((t) => t.includes(weight + 'lbs')),
            `the History tab shows the session lifted at ${weight} lbs (got ${JSON.stringify(shown)})`));

        const throws = await page.evaluate(() => window.__quotaThrows);
        ok(throws > 0, 'the full device refused at least one write during load');
        ok(warnings.some(w => /gymWorkoutHistory/.test(w)),
            `the renumbered history's save failed with a warning (got ${JSON.stringify(warnings)})`);
        ok(warnings.some(w => /firstWorkoutMonday/.test(w)),
            `the first-workout Monday's write failed with a warning (got ${JSON.stringify(warnings)})`);
        eq(await page.evaluate((ns) => localStorage.getItem(ns + 'gymWorkoutHistory'), DEFAULT_NS), before,
            'the stored history is untouched, since every write was refused');
        eq(errors, [], 'no page errors');

        console.log('PASS: a full device still loads and shows history.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
