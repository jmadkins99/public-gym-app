// What this test covers
// ----------------------
// Two paths of the one-time namespacing migration (migrateToNamespacedStorage
// and the legacy auto-migration around it):
//   1. A legacy device: bare history and config, no setup marker at all (case
//      162 bypasses this by writing the marker). The app stores a default
//      schedule under the namespaced gymScheduleConfig key.
//   2. Reset, then reload: the bare schedule and history on the shared origin
//      are not copied back into the namespace, because the migration ran once
//      and left a namespaced marker that Reset does not clear.
//   3. A full device finishing the wizard: every localStorage write throws, yet
//      onComplete loads the program the wizard just built (it must not reread
//      the storage the refused write never reached), so the day pills show.
//
// To verify this is real: make createDefaultSchedule call
// storage.setItem(JSON.stringify(...)) without the key (check 1 finds no
// schedule), or drop the marker check from migrateToNamespacedStorage (check 2
// finds the bare schedule and history copied back).

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { workoutEntry } = require('../lib/state');
const { eq, ok } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
const BARE_SCHEDULE = {
    version: 2,
    workoutDays: [{ dayOfWeek: 'Tuesday', workoutDayNumber: 1 }, { dayOfWeek: 'Sunday', workoutDayNumber: 2 }],
    totalWorkoutDays: 2,
    scheduleIsExplicit: true,
};
const HISTORY = [workoutEntry({
    date: new Date(Date.now() - 3 * 86400000).toISOString(), day: 1,
    exercises: [{ id: 'x1', name: 'Legacy Press', weight: '50', reps: '8' }],
})];
const CONFIG = {
    version: 2,
    days: { 1: [{ id: 'ex-1', name: 'Chest Press', category: 'Anterior', typeId: 'standard',
        sets: 3, minReps: 5, maxReps: 8, order: 0, loadType: 'pin' }] },
    categories: ['Anterior'],
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        page.on('dialog', (d) => d.accept());
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        // 1. Legacy device: bare history + config, no setup marker, no schedule.
        await page.evaluate((ns, hist, config) => {
            localStorage.clear();
            localStorage.setItem('gymWorkoutHistory', JSON.stringify(hist));
            localStorage.setItem('gymExerciseConfig', JSON.stringify(config));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        }, NS, HISTORY, CONFIG);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const legacy = await page.evaluate((ns) => {
            const raw = localStorage.getItem(ns + 'gymScheduleConfig');
            return raw && JSON.parse(raw).workoutDays.map(w => [w.dayOfWeek, w.workoutDayNumber]);
        }, NS);
        eq(legacy, [['Monday', 1], ['Wednesday', 2], ['Friday', 1], ['Saturday', 2]],
            'a legacy device with no setup marker stores the default schedule');

        // 2. Reset, then reload, with a bare schedule on the shared origin.
        await page.evaluate((bare) =>
            localStorage.setItem('gymScheduleConfig', JSON.stringify(bare)), BARE_SCHEDULE);
        await page.click('.settings-btn');
        await waitFor(page, 'the Settings modal to open',
            () => Array.from(document.querySelectorAll('.modal-btn'))
                .some(b => /reset all data/i.test(b.textContent)));
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => /reset all data/i.test(b.textContent)).click());
        await waitFor(page, 'the setup wizard after the reset',
            () => Array.from(document.querySelectorAll('button'))
                .some(b => /have a coach/i.test(b.textContent)));
        await page.reload({ waitUntil: 'networkidle0' });
        const after = await page.evaluate((ns) => ({
            schedule: localStorage.getItem(ns + 'gymScheduleConfig'),
            history: localStorage.getItem(ns + 'gymWorkoutHistory'),
            config: localStorage.getItem(ns + 'gymExerciseConfig'),
            bareHistory: localStorage.getItem('gymWorkoutHistory') !== null,
        }), NS);
        eq(after.schedule, null, 'the bare schedule is not copied back after a reset and reload');
        eq(after.history, null, 'the bare history is not copied back after a reset and reload');
        eq(after.config, null, 'the bare config is not copied back after a reset and reload');
        ok(after.bareHistory, 'the shared bare keys are left alone');
        eq(errors, [], 'no console errors');

        // 3. Full device: the wizard finishes with every write refused.
        const full = await browser.newPage();
        const fullErrors = attachConsole(full);
        await full.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await full.evaluate((ns) => {
            localStorage.clear();
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        }, NS);
        await full.reload({ waitUntil: 'networkidle0' });
        await waitFor(full, 'the setup wizard to render',
            () => Array.from(document.querySelectorAll('button')).some(b => /have a coach/i.test(b.textContent)));
        await full.evaluate(() => {
            Storage.prototype.setItem = function () {
                throw new DOMException('full', 'QuotaExceededError');
            };
            Array.from(document.querySelectorAll('button')).find(b => /have a coach/i.test(b.textContent)).click();
        });
        await waitFor(full, 'the coach-code input to appear', () => !!document.querySelector('input[type="text"]'));
        await full.evaluate((c) => {
            const input = document.querySelector('input[type="text"]');
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, c);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            Array.from(document.querySelectorAll('button'))
                .find(b => !b.disabled && /load|submit|continue|start|next/i.test(b.textContent)).click();
        }, 'D0O0O0M1');
        // The welcome animation runs ~6s, then onComplete hands over the program.
        await waitFor(full, 'the program to render after the wizard', () => document.querySelectorAll('.day-pill').length > 1);
        eq(fullErrors.filter(e => /pageerror|ReferenceError|TypeError/i.test(String(e))), [],
            'no page errors finishing the wizard on a full device');
        await full.close();

        console.log('PASS: legacy device gets a default schedule; the migration runs once per namespace');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
