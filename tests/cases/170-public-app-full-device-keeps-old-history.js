// What this test covers
// ----------------------
// Ticket #65: a client whose device is full must still see the history that
// sits under the old un-namespaced keys. The one-time copy into the namespace
// is refused, so the namespaced history key stays empty; the setup check used
// to read only the namespaced keys, take the client for a new user and open
// the wizard over their history.
//
// The device has old history and no config, so the history is the only thing
// the setup check can see.
//
//   1. With the history copy refused, the setup wizard does not open.
//   2. The old history shows in the History tab.
//   3. The namespaced history key really stayed empty (the copy was refused).
//
// To verify this is real: make the setup check in js/components/App.jsx read
// only the namespaced keys again (the wizard opens, 1 goes red), or make
// storageRepo's local loadAll read only the namespaced history (the wizard is
// gone but History is empty, so only 2 goes red).

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { workoutEntry } = require('../lib/state');
const { installQuota } = require('../lib/quota');
const { bottomNav, readHistorySessions } = require('../lib/deck');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { pinnedNow } = require('../lib/default-clock');

const NS = 'gym-local:';
const HISTORY = [workoutEntry({
    date: new Date(pinnedNow() - 3 * 86400000).toISOString(), day: 1,
    exercises: [{ id: 'x1', name: 'Legacy Press', weight: '77', reps: '8' }],
})];
(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await installQuota(page);
        await page.evaluateOnNewDocument(() => {
            if (sessionStorage.getItem('full') === '1') window.refuseHistoryWrites();
        });
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await page.evaluate((ns, hist) => {
            localStorage.clear();
            localStorage.setItem('gymWorkoutHistory', JSON.stringify(hist));
            localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
            sessionStorage.setItem('full', '1');
        }, NS, HISTORY);
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        eq(await page.evaluate(() => !!Array.from(document.querySelectorAll('button'))
            .find(b => /have a coach/i.test(b.textContent))), false, '1: the setup wizard is not shown');
        await bottomNav(page, 'History');
        await page.waitForSelector('.history-card', { timeout: 8000 });
        const shown = await readHistorySessions(page, (item) => item.textContent);
        ok(shown.some(t => t.includes('77lbs')), `2: the old history shows (got ${JSON.stringify(shown)})`);
        eq(await page.evaluate((ns) => localStorage.getItem(ns + 'gymWorkoutHistory'), NS), null,
            '3: the namespaced history key stayed empty');
        eq(errors, [], 'no console errors');
        console.log('PASS: a full device still shows the old history.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
