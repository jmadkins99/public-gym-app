// What this test covers
// ----------------------
// Auto-submit (ticket #77, js/autoSubmit.js): an open session closes on its
// own, as if Submit Day had been tapped, once its calendar day has passed or
// 8 hours have gone by since its last LOG. It keeps its own date and Day,
// shows nothing on screen, and under advancedPrTracking gets the plateau
// busters Submit Day would have given it, judged only against the sessions
// before it.
//
// Part U calls autoSubmitSessions in the page:
//   U1 plateau busters judged against earlier sessions only. A later session
//      at a lower weight would clear the stall if it counted.
//   U2 a backlog closes oldest first: the older session's buster stops the
//      next one chaining a second. Newest first gives the newer one a buster.
//   U3 advancedPrTracking off records no busters, even for a set below range.
//   U4 the 8-hour line, and the fallback to the session's date for rows
//      without loggedAt.
//   U5 two open sessions on one past date (two Days) both close, in place.
//   U6 nothing due returns the same array, so the caller saves nothing.
// Part E drives the app:
//   E1 load: yesterday's open session is stored submitted, same date and Day,
//      with no Day Breakdown or alert.
//   E2 load, same date, last LOG 9 hours ago: closed, the deck shows its card
//      unlogged, and a LOG starts a second session on the date.
//   E3 foreground: a session 1 hour old stays open across a load; moving the
//      clock 8 hours on and returning to the foreground closes it and clears
//      the deck.
//   E4 Jessi: a same-date auto-submit lifts his Day lock, so he lands on his
//      weekday map's Day instead of the open session's.
//
// To verify this test is real:
//   - In autoSubmitSessions, judge against every other session
//     (`updated.filter(w => w !== session)`): U1 fails.
//   - Sort `due` newest first: U2 fails.
//   - Change AUTO_SUBMIT_GAP_MS to 9 hours: U4 and E2 fail.
//   - Drop the foreground effect's dependency on foregroundAt (`[]`): E3 fails.
// Not pinned: the load path's `!closedToday` guard on restoreOpenCard, which
// only matters with an open-card anchor, and no part here seeds one.

const { start } = require('../lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCardById, revealCard, logCard } = require('../lib/deck');
const { setNow } = require('../lib/clock');
const { eq, ok } = require('../lib/assert');

const NS = 'gym-local:';
const HOUR = 60 * 60 * 1000;
const NOW = '2026-11-24T12:00:00-07:00';           // a Tuesday, midday Phoenix
const at = (iso, hours) => new Date(Date.parse(iso) + hours * HOUR).toISOString();
const ROSTER = { 1: ['a1', 'a2', 'a3'], 2: ['p1', 'p2', 'p3'] };

function config({ jessi = false, advanced = false } = {}) {
    const cats = { 1: 'Anterior', 2: 'Posterior' };
    const mk = (day) => ROSTER[day].map((id, order) => ({
        id, name: cats[day] + ' ' + (order + 1), category: cats[day], order,
        typeId: 'standard', type: 'standard', sets: 1, minReps: 5, maxReps: 8,
    }));
    return {
        version: 2, categories: ['Anterior', 'Posterior'],
        ...(advanced ? { advancedPrTracking: true } : { minimalistPrTracking: true }),
        repsDropdown: { min: 5, max: 8 },
        ...(jessi ? { coachPreset: 'jessi', splitRevision: 99 } : {}),
        days: { 1: mk(1), 2: mk(2) },
    };
}

// Tuesday is Day 2 (Posterior), every other day Day 1, so E4 can tell the
// weekday map's Day from the open session's.
function schedule() {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
        version: 2, scheduleIsExplicit: true, totalWorkoutDays: 2,
        workoutDays: names.map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: dayOfWeek === 'Tuesday' ? 2 : 1 })),
    };
}

const row = (id, weight, reps, loggedAt) => ({
    id, name: id, type: 'standard', weight, reps, minReps: 5, maxReps: 8,
    ...(loggedAt ? { loggedAt } : {}),
});
const session = (date, day, rows, submitted = false) =>
    ({ date, day, week: 1, submitted, plateauBusters: [], exercises: rows });

const stored = (page) => page.evaluate((ns) =>
    JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory') || '[]'), NS);
const isDone = (page, id) => page.evaluate((sel, id) => {
    const card = document.querySelector(sel + ' .card[data-exercise-id="' + id + '"]');
    // A logged card renders its revealed face, with LOG marked logged.
    return !!card && (card.matches('.is-done') || !!card.querySelector('.log-btn.logged'));
}, ACTIVE, id);
const activeDay = (page) => page.evaluate((sel) => {
    const card = document.querySelector(sel + ' .card[data-exercise-id]');
    const id = card && card.getAttribute('data-exercise-id');
    return id ? (id[0] === 'a' ? 1 : 2) : null;
}, ACTIVE);

async function open(browser, server, { history, jessi = false, now = NOW }) {
    const page = await browser.newPage();
    const errors = attachConsole(page);
    page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
    await setNow(page, now);
    await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
    await seedPublicApp(page, { exerciseConfig: config({ jessi }), workoutHistory: history, schedule: schedule() });
    await page.evaluate((ns) => {
        localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
        localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    }, NS);
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    await waitFor(page, 'the first card of the Day to render',
        (sel) => !!document.querySelector(sel + ' .card[data-exercise-id]'), ACTIVE);
    return { page, errors };
}

async function partU(browser, server) {
    const { page, errors } = await open(browser, server, { history: [] });
    const r = await page.evaluate((NOW, HOUR) => {
        const now = new Date(NOW);
        const day = (n, h) => { const d = new Date(now); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
        const row = (id, weight, reps, loggedAt) => ({ id, name: id, type: 'standard', weight, reps, minReps: 5, maxReps: 8, ...(loggedAt ? { loggedAt } : {}) });
        const s = (date, rows, submitted = false, dayNum = 1) => ({ date, day: dayNum, week: 1, submitted, plateauBusters: [], exercises: rows });
        const out = {};

        // U1: 100x6 before, the open 100x6, then 90x6 after.
        const u1 = [s(day(-1, 9), [row('x', '90', '6')], true), s(day(-2, 9), [row('x', '100', '6')]), s(day(-3, 9), [row('x', '100', '6')], true)];
        out.u1 = autoSubmitSessions(u1, now, true).history[1].plateauBusters;

        // U2: a base, then two open stalls in a row.
        const u2 = [s(day(-2, 9), [row('x', '100', '6')]), s(day(-3, 9), [row('x', '100', '6')]), s(day(-4, 9), [row('x', '100', '6')], true)];
        const r2 = autoSubmitSessions(u2, now, true).history;
        out.u2 = { newer: r2[0].plateauBusters, older: r2[1].plateauBusters };

        // U3: below the range, mode off.
        out.u3 = autoSubmitSessions([s(day(-1, 9), [row('x', '100', '3')])], now, false).history[0];

        // U4: the 8-hour line and the date fallback.
        const ago = (h) => new Date(now.getTime() - h * HOUR).toISOString();
        const due = (w) => autoSubmitSessions([w], now, false).closed.length === 1;
        out.u4 = {
            under: due(s(ago(9), [row('x', '100', '6', ago(8) + ''), row('y', '100', '6', new Date(now.getTime() - 8 * HOUR + 60000).toISOString())])),
            at: due(s(ago(9), [row('x', '100', '6', ago(8))])),
            noStampOld: due(s(ago(9), [row('x', '100', '6')])),
            noStampNew: due(s(ago(1), [row('x', '100', '6')])),
        };

        // U5: two Days on one past date.
        const u5 = [s(day(-1, 10), [row('p', '50', '6')], false, 2), s(day(-1, 9), [row('x', '100', '6')], false, 1)];
        const r5 = autoSubmitSessions(u5, now, false);
        out.u5 = { closed: r5.closed.length, rows: r5.history.map(w => [w.date === u5[r5.history.indexOf(w)].date, w.day, w.submitted]) };

        // U6: nothing due.
        const u6 = [s(day(0, 11), [row('x', '100', '6', now.toISOString())])];
        out.u6 = autoSubmitSessions(u6, now, false).history === u6;
        return out;
    }, NOW, HOUR);

    eq(r.u1, ['x'], 'U1: the open stall is judged against the session before it, not the lighter one after');
    eq(r.u2.older, ['x'], 'U2: the older open stall gets its buster');
    eq(r.u2.newer, [], 'U2: the newer one does not chain a second, so the backlog closed oldest first');
    eq(r.u3.submitted, true, 'U3: a past open session closes with the mode off');
    eq(r.u3.plateauBusters, [], 'U3: and records no busters');
    eq(r.u4.under, false, 'U4: a last LOG just under 8 hours ago keeps the session open');
    eq(r.u4.at, true, 'U4: a last LOG 8 hours ago closes it');
    eq(r.u4.noStampOld, true, 'U4: rows without loggedAt fall back to the date, 9 hours ago: closed');
    eq(r.u4.noStampNew, false, 'U4: and to a date 1 hour ago: still open');
    eq(r.u5.closed, 2, 'U5: both open sessions on the past date close');
    eq(r.u5.rows, [[true, 2, true], [true, 1, true]], 'U5: each keeps its date and Day, in place');
    eq(r.u6, true, 'U6: nothing due returns the same history');
    eq(errors, [], 'Part U: no page errors');
    await page.close();
}

async function partE1(browser, server) {
    const yesterday = at(NOW, -27);
    const { page, errors } = await open(browser, server, {
        history: [session(yesterday, 1, [row('a1', '100', '6', yesterday)])],
    });
    await waitFor(page, 'yesterday\'s session to be stored submitted', (ns) =>
        JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'))[0].submitted === true, NS);
    const [w] = await stored(page);
    eq([w.date, w.day, w.plateauBusters], [yesterday, 1, []], 'E1: it keeps its date and Day, no busters with the mode off');
    ok(!(await page.evaluate(() => !!document.querySelector('.modal'))), 'E1: no Day Breakdown or other modal shows');
    eq(errors, [], 'E1: no alert and no page errors');
    await page.close();
}

async function partE2(browser, server) {
    const morning = at(NOW, -9);
    const second = await open(browser, server, {
        history: [session(morning, 2, [row('p1', '100', '6', morning), row('p2', '', '')])],
    });
    const p = second.page;
    await waitFor(p, 'the 03:00 session to be stored submitted', (ns) =>
        JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'))[0].submitted === true, NS);
    eq(await activeDay(p), 2, 'E2: the deck is on Day 2, the closed session\'s Day');
    await goToCardById(p, 'p1');
    eq(await isDone(p, 'p1'), false, 'E2: its logged card no longer shows as logged');
    await revealCard(p);
    await logCard(p);
    await waitFor(p, 'a second session to be stored', (ns) =>
        JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory')).length === 2, NS);
    const hist = await stored(p);
    eq(hist.map(w => [w.day, w.submitted]), [[2, false], [2, true]], 'E2: the LOG starts a new open session; the closed one stays');
    eq(hist[1].date, morning, 'E2: the closed session keeps its own date');
    eq(second.errors, [], 'E2: no alert and no page errors');
    await p.close();
}

async function partE3(browser, server) {
    const hourAgo = at(NOW, -1);
    const { page, errors } = await open(browser, server, {
        history: [session(hourAgo, 2, [row('p1', '100', '6', hourAgo)])],
    });
    await goToCardById(page, 'p1');
    eq(await isDone(page, 'p1'), true, 'E3: a session 1 hour old stays open, its card logged');
    eq((await stored(page))[0].submitted, false, 'E3: and stored open');

    // Eight hours on (still Tuesday), then back to the foreground.
    await page.evaluate((ms) => window.__setClockOffset(ms), Date.parse(at(NOW, 8)) - Date.now());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(page, 'the session to be stored submitted after the foreground', (ns) =>
        JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'))[0].submitted === true, NS);
    await goToCardById(page, 'p1');
    await waitFor(page, 'the card to show unlogged', (sel) => {
        const card = document.querySelector(sel + ' .card[data-exercise-id="p1"]');
        return !!card && !card.matches('.is-done') && !card.querySelector('.log-btn.logged');
    }, ACTIVE);
    ok(!(await page.evaluate(() => !!document.querySelector('.modal'))), 'E3: no Day Breakdown shows');
    eq(errors, [], 'E3: no alert and no page errors');
    await page.close();
}

async function partE4(browser, server) {
    const early = at(NOW, -9);   // 03:00 Tuesday, Anterior (Day 1)
    const { page, errors } = await open(browser, server, {
        jessi: true,
        history: [session(early, 1, [row('a1', '100', '6', early)])],
    });
    await waitFor(page, 'his session to be stored submitted', (ns) =>
        JSON.parse(localStorage.getItem(ns + 'gymWorkoutHistory'))[0].submitted === true, NS);
    eq(await activeDay(page), 2, 'E4: his lock lifted, so he lands on Tuesday\'s Posterior, not the session\'s Anterior');
    eq(errors, [], 'E4: no alert and no page errors');
    await page.close();
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        await partU(browser, server);
        await partE1(browser, server);
        await partE2(browser, server);
        await partE3(browser, server);
        await partE4(browser, server);
        console.log('PASS: auto-submit closes open sessions on load and on foreground, in place and silently.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
