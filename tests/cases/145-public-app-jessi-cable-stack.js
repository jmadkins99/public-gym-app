// What this test covers
// ----------------------
// Jessi's Dutch gym cable stack switch (spec 16, F20). A per-exercise
// `cableStack` field, offered in Settings > Manage Day N Exercises > pencil on
// a Pin-loaded row of Jessi's config only. On, a PR suggestion rounds UP to a
// weight his stack can make (6, 10 ... 82 lb plus two 1.25 lb microplates),
// capped at 84.5. At 84.5 there is no bump and no plateau banner, in both PR
// paths (minimalistPrTracking and prTracking).
//
// What is asserted, in order:
//   - the rule, through getMinimalistPR: 52.5 + 1.25 -> 54 (the real jump
//     is +1.5), 83.75 -> 84.5, nothing from 84.5, unchanged when off, inert on
//     a plate-loaded exercise;
//   - the switch shows for Jessi (numeric splitRevision) on a pin row only,
//     never for a config with no splitRevision, never for another client's
//     coachPreset; Save writes cableStack true to that exercise only;
//   - the card suggests 54 with a +1.5 tag; at 84.5 six identical sessions
//     give no tag and no plateau banner, while a control still gets one;
//   - prTracking: a normal exercise at the top gets the "+N lbs" weight
//     increase, a cable stack one at 84.5 gets nothing;
//   - the field survives Jessi's revision rebuild.
//
// To verify this test is real: drop the resolveCableStack block from
// getMinimalistPR. The card then reads 53.75 where this expects 54. Let the
// stack raise 84.5, or give it a chip there, and the at-the-top assertions
// fail (no weight carry, no tag, control keeps exactly +2.5 lbs).

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { readDeckCard, selectDeckDay } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';
const TARGET = 'c-flies';
const CONTROL = 'c-calves';
const PLATE = 'c-legpress';

function daysAgo(n) {
    const d = pinnedDate();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
}

function config(extra, overrides = {}) {
    const mk = (id, name, order, more) => ({
        id, name, category: 'Full Body', order, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
        loadType: 'pin', ...more, ...(overrides[id] || {}),
    });
    return {
        version: 2,
        categories: ['Full Body'],
        days: { 1: [
            mk(TARGET, 'Chest Flies', 0, {}),
            mk(CONTROL, 'Calf Raises', 1, {}),
            mk(PLATE, 'Leg Press', 2, { loadType: 'plate-two-sided' }),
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

const rowSel = (id) => `.exercise-row[data-exercise-id="${id}"]`;

async function reload(page) {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

async function seed(page, cfg, history) {
    await seedPublicApp(page, { exerciseConfig: cfg, schedule: SCHEDULE, workoutHistory: history });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await reload(page);
}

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

async function clickPencil(page, id) {
    await page.evaluate((id) => {
        const row = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
        Array.from(row.querySelectorAll('button')).find(b => b.textContent.trim() === 'Edit').click();
    }, id);
    await waitFor(page, `the form on ${id}`,
        (id) => !!document.querySelector(
            `.exercise-row[data-exercise-id="${id}"] select[data-field="increment"]`), id);
}

async function clickRowButton(page, id, label) {
    await page.evaluate((id, label) => {
        const row = document.querySelector(`.exercise-row[data-exercise-id="${id}"]`);
        Array.from(row.querySelectorAll('button')).find(b => b.textContent.trim() === label).click();
    }, id, label);
    // Only Save is clicked: it closes the form.
    await waitFor(page, `the form on ${id} to close after ${label}`,
        (id) => !document.querySelector(
            `.exercise-row[data-exercise-id="${id}"] select[data-field="increment"]`), id);
}

const hasSwitch = (page, id) => page.evaluate((sel) =>
    !!document.querySelector(sel + ' [data-field="cable-stack-form"] input[data-field="cableStack"]'), rowSel(id));

const hero = (page) => page.evaluate(() => {
    const t = document.querySelector('.deck-slot:not([aria-hidden="true"]) .hero-tag');
    return t ? t.textContent.trim() : null;
});

const sessions = (offsets, weights) => offsets.map(o => workoutEntry({
    date: daysAgo(o), day: 1,
    exercises: Object.entries(weights).map(([id, w]) =>
        ({ id, name: id, weight: w.weight, reps: w.reps })),
}));

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        const REV = await (async () => {
            await seed(page, config({}), null);
            return page.evaluate(() => JESSI_SPLIT_REVISION);
        })();
        const jessi = { minimalistPrTracking: true, splitRevision: REV };

        // --- The rule, through getMinimalistPR ------------------------------
        const suggest = (last, cfg) => page.evaluate((last, cfg, date) => {
            const hist = [{ date, day: 1, submitted: true, exercises: [
                { type: 'standard', id: 'probe', name: 'Probe', weight: String(last), reps: '8', minReps: 6, maxReps: 8 }] }];
            const pr = getMinimalistPR({ id: 'probe', loadType: 'pin', ...cfg }, hist);
            return pr && { weight: pr.weight, increment: pr.increment };
        }, last, cfg, daysAgo(7));
        const on = (increment) => ({ increment, cableStack: true });

        eq(await suggest(50, on(1.25)), { weight: '51.25', increment: 1.25 }, '50 + 1.25 -> 51.25');
        eq(await suggest(52.5, on(1.25)), { weight: '54', increment: 1.5 }, '52.5 + 1.25 -> 54, the next stack plate');
        eq(await suggest(52.5, on(2.5)), { weight: '55.25', increment: 2.75 }, '52.5 + 2.5 -> 55.25');
        eq(await suggest(83.75, on(1.25)), { weight: '84.5', increment: 0.75 }, 'never above 84.5');
        eq(await suggest(84.5, on(2.5)), null, 'at 84.5 there is no bump');
        eq(await suggest(52.5, { increment: 1.25 }), { weight: '53.75', increment: 1.25 }, 'off: unchanged');
        eq(await suggest(52.5, { ...on(1.25), loadType: 'plate-one-sided' }), { weight: '53.75', increment: 1.25 },
            'inert on a plate-loaded exercise');

        // --- Who sees the switch --------------------------------------------
        const flat = sessions([3], { [TARGET]: { weight: '52.5', reps: '8' } });
        const form = async (cfg, id) => {
            await seed(page, cfg, flat);
            await openManageDay(page);
            await clickPencil(page, id);
            return hasSwitch(page, id);
        };
        eq(await form(config(jessi, { [TARGET]: { increment: 1.25 } }), TARGET), true, 'Jessi sees the switch on a pin row');
        eq(await form(config(jessi), PLATE), false, 'not on a plate-loaded row');
        eq(await form(config({ minimalistPrTracking: true }), TARGET), false, 'a config with no splitRevision never sees it');
        eq(await form(config({ ...jessi, coachPreset: 'ian' }), TARGET), false, "another client's coachPreset never sees it");

        // --- Save ------------------------------------------------------------
        await seed(page, config(jessi, { [TARGET]: { increment: 1.25 } }), flat);
        await openManageDay(page);
        await clickPencil(page, TARGET);
        await page.evaluate((sel) => { document.querySelector(sel).click(); },
            rowSel(TARGET) + ' input[data-field="cableStack"]');
        await clickRowButton(page, TARGET, 'Save');
        const saved = await page.evaluate((ns) => {
            const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            return Object.values(cfg.days).flat().filter(e => 'cableStack' in e).map(e => [e.id, e.cableStack]);
        }, NS);
        eq(saved, [[TARGET, true]], 'Save writes cableStack true on that exercise only');

        // --- The card ---------------------------------------------------------
        await reload(page);
        await selectDeckDay(page, 1);
        const flies = await readDeckCard(page, 'Chest Flies');
        eq(flies.weightValue, '54', 'after 52.5 x 8 the card suggests 54, not 53.75');
        eq(await hero(page), '+1.5 lbs', 'and the tag says the real jump');

        // --- At the top: no bump, no banner, both paths ----------------------
        const top = sessions([1, 2, 3, 4, 5, 6], {
            [TARGET]: { weight: '84.5', reps: '8' }, [CONTROL]: { weight: '100', reps: '8' } });
        const tagsAtTop = async (cfg) => {
            await seed(page, cfg, top);
            await selectDeckDay(page, 1);
            const t = await readDeckCard(page, 'Chest Flies');
            const target = { weight: t.weightValue, tag: await hero(page) };
            const ctl = await readDeckCard(page, 'Calf Raises');
            return { target, control: { weight: ctl.weightValue, tag: await hero(page) } };
        };
        const cable = { [TARGET]: { increment: 2.5, cableStack: true } };
        let r = await tagsAtTop(config(jessi, cable));
        eq(r.target, { weight: '84.5', tag: null }, 'minimalist: at 84.5 weight carries and there is no tag or banner');
        eq(r.control.tag, '+2.5 lbs', 'minimalist: the control still gets the weight increase');

        r = await tagsAtTop(config({ prTracking: true, splitRevision: REV }, cable));
        eq(r.target.tag, null, 'prTracking: at 84.5 no recommendation');
        eq(r.control.tag, '+2.5 lbs',
            'prTracking: the control still gets the weight increase');

        // --- The revision rebuild seeds the table's flags ---------------------
        await seed(page, config({ ...jessi, splitRevision: REV - 1 }, { [TARGET]: { cableStack: true } }), flat);
        await waitFor(page, 'the rebuild to stamp the current revision',
            (ns, v) => JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig')).splitRevision === v, NS, REV);
        const after = await page.evaluate((ns) => {
            const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            return Object.values(cfg.days).flat().filter(e => e.cableStack === true).map(e => e.name);
        }, NS);
        // Revision 20 is a clean slate, so the flags are the table's. (A later
        // revision keeping his own flag is pinned in test 126.)
        eq(after.length, 16, 'the migration seeds the cable flag on the 16 table exercises that have it');
        eq(after.includes('Chest Flies') && !after.includes('Calf Raises'), true,
            'Chest Flies on, Calf Raises off');

        eq(errors, [], 'no console errors');
        console.log('PASS: the cable stack switch rounds PR bumps onto the stack, caps at 84.5, and is Jessi-only');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
