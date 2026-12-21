// What this test covers
// ----------------------
// Ticket #65: `storage.setItem` is for strings. A non-string value (ticket
// #12's `storage.setItem(JSON.stringify(schedule))` left the value undefined)
// logs a console.error and writes nothing, so cases that assert "no console
// errors" go red when a caller makes that mistake.
//
//   1. A call with no key's value logs a console.error and writes nothing,
//      not even a key named after the JSON.
//   2. A number value logs a console.error and writes nothing.
//   3. A string value still writes, with no console.error.
//
// To verify this is real: make the guard in js/utils.js's `storage.setItem`
// skip only undefined (`value === undefined`): 2 goes red. Take it out: 1
// goes red.

const { start } = require('web-test-kit/lib/server');
const { launch, attachConsole, waitForApp } = require('../lib/browser');
const { eq } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

const NS = 'gym-local:';

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });
        await waitForApp(page).catch(() => {});
        errors.length = 0;

        const probe = (call) => page.evaluate((ns, call) => {
            const before = Object.keys(localStorage).sort();
            new Function('storage', call)(storage);
            const after = Object.keys(localStorage).sort();
            return { added: after.filter(k => !before.includes(k)), stored: localStorage.getItem(ns + 'probeKey') };
        }, NS, call);

        const noKey = await probe(`storage.setItem(JSON.stringify({ a: 1 }))`);
        eq(noKey.added, [], '1: a call with no key writes nothing');
        eq(errors.length, 1, '1: and logs one console.error');
        errors.length = 0;

        const num = await probe(`storage.setItem('probeKey', 42)`);
        eq(num, { added: [], stored: null }, '2: a number value writes nothing');
        eq(errors.length, 1, '2: and logs one console.error');
        errors.length = 0;

        const ok = await probe(`storage.setItem('probeKey', 'fine')`);
        eq(ok.stored, 'fine', '3: a string value still writes');
        eq(errors.length, 0, '3: with no console.error');

        console.log('PASS: storage.setItem refuses non-string values.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
