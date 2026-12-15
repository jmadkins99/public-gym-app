// What this test covers
// ----------------------
// That a page zoom Safari saved for the site does not shrink the app.
//
// The viewport tag asks for 0.75. A saved Safari zoom multiplies with that, so
// a site holding 75% opened at 0.56. A script under the tag measures the scale
// the page really got (screen width over layout width) and rewrites
// initial-scale so the product is 0.75 again.
//
// Chromium has no saved page zoom, so each case stubs what the script reads:
// maxTouchPoints, screen size and the layout width.
//
// Mutation to try: delete the correcting script from index.html. Case 1 fails.

const { start } = require('web-test-kit/lib/server');
const { launch } = require('../lib/browser');
const { eq, ok } = require('web-test-kit/lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');

async function contentFor(browser, server, { touch, layoutWidth }) {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.evaluateOnNewDocument((touch, layoutWidth) => {
        Object.defineProperty(navigator, 'maxTouchPoints', { get: () => touch ? 5 : 0 });
        Object.defineProperty(screen, 'width', { get: () => 393 });
        Object.defineProperty(screen, 'height', { get: () => 852 });
        Object.defineProperty(Element.prototype, 'clientWidth', {
            get: function () { return this === document.documentElement ? layoutWidth : 0; },
            configurable: true,
        });
    }, touch, layoutWidth);
    await page.goto(server.url + '/index.html', { waitUntil: 'domcontentloaded' });
    const content = await page.evaluate(
        () => document.querySelector('meta[name="viewport"]').getAttribute('content'));
    await page.close();
    return content;
}

const scaleOf = (content) => parseFloat(/initial-scale=([\d.]+)/.exec(content)[1]);

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        // === 1. Safari holding 75%: 393 / 699 = 0.5622 is applied ========
        let c = await contentFor(browser, server, { touch: true, layoutWidth: 699 });
        ok(Math.abs(scaleOf(c) - 1) < 0.01,
            `a saved 75% zoom is cancelled, initial-scale ~1 (got: ${c})`);
        ok(/maximum-scale=/.test(c) && /user-scalable=no/.test(c),
            'the tag keeps its maximum-scale and user-scalable');

        // === 2. Safari at 100%: 393 / 524 = 0.75, left alone ==============
        c = await contentFor(browser, server, { touch: true, layoutWidth: 524 });
        eq(scaleOf(c), 0.75, 'an already-correct scale is untouched');

        // === 3. Non-touch: untouched even with a odd reading ==============
        c = await contentFor(browser, server, { touch: false, layoutWidth: 699 });
        eq(scaleOf(c), 0.75, 'a non-touch load is untouched');

        console.log('PASS: a saved Safari zoom is corrected to 0.75 on touch only.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch((err) => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
