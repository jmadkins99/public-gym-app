// What this test covers
// ----------------------
// The Day follows the clock and the other devices (spec #16, F18):
//   1. A tab left open across midnight re-chooses its Day when it returns to
//      the foreground on the new calendar day (weekday map: Monday -> Day 1,
//      Tuesday -> Day 2).
//   2. The switch forgets the open card, so a reload cannot pull the client
//      back to the other Day's card.
//   3. A device whose history shows today already logged on another Day
//      follows it, instead of the weekday map's Day.
//   4. A return to the foreground on the SAME calendar day changes nothing:
//      a Day picked by hand stays.
//
// To verify this test is real: delete the `today` state (the visibilitychange
// listener) in App.jsx. (1) fails. Delete the history-follow effect. (3) fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { goToCardById, revealCard, isRevealed, startAnchors, selectDeckDay, afterRender } = require('../lib/deck');
const { setNow } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');

const NS = 'gym-local:';
const ROSTER = { 1: ['a1', 'a2', 'a3'], 2: ['p1', 'p2', 'p3'] };

// Monday -> Day 1, Tuesday -> Day 2, everything else -> Day 1.
function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: dayOfWeek === 'Tuesday' ? 2 : 1 })),
    };
}

function config() {
    const mk = (day, cat) => ROSTER[day].map((id, order) => ({
        id, name: cat + ' ' + (order + 1), category: cat, order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    }));
    return {
        version: 2, categories: ['Front', 'Back'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        days: { 1: mk(1, 'Front'), 2: mk(2, 'Back') },
    };
}

const activeDay = (page) => page.evaluate(() => {
    const pill = document.querySelector('.day-pill.active');
    return pill ? pill.getAttribute('data-day-type') : null;
});

// Jump the page's clock forward a day, as if the tab sat open overnight.
const skipADay = (page) => page.evaluate(() => {
    const Prev = window.Date;
    function F(...args) {
        if (!new.target) return new Prev(F.now()).toString();
        return args.length === 0 ? new Prev(F.now()) : new Prev(...args);
    }
    F.prototype = Prev.prototype;
    F.now = () => Prev.now() + 24 * 3600 * 1000;
    F.parse = Prev.parse;
    F.UTC = Prev.UTC;
    window.Date = F;
});

const foreground = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

async function open(browser, server, now, { history } = {}) {
    const page = await browser.newPage();
    const errors = attachConsole(page);
    await setNow(page, now);
    await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
    await seedPublicApp(page, { exerciseConfig: config(), workoutHistory: history || [], schedule: schedule() });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    await waitFor(page, 'the Day pills to show an active Day', () => !!document.querySelector('.day-pill.active'));
    return { page, errors };
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        // === 1, 2, 4. Across midnight (Monday noon, a day later: Tuesday) ===
        {
            const { page, errors } = await open(browser, server, '2026-11-23T12:00:00-07:00');
            eq(await activeDay(page), '1', 'Monday opens on Day 1');

            await goToCardById(page, ROSTER[1][1]);
            await revealCard(page);
            ok(await isRevealed(page), 'Day 1 card two is open');
            ok((await startAnchors(page, NS))[ROSTER[1][1]], 'and anchored');

            // Same calendar day, back to the foreground: nothing changes.
            await foreground(page);
            await afterRender(page);
            eq(await activeDay(page), '1', 'a foreground return on the same date keeps the Day');
            ok(await isRevealed(page), 'and the open card');

            await skipADay(page);
            await foreground(page);
            await waitFor(page, 'the Day to follow the clock to Tuesday\'s Day 2', () => {
                const pill = document.querySelector('.day-pill.active');
                return pill && pill.getAttribute('data-day-type') === '2';
            });
            eq(Object.keys(await startAnchors(page, NS)), [], 'the switch forgot the open card, so a reload cannot restore it');
            eq(await isRevealed(page), false, 'and nothing is open on the new Day');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        // === 4b. A hand-picked Day survives a same-date return ============
        {
            const { page } = await open(browser, server, '2026-11-23T12:00:00-07:00');
            await selectDeckDay(page, 2);
            await foreground(page);
            await afterRender(page);
            eq(await activeDay(page), '2', 'a Day picked by hand stays through a same-date return');
            await page.close();
        }

        // === 3. Another device already logged today on Day 2 ==============
        {
            const now = '2026-11-23T12:00:00-07:00';   // Monday: the map says Day 1
            const history = [{
                date: '2026-11-23T16:00:00.000Z', day: 2, week: 1, submitted: false, plateauBusters: [],
                exercises: [{ id: 'p1', name: 'Back 1', type: 'standard', weight: '100', reps: '6', minReps: 5, maxReps: 8 }],
            }];
            const { page, errors } = await open(browser, server, now, { history });
            eq(await activeDay(page), '2', 'today already logged on Day 2 elsewhere: this device follows it');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        console.log('PASS: the Day follows the clock and the other devices.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
