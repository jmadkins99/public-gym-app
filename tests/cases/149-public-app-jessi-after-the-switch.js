// What this test covers
// ----------------------
// What Jessi sees after his phone crosses to revision 20 (Josh's
// Anterior/Posterior program), through the real app:
//
//   1. On a Monday his first Day is Anterior, his weekday map's Day, even
//      though his last session was Full Body day 1.
//   2. The old Full Body session still shows in History, labelled "Full Body",
//      with the rows it was logged with (his old ids match nothing in the new
//      program, so nothing is hidden and no NA rows appear).
//   3. "Last:" starts fresh on the new movements: Chest Flies was logged under
//      its OLD id, so the new Chest Flies card has no "Last:".
//   4. His own edits at the current revision survive a load: a movement he
//      renamed and a cable flag he switched off are not rebuilt. (Test 126
//      pins the same rule for a later revision in memory; the suite cannot
//      bump the revision in a browser.)
//
// To verify this test is real: make migrateJessiSplit rebuild at the current
// revision. (4) fails.

const { start } = require('web-test-kit/lib/server');
const { launch, waitForApp, attachConsole } = require('../lib/browser');
const { readDeckNames, readDeckCard, bottomNav, readHistorySessions } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { setNow } = require('web-test-kit/lib/clock');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
// His Day comes from his weekday map (Monday: Anterior), so the page clock is
// pinned to a Monday.
const MONDAY = '2026-11-23T12:00:00-07:00';
const OLD_FLIES = '8acc159e-fc2a-4d5a-9c61-e75908ca1928';

const fullBodyConfig = () => ({
    version: 2, categories: ['Full Body'], minimalistPrTracking: true,
    repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 19,
    days: { 1: [{ id: OLD_FLIES, name: 'Chest Flies', category: 'Full Body', order: 0, typeId: 'standard',
        sets: 1, minReps: 6, maxReps: 8, loadType: 'pin', increment: 1.25 }] },
});

const schedule = () => ({
    version: 2, totalWorkoutDays: 1, scheduleIsExplicit: true,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
});

const oldDate = () => new Date(Date.parse(MONDAY) - 3 * 864e5 - 3 * 36e5).toISOString();   // Friday 09:00

async function load(page, config, history) {
    await seedPublicApp(page, { exerciseConfig: config, workoutHistory: history, schedule: schedule() });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, MONDAY);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        const old = workoutEntry({
            date: oldDate(), day: 1,
            exercises: [{ id: OLD_FLIES, name: 'Chest Flies', category: 'Full Body', weight: '40', reps: '8' }],
        });
        await load(page, fullBodyConfig(), [old]);

        // 1. First Day is Anterior.
        eq((await readDeckNames(page)).slice(0, 2), ['Chest Flies', 'Low to High Flies'], 'on a Monday his first Day is Anterior');

        // 3. "Last:" starts fresh.
        const flies = await readDeckCard(page, 'Chest Flies');
        eq(flies.last, '', 'no "Last:" on the new Chest Flies');

        // 2. The old session is in History as Full Body, rows intact.
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-item', { timeout: 8000 });
        const sessions = await readHistorySessions(page, (item) => ({
            label: item.querySelector('.history-day-label').textContent.trim().split(/\s/).slice(0, 2).join(' '),
            rows: Array.from(item.querySelectorAll('.history-exercise')).map(r => [
                r.querySelector('.history-exercise-name').textContent.trim(),
                r.querySelector('.history-exercise-data').textContent.trim(),
            ]),
        }));
        eq(sessions.length, 1, 'one old session');
        eq(sessions[0].label, 'Full Body', 'labelled Full Body');
        eq(sessions[0].rows, [['Chest Flies', '40lbs × 8']], 'with its logged rows and no NA filler');

        // 4. His edits at the current revision are kept.
        await page.evaluate((ns) => {
            const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            const e = cfg.days[1][0];
            e.name = 'My Chest Flies';
            e.cableStack = false;
            localStorage.setItem(ns + 'gymExerciseConfig', JSON.stringify(cfg));
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const kept = await page.evaluate((ns) => {
            const e = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig')).days[1][0];
            return [e.name, e.cableStack];
        }, NS);
        eq(kept, ['My Chest Flies', false], 'his rename and cable flag survive a load');

        eq(errors, [], 'no console errors');
        console.log('PASS: after the switch Jessi opens on Monday\'s Anterior, keeps his history and his edits.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
