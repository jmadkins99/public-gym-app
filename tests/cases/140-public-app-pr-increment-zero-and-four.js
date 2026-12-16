// What this test covers
// ----------------------
// PR increments 0 and 4 (spec 16, F7 and F9). 0 means "never bump": the
// card holds last session's weight, and shows no "+N lbs" tag, no "Plateau
// detected" banner and no "Strength Gains" recommendation, even after six
// identical sessions at the top of the range. 4 on a two-sided plate machine
// doubles to 8 through the existing rule. Every mode raises the weight the same
// way, so minimalistPrTracking, prTracking and no mode are all checked.
//
// To verify this test is real: remove the isNoBump guards. The 0 exercise
// shows a "+2.5"-style bump chip and a held weight that grew. Break the
// two-sided doubling and the 4 exercise stops at 104 / "+4 lbs". Change the
// default increment or its chip text and the control's exact "+2.5 lbs" fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, selectDeckDay } = require('../lib/deck');
const { eq, ok } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';
const ZERO = 'ex-zero';
const FOUR = 'ex-four';
const DEFAULT = 'ex-default';

const dayOffset = (days) => {
    const d = pinnedDate();
    d.setDate(d.getDate() + days);
    d.setHours(9, 0, 0, 0);
    return d.toISOString();
};

function config(flag) {
    const mk = (id, name, order, extra) => ({
        id, name, category: 'Push', order, type: 'standard', minReps: 5, maxReps: 8, ...extra,
    });
    return {
        version: 2,
        categories: ['Push'],
        ...(flag === 'noMode' ? {} : { [flag]: true }),
        days: { 1: [
            mk(ZERO, 'Zero Step', 0, { increment: 0 }),
            mk(FOUR, 'Four Step', 1, { increment: 4, loadType: 'plate-two-sided' }),
            mk(DEFAULT, 'Default Step', 2, {}),
        ] },
    };
}

// Six sessions, all at the top of the range, so every exercise would both
// bump and (for minimalist) look plateaued.
function history() {
    const out = [];
    for (let i = 1; i <= 6; i++) {
        out.push({
            date: dayOffset(-2 * i), day: 1, week: 1, submitted: true, plateauBusters: [],
            exercises: [ZERO, FOUR, DEFAULT].map(id => ({
                id, name: id, category: 'Push', type: 'standard',
                weight: '100', reps: '8', minReps: 5, maxReps: 8,
            })),
        });
    }
    return out;
}

const SCHEDULE = {
    version: 2, scheduleIsExplicit: true, totalWorkoutDays: 1,
    workoutDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
};

async function read(page, id) {
    await goToCardById(page, id);
    await revealCard(page);
    return page.evaluate((sel) => {
        const slot = document.querySelector(sel);
        const t = slot.querySelector('.hero-tag');
        const input = slot.querySelector('input[type="number"], input[inputmode="decimal"]');
        return { tag: t ? t.textContent.trim() : null, weight: input ? input.value : '' };
    }, ACTIVE);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        for (const flag of ['minimalistPrTracking', 'prTracking', 'noMode']) {
            await seedPublicApp(page, { exerciseConfig: config(flag), schedule: SCHEDULE, workoutHistory: history() });
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            await selectDeckDay(page, 1);

            const zero = await read(page, ZERO);
            eq(zero.weight, '100', `${flag}: increment 0 holds the weight`);
            eq(zero.tag, '+1 rep', `${flag}: increment 0 has only the +1 rep chip, no +N lbs, plateau banner or recommendation`);

            const four = await read(page, FOUR);
            eq(four.weight, '108', `${flag}: 4 on a two-sided machine steps by 8`);
            eq(four.tag, '+8 lbs', `${flag}: and the tag says +8 lbs`);

            const dflt = await read(page, DEFAULT);
            eq(dflt.tag, '+2.5 lbs', `${flag}: the control exercise (default increment) shows exactly +2.5 lbs`);
        }

        // 0 and 4 are saved as numbers and survive a reload.
        const saved = await page.evaluate((ns) => {
            const cfg = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            return cfg.days[1].map(e => e.increment);
        }, NS);
        eq(saved, [0, 4, undefined], '0 and 4 are kept in the saved config');

        ok(errors.length === 0, `no console errors (${JSON.stringify(errors)})`);
        console.log('PASS: increment 0 never bumps or flags a plateau; 4 doubles to 8 on two-sided.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
