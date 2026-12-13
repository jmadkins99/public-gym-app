// What this test covers
// ----------------------
// (One slice of the old case 159, split so each deck walk runs in its own
// browser: cases 176-178 are one tracking mode each, 179 holds the cable
// stack and advanced-mode checks. This one is one tracking mode: minimalist.)
//
// Spec 52, ticket 56: the revealed weighted card shows the Rep target, for a
// minimalist, a prTracking and a no-mode client alike. Read off the card: the
// large "x N reps" line, the chip, the weight box and the reps control.
//
//   - last 6 on a 6-8 range: reps control 7, "+1 rep" chip, and an untouched
//     LOG records 7 at the same weight
//   - last at the range's max: the weight goes up, reps at the min, "+N lbs"
//     chip and no "+1 rep" chip
//   - a Failed set (5, one below the min): the min with "+1 rep"
//   - no history: the min, no chip
//   - PR increment 0 (typed box): last plus one with a "+1 rep" chip; no
//     history leaves the box empty
//   - Jessi's cable stack at its top, max reached: the max, no chip
//   - a range changed in Settings since last session: a target inside the new
//     range, no chip
//   - the large reps line follows the reps control when it is changed
//
//   - a blank rep range with a positive increment: the typed box holds last
//     plus one and carries the highlight marker
//   - an untouched LOG on that blank-range card records the Rep target (7)
//   - a legacy last-session row with reps -1 leaves the box empty, and an
//     untouched LOG, a typed 0 and a typed 7.5 on a blank-range card all
//     refuse to save (a typed box takes a whole number of 1 or more)
//   - the mode matrix runs on configs without Jessi's stamp; only the cable
//     stack scenario carries it
//
// To verify this is real: make getRepTarget's last-plus-one branch return
// lastReps (the old carry-over default). The +1 rep checks fail. Or drop the
// clamp in it (`const target = clamp(lastReps + 1)` -> `lastReps + 1`): the
// changed-range check reads "x 8 reps" with a +1 rep chip while the select
// shows 9. Or drop the `lastReps + 1 >= 1` guard: the -1 check fills 0. Or
// limit the whole-number check in App.jsx's logExercise to increment 0: the
// blank-range 7.5 and 0 saves go through. A refused save is read as any
// saved entry for the id (logged or not), so a path that persists without
// loggedAt is caught too.

const { run, checkMode } = require('../lib/rep-target');

run('PASS: the card shows the Rep target for a minimalist client', (c) => checkMode(c, 'minimalist', { minimalistPrTracking: true })).catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
