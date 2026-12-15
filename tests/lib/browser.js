// Puppeteer wrapper. Centralizes browser launch + page setup so test cases
// stay focused on the *what*, not the *how*.

const kit = require('web-test-kit/lib/browser');
const { installCdnShim } = require('./cdn');
const { PILL_JS } = require('./pill');
const { pinDefaultClock, TIME_ZONE } = require('./default-clock');

// The kit's browser core, with this app's settings: every page opened through
// browser.newPage() gets the CDN shim, the PR pill reader and the default
// clock (the hook does not run for pages made any other way). The kit starts
// a fresh Chrome profile per launch, or a fresh browser context in the
// runner's slot Chrome, so concurrent cases never share `gym-local:`
// localStorage; do not "optimize" that away with a shared userDataDir.
const { launch, launchChrome, resizeTo } = kit.createBrowser({
    timeZone: TIME_ZONE,
    onNewPage: async (page) => {
        await installCdnShim(page);
        await page.evaluateOnNewDocument(PILL_JS);
        await pinDefaultClock(page);
    },
});
const { attachConsole, waitFor } = kit;

// Waits for the workout screen to render, which is our signal that React has
// finished hydrating.
//
// Two selectors because the workout screen has been both: a scrolling list of
// `.exercise-card`s and a swipe deck whose cards live inside `.deck-stage`.
// This helper is a copy of gym-tracker's (the suite lived there until Oct
// 2026), which waits for either, and "the workout screen exists" is the same
// question whichever element answers it.
async function waitForApp(page, timeoutMs = 8000) {
    try {
        await page.waitForFunction(
            () => !!(document.querySelector('.deck-stage') || document.querySelector('.exercise-card')),
            { timeout: timeoutMs, polling: 50 });
    } catch (err) {
        throw new Error('timed out after ' + (timeoutMs / 1000) + 's waiting for the workout ' +
            'screen (neither .deck-stage nor .exercise-card appeared)');
    }
    // Give React one more tick so derived state (PR helpers, defaults) settles.
    await new Promise(r => setTimeout(r, 250));
}

// Selects a day type via the in-app toggle, so tests are independent of the
// real weekday (the view otherwise opens on whichever day the weekday rule
// picks).
//
// Throws by default when the toggle is not there. It used to return false and
// let the caller carry on, but almost every call site ignores the return value,
// so a renamed day literal would leave ~20 cases silently testing whatever day
// today happens to default to — passing or failing depending on the weekday,
// which reads as flakiness rather than a bug. Failing loudly here turns that
// into one precise message naming the toggles that do exist.
//
// Pass { optional: true } when the absence of a toggle is the thing under test
// (e.g. asserting a retired day type is gone).
//
// A one-day program (Full Body, Sep 2026) renders no toggle at all. Asking for
// that one day is then a success without a click — it is already showing —
// but asking for any other day still throws, for the reason above.
async function selectDayType(page, type, { optional = false } = {}) {
    const result = await page.evaluate((t) => {
        const btn = document.querySelector(`[data-day-type="${t}"]`);
        if (btn) { btn.click(); return { clicked: true, available: [] }; }
        const days = PROGRAM_DAYS.map(d => d.id);
        if (days.length === 1 && days[0] === t) return { clicked: false, onlyDay: true, available: [] };
        return {
            clicked: false,
            available: Array.from(document.querySelectorAll('[data-day-type]'))
                .map(b => b.getAttribute('data-day-type')),
        };
    }, type);
    if (result.onlyDay) return true;

    if (!result.clicked && !optional) {
        throw new Error(
            `no day-type toggle for "${type}" ` +
            `(available: ${result.available.length ? result.available.join(', ') : 'none'})`);
    }
    if (result.clicked) await new Promise(r => setTimeout(r, 150));
    return result.clicked;
}

// Reads exercise cards from the current view. Each card describes what
// the user actually sees: name, "Last:" text, default weight value, etc.
async function readCards(page) {
    return page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('.exercise-card'));
        return cards.map(c => {
            const name = c.querySelector('.exercise-name')?.textContent?.trim() || '';
            const last = c.querySelector('.previous-data')?.textContent?.trim() || '';
            const weightInput = c.querySelector('input[inputmode="decimal"], input[type="number"]');
            return {
                name,
                last,
                weightValue: weightInput?.value || '',
                weightPlaceholder: weightInput?.placeholder || '',
                hasWeightBreakdown: !!Array.from(c.querySelectorAll('button'))
                    .find(b => b.textContent.includes('Weight Breakdown')),
            };
        });
    });
}

// The two conditions almost every case waits on.
const waitForStorageKey = (page, ns, key) =>
    waitFor(page, `${key} to appear in localStorage`,
        (ns, key) => !!localStorage.getItem(ns + key), ns, key);

const waitForCards = (page) =>
    waitFor(page, 'exercise cards to render',
        () => document.querySelectorAll('.exercise-card').length > 0);

module.exports = { launch, launchChrome, resizeTo, attachConsole, waitForApp, readCards, selectDayType,
                   waitFor, waitForStorageKey, waitForCards };
