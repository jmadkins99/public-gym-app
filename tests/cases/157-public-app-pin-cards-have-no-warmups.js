// What this test covers
// ----------------------
// Pin-loaded cards no longer show Warmup 1 / Warmup 2 rows, for any client;
// plate-loaded cards keep theirs. The pin-stack breakdown calculation returns
// only the top set, and a set past a stack cap still carries the pin and the
// plates to add.
//
// The overflow half cannot be reached through a card: nothing sets `maxPin`
// any more (see the note above gympinCalculatePinStackBreakdown), so that
// half calls the calculation directly with a capped config.
//
// To verify this test is real: put the two `pinRow('Warmup N', ...)` lines
// back into the pin-stack branch of renderBreakdown in ExerciseCard.jsx; the
// pin card assertions fail. Restore the warmup fields in
// gympinCalculatePinStackBreakdown and the calculation assertions fail.

const { start } = require('../lib/server');
const { launch, waitForApp, attachConsole } = require('../lib/browser');
const { seedPublicApp, jessiPreMigrationConfig, jessiDefaultSchedule } = require('../lib/state');
const { eq, ok, contains } = require('../lib/assert');
const { PUBLIC_APP_ROOT } = require('../lib/paths');
const { ACTIVE, goToCard, revealCard } = require('../lib/deck');

async function readCard(page, name, weight) {
    await goToCard(page, name);
    await revealCard(page);
    const set = await page.evaluate((sel, w) => {
        const input = document.querySelector(
            sel + ' input[type="number"], ' + sel + ' input[inputmode="decimal"]');
        if (!input) return false;
        const setter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, w);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
    }, ACTIVE, weight);
    ok(set, `typed a weight on "${name}"`);
    await new Promise(r => setTimeout(r, 350));
    return page.evaluate((sel) => document.querySelector(sel).textContent, ACTIVE);
}

(async () => {
    const server = await start({ root: PUBLIC_APP_ROOT });
    const browser = await launch();
    try {
        const page = await browser.newPage();
        const errors = attachConsole(page);
        await page.goto(server.url + '/index.html', { waitUntil: 'networkidle0' });

        // "Nautilus Pullover" matches no name rule, so it is a plain pin
        // stack; Kelso Shrugs is one-sided plate-loaded by default.
        const cfg = jessiPreMigrationConfig();
        const firstDay = Object.keys(cfg.days)[0];
        const list = cfg.days[firstDay].exercises || cfg.days[firstDay];
        list.push({
            id: 'custom-nautilus-pullover', name: 'Nautilus Pullover',
            typeId: 'standard', sets: 1, minReps: 6, maxReps: 8, order: list.length,
        });
        await seedPublicApp(page, { exerciseConfig: cfg, schedule: jessiDefaultSchedule() });
        await page.reload({ waitUntil: 'networkidle0' });
        await waitForApp(page);

        const pin = await readCard(page, 'Nautilus Pullover', '200');
        ok(!/Warmup/.test(pin), 'a revealed pin card has no Warmup row');
        ok(!/70%|90%/.test(pin), 'a revealed pin card shows no warmup percentage');

        const plate = await readCard(page, 'Kelso Shrugs', '200');
        contains(plate, 'Warmup 1' + '70%' + '140 lbs', 'a plate card keeps Warmup 1');
        contains(plate, 'Warmup 2' + '90%', 'a plate card keeps Warmup 2');

        // Calculation: only a top set; past the cap it keeps pin + plates.
        const calc = await page.evaluate(() => ({
            plain: gympinCalculatePinStackBreakdown(200, { type: 'pin-stack' }),
            capped: gympinCalculatePinStackBreakdown(250, { type: 'pin-stack', maxPin: 200 }),
        }));
        eq(Object.keys(calc.plain), ['topSet'], 'the pin calculation returns only the top set');
        eq(calc.plain.topSet.totalWeight, 200, 'an uncapped top set is the exact weight');
        eq(calc.plain.topSet.overflow, false, 'an uncapped top set does not overflow');
        eq(Object.keys(calc.capped), ['topSet'], 'a capped calculation returns only the top set');
        eq(calc.capped.topSet.overflow, true, 'a weight past the cap overflows');
        eq(calc.capped.topSet.pinWeight, 200, 'the overflow top set sits at the pin cap');
        ok(calc.capped.topSet.plates && Object.keys(calc.capped.topSet.plates).length > 0,
            'the overflow top set carries the plates to add');

        eq(errors, [], 'no console errors');
        console.log('PASS: pin cards drop their warmups; plate cards keep theirs.');
    } finally {
        await browser.close();
        await server.stop();
    }
})().catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
