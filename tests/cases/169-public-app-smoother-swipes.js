// What this test covers
// ----------------------
// Smoother swipes on the Workout deck and History (#70), ported from the
// personal app (gym-tracker#109):
//
//   1. CARRY-ON. A swipe that moves to the next or previous card slides on
//      from where the finger let go (the drag's own distance, even when no
//      frame has painted its last move yet), not from a whole card-width away.
//   2. SCALED DURATION. The slide takes the stylesheet's rail duration (0.3s)
//      times the distance left over one card width plus the gap.
//   3. CAPPED START. However far the drag went, the slide starts at most one
//      card width plus the gap away, since the rail only holds the new card's
//      neighbours.
//   4. DRAG UP is damped at 0.2; DRAG DOWN leaves the card still, and its
//      release still opens Exercise settings, which slides down from above.
//   5. Release and cancel leave no stuck inline styles on the rail or card.
//   6. Reduced motion still switches the motion off.
//   7. History rides the same rail, so it carries on too.
//
// The gestures are dispatched as pointer events inside the page, so a release
// can land before the frame that would paint its last move, which is the case
// the carry-on has to get right.
//
// To verify this test is real: in SwipeRail's onPointerUp, call go() without
// the release offset. Phase 1 fails with the slide starting a card-width away.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp, workoutEntry, DEFAULT_NS } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { ACTIVE, deckIndex, bottomNav, historyShown } = require('../lib/deck');
const { setNow, daysAgo } = require('web-test-kit/lib/clock');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const mk = (id, name, order) => ({
    id, name, category: 'Push', order, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
});
const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: { 1: Array.from({ length: 9 }, (_, i) => mk('e' + i, 'Exercise ' + i, i)) },
});
const SCHEDULE = {
    version: 2,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map((dayOfWeek) => ({ dayOfWeek, workoutDayNumber: 1 })),
    totalWorkoutDays: 1,
    scheduleIsExplicit: true,
};
// A pinned clock, so the seeded sessions sit on fixed calendar days.
const NOW = '2026-11-25T20:00:00-07:00';

// The deck is at rest: the rail is home and neither it nor a card is still
// running a transition (a card's own looping animations do not count).
const waitForDeckToSettle = (page) => waitFor(page, 'the deck to settle', () => {
    const rail = document.querySelector('.deck-rail');
    return !!rail && new DOMMatrix(getComputedStyle(rail).transform).m41 === 0 &&
        !rail.getAnimations({ subtree: true }).some((an) => an instanceof CSSTransition);
});

// Installs two gestures on the page, dispatched as pointer events on the
// stage (pointer capture is stubbed, since a synthetic pointer has nothing to
// capture). `full` is one card width plus --deck-gap, the rail's step.
//
// window.__swipe(dx): a pointer down, a move halfway that is waited for until
// the rail paints it, then a move the whole way and the release straight
// after, before any frame can paint that last move. Returns the rail's offset
// at the release (`at`) and, once its slide has begun, the transition.
//
// window.__drag(dys, want, end): a vertical drag through each dy in turn, each
// waited for until the active card paints `want`, then `end` ('pointerup' or
// 'pointercancel'). Returns what was painted mid-drag and the card's style
// after the release.
const installGestures = (page) => page.evaluate((active) => {
    Element.prototype.setPointerCapture = () => {};
    const until = (cond, what) => new Promise((res, rej) => {
        const t0 = performance.now();
        const tick = () => {
            if (cond()) return res();
            if (performance.now() - t0 > 5000) return rej(new Error('timed out waiting for ' + what));
            requestAnimationFrame(tick);
        };
        tick();
    });
    const tx = (el) => new DOMMatrix(getComputedStyle(el).transform).m41;
    const setup = () => {
        const stage = document.querySelector('.history-deck .deck-stage') || document.querySelector('.deck-stage');
        const r = stage.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + 200;
        const ev = (type, cx, cy) => stage.dispatchEvent(new PointerEvent(type,
            { bubbles: true, pointerId: 1, isPrimary: true, clientX: cx, clientY: cy }));
        const gap = parseFloat(getComputedStyle(stage).getPropertyValue('--deck-gap'));
        return { ev, x, y, full: stage.offsetWidth + gap, rail: stage.querySelector('.deck-rail') };
    };
    window.__swipe = async (dx) => {
        const { ev, x, y, full, rail } = setup();
        const grabbedMidSlide = tx(rail) !== 0;
        ev('pointerdown', x, y);
        const half = Math.round(dx / 2);
        ev('pointermove', x + half, y);
        const halfPainted = 'translateX(' + half + 'px)';
        await until(() => rail.style.transform === halfPainted, 'the half drag to paint');
        ev('pointermove', x + dx, y);
        ev('pointerup', x + dx, y);
        const at = tx(rail);
        // The rail holds the start with an inline `transition: none` until the slide begins.
        await until(() => rail.style.transition !== 'none', 'the slide to begin');
        const cs = getComputedStyle(rail);
        return {
            full, at, grabbedMidSlide,
            secs: parseFloat(cs.transitionDuration),
            property: cs.transitionProperty,
            moving: tx(rail),
        };
    };
    window.__drag = async (dys, want, end) => {
        const { ev, x, y } = setup();
        const slot = document.querySelector(active);
        const before = slot.getBoundingClientRect().top;
        const held = [];
        ev('pointerdown', x, y);
        for (let i = 0; i < dys.length; i++) {
            ev('pointermove', x, y + dys[i]);
            const w = 'translateY(' + want[i] + 'px)';
            await until(() => slot.style.transform === w, 'the drag to ' + dys[i] + ' to paint ' + w);
            held.push(Math.round(slot.getBoundingClientRect().top - before));
        }
        ev(end, x, y + dys[dys.length - 1]);
        return { held, slotStyle: { transform: slot.style.transform, transition: slot.style.transition } };
    };
}, ACTIVE);

const swipe = (page, dx) => page.evaluate((dx) => window.__swipe(dx), dx);
const drag = (page, dys, want, end) => page.evaluate((dys, want, end) => window.__drag(dys, want, end), dys, want, end);

// The rail's state once the deck is at rest: home, with nothing of the last
// slide or drag left inline.
const railAtRest = (page) => page.evaluate(() => {
    const rail = document.querySelector('.deck-rail');
    return { transform: rail.style.transform, transition: rail.style.transition, slide: rail.style.getPropertyValue('--rail-slide') };
});

// A slide that starts where the finger let go and takes 0.3s for a full card
// width, less for what is left, on a transform transition.
function expectCarryOn(f, dx, label) {
    const expected = -Math.sign(dx) * f.full + dx;
    ok(Math.abs(f.at - expected) < 1.5,
        label + ': the slide starts where the finger let go (' + expected + '), not where the last frame painted it: ' + JSON.stringify(f));
    ok(Math.abs(f.secs - 0.3 * Math.abs(f.at) / f.full) < 0.005,
        label + ': and takes 0.3s for a full card-width, less for what is left: ' + JSON.stringify(f));
    eq(f.property, 'transform', label + ': and slides the rail sideways');
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844 });
        const errors = attachConsole(page);
        await setNow(page, NOW);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(page, {
            exerciseConfig: config(),
            schedule: SCHEDULE,
            workoutHistory: [
                workoutEntry({ date: daysAgo(NOW, 3), day: 1, exercises: [{ id: 'e0', name: 'Exercise 0', weight: '100', reps: '6' }] }),
                workoutEntry({ date: daysAgo(NOW, 1), day: 1, exercises: [{ id: 'e0', name: 'Exercise 0', weight: '105', reps: '6' }] }),
            ],
        });
        await page.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, DEFAULT_NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await waitFor(page, 'the deck', () => !!document.querySelector('.deck-stage .deck-rail'));
        // Shipped with the same ticket: the tab tells this app from the
        // personal app ("Gym Tracker") at a glance.
        eq(await page.title(), 'Public Gym App', 'the browser tab reads "Public Gym App"');

        await installGestures(page);
        const width = await page.$eval('.deck-stage', (s) => s.offsetWidth);

        // === 1 + 2. Carry-on and scaled duration ========================
        // [drag as a fraction of the card, direction it moves the deck]
        for (const [frac, moves] of [[-0.7, 1], [0.7, -1], [-0.3, 1]]) {
            const was = await deckIndex(page);
            const dx = Math.round(frac * width);
            const f = await swipe(page, dx);
            eq(await deckIndex(page) - was, moves, 'a ' + frac + ' drag moves the deck by ' + moves);
            expectCarryOn(f, dx, 'a ' + frac + ' drag');
            await waitForDeckToSettle(page);
            await waitFor(page, 'the slide length to leave the rail', () =>
                document.querySelector('.deck-rail').style.getPropertyValue('--rail-slide') === '');
            eq(await railAtRest(page), { transform: 'translateX(0px)', transition: '', slide: '' }, 'a finished slide leaves nothing inline');
        }

        // === 3. The start never passes one card-width ==================
        {
            // A quick second swipe, made while the first is still sliding:
            // both run in one evaluate, so no round trip sits between them.
            const dx = -Math.round(0.6 * width);
            const was = await deckIndex(page);
            const f = await page.evaluate(async (dx) => { await window.__swipe(dx); return window.__swipe(dx); }, dx);
            ok(f.grabbedMidSlide, 'the second swipe grabbed the rail while the first was still sliding: ' + JSON.stringify(f));
            eq(await deckIndex(page) - was, 2, 'both quick swipes count');
            expectCarryOn(f, dx, 'a quick second swipe');
            ok(Math.abs(f.at) <= f.full, 'and starts within one card-width: ' + JSON.stringify(f));
            await waitForDeckToSettle(page);

            // A drag that overshot the new card starts home, not from the far side.
            const before = await deckIndex(page);
            const over = await swipe(page, -Math.round(2.5 * width));
            eq(await deckIndex(page) - before, 1, 'an overlong drag still moves one card');
            eq(over.at, 0, 'an overlong drag starts its slide home, not past the new card: ' + JSON.stringify(over));
            await waitForDeckToSettle(page);
        }

        // === 4. Drag up damped, drag down still ========================
        {
            const up = await drag(page, [-50, -100], [-10, -20], 'pointercancel');
            eq(up.held, [-10, -20], 'a drag up moves the card at 0.2 of the finger');
            // === 5. Cancel leaves nothing behind ===
            eq(up.slotStyle, { transform: 'translateY(0px)', transition: '' }, 'a cancelled drag up leaves the card at rest');
            await waitForDeckToSettle(page);
            eq(await railAtRest(page), { transform: 'translateX(0px)', transition: '', slide: '' }, 'and the rail at home');

            // Up first, so the drag down has a painted move to undo.
            const down = await drag(page, [-50, 100], [-10, 0], 'pointerup');
            eq(down.held, [-10, 0], 'a drag down does not move the card at all');
            eq(down.slotStyle, { transform: 'translateY(0px)', transition: '' }, 'and its release leaves the card at rest');
            await waitFor(page, 'Exercise settings to open on a drag down', () => !!document.querySelector('.modal.quick-edit'));
        }
        // It slides down from above: its slide-in starts a full height up.
        eq(await page.evaluate(() => {
            const an = document.querySelector('.modal.quick-edit').getAnimations()
                .find((a) => a.animationName === 'quickEditIn');
            return an ? an.effect.getKeyframes()[0].transform : null;
        }), 'translateY(-100%)', 'Exercise settings slides in from above');
        await waitFor(page, 'Exercise settings to finish sliding in', () =>
            !document.getAnimations().some((an) => an.animationName === 'quickEditIn'));
        await page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('.modal.quick-edit button'))
                .find((b) => b.textContent.trim() === 'Cancel');
            btn.click();
        });
        await waitFor(page, 'Exercise settings to close', () => !document.querySelector('.modal.quick-edit'));
        await waitForDeckToSettle(page);

        // === 6. Reduced motion =========================================
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        {
            const f = await swipe(page, -Math.round(0.5 * width));
            ok(f.property === 'none' || f.secs === 0, 'with reduced motion the rail has no transition: ' + JSON.stringify(f));
            eq(f.moving, 0, 'and is home as soon as the slide starts');
        }
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
        await waitForDeckToSettle(page);

        // === 7. History carries on too =================================
        await bottomNav(page, 'History');
        await waitFor(page, 'the History deck', () => !!document.querySelector('.history-deck .deck-stage .deck-rail'));
        await installGestures(page);
        {
            const dx = Math.round(0.6 * width);
            const was = await historyShown(page);
            const f = await swipe(page, dx);
            ok(await historyShown(page) < was, 'a drag right moves History to an earlier date (from ' + was + ')');
            expectCarryOn(f, dx, 'History');
        }

        eq(errors.length, 0, `no console errors (got: ${JSON.stringify(errors)})`);
        console.log('PASS: swipes carry on from the release, scale their time, and the card stays still on a drag down.');
    } finally {
        await browser.close();
        await server.stop();
    }
})();
