// Fixes the page's clock and time zone, so a case can pick its date instead of
// depending on the day, hour and zone the suite happens to run in.
//
//   await setNow(page, '2026-11-25T20:00:00-07:00');   // before page.goto
//
// The page runs in America/Phoenix (no daylight saving, UTC-7), so the same
// instant is the same local date and hour on every machine, CI included.
// The clock is installed with evaluateOnNewDocument, so it is in place before
// any page script runs and survives reloads. `new Date()` and Date.now()
// read the given instant when setNow is called and then keep ticking with
// real time, so timers and "elapsed" arithmetic still behave; only the
// starting point is pinned.
//
// The pinned clock is one fixed offset from the real clock, shared by every
// document the page loads, so a reload carries on from where the clock was
// rather than going back to the given instant. A clock that restarted on
// each load would put a time stamped after a reload before one stamped
// earlier, which breaks any case that measures across a reload (case 116).
//
// Pin a case that does not test the date at a midday instant: a case that
// reads the machine's clock fails whenever a run crosses local midnight, as
// cases 114 and 116 did in CI at 00:00 UTC (ticket #47).
//
// A copy of gym-tracker's tests/lib/clock.js, except that this suite's
// harness does not set TZ for Node, so the Node-side helpers below work in
// Phoenix explicitly instead of trusting the process's own zone.

const ZONE = 'America/Phoenix';
const ZONE_OFFSET_HOURS = -7;   // Phoenix never shifts for daylight saving.

// Node's own zone too, so the setHours/getDay a case runs on pinnedDate() mean
// the same Phoenix day the page sees, whatever zone the machine is in.
process.env.TZ = ZONE;

// Node and the Chrome it launches read the same machine clock, so an offset
// taken in Node holds in the page.
//
// Installing twice is how a case overrides the default: the launcher installs
// the default clock on every page, and setNow then moves the same clock to its
// own instant instead of stacking a second one on top.
function CLOCK_JS(offsetMs) {
    if (window.__setClockOffset) { window.__setClockOffset(offsetMs); return; }
    const RealDate = Date;
    let offset = offsetMs;
    window.__setClockOffset = (ms) => { offset = ms; };
    const now = () => RealDate.now() + offset;
    function FakeDate(...args) {
        if (!new.target) return new RealDate(now()).toString();
        return args.length === 0 ? new RealDate(Math.floor(now())) : new RealDate(...args);
    }
    FakeDate.prototype = RealDate.prototype;
    FakeDate.now = () => Math.floor(now());
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    Object.setPrototypeOf(FakeDate, RealDate);
    RealDate.prototype.constructor = FakeDate;
    window.Date = FakeDate;
}

async function setNow(page, isoString) {
    const ms = Date.parse(isoString);
    if (Number.isNaN(ms)) throw new Error('setNow: not a date: ' + isoString);
    await page.emulateTimezone(ZONE);
    await page.evaluateOnNewDocument(CLOCK_JS, ms - Date.now());
}

// The default clock every page starts with: midday Phoenix on the machine's
// current Phoenix date, so a run that crosses midnight (UTC or Phoenix) never
// changes what "today" is. TEST_DEFAULT_NOW overrides it for a one-off check,
// such as running the suite just before midnight.
const DEFAULT_NOW_ISO = process.env.TEST_DEFAULT_NOW ||
    (localDate(new Date().toISOString()) + 'T12:00:00-07:00');
const DEFAULT_OFFSET_MS = Date.parse(DEFAULT_NOW_ISO) - Date.now();

async function pinDefaultClock(page) {
    await page.emulateTimezone(ZONE);
    await page.evaluateOnNewDocument(CLOCK_JS, DEFAULT_OFFSET_MS);
}

// The default clock's "now" in Node, for a case that seeds history relative to
// now: it must agree with the page, so never read Date.now() for that.
const pinnedNow = () => Date.now() + DEFAULT_OFFSET_MS;
const pinnedDate = () => new Date(pinnedNow());

// The Phoenix calendar day of a timestamp, as YYYY-MM-DD. After 17:00 Phoenix
// the UTC date is already tomorrow, so never compare iso.slice(0, 10).
function localDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) throw new Error('localDate: not a date: ' + iso);
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(d);
}

// ISO timestamp of Phoenix noon, n calendar days before the instant `now`.
// Noon keeps the stamp well away from a day boundary in either direction.
function daysAgo(now, n) {
    const [y, m, d] = localDate(now).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - n, 12 - ZONE_OFFSET_HOURS)).toISOString();
}

module.exports = { setNow, daysAgo, localDate, pinDefaultClock, pinnedNow, pinnedDate };
