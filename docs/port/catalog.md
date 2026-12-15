# gym-tracker -> public-gym-app port catalog

Compiled 2026-11-28. Read-only survey; nothing in either repo was changed.

Baseline: public's last port is b6fb3f4 (2026-10-18), which carries gym-tracker
c3d5d69 (deck clock), 487e5b3 (gold PR toast) and the lone-day-pill drop. Public
#1-#4 (Oct 24-29) add its own tests and CI, the per-exercise reps dropdown, and
the README trims. Everything in gym-tracker up to about 2026-10-11 that is general
was mirrored by public's Sep 18 - Oct 11 catch-up commits (c01f42f, 8468c92,
3707a4c, c6fd8f8, bf7ca13, aae33ac, b9af99f, 26220c2, aeac5da, de9498c, 7edb2fa,
e1e80cd), with two exceptions found in the spot-check: F1 (ac388a0) and F19
(88d3d31).

Categories: (a) general app feature or fix, (b) Josh's own program data or his
gym's machines, (c) personal-only weight page, (d) test suite, runner or CI,
(e) docs only.

Key public-side facts the notes below rely on:

- Public stores each exercise on `exercisesByDay[day]` (from the wizard, a
  template in clients.js, or `JESSI_PROGRAM` in migrations.jessi.js), with
  `name`, `sets`, `minReps`, `maxReps`, `loadType` and `increment`.
  gym-tracker instead seeds a fixed roster in config.js keyed by id, versioned
  by `EXERCISE_CONFIG_VERSION`, with user-owned fields kept by
  `migrateExerciseConfig`.
- Public's Jessi revision rebuild (migrations.jessi.js ~l.204) spreads the
  existing exercise (`{ ...have }`), so new user-owned fields such as `enabled`
  or `hint` survive it. Its program-table seeding uses truthy checks
  (`...(m.increment ? { increment } : {})`, l.141 and l.270), which would drop
  an increment of 0 written into the table.
- Public's PR engine is `getMinimalistPR` and `getPRTrackingRecommendation`,
  with `prTracking` and `minimalistPrTracking` client flags. gym-tracker's is
  `getSimplePR` and `getStagnationWarning`. Ports of PR-step features have to be
  re-plumbed, not copied.
- Public picks the day from a weekday map (`gymScheduleConfig`), with day
  pills on the deck when there are two or more days. Jessi is on one Full Body
  day, and Ian is on a two-day Anterior/Posterior weekday map. A client can log
  two different days on the same date, because sessions are keyed by date plus
  day.
- Public's `isFailedSet` reads a `repsFloor` stamp (public #2). gym-tracker's
  stamps `repMin`/`repMax`, plus `noRange` for typed reps.

---

## App features and fixes

### F1 - Safari saved-zoom correction
- **Commits:** gym-tracker ac388a0 (2026-09-23)
- **What it does:** A page zoom that Safari saved for the site multiplies with
  the 0.75 viewport scale, so the phone opened at 0.56 every morning. A script
  under the viewport tag measures the real scale and corrects `initial-scale`,
  so the result is 0.75 whatever Safari saved.
- **Status in public:** missing. Public has the 0.75 tag (b9af99f) and a
  comment telling users to reset Safari to 100%, but not the correcting
  script.
- **Category:** (a)
- **Porting notes:** index.html only, about 30 lines. It is touch-devices only,
  with no data impact. Clients who once saved a 75% zoom are exactly the users
  it helps.
- **Size:** S

### F2 - Per-exercise rep range
- **Commits:** gym-tracker 65e5355 (#4)
- **What it does:** Settings lets each exercise set its own min and max reps.
  The reps dropdown runs from min-1 to max, and past sets are judged by the
  range they were logged under.
- **Status in public:** already there, in public's own shape. Public's
  Settings form has always had Sets, Min reps and Max reps, and public #2 built
  the dropdown from them and stamps `repsFloor`.
- **Category:** (a)
- **Porting notes:** none.
- **Size:** -

### F3 - Enabled switch per exercise
- **Commits:** gym-tracker e3dd92a (#12)
- **What it does:** A switch in the exercise's Settings form takes it off the
  workout: it leaves the deck, the "X of N" count and new sessions. It keeps
  its row (dimmed), its order and its history. History still shows it where
  it was logged.
- **Status in public:** missing.
- **Category:** (a)
- **Porting notes:**
  - Files: SettingsModal.jsx (per-day lists), App.jsx (`getCurrentExercises`,
    `restoreOpenCard` counting enabled cards only), WeeklyView.jsx (hide
    unlogged disabled rows), utils.js (`hasLoggedData` shared).
  - `enabled` absent means on, so Jessi's and Ian's data need no migration.
  - The Jessi revision rebuild keeps the field through its `...have` spread.
  - Check SetupWizard re-runs and template rebuilds keep the field.
  - DayBreakdownModal's "X / N" must count enabled cards too.
- **Size:** M

### F4 - Per-exercise hint on the open card
- **Commits:** gym-tracker 977ece7 (#13)
- **What it does:** A one-line Hint field (60 characters) in the exercise's
  Settings form, shown in small grey text under the name on the open card
  only, and hidden while the keyboard is up.
- **Status in public:** missing. Public's `card-hint` is the swipe-up arrow,
  which is unrelated.
- **Category:** (a)
- **Porting notes:** SettingsModal.jsx, ExerciseCard.jsx, css. Blank saves as
  no field, so there is no data impact. Useful for coaches: a coach could seed
  hints in clients.js templates.
- **Size:** S

### F5 - One-row edit view in Manage Exercises
- **Commits:** gym-tracker 977ece7 (part of #13); 3d68570 (hides the day
  heading while editing); cf55d94 (the name shrinks, and the arrows and Edit
  wrap under a long name)
- **What it does:** While an exercise is being edited, it is the only row in
  the list, pinned to the top. On iOS a long list scrolled the focused field
  above the screen's top edge, so it could not be pasted into.
- **Status in public:** missing. Public renders the edit form inline in the
  full per-day list.
- **Category:** (a), an iOS fix
- **Porting notes:** SettingsModal.jsx only. It is a natural first step for
  F10, which needs a standalone one-exercise form anyway.
- **Size:** S

### F6 - Over-long set counts as 5:00, and breaks leave Time at the Gym
- **Commits:** gym-tracker 8a2d428 (#14)
- **What it does:** A movement over 30 minutes used to read NA, and as the
  first movement it dropped out of the total. It now counts as a 5:00
  placeholder marked with an asterisk. The session total adds, for each later
  movement, only the span back to the previous LOG, and a span over 30 minutes
  counts as a break, so a two-hour break no longer inflates the total.
- **Status in public:** missing. Public's `getSessionTiming` in utils.js is the
  old version with `MAX_EXERCISE_SECONDS` meaning NA.
- **Category:** (a)
- **Porting notes:**
  - Files: utils.js `getSessionTiming`, plus the asterisk in TimeDetailsModal
    and the deck clock.
  - Derived only, never stored. Existing clients' past session totals will read
    differently, usually shorter, once deployed.
- **Size:** S

### F7 - PR increment of 0 ("never bump"), with no plateau banner at 0
- **Commits:** gym-tracker b8f62e4 (#16), a9006ba (#17)
- **What it does:** 0 joins the PR increment dropdown. An exercise at 0 is
  held at its weight, its reps carry over, and it gets no "+N lbs" tag and no
  "Plateau detected" banner.
- **Status in public:** missing. `PR_INCREMENT_OPTIONS = [1.25, 2.5, 5, 10]`
  in plateConfig.js.
- **Category:** (a)
- **Porting notes:**
  - Files: plateConfig.js (options list, `resolveIncrement` already uses
    `includes`), SettingsModal.jsx (hint text).
  - Plateau logic: gym-tracker guards `getStagnationWarning` at the call site
    in ExerciseCard. Public needs the same guard on `getMinimalistStagnation`
    and on the `prTracking` recommendations (plateau buster, Strength Gains),
    which are separate code paths in public.
  - The Jessi table seeding drops a 0 (truthy check). That matters only if a 0
    is put in `JESSI_PROGRAM`.
- **Size:** S-M (M because of public's two PR engines)

### F8 - Type reps in directly at a PR increment of 0
- **Commits:** gym-tracker e83f967 (#33); test fixes e3ee8a8 (#49)
- **What it does:** At increment 0 the exercise has no rep range. The card and
  History's edit show a whole-number box (pre-filled with last session's
  reps) instead of the Reps dropdown. Sets are stamped `noRange`, so they are
  never failed sets, and Min/Max reps hide in Settings while 0 is chosen.
- **Status in public:** missing. Public already has a typed box for
  bodyweight, and a free-typing fallback when a range is blank, but nothing
  tied to increment 0.
- **Category:** (a)
- **Porting notes:**
  - Depends on F7. Files: ExerciseCard.jsx, EditWorkoutModal.jsx,
    SettingsModal.jsx, plateauLogic.js, plateConfig.js.
  - Stamp: map gym-tracker's `noRange` onto public's `repsFloor` (for example
    `repsFloor: null`, or a `noRange` flag that `isFailedSet` reads).
  - Interacts with public #2's fallback order (exercise range, then
    `repsDropdown`, then free typing) and with Ian's `repsDropdown: {5, 8}`
    client flag.
  - Must survive Export then Import.
- **Size:** M

### F9 - PR increment of 4
- **Commits:** gym-tracker b3b4dc6 (#32)
- **What it does:** Adds 4 to the dropdown. It doubles to 8 on a two-sided
  plate machine.
- **Status in public:** missing.
- **Category:** (a). It was asked for because of Josh's gym, but it is a
  generic step.
- **Porting notes:** a one-line change to `PR_INCREMENT_OPTIONS`. Public's
  `getWeightIncrement` already doubles via `(base / 2) % 1.25`, so 4 becomes 8
  for free. The Settings hint text needs updating.
- **Size:** S

### F10 - Swipe down on a card to edit that exercise
- **Commits:** gym-tracker a6ac0f8 (#18)
- **What it does:** A downward swipe on any card opens that exercise's Settings
  form over the deck. Swiping up or tapping outside saves, and Cancel
  discards. An open card stays open, with its clock running, and the form shows
  a live "on this exercise" clock.
- **Status in public:** missing.
- **Category:** (a)
- **Porting notes:**
  - Files: SwipeDeck.jsx (gesture), SettingsModal.jsx (`editOnly` mode), App.jsx
    (`quickEditId`), css.
  - Public's form is per day (`updateExerciseName(day, id, name, fields)`), so
    the deck must pass the day.
  - Must not fight the day-pill row or Ian's two-day pills.
  - No data impact. Easier after F5.
- **Size:** M

### F11 - Text labels instead of emoji
- **Commits:** gym-tracker cf55d94 (#34, the text half)
- **What it does:** Every emoji in visible text is gone. "Logged" replaces
  "✓ Logged", "Dismiss" replaces ✕, and the Settings buttons are plain words
  (Export Data, Import Data, Reset All Data, Manage Exercises, Sign in). A
  shared `.text-btn` style has 44px+ tap targets, and Manage Exercises rows
  wrap a long name.
- **Status in public:** missing. About 30 emoji are in UI code: ⚙️ header, ☁️
  sign-in, ✕, "✓ Logged" (x5), ✏️ Manage Day N and Edit, 💾 📤 🗑️ in Settings,
  📊 and ⏱️ in WeeklyView, 💾 in BackupReminderModal, and many in SetupWizard
  (💪 📅 🏋️ ✏️ 📈 🔑 🎉).
- **Category:** (a)
- **Porting notes:** touches public-only screens (SetupWizard,
  BackupReminderModal), so Josh must decide whether the no-emoji rule covers
  the wizard. Case 151 (the no-emoji scan) would need a public equivalent.
- **Size:** M

### F12 - PR pill with an SVG flame
- **Commits:** gym-tracker cf55d94 (#34, the flame half)
- **What it does:** One `PRPill` component shows a gold SVG flame plus "PR"
  for a single PR, or "x N" for a streak. It has an accessible label, and it
  is used on the card, the logged card, History and Day Breakdown.
- **Status in public:** missing. Public's badge is text from
  `prBadgeText` ("🔥 PR" or "🔥 N") and a `.streak-badge` "🔥 {n}".
- **Category:** (a)
- **Porting notes:** new PRPill.jsx and index.html script tag. Replace
  `prBadgeText` uses in ExerciseCard, WeeklyView and DayBreakdownModal. No
  data impact. It naturally ships with F11.
- **Size:** S-M

### F13 - Accent-coloured SVG Settings gear
- **Commits:** gym-tracker 290eb52 (#41)
- **What it does:** The header's Settings button is an outline SVG gear
  stroked in the daily accent (`--accent-hi`), with `aria-label="Settings"`.
  `GearIcon` is reused by History's Edit (F14).
- **Status in public:** partly there. The header button is a ⚙️ emoji, not
  accent-coloured.
- **Category:** (a)
- **Porting notes:** new SettingsButton.jsx, a css rule, and App.jsx l.1394.
  Skip the weight-page half.
- **Size:** S

### F14 - History as a swipe deck of History cards
- **Commits:** gym-tracker 2326ca4 (#60)
- **What it does:** History becomes one swipeable card per calendar date, from
  the first session through today. A rest day reads "No workout", and the
  footer has 1-day arrows and 7-day jumps. Each card shows per-exercise times
  and the total at the gym, counting live while today is unsubmitted. The Time
  button and modal are gone, and Edit is the gear. The rail and gesture code
  moves out of SwipeDeck into a shared SwipeRail.
- **Status in public:** missing. Public has WeeklyView.jsx (week list,
  Prev/Next week, ⏱️ opens TimeDetailsModal, ✏️ edit).
- **Category:** (a)
- **Porting notes:**
  - Files: new HistoryDeck.jsx, SwipeRail.jsx and TimingDetails.jsx; remove
    WeeklyView.jsx and TimeDetailsModal.jsx; big SwipeDeck.jsx refactor; App.jsx
    and css.
  - **Conflict: one session per date.** HistoryDeck maps date to a single
    session (the last one wins in a Map). Public allows two different days on
    one date (key = date + day), so a client who logs Day 1 and Day 2 on one
    date would lose one card. A port needs several sessions per card, or a
    stacked card.
  - It drops public's "Week N (Current)" week browsing (the `week` field stays
    in data).
  - Public's SwipeDeck has day pills and the deck clock (b6fb3f4), which the
    refactor must keep.
  - `allExercises` for a card comes from the session's day roster, which must
    map to public's numbered days and `getWorkoutDayLabel`.
  - No stored-data change.
- **Size:** L

### F15 - History opens on the newest session
- **Commits:** gym-tracker 659ebda (#64)
- **What it does:** History opens on the newest session dated on or before
  today, not on today (which is often a rest day). It ignores future-dated and
  undated sessions.
- **Status in public:** missing. WeeklyView opens on the current week.
- **Category:** (a)
- **Porting notes:** written for F14. Without F14 the analogue is "open on the
  week of the newest session", which is a small App.jsx change. Pick per
  F14's answer.
- **Size:** S

### F16 - First sign-in import groups by calendar day
- **Commits:** gym-tracker 1b9ec76 (#74, the app part)
- **What it does:** On first sign-in, local sessions are uploaded for the days
  the cloud lacks. The day was taken from the UTC date, so an 18:00 Phoenix
  workout could be merged with the next morning's and skipped. It now
  compares calendar days.
- **Status in public:** done in public PR #6 (ticket #5). Public keys each
  session by calendar day and Day (two Days can share a date), falls back to
  `workoutDayNumber` for the oldest rows and to the raw text for a date that
  won't parse, and skips a local row whose entryId is already a cloud doc.
  Case 135 covers it.
- **Category:** (a), a data-loss bug
- **Porting notes:**
  - storageRepo.js only: `dayOf` becomes `new Date(w.date).toDateString()`, with a
    separate `labelOf` for the entryId.
  - Public sessions are keyed by date plus day, so check whether its import
    should group by calendar day plus day number. Otherwise a client's two
    sessions on one date collapse; this may already be a latent issue.
  - Affects only a client's first sign-in, so there is no migration.
- **Size:** S

### F17 - Day Breakdown counts the submitted day
- **Commits:** gym-tracker fef9dde (#25)
- **What it does:** After Submit Day switched to the other day (v28), the Day
  Breakdown read the next day's roster ("0 / 11"). It now reads the session's
  own day.
- **Status in public:** not needed now. Public doesn't switch day on submit,
  and DayBreakdownModal uses `currentDay`. It becomes needed if F22's
  switch-on-submit is ported.
- **Category:** (a), conditional
- **Porting notes:** DayBreakdownModal.jsx plus a `getDayExercises(day)` helper.
- **Size:** S

### F18 - Re-choose the day when an overnight tab returns, and lock to another device's day
- **Commits:** gym-tracker 3d68570 (#24, general parts)
- **What it does:**
  - A tab left open overnight re-chooses the day when it returns to the
    foreground.
  - If another synced device already logged today on the other day, this
    device follows it.
  - Switching the day forgets the open card, so a reload can't pull you back.
- **Status in public:** missing. Public picks the day only in
  `useEffect([schedule])` at load (App.jsx ~l.461). A tab left open overnight
  stays on yesterday's weekday-map day.
- **Category:** (a), extracted from a (b)-heavy commit
- **Porting notes:** App.jsx. It must be re-expressed for the weekday map, not
  for alternation. It matters for Ian (two days), and for Jessi it only
  matters at the date change. No data impact.
- **Size:** S-M

---

## Josh's program data and gym-specific features

### F19 - Gympin as a per-exercise setting (now shelved)
- **Commits:** gym-tracker 88d3d31 (2026-09-26), shelved by 2a2d07f (#22,
  `GYMPIN_ENABLED = false`)
- **What it does:** A pin-loaded exercise could carry a stack ceiling
  (`gympin`, `stackMax`) set in Settings, with plates past it. It is now
  hidden in gym-tracker.
- **Status in public:** missing, and deliberately so. Public removed every cap
  in Aug 2026 (plateConfig.js comments). The calculator still honours a
  `maxPin`.
- **Category:** (b)/(a)
- **Porting notes:** recommend skip, since it is shelved upstream.
- **Size:** M

### F20 - Dutch gym cable stack PR adjustment
- **Commits:** gym-tracker 2a2d07f (#22)
- **What it does:** A per-exercise switch (pin-loaded only) rounds a PR
  suggestion up to a weight that one specific stack (6, 10 ... 82 lb plus two
  1.25s) can make, capped at 84.5, with no bump or plateau banner at the cap.
- **Status in public:** missing.
- **Category:** (b). The constants are Josh's work-gym stack, though the
  mechanism is a generic switch.
- **Porting notes:** plateConfig.js, plateauLogic.js (`getMinimalistPR`), and
  SettingsModal.jsx. A port should probably make the stack configurable (min,
  step, max, microplates) rather than hardcoded. Worth it only if a client
  trains on such a stack.
- **Size:** M (L if made configurable)

### F21 - Program revisions v25-v28 and the Sep-Oct reorders and caps
- **Commits:** gym-tracker 6cfaa25 (#10, v25 new ids, no starting weights),
  6c004c3 (#11, v26), 913574f (#20, v27), the roster half of 3d68570 (#24,
  v28); and the Sep-Oct commits 42f1e42, 74bfbea, b6cb0e0, 5b3e63c, 28a14c5,
  14444f6, 6ffcd89, 938193a, 6a07f4a, 7bbb53e, 603df59, 73613a6
- **What it does:** Josh's exercise list, ids, names, order, load types, caps
  and weekday map.
- **Status in public:** n/a. Jessi's program had its own equivalents where
  Josh wanted them (aae33ac, bf7ca13, 26220c2, aeac5da, 7edb2fa, e1e80cd).
  Commit messages for v25 onward say "Jessi's program is not touched".
- **Category:** (b)
- **Porting notes:** port only as a Jessi or Ian revision if Josh wants their
  programs to track his. Any such change runs through migrations.jessi.js
  revisions, or Ian's clients.js preset (Ian must not get Jessi's revision
  stamp).
- **Size:** -

### F22 - v28 alternating-day mechanics
- **Commits:** gym-tracker 3d68570 (#24)
- **What it does:**
  - The active day is the opposite of the latest Anterior/Posterior session.
  - Anything unsubmitted logged today locks the day; Submit Day unlocks it and
    moves to the other day.
  - A Settings > Day toggle sets a pick that lasts until midnight
    (`todayOnlyStorage`).
  - The deck has no day pills.
- **Status in public:** missing. Public uses a weekday map and day pills.
- **Category:** (b). It assumes exactly two alternating days (Anterior and
  Posterior) and the "opposite day" rule.
- **Porting notes:**
  - Conflicts with public's schedule model and the SetupWizard day picker.
  - Generalisable pieces: `todayOnlyStorage`, which public's
    `exerciseStartTimes` could use, and the lock (see F18).
  - A "next day in rotation" mode for N-day programs would be new design, not a
    port.
- **Size:** L

---

## Personal-only weight page

### F23 - Weight page work
- **Commits:** ae2977c (#15, cut-plan restart: Monday picker, gap fill,
  plan-only ledger), 8ed6fb4, e09c131, 952b64b, b49c2bf, 8c4f983, dd5f30a,
  d20cff5, e1f3928, 674f647, 497cc82, 0116632, 02710a1, 1387385, e2f7f59,
  3b1124f, 2a96aea, 1c6bb61, fd26b70, 3733d7d, be80889, 7533908, a334a21,
  36adb66, 1d0f18e; plus the weight halves of cf55d94 and 290eb52
- **What it does:** Josh's weight check-in and cut-plan page.
- **Status in public:** n/a.
- **Category:** (c)
- **Porting notes:** do not port.
- **Size:** -

---

## Test suite, runner and CI

Public's tests/run.sh was the copy from about Oct 24, which predated
gym-tracker #19, with a changed-files case selection that
gym-tracker retired in #47. Public now runs on web-test-kit's runner, which
brings T1 and T4 (web-test-kit ticket 08).

### T1 - Per-case timeout and one retry
- **Commits:** gym-tracker 0123fd5 (#19)
- **What it does:** `TEST_CASE_TIMEOUT` (120 s) kills a hung case and its
  Chrome. Failed cases rerun once alone, and a pass on retry prints as
  PASS (retry).
- **Status in public:** missing.
- **Category:** (d)
- **Porting notes:** run.sh and the tests README. It is superseded in shape by
  T4's FLAKY reporting, so port T4 instead if T4 is wanted.
- **Size:** S

### T2 - CI hardening
- **Commits:** gym-tracker e6aa356 (#21, top-level `permissions: contents:
  read`), 17d2635 (#26, separate build and deploy jobs, after kanban#46's
  Pages artifact race)
- **What it does:** A read-only token by default, and Pages deploys from its
  own job after a separate build job.
- **Status in public:** missing. Public's tests.yml has no top-level
  permissions and a single deploy job that uploads and deploys.
- **Category:** (d)
- **Porting notes:** tests.yml only.
- **Size:** S

### T3 - Test guardrails
- **Commits:** gym-tracker c250894 (#36: cache-bust check, no-sync-waits
  ratchet, America/Phoenix TZ pin, `setNow()`, `tap()`, a `guardrails` CI job)
  and 1b9ec76 (#74: check-utc-days.sh, check-shellcheck.sh,
  check-guardrails.sh self-test, History-selector and setViewport ratchets)
- **What it does:** CI fails on a changed asset without a new `?v=`, on new
  DOM clicks or fixed sleeps in cases, and on UTC-date slicing. The suite runs
  in Phoenix time.
- **Status in public:** missing. Public has `waitFor`, but no `tap`,
  `setNow`, TZ pin or guardrail job.
- **Category:** (d)
- **Porting notes:**
  - The cache-bust check is valuable for public (clients on stale caches).
  - The UTC-day check would flag public storageRepo.js l.224 (F16) plus
    entryId and backup-name lines that need `utc-ok` markers.
  - The History-selector ratchet assumes HistoryDeck helpers (F14).
- **Size:** M-L

### T4 - Faster runner
- **Commits:** gym-tracker 4f03807 (#47), the runner half of 1b9ec76 (#74)
- **What it does:**
  - One Chrome per job slot, with a fresh context per case.
  - `tests/.last-run/` logs and a summary.
  - FLAKY reporting.
  - A guard on empty or unknown `TEST_CASES`.
  - A machine-wide test lock shared with kanban.
  - Retires the changed-files case selection.
  - Adds check-runner.sh, a runner self-test, and later strict `TEST_SHARD`
    and `TEST_JOBS` parsing, generation-based takeover claims and
    `TEST_LOCK_TMP`.
- **Status in public:** missing.
- **Category:** (d)
- **Porting notes:**
  - Copy run.sh, check-runner.sh, lib/browser.js and the tests README section.
  - The lock currently covers gym-tracker and kanban only, so a public run can
    overlap a gym-tracker run on the same machine. Copying the runner closes
    that.
- **Size:** L (mostly copy)

### T5 - Case migration to `tap()` and `waitFor()`, plus shared helpers
- **Commits:** gym-tracker 60ca009 (#39), 08dd774 (#40), 53de5d3 (#54),
  88ed437 (#55), c3f0521 (#58), 1f108fc (#59), c1f36cc (#61, tests/lib);
  test-clock helpers `daysAgo` and `localDate`, `readHistoryCard` and
  `resizeTo` (#74); e3ee8a8 (#49, a fix to gym-tracker cases 148/149)
- **What it does:** Every case uses real hit-tested taps and labelled waits
  instead of DOM clicks and sleeps.
- **Status in public:** missing. These are gym-tracker's own cases, and
  public's 37 cases would need their own migration.
- **Category:** (d)
- **Porting notes:** do it only after T3 and T4. `readHistoryCard` depends on
  F14. Public already has `tests/lib/clock.js` (PR #6) with the same
  `setNow`, `daysAgo` and `localDate`, but public's runner doesn't set TZ
  for Node, so its `setNow` also calls `page.emulateTimezone` and its date
  helpers work in Phoenix through Intl. Keep both until T1 sets TZ in
  run.sh; copying gym-tracker's file over it first breaks case 135.
- **Public-only helpers to add (from the #8 retro):** case 136 copied these
  for lack of shared ones. Add to `tests/lib/`: a seed that leaves
  `gymSetupCompleted` unset (`seedPublicApp` always sets it); an Import
  helper that feeds a backup object to Settings' file input through
  `DataTransfer`; `readHistoryRows` (today local to case 91, copied into
  136); and a screenshot helper that seeds state, opens a view and shoots
  it at phone (390x844) and desktop (1280x800) sizes for the AGENTS.md
  Screenshot check.
- **Size:** L

### T6 - Agent files out of .gitignore
- **Commits:** gym-tracker 264ee91 (#23), 4f03807 (#47, removes the root
  .gitignore)
- **What it does:** Agent files are ignored through .git/info/exclude, per the
  root AGENTS.md.
- **Status in public:** missing. Public's .gitignore still lists CLAUDE.md
  and .claude/.
- **Category:** (d)/(e)
- **Porting notes:** delete public's .gitignore and check .git/info/exclude
  covers those files.
- **Size:** S

### Already there (d)
- **Commits:** gym-tracker aca7da9 (#2), a969790 (#3), 9a62e35 (#5), eb6cceb
  (#6)
- **Status in public:** public #1 has them (branch-push tests, four shards, a
  `test` gate, deploy after merge, no pre-push hook).
- **Not applicable:** fe2e3bc (#7), which only drops public cases from
  gym-tracker.

---

## Docs

### D1 - README trims
- **Commits:** gym-tracker 0200453 (#8), 93ea3ee (#9)
- **Status in public:** already there (public #3, #4).
- **Category:** (e)

The tests README changes ride with T1-T5. GLOSSARY.md is an agent file that is
never committed, and public has none. That is not a port item, though one
could be written for public's own vocabulary (Client, Coach code, Preset,
Revision, workout day number).

---

## Structural differences (not from a single commit)

| Public has | gym-tracker has | Origin |
|---|---|---|
| WeeklyView.jsx (History by Week, ⏱️ and ✏️ buttons) | HistoryDeck.jsx | gym-tracker #60 (F14), #64 (F15) |
| TimeDetailsModal.jsx | TimingDetails.jsx (timing list in Day Breakdown), times on History cards | gym-tracker #60 (F14) |
| SwipeDeck.jsx with gesture code inline and day pills | SwipeDeck.jsx + SwipeRail.jsx (`useSwipeRail`), no day pills | #60 (rail split); #24 (pills gone, F22) |
| `prBadgeText` "🔥 N" and `.streak-badge` | PRPill.jsx (SVG flame) | #34 (F12) |
| ⚙️ emoji header button | SettingsButton.jsx (`SettingsButton`, `GearIcon`) | #41 (F13), reused in #60 |
| BackupReminderModal.jsx | none | gym-tracker removed it on purpose in 40435e5 (2026-08-30, at Josh's request). Public kept it for clients, which still looks right |
| SetupWizard.jsx, clients.js (coach codes, presets), migrations.jessi.js (Jessi revisions) | fixed roster in config.js (`EXERCISE_CONFIG_VERSION` 28, `PROGRAM_DAYS`) | long-standing public-only design |
| plateConfig.js (load type and increment guessed from the name, editable) | config.js `resolveLoadType`, `resolveIncrement`, `resolveGympin`, `resolveCableStack`, keyed by id | different exercise model; F7, F9, F19, F20 land here |
| plateauLogic.js: `getMinimalistPR`, `getPRTrackingRecommendation`, `prTracking` flags, `setPRRepFloor` | plateauLogic.js: `getSimplePR`, `getStagnationWarning`, Stairmaster, assault bike and bodyweight helpers | different PR engines; affects F7, F8, F20 |
| weekday-map day choice (`gymScheduleConfig`), `currentDay` numbers | `activeDayType` ids with alternation, `todayOnlyStorage`, day lock | #24 (F18, F22) |
| `repsFloor` stamp | `repMin`/`repMax`/`noRange` stamps | public #2 vs gym-tracker #4 and #33 |
| none | weight/, js/weight/, js/components/weight/ | personal (F23) |
| tests: changed-files selection, 6 jobs, no lock, no guardrails | tests: lock, .last-run, FLAKY, guardrails, 8 jobs, per-slot Chrome | T1-T5 |

## Changes in public that gym-tracker lacks
- **The reps dropdown fallback chain** (public #2: exercise range, then the
  client's `repsDropdown`, then free typing) and the `repsFloor` stamp. Both
  are equivalent to gym-tracker #4 and are not needed there.
- **The one-shot load-type reset for Jessi** (e1e80cd) and every Jessi or Ian
  revision. These are public-only.
- **BackupReminderModal**, which gym-tracker dropped on purpose.
- **The multi-day day pills and the SetupWizard**, which are public-only.
- **Nothing found that gym-tracker should take back.**
