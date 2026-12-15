// What this test covers
// ----------------------
// Typed reps at PR increment 0 (spec 16, F8). An exercise at 0 has no rep
// range, so:
//   1. Its card shows a whole-number box pre-filled with the Rep target, last session's
//      reps plus one (13 after 12, outside any range) instead of the Reps dropdown. An exercise at a
//      real step on the same Ian-style client (repsDropdown 5-8) still shows
//      the dropdown, 4-8.
//   2. LOG saves the typed reps (3, below Ian's dropdown bottom of 5) stamped
//      repsFloor: null, and isFailedSet never calls it failed. A row with no
//      stamp is still judged by the client's dropdown bottom.
//   3. LOG refuses a decimal.
//   4. Settings hides Min and Max reps while 0 is chosen and brings them back
//      on another step.
//   5. History's Edit pre-fills a logged set's reps, and a set first logged
//      there at 0 is stamped repsFloor: null.
//   6. Settings > Export then Import keeps the typed set, its stamp and the 0
//      and 4 increments, and the stamp still means "never failed" afterwards.
//
// To verify this test is real: make usesTypedReps return false (1, 2, 4 and 5
// fail); drop the `repsFloor === null` line in isFailedSet (2 and 6 fail).
// Pre-fill the typed box with the last reps instead of the Rep target (last
// reps plus one, 13) and assertion 1's value fails; show the +N lbs chip or
// drop the +1 rep chip at 0 and the chip assertions fail.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, selectDeckDay, logCard, bottomNav, HISTORY_ACTIVE, historyPress } = require('../lib/deck');
const { eq, ok } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';
const ZERO = 'ex-zero';
const FOUR = 'ex-four';
const RANGED = 'ex-ranged';

const dayOffset = (days) => {
    const d = pinnedDate();
    d.setDate(d.getDate() + days);
    d.setHours(9, 0, 0, 0);
    return d.toISOString();
};

function config() {
    const mk = (id, name, order, extra) => ({
        id, name, category: 'Push', order, type: 'standard', sets: 1, minReps: 5, maxReps: 8, ...extra,
    });
    return {
        version: 2,
        categories: ['Push'],
        minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        days: { 1: [
            mk(ZERO, 'Zero Step', 0, { increment: 0 }),
            mk(FOUR, 'Four Step', 1, { increment: 4 }),
            mk(RANGED, 'Ranged Step', 2, {}),
        ] },
    };
}

const row = (id, weight, reps, extra) => ({
    id, name: id, category: 'Push', type: 'standard', weight, reps, minReps: 5, maxReps: 8, ...extra,
});

const session = (daysAgo, exercises) => ({
    date: dayOffset(daysAgo), day: 1, week: 1, submitted: true, plateauBusters: [], exercises,
});

const SCHEDULE = {
    version: 2, scheduleIsExplicit: true, totalWorkoutDays: 1,
    workoutDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
};

async function load(page, history) {
    await page.evaluate(() => localStorage.clear());
    await seedPublicApp(page, { exerciseConfig: config(), schedule: SCHEDULE, workoutHistory: history });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

const stored = (page) => page.evaluate((ns) => ({
    history: JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]'),
    config: JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig') || 'null'),
}), NS);

async function readReps(page, id) {
    await goToCardById(page, id);
    await revealCard(page);
    return page.evaluate((sel) => {
        const slot = document.querySelector(sel);
        const box = slot.querySelector('input[data-field="reps"]');
        const select = slot.querySelector('select[data-field="reps"]');
        return {
            box: box ? { type: box.type, value: box.value } : null,
            options: select ? Array.from(select.options).map(o => o.value) : null,
        };
    }, ACTIVE);
}

async function typeReps(page, text) {
    const box = await page.$(ACTIVE + ' input[data-field="reps"]');
    await box.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    if (text) await box.type(text);
}

// History is a deck with one card per date, newest first, and a date with no
// session still has a card. Each session here sits on its own date, so `index`
// counts the cards that hold a session, back from the newest.
async function openEdit(page, index) {
    const hasSession = () => page.evaluate((sel) =>
        !!document.querySelector(sel + ' .history-item'), HISTORY_ACTIVE);
    while (await historyPress(page, 'Next day')) { /* to the newest card */ }
    for (let seen = 0, guard = 0; guard < 60; guard++) {
        if (await hasSession()) {
            if (seen === index) break;
            seen++;
        }
        await historyPress(page, 'Previous day');
    }
    await page.evaluate((sel) => {
        document.querySelector(sel + ' .history-item button[aria-label="Edit workout"]').click();
    }, HISTORY_ACTIVE);
    await page.waitForSelector('.modal', { timeout: 8000 });
}

async function openSettingsRow(page, id) {
    await page.click('.settings-btn');
    await waitFor(page, 'Manage Day 1', () => Array.from(document.querySelectorAll('.modal-btn'))
        .some(b => b.textContent.includes('Manage Day 1 Exercises')));
    await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
        .find(b => b.textContent.includes('Manage Day 1 Exercises')).click());
    await waitFor(page, 'exercise rows', () => document.querySelectorAll('.exercise-row').length > 0);
    await page.evaluate((id) => {
        const r = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
        Array.from(r.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit').click();
    }, id);
    await waitFor(page, 'the increment field', (id) => !!document.querySelector(
        `.exercise-row[data-exercise-id="${id}"] select[data-field="increment"]`), id);
}

const hasMinMax = (page, id) => page.evaluate((id) => {
    const r = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
    const t = r.textContent;
    return { min: t.includes('Min Reps'), max: t.includes('Max Reps'), sets: t.includes('Sets') };
}, id);

async function chooseIncrement(page, id, value) {
    await page.evaluate((id, value) => {
        const select = document.querySelector(
            `.exercise-row[data-exercise-id="${id}"] select[data-field="increment"]`);
        Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, value);
        select.dispatchEvent(new Event('change', { bubbles: true }));
    }, id, value);
    // The Min/Max Reps fields are hidden exactly at 0, so wait for that to show.
    await waitFor(page, `the ${id} form to show increment ${value}`, (id, zero) => {
        const t = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`).textContent;
        return t.includes('Min Reps') === !zero;
    }, id, value === '0');
}

const verdicts = (page) => page.evaluate(() => ({
    typedLow: isFailedSet({ reps: '3', repsFloor: null }),
    unstampedLow: isFailedSet({ reps: '5' }),
    unstampedHigh: isFailedSet({ reps: '6' }),
}));

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        // --- 1-3. The card -------------------------------------------------
        await load(page, [session(-2, [row(ZERO, '100', '12'), row(FOUR, '100', '8'), row(RANGED, '100', '8')])]);
        await selectDeckDay(page, 1);

        const zero = await readReps(page, ZERO);
        eq(zero.box, { type: 'number', value: '13' }, '1: the 0 card shows a number box pre-filled with the Rep target, last reps plus one');
        eq(zero.options, null, '1: and no Reps dropdown');
        const ranged = await readReps(page, RANGED);
        eq(ranged.box, null, '1: an exercise at a real step has no typed box');
        eq(ranged.options, ['4', '5', '6', '7', '8'], '1: and keeps its dropdown');

        await goToCardById(page, ZERO);
        await revealCard(page);
        await typeReps(page, '3.5');
        await logCard(page, { settle: 400 });
        eq((await stored(page)).history.some(w => w.exercises.some(e => e.id === ZERO && !w.submitted)), false,
            '3: a decimal is refused');

        await typeReps(page, '3');
        await logCard(page);
        const logged = (await stored(page)).history.find(w => !w.submitted).exercises.find(e => e.id === ZERO);
        eq([logged.reps, logged.repsFloor], ['3', null], '2: LOG saves the typed reps stamped repsFloor: null');
        eq(await verdicts(page), { typedLow: false, unstampedLow: true, unstampedHigh: false },
            '2: a typed set is never failed; an unstamped one keeps the client bottom');

        // --- 6. Export then Import -----------------------------------------
        await page.evaluate(() => {
            window.__exported = null;
            const orig = URL.createObjectURL;
            URL.createObjectURL = (blob) => { window.__exported = blob; return orig.call(URL, blob); };
        });
        await page.click('.settings-btn');
        await waitFor(page, 'the Export button', () => Array.from(document.querySelectorAll('.modal-btn'))
            .some(b => b.textContent.includes('Export')));
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => b.textContent.includes('Export')).click());
        await waitFor(page, 'the export blob', () => !!window.__exported);
        const backup = await page.evaluate(() => window.__exported.text());
        await page.evaluate((ns) => {
            localStorage.removeItem(ns + 'gymWorkoutHistory');
            localStorage.removeItem(ns + 'gymExerciseConfig');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await page.click('.settings-btn');
        await waitFor(page, 'the file input', () => !!document.querySelector('input[type="file"]'));
        await page.evaluate((text) => {
            const dt = new DataTransfer();
            dt.items.add(new File([text], 'backup.json', { type: 'application/json' }));
            const input = document.querySelector('input[type="file"]');
            input.files = dt.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }, backup);
        await waitFor(page, 'the imported history', (ns) =>
            JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]').length === 2, NS);
        const back = await stored(page);
        const importedRow = back.history.find(w => !w.submitted).exercises.find(e => e.id === ZERO);
        eq([importedRow.reps, importedRow.repsFloor], ['3', null], '6: the typed set and its stamp survive Import');
        await waitFor(page, 'the imported config', (ns) => {
            const c = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig') || 'null');
            return !!c && !!c.days;
        }, NS);
        const cfg = (await stored(page)).config;
        eq(cfg.days[1].map(e => e.increment), [0, 4, undefined], '6: increments 0 and 4 survive Import');
        eq(await verdicts(page), { typedLow: false, unstampedLow: true, unstampedHigh: false },
            '6: the stamp still means never failed after Import');
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => b.textContent.trim() === 'Close')?.click());

        // --- 4. Settings ----------------------------------------------------
        await load(page, []);
        await openSettingsRow(page, ZERO);
        eq(await hasMinMax(page, ZERO), { min: false, max: false, sets: true },
            '4: Min and Max reps are hidden at 0 (Sets stay)');
        await chooseIncrement(page, ZERO, '2.5');
        eq(await hasMinMax(page, ZERO), { min: true, max: true, sets: true }, '4: they return on another step');
        await chooseIncrement(page, ZERO, '0');
        eq((await hasMinMax(page, ZERO)).min, false, '4: and hide again on 0');

        // --- 5. History's Edit ---------------------------------------------
        await load(page, [
            session(-1, [row(RANGED, '100', '8')]),
            session(-3, [row(ZERO, '100', '12', { repsFloor: null })]),
        ]);
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-item', { timeout: 8000 });
        await openEdit(page, 1);
        const prefilled = await page.evaluate(() => Array.from(document.querySelectorAll('.modal [data-field="reps"]'))
            .map(el => [el.tagName, el.value]));
        eq(prefilled[0], ['INPUT', '12'], '5: Edit pre-fills the logged typed reps');
        await page.evaluate(() => document.querySelector('.modal-overlay').click());
        await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });

        await openEdit(page, 0);
        const added = await page.evaluate((id) => {
            const set = (el, v) => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
                el.dispatchEvent(new Event('input', { bubbles: true }));
            };
            const card = Array.from(document.querySelectorAll('.modal > div[style*="border"]'))
                .find(d => d.firstElementChild.textContent.trim() === 'Zero Step');
            const [weight, reps] = card.querySelectorAll('input[type="number"]');
            set(weight, '90');
            set(reps, '6');
            return true;
        }, ZERO);
        ok(added, '5: typed into the unlogged Zero Step row');
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal .modal-btn'))
            .find(b => /Save/.test(b.textContent)).click());
        await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
        const edited = (await stored(page)).history
            .find(w => w.exercises.length > 1 || w.exercises.some(e => e.id === ZERO && e.weight === '90'));
        const editedRow = edited.exercises.find(e => e.id === ZERO);
        eq([editedRow.weight, editedRow.reps, editedRow.repsFloor], ['90', '6', null],
            '5: a set first logged in Edit at 0 is stamped repsFloor: null');

        ok(errors.length === 0, `no console errors (${JSON.stringify(errors)})`);
        console.log('PASS: typed reps at increment 0 log, stamp, edit and survive Export then Import.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
