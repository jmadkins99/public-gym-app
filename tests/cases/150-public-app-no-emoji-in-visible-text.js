// What this test covers
// ----------------------
// Text labels, the PR pill and the accent gear (ticket #31, F11-F13), then the
// setup wizard and the backup reminder (ticket #32): no screen the clients
// share shows an emoji. Every button that used to be an icon says
// its words instead and still does its job (the per-button checks live in the
// cases that click them: 49, 62, 91, 113, 114, 136, 142-146).
//
// This case only walks the screens and reads what is visible. After each stop
// it looks at the page's rendered text (innerText, so hidden panels do not
// count), the text a stylesheet injects through ::before / ::after `content`,
// and the attributes a person can see or hear (placeholder, title, aria-label,
// button values) of elements that are actually on screen, for Unicode
// Extended_Pictographic characters, variation selectors, and the typographic
// symbols that used to stand in for words: check mark, cross, pencil, gear.
// Every native alert and confirm the walk triggers is scanned too. Each stop
// first waits for a control that only that screen has and fails if it never
// shows, so a stop cannot be "scanned" while the screen it names is not open.
//
// Stops: the deck (front of a card, an open card with its streak pill, the
// logged card with its pill, the finish card), the swipe-down Quick Edit form,
// Day Breakdown, the History deck (a card with its Edit gear and PR pills, a
// rest-day card), the Edit workout modal, Settings (signed out and signed in),
// Manage Exercises with an edit form open, and the sign-in banner. Ticket #32
// adds the wizard (Welcome, Coach ID, Schedule, Build Your Workouts with an
// exercise added, its example modal, and the You're All Set summary) and the
// monthly backup reminder. Dialogs:
// Reset All Data (both confirms), a bad backup file, Submit Day with nothing
// logged.
//
// Also pinned here: the header's Settings button is the accent-coloured gear
// labelled "Settings" and History's Edit reuses the same gear; the PR pill
// carries the SVG flame on the open card, the logged card, History and Day
// Breakdown.
//
// To verify this test is real: put any emoji back in a label (for example a floppy disk before "Export Data") and the stop that
// shows it is named in the failure.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp, waitFor } = require('../lib/browser');
const { seedPublicApp } = require('../lib/state');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, HISTORY_ACTIVE, swipe, goToCardById, revealCard, logCard, submitDay, bottomNav } = require('../lib/deck');
const { eq, ok } = require('web-test-kit/lib/assert');
const { pinnedDate } = require('../lib/default-clock');

const NS = 'gym-local:';

const dayOffset = (days, hour) => {
    const d = pinnedDate();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
};

const config = () => ({
    version: 2,
    categories: ['Push'],
    minimalistPrTracking: true,
    days: {
        1: [
            { id: 'chest', name: 'Chest Press', category: 'Push', order: 0, type: 'standard', minReps: 5, maxReps: 8 },
            { id: 'incline', name: 'Incline Press', category: 'Push', order: 1, type: 'standard', minReps: 5, maxReps: 8 },
        ],
    },
});

const SCHEDULE = {
    version: 2,
    scheduleIsExplicit: true,
    totalWorkoutDays: 1,
    workoutDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        .map(dayOfWeek => ({ dayOfWeek, workoutDayNumber: 1 })),
};

const session = (daysAgo, chest, incline) => ({
    date: dayOffset(-daysAgo, 9), day: 1, week: 1, submitted: true, plateauBusters: [],
    exercises: [
        { id: 'chest', name: 'Chest Press', category: 'Push', type: 'standard', weight: '100', reps: chest, minReps: 5, maxReps: 8 },
        { id: 'incline', name: 'Incline Press', category: 'Push', type: 'standard', weight: '100', reps: incline, minReps: 5, maxReps: 8 },
    ],
});
// Chest Press: 5 -> 6 is a lone PR three days ago, so a 7 today makes a streak
// of 2. Incline Press: flat at 5, so today's 6 is a lone PR.
const HISTORY = [session(3, '6', '5'), session(6, '5', '5')];

// What counts as an emoji or an icon standing in for a word.
const BAD = /\p{Extended_Pictographic}|️|‍|[✓✔✕✖✎✏⚙⭐]/u;

// Evaluated in the page. Returns every offending character with a little
// context so the failure says where it is.
function scanPage(badSource) {
    const bad = new RegExp(badSource, 'u');
    const found = [];
    const note = (where, text) => {
        const m = bad.exec(text);
        if (m) found.push(where + ': "' + text.slice(Math.max(0, m.index - 12), m.index + 12).trim() + '"');
    };
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    note('text', document.body.innerText);
    for (const el of document.querySelectorAll('body *')) {
        if (!shown(el)) continue;
        for (const pseudo of ['::before', '::after']) {
            const c = getComputedStyle(el, pseudo).content;
            if (c && c !== 'none' && c !== 'normal') note('content ' + pseudo, c);
        }
        for (const a of ['placeholder', 'title', 'aria-label']) {
            const v = el.getAttribute(a);
            if (v) note(a, v);
        }
        if (el.matches('input[type=button],input[type=submit]') && el.value) note('value', el.value);
    }
    return found;
}

// Real browser click on the first element matching `sel` whose text matches `re`.
async function tap(page, sel, re) {
    const box = await page.evaluate((sel, src) => {
        const re = src ? new RegExp(src) : null;
        const el = Array.from(document.querySelectorAll(sel))
            .find((e) => e.getClientRects().length > 0 && (!re || re.test(e.textContent.trim())));
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel, re ? re.source : null);
    if (!box) throw new Error('nothing to tap for ' + sel + (re ? ' ' + re : ''));
    await page.mouse.click(box.x, box.y);
}

// Records every native dialog, accepting alerts and the first `accept`
// confirms, dismissing the rest.
function watchDialogs(page, log) {
    const state = { accept: 0, handled: 0, waiters: [] };
    page.on('dialog', async (d) => {
        log.push({ type: d.type(), message: d.message() });
        if (d.type() === 'confirm' && state.accept > 0) { state.accept--; await d.accept(); }
        else if (d.type() === 'confirm') await d.dismiss();
        else await d.accept();
        state.handled++;
        state.waiters = state.waiters.filter((w) => !w());
    });
    return state;
}

async function dialogsHandled(state, count, label) {
    if (state.handled >= count) return;
    let timer;
    try {
        await Promise.race([
            new Promise((resolve) => {
                state.waiters.push(() => state.handled >= count && (resolve(), true));
            }),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timed out after 20s waiting for ' + label)), 20000); // allow-sync-wait: a deadline for an event wait, not a sleep
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

const modalHas = (src) => !!document.querySelector('.modal') &&
    new RegExp(src).test(document.querySelector('.modal').innerText);

async function enterSet(page, id, weight, reps) {
    await goToCardById(page, id);
    await revealCard(page);
    await page.evaluate((sel, w, r) => {
        const card = document.querySelector(sel);
        const input = card.querySelector('input[type="number"][inputmode="decimal"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, w);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const reps = card.querySelector('select[data-field="reps"]') ||
            card.querySelector('input[type="number"][inputmode="numeric"]');
        const proto = reps.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
        Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(reps, r);
        reps.dispatchEvent(new Event(reps.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, ACTIVE, weight, reps);
    await waitFor(page, `${id} to show ${weight} x ${reps}`, (sel, w, r) => {
        const card = document.querySelector(sel);
        const wi = card.querySelector('input[type="number"][inputmode="decimal"]');
        const ri = card.querySelector('select[data-field="reps"]') ||
            card.querySelector('input[type="number"][inputmode="numeric"]');
        return wi.value === w && ri.value === r;
    }, ACTIVE, weight, reps);
}

// A flame that really draws: path, a resolving gradient, a non-empty box.
const drawn = (v) => !!v && !!v.flame && v.flame.hasPath && v.flame.gradientResolves && v.flame.drawn;

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    const problems = [];
    const stops = [];
    const dialogs = [];
    const junk = path.join(os.tmpdir(), 'gym-150-not-a-backup.json');
    fs.writeFileSync(junk, 'this is not json');
    try {
        const lookFor = (pg) => async (name, ready, ...args) => {
            await waitFor(pg, name + ' to be on screen', ready, ...args);
            const found = await pg.evaluate(scanPage, BAD.source);
            stops.push(name);
            for (const f of found) problems.push(name + ' -> ' + f);
        };
        const newPhone = async () => {
            const pg = await browser.newPage();
            await pg.setViewport({ width: 390, height: 844 });
            return pg;
        };
        const seed = async (pg) => {
            await pg.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
            await seedPublicApp(pg, { exerciseConfig: config(), workoutHistory: HISTORY, schedule: SCHEDULE });
            await pg.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await pg.reload({ waitUntil: 'networkidle0' });
            await waitForApp(pg);
        };
        const closeByWord = async (pg, re) => {
            await tap(pg, '.modal button', re);
            await waitFor(pg, 'the modal to close after ' + re, () => !document.querySelector('.modal'));
        };

        const page = await newPhone();
        const errors = attachConsole(page);
        const confirms = watchDialogs(page, dialogs);
        const look = lookFor(page);
        await seed(page);

        // The header gear: accent-coloured, labelled, an SVG, no emoji.
        const gear = await page.evaluate(() => {
            const b = document.querySelector('.header .settings-btn');
            const probe = document.createElement('span');
            probe.style.color = 'var(--accent-hi)';
            document.body.appendChild(probe);
            const accent = getComputedStyle(probe).color;
            probe.remove();
            return b ? {
                label: b.getAttribute('aria-label'),
                svg: !!b.querySelector('svg.settings-gear'),
                text: b.textContent.trim(),
                color: getComputedStyle(b).color,
                accent,
            } : null;
        });
        ok(gear, 'the header has a Settings button');
        eq(gear.label, 'Settings', 'the header gear is labelled Settings');
        ok(gear.svg && gear.text === '', 'the header gear is an SVG with no text');
        eq(gear.color, gear.accent, 'the header gear is the daily accent colour');

        await look('deck, card front', (a) => !!document.querySelector(a), ACTIVE);
        await enterSet(page, 'chest', '100', '7');
        await look('deck, open card', (a) => !!document.querySelector(a + ' .card-open'), ACTIVE);

        await swipe(page, 0, 180, { settle: 0 });
        await look('Quick Edit, swipe-down form', () => {
            const m = document.querySelector('.modal.quick-edit');
            return !!m && m.getAnimations().length === 0 && !!m.querySelector('input[data-field="hint"]');
        });
        await closeByWord(page, /^Cancel$/i);

        ok(await logCard(page, { settle: 250, waitForAutoAdvance: false }), 'logged Chest Press');
        await look('deck, logged card with its PR pill',
            (a) => /Logged/.test(document.querySelector(a).innerText)
                && !!document.querySelector(a + ' .logged-pr-badge'), ACTIVE);
        const loggedPill = await page.evaluate((a) =>
            window.pillView(document.querySelector(a + ' .logged-pr-badge')), ACTIVE);
        eq(loggedPill.visible, '×2', 'the logged card pill reads the streak');
        eq(loggedPill.exposed, 'PR streak 2', 'the logged card pill has an accessible label');
        ok(drawn(loggedPill), 'the logged card pill draws its flame');

        await enterSet(page, 'incline', '100', '6');
        ok(await logCard(page, { settle: 250, waitForAutoAdvance: false }), 'logged Incline Press');
        ok(await submitDay(page), 'pressed Submit Day');
        await look('Day Breakdown modal', () => !!document.querySelector('[data-pr-count]'));
        const breakdown = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-day-breakdown-pr-badge]')).map((b) => window.pillView(b)));
        ok(breakdown.length > 0 && breakdown.every(drawn), 'Day Breakdown pills draw their flame');
        eq(breakdown.map((p) => p.exposed).sort(), ['PR', 'PR streak 2'], 'Day Breakdown pills have accessible labels');
        await closeByWord(page, /^Close$/i);

        await bottomNav(page, 'History');
        await look('History, a card with its Edit gear and PR pills',
            (a) => !!document.querySelector(a + ' .history-edit') && !!document.querySelector(a + ' .history-pr-badge'),
            HISTORY_ACTIVE);
        const edit = await page.evaluate((a) => {
            const b = document.querySelector(a + ' .history-edit');
            return {
                label: b.getAttribute('aria-label'), svg: !!b.querySelector('svg.settings-gear'),
                text: b.textContent.trim(),
                pills: Array.from(document.querySelectorAll(a + ' .history-pr-badge')).map((p) => window.pillView(p)),
            };
        }, HISTORY_ACTIVE);
        ok(edit.svg && edit.text === '' && /Edit/.test(edit.label), 'History Edit is the labelled gear');
        ok(edit.pills.length > 0 && edit.pills.every(drawn), 'History pills draw their flame');

        await tap(page, HISTORY_ACTIVE + ' .history-edit');
        await look('Edit workout modal', modalHas, 'Save Changes');
        await closeByWord(page, /^Cancel$/i);

        await bottomNav(page, 'Workout');
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await tap(page, '.settings-btn');
        await look('Settings', modalHas, 'Reset All Data');
        const words = await page.evaluate(() =>
            Array.from(document.querySelectorAll('.modal .modal-btn')).map((b) => b.textContent.trim()));
        for (const w of ['Manage Day 1 Exercises', 'Export Data', 'Import Data', 'Reset All Data']) {
            ok(words.some((t) => t.includes(w)), 'Settings has the "' + w + '" button, got ' + JSON.stringify(words));
        }
        await tap(page, '.modal-btn', /Manage Day 1/);
        await look('Manage Exercises', () => document.querySelectorAll('.exercise-row').length > 0);
        await tap(page, '.exercise-row .text-btn', /^Edit$/);
        await look('Manage Exercises, edit form',
            () => !!document.querySelector('.exercise-row select[data-field="increment"]'));

        // Native dialogs from Settings: Reset All Data's first confirm is
        // accepted so the second shows, and that one is dismissed.
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);
        await tap(page, '.settings-btn');
        await waitFor(page, 'Settings', modalHas, 'Reset All Data');
        confirms.accept = 1;
        const beforeReset = confirms.handled;
        await tap(page, '.modal-btn', /Reset All Data/);
        await dialogsHandled(confirms, beforeReset + 2, 'both Reset All Data confirms');
        const input = await page.$('.modal input[type=file]');
        ok(input, 'Settings has a file input for Import Data');
        const before = confirms.handled;
        await input.uploadFile(junk);
        await dialogsHandled(confirms, before + 1, 'the bad-backup alert');

        // A device with no history: Submit Day with nothing logged alerts,
        // and History shows a rest-day card.
        const emptyPage = await newPhone();
        const emptyDialogs = watchDialogs(emptyPage, dialogs);
        await emptyPage.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await seedPublicApp(emptyPage, { exerciseConfig: config(), workoutHistory: [], schedule: SCHEDULE });
        await emptyPage.evaluate((ns) => {
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
        }, NS);
        await emptyPage.reload({ waitUntil: 'networkidle0' });
        await waitForApp(emptyPage);
        await submitDay(emptyPage);
        await dialogsHandled(emptyDialogs, 1, 'the Submit Day with nothing logged alert');
        await bottomNav(emptyPage, 'History');
        await lookFor(emptyPage)('History, empty', () => !!document.querySelector('.history-deck'));
        await emptyPage.close();

        // Sign-in banner and Settings sign-in states. Firebase is faked ready
        // and window.repo is patched to report an account.
        const bannerPage = await newPhone();
        await bannerPage.evaluateOnNewDocument(() => {
            Object.defineProperty(window, 'FIREBASE_READY', { get: () => true, set: () => {} });
        });
        await seed(bannerPage);
        await bannerPage.evaluate((ns) => localStorage.removeItem(ns + 'syncPromptDismissed'), NS);
        await bannerPage.reload({ waitUntil: 'networkidle0' });
        await waitForApp(bannerPage);
        const look2 = lookFor(bannerPage);
        await look2('sign-in banner', () => /Sign in to sync/.test(document.body.innerText));
        const dismiss = await bannerPage.evaluate(() => {
            const b = Array.from(document.querySelectorAll('button')).find((x) => /Dismiss/.test(x.textContent));
            return b ? b.getBoundingClientRect().height : 0;
        });
        ok(dismiss >= 44, 'the banner has a Dismiss button at least 44px tall, got ' + dismiss);
        await tap(bannerPage, '.settings-btn');
        await look2('Settings, signed out', modalHas, 'Sign in');
        await bannerPage.evaluate(() => {
            window.repo.mode = 'firestore';
            window.repo.status = () => ({ email: 'josh@example.com', pendingWrites: 2 });
        });
        await closeByWord(bannerPage, /^Close$/i);
        await tap(bannerPage, '.settings-btn');
        await look2('Settings, signed in', modalHas, 'Syncing as');
        await bannerPage.close();

        // The setup wizard, every step, on a device that has never set up.
        const wizPage = await newPhone();
        attachConsole(wizPage);
        const lookW = lookFor(wizPage);
        await wizPage.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await wizPage.evaluate(() => localStorage.clear());
        await wizPage.reload({ waitUntil: 'networkidle0' });
        const hasBtn = (src) => Array.from(document.querySelectorAll('button'))
            .some((b) => b.getClientRects().length > 0 && new RegExp(src).test(b.textContent));
        await lookW('wizard, Welcome', hasBtn, 'Get Started');
        await tap(wizPage, '.wizard-btn', /I Have a Coach/);
        await lookW('wizard, Coach ID', () => !!document.querySelector('input[placeholder="Enter your ID"]'));
        await tap(wizPage, '.wizard-btn', /^Back$/);
        await waitFor(wizPage, 'Welcome again', hasBtn, 'Get Started');
        await tap(wizPage, '.wizard-btn', /Get Started/);
        await lookW('wizard, Schedule', () => !!document.querySelector('.calendar-grid'));
        await tap(wizPage, '.calendar-day', /Mon/);
        await tap(wizPage, '.wizard-btn', /Continue/);
        await lookW('wizard, Build Your Workouts', () => !!document.querySelector('input[placeholder="Type or select exercise..."]'));
        await wizPage.type('input[placeholder="Type or select exercise..."]', 'Bench Press');
        await tap(wizPage, 'button', /^Add$/);
        await lookW('wizard, Build Your Workouts with an exercise', () => !!document.querySelector('.wizard-exercise-row'));
        await tap(wizPage, 'button[title="Show example"]');
        await lookW('wizard, example modal', () => !!document.querySelector('.modal-overlay .modal-btn'));
        await tap(wizPage, '.modal-btn', /Got it/);
        await waitFor(wizPage, 'the example to close', () => !document.querySelector('.modal-overlay'));
        await tap(wizPage, '.wizard-btn', /Continue/);
        await lookW("wizard, You're All Set", hasBtn, 'Start Tracking');
        await wizPage.close();

        // The backup reminder: a device whose last backup is over a month old.
        const backupPage = await newPhone();
        await seed(backupPage);
        await backupPage.evaluate((ns) => localStorage.setItem(ns + 'lastBackupReminder',
            String(Date.now() - 40 * 24 * 60 * 60 * 1000)), NS);
        await backupPage.reload({ waitUntil: 'networkidle0' });
        await waitForApp(backupPage);
        await lookFor(backupPage)('backup reminder', modalHas, 'Backup Reminder');
        await backupPage.close();

        const said = (re) => dialogs.some((d) => re.test(d.message));
        ok(said(/ARE YOU VERY SURE/), 'captured the Reset All Data confirm');
        ok(said(/FINAL WARNING/), 'captured its second confirm');
        ok(said(/Invalid backup file/), 'captured the bad-backup alert');
        ok(said(/Please log at least one exercise/), 'captured the Submit Day with nothing logged alert');
        for (const d of dialogs) {
            const m = BAD.exec(d.message);
            if (m) problems.push('native ' + d.type + ' -> "' + d.message.slice(Math.max(0, m.index - 12), m.index + 12) + '"');
        }

        eq(problems, [], 'no emoji in visible text on any screen');
        ok(stops.length >= 21, 'walked every stop (' + stops.length + ')');
        eq(errors, [], 'no console errors');
        console.log('PASS: no emoji appears on any of ' + stops.length + ' screens and modals, or in ' +
            dialogs.length + ' native dialogs.');
    } finally {
        fs.rmSync(junk, { force: true });
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
