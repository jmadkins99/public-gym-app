// What this test covers
// ----------------------
// Review fixes for spec #16 (group A): Jessi's migrations and the PR engines.
//
//   - the cable stack is Jessi-only at the PR calculation too: Ian's config
//     with an imported `cableStack: true` still gets the plain 53.75 bump;
//   - `cableStack` is "true or absent": the preset and the revision rebuild
//     never write false, and switching it off in the form drops the field;
//   - advancedPrTracking: a plateau-buster flag shows no "Plateau buster" tag
//     at increment 0 or at the cable top (a control with neither still does);
//   - his Day comes from his weekday map on the local date (each weekday,
//     and 18:00 Phoenix, already tomorrow in UTC), never from his history;
//   - the revision-20 switch closes only today's open sessions.
//
// To verify this test is real: drop the isJessi gate around the card's
// cable-stack config, or put the `submitted: true` map back on every open
// session; the matching assertions below then fail. Read the weekday with
// getUTCDay() in getJessiDefaultDay and the 18:00 check fails; put the old
// alternation back ahead of the map and the two history checks fail.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { readDeckCard, selectDeckDay } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { setNow } = require('web-test-kit/lib/clock');
const { pinnedDate } = require('../lib/default-clock');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';
const TARGET = 'c-flies';
const CONTROL = 'c-calves';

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
        days: { 1: [mk(TARGET, 'Chest Flies', 0, {}), mk(CONTROL, 'Calf Raises', 1, {})] },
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

async function seed(page, cfg, history) {
    await seedPublicApp(page, { exerciseConfig: cfg, schedule: SCHEDULE, workoutHistory: history });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
}

const hero = (page) => page.evaluate(() => {
    const t = document.querySelector('.deck-slot:not([aria-hidden="true"]) .hero-tag');
    return t ? t.textContent.trim() : null;
});

const sessions = (offsets, weights, extra = {}) => offsets.map(o => workoutEntry({
    date: daysAgo(o), day: 1, ...extra,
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
        await seed(page, config({}), null);
        const REV = await page.evaluate(() => JESSI_SPLIT_REVISION);

        // --- Cable stack is Jessi-only at the PR calculation ------------------
        const flat = sessions([3], { [TARGET]: { weight: '52.5', reps: '8' } });
        const cable = { [TARGET]: { increment: 1.25, cableStack: true } };
        await seed(page, config({ minimalistPrTracking: true }, cable), flat);   // no splitRevision
        await selectDeckDay(page, 1);
        eq((await readDeckCard(page, 'Chest Flies')).weightValue, '53.75',
            'a config that is not his ignores an imported cableStack');
        await seed(page, config({ minimalistPrTracking: true, splitRevision: REV }, cable), flat);
        await selectDeckDay(page, 1);
        eq((await readDeckCard(page, 'Chest Flies')).weightValue, '54', 'his config still snaps to the stack');

        // --- true or absent ----------------------------------------------------
        const flags = await page.evaluate((rev) => {
            const preset = buildJessiPreset();
            const fromPreset = Object.values(preset.workoutDays).flatMap(d => d.exercises);
            const cfg = { version: 2, splitRevision: rev - 1, days: { 1: [{ id: 'x', name: 'X' }] } };
            const out = migrateJessiSplit(cfg, [], null);
            const fromMigration = Object.values(out.config.days).flat();
            const bad = (list) => list.filter(e => 'cableStack' in e && e.cableStack !== true).length;
            return { preset: bad(fromPreset), migration: bad(fromMigration) };
        }, REV);
        eq(flags, { preset: 0, migration: 0 }, 'the preset and the rebuild never write cableStack false');

        await seed(page, config({ splitRevision: REV }, { [TARGET]: { increment: 1.25, cableStack: true } }), flat);
        await page.click('.settings-btn');
        await waitFor(page, 'the Manage Day 1 button',
            () => Array.from(document.querySelectorAll('.modal-btn')).some(b => b.textContent.includes('Manage Day 1 Exercises')));
        await page.evaluate(() => Array.from(document.querySelectorAll('.modal-btn'))
            .find(b => b.textContent.includes('Manage Day 1 Exercises')).click());
        await waitFor(page, 'the exercise rows', () => document.querySelectorAll('.exercise-row').length > 0);
        const row = `.exercise-row[data-exercise-id="${TARGET}"]`;
        await page.evaluate((sel) => Array.from(document.querySelector(sel).querySelectorAll('button'))
            .find(b => b.textContent.trim() === 'Edit').click(), row);
        await waitFor(page, 'the cable stack switch',
            (sel) => !!document.querySelector(sel + ' input[data-field="cableStack"]'), row);
        await page.evaluate((sel) => document.querySelector(sel + ' input[data-field="cableStack"]').click(), row);
        await page.evaluate((sel) => Array.from(document.querySelector(sel).querySelectorAll('button'))
            .find(b => b.textContent.trim() === 'Save').click(), row);
        await waitFor(page, 'the switch-off to reach storage', (ns, id) => {
            const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            const ex = Object.values(cfg.days).flat().find(e => e.id === id);
            return ex && ex.increment === 1.25 && !('cableStack' in ex);
        }, NS, TARGET);

        // --- Plateau buster at the limits (advancedPrTracking) ----------------
        const flagged = (weight) => {
            const list = sessions([2, 9], {
                [TARGET]: { weight, reps: '7' }, [CONTROL]: { weight: '50', reps: '7' } },
            );
            list[0].plateauBusters = [TARGET, CONTROL];
            return list;
        };
        const tags = async (cfg, hist) => {
            await seed(page, cfg, hist);
            await selectDeckDay(page, 1);
            await readDeckCard(page, 'Chest Flies');
            const target = await hero(page);
            await readDeckCard(page, 'Calf Raises');
            return { target, control: await hero(page) };
        };
        const adv = { advancedPrTracking: true, splitRevision: REV };
        let t = await tags(config(adv, { [TARGET]: { increment: 0 } }), flagged('40'));
        eq(t.target, null, 'increment 0: no plateau banner');
        eq(t.control, 'Plateau buster', 'the control still gets the banner');
        t = await tags(config(adv, { [TARGET]: { increment: 2.5, cableStack: true } }), flagged('84.5'));
        eq(t.target, null, 'cable top: no plateau banner');

        // Retry prompt and recovery weight are suppressed at the limits too, and
        // the cap is read past a newer NA row (the lookup the decrement uses).
        const hrow = (offset, w, reps, flagged) => {
            const s = workoutEntry({ date: daysAgo(offset), day: 1,
                exercises: [{ id: TARGET, name: TARGET, weight: w, reps }] });
            if (flagged) s.plateauBusters = [TARGET];
            return s;
        };
        const state = async (cfg, hist) => {
            await seed(page, cfg, hist);
            await selectDeckDay(page, 1);
            const card = await readDeckCard(page, 'Chest Flies');
            return { tag: await hero(page), weight: card.weightValue };
        };
        // Increment 0: older flag, last session below max reps = a retry; at max = recovery.
        let s = await state(config(adv, { [TARGET]: { increment: 0 } }),
            [hrow(2, '40', '7'), hrow(9, '30', '7', true)]);
        eq(s, { tag: null, weight: '40' }, 'increment 0: an older flag gives no retry prompt');
        s = await state(config(adv, { [TARGET]: { increment: 0 } }),
            [hrow(2, '40', '8'), hrow(9, '30', '7', true)]);
        eq(s, { tag: null, weight: '40' }, 'increment 0: an older flag gives no recovery weight');
        // Cable top: the same two, and a newer NA row must not mask the capped set.
        const capped = { [TARGET]: { increment: 2.5, cableStack: true } };
        s = await state(config(adv, capped), [hrow(2, '84.5', '7'), hrow(9, '70', '7', true)]);
        eq(s, { tag: null, weight: '84.5' }, 'cable top: an older flag gives no retry prompt');
        s = await state(config(adv, capped), [hrow(2, '84.5', '8'), hrow(9, '70', '7', true)]);
        eq(s, { tag: null, weight: '84.5' }, 'cable top: an older flag gives no recovery weight');
        s = await state(config(adv, capped), [hrow(1, 'NA', 'NA'), hrow(2, '84.5', '4', true)]);
        eq(s.tag, null, 'cable top behind a newer NA row: no banner');
        eq(s.weight !== '82', true, 'cable top behind a newer NA row: no decrement');
        // Control: below the cap the same shape still decrements.
        s = await state(config(adv, { [TARGET]: { increment: 2.5 } }), [hrow(1, 'NA', 'NA'), hrow(2, '40', '4', true)]);
        eq(s.weight, '37.5', 'below the cap the decrement still applies behind an NA row');

        // --- His weekday map decides, on the local date ----------------------
        // A page of its own, in Phoenix time (UTC-7, which createBrowser sets), so 18:00
        // local on a Monday is already Tuesday in UTC.
        {
            const tz = await browser.newPage();
            const tzErrors = attachConsole(tz);
            await setNow(tz, '2026-11-23T12:00:00-07:00');
            await tz.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
            const days = await tz.evaluate(() => {
                const roster = { 1: [{ id: 'a' }], 2: [{ id: 'p' }] };
                const at = (iso) => new Date(iso);
                const row = (iso, day, id) => ({ date: iso, day, submitted: true, exercises: [{ id }] });
                // Mon 2026-11-23 .. Sun 2026-11-29, at local noon.
                const week = [23, 24, 25, 26, 27, 28, 29].map(d =>
                    getJessiDefaultDay([], roster, at('2026-11-' + d + 'T12:00:00-07:00')));
                return {
                    week,
                    mondayEveningUtcTuesday: getJessiDefaultDay([], roster, at('2026-11-23T18:00:00-07:00')),
                    // The map, not his history, decides: an Anterior Sunday
                    // still leaves Monday on Anterior, and a Posterior Tuesday
                    // with Wednesday skipped still leaves Thursday on
                    // Posterior. The old alternation said the reverse of both.
                    afterAnterior: getJessiDefaultDay([row('2026-11-29T12:00:00-07:00', 1, 'a')], roster,
                        at('2026-11-30T12:00:00-07:00')),
                    afterSkip: getJessiDefaultDay([row('2026-11-24T12:00:00-07:00', 2, 'p')], roster,
                        at('2026-11-26T12:00:00-07:00')),
                };
            });
            eq(days.week, [1, 2, 1, 2, 1, 2, 1],
                'Mon-Sun open on Anterior, Posterior, Anterior, Posterior, Anterior, Posterior, Anterior');
            eq(days.mondayEveningUtcTuesday, 1, 'Monday 18:00 local (Tuesday in UTC) is still Monday, so Anterior');
            eq(days.afterAnterior, 1, 'Monday after an Anterior Sunday is Anterior, as the map says');
            eq(days.afterSkip, 2, 'a skipped Wednesday does not shift Thursday off Posterior');
            eq(tzErrors, [], 'no console errors on the Phoenix page');
            await tz.close();
        }

        // --- The revision-20 switch closes only today's open sessions ---------
        const closed = await page.evaluate((rev) => {
            const cfg = { version: 2, splitRevision: rev - 1, days: { 1: [{ id: 'x', name: 'X' }] } };
            const hist = [
                { date: new Date().toISOString(), day: 1, submitted: false, exercises: [] },
                { date: new Date(Date.now() - 5 * 864e5).toISOString(), day: 1, submitted: false, exercises: [] },
            ];
            return migrateJessiSplit(cfg, hist, null).history.map(w => w.submitted);
        }, REV);
        eq(closed, [true, false], "today's open session is closed, an older one is left alone");

        eq(errors, [], 'no console errors');
        console.log('PASS: review fixes A: cable stack Jessi-only and true-or-absent, plateau limits, weekday map, switch scope');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
