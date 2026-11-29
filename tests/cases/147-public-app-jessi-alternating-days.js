// What this test covers
// ----------------------
// Jessi's alternating Days (spec #16, F22 and F17), on a seeded two-day config
// carrying his numeric `splitRevision` mark, ahead of the program switch:
//   1. No session, or a Full Body one (rows that belong to neither day's
//      roster), opens Anterior. After an Anterior session, Posterior; after a
//      Posterior one, Anterior. His weekday map is ignored (here it says
//      Posterior all week).
//   2. Anything unsubmitted logged today locks the Day across reloads.
//   3. Submit Day moves to the other Day, and its Day Breakdown counts the
//      submitted Day ("Day 1 Breakdown", 1 / 3), not the next Day's roster.
//   4. The Settings Day toggle picks a Day until midnight, survives a reload,
//      then the alternation resumes. It is disabled once something is logged.
//   5. His deck has no day pills. A config WITHOUT the mark (Ian's shape: the
//      same two days and the same map) keeps its pills and weekday map and
//      gets no toggle.
//
// To verify this test is real: make `isJessiConfig` (migrations.jessi.js)
// return true for any config. (5) fails. Make it identify him by shape instead
// of the mark and (5) fails too. Drop the `!w.submitted` filter on the Jessi
// follow effect and (3) lands on the wrong Day after a reload.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, logCard, submitDay } = require('../lib/deck');
const { setNow } = require('../lib/clock');
const { eq, ok } = require('../lib/assert');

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
const NOW = '2026-11-24T12:00:00-07:00';          // a Tuesday
const YESTERDAY = '2026-11-23T16:00:00.000Z';
const TODAY = '2026-11-24T16:00:00.000Z';

// Posterior (Day 2) every day of the week: the alternation must ignore it.
function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 2 })),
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

async function open(browser, server, { history = [], jessi = true, now = NOW } = {}) {
    const page = await browser.newPage();
    const errors = attachConsole(page);
    // An alert would freeze every later evaluate; fail loudly instead.
    page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
    await setNow(page, now);
    await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
    await seedPublicApp(page, { exerciseConfig: config(jessi), workoutHistory: history, schedule: schedule() });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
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
        // === 1. Alternation from the latest Anterior/Posterior session ====
        const cases = [
            ['no session', [], 1],
            ['a Full Body session', [session(YESTERDAY, 1, ['fb1', 'fb2'], { submitted: true })], 1],
            ['an Anterior session', [session(YESTERDAY, 1, ROSTER[1], { submitted: true })], 2],
            ['a Posterior session', [session(YESTERDAY, 2, ROSTER[2], { submitted: true })], 1],
        ];
        for (const [label, history, want] of cases) {
            const { page, errors } = await open(browser, server, { history });
            eq(await activeDay(page), want, 'after ' + label + ' the Day is ' + (want === 1 ? 'Anterior' : 'Posterior'));
            eq(await pills(page), 0, 'his deck has no day pills');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        // === 2. Unsubmitted today locks the Day across reloads ============
        {
            // Latest finished session is Posterior, so the alternation says
            // Anterior; today's open session is on Posterior and wins.
            const history = [
                session(TODAY, 2, ROSTER[2]),
                session(YESTERDAY, 2, ROSTER[2], { submitted: true }),
            ];
            const { page } = await open(browser, server, { history });
            eq(await activeDay(page), 2, 'today\'s unsubmitted Posterior session locks Posterior');
            await reload(page);
            eq(await activeDay(page), 2, 'and the lock survives a reload');
            await openSettings(page);
            const t = await toggle(page);
            ok(t && t.locked && t.disabled, 'the Settings toggle is locked while a session is open');
            await closeSettings(page);
            await page.close();
        }

        // === 3. Submit Day moves on; the Breakdown counts the submitted Day
        {
            const history = [session(YESTERDAY, 2, ROSTER[2], { submitted: true })];
            const { page } = await open(browser, server, { history });
            eq(await activeDay(page), 1, 'Anterior to start');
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
            eq(await activeDay(page), 2, 'the deck moved to Posterior');
            await reload(page);
            eq(await activeDay(page), 2, 'and a reload agrees: the submitted Day does not lock');
            await openSettings(page);
            const t = await toggle(page);
            ok(t && !t.locked && !t.disabled, 'the toggle is free again after Submit Day');
            await closeSettings(page);
            await page.close();
        }

        // === 4. The Settings toggle lasts until midnight ==================
        {
            const history = [session(YESTERDAY, 2, ROSTER[2], { submitted: true })];
            const { page } = await open(browser, server, { history });
            eq(await activeDay(page), 1, 'Anterior to start');
            await openSettings(page);
            const t = await toggle(page);
            eq(t && t.active, 'Anterior', 'the toggle shows the active Day');
            await pickInSettings(page, 2);
            await closeSettings(page);
            eq(await activeDay(page), 2, 'the pick changed the Day');
            await reload(page);
            eq(await activeDay(page), 2, 'and it survives a reload the same day');
            await skipADay(page);
            await foreground(page);
            await waitFor(page, 'the alternation to resume after midnight', () => {
                const c = document.querySelector('.deck .card[data-exercise-id]');
                return c && c.getAttribute('data-exercise-id')[0] === 'a';
            });
            await page.close();
        }

        // === 5. The same config without his mark is not him ===============
        {
            const { page, errors } = await open(browser, server, { jessi: false });
            ok((await pills(page)) >= 2, 'a client without the mark keeps day pills');
            eq(await activeDay(page), 2, 'and the weekday map (Posterior all week) still picks the Day');
            await openSettings(page);
            eq(await toggle(page), null, 'and has no Day toggle');
            eq(errors, [], 'no console errors');
            await page.close();
        }

        console.log('PASS: Jessi alternates Anterior and Posterior; nobody else changes.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
