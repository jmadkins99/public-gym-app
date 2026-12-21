// What this test covers
// ----------------------
// The path a human actually uses to set Jessi up from scratch: tap "I Have a
// Coach", enter code D1O9O9M2. On that ONE load the device must hold his whole
// program: since Nov 2026 (revision 20) Josh's 22 exercises on an Anterior and
// a Posterior day, each with its id, load type pin, PR step, cable stack flag
// and hint, no starting weight, the 5-8 reps dropdown and the splitRevision
// stamp that lets a later revision reach it. His weekday map fits two days.
//
// Then the drift guard. The coach preset (fresh installs) and
// migrateJessiSplit (existing devices) must produce the same program; they
// once drifted for weeks. The old check here refreshed and compared, which
// could never fail: the preset stamps the CURRENT revision and the migration
// returns early on it. So this rewinds the stamp by one and reloads, forcing
// the migration to rebuild the fresh install (a clean slate at revision 20)
// which must change nothing. (Both build from JESSI_PROGRAM, so this is the
// belt to that brace; test 126 checks the same thing in memory.)
//
// To verify this is real: change one movement's hint in buildJessiPreset only
// (not JESSI_PROGRAM), or drop cableStack from the preset's rows; or drop
// splitRevision from buildJessiPreset and the stamp assertion fails.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor, waitForStorageKey } = require('../lib/browser');
const { setNow } = require('web-test-kit/lib/clock');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT, publicAppSource } = require('../lib/paths');
const { readDeckNames } = require('../lib/deck');

const NS = 'gym-local:';
// His Day comes from his weekday map (Monday: Anterior), so the page clock is
// pinned to a Monday.
const MONDAY = '2026-11-23T12:00:00-07:00';
const JESSI_CODE = 'D1O9O9M2';

const ANTERIOR = ['Chest Flies', 'Low to High Flies', 'High to Low Flies', 'Chest Press',
    'Tricep Extensions', 'Lateral Raises', 'Overhead Tricep Extensions', 'Lu Raises', 'JM Press',
    'Leg Extensions', 'Squats'];
const POSTERIOR = ['Recline Curls', 'Preacher Curls', 'Supinations', 'Wrist Curls',
    'Sagittal Pulldowns', 'Frontal Pulldowns', 'Ab Crunches', 'Kelso Shrugs', 'Reverse Wrist Curls',
    'Stiff Legged Deadlift', 'Calf Raises'];
// Jessi's PR steps (not Josh's): 1.25 unless listed.
const INCREMENTS = { 'Chest Press': 4, 'Stiff Legged Deadlift': 4, 'Calf Raises': 4, 'Squats': 5,
    'Recline Curls': 2.5, 'Preacher Curls': 2.5 };
const NO_CABLE = ['High to Low Flies', 'Squats', 'Recline Curls', 'Preacher Curls', 'Kelso Shrugs', 'Calf Raises'];

const readSaved = (page) => page.evaluate((ns) => ({
    config: JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig')),
    schedule: JSON.parse(localStorage.getItem(ns + 'gymScheduleConfig')),
}), NS);

const program = (cfg) => Object.keys(cfg.days).map(k => cfg.days[k].map(e => ({
    id: e.id, name: e.name, category: e.category, order: e.order,
    loadType: e.loadType, increment: e.increment, startingWeight: e.startingWeight,
    cableStack: e.cableStack, hint: e.hint,
    sets: e.sets, minReps: e.minReps, maxReps: e.maxReps })));

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await setNow(page, MONDAY);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await page.evaluate(() => localStorage.clear());
        await page.reload({ waitUntil: 'networkidle0' });
        await waitFor(page, 'the setup wizard to render',
            () => Array.from(document.querySelectorAll('button')).some(b => /have a coach/i.test(b.textContent)));

        // Drive the wizard: "I Have a Coach" -> code -> submit.
        await page.evaluate(() => {
            Array.from(document.querySelectorAll('button')).find(b => /have a coach/i.test(b.textContent)).click();
        });
        await waitFor(page, 'the coach-code input to appear', () => !!document.querySelector('input[type="text"]'));
        const submitted = await page.evaluate((code) => {
            const input = document.querySelector('input[type="text"]');
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, code);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            const btn = Array.from(document.querySelectorAll('button'))
                .find(b => !b.disabled && /load|submit|continue|start|next/i.test(b.textContent));
            if (!btn) return false;
            btn.click();
            return true;
        }, JESSI_CODE);
        ok(submitted, `entered coach code ${JESSI_CODE} and submitted`);

        // The config is written BEFORE the ~6s welcome animation finishes, so
        // wait for both it and the workout view.
        await waitForStorageKey(page, NS, 'gymExerciseConfig');
        await waitForApp(page, 12000);

        const { config: cfg, schedule: sched } = await readSaved(page);
        ok(cfg, 'coach code wrote an exerciseConfig');

        // --- The program, on load 1 ---------------------------------------------
        eq(Object.keys(cfg.days), ['1', '2'], 'two days');
        eq(cfg.categories, ['Anterior', 'Posterior'], 'named Anterior and Posterior');
        eq(cfg.days[1].map(e => e.name), ANTERIOR, 'Anterior: the 11 exercises in order');
        eq(cfg.days[2].map(e => e.name), POSTERIOR, 'Posterior: the 11 exercises in order');
        const all = [...cfg.days[1], ...cfg.days[2]];
        eq(all.map(e => e.loadType), all.map(() => 'pin'), 'every exercise is pin-loaded');
        eq(Object.fromEntries(all.map(e => [e.name, e.increment])),
            Object.fromEntries(all.map(e => [e.name, INCREMENTS[e.name] || 1.25])), 'his PR steps');
        eq(all.filter(e => e.cableStack === true).map(e => e.name),
            all.map(e => e.name).filter(n => !NO_CABLE.includes(n)), 'the cable stack flags');
        eq(all.filter(e => !('cableStack' in e)).map(e => e.name), NO_CABLE, 'and no field at all on the rest, never false');
        eq(all.filter(e => !e.hint).map(e => e.name), [], 'every exercise has a hint');
        eq(all.find(e => e.name === 'Squats').hint, 'Dumbbells', 'Squats: Dumbbells');
        eq([all.filter(e => e.startingWeight !== undefined).length,
            all.every(e => e.sets === 1 && e.minReps === 6 && e.maxReps === 8)], [0, true],
            'no starting weight; one set of 6-8');
        eq(all.find(e => e.name === 'Chest Press').id,
            'pecs-transverse-shoulder-adduction-with-elbow-extension', "Josh's id for Chest Press");
        eq(cfg.minimalistPrTracking, true, 'minimalist PR tracking on');
        eq(cfg.repsDropdown, { min: 5, max: 8 }, 'the 5-8 reps dropdown, on the first load');
        eq(cfg.coachPreset, 'jessi', 'stamped as his preset');
        const m = publicAppSource().match(/const JESSI_SPLIT_REVISION\s*=\s*(\d+)/);
        eq(cfg.splitRevision, Number(m[1]), 'stamped with the current revision, so a later one reaches it');

        // --- The weekday map --------------------------------------------------------
        eq(sched.workoutDays.map(d => d.dayOfWeek),
            ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], 'all seven weekdays');
        ok(sched.workoutDays.every(d => d.workoutDayNumber === 1 || d.workoutDayNumber === 2),
            'every weekday fits two days');
        eq([sched.totalWorkoutDays, sched.scheduleIsExplicit], [2, true], 'two days, explicit');

        // --- On screen ------------------------------------------------------------
        const pills = await page.evaluate(() =>
            Array.from(document.querySelectorAll('.day-pill')).map(p => p.textContent.trim()));
        eq(pills, [], 'his deck has no day pills');
        eq(await readDeckNames(page), ANTERIOR, 'a fresh install opens on Monday\'s Anterior, in order');

        // --- Drift guard: rewind the stamp, let the migration rebuild it -----------
        const before = program(cfg);
        await page.evaluate((ns) => {
            const c = JSON.parse(localStorage.getItem(ns + 'gymExerciseConfig'));
            c.splitRevision -= 1;
            localStorage.setItem(ns + 'gymExerciseConfig', JSON.stringify(c));
        }, NS);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const rebuilt = await readSaved(page);
        eq(rebuilt.config.splitRevision, Number(m[1]), 'the migration ran and re-stamped the current revision');
        eq(program(rebuilt.config), before,
            'migrating a fresh install changes nothing — the preset and migration agree exactly');
        eq(rebuilt.schedule, sched, 'and its weekday map is left alone');

        eq(errors, [], 'no console errors');
        console.log('PASS: coach code D1O9O9M2 yields the Anterior/Posterior program on first load, and the migration agrees.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
