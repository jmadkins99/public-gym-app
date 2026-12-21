// The default clock every page starts with: midday Phoenix on the machine's
// current Phoenix date, so a run that crosses midnight (UTC or Phoenix) never
// changes what "today" is. TEST_DEFAULT_NOW overrides it for a one-off check,
// such as running the suite just before midnight. A case that tests the date
// moves it with setNow (web-test-kit's lib/clock.js) before page.goto.
//
// The kit's createBrowser pins the zone and sets TZ for Node; the zone lives
// here so lib/browser.js and these helpers agree on it.

const { setNow, localDate } = require('web-test-kit/lib/clock');

const TIME_ZONE = 'America/Phoenix';   // Phoenix never shifts for daylight saving.
process.env.TZ = TIME_ZONE;

const DEFAULT_NOW_ISO = process.env.TEST_DEFAULT_NOW ||
    (localDate(new Date().toISOString()) + 'T12:00:00-07:00');
const DEFAULT_OFFSET_MS = Date.parse(DEFAULT_NOW_ISO) - Date.now();

// The default clock's "now" in Node, for a case that seeds history relative to
// now: it must agree with the page, so never read Date.now() for that.
const pinnedNow = () => Date.now() + DEFAULT_OFFSET_MS;
const pinnedDate = () => new Date(pinnedNow());

const pinDefaultClock = (page) => setNow(page, new Date(pinnedNow()).toISOString());

module.exports = { TIME_ZONE, pinDefaultClock, pinnedNow, pinnedDate };
