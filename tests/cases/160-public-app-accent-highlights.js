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
//   - a weight-up card (suggested 105) logged at 105 keeps chip + weight marker,
//     also after a reload; logged at 100 shows none
//   - a suggested typed reps box that is cleared and LOGged carries .error and
//     is not matched by the highlight paint rule (marker/class, not colour)
//
// To verify this is real: make the weight-matches check always true. The edit
// cases see a chip and a marker that should be gone. Or drop the reps marker:
// the +1 rep case reads no marker on the reps box. Or remove `:not(.error)`
// from the highlight rule in css/styles.css (the errored box then paints as
// the highlighted probe), or delete the `.input-field.error` rule (it then
// paints as the plain probe): the error-paint case fails either way. Or delete
// the highlight rule altogether (the marked probe then paints like the plain
// one): the highlight-probe-differs-from-plain check fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { goToCard, revealCard, selectDeckDay, logCard, ACTIVE } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedDate } = require('../lib/default-clock');

const IDS = { up: 'h-up', top: 'h-top', top2: 'h-top2', edit: 'h-edit', zero: 'h-zero' };
const NAMES = { up: 'Up Press', top: 'Top Press', top2: 'Top Two', edit: 'Edit Row', zero: 'Zero Curl' };
const NS = 'gym-local:';

const d = pinnedDate();
d.setHours(12, 0, 0, 0);
d.setDate(d.getDate() - 3);

const mk = (key, order, more) => ({
    id: IDS[key], name: NAMES[key], category: 'Push', order, typeId: 'standard', sets: 1,
    minReps: 6, maxReps: 8, loadType: 'pin', increment: 5, ...more,
});
const CONFIG = {
    version: 2,
    categories: ['Push'],
    days: { 1: [mk('up', 0), mk('top', 1), mk('edit', 2), mk('top2', 3), mk('zero', 4, { increment: 0, minReps: undefined, maxReps: undefined })] },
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
        { id: IDS.top2, name: NAMES.top2, weight: '100', reps: '8' },
        { id: IDS.zero, name: NAMES.zero, weight: '100', reps: '12' },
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

        // Weight-up card (suggested 105): log at 105 keeps chip + weight marker,
        // log at 100 shows none, both also after a reload.
        await goToCard(page, NAMES.top);
        await revealCard(page);
        await logCard(page);
        eq(state(await read(page, 'top', false)), ['+5 lbs', true, false], 'a weight-up card logged at 105 keeps its hints');
        await goToCard(page, NAMES.top2);
        await revealCard(page);
        await setWeight(page, '100');
        await logCard(page);
        eq(state(await read(page, 'top2', false)), [null, false, false], 'a weight-up card logged at 100 shows none');
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await selectDeckDay(page, 1);
        eq(state(await read(page, 'top', false)), ['+5 lbs', true, false], 'logged at 105 keeps its hints after a reload');
        eq(state(await read(page, 'top2', false)), [null, false, false], 'logged at 100 stays unmarked after a reload');

        // Validation error wins over the highlight: clear a suggested typed
        // rep count and press LOG; the still-marked reps box must paint like a
        // plain errored box.
        await goToCard(page, NAMES.zero);
        await revealCard(page);
        await page.evaluate((sel) => {
            for (const q of ['input[data-field="reps"]']) {
                const input = document.querySelector(sel + ' ' + q);
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '');
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }, ACTIVE);
        await page.click(ACTIVE + ' .log-btn');
        await new Promise(r => setTimeout(r, 300));
        eq(await page.evaluate((sel) => {
            const reps = document.querySelector(sel + ' input[data-field="reps"]');
            // Three probes to compare the paint against: a plain errored
            // box, a plain box, and a highlighted box that is not errored.
            const mkProbe = (cls, mark) => {
                const p = document.createElement('input');
                p.className = cls;
                if (mark) p.setAttribute('data-highlight', 'true');
                reps.parentNode.appendChild(p);
                return p;
            };
            const errProbe = mkProbe('input-field error', false);
            const plainProbe = mkProbe('input-field', false);
            const hiProbe = mkProbe('input-field', true);
            const border = (el) => getComputedStyle(el).borderTopColor;
            const out = [reps.classList.contains('error'), reps.hasAttribute('data-highlight'),
                border(reps) === border(errProbe),
                border(reps) !== border(plainProbe),
                border(reps) !== border(hiProbe),
                // The highlight rule exists: the marked probe differs from the plain one.
                border(hiProbe) !== border(plainProbe)];
            errProbe.remove(); plainProbe.remove(); hiProbe.remove();
            return out;
        }, ACTIVE), [true, true, true, true, true, true], 'an errored suggested reps box paints as an error, not as a highlight');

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
