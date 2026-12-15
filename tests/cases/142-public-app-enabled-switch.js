// What this test covers
// ----------------------
// The Enabled switch in an exercise's Settings form (spec #16, F3). Off takes
// the exercise off the workout: out of the deck, the "X of N" count and new
// sessions. It keeps its row (dimmed) and its place in Manage Exercises. History
// and Edit hide it unless that session logged it (getSessionRows).
//
//   * `enabled` absent means on: the seeded config has no field on a1/a3;
//   * switching a2 off in Settings writes enabled:false and nothing else moves;
//   * the deck drops a2 and counts 2 cards, a new session stores no a2 row;
//   * Manage Exercises still lists a2, dimmed, between a1 and a3;
//   * History and Edit hide a2 from a session that did not log it and show it
//     in one that did;
//   * the flag survives a reload; switching it back on restores a2 in its old
//     place in the deck.
//
// To verify this test is real: make getCurrentExercises ignore `enabled`, or
// drop the filter from getSessionRows; the matching assertion fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { stepTo, selectDeckDay, readDeckNames, deckPosition, bottomNav, logCardById, HISTORY_ACTIVE, historyPress, readHistorySessions } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';

function daysAgo(n) {
    const d = pinnedDate();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
}

const mk = (id, name, order) => ({
    id, name, category: 'Push', order, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
});

const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: { 1: [mk('a1', 'Chest Press', 0), mk('a2', 'Incline Press', 1), mk('a3', 'Chest Flies', 2)] },
});

const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};

// Older session: a2 sat there unlogged. Oldest session: a2 was logged.
const NOT_LOGGED = workoutEntry({
    date: daysAgo(2), day: 1,
    exercises: [
        { id: 'a1', name: 'Chest Press', weight: '100', reps: '8' },
        { id: 'a2', name: 'Incline Press', weight: '', reps: '' },
        { id: 'a3', name: 'Chest Flies', weight: '50', reps: '8' },
    ],
});
const LOGGED = workoutEntry({
    date: daysAgo(4), day: 1,
    exercises: [
        { id: 'a1', name: 'Chest Press', weight: '95', reps: '8' },
        { id: 'a2', name: 'Incline Press', weight: '80', reps: '8' },
        { id: 'a3', name: 'Chest Flies', weight: '45', reps: '8' },
    ],
});

async function openManageDay(page) {
    await page.click('.settings-btn');
    await waitFor(page, 'the Manage Day 1 button',
        () => Array.from(document.querySelectorAll('.modal-btn'))
            .some(b => b.textContent.includes('Manage Day 1 Exercises')));
    await page.evaluate(() => {
        Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => b.textContent.includes('Manage Day 1 Exercises')).click();
    });
    await waitFor(page, 'the exercise rows',
        () => document.querySelectorAll('.exercise-row').length > 0);
}

async function setEnabled(page, id, on) {
    await page.evaluate((id) => {
        const row = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
        Array.from(row.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit').click();
    }, id);
    await waitFor(page, `the enabled switch on ${id}`,
        (id) => !!document.querySelector(
            `.exercise-row[data-exercise-id="${id}"] input[data-field="enabled"]`), id);
    await page.evaluate((id, on) => {
        const box = document.querySelector(
            `.exercise-row[data-exercise-id="${id}"] input[data-field="enabled"]`);
        if (box.checked !== on) box.click();
        const row = box.closest('.exercise-row');
        Array.from(row.querySelectorAll('button')).find(b => b.textContent.trim() === 'Save').click();
    }, id, on);
    await waitFor(page, 'the form to close',
        () => !document.querySelector('input[data-field="enabled"]'));
}

const readRows = (page) => page.evaluate(() =>
    Array.from(document.querySelectorAll('.exercise-row')).map(r => [
        r.getAttribute('data-exercise-id'),
        Number(getComputedStyle(r).opacity),
    ]));

const savedEnabled = (page) => page.evaluate((ns) => {
    const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
    return Object.fromEntries(cfg.days[1].map(e => [e.id, e.enabled]));
}, NS);

// History is a deck with one card per date. Walk it newest first and read
// every session's exercise names.
const historyRows = (page) => readHistorySessions(page, item =>
    Array.from(item.querySelectorAll('.history-exercise-name')).map(n => n.textContent.trim()));

// Open Edit on the session whose names are `wanted`, read the rows the modal
// offers, and close it.
async function editNames(page, wanted) {
    while (await historyPress(page, 'Next day')) { /* to the newest card */ }
    let found = false;
    do {
        found = await page.evaluate((sel, wanted) => {
            const item = Array.from(document.querySelectorAll(sel + ' .history-item')).find(i => {
                const n = Array.from(i.querySelectorAll('.history-exercise-name')).map(x => x.textContent.trim());
                return n.length === wanted.length && wanted.every((w, k) => n[k] === w);
            });
            if (!item) return false;
            item.querySelector('button[aria-label="Edit workout"]').click();
            return true;
        }, HISTORY_ACTIVE, wanted);
    } while (!found && await historyPress(page, 'Previous day'));
    if (!found) throw new Error('editNames: no session with ' + JSON.stringify(wanted));
    await page.waitForSelector('.modal', { timeout: 8000 });
    const names = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.modal > div[style*="border"]'))
            .map(d => d.firstElementChild.textContent.trim()));
    await page.evaluate(() => document.querySelector('.modal-overlay').click());
    await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
    return names;
}

async function reload(page) {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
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
            schedule: SCHEDULE,
            workoutHistory: [NOT_LOGGED, LOGGED],
        });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await reload(page);

        // Control: no field anywhere, so every exercise is on.
        await selectDeckDay(page, 1);
        eq(await readDeckNames(page), ['Chest Press', 'Incline Press', 'Chest Flies'],
            'with no enabled field every exercise is in the deck');
        eq(await savedEnabled(page), { a1: undefined, a2: undefined, a3: undefined },
            'the seeded config carries no enabled field');
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-item', { timeout: 8000 });
        eq((await historyRows(page)).map(r => r.join('|')).includes('Chest Press|Incline Press|Chest Flies'), true,
            'control: History lists a2 while it is on');
        await bottomNav(page, 'Workout');

        // Switch a2 off.
        await openManageDay(page);
        eq((await readRows(page)).map(r => r[1]), [1, 1, 1], 'every row is full strength while on');
        await setEnabled(page, 'a2', false);
        eq(await savedEnabled(page), { a1: undefined, a2: false, a3: undefined },
            'Save writes enabled:false on a2 only');
        eq(await readRows(page), [['a1', 1], ['a2', 0.5], ['a3', 1]],
            'Manage Exercises keeps a2 in its place, dimmed');
        await page.evaluate(() => document.querySelector('.modal-overlay').click());
        await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });

        // Deck, count and new sessions.
        eq(await readDeckNames(page), ['Chest Press', 'Chest Flies'], 'the deck drops a2');
        await stepTo(page, 1);
        eq(await deckPosition(page), '1 of 2', 'the count is X of N over enabled cards only');
        await logCardById(page, 'a1');
        const stored = await page.evaluate((ns) =>
            JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'))
                .filter(w => new Date(w.date).toDateString() === new Date().toDateString())
                .flatMap(w => w.exercises.map(e => e.id)), NS);
        eq(stored, ['a1', 'a3'], 'a new session stores no row for a2');

        // History and Edit.
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-item', { timeout: 8000 });
        const rows = await historyRows(page);
        const sessionOf = (names) => rows.findIndex(r => r.length === names.length
            && names.every((n, i) => r[i] === n));
        const unlogged = sessionOf(['Chest Press', 'Chest Flies']);
        const logged = sessionOf(['Chest Press', 'Incline Press', 'Chest Flies']);
        eq([unlogged >= 0, logged >= 0], [true, true],
            'History hides a2 where it was not logged and shows it where it was');
        eq(await editNames(page, ['Chest Press', 'Chest Flies']), ['Chest Press', 'Chest Flies'],
            'Edit hides a2 where it was not logged');
        eq(await editNames(page, ['Chest Press', 'Incline Press', 'Chest Flies']), ['Chest Press', 'Incline Press', 'Chest Flies'],
            'Edit shows a2 where it was logged');

        // Survives a reload; switching back on restores the old place.
        await reload(page);
        eq((await savedEnabled(page)).a2, false, 'enabled:false survives a reload');
        await bottomNav(page, 'Workout');
        await selectDeckDay(page, 1);
        await openManageDay(page);
        await setEnabled(page, 'a2', true);
        await page.evaluate(() => document.querySelector('.modal-overlay').click());
        await page.waitForFunction(() => !document.querySelector('.modal'), { timeout: 8000 });
        eq(await readDeckNames(page), ['Chest Press', 'Incline Press', 'Chest Flies'],
            'switching a2 on restores it in its old place');

        eq(errors, [], 'no console errors');
        console.log('PASS: the Enabled switch takes an exercise off the workout and keeps its history.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
