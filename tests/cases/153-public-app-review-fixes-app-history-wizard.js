// What this test covers
// ----------------------
// Review fixes for spec #16 (group B: App, History rows, wizard, tap targets):
//   1. Jessi's Day Breakdown after Submit Day counts only enabled exercises:
//      a roster of three with one switched off reads "1 / 2", not "1 / 3".
//   2. The Day he picked in Settings (today only, this device only) is
//      dropped by an Import, and the Day shown afterwards is the live one
//      (here his weekday map: Anterior on a Wednesday), not the picked one.
//   3. getSessionRows: a stored session whose only unlogged rows are
//      placeholders for an exercise no longer on the day still takes today's
//      roster (so a switched-off movement does not show as NA and a current
//      one shows), while a logged row off the roster still forces stored rows.
//   4. Both real wizard save paths (the bypass install and the schedule ->
//      Confirm -> Start Tracking path, reached by making Jessi's preset
//      non-bypass) carry a preset's hints and `cableStack: true` into the
//      saved config; no exercise ever gets `cableStack: false`, and a non
//      Jessi install writes no `cableStack` field at all. (Neither path keeps
//      earlier exercise edits; that is accepted.)
//   5. Tap targets: the 1-day arrows, the 7-day jumps, Jessi's Day pills, the
//      Enabled switch row and Save / Cancel all offer at least 59 CSS px
//      (44px at the phone's 0.75 scale), measured as the larger of the
//      element and its invisible pad. On a short phone the History footer's
//      pads must not reach a neighbouring control: elementFromPoint at each
//      pad's edges returns the control that owns the pad.
//
// To verify this test is real: (1) drop the enabled filter on the breakdownDay
// roster in App.jsx; (2) delete todayOnlyStorage.remove('dayPick') or the setCurrentDay
// call after it in importData; (3) put `.filter(sessionRowHasData)` back to a bare `stored` in
// getSessionRows; (4) copy `cableStack` unconditionally in buildStandardExercise, or drop
// the hint line, or drop a caller's use of it; (5) delete the
// `.history-foot .deck-arrow::after` rules (the pads overlap), remove the `.deck-arrow::after` rule block or the minHeight on Save.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor, waitForStorageKey } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, logCard, submitDay, bottomNav } = require('../lib/deck');
const { setNow } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');

const NS = 'gym-local:';
// A Wednesday, so his weekday map (JESSI_SPLIT_SCHEDULE) opens Anterior; the
// saved map below (Posterior all week) must not decide his Day.
const NOW = '2026-11-25T12:00:00-07:00';
const YESTERDAY = '2026-11-24T16:00:00.000Z';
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
            const shownDay = () => page.evaluate(() => {
                const a = document.querySelector('.settings-day .day-pill.active');
                return a ? a.getAttribute('data-jessi-day') : null;
            });
            eq(await shownDay(), '1', '2: before the pick, the weekday map shows Anterior');
            await page.evaluate(() => document.querySelector('[data-jessi-day="2"]').click());
            await waitFor(page, 'the pick to be stored', (ns) => !!localStorage.getItem(ns + 'dayPick'), NS);
            eq(await shownDay(), '2', '2: the pick moves him to Posterior');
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
            await openSettings(page);
            eq(await shownDay(), '1', '2: after the Import the live Day (Anterior) is shown, not the picked one');
            eq(errors, [], '2: no console errors');
            await page.close();
        }

        // === 3. getSessionRows =============================================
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
                return { unlogged: ids(unloggedRetired), logged: ids(loggedRetired) };
            });
            eq(out.unlogged, ['x1', 'x2'],
                '3: an unlogged retired placeholder does not hide today\'s roster (and the off X3 stays out)');
            eq(out.logged, ['x1', 'gone'], '3: a logged retired row keeps the stored rows');
            await page.close();
        }

        // === 4. The real wizard's save paths ================================
        {
            const readCfg = (page) => page.evaluate((ns) =>
                JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig')), NS);
            const all = (cfg) => Object.values(cfg.days).flat();
            const fresh = async (nonBypass) => {
                const page = await browser.newPage();
                const errors = attachConsole(page);
                await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
                await page.evaluate(() => localStorage.clear());
                await page.reload({ waitUntil: 'networkidle0' });
                // Jessi's table never writes a false, so a preset that does
                // (a hand-edited or future one) is injected to prove the
                // builder drops it. nonBypass also reroutes the same preset
                // through the schedule -> Confirm path.
                await page.evaluate((nb) => {
                    const orig = window.getPresetTemplate;
                    window.getPresetTemplate = (id) => {
                        const p = orig(id);
                        if (!p) return p;
                        const days = {};
                        Object.entries(p.workoutDays).forEach(([n, d]) => {
                            days[n] = { ...d, exercises: d.exercises.map((e, i) =>
                                (i === 0 ? { ...e, cableStack: false } : e)) };
                        });
                        return { ...p, workoutDays: days,
                            ...(nb ? { bypassSchedule: false, scheduleDays: undefined } : {}) };
                    };
                }, nonBypass);
                return { page, errors };
            };
            const enter = async (page, code) => {
                await waitFor(page, 'the wizard', () =>
                    Array.from(document.querySelectorAll('button')).some(b => /have a coach/i.test(b.textContent)));
                await page.evaluate(() => Array.from(document.querySelectorAll('button'))
                    .find(b => /have a coach/i.test(b.textContent)).click());
                await waitFor(page, 'the code input', () => !!document.querySelector('input[type="text"]'));
                await page.evaluate((c) => {
                    const input = document.querySelector('input[type="text"]');
                    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, c);
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    Array.from(document.querySelectorAll('button'))
                        .find(b => !b.disabled && /load|submit|continue|start|next/i.test(b.textContent)).click();
                }, code);
            };
            const clickBtn = (page, re) => page.evaluate((src) => Array.from(document.querySelectorAll('.wizard-btn'))
                .find(b => new RegExp(src, 'i').test(b.textContent)).click(), re);
            const JESSI = 'D1O9O9M2';
            const check = (cfg, label) => {
                const ex = all(cfg);
                ok(ex.length > 0, label + ': exercises were saved');
                ok(ex.some(e => e.cableStack === true), label + ': cableStack: true reached the saved config');
                ok(ex.some(e => typeof e.hint === 'string' && e.hint), label + ': hints reached the saved config');
                ok(!ex.some(e => 'cableStack' in e && e.cableStack !== true),
                    label + ': no exercise carries cableStack unless it is true');
                ok(ex.some(e => !('cableStack' in e)), label + ': a movement off the cable stack has no cableStack field');
            };

            // Bypass path (Jessi's real install).
            {
                const { page, errors } = await fresh(false);
                await enter(page, JESSI);
                await waitForStorageKey(page, NS, 'gymExerciseConfig');
                check(await readCfg(page), '4: bypass install');
                eq(errors, [], '4: bypass install: no console errors');
                await page.close();
            }
            // Schedule -> Confirm -> Start Tracking path.
            {
                const { page, errors } = await fresh(true);
                await enter(page, JESSI);
                await waitFor(page, 'the schedule step', () => !!document.querySelector('.calendar-day'));
                await page.evaluate(() => {
                    const days = document.querySelectorAll('.calendar-day');
                    days[0].click(); days[2].click();
                });
                await waitFor(page, 'Continue to enable', () => Array.from(document.querySelectorAll('.wizard-btn'))
                    .some(b => /continue/i.test(b.textContent) && !b.disabled));
                await clickBtn(page, 'continue');
                await waitFor(page, 'the Confirm step', () => Array.from(document.querySelectorAll('.wizard-btn'))
                    .some(b => /start tracking/i.test(b.textContent)));
                await clickBtn(page, 'start tracking');
                await waitForStorageKey(page, NS, 'gymExerciseConfig');
                check(await readCfg(page), '4: Confirm-step install');
                eq(errors, [], '4: Confirm-step install: no console errors');
                await page.close();
            }
            // A client who is not Jessi writes no cableStack at all.
            {
                const { page } = await fresh(false);
                await enter(page, 'D0O0O0M1');
                await waitForStorageKey(page, NS, 'gymExerciseConfig');
                const cfg = await readCfg(page);
                ok(all(cfg).length > 0, '4: Lexi install saved exercises');
                ok(!all(cfg).some(e => 'cableStack' in e), '4: a non-Jessi install writes no cableStack field');
                await page.close();
            }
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

            // Pads must not cross into a neighbouring control, on a short phone.
            await page.setViewport({ width: 390, height: 700 });
            await waitFor(page, 'the History footer laid out within the 700px viewport', () => {
                const foot = document.querySelector('.history-foot');
                return window.innerHeight === 700 && !!foot && foot.getBoundingClientRect().bottom <= window.innerHeight;
            });
            const pads = await page.evaluate(() => {
                const btns = Array.from(document.querySelector('.history-foot').querySelectorAll('button'));
                const issues = [];
                const sizes = [];
                btns.forEach((b, i) => {
                    const r = b.getBoundingClientRect();
                    const a = getComputedStyle(b, '::after');
                    const l = r.left + b.clientLeft + parseFloat(a.left);
                    const t = r.top + b.clientTop + parseFloat(a.top);
                    const w = parseFloat(a.width), h = parseFloat(a.height);
                    sizes.push({ i, w, h, bw: r.width });
                    const label = b.textContent.trim() || b.getAttribute('aria-label');
                    [l + 0.5, l + w / 2, l + w - 0.5].forEach(x => [t + 0.5, t + h / 2, t + h - 0.5].forEach(y => {
                        const hit = document.elementFromPoint(x, y);
                        if (!hit || (hit !== b && !b.contains(hit))) {
                            issues.push(`${label} pad point ${Math.round(x)},${Math.round(y)} hits ${hit && (hit.className || hit.tagName)}`);
                        }
                    }));
                    const c = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    if (c !== b && !b.contains(c)) issues.push(`${label} centre hits ${c && c.className}`);
                });
                return { issues, sizes, count: btns.length };
            });
            eq(pads.count, 4, '5: the History footer has two jumps and two arrows');
            eq(pads.issues, [], '5: no History pad reaches another control: ' + JSON.stringify(pads.sizes));
            await page.setViewport({ width: 390, height: 844 });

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
