// Screenshot check script. Seeds a client state in the app's `gym-local:`
// namespace, walks a list of screens and writes a PNG of each at phone
// (390x844, mobile, DPR 2) and desktop (1280x900) sizes.
//
// Usage (from anywhere; needs `npm install --no-package-lock` in tests/):
//
//   node tests/tools/screens.js <screens-module> <out-dir>
//   node tests/tools/screens.js tests/tools/screens.example.js /tmp/shots
//
// <screens-module> is a CommonJS file exporting:
//
//   module.exports = {
//     seed: { exerciseConfig, workoutHistory, schedule },  // lib/state.js seedPublicApp
//     screens: [
//       { name: 'deck' },                                   // shoot as loaded
//       { name: 'history', run: async (page, h) => { ... } }, // act, then shoot
//     ],
//   };
//
// Screens run in order on one page per size, so a step builds on the last
// (reload inside `run` to start over). `h` is { pause, clickText, reload,
// deck } where `deck` is tests/lib/deck.js. Files are `NN-<name>-<size>.png`;
// each path is printed. Omit `seed` to start from an empty app (the wizard).
//
// It serves the repo on its own free port with tests/lib/server.js and never
// touches real data: the page is always on 127.0.0.1, so localStorage is the
// `gym-local:` namespace, and the script refuses to run if it is not. The
// server and Chrome are stopped in a `finally`, even when a screen throws.

const fs = require('fs');
const path = require('path');
const LIB = path.join(__dirname, '..', 'lib');
const { launch, waitForApp } = require(path.join(LIB, 'browser'));
const { seedPublicApp } = require(path.join(LIB, 'state'));
const { start } = require(path.join(LIB, 'server'));
const { PUBLIC_APP_ROOT } = require(path.join(LIB, 'paths'));
const deck = require(path.join(LIB, 'deck'));

const NS = 'gym-local:';
const SIZES = {
    phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true },
    desktop: { width: 1280, height: 900, deviceScaleFactor: 1 },
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Click the first element matching `sel` whose text contains `text`.
// Throws when there is none, so a wrong step fails the run.
async function clickText(page, sel, text) {
    const ok = await page.evaluate((s, t) => {
        const el = Array.from(document.querySelectorAll(s)).find((b) => b.textContent.includes(t));
        if (el) el.click();
        return !!el;
    }, sel, text);
    if (!ok) throw new Error(`no ${sel} with text "${text}"`);
    await pause(600);
}

async function reload(page) {
    await page.reload({ waitUntil: 'networkidle0' });
    await waitForApp(page);
    await pause(400);
}

async function walk(browser, url, spec, size, outDir) {
    const page = await browser.newPage();
    try {
        await page.setViewport(SIZES[size]);
        await page.goto(url, { waitUntil: 'networkidle0' });
        if (new URL(page.url()).hostname !== '127.0.0.1') throw new Error('page is not on 127.0.0.1: ' + page.url());
        if (spec.seed) {
            await seedPublicApp(page, spec.seed);
            await page.evaluate((ns) => {
                localStorage.setItem(ns + 'lastBackupReminder', String(Date.now()));
                localStorage.setItem(ns + 'hasSeenTutorial', 'true');
            }, NS);
            await reload(page);
        }
        const h = { pause, clickText, reload: () => reload(page), deck };
        let n = 0;
        for (const screen of spec.screens) {
            if (screen.run) await screen.run(page, h);
            await pause(400);
            const file = path.join(outDir, `${String(++n).padStart(2, '0')}-${screen.name}-${size}.png`);
            await page.screenshot({ path: file });
            console.log('shot', file);
        }
    } finally {
        await page.close().catch(() => {});
    }
}

async function main() {
    const [modArg, outArg] = process.argv.slice(2);
    if (!modArg || !outArg) throw new Error('usage: node screens.js <screens-module> <out-dir>');
    const spec = require(path.resolve(modArg));
    if (!Array.isArray(spec.screens) || !spec.screens.length) throw new Error('screens module needs a non-empty `screens` array');
    const outDir = path.resolve(outArg);
    fs.mkdirSync(outDir, { recursive: true });

    let server, browser;
    try {
        server = await start({ root: PUBLIC_APP_ROOT });
        browser = await launch();
        for (const size of Object.keys(SIZES)) {
            await walk(browser, server.url + '/index.html', spec, size, outDir);
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
        if (server) await server.stop();
    }
}

main().catch((e) => { console.error(e); process.exit(1); });
