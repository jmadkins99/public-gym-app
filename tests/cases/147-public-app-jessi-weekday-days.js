// What this test covers
// ----------------------
// Jessi's Day comes from his weekday map (JESSI_SPLIT_SCHEDULE: Mon Anterior,
// Tue Posterior, alternating, Sun Anterior) on the local date (ticket #60),
// on a seeded two-day config carrying his numeric `splitRevision` mark. His
// SAVED weekday map is the constant's opposite on every day used here
// (Tuesday Anterior, every other day Posterior), so every Day below proves
// the constant decides, not the saved map:
//   1. His history does not decide: Tuesday after a Posterior session opens
//      Posterior and Wednesday after an Anterior one opens Anterior (the old
//      alternation said the reverse). Tuesday 18:00 Phoenix, already
//      Wednesday in UTC, still opens Posterior.
//   2. Today's unsubmitted session locks its Day across reloads, over both a
//      Day picked in Settings and the map, and freezes the Settings toggle.
//   3. Submit Day of a hand-picked Anterior session on a Tuesday lands on the
//      map's Posterior, drops the pick, and its Day Breakdown counts the
//      submitted Day ("Day 1 Breakdown", 1 / 3).
//   4. The Settings toggle beats the map until midnight and survives a
//      reload; then Monday's map (Anterior) and Tuesday's (Posterior) resume.
//   5. His deck has no day pills. A config WITHOUT the mark (Ian's shape: the
//      same two days and the same saved map) keeps its pills and its saved
//      weekday map (Wednesday: Posterior) and gets no toggle.
//
// To verify this test is real: make `isJessiConfig` (migrations.jessi.js)
// return true for any config, and (5) fails. Read the weekday with
// getUTCDay() in getJessiDefaultDay, and the 18:00 check in (1) fails. Put
// the old "Posterior after Anterior" branch back ahead of the map, and (1)
// fails. Check the pick before the lock in jessiPickDay, and (2) fails. Drop
// the setCurrentDay after Submit Day, and (3) stays on Anterior.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, logCard, submitDay } = require('../lib/deck');
const { setNow } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');

// Fill a card's weight and reps (the way a thumb would) before LOG.
async function enterSet(page, id, weight, reps) {
    await goToCardById(page, id);
    await revealCard(page);
    await page.evaluate((sel, w, r) => {
        const card = document.querySelector(sel);
        const input = card.querySelector('input[type="number"][inputmode="decimal"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, w);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const repsEl = card.querySelector('select[data-field="reps"]') ||
            card.querySelector('input[type="number"][inputmode="numeric"]');
        const proto = repsEl.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
        Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(repsEl, r);
        repsEl.dispatchEvent(new Event(repsEl.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, ACTIVE, weight, reps);
    await waitFor(page, `${id} to show ${weight} x ${reps}`, (sel, w, r) => {
        const card = document.querySelector(sel);
        const wi = card.querySelector('input[type="number"][inputmode="decimal"]');
        const ri = card.querySelector('select[data-field="reps"]') ||
            card.querySelector('input[type="number"][inputmode="numeric"]');
        return wi.value === w && ri.value === r;
    }, ACTIVE, weight, reps);
}

const NS = 'gym-local:';
const ROSTER = { 1: ['a1', 'a2', 'a3'], 2: ['p1', 'p2', 'p3'] };
const NOW = '2026-11-24T12:00:00-07:00';          // a Tuesday: the map says Posterior
const YESTERDAY = '2026-11-23T16:00:00.000Z';
const TODAY = '2026-11-24T16:00:00.000Z';

// His saved map: Anterior (Day 1) on Tuesday, Posterior (Day 2) every other
// day, the constant's opposite on every day this case uses. His Day must
// ignore it.
function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: dayOfWeek === 'Tuesday' ? 1 : 2 })),
    };
}

function config(jessi) {
    const cats = { 1: 'Anterior', 2: 'Posterior' };
    const mk = (day) => ROSTER[day].map((id, order) => ({
        id, name: cats[day] + ' ' + (order + 1), category: cats[day], order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    }));
    return {
        version: 2, categories: ['Anterior', 'Posterior'], minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 },
        ...(jessi ? { coachPreset: 'jessi', splitRevision: 99 } : {}),
        days: { 1: mk(1), 2: mk(2) },
    };
}

const row = (id, logged) => ({
    id, name: id, type: 'standard', weight: logged ? '100' : '', reps: logged ? '6' : '', minReps: 5, maxReps: 8,
});
const session = (date, day, ids, { submitted, logged } = {}) => ({
    date, day, week: 1, submitted: !!submitted, plateauBusters: [],
    exercises: ids.map((id, i) => row(id, logged === undefined ? i === 0 : logged)),
});

// Which Day's deck is showing: the first card of the roster says.
const activeDay = (page) => page.evaluate((sel) => {
    const card = document.querySelector(sel + ' .card[data-exercise-id]');
    const id = card && card.getAttribute('data-exercise-id');
    return id ? (id[0] === 'a' ? 1 : 2) : null;
}, ACTIVE);
const pills = (page) => page.evaluate(() => document.querySelectorAll('.day-pill').length);

async function open(browser, server, { history = [], jessi = true, now = NOW, pick = null } = {}) {
    const page = await browser.newPage();
    const errors = attachConsole(page);
    // An alert would freeze every later evaluate; fail loudly instead.
    page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
    await setNow(page, now);
    await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
    await seedPublicApp(page, { exerciseConfig: config(jessi), workoutHistory: history, schedule: schedule() });
    await page.evaluate((ns, day) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        // A Day picked in Settings today, as todayOnlyStorage stores it.
        if (day) localStorage.setItem(ns + 'dayPick', JSON.stringify({ date: new Date().toDateString(), day }));
    }, NS, pick);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    await waitFor(page, 'the first card of the Day to render', (sel) => !!document.querySelector(sel + ' .card[data-exercise-id]'), ACTIVE);
    return { page, errors };
}

const reload = async (page) => {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    await waitFor(page, 'the first card of the Day to render', (sel) => !!document.querySelector(sel + ' .card[data-exercise-id]'), ACTIVE);
};

const openSettings = async (page) => {
    await page.evaluate(() => document.querySelector('.settings-btn').click());
    await waitFor(page, 'Settings to open', () => !!document.querySelector('.modal'));
};
const closeSettings = async (page) => {
    await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('.modal-btn')).find(x => /^Close$/.test(x.textContent.trim()));
        if (b) b.click();
    });
    await waitFor(page, 'Settings to close', () => !document.querySelector('.modal'));
};
const toggle = (page) => page.evaluate(() => {
    const t = document.querySelector('[data-jessi-day-toggle]');
    if (!t) return null;
    return {
        locked: t.hasAttribute('data-locked'),
        active: (t.querySelector('.day-pill.active') || {}).textContent || null,
        disabled: Array.from(t.querySelectorAll('button')).every(b => b.disabled),
    };
});
const pickInSettings = async (page, day) => {
    await page.evaluate((d) => document.querySelector('[data-jessi-day="' + d + '"]').click(), day);
    await waitFor(page, 'the Settings toggle to show Day ' + day,
        (d) => document.querySelector('[data-jessi-day="' + d + '"]').classList.contains('active'), day);
};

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

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        // === 1. The map decides, not his history ===========================
        const WEDNESDAY = '2026-11-25T12:00:00-07:00';
        const cases = [
            ['Tuesday, no session', NOW, [], 2],
            ['Tuesday, after a Posterior session', NOW, [session(YESTERDAY, 2, ROSTER[2], { submitted: true })], 2],
            ['Tuesday 18:00, Wednesday in UTC', '2026-11-24T18:00:00-07:00', [], 2],
            ['Wednesday, after an Anterior session', WEDNESDAY, [session(TODAY, 1, ROSTER[1], { submitted: true })], 1],
        ];
        for (const [label, now, history, want] of cases) {
            const { page, errors } = await open(browser, server, { history, now });
            eq(await activeDay(page), want, label + ': the Day is ' + (want === 1 ? 'Anterior' : 'Posterior'));
            eq(await pills(page), 0, 'his deck has no day pills');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        // === 2. Unsubmitted today locks the Day across reloads ============
        {
            // The map and a Settings pick both say Posterior today; today's
            // open session is on Anterior and wins over both.
            const history = [
                session(TODAY, 1, ROSTER[1]),
                session(YESTERDAY, 2, ROSTER[2], { submitted: true }),
            ];
            const { page } = await open(browser, server, { history, pick: 2 });
            eq(await activeDay(page), 1, 'today\'s unsubmitted Anterior session beats the pick and the map');
            await reload(page);
            eq(await activeDay(page), 1, 'and the lock survives a reload');
            await openSettings(page);
            const t = await toggle(page);
            ok(t && t.locked && t.disabled, 'the Settings toggle is locked while a session is open');
            await closeSettings(page);
            await page.close();
        }

        // === 3. Submit Day lands on the map's Day and drops the pick =====
        {
            const history = [session(YESTERDAY, 2, ROSTER[2], { submitted: true })];
            const { page } = await open(browser, server, { history, pick: 1 });
            eq(await activeDay(page), 1, 'the pick puts Tuesday on Anterior');
            await enterSet(page, 'a1', '100', '6');
            ok(await logCard(page), 'logged one Anterior card');
            ok(await submitDay(page), 'Submit Day clicked');
            await waitFor(page, 'the Day Breakdown', () => /Breakdown/.test(document.body.textContent));
            const text = await page.evaluate(() => document.querySelector('.modal').textContent);
            ok(/Day 1 Breakdown/.test(text), 'the Breakdown is for Day 1, the Day submitted: ' + text.slice(0, 60));
            ok(/1 \/ 3/.test(text), 'and counts its roster (1 / 3): ' + text);
            await page.evaluate(() => {
                const b = Array.from(document.querySelectorAll('.modal-btn, button'))
                    .find(x => /close|done|ok/i.test(x.textContent.trim()));
                if (b) b.click();
            });
            await waitFor(page, 'the Breakdown to close', () => !document.querySelector('.modal'));
            eq(await activeDay(page), 2, 'the deck lands on the map\'s Day for Tuesday, Posterior');
            eq(await page.evaluate((ns) => localStorage.getItem(ns + 'dayPick'), NS), null, 'and the pick is dropped');
            await reload(page);
            eq(await activeDay(page), 2, 'and a reload agrees: the submitted Day does not lock');
            await openSettings(page);
            const t = await toggle(page);
            ok(t && !t.locked && !t.disabled, 'the toggle is free again after Submit Day');
            await closeSettings(page);
            await page.close();
        }

        // === 4. The Settings toggle beats the map until midnight ==========
        {
            // Sunday and Monday are both Anterior on the map, so a Posterior
            // pick on Sunday must give way to Anterior on Monday.
            const { page } = await open(browser, server, { now: '2026-11-29T12:00:00-07:00' });
            eq(await activeDay(page), 1, 'Sunday opens Anterior');
            await openSettings(page);
            const t = await toggle(page);
            eq(t && t.active, 'Anterior', 'the toggle shows the active Day');
            await pickInSettings(page, 2);
            await closeSettings(page);
            eq(await activeDay(page), 2, 'the pick beats the map');
            await reload(page);
            eq(await activeDay(page), 2, 'and it survives a reload the same day');
            await skipADay(page);
            await foreground(page);
            await waitFor(page, 'the map (Monday: Anterior) to resume after midnight', () => {
                const c = document.querySelector('.deck .card[data-exercise-id]');
                return c && c.getAttribute('data-exercise-id')[0] === 'a';
            });
            // A second midnight: Tuesday's Posterior, so the rollover follows
            // the map rather than resetting to Anterior.
            await skipADay(page);
            await foreground(page);
            await waitFor(page, 'the map (Tuesday: Posterior) after the next midnight', () => {
                const c = document.querySelector('.deck .card[data-exercise-id]');
                return c && c.getAttribute('data-exercise-id')[0] === 'p';
            });
            await page.close();
        }

        // === 5. The same config without his mark is not him ===============
        {
            const { page, errors } = await open(browser, server, { jessi: false, now: '2026-11-25T12:00:00-07:00' });
            ok((await pills(page)) >= 2, 'a client without the mark keeps day pills');
            eq(await activeDay(page), 2, 'and its saved weekday map (Wednesday: Posterior) still picks the Day');
            await openSettings(page);
            eq(await toggle(page), null, 'and has no Day toggle');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        console.log('PASS: Jessi opens on his weekday map\'s Day; nobody else changes.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
