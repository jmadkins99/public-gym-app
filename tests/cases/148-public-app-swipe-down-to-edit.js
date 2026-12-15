// What this test covers
// ----------------------
// Swipe down on a card to edit that exercise (spec #16, F10; ticket #23): the
// one-exercise Settings form, pulled down over the deck as Quick Edit.
//
//   * Down on an OPEN card opens the form for just that exercise; swiping up
//     saves it and returns to the card still open, with its start anchor
//     untouched, and the form shows a live "on this exercise" clock;
//   * Down on a shut card opens it too, with no clock; Cancel discards, leaves
//     the card shut and stamps no anchor;
//   * a tap outside the form saves;
//   * on a two-Day client the form edits the exercise on the Day being shown
//     (Day 2's card, not Day 1's), and the day pills still work after it;
//   * Manage Exercises still opens the same form (case 146 covers it in depth).
//
// To verify this test is real: drop the `onEditExercise(exercise.id)` call in
// SwipeDeck's onRelease. Phase 1 fails with no form on screen. Pass a fixed
// `day: 1` in App's quickEdit state and the Day 2 phase fails to save.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { ACTIVE, swipe, selectDeckDay, goToCardById, revealCard, isRevealed, startAnchors } = require('../lib/deck');
const { seedPublicApp } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
const HINT_SEL = '.modal.quick-edit input[data-field="hint"]';

const mk = (id, name, order) => ({
    id, name, category: 'Push', order, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
});

const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: {
        1: [mk('a1', 'Chest Press', 0), mk('a2', 'Chest Flies', 1)],
        2: [mk('b1', 'Shoulder Press', 0), mk('b2', 'Lateral Raise', 1)],
    },
});

const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map((dayOfWeek, i) => ({ dayOfWeek, workoutDayNumber: (i % 2) + 1 })),
    totalWorkoutDays: 2,
    scheduleIsExplicit: true,
};

const savedHints = (page) => page.evaluate((ns) => {
    const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
    const out = {};
    for (const day of Object.keys(cfg.days)) {
        for (const e of cfg.days[day]) out[e.id] = 'hint' in e ? e.hint : null;
    }
    return out;
}, NS);

const waitForFormOpen = (page) => waitFor(page, 'the quick-edit form to open and stop sliding', () => {
    const modal = document.querySelector('.modal.quick-edit');
    return !!modal && modal.getAnimations().length === 0;
});
const waitForFormClosed = (page) => waitFor(page, 'the quick-edit form to close',
    () => !document.querySelector('.modal.quick-edit'));

async function swipeDownToEdit(page) {
    await swipe(page, 0, 180, { settle: 0 });
    await waitForFormOpen(page);
}

const quickForm = (page) => page.evaluate(() => {
    const modal = document.querySelector('.modal.quick-edit');
    if (!modal) return null;
    return Array.from(modal.querySelectorAll('.exercise-row')).map(r => r.getAttribute('data-exercise-id'));
});

async function typeHint(page, text) {
    await page.click(HINT_SEL, { clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.type(HINT_SEL, text);
}

// A mouse drag upward from low on the overlay, below the form.
async function swipeUpOnOverlay(page) {
    const { x, y } = await page.evaluate(() => ({ x: window.innerWidth / 2, y: window.innerHeight - 60 }));
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(x, y - 30 * i);
    await page.mouse.up();
    await waitForFormClosed(page);
}

const activeId = (page) => page.evaluate((sel) => {
    const card = document.querySelector(sel + ' .card[data-exercise-id]');
    return card ? card.getAttribute('data-exercise-id') : null;
}, ACTIVE);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844 });
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: config(), schedule: SCHEDULE, workoutHistory: [] });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await selectDeckDay(page, 1);

        // === 1. Down on an open card, up to save and return ===============
        await goToCardById(page, 'a1');
        await revealCard(page);
        const before = await startAnchors(page);
        ok(before.a1, 'opening the card stamped its start');
        // The form's clock reads whole seconds since the anchor, so let a real second pass.
        await waitFor(page, 'a second to pass since the card opened', (t) => Date.now() - new Date(t).getTime() >= 1100, before.a1);

        await swipeDownToEdit(page);
        eq(await quickForm(page), ['a1'], 'swiping down opens the form for just this exercise');
        eq(await page.evaluate(() => document.activeElement.tagName), 'BODY',
            'and focuses nothing, so a phone keyboard does not jump up over it');
        const clock = () => page.evaluate(() =>
            document.querySelector('[data-exercise-clock] span')?.textContent ?? null);
        const firstTick = await clock();
        ok(/^0m [1-9]\d?s$/.test(firstTick), `the form shows time on the exercise (got ${firstTick})`);
        await waitFor(page, 'the form clock to tick', (t) => {
            const el = document.querySelector('[data-exercise-clock] span');
            return !!el && el.textContent !== t;
        }, firstTick);
        await typeHint(page, 'seat 3');
        await swipeUpOnOverlay(page);
        eq(await savedHints(page), { a1: 'seat 3', a2: null, b1: null, b2: null }, 'swiping up saves what was typed');
        eq(await isRevealed(page), true, 'back on the card, still open');
        eq(await startAnchors(page), before, 'with the start time exactly as it was');

        // === 2. Down on a shut card, Cancel ================================
        await goToCardById(page, 'a2');
        eq(await isRevealed(page), false, 'the next card starts shut');
        await swipeDownToEdit(page);
        eq(await quickForm(page), ['a2'], 'swiping down on a shut card opens its form too');
        eq(await page.$('[data-exercise-clock]'), null, 'with no clock, since it has no start');
        await typeHint(page, 'discard me');
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal.quick-edit button'))
            .find(b => b.textContent.trim() === 'Cancel').click());
        await waitForFormClosed(page);
        eq((await savedHints(page)).a2, null, 'Cancel writes nothing');
        eq(await isRevealed(page), false, 'the card is still shut');
        ok(!(await startAnchors(page)).a2, 'and no start was stamped for it');

        // === 3. A tap outside saves ========================================
        await swipeDownToEdit(page);
        await typeHint(page, 'rope');
        await page.mouse.click(195, 820);
        await waitForFormClosed(page);
        eq((await savedHints(page)).a2, 'rope', 'a tap outside saves');

        // === 4. Day 2: the form edits the Day being shown ==================
        await selectDeckDay(page, 2);
        await goToCardById(page, 'b2');
        await swipeDownToEdit(page);
        eq(await quickForm(page), ['b2'], 'on Day 2 the form is for the Day 2 card');
        await typeHint(page, 'pin 4');
        await swipeUpOnOverlay(page);
        eq(await savedHints(page), { a1: 'seat 3', a2: 'rope', b1: null, b2: 'pin 4' },
            'the Day 2 exercise is the one saved');
        await selectDeckDay(page, 1);
        eq(await activeId(page), 'a1', 'the day pills still work and land on Day 1');
        await selectDeckDay(page, 2);
        eq(await activeId(page), 'b1', 'and back on Day 2');

        eq(errors, [], 'no console errors');
        console.log('PASS: swiping down edits the exercise on its own Day; swipe up saves, Cancel discards.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
