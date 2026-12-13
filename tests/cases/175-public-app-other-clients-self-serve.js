// What this test covers
// ----------------------
// (One slice of the old case 127, split so its reloads run in parallel:
// cases 172-175 together cover Lexi, Grace, Noah, Shawn, Ian and self-serve.
// This one covers the self-serve programs.)
//
// Nothing done for Jessi reaches anyone else. Every other client — Lexi, Grace
// (graciepoo), Noah, Shawn, Ian — is installed through the REAL coach-code
// wizard, then reloaded again and again; self-serve programs are seeded
// directly (this case is the self-serve slice, so none of its programs goes
// through the wizard). Their saved program and weekday map must never change.
//
// Every client except Josh and Jessi runs in local mode, so every local-only
// code path runs on their phones on every load. Two states per client:
//
//   1. As installed today: stamped with `coachPreset`. Three reloads, the
//      legacy one-shot flags cleared before each (a reset or restored backup
//      clears them too, so "the flag happens to be set" is no protection).
//   2. As installed before 27 Aug 2026: the same program with NO stamp, which
//      is what an older Grace, Lexi, Noah or Shawn install holds. Three more
//      reloads, flags cleared.
//
// Plus self-serve wizard programs, which never carry a stamp, named the way
// the old one-shots used to match: one day called "Full Body", Anterior/
// Posterior, Torso/Limbs and Push/Pull/Legs.
//
// Before Jessi's Sep 2026 Full Body switch, state 2 was NOT safe: the local
// one-shots renamed an unstamped Grace's Leg Extensions to Hip Adduction and
// reordered her day, collapsed an unstamped Ian into one day and then rebuilt
// him as Jessi's program, deleted Lateral Raises from a self-serve "Full Body"
// day and collapsed the multi-day self-serve programs. Those one-shots are
// gone (stubs remain), which is what turns this case green. Test 126 is the
// in-memory version of the same matrix; test 64 stays as Ian's original guard.
//
// To verify this test is real: put the old Full Body one-shot back. Restore
// `migrateJessiToFullBody` (last in full at 26220c2^:js/migrations.jessi.js)
// into js/migrations.jessi.js AND call it after `migrateToNamespacedStorage()`
// in App.jsx's local-mode load; the body alone changes nothing.
// The self-serve Full Body row fails (Lateral Raises is deleted and the
// day reordered).

const { run } = require('../lib/other-clients');

run({
    clients: [],
    withSelfServe: true,
    pass: 'PASS: the self-serve programs survive every reload untouched.',
}).catch(err => {
    console.error('FAIL:', err.message);
    if (err.stack) console.error(err.stack);
    process.exit(1);
});
