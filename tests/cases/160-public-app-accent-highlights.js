// What this test covers
// ----------------------
// Spec 52, ticket 57: the card's progression hints. Read off the revealed card
// as markers, never as computed colours (the accent rotates daily):
//   - a +1 rep target puts data-highlight on the reps box; a weight increase
//     puts it on the weight box; the chip says "+1 rep" or "+N lbs"
//   - they stay after the reps control is changed and after LOG
//   - editing the weight box away from the suggested weight hides the chip and
//     the markers; editing it back restores them
//   - a set logged at an edited weight stays unmarked after a reload, while a
//     set logged at the suggested weight stays marked after a reload
//
// To verify this is real: make the weight-matches check always true. The edit
// cases see a chip and a marker that should be gone. Or drop the reps marker:
// the +1 rep case reads no marker on the reps box.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { goToCard, revealCard, selectDeckDay, logCard, ACTIVE } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const IDS = { up: 'h-up', top: 'h-top', edit: 'h-edit' };
const NAMES = { up: 'Up Press', top: 'Top Press', edit: 'Edit Row' };
const NS = 'gym-local:';

const d = new Date();
d.setHours(12, 0, 0, 0);
d.setDate(d.getDate() - 3);

const mk = (key, order) => ({
    id: IDS[key], name: NAMES[key], category: 'Push', order, typeId: 'standard', sets: 1,
    minReps: 6, maxReps: 8, loadType: 'pin', increment: 5,
});
const CONFIG = {
    version: 2,
    categories: ['Push'],
    days: { 1: [mk('up', 0), mk('top', 1), mk('edit', 2)] },
    minimalistPrTracking: true,
};
const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};
const HISTORY = [workoutEntry({
    date: d.toISOString(), day: 1,
    exercises: [
        { id: IDS.up, name: NAMES.up, weight: '45', reps: '6' },
        { id: IDS.top, name: NAMES.top, weight: '100', reps: '8' },
        { id: IDS.edit, name: NAMES.edit, weight: '45', reps: '6' },
    ],
})];

const read = async (page, key, reveal = true) => {
    await goToCard(page, NAMES[key]);
    if (reveal) await revealCard(page);
    return page.evaluate((sel) => {
        const slot = document.querySelector(sel);
        const chip = slot.querySelector('.hero-tag');
        return {
            chip: chip ? chip.textContent.trim() : null,
            weightMark: !!slot.querySelector('input[inputmode="decimal"][data-highlight]'),
            repsMark: !!slot.querySelector('[data-field="reps"][data-highlight]'),
        };
    }, ACTIVE);
};
const state = (r) => [r.chip, r.weightMark, r.repsMark];

const setWeight = async (page, value) => {
    await page.evaluate((sel, v) => {
        const input = document.querySelector(sel + ' input[inputmode="decimal"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, ACTIVE, value);
    await new Promise(r => setTimeout(r, 250));
};

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: CONFIG, schedule: SCHEDULE, workoutHistory: HISTORY });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await selectDeckDay(page, 1);

        eq(state(await read(page, 'up')), ['+1 rep', false, true], '+1 rep marks the reps box only');
        eq(state(await read(page, 'top')), ['+5 lbs', true, false], 'a weight increase marks the weight box only');

        // Both survive a reps change.
        await page.select(ACTIVE + ' select[data-field="reps"]', '7');
        await new Promise(r => setTimeout(r, 200));
        eq(state(await read(page, 'top')), ['+5 lbs', true, false], 'the weight hint stays after a reps change');
        await goToCard(page, NAMES.up);
        await revealCard(page);
        await page.select(ACTIVE + ' select[data-field="reps"]', '8');
        await new Promise(r => setTimeout(r, 200));
        eq(state(await read(page, 'up')), ['+1 rep', false, true], 'the reps hint stays after a reps change');

        // A weight edit hides every hint; editing back restores them.
        await setWeight(page, '50');
        eq(state(await read(page, 'up')), [null, false, false], 'an edited weight hides the chip and markers');
        await setWeight(page, '45');
        eq(state(await read(page, 'up')), ['+1 rep', false, true], 'editing back restores them');

        // Logged at the suggested weight: still marked, also after a reload.
        await logCard(page);
        eq(state(await read(page, 'up', false)), ['+1 rep', false, true], 'a logged card keeps its hints');

        // Logged at an edited weight: unmarked.
        await goToCard(page, NAMES.edit);
        await revealCard(page);
        await setWeight(page, '40');
        await logCard(page);
        eq(state(await read(page, 'edit', false)), [null, false, false], 'a set logged at an edited weight is unmarked');

        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await selectDeckDay(page, 1);
        eq(state(await read(page, 'edit', false)), [null, false, false], 'still unmarked after a reload');
        eq(state(await read(page, 'up', false)), ['+1 rep', false, true], 'the suggested-weight set stays marked after a reload');

        eq(errors, [], 'no console errors');
        console.log('PASS: hints follow the suggestion and the weight box');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
