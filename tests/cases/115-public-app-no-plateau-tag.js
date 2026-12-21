// What this test covers
// ----------------------
// The "Plateau detected" tag is gone: a minimalist client whose exercise
// repeats the same weight and reps for 3, 5 or 6 sessions in a row sees
// exactly one chip, +1 rep, on the revealed card, however long the run, and
// the card's text never mentions a plateau.
//
// Three exercises, each at the same 100 x 6 (inside the 5-8 range, so no
// weight bump competes for the tag), with runs of 3, 5 and 6 sessions.
//
// To verify this test is real: restore getMinimalistStagnation and its
// "Plateau detected" hero tag; the six-session exercise grows a tag. Render
// the plateau as a second chip beside +1 rep and the chip-list assertion
// fails; render it anywhere else on the card and the text check fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, selectDeckDay } = require('../lib/deck');
const { eq } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';
const IDS = { three: 'ex-three', five: 'ex-five', six: 'ex-six' };
const RUN = { three: 3, five: 5, six: 6 };

const dayOffset = (days) => {
    const d = pinnedDate();
    d.setDate(d.getDate() + days);
    d.setHours(9, 0, 0, 0);
    return d.toISOString();
};

function config() {
    const mk = (id, name, order) => ({ id, name, category: 'Push', order, type: 'standard', minReps: 5, maxReps: 8 });
    return {
        version: 2,
        categories: ['Push'],
        minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        days: { 1: [mk(IDS.three, 'Three Flat', 0), mk(IDS.five, 'Five Flat', 1), mk(IDS.six, 'Six Flat', 2)] },
    };
}

// Six sessions; an exercise appears in the newest RUN[key] of them only, so
// its run of identical sets is exactly that long.
function history() {
    const out = [];
    for (let i = 1; i <= 6; i++) {
        out.push({
            date: dayOffset(-2 * i), day: 1, week: 1, submitted: true, plateauBusters: [],
            exercises: Object.keys(IDS).filter(k => i <= RUN[k]).map(k => ({
                id: IDS[k], name: k, category: 'Push', type: 'standard',
                weight: '100', reps: '6', minReps: 5, maxReps: 8,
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

// Every chip on the revealed card, so a second (plateau) chip cannot hide
// behind the first.
async function heroTags(page, id) {
    await goToCardById(page, id);
    await revealCard(page);
    return page.evaluate((sel) =>
        Array.from(document.querySelectorAll(sel + ' .hero-tag')).map(t => t.textContent.trim()),
    ACTIVE);
}
async function cardHasPlateau(page, id) {
    await goToCardById(page, id);
    return page.evaluate((sel) => /plateau/i.test(document.querySelector(sel).textContent), ACTIVE);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: history(), schedule: SCHEDULE });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await selectDeckDay(page, 1);

        eq(await heroTags(page, IDS.three), ['+1 rep'], 'three identical sessions show only the +1 rep chip');
        eq(await heroTags(page, IDS.five), ['+1 rep'], 'five identical sessions show only the +1 rep chip');
        eq(await heroTags(page, IDS.six), ['+1 rep'], 'six identical sessions show the +1 rep chip, not "Plateau detected"');

        for (const k of Object.keys(IDS)) {
            eq(await cardHasPlateau(page, IDS[k]), false, `${k}: no "plateau" text anywhere on the card`);
        }

        eq(errors, [], 'no console errors');
        console.log('PASS: no plateau tag after any run of identical sessions.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
