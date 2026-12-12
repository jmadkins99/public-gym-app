// What this test covers
// ----------------------
// Spec 52, ticket 56: the revealed weighted card shows the Rep target, for a
// minimalist, a prTracking and a no-mode client alike. Read off the card: the
// large "x N reps" line, the chip, the weight box and the reps control.
//
//   - last 6 on a 6-8 range: reps control 7, "+1 rep" chip, and an untouched
//     LOG records 7 at the same weight
//   - last at the range's max: the weight goes up, reps at the min, "+N lbs"
//     chip and no "+1 rep" chip
//   - a Failed set (5, one below the min): the min with "+1 rep"
//   - no history: the min, no chip
//   - PR increment 0 (typed box): last plus one with a "+1 rep" chip; no
//     history leaves the box empty
//   - Jessi's cable stack at its top, max reached: the max, no chip
//   - a range changed in Settings since last session: a target inside the new
//     range, no chip
//   - the large reps line follows the reps control when it is changed
//
//   - a blank rep range with a positive increment: the typed box holds last
//     plus one and carries the highlight marker
//   - an untouched LOG on that blank-range card records the Rep target (7)
//   - a legacy last-session row with reps -1 leaves the box empty, and an
//     untouched LOG, a typed 0 and a typed 7.5 on a blank-range card all
//     refuse to save (a typed box takes a whole number of 1 or more)
//   - the mode matrix runs on configs without Jessi's stamp; only the cable
//     stack scenario carries it
//
// To verify this is real: make getRepTarget's last-plus-one branch return
// lastReps (the old carry-over default). The +1 rep cases fail. Or drop the
// clamp in it (`const target = clamp(lastReps + 1)` -> `lastReps + 1`): the
// changed-range case reads "x 8 reps" with a +1 rep chip while the select
// shows 9. Or drop the `lastReps + 1 >= 1` guard: the -1 case fills 0. Or
// limit the whole-number check in App.jsx's logExercise to increment 0: the
// blank-range 7.5 and 0 saves go through. Or drop its `!advancedPrTracking`
// scope: the advanced-mode 7.5 is refused. A refused save is read as any
// saved entry for the id (logged or not), so a path that persists without
// loggedAt is caught too.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { goToCard, revealCard, selectDeckDay, logCard, ACTIVE } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedDate } = require('../lib/clock');

const NS = 'gym-local:';
const IDS = {
    up: 'x-up', top: 'x-top', fail: 'x-fail', fresh: 'x-fresh',
    zero: 'x-zero', zeroNew: 'x-zero-new', cable: 'x-cable', range: 'x-range', blank: 'x-blank', neg: 'x-neg',
};
const NAMES = {
    up: 'Up Press', top: 'Top Press', fail: 'Failed Row', fresh: 'Fresh Lift',
    zero: 'Zero Curl', zeroNew: 'Zero New', cable: 'Cable Fly', range: 'Range Raise', blank: 'Blank Range', neg: 'Legacy Neg',
};

const daysAgo = (n) => {
    const d = pinnedDate();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
};

function config(extra) {
    const mk = (key, order, more) => ({
        id: IDS[key], name: NAMES[key], category: 'Push', order, typeId: 'standard', sets: 1,
        minReps: 6, maxReps: 8, loadType: 'pin', increment: 5, ...more,
    });
    return {
        version: 2,
        categories: ['Push'],
        days: { 1: [
            mk('up', 0), mk('top', 1), mk('fail', 2), mk('fresh', 3),
            mk('zero', 4, { increment: 0 }), mk('zeroNew', 5, { increment: 0 }),
            mk('cable', 6, { increment: 2.5, cableStack: true }),
            mk('range', 7, { minReps: 10, maxReps: 12 }),
            // A positive increment with no rep range: a free-type box.
            mk('blank', 8, { minReps: undefined, maxReps: undefined }),
            mk('neg', 9, { minReps: undefined, maxReps: undefined }),
        ] },
        ...extra,
    };
}

const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};

const row = (key, weight, reps, more) => ({ id: IDS[key], name: NAMES[key], weight, reps, ...more });
const HISTORY = [workoutEntry({
    date: daysAgo(3), day: 1,
    exercises: [
        row('up', '45', '6'),
        row('top', '100', '8'),
        row('fail', '100', '5'),
        row('zero', '100', '12', { minReps: undefined, maxReps: undefined }),
        row('cable', '84.5', '8'),
        row('blank', '45', '6', { minReps: undefined, maxReps: undefined }),
        // A legacy row with reps -1: last plus one is 0, which is no target.
        row('neg', '45', '-1', { minReps: undefined, maxReps: undefined }),
        // Logged under 6-8; Settings has since moved the range to 10-12.
        row('range', '50', '7'),
    ],
})];

// Everything the card says about the Rep target, read off the active card.
const read = async (page, key) => {
    await goToCard(page, NAMES[key]);
    await revealCard(page);
    return page.evaluate((sel) => {
        const slot = document.querySelector(sel);
        const chip = slot.querySelector('.hero-tag');
        const reps = slot.querySelector('[data-field="reps"]');
        const weight = slot.querySelector('input[inputmode="decimal"]');
        return {
            line: slot.querySelector('.hero-reps').textContent.trim(),
            chip: chip ? chip.textContent.trim() : null,
            weight: weight.value,
            reps: reps.value,
            repsMark: reps.hasAttribute('data-highlight'),
            isSelect: reps.tagName === 'SELECT',
            options: reps.tagName === 'SELECT' ? Array.from(reps.options).map(o => o.value) : null,
        };
    }, ACTIVE);
};

const typeReps = async (page, value) => {
    await page.evaluate((sel, v) => {
        const input = document.querySelector(sel + ' input[data-field="reps"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, ACTIVE, value);
    await new Promise(r => setTimeout(r, 200));
};

const savedReps = (page, id) => page.evaluate((ns, id) => {
    const hist = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
    for (const w of hist) {
        if (!w.exercises) continue;
        const ex = w.exercises.find(e => e.id === id && e.loggedAt);
        if (ex) return { weight: ex.weight, reps: ex.reps };
    }
    return null;
}, NS, id);

// Every saved entry for an id, logged or not (a session may hold unlogged
// placeholders), so a refused save leaves this list exactly as it was.
const entriesFor = (page, id) => page.evaluate((ns, id) => {
    const hist = JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]');
    const out = [];
    for (const w of hist) for (const e of (w.exercises || [])) if (e.id === id) out.push(e);
    return out;
}, NS, id);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        await seedPublicApp(page, { exerciseConfig: config({}), schedule: SCHEDULE, workoutHistory: null });
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const REV = await page.evaluate(() => JESSI_SPLIT_REVISION);

        const load = async (extra) => {
            await seedPublicApp(page, {
                exerciseConfig: config(extra), schedule: SCHEDULE, workoutHistory: HISTORY,
            });
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            await selectDeckDay(page, 1);
        };

        const modes = {
            minimalist: { minimalistPrTracking: true },
            prTracking: { prTracking: true },
            'no mode': {},
        };

        for (const [mode, flags] of Object.entries(modes)) {
            // No Jessi stamp: the Rep target is for every client, so a
            // Jessi-only gate must fail here.
            await load(flags);

            const top = await read(page, 'top');
            eq([top.weight, top.reps, top.chip, top.line],
                ['105', '6', '+5 lbs', '× 6 reps'],
                `${mode}: at the max the weight goes up, reps to the min, +N lbs and no +1 rep`);

            const fail = await read(page, 'fail');
            eq([fail.weight, fail.reps, fail.chip], ['100', '6', '+1 rep'],
                `${mode}: a Failed set opens at the min with +1 rep`);

            const fresh = await read(page, 'fresh');
            eq([fresh.reps, fresh.chip], ['6', null], `${mode}: no history opens at the min, no chip`);

            const zero = await read(page, 'zero');
            eq([zero.isSelect, zero.reps, zero.chip, zero.line, zero.weight],
                [false, '13', '+1 rep', '× 13 reps', '100'],
                `${mode}: increment 0 gives last plus one in the typed box`);

            const zeroNew = await read(page, 'zeroNew');
            eq([zeroNew.isSelect, zeroNew.reps, zeroNew.chip], [false, '', null],
                `${mode}: increment 0 with no history leaves the box empty`);

            const blank = await read(page, 'blank');
            eq([blank.isSelect, blank.reps, blank.chip, blank.line, blank.repsMark],
                [false, '7', '+1 rep', '× 7 reps', true],
                `${mode}: a blank range holds last plus one in the typed box, highlighted`);

            // An untouched LOG records the target from the box itself.
            await logCard(page);
            eq(await savedReps(page, IDS.blank), { weight: '45', reps: '7' },
                `${mode}: an untouched LOG on a blank range records the Rep target`);

            const neg = await read(page, 'neg');
            eq([neg.isSelect, neg.reps, neg.chip, neg.line], [false, '', null, '× — reps'],
                `${mode}: a last of -1 leaves the typed box empty`);
            const negBefore = JSON.stringify(await entriesFor(page, IDS.neg));
            await logCard(page);
            eq(JSON.stringify(await entriesFor(page, IDS.neg)), negBefore, `${mode}: an untouched LOG on the empty box saves nothing`);
            for (const bad of ['0', '7.5']) {
                await typeReps(page, bad);
                await logCard(page);
                eq(JSON.stringify(await entriesFor(page, IDS.neg)), negBefore, `${mode}: a typed ${bad} on a blank range is refused`);
            }

            const range = await read(page, 'range');
            eq(range.options, ['9', '10', '11', '12'], `${mode}: the changed range offers 9-12`);
            eq([range.reps, range.chip, range.line], ['9', null, '× 9 reps'],
                `${mode}: a range changed since last time clamps into it, no chip, and the line agrees`);

            // The big line follows the control. Top Press holds 6; pick 7.
            await read(page, 'top');
            await page.select(ACTIVE + ' select[data-field="reps"]', '7');
            await new Promise(r => setTimeout(r, 200));
            const followed = await read(page, 'top');
            eq([followed.reps, followed.line], ['7', '× 7 reps'],
                `${mode}: the reps line follows the control`);

            // Last: 45 x 6 -> 45 x 7 with +1 rep, and an untouched LOG records 7.
            const up = await read(page, 'up');
            eq([up.weight, up.reps, up.chip, up.line, up.options],
                ['45', '7', '+1 rep', '× 7 reps', ['5', '6', '7', '8']],
                `${mode}: 45 x 6 opens at 45 x 7 with +1 rep`);
            await logCard(page);
            eq(await savedReps(page, IDS.up), { weight: '45', reps: '7' },
                `${mode}: an untouched LOG records the Rep target`);
        }

        // The cable stack only counts under Jessi's stamp, so only this
        // scenario carries it.
        await load({ minimalistPrTracking: true, splitRevision: REV });
        const cable = await read(page, 'cable');
        eq([cable.weight, cable.reps, cable.chip], ['84.5', '8', null],
            'Jessi: the cable stack at its top opens at the max, no chip');

        // Advanced mode keeps main's behaviour: a typed 7.5 still logs.
        await load({ advancedPrTracking: true });
        await goToCard(page, NAMES.blank);
        await revealCard(page);
        await typeReps(page, '7.5');
        await logCard(page);
        eq(await savedReps(page, IDS.blank), { weight: '45', reps: '7.5' },
            'advanced mode: a typed 7.5 on a blank range still logs');

        eq(errors, [], 'no console errors');
        console.log('PASS: the card shows the Rep target in every tracking mode');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
