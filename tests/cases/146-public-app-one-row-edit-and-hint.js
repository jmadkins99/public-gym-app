// What this test covers
// ----------------------
// Manage Exercises edits one exercise at a time, and an exercise can carry a
// hint (spec #16, F4 and F5; ticket #22).
//
//   * Opening an exercise's form makes it the only row, with the heading
//     hidden and the modal pinned to the top; Save and Cancel restore the list;
//   * a very long name keeps the arrows and Edit inside its row;
//   * the Hint field is capped at 60 characters;
//   * a hint shows under the name on the open card only (not the closed face)
//     and hides while a text field has focus (`kb-open`);
//   * a blank hint stores no field, and a hint survives a reload.
//
// To verify this test is real: drop the `editingExercise` filter on the rows,
// or remove the `.kb-open .card-open-hint` rule; the matching assertion fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { selectDeckDay, goToCardById, revealCard } = require('../lib/deck');
const { seedPublicApp } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
const LONG = 'Seated Single Arm Cable Lateral Raise With A Very Long Descriptive Name Indeed';

const mk = (id, name, order) => ({
    id, name, category: 'Push', order, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
});

const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: { 1: [mk('a1', 'Chest Press', 0), mk('a2', LONG, 1), mk('a3', 'Chest Flies', 2)] },
});

const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};

async function openManageDay(page) {
    await page.click('.settings-btn');
    await waitFor(page, 'Manage Day 1', () => Array.from(document.querySelectorAll('.modal-btn'))
        .some(b => b.textContent.includes('Manage Day 1 Exercises')));
    await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
        .find(b => b.textContent.includes('Manage Day 1 Exercises')).click());
    await waitFor(page, 'the rows', () => document.querySelectorAll('.exercise-row').length === 3);
}

const rowIds = (page) => page.evaluate(() =>
    Array.from(document.querySelectorAll('.exercise-row')).map(r => r.getAttribute('data-exercise-id')));

const clickInRow = (page, id, test) => page.evaluate((id, test) => {
    const row = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
    Array.from(row.querySelectorAll('button')).find(b => b.textContent.includes(test)).click();
}, id, test);

async function startEdit(page, id) {
    await clickInRow(page, id, 'Edit');
    await waitFor(page, 'the hint field', () => !!document.querySelector('input[data-field="hint"]'));
}

async function setHint(page, text) {
    await page.evaluate((text) => {
        const input = document.querySelector('input[data-field="hint"]');
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
}

const savedHints = (page) => page.evaluate((ns) => {
    const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
    return Object.fromEntries(cfg.days[1].map(e => [e.id, 'hint' in e ? e.hint : null]));
}, NS);

async function closeModal(page) {
    await page.evaluate(() => document.querySelector('.modal-overlay').click());
    await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
}

async function reload(page) {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

const openHint = (page) => page.evaluate(() => {
    const el = document.querySelector('.card-open-hint');
    return el ? { text: el.textContent, shown: getComputedStyle(el).display !== 'none' } : null;
});

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 700 });
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: config(), schedule: SCHEDULE, workoutHistory: [] });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await reload(page);

        await openManageDay(page);
        eq(await rowIds(page), ['a1', 'a2', 'a3'], 'the full list shows every exercise');
        eq(await page.evaluate(() => !!document.querySelector('.modal-title')), true,
            'the heading shows over the full list');
        eq(await page.evaluate(() => {
            const row = document.querySelector('.exercise-row[data-exercise-id="a2"]');
            const box = row.getBoundingClientRect();
            return Array.from(row.querySelectorAll('button')).every(b => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.left >= box.left && r.right <= box.right;
            });
        }), true, 'a long name keeps the arrows and Edit inside the row');

        // One row at a time, pinned to the top, no heading.
        await startEdit(page, 'a2');
        eq(await rowIds(page), ['a2'], 'editing leaves only the edited row');
        eq(await page.evaluate(() => !!document.querySelector('.modal-title')), false,
            'the heading is hidden while editing');
        eq(await page.evaluate(() => document.querySelector('.modal-overlay').style.alignItems),
            'flex-start', 'the modal is pinned to the top while editing');
        eq(await page.evaluate(() => {
            const r = document.querySelector('.modal').getBoundingClientRect();
            return r.top <= 24;
        }), true, 'the form sits at the top of the screen');
        await page.type('input[data-field="hint"]', 'x'.repeat(70));
        eq(await page.evaluate(() => document.querySelector('input[data-field="hint"]').value.length), 60,
            'the hint is capped at 60 characters');

        // Cancel restores the list and stores nothing.
        await page.evaluate(() => Array.from(document.querySelectorAll('.exercise-row button'))
            .find(b => b.textContent.trim() === 'Cancel').click());
        await waitFor(page, 'the list', () => document.querySelectorAll('.exercise-row').length === 3);
        eq(await savedHints(page), { a1: null, a2: null, a3: null }, 'Cancel stores no hint');

        // Save a hint.
        await startEdit(page, 'a2');
        await setHint(page, 'cable pin 7');
        await clickInRow(page, 'a2', 'Save');
        await waitFor(page, 'the list', () => document.querySelectorAll('.exercise-row').length === 3);
        eq((await savedHints(page)).a2, 'cable pin 7', 'Save stores the hint');
        await closeModal(page);

        // The open card shows it, the closed face and the keyboard do not.
        await goToCardById(page, 'a2');
        eq(await openHint(page), null, 'the closed face shows no hint');
        await revealCard(page);
        await waitFor(page, 'the hint', () => !!document.querySelector('.card-open-hint'));
        eq(await openHint(page), { text: 'cable pin 7', shown: true }, 'the open card shows the hint');
        await page.evaluate(() => document.querySelector('.card-open input').focus());
        await waitFor(page, 'kb-open', () => document.documentElement.classList.contains('kb-open'));
        eq((await openHint(page)).shown, false, 'the hint hides while a text field has focus');
        await page.evaluate(() => document.activeElement.blur());
        await waitFor(page, 'kb closed', () => !document.documentElement.classList.contains('kb-open'));
        eq((await openHint(page)).shown, true, 'the hint returns when focus leaves');

        // Survives a reload.
        await reload(page);
        eq((await savedHints(page)).a2, 'cable pin 7', 'the hint survives a reload');

        // Blank stores no field.
        await openManageDay(page);
        await startEdit(page, 'a2');
        await setHint(page, '   ');
        await clickInRow(page, 'a2', 'Save');
        await waitFor(page, 'the list', () => document.querySelectorAll('.exercise-row').length === 3);
        eq(await savedHints(page), { a1: null, a2: null, a3: null }, 'a blank hint stores no field');

        eq(errors, [], 'no console errors');
        console.log('PASS: Manage Exercises edits one row at a time and keeps a hint.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
