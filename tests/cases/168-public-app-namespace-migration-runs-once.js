// What this test covers
// ----------------------
// The one-time namespacing migration (migrateToNamespacedStorage and the
// legacy auto-migration around it) and the wizard hand-off on a full device:
//   1. A legacy device (bare history and config, no setup marker; case 162
//      bypasses this by writing the marker) stores the whole default schedule.
//   2. Reset, then reload: the bare schedule, history and config on the shared
//      origin are not copied back into the namespace, and stay byte-identical.
//   3. A copy the device refuses leaves no marker, so the next load copies it.
//   4. A full device finishing the wizard (every write refused) hands the app
//      what the wizard built: the schedule, the roster and, for a coach
//      preset, the stamp that buildExerciseConfig carries into Export. Both
//      the coach bypass and the schedule -> Confirm -> Start Tracking paths.
//
// Breaks, each caught by the named check:
//   - createDefaultSchedule drops the 'gymScheduleConfig' key: check 1.
//   - migrateToNamespacedStorage ignores its marker: check 2.
//   - the marker is written even when a copy was refused: check 3.
//   - the wizard stops passing the schedule to onComplete: check 4 (schedule).
//   - the wizard stops passing the config to onComplete: check 4 (roster).
//   - buildExerciseConfig rereads storage instead of the in-memory config:
//     check 4 (stamp in Export).
//   - either wizard path stops calling the hand-off: that path's check 4.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { workoutEntry } = require('../lib/state');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedNow } = require('../lib/default-clock');

const NS = 'gym-local:';
const BARE_SCHEDULE = {
    version: 2,
    workoutDays: [{ dayOfWeek: 'Tuesday', workoutDayNumber: 1 }, { dayOfWeek: 'Sunday', workoutDayNumber: 2 }],
    totalWorkoutDays: 2,
    scheduleIsExplicit: true,
};
const HISTORY = [workoutEntry({
    date: new Date(pinnedNow() - 3 * 86400000).toISOString(), day: 1,
    exercises: [{ id: 'x1', name: 'Legacy Press', weight: '50', reps: '8' }],
})];
const CONFIG = {
    version: 2,
    days: { 1: [{ id: 'ex-1', name: 'Chest Press', category: 'Anterior', typeId: 'standard',
        sets: 3, minReps: 5, maxReps: 8, order: 0, loadType: 'pin' }] },
    categories: ['Anterior'],
};
const DEFAULT_SCHEDULE = {
    version: 2,
    workoutDays: [
        { dayOfWeek: 'Monday', workoutDayNumber: 1 },
        { dayOfWeek: 'Wednesday', workoutDayNumber: 2 },
        { dayOfWeek: 'Friday', workoutDayNumber: 1 },
        { dayOfWeek: 'Saturday', workoutDayNumber: 2 },
    ],
    totalWorkoutDays: 2,
};
const JESSI = 'D1O9O9M2';

const seedLegacy = (page, withSchedule) => page.evaluate((ns, hist, config, bare, withSchedule) => {
    localStorage.clear();
    localStorage.setItem('gymWorkoutHistory', JSON.stringify(hist));
    localStorage.setItem('gymExerciseConfig', JSON.stringify(config));
    if (withSchedule) localStorage.setItem('gymScheduleConfig', JSON.stringify(bare));
    localStorage.setItem(ns + 'hasSeenTutorial', 'true');
    localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
}, NS, HISTORY, CONFIG, BARE_SCHEDULE, withSchedule);

const clickBtn = (page, selector, re) => page.evaluate((sel, src) =>
    Array.from(document.querySelectorAll(sel)).find(b => new RegExp(src, 'i').test(b.textContent)).click(),
    selector, re);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        page.on('dialog', (d) => d.accept());
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        // 1. Legacy device: bare history + config, no setup marker, no schedule.
        await seedLegacy(page, false);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        const legacy = await page.evaluate((ns) => JSON.parse(localStorage.getItem(ns + 'gymScheduleConfig')), NS);
        eq(legacy, DEFAULT_SCHEDULE, 'a legacy device with no setup marker stores the default schedule');

        // 2. Reset, then reload, with a bare schedule on the shared origin.
        await page.evaluate((bare) =>
            localStorage.setItem('gymScheduleConfig', JSON.stringify(bare)), BARE_SCHEDULE);
        const bareBefore = await page.evaluate(() => ({
            schedule: localStorage.getItem('gymScheduleConfig'),
            history: localStorage.getItem('gymWorkoutHistory'),
            config: localStorage.getItem('gymExerciseConfig'),
        }));
        await page.click('.settings-btn');
        await waitFor(page, 'the Settings modal to open',
            () => Array.from(document.querySelectorAll('.modal-btn'))
                .some(b => /reset all data/i.test(b.textContent)));
        await clickBtn(page, '.modal-btn', 'reset all data');
        await waitFor(page, 'the setup wizard after the reset',
            () => Array.from(document.querySelectorAll('button'))
                .some(b => /have a coach/i.test(b.textContent)));
        await page.reload({ waitUntil: 'networkidle0' });
        // Hydration done: the wizard is back on the reloaded page.
        await waitFor(page, 'the setup wizard after the reload',
            () => Array.from(document.querySelectorAll('button'))
                .some(b => /have a coach/i.test(b.textContent)));
        const after = await page.evaluate((ns) => ({
            namespaced: {
                schedule: localStorage.getItem(ns + 'gymScheduleConfig'),
                history: localStorage.getItem(ns + 'gymWorkoutHistory'),
                config: localStorage.getItem(ns + 'gymExerciseConfig'),
            },
            bare: {
                schedule: localStorage.getItem('gymScheduleConfig'),
                history: localStorage.getItem('gymWorkoutHistory'),
                config: localStorage.getItem('gymExerciseConfig'),
            },
        }), NS);
        eq(after.namespaced, { schedule: null, history: null, config: null },
            'nothing is copied back into the namespace after a reset and reload');
        eq(after.bare, bareBefore, 'the shared bare keys are byte-identical after the reset and reload');
        eq(errors, [], 'no console errors');
        await page.close();

        // 3. A refused copy is retried on the next load.
        const refusing = await browser.newPage();
        await refusing.evaluateOnNewDocument(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                if (sessionStorage.getItem('refuseHistory') && /:gymWorkoutHistory$/.test(key)) {
                    throw new DOMException('full', 'QuotaExceededError');
                }
                return real.call(this, key, value);
            };
        });
        await refusing.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedLegacy(refusing, true);
        await refusing.evaluate(() => sessionStorage.setItem('refuseHistory', '1'));
        await refusing.reload({ waitUntil: 'networkidle0' });
        await waitForApp(refusing);
        const refused = await refusing.evaluate((ns) => localStorage.getItem(ns + 'gymWorkoutHistory'), NS);
        eq(refused, null, 'the refused history write did not land');
        await refusing.evaluate(() => sessionStorage.removeItem('refuseHistory'));
        await refusing.reload({ waitUntil: 'networkidle0' });
        await waitForApp(refusing);
        const retried = await refusing.evaluate((ns) => ({
            history: localStorage.getItem(ns + 'gymWorkoutHistory'),
            bare: localStorage.getItem('gymWorkoutHistory'),
            marker: localStorage.getItem(ns + 'namespaceMigrated'),
        }), NS);
        eq(retried.history, retried.bare, 'the history copies on the next load once the device accepts it');
        ok(retried.marker, 'the marker is written once every copy landed');
        await refusing.close();

        // 4. A full device finishing the wizard, by each path.
        for (const manual of [false, true]) {
            const label = manual ? 'schedule -> Confirm path' : 'coach bypass path';
            const full = await browser.newPage();
            const fullErrors = attachConsole(full);
            await full.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
            await full.evaluate((ns) => {
                localStorage.clear();
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            }, NS);
            await full.reload({ waitUntil: 'networkidle0' });
            await waitFor(full, 'the setup wizard to render',
                () => Array.from(document.querySelectorAll('button')).some(b => /have a coach/i.test(b.textContent)));
            const presetDays = await full.evaluate((nb) => {
                const orig = window.getPresetTemplate;
                window.getPresetTemplate = (id) => {
                    const p = orig(id);
                    return p && nb ? { ...p, bypassSchedule: false, scheduleDays: undefined } : p;
                };
                Storage.prototype.setItem = function () {
                    throw new DOMException('full', 'QuotaExceededError');
                };
                return Object.keys(orig('jessi').workoutDays).length;
            }, manual);
            await clickBtn(full, 'button', 'have a coach');
            await waitFor(full, 'the coach-code input to appear', () => !!document.querySelector('input[type="text"]'));
            await full.evaluate((c) => {
                const input = document.querySelector('input[type="text"]');
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, c);
                input.dispatchEvent(new Event('input', { bubbles: true }));
                Array.from(document.querySelectorAll('button'))
                    .find(b => !b.disabled && /load|submit|continue|start|next/i.test(b.textContent)).click();
            }, JESSI);
            if (manual) {
                await waitFor(full, 'the schedule step', () => !!document.querySelector('.calendar-day'));
                await full.evaluate(() => {
                    const days = document.querySelectorAll('.calendar-day');
                    days[0].click(); days[2].click();
                });
                await waitFor(full, 'Continue to enable', () => Array.from(document.querySelectorAll('.wizard-btn'))
                    .some(b => /continue/i.test(b.textContent) && !b.disabled));
                await clickBtn(full, '.wizard-btn', 'continue');
                await waitFor(full, 'the Confirm step', () => Array.from(document.querySelectorAll('.wizard-btn'))
                    .some(b => /start tracking/i.test(b.textContent)));
                await clickBtn(full, '.wizard-btn', 'start tracking');
            }
            // The coach path plays a ~6s welcome animation before handing over.
            await waitForApp(full, 15000);

            await full.evaluate(() => {
                window.__exported = null;
                const orig = URL.createObjectURL;
                URL.createObjectURL = (blob) => { window.__exported = blob; return orig.call(URL, blob); };
            });
            await full.click('.settings-btn');
            await waitFor(full, 'the Export button', () => Array.from(document.querySelectorAll('.modal-btn'))
                .some(b => b.textContent.includes('Export')));
            await clickBtn(full, '.modal-btn', 'export');
            await waitFor(full, 'the export blob', () => !!window.__exported);
            const backup = JSON.parse(await full.evaluate(() => window.__exported.text()));

            ok(backup.schedule && Array.isArray(backup.schedule.workoutDays) && backup.schedule.workoutDays.length > 0,
                label + ': the schedule the wizard built is on screen');
            if (manual) {
                eq(backup.schedule.workoutDays.length, 2, label + ': it is the two days picked');
            }
            eq(Object.keys(backup.exerciseConfig.days).length, presetDays,
                label + ': the roster the wizard built is on screen, every day of it');
            if (!manual) {
                ok(Number.isInteger(backup.exerciseConfig.splitRevision) && backup.exerciseConfig.coachPreset,
                    label + ': Export still carries the preset stamp the full device never stored');
            }
            eq(fullErrors, [], label + ': no console errors');
            await full.close();
        }

        console.log('PASS: legacy default schedule, migration runs once, refused copy retried, wizard hand-off on a full device');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
