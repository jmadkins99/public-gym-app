// What this test covers
// ----------------------
// Review fixes for spec #16 (group B: App, History rows, wizard, tap targets):
//   1. Jessi's Day Breakdown after Submit Day counts only enabled exercises:
//      a roster of three with one switched off reads "1 / 2", not "1 / 3".
//   2. The Day he picked in Settings (today only, this device only) is
//      dropped by an Import, so the arriving data decides the Day.
//   3. getSessionRows: a stored session whose only unlogged rows are
//      placeholders for an exercise no longer on the day still takes today's
//      roster (so a switched-off movement does not show as NA and a current
//      one shows), while a logged row off the roster still forces stored rows.
//   4. The wizard builds a standard exercise the same way on both paths:
//      a preset's id, starting weight, loadType, increment, cableStack and
//      hint reach the config, false and 0 included. (The re-run builds from
//      the preset and never reads the old config, so nothing user-edited is
//      carried over today; there is nothing to lose there.)
//   5. Tap targets: the 1-day arrows, the 7-day jumps, Jessi's Day pills, the
//      Enabled switch row and Save / Cancel all offer at least 59 CSS px
//      (44px at the phone's 0.75 scale), measured as the larger of the
//      element and its invisible pad.
//
// To verify this test is real: (1) drop the enabled filter on the breakdownDay
// roster in App.jsx; (2) delete todayOnlyStorage.remove('dayPick') in
// importData; (3) put `.filter(sessionRowHasData)` back to a bare `stored` in
// getSessionRows; (4) drop the cableStack or hint line in buildStandardExercise;
// (5) remove the `.deck-arrow::after` rule block or the minHeight on Save.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, logCard, submitDay, bottomNav } = require('../lib/deck');
const { setNow } = require('../lib/clock');
const { eq, ok } = require('../lib/assert');

const NS = 'gym-local:';
const NOW = '2026-11-24T12:00:00-07:00';
const YESTERDAY = '2026-11-23T16:00:00.000Z';
const ROSTER = { 1: ['a1', 'a2', 'a3'], 2: ['p1', 'p2', 'p3'] };

function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 2 })),
    };
}

function config() {
    const cats = { 1: 'Anterior', 2: 'Posterior' };
    const mk = (day) => ROSTER[day].map((id, order) => ({
        id, name: cats[day] + ' ' + (order + 1), category: cats[day], order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
        ...(id === 'a3' ? { enabled: false } : {}),
    }));
    return {
        version: 2, categories: ['Anterior', 'Posterior'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, coachPreset: 'jessi', splitRevision: 99,
        days: { 1: mk(1), 2: mk(2) },
    };
}

const HISTORY = [{
    date: YESTERDAY, day: 2, week: 1, submitted: true, plateauBusters: [],
    exercises: ROSTER[2].map(id => ({ id, name: id, type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 })),
}];

async function open(browser, server) {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    const errors = attachConsole(page);
    page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
    await setNow(page, NOW);
    await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
    await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: HISTORY, schedule: schedule() });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    return { page, errors };
}

const openSettings = async (page) => {
    await page.evaluate(() => document.querySelector('.settings-btn').click());
    await waitFor(page, 'the Settings modal', () => !!document.querySelector('.modal'));
};

// The larger of the element's box and its ::after pad, each way, in CSS px.
const hitArea = (page, selector) => page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const a = getComputedStyle(el, '::after');
    const num = (v) => (parseFloat(v) || 0);
    const pad = {
        w: num(a.width) * (a.position === 'absolute' ? 1 : 0),
        h: num(a.height) * (a.position === 'absolute' ? 1 : 0),
    };
    return { w: Math.max(r.width, pad.w), h: Math.max(r.height, pad.h) };
}, selector);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        // === 1. Breakdown denominator counts enabled exercises ============
        {
            const { page, errors } = await open(browser, server);
            await goToCardById(page, 'a1');
            await revealCard(page);
            await page.evaluate((sel) => {
                const card = document.querySelector(sel);
                const input = card.querySelector('input[type="number"][inputmode="decimal"]');
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '100');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                const repsEl = card.querySelector('select[data-field="reps"]') ||
                    card.querySelector('input[type="number"][inputmode="numeric"]');
                const proto = repsEl.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
                Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(repsEl, '6');
                repsEl.dispatchEvent(new Event(repsEl.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
            }, ACTIVE);
            ok(await logCard(page), 'logged a1');
            ok(await submitDay(page), 'Submit Day clicked');
            await waitFor(page, 'the Day Breakdown', () => /Breakdown/.test(document.body.textContent));
            const text = await page.evaluate(() => document.querySelector('.modal').textContent);
            ok(/Day 1 Breakdown/.test(text), '1: the Breakdown is for Day 1: ' + text.slice(0, 60));
            ok(/1 \/ 2/.test(text) && !/1 \/ 3/.test(text),
                '1: it counts the two enabled exercises (1 / 2), not the roster of three: ' + text);
            eq(errors, [], '1: no console errors');
            await page.close();
        }

        // === 2. Import drops the hand-picked Day; 5. Jessi's pills ========
        {
            const { page, errors } = await open(browser, server);
            await openSettings(page);
            await page.evaluate(() => document.querySelector('[data-jessi-day="2"]').click());
            await waitFor(page, 'the pick to be stored', (ns) => !!localStorage.getItem(ns + 'dayPick'), NS);
            const pill = await hitArea(page, '.settings-day .day-pill');
            ok(pill && pill.w >= 59 && pill.h >= 59, '5: Jessi\'s Day pill hit area is 59px or more: ' + JSON.stringify(pill));
            await page.evaluate((backup) => {
                const input = document.querySelector('input[type="file"]');
                const dt = new DataTransfer();
                dt.items.add(new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' }));
                input.files = dt.files;
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }, { workoutHistory: HISTORY });
            await waitFor(page, 'the import to finish and close Settings', () => !document.querySelector('.modal-overlay'));
            eq(await page.evaluate((ns) => localStorage.getItem(ns + 'dayPick'), NS), null,
                '2: an Import drops the Day picked for today');
            eq(errors, [], '2: no console errors');
            await page.close();
        }

        // === 3 + 4. getSessionRows and the wizard's exercise builder ======
        {
            const { page } = await open(browser, server);
            const out = await page.evaluate(() => {
                const ex = (id, name, enabled) => ({ id, name, type: 'standard', ...(enabled === false ? { enabled } : {}) });
                const byDay = { 1: [ex('x1', 'X1'), ex('x2', 'X2'), ex('x3', 'X3', false)] };
                const row = (id, weight, reps) => ({ id, name: 'old ' + id, type: 'standard', weight, reps });
                // A retired placeholder, never logged, beside two logged rows.
                const unloggedRetired = { day: 1, exercises: [row('x1', '50', '8'), row('x2', '', ''), row('gone', '', '')] };
                // A retired row that WAS logged.
                const loggedRetired = { day: 1, exercises: [row('x1', '50', '8'), row('gone', '60', '8')] };
                const ids = (w) => getSessionRows(w, byDay).map(r => r.id);
                const built = buildStandardExercise(
                    { id: 'fixed', name: 'Cable Row', startingWeight: '40', loadType: 'cable', increment: 0, cableStack: false, hint: 'Slow' },
                    'Posterior', 3);
                const bare = buildStandardExercise({ name: 'Plain' }, 'Day 1', 0);
                return {
                    unlogged: ids(unloggedRetired), logged: ids(loggedRetired), built, bareKeys: Object.keys(bare).sort(),
                    bareHasId: typeof bare.id === 'string' && bare.id.length > 8,
                };
            });
            eq(out.unlogged, ['x1', 'x2'],
                '3: an unlogged retired placeholder does not hide today\'s roster (and the off X3 stays out)');
            eq(out.logged, ['x1', 'gone'], '3: a logged retired row keeps the stored rows');
            eq({ id: out.built.id, w: out.built.startingWeight, l: out.built.loadType, i: out.built.increment,
                 c: out.built.cableStack, h: out.built.hint, o: out.built.order, cat: out.built.category },
                { id: 'fixed', w: '40', l: 'cable', i: 0, c: false, h: 'Slow', o: 3, cat: 'Posterior' },
                '4: a preset\'s id, weight, loadType, increment, cableStack and hint reach the built exercise');
            eq(out.bareKeys, ['category', 'id', 'maxReps', 'minReps', 'name', 'order', 'sets', 'typeId'],
                '4: a plain exercise gains no preset fields');
            ok(out.bareHasId, '4: and a fresh id');
            await page.close();
        }

        // === 5. Tap targets: deck arrows, History jumps, exercise form ====
        {
            const { page } = await open(browser, server);
            const arrow = await hitArea(page, '.deck-arrow');
            ok(arrow && arrow.w >= 59 && arrow.h >= 59, '5: the deck arrow hit area is 59px or more: ' + JSON.stringify(arrow));

            await bottomNav(page, 'History');
            await page.waitForSelector('.history-jump', { timeout: 8000 });
            for (const sel of ['.history-foot .deck-arrow', '.history-jump']) {
                const a = await hitArea(page, sel);
                ok(a && a.w >= 59 && a.h >= 59, '5: History ' + sel + ' hit area is 59px or more: ' + JSON.stringify(a));
            }

            await bottomNav(page, 'Workout');
            await openSettings(page);
            await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
                .find(b => b.textContent.includes('Manage Day 1 Exercises')).click());
            await waitFor(page, 'the exercise rows', () => document.querySelectorAll('.exercise-row').length > 0);
            await page.evaluate(() => {
                const row = document.querySelector('.exercise-row');
                Array.from(row.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit').click();
            });
            await waitFor(page, 'the Enabled switch', () => !!document.querySelector('input[data-field="enabled"]'));
            const sizes = await page.evaluate(() => {
                const form = document.querySelector('input[data-field="enabled"]').closest('.exercise-row');
                const box = (el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; };
                const label = document.querySelector('input[data-field="enabled"]').closest('label');
                const btn = (t) => Array.from(form.querySelectorAll('button')).find(b => b.textContent.trim() === t);
                return { label: box(label), save: box(btn('Save')), cancel: box(btn('Cancel')) };
            });
            ok(sizes.label.h >= 59, '5: the Enabled row is 59px tall or more: ' + JSON.stringify(sizes.label));
            ok(sizes.save.h >= 59, '5: Save is 59px tall or more: ' + JSON.stringify(sizes.save));
            ok(sizes.cancel.h >= 59, '5: Cancel is 59px tall or more: ' + JSON.stringify(sizes.cancel));
            await page.close();
        }

        console.log('PASS: review fixes (group B) hold.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(e => { console.error(e); process.exit(1); });
