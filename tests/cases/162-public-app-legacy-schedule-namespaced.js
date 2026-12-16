// What this test covers
// ----------------------
// Ticket 13: a device from before storage was namespaced keeps its data in
// bare keys. On load the app copies bare history into the namespace, and now
// the bare schedule too, only when the namespaced schedule is empty:
//   - bare history + bare schedule only: the namespaced schedule equals the
//     bare one, not the default Mon/Wed/Fri/Sat
//   - a bare and a namespaced schedule: the namespaced one is left untouched
//
// Whole-schedule comparison: dropping a schedule flag fails it as well.
//
// To verify this is real: drop 'gymScheduleConfig' from keysToMigrate in
// js/migrations.js: the first case reads the default schedule. Or make the
// copy ignore an existing namespaced value: the second case sees it replaced.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { workoutEntry } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedNow } = require('../lib/default-clock');

const NS = 'gym-local:';
const sched = (days) => ({
    version: 2,
    workoutDays: days.map(([dayOfWeek, workoutDayNumber]) => ({ dayOfWeek, workoutDayNumber })),
    totalWorkoutDays: 2,
    scheduleIsExplicit: true,
});
const BARE = sched([['Tuesday', 1], ['Thursday', 2], ['Sunday', 1]]);
const NAMESPACED = sched([['Monday', 2], ['Friday', 1]]);
const HISTORY = [workoutEntry({
    date: new Date(pinnedNow() - 3 * 86400000).toISOString(), day: 1,
    exercises: [{ id: 'x1', name: 'Legacy Press', weight: '50', reps: '8' }],
})];

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        for (const withNamespaced of [false, true]) {
            const page = await browser.newPage();
            const errors = attachConsole(page);
            await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
            await page.evaluate((ns, hist, bare, namespaced) => {
                localStorage.clear();
                localStorage.setItem('gymWorkoutHistory', JSON.stringify(hist));
                localStorage.setItem('gymScheduleConfig', JSON.stringify(bare));
                if (namespaced) localStorage.setItem(ns + 'gymScheduleConfig', JSON.stringify(namespaced));
                localStorage.setItem(ns + 'gymSetupCompleted', JSON.stringify({ version: 1, completed: true }));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            }, NS, HISTORY, BARE, withNamespaced ? NAMESPACED : null);
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            const saved = await page.evaluate((ns) => {
                const raw = localStorage.getItem(ns + 'gymScheduleConfig');
                return raw && JSON.parse(raw);
            }, NS);
            const expected = withNamespaced ? NAMESPACED : BARE;
            // The whole schedule, so a dropped flag (scheduleIsExplicit)
            // fails too, not only a changed day.
            eq(saved, expected,
                withNamespaced ? 'a namespaced schedule is left untouched' : 'the bare schedule is copied into the namespace');
            eq(errors, [], 'no console errors');
            await page.close();
        }
        console.log('PASS: legacy bare schedule is namespaced only when the namespaced one is empty');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
