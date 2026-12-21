// What this test covers
// ----------------------
// Jessi's Nov 2026 switch from one Full Body day to Josh's Anterior/Posterior
// program (revision 20), and — above all — that nobody else's program can be
// touched by his code. No browser: this loads public-gym-app's clients.js and
// migrations.jessi.js into a vm context and drives them directly, so it can
// afford a wide matrix of client states in well under a second. Test 125 is the
// same switch through the real UI; tests 172-175 install every other client
// (coach clients through the real wizard, self-serve programs seeded).
//
// Locks in:
//   1. Every OTHER client is untouched, in every state. Lexi, Grace
//      (graciepoo), Noah, Shawn and Ian — each with and without the
//      `coachPreset` stamp (it only exists since 27 Aug 2026, so older installs
//      lack it) — plus self-serve wizard programs named Full Body, Day 1,
//      Anterior/Posterior, Torso/Limbs, Push/Pull/Legs, Upper/Lower and five
//      days. Three simulated loads, in App.jsx's order, must leave config and
//      schedule byte-identical.
//   2. Every other client's coach preset is byte-identical to the snapshot in
//      fixtures/public-app-other-client-presets.json, captured before the
//      change, and every coach code still resolves to the same client.
//   3. Jessi's program is two days, Anterior (1) and Posterior (2), holding
//      Josh's 22 exercises with his ids, names and order, and his increments,
//      cable flags and hints; every entry is load type pin. His weekday map
//      fits two days.
//   4. Revision 20 is a clean slate. A Full Body device (his real ids, his own
//      edits, a movement he added) and a revision-15 Anterior/Posterior device
//      both come out with exactly the 22 table entries: sets 1, reps 6-8, no
//      starting weight, no old entry (not even a same-name one), no extra. His
//      sessions still open are closed, rows untouched; a second pass does
//      nothing. Seeding keeps a 0 and a false.
//   5. A LATER revision goes back to the ownership rule: his names, increments
//      (a 0 included), rep ranges, load types, cable flags and hints survive;
//      category and order are re-derived; a movement he added is kept; history
//      is left alone.
//   6. The schedule rule: rewritten only when missing or when it no longer fits
//      two days. A valid two-day map he has edited survives.
//   7. A config stamped with a LATER revision is never rewritten, so an old
//      cached build can't drag a device backwards.
//   8. Drift guard: the preset (fresh install) and the migration (existing
//      device) produce the same program, every field. The preset stamps the
//      current revision and the migration returns early on it, so this rewinds
//      the stamp by one and migrates.
//   9. The three retired one-shot stubs are gone from every app file.
//
// To verify this test is real: drop the `typeof splitRevision` gate in
// migrateJessiSplit (section 1 fails on the unstamped Grace / Ian rows), or
// change one table hint (sections 3 and 8 fail).

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { eq, ok } = require('web-test-kit/lib/assert');
const { pinnedNow, pinnedDate } = require('../lib/default-clock');

const FIXTURE = path.resolve(__dirname, '..', 'fixtures', 'public-app-other-client-presets.json');

// [day, id, name, Jessi's increment, cable stack, hint] — Josh's program as
// the spec lists it, in order. Spelled out here, not read from the app.
const TABLE = [
    [1, 'pecs-transverse-shoulder-adduction', 'Chest Flies', 1.25, true, 'level 9 - R'],
    [1, 'pecs-shoulder-flexion', 'Low to High Flies', 1.25, true, 'level 1 - 65 degrees - R'],
    [1, 'pecs-shoulder-adduction', 'High to Low Flies', 1.25, false, 'level 16 - 65 degrees - R'],
    [1, 'pecs-transverse-shoulder-adduction-with-elbow-extension', 'Chest Press', 4, true, 'level 9'],
    [1, 'triceps-elbow-extension', 'Tricep Extensions', 1.25, true, 'level 17 - R'],
    [1, 'delts-shoulder-abduction-stop-at-90-degrees', 'Lateral Raises', 1.25, true, 'level 9 - L'],
    [1, 'triceps-elbow-extension-with-shoulder-flexion', 'Overhead Tricep Extensions', 1.25, true, 'level 14 - L'],
    [1, 'delts-shoulder-abduction-above-90-degrees', 'Lu Raises', 1.25, true, 'level 10 - L'],
    [1, 'triceps-elbow-extension-during-shoulder-flexion', 'JM Press', 1.25, true, 'level 16 - L'],
    [1, 'quads-knee-extension', 'Leg Extensions', 1.25, true, 'level 13 - L'],
    [1, 'quads-knee-extension-during-hip-flexion', 'Squats', 5, false, 'Dumbbells'],
    [2, 'biceps-elbow-flexion-with-shoulder-extension', 'Recline Curls', 2.5, false, '30 degrees - R'],
    [2, 'biceps-elbow-flexion-with-shoulder-flexion', 'Preacher Curls', 2.5, false, '20 degrees - R'],
    [2, 'biceps-wrist-supination', 'Supinations', 1.25, true, 'level 10 - 90 degrees - L'],
    [2, 'forearm-wrist-flexion', 'Wrist Curls', 1.25, true, 'level 8 - 90 degrees - L'],
    [2, 'lats-sagittal-shoulder-extension', 'Sagittal Pulldowns', 1.25, true, 'level 16 - 45 degrees - R'],
    [2, 'lats-frontal-shoulder-adduction', 'Frontal Pulldowns', 1.25, true, 'level 18 - 65 degrees - R'],
    [2, 'abs-spinal-flexion', 'Ab Crunches', 1.25, true, 'level 18 - 65 degrees - 2nd loop'],
    [2, 'traps-scapular-retraction', 'Kelso Shrugs', 1.25, false, 'level 15 - 90 degrees - L'],
    [2, 'brachioradialis-elbow-flexion', 'Reverse Wrist Curls', 1.25, true, 'level 6 - R'],
    [2, 'erectors-spinal-extension', 'Stiff Legged Deadlift', 4, true, 'level 1'],
    [2, 'calves-ankle-extension', 'Calf Raises', 4, false, 'level 14 - L'],
];
const CATEGORY = { 1: 'Anterior', 2: 'Posterior' };

// Entries compare by content, whatever order their keys were written in.
const norm = (x) => JSON.parse(JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)));

// What one table row must become on a device, in full.
const expectedEntry = ([day, id, name, increment, cableStack, hint], order) => ({
    id, name, category: CATEGORY[day], typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
    loadType: 'pin', increment, ...(cableStack === true ? { cableStack } : {}), hint,
    order: order,
});
const expectedDay = (day) => TABLE.filter(r => r[0] === day).map((r, i) => expectedEntry(r, i));

// ---- loading the app's plain-JS modules --------------------------------

// `bump` loads the app as the NEXT build would be: JESSI_SPLIT_REVISION raised
// by that much and nothing else, so a test can ask what a later, ordinary
// revision does to a config this one wrote.
function loadApp({ bump = 0 } = {}) {
    const store = new Map();
    let uuid = 0;
    const sandbox = {
        console: { log() {}, warn() {}, error() {} },
        storage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        generateUUID: () => 'uuid-' + (++uuid),
        // The migration reads today's date, so the vm must read the same
        // pinned instant the rows are seeded from, not the machine's clock.
        Date: class extends Date {
            constructor(...args) { super(...(args.length ? args : [pinnedNow()])); }
            static now() { return pinnedNow(); }
        },
    };
    vm.createContext(sandbox);
    const src = ['clients.js', 'migrations.jessi.js']
        .map(f => fs.readFileSync(path.join(PUBLIC_APP_ROOT, 'js', f), 'utf8')).join('\n;\n')
        .replace(/const JESSI_SPLIT_REVISION = (\d+);/, (_, n) => `const JESSI_SPLIT_REVISION = ${Number(n) + bump};`);
    const names = ['getPresetTemplate', 'verifyDoomId', 'migrateJessiSplit', 'isJessiConfig',
        'JESSI_SPLIT_REVISION', 'JESSI_SPLIT_SCHEDULE', 'JESSI_PROGRAM', 'buildJessiPreset',
        'JESSI_CLEAN_SLATE_REVISION'];
    const exp = names.map(n => `${n}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(',');
    vm.runInContext(src + `\n;this.__app = { ${exp} };`, sandbox);
    return { app: sandbox.__app, store };
}

// SetupWizard.handleCoachIdVerified's writer (SetupWizard.jsx), reproduced so
// a preset can be turned into exactly the state a coach-code install saves.
function presetToState(preset, identifier, { stamped = true } = {}) {
    const numWorkoutDays = Object.keys(preset.workoutDays).length;
    const workoutDays = preset.scheduleDays
        ? preset.scheduleDays.map(d => ({ ...d }))
        : (preset.schedule || ['Monday', 'Wednesday', 'Friday']).map((day, i) => ({
            dayOfWeek: day, workoutDayNumber: (i % numWorkoutDays) + 1 }));
    const schedule = { version: 2, workoutDays, totalWorkoutDays: numWorkoutDays,
        scheduleIsExplicit: !!(preset.schedule || preset.scheduleDays) };
    const days = {}; const cats = new Set(); let n = 0;
    Object.entries(preset.workoutDays).forEach(([dayNum, dayData]) => {
        days[dayNum] = dayData.exercises.map((ex, idx) => ({
            id: ex.id || `${identifier}-${++n}`,
            name: ex.name, category: dayData.name, typeId: 'standard',
            sets: ex.sets || 3, minReps: ex.minReps || 8, maxReps: ex.maxReps || 12,
            ...(ex.startingWeight ? { startingWeight: ex.startingWeight } : {}),
            ...(ex.loadType ? { loadType: ex.loadType } : {}),
            ...(ex.increment !== undefined ? { increment: ex.increment } : {}),
            ...(ex.cableStack !== undefined ? { cableStack: ex.cableStack } : {}),
            ...(ex.hint !== undefined ? { hint: ex.hint } : {}),
            order: idx,
        }));
        cats.add(dayData.name);
    });
    const config = {
        version: 2, days, categories: Array.from(cats),
        prTracking: preset.prTracking || false,
        advancedPrTracking: preset.advancedPrTracking || false,
        minimalistPrTracking: preset.minimalistPrTracking || false,
        ...(stamped ? { coachPreset: identifier } : {}),
        repsDropdown: preset.repsDropdown || null,
        ...(preset.splitRevision !== undefined ? { splitRevision: preset.splitRevision } : {}),
    };
    return { config, schedule };
}

// A self-serve wizard program (handleComplete writes no stamp and no flags).
function selfServe(dayNames) {
    const days = {}; let n = 0;
    dayNames.forEach((name, i) => {
        days[i + 1] = [1, 2, 3].map(j => ({ id: `self-${++n}`, name: `${name} Move ${j}`,
            category: name, typeId: 'standard', sets: 3, minReps: 8, maxReps: 12, order: j - 1 }));
    });
    // A Full Body day that shares names with Jessi's old program.
    if (dayNames.length === 1 && dayNames[0] === 'Full Body') {
        days[1] = ['Leg Extensions', 'Lateral Raises', 'Preacher Curls', 'Leg Press', 'Squat']
            .map((name, j) => ({ id: `self-fb-${j}`, name, category: 'Full Body', typeId: 'standard',
                sets: 3, minReps: 8, maxReps: 12, order: j }));
    }
    return {
        config: { version: 2, days, categories: dayNames.slice(),
            prTracking: true, advancedPrTracking: false, minimalistPrTracking: false },
        schedule: { version: 2, totalWorkoutDays: dayNames.length, scheduleIsExplicit: false,
            workoutDays: ['Monday', 'Wednesday', 'Friday'].map((d, i) => ({
                dayOfWeek: d, workoutDayNumber: (i % dayNames.length) + 1 })) },
    };
}

const LEGACY_FLAGS = ['jessiAPMigrationApplied', 'jessiFullBodyMigrationApplied5', 'jessiRepsDropdownEnabled'];

// One app load in local mode: migrateJessiSplit, as App.jsx runs it.
function simulateLoad(app, store) {
    const config = JSON.parse(store.get('gymExerciseConfig'));
    const schedule = store.has('gymScheduleConfig') ? JSON.parse(store.get('gymScheduleConfig')) : null;
    const split = app.migrateJessiSplit(config, [], schedule);
    if (split) {
        store.set('gymExerciseConfig', JSON.stringify(split.config));
        if (split.schedule) store.set('gymScheduleConfig', JSON.stringify(split.schedule));
    }
}

// ---- Jessi's saved devices -----------------------------------------------

// Real ids from his Firestore config (revisions 15-19).
const ID = {
    tricepExt: '676b6dcc-4d13-4cd3-8fb4-6987788ceabd',
    inclinePress: '93de12cc-1835-4d83-bf75-b4335a4ff35a',
    chestFlies: '8acc159e-fc2a-4d5a-9c61-e75908ca1928',
    overheadTricep: 'ab490c47-37fb-436d-aaa9-998fd39887bb',
    abCrunches: '770cfe8d-e09c-40c7-b6c8-1676d9c64a02',
    lateralRaises: 'c6625761-50e1-41ef-8070-567228e1de4f',
    shoulderPress: '1c627b58-1227-46bb-9daf-9fe78e6b95f5',
    legPress: 'f6dde47c-e085-485a-b446-a4d1cfd566f1',
    reclineCurls: 'd989eb9d-921d-4135-8e72-57006d76e3e3',
    sagittal: '9df5161d-45c8-4435-8bef-0875a94dc41c',
    kelsoShrugs: '6f1a174a-9892-4a7f-ba94-f9278df18fc3',
    transverseRows: 'db4fb026-d3f0-4653-b4e9-4968d52df293',
    frontalPulldowns: '121551d4-91ae-440f-9f22-266039ea5e20',
    backExtensions: 'e6d80fad-07d0-464b-90bc-ab4d7e059b86',
    hipAdduction: 'c65da494-c391-47b3-a742-e6ca5184d60d',
    calfRaises: '107ecf47-ae8c-4b68-90da-f2b930118983',
};

// [id, name, loadType, increment?, startingWeight?] in the Full Body order.
// Chest Flies carries a load type he chose himself, Chest Press and Leg
// Extensions a starting weight; none of it may survive the clean slate.
const FULL_BODY = [
    [ID.chestFlies, 'Chest Flies', 'plate-two-sided'],
    ['chest-press', 'Chest Press', 'pin', undefined, '100'],
    [ID.inclinePress, 'Incline Chest Press', 'pin'],
    [ID.reclineCurls, 'Recline Curls', 'pin'],
    ['actual-preacher-curls', 'Shoulder Flexion Curls', 'pin', undefined, '50'],
    [ID.overheadTricep, 'Overhead Tricep Extensions', 'pin'],
    [ID.abCrunches, 'Ab Crunches', 'pin'],
    [ID.sagittal, 'Sagittal Plane Pullovers', 'pin'],
    [ID.lateralRaises, 'Lateral Raises', 'pin'],
    [ID.frontalPulldowns, 'Frontal Plane Pulldowns', 'pin'],
    [ID.tricepExt, 'Tricep Extensions', 'pin'],
    [ID.kelsoShrugs, 'Kelso Shrugs', 'plate-one-sided'],
    [ID.transverseRows, 'Transverse Plane Rows', 'plate-one-sided'],
    [ID.shoulderPress, 'Shoulder Press', 'pin'],
    [ID.backExtensions, 'Back Extensions', 'pin', 5],
    [ID.legPress, 'Leg Press', 'plate-two-sided', 5],
    [ID.hipAdduction, 'Hip Adduction', 'pin'],
    [ID.calfRaises, 'Calf Raises', 'pin'],
    ['actual-leg-extensions', 'Leg Extensions', 'pin', undefined, '50'],
];

function fullBodyConfig({ extras = [], revision = 19 } = {}) {
    const rows = FULL_BODY.map(([id, name, loadType, increment, startingWeight], order) => ({
        id, name, category: 'Full Body', typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
        loadType, ...(increment ? { increment } : {}),
        ...(startingWeight ? { startingWeight } : {}), order }));
    extras.forEach(([id, name]) => rows.push({ id, name, category: 'Full Body', typeId: 'standard',
        sets: 1, minReps: 6, maxReps: 8, order: rows.length }));
    return {
        version: 2, days: { 1: rows }, categories: ['Full Body'],
        prTracking: false, advancedPrTracking: false, minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, orderRevision: 1, gympinMode: true,
        splitRevision: revision,
    };
}

// His revision-15 Anterior/Posterior device, the other source of a crossing.
function rev15Config() {
    const row = (category) => ([id, name, loadType, increment], order) => ({
        id, name, category, typeId: 'standard', sets: 1, minReps: 6, maxReps: 8,
        loadType, ...(increment ? { increment } : {}), order });
    return {
        version: 2,
        days: {
            1: [[ID.tricepExt, 'Tricep Extensions', 'pin'], ['chest-press', 'Chest Press', 'pin'],
                [ID.chestFlies, 'Chest Flies', 'pin']].map(row('Anterior')),
            2: [[ID.reclineCurls, 'Recline Curls', 'pin'], [ID.calfRaises, 'Calf Raises', 'pin']]
                .map(row('Posterior')),
        },
        categories: ['Anterior', 'Posterior'],
        prTracking: false, advancedPrTracking: false, minimalistPrTracking: true,
        repsDropdown: { min: 5, max: 8 }, splitRevision: 15,
    };
}

const FULL_BODY_SCHEDULE = {
    version: 2, totalWorkoutDays: 1, scheduleIsExplicit: true,
    workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
};

// migrateJessiSplit closes only today's open sessions, so the open session is
// dated noon today on the clock this case runs on, never a fixed date.
const noonDaysAgo = (n) => {
    const d = pinnedDate();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d.toISOString();
};
const TODAY = noonDaysAgo(0);
const YESTERDAY = noonDaysAgo(1);

const OLD_ROWS = (date, submitted) => ({
    date, day: 1, week: 1, submitted,
    exercises: [{ id: ID.chestFlies, name: 'Chest Flies', weight: '77.5', reps: '6' },
        { id: 'chest-press', name: 'Chest Press', weight: '95', reps: '8' }],
});

(() => {
    const { app, store } = loadApp();
    const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

    // === 1. Every other client, every state, untouched ======================
    const states = [];
    for (const who of Object.keys(fixture.presets)) {
        for (const stamped of [true, false]) {
            states.push([`${who}${stamped ? '' : ' (unstamped)'}`,
                presetToState(fixture.presets[who], who, { stamped })]);
        }
    }
    const shapes = {
        'self-serve Full Body': ['Full Body'], 'self-serve Day 1': ['Day 1'],
        'self-serve Anterior/Posterior': ['Anterior', 'Posterior'],
        'self-serve Torso/Limbs': ['Torso', 'Limbs'],
        'self-serve Push/Pull/Legs': ['Push', 'Pull', 'Legs'],
        'self-serve Upper/Lower': ['Upper', 'Lower'], 'self-serve 5-day': ['A', 'B', 'C', 'D', 'E'],
    };
    for (const [name, dayNames] of Object.entries(shapes)) states.push([name, selfServe(dayNames)]);

    const touched = [];
    for (const [name, state] of states) {
        for (const flagsSet of [false, true]) {
            store.clear();
            store.set('gymExerciseConfig', JSON.stringify(state.config));
            store.set('gymScheduleConfig', JSON.stringify(state.schedule));
            if (flagsSet) LEGACY_FLAGS.forEach(f => store.set(f, 'true'));
            const before = [store.get('gymExerciseConfig'), store.get('gymScheduleConfig')];
            for (let i = 0; i < 3; i++) simulateLoad(app, store);
            const after = [store.get('gymExerciseConfig'), store.get('gymScheduleConfig')];
            if (before[0] !== after[0] || before[1] !== after[1]) {
                touched.push(`${name}${flagsSet ? ' [flags set]' : ''}`);
            }
        }
    }
    eq(touched, [], 'no other client or self-serve program is changed by any load, stamped or not');
    // Nor their history: no other client's open session is ever closed.
    for (const [name, state] of states) {
        const open = [OLD_ROWS(TODAY, false)];
        eq(app.migrateJessiSplit(state.config, open, state.schedule), null,
            `${name}: no migration, so no history patch`);
    }
    eq(app.isJessiConfig(presetToState(fixture.presets.ian, 'ian').config), false, 'Ian is not Jessi');
    eq(app.isJessiConfig(presetToState(fixture.presets.ian, 'ian', { stamped: false }).config), false,
        'unstamped Ian is not Jessi');

    // === 2. Other clients' presets and codes, byte-identical ================
    for (const who of Object.keys(fixture.presets)) {
        eq(app.getPresetTemplate(who), fixture.presets[who], `${who}'s coach preset is unchanged`);
    }
    for (const [code, who] of Object.entries(fixture.codes)) {
        eq(app.verifyDoomId(code), who, `coach code ${code} still resolves to ${who}`);
    }

    // === 3. Jessi's program ==================================================
    ok(Array.isArray(app.JESSI_PROGRAM), 'JESSI_PROGRAM is defined');
    eq(app.JESSI_PROGRAM.map(d => d.name), ['Anterior', 'Posterior'], 'two days, Anterior then Posterior');
    eq(app.JESSI_PROGRAM.map(d => d.movements.length), [11, 11], 'eleven movements each');
    eq(app.JESSI_PROGRAM.flatMap(d => d.movements.map(m => [m.id, m.name])),
        TABLE.map(r => [r[1], r[2]]), "Josh's 22 ids and names, in his order");
    eq(app.JESSI_PROGRAM.flatMap(d => d.movements.map(m => [m.increment, m.cableStack, m.hint, m.loadType])),
        TABLE.map(r => [r[3], r[4], r[5], 'pin']), 'his increments, cable flags and hints; all pin');
    ok(app.JESSI_PROGRAM.every(d => d.movements.every(m => m.startingWeight === undefined)),
        'no starting weights');
    const REV = app.JESSI_SPLIT_REVISION;
    eq([REV, app.JESSI_CLEAN_SLATE_REVISION], [20, 20], 'revision 20, and it is the clean slate');
    eq(app.JESSI_SPLIT_SCHEDULE.map(d => d.dayOfWeek),
        ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        'the weekday map lists all seven days');
    ok(app.JESSI_SPLIT_SCHEDULE.every(d => d.workoutDayNumber === 1 || d.workoutDayNumber === 2),
        'and fits two days');

    // === 4. The clean slate ====================================================
    const checkSlate = (label, seed, schedule) => {
        const out = app.migrateJessiSplit(seed, [], schedule);
        ok(out, `${label}: migrated`);
        eq(Object.keys(out.config.days), ['1', '2'], `${label}: two days`);
        eq(out.config.categories, ['Anterior', 'Posterior'], `${label}: categories`);
        eq(out.config.splitRevision, REV, `${label}: stamped with the new revision`);
        eq(norm([out.config.days[1], out.config.days[2]]), norm([expectedDay(1), expectedDay(2)]),
            `${label}: exactly the 22 table entries in full, with no old entry and no extra`);
        eq(app.migrateJessiSplit(out.config, [], out.schedule || schedule), null,
            `${label}: a second pass does nothing`);
        return out;
    };
    const extras = [['face-pulls-1', 'Face Pulls'], ['face-pulls-2', 'Face Pulls']];
    const fb = fullBodyConfig({ extras });
    // Same-name old entries (Chest Press, Leg Extensions, Chest Flies) must not
    // be claimed, so their old ids, starting weights and load types are gone.
    const out = checkSlate('Full Body device', fb, FULL_BODY_SCHEDULE);
    for (const k of ['repsDropdown', 'minimalistPrTracking', 'prTracking', 'orderRevision', 'gympinMode']) {
        eq(out.config[k], fb[k], `top-level ${k} passes through`);
    }
    eq(out.schedule.totalWorkoutDays, 2, 'the schedule is rewritten to two days');
    eq(out.schedule.workoutDays, app.JESSI_SPLIT_SCHEDULE, 'with his weekday map');
    eq(out.schedule.scheduleIsExplicit, true, 'and marked explicit');
    checkSlate('revision-15 device', rev15Config(), null);
    ok(checkSlate('revision-15 device with a weekday map for two days', rev15Config(),
        { version: 2, totalWorkoutDays: 2, scheduleIsExplicit: true,
            workoutDays: app.JESSI_SPLIT_SCHEDULE }).schedule === null, 'a map that fits is kept');

    // History: sessions still open are closed, rows exactly as logged.
    const open = OLD_ROWS(TODAY, false);
    const done = OLD_ROWS(YESTERDAY, true);
    const withOpen = app.migrateJessiSplit(fb, [open, done], FULL_BODY_SCHEDULE);
    eq(withOpen.history, [{ ...open, submitted: true }, done],
        'an unsubmitted Full Body session is closed, rows untouched; a submitted one is as it was');
    eq(app.migrateJessiSplit(fb, [done], FULL_BODY_SCHEDULE).history, null,
        'nothing open: no history patch');
    eq(app.migrateJessiSplit(fb, undefined, FULL_BODY_SCHEDULE).history, null, 'no history: no patch');
    eq(open.submitted, false, 'the input history is not mutated');

    // Seeding keeps an explicit 0; a false cable flag is left off (true or absent).
    const edge = loadApp().app;
    const first = edge.JESSI_PROGRAM[0].movements[0];
    first.increment = 0; first.cableStack = false;
    const seeded = edge.migrateJessiSplit(fullBodyConfig(), [], FULL_BODY_SCHEDULE).config.days[1][0];
    eq([seeded.increment, 'cableStack' in seeded], [0, false], 'a table 0 is seeded, a table false is omitted');

    // === 5. A later revision: his edits stay ==================================
    const next = loadApp({ bump: 1 }).app;
    eq(next.JESSI_SPLIT_REVISION, REV + 1, 'the next build loads with the revision raised');
    const hers = JSON.parse(JSON.stringify(out.config));
    const find = (c, id) => [...c.days[1], ...c.days[2]].find(e => e.id === id);
    Object.assign(find(hers, TABLE[0][1]), { name: 'My Flies', increment: 0, minReps: 8, maxReps: 12,
        loadType: 'plate-two-sided', cableStack: false, hint: 'my seat' });
    Object.assign(find(hers, TABLE[12][1]), { increment: 4, cableStack: true });
    hers.days[2].push({ id: 'his-own', name: 'Face Pulls', category: 'Posterior', typeId: 'standard',
        sets: 1, minReps: 6, maxReps: 8, order: 99 });
    // Shuffle one entry onto the wrong day and order: code puts it back.
    const squats = hers.days[1].pop();
    hers.days[2].unshift({ ...squats, category: 'Posterior', order: 0 });
    const twoDay = { version: 2, totalWorkoutDays: 2, scheduleIsExplicit: true,
        workoutDays: app.JESSI_SPLIT_SCHEDULE };
    const later = next.migrateJessiSplit(hers, [open], twoDay);
    ok(later, 'the next build does migrate the config');
    eq(later.history, null, 'and leaves history alone, an open session included');
    eq(later.schedule, null, 'and his weekday map');
    const kept = find(later.config, TABLE[0][1]);
    eq([kept.name, kept.increment, kept.minReps, kept.maxReps, kept.loadType, kept.cableStack, kept.hint],
        ['My Flies', 0, 8, 12, 'plate-two-sided', false, 'my seat'],
        'his name, 0 increment, reps, load type, cable flag and hint survive');
    eq(find(later.config, TABLE[12][1]).increment, 4, 'and so does another edit');
    eq(later.config.days[1].map(e => e.id), TABLE.filter(r => r[0] === 1).map(r => r[1]),
        'code puts a moved entry back on its day, in order');
    eq(later.config.days[1].map(e => e.order), later.config.days[1].map((_, i) => i), 'order is dense');
    eq(later.config.days[2].map(e => e.name).slice(-1), ['Face Pulls'], 'a movement he added stays, at the end');
    eq(later.config.days[2].length, 12, 'with nothing else added');

    // === 6. The schedule rule ===============================================
    const twoDayEdited = { version: 2, totalWorkoutDays: 2, scheduleIsExplicit: true,
        workoutDays: app.JESSI_SPLIT_SCHEDULE.filter(d => d.dayOfWeek !== 'Friday') };
    eq(app.migrateJessiSplit(fb, [], twoDayEdited).schedule, null,
        'a valid two-day map he edited (Friday off) is left alone');
    ok(app.migrateJessiSplit(fb, [], null).schedule, 'a missing schedule is written');
    ok(app.migrateJessiSplit(fb, [], FULL_BODY_SCHEDULE).schedule, 'a one-day map is rewritten');
    const outOfRange = { ...twoDayEdited, workoutDays: [{ dayOfWeek: 'Monday', workoutDayNumber: 3 }] };
    ok(app.migrateJessiSplit(fb, [], outOfRange).schedule, 'a map naming a day that does not exist is rewritten');

    // === 7. Never backwards ==================================================
    eq(app.migrateJessiSplit({ ...out.config, splitRevision: REV + 1 }, [], out.schedule), null,
        'a config from a later revision is never rewritten');
    eq(app.migrateJessiSplit({ ...fb, splitRevision: undefined }, [], FULL_BODY_SCHEDULE), null,
        'a config with no splitRevision is never Jessi\'s');
    eq(app.migrateJessiSplit({ ...fb, coachPreset: 'ian' }, [], FULL_BODY_SCHEDULE), null,
        'a config stamped for another client is never Jessi\'s, whatever its revision');

    // === 8. Preset and migration agree =======================================
    const preset = app.getPresetTemplate('jessi');
    eq(preset.splitRevision, REV, 'the preset stamps the current revision');
    const fresh = presetToState(preset, 'jessi');
    eq(Object.keys(fresh.config.days), ['1', '2'], 'a coach-code install is two days');
    eq(norm([fresh.config.days[1], fresh.config.days[2]]), norm([expectedDay(1), expectedDay(2)]),
        'and holds exactly the 22 table entries, every field');
    eq(fresh.schedule.workoutDays, app.JESSI_SPLIT_SCHEDULE, 'with his weekday map');
    eq(fresh.schedule.totalWorkoutDays, 2, 'for two days');
    const rewound = app.migrateJessiSplit({ ...fresh.config, splitRevision: REV - 1 }, [], fresh.schedule);
    eq(norm(rewound.config.days), norm(fresh.config.days),
        'migrating a fresh install produces exactly the fresh install (preset and migration cannot drift)');
    eq(rewound.schedule, null, 'and leaves its schedule alone');

    // === 9. The stubs are gone ===============================================
    const files = fs.readdirSync(path.join(PUBLIC_APP_ROOT, 'js'), { recursive: true })
        .filter(f => /\.(js|jsx)$/.test(f));
    const callers = files.filter(f => /migrateJessiToAnteriorPosterior|migrateJessiToFullBody|enableRepsDropdownForJessi/
        .test(fs.readFileSync(path.join(PUBLIC_APP_ROOT, 'js', f), 'utf8')));
    eq(callers, [], 'no app file defines or calls a retired Jessi one-shot');

    console.log('PASS: Jessi\'s Anterior/Posterior program lands from a clean slate, and no other client can be touched.');
})();
