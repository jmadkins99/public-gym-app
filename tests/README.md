# Tests

Integration tests for `public-gym-app`. They drive the app in a headless
Chrome browser, seed realistic state, and verify what the user actually sees.

These cases lived in the sibling `gym-tracker` repo until Oct 2026, where one
suite covered both apps. They moved here so a change and its test land in one
PR, and so this repo's CI needs nothing else checked out. The files kept their
names and numbers (`02-public-app-…`), so the gaps in the numbering are
gym-tracker's cases.

## Run the tests

```bash
cd tests
bash run.sh                # everything
bash run.sh 175            # just case 175
bash run.sh 175 jessi      # every case whose name contains 175 or jessi
TEST_JOBS=1 bash run.sh 15 # one at a time
TEST_SHARD=2/4 bash run.sh # every 4th case from the 2nd: one of CI's four
```

**Where the runner comes from.** The runner, the machine-wide test lock, the
runner self-test and the shared helpers come from
[`web-test-kit`](https://github.com/jmadkins99/web-test-kit), pinned in
`tests/package.json`. Never edit them under `node_modules`: fix them in the
kit repo, tag a release and bump the pin here, as
`workflow/docs/web-apps/changing-the-test-kit.md` says. `run.sh` here is a thin
script that starts the kit's runner (and reinstalls the kit when the installed
version is not the pinned tag), and `test-kit.config.sh` holds this app's
settings (lock name, 6 jobs, `America/Phoenix`). The kit's README documents
the config file, the lock convention and the runner. Its CI runs the runner
self-test, so this repo's CI does not.

Cases run **6 at a time**, one per job slot, and each slot keeps one Chrome
for the whole run; a case works in a fresh browser context of its own. A case
that runs longer than 120 seconds (`TEST_CASE_TIMEOUT=n`) is killed. After the
parallel pass every failed case runs once more, alone; a case that passes only
on retry is reported **FLAKY** (the run still passes), and only a case that
fails twice fails it. Look into a FLAKY case rather than ignoring it. Shards
are dealt round-robin: shard i of n takes every nth case starting at the i-th.
Results are reported in filename order however they finish, and each case's
output is buffered and printed whole, so a failure's diagnostics never
interleave with another case's.

Each argument is a substring match on the case name, and several
(`bash run.sh 111 136`) run every case any of them matches, each once. A
filtered run names its filters in its header and footer, so it can't be
mistaken for a full one.

**Machine-wide lock.** Only one run at a time on the machine, across every web
app that uses the kit: a run that finds the lock held says who holds it and
waits. The kit's README has the convention.

**Last-run folder.** Every run that gets past the settings checks replaces
`tests/.last-run/` (git-ignored) at its start, with one `<case>.log` per case
run and a `summary.txt`. Read a failure with `cat .last-run/<case>.log`, never
by rerunning, and never pipe a run through `tail` or `head`: redirect it to a
file instead.

A full local `bash run.sh` is optional, since the CI shards run the full
suite and are the gate before merge.

First run installs the dependencies into `tests/node_modules`.

Fresh checkout or worktree: `npm install --no-package-lock` in `tests/`. The
lockfile is ignored, so `npm ci` fails there.

**Waiting.** Cases wait for conditions, not clocks — `waitForApp`,
`waitForStorageKey` and `waitFor` (the kit's, re-exported by `lib/browser.js`). When you add a case,
wait for the thing you actually need and give `waitFor` a label, because that
label is the entire error message when it times out.

### Requirements

- **Chrome or Chromium.** `puppeteer-core` never downloads a browser of its
  own. web-test-kit's launcher checks the usual system paths plus Playwright's
  cache at `/opt/pw-browsers/chromium`; set `CHROME_PATH` if yours is elsewhere.
- **No network at run time.** React, ReactDOM and `@babel/standalone` come
  from `tests/node_modules` — see below.

### Why tests/node_modules holds React

The app loads React and Babel from `unpkg.com` in plain `<script>` tags.
That is fine on a phone, but it makes the suite depend on a third-party CDN, and sandboxed CI containers often
block that egress — every browser case then dies at `waitForApp` with nothing
but a selector timeout to explain it. `lib/cdn.js` intercepts those requests
and answers them from `node_modules`. `index.html` keeps its CDN tags, so
production is untouched and the suite is hermetic.

The versions in `package.json` must track what `index.html` asks for. `react`
is pinned to `^18` because React 19 dropped the UMD builds entirely;
`@babel/standalone` to `^7` because it has since moved to 8.x while
`index.html` still requests 7.

## Screenshots for a Screenshot check

`tools/screens.js` seeds a client state, walks a list of screens and writes
a PNG of each at phone (390x844, DPR 2) and desktop (1280x900) sizes:

```bash
node tests/tools/screens.js <out-dir> tests/tools/screens.example.js
```

The second argument is a screens module (see `tools/screens.example.js`, a
seeded client's deck and History): it exports a function that receives the
lib helpers (`workoutEntry`, `deck`, `pause`) and returns `seed` (what
`seedPublicApp` takes) and `screens` (a `name` and an optional
`run(page, helpers)` each).
Copy the example outside the repo, change the seed and the steps, and point
the script at it. The script prints each image path. It starts its own server
on a free port and stops it and Chrome even when a step fails, and it only
ever touches the `gym-local:` namespace (a seed with another `ns` is refused). It is not a case: `run.sh` only
reads `cases/`.

## Deliberate break check

`tools/break-check.js` runs a case header's "To verify this test is real"
check for you: it breaks one app file, runs the one case that should catch
it, and puts the file back.

```bash
node tests/tools/break-check.js js/migrations.jessi.js 'JESSI_SPLIT_REVISION = 20;' 'JESSI_SPLIT_REVISION = 19;' 125-
```

The text to find is matched literally and must appear in the file exactly
once, and the case pattern (a substring of the case name, as with `run.sh`)
must match exactly one case; otherwise it refuses and changes nothing. It
runs the case unbroken first and refuses unless it passes, since a case that
already fails proves nothing. It exits 0 only when the case then fails with
the break, and prints that failure. If the case
passes it exits 1 and says the break was not caught. The file always gets its
exact original bytes back, after Ctrl+C too. A hard kill leaves
`<file>.break-check-backup.json` beside it, which the next run on that file
restores from. Its header documents the rest, including line endings.

## CI

`.github/workflows/tests.yml` runs the full suite on every branch push that is not docs-only (below), split
four ways with `TEST_SHARD` by web-test-kit's shared workflow (`kit` job,
pinned to the same tag as the package), and the "protect main" ruleset will
not merge a PR until its `kit / test` check is green on a branch that is up to date with `main`. That
is the gate; there is no pre-push hook. The merge push to `main` skips the
shards (it is exactly the tested code) and deploys Pages.

**Docs-only pushes skip the suite.** The `kit` job passes `docs-paths: '*.md docs/*'`,
so a branch whose every change from its base is a modified, existing file that
is a `*.md` file (at any depth) or under `docs/` skips the shards, and
`kit / test` still passes. An added, deleted or renamed file always runs the
suite, since a case may check that it is absent. No case reads a doc, so none
is lost; a case that starts to read one must narrow `docs-paths`. The `?v=`
check still runs, and the "Run workflow" button always runs the suite.

### The `?v=` cache-bust checks

Every local URL in `index.html` carries the same `?v=` integer, and a branch
that ships a file under `js/` or `css/` raises it, or clients keep a cached
copy. web-test-kit's `cache-bust.sh` enforces both, and its own self-test
covers the parser:

- **The `?v= bump` job in CI** (inside `kit`) runs `bash node_modules/web-test-kit/cache-bust.sh`
  from `tests/`. It fails when the local `?v=` values differ or one is missing,
  and when the branch changes a file under `js/` or `css/` (committed,
  uncommitted or untracked) but `index.html`'s `?v=` is not higher than
  `origin/main`'s. A branch that changes only `index.html`, tests or docs needs
  no bump. The `kit / test` check needs this job, and it is skipped on the merge
  push to `main` like the shards (`deploy` still runs). Run it locally the same
  way; the bump check is skipped on `main`.

## What each test covers

Every case file opens with a `// What this test covers` header explaining its
invariant and, usually, the mutation that proves it real. Read that first —
it is what tells you whether a failure is a regression or an intentional
behaviour change. The ones you are most likely to touch:

**Jessi's program** is one table, `JESSI_PROGRAM` in `js/migrations.jessi.js`;
`125` and `126` pin her split and its migration, `33` her coach-code path, and
`119` her schedule rule.

**Coach presets.** `63-…-ian-coach-code.js` and `64-…-ian-not-clawed-back.js`
cover Ian's program. `64` was written when three Jessi one-shots identified an
install by the *shape* of its config — categories of exactly
Anterior/Posterior — which Ian's program shares. Those one-shots were retired
with Jessi's Sep 2026 Full Body switch (revision 16), and the guard now covers
**every** other client: `126` runs Lexi, Grace, Noah, Shawn, Ian and
self-serve programs through the migrations in memory, stamped and unstamped,
and pins their presets to `fixtures/public-app-other-client-presets.json`;
`172`-`175` (the old 127, split so its reloads run in parallel) install each
coach client through the real coach-code wizard (self-serve programs are
seeded directly) and require their saved program never
changes.

**The Weight Breakdown is for everyone.** It used to be hidden behind an
`exerciseConfig.gympinMode` flag that only Jessi had; that flag, its
`?gympin=on` URL toggle and its one-shot enabler are gone, and
`09-…-breakdown-for-everyone.js` guards the opposite property, including that
a stale `gympinMode: false` in a restored backup cannot suppress it. Because
anyone can type their own exercise name, the name-based
`getWeightBreakdownConfig` survives as the **default** rather than the
authority — `62-…-load-type-changes-breakdown.js` covers both a movement the
rules recognise and one they have never seen.

**Cloud isolation.** `39-public-app-cloud-tree-isolation.js` pins this app's
Firestore root to `publicUsers`, never the personal app's `users`. It is the
public half of what was gym-tracker's case 39; the personal half stayed there.

## How to add a new test

1. Create `cases/NNN-public-app-something-meaningful.js`, using an existing
   case as a template. Pick a number no file in `cases/` uses: `run.sh`
   refuses to start, in every mode (filtered, `TEST_SHARD`,
   `TEST_CASES`), when two files share a number, and lists each file
   involved. Parallel branches can pick the same "next free" number, so
   expect this on a merge, and renumber one of them.
2. Write the `// What this test covers` header first: the invariant, and the
   mutation that proves the test real.
3. Build the minimum state with `lib/state.js` (`seedPublicApp`,
   `workoutEntry`, the `jessi*` configs). If you need a new helper, add it
   there. A case that drives the Firestore repo uses the shared fake in
   `lib/fakeFirestore.js` (its header documents the API, including holding
   a read or write open), never a fake of its own.
4. Assert with web-test-kit's `lib/assert.js` (`eq`, `ok`, `contains`;
   `require('web-test-kit/lib/assert')`), each with a message
   that reads like a sentence.
5. Run it: `node cases/NNN-….js`, then **mutation-test it**: break the code it
   protects, confirm it fails, revert. `tools/break-check.js` does all three
   (see Deliberate break check). A test that passes when the code is
   wrong is worse than no test.

## Directory layout

```
tests/
├── README.md          (you are here)
├── package.json       (puppeteer-core, the CDN libraries the app loads and web-test-kit)
├── run.sh             (starts web-test-kit's runner)
├── test-kit.config.sh (the runner's settings for this app)
├── lib/
│   ├── browser.js     (the kit's browser core with this app's settings, plus the workout-screen helpers)
│   ├── cdn.js         (serves the CDN libraries from node_modules)
│   ├── default-clock.js (the Phoenix zone and the midday default clock every page starts with)
│   ├── deck.js        (swipe-deck navigation helpers)
│   ├── fakeFirestore.js (in-memory fake `firebase` for the Firestore repo, with held calls)
│   ├── paths.js       (where the app is: this repo's root)
│   ├── pill.js        (reads a PR pill as a person or screen reader meets it)
│   └── state.js       (localStorage seed helpers + Jessi configs)
├── tools/             (screens.js: Screenshot check; break-check.js: deliberate break check; not cases)
├── cases/             (each file is one test; runs independently)
└── fixtures/          (other clients' presets, for 126)
```

The browser, server, clock and assert helpers (and the cache-bust check) come
from web-test-kit, pinned in `package.json`: `web-test-kit/lib/server`,
`web-test-kit/lib/assert` and `web-test-kit/lib/clock` (`setNow`, `daysAgo`,
`localDate`) are required directly, and `lib/browser.js` builds on
`web-test-kit/lib/browser`. A fix to one of those is made in the kit, as
`workflow/docs/web-apps/changing-the-test-kit.md` says.

The gym-specific helpers (`deck.js`, `state.js`, `fakeFirestore.js`, `pill.js`)
started as copies of gym-tracker's and are app-specific copies that drift from
gym-tracker's on purpose, so a fix to one may be needed in both repos, and
neither has to match the other. This suite's `eq` is the kit's, which compares
in key order; a case that must ignore key order sorts the keys itself, as case
135 does.
