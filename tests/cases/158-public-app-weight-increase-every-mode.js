// What this test covers
// ----------------------
// Spec 52, ticket 55: every client's weighted card raises the weight at the
// top of the rep range, whatever the tracking mode. The same history (a last
// session at the range's max) is opened for a minimalist, a prTracking and a
// no-mode client, and each card must read last weight plus the PR increment,
// a "+N lbs" chip, and the reps dropdown at the range's min. The old
// prTracking tags ("Strength Gains Detected", "Technique Opportunity
// Detected") are gone after the histories that used to produce them (a top-of-
// range session and a Failed set). An increment-0 exercise gets no increase and
// no +N lbs chip in every mode (ticket 56 gives it the +1 rep chip). The mode
// matrix runs on configs WITHOUT Jessi's splitRevision stamp, so a gate that
// only Jessi's config passes stays red; the stamp is only on the separate
// cable-stack scenario (a cable stack at its top gets no increase and no chip
// in every mode), since the stack counts only for his stamped config.
//
// To verify this is real: gate the weight increase back to
// minimalistPrTracking only (ExerciseCard's showMinimalistPR). The prTracking
// and no-mode cards then read 100 with no chip, and this fails. Gate it on
// isJessiConfig instead and every unstamped mode fails the 105 / +5 lbs
// assertions. Let the cable stack raise 84.5 and the cable scenario fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { readDeckCard, selectDeckDay } = require('../lib/deck');
const { seedPublicApp, workoutEntry } = require('../lib/state');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';
const TOP = 'x-top';
const FAIL = 'x-fail';
const ZERO = 'x-zero';
const CABLE = 'x-cable';

const daysAgo = (n) => {
    const d = pinnedDate();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
};

const NAMES = { [TOP]: 'Top Press', [FAIL]: 'Failed Row', [ZERO]: 'Zero Curl', [CABLE]: 'Cable Fly' };

function config(extra, withCable) {
    const mk = (id, order, more) => ({
        id, name: NAMES[id], category: 'Push', order, typeId: 'standard', sets: 1,
        minReps: 6, maxReps: 8, loadType: 'pin', ...more,
    });
    return {
        version: 2,
        categories: ['Push'],
        days: { 1: [
            mk(TOP, 0, { increment: 5 }),
            mk(FAIL, 1, { increment: 5 }),
            mk(ZERO, 2, { increment: 0 }),
            ...(withCable ? [mk(CABLE, 3, { increment: 2.5, cableStack: true })] : []),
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

// Last session: Top Press at the max (8), Failed Row one below the min (5),
// Zero Curl at the max, Cable Fly at the stack's top (84.5) at the max.
const HISTORY = [workoutEntry({
    date: daysAgo(3), day: 1,
    exercises: [
        { id: TOP, name: NAMES[TOP], weight: '100', reps: '8' },
        { id: FAIL, name: NAMES[FAIL], weight: '100', reps: '5' },
        { id: ZERO, name: NAMES[ZERO], weight: '100', reps: '8' },
        { id: CABLE, name: NAMES[CABLE], weight: '84.5', reps: '8' },
    ],
})];

const cardText = (page) => page.evaluate(() => {
    const slot = document.querySelector('.deck-slot:not([aria-hidden="true"])');
    const t = slot.querySelector('.hero-tag');
    return { tag: t ? t.textContent.trim() : null, text: slot.textContent };
});

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        const REV = await (async () => {
            await seedPublicApp(page, { exerciseConfig: config({}), schedule: SCHEDULE, workoutHistory: null });
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            return page.evaluate(() => JESSI_SPLIT_REVISION);
        })();

        const modes = {
            minimalist: { minimalistPrTracking: true },
            prTracking: { prTracking: true },
            'no mode': {},
        };

        for (const [mode, flags] of Object.entries(modes)) {
            // No splitRevision stamp here: the matrix is every client's
            // behaviour, not Jessi's.
            await seedPublicApp(page, {
                exerciseConfig: config({ ...flags }, false),
                schedule: SCHEDULE, workoutHistory: HISTORY,
            });
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            await selectDeckDay(page, 1);

            const top = await readDeckCard(page, NAMES[TOP]);
            const topTag = await cardText(page);
            eq(top.weightValue, '105', `${mode}: top of the range raises the weight by the PR increment`);
            eq(topTag.tag, '+5 lbs', `${mode}: and the chip says +5 lbs`);
            eq(top.repsValue, '6', `${mode}: with the reps at the range's min`);

            const fail = await readDeckCard(page, NAMES[FAIL]);
            const failTag = await cardText(page);
            eq(fail.weightValue, '100', `${mode}: a Failed set keeps the weight`);
            eq(failTag.tag, '+1 rep', `${mode}: and gets the +1 rep chip, never a +N lbs one`);

            const zero = await readDeckCard(page, NAMES[ZERO]);
            const zeroTag = await cardText(page);
            eq(zero.weightValue, '100', `${mode}: increment 0 never raises the weight`);
            eq(zeroTag.tag, '+1 rep', `${mode}: and has the +1 rep chip, never a +N lbs one`);

            for (const name of [NAMES[TOP], NAMES[FAIL], NAMES[ZERO]]) {
                await readDeckCard(page, name);
                const { text } = await cardText(page);
                eq(/Strength Gains|Technique Opportunity|Plateau/i.test(text), false,
                    `${mode}: ${name} shows no Strength Gains, Technique Opportunity or Plateau text`);
            }
        }

        // Cable-stack scenario: the stamp is Jessi's alone, so only here.
        for (const [mode, flags] of Object.entries(modes)) {
            await seedPublicApp(page, {
                exerciseConfig: config({ ...flags, splitRevision: REV }, true),
                schedule: SCHEDULE, workoutHistory: HISTORY,
            });
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await page.reload({ waitUntil: 'networkidle0' });
            await waitForApp(page);
            await selectDeckDay(page, 1);

            const cable = await readDeckCard(page, NAMES[CABLE]);
            const cableTag = await cardText(page);
            eq(cable.weightValue, '84.5', `${mode}: the cable stack at its top keeps the weight`);
            eq(cableTag.tag, null, `${mode}: and has no chip`);
            eq(/Strength Gains|Technique Opportunity|Plateau/i.test(cableTag.text), false,
                `${mode}: the cable card shows no Strength Gains, Technique Opportunity or Plateau text`);
        }

        eq(errors, [], 'no console errors');
        console.log('PASS: every tracking mode raises the weight at the top of the range, and the old tags are gone');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
