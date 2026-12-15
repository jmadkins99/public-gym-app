# AGENTS.md

Working agreement for public-gym-app, the clients' app.

## Web app playbook

The shared web-app rules (PR flow, checks by hand, localhost, shared app
facts) are in the root AGENTS.md and the playbook it points to. This file
holds only what differs here.

`main` is protected by the ruleset "protect main"
(https://github.com/jmadkins99/public-gym-app/rules/25797432), which nobody
can bypass.

## Screenshot check

- Take screenshots with `tests/tools/screens.js`, as
  `C:/Users/josh/Documents/programming/workflow/docs/screenshots/taking-screenshots.md`
  and `tests/README.md` say.
- Beyond what the tests can't cover, a change needs the check when clients see
  it on load (a new default, a migration's result, a newly visible control),
  since that reaches every client at once. This case needs Josh's OK before
  the PR is marked ready, even when the tests cover the change.

## Tests

Run and CI mechanics are in `tests/README.md`. The runner is web-test-kit's
(pinned in `tests/package.json`; `tests/run.sh` only starts it), so it takes
the machine-wide test lock, retries a failed case once and reports FLAKY, and
writes `tests/.last-run/`. Read a failure there, never by rerunning.

## CI

If `deploy` (the only Pages deploy, in the `tests` workflow) fails, the site
stays on the previous version: say so plainly and fix forward on a new branch.
A successful `deploy` publishes to GitHub Pages in about 30 seconds.

## Clients

- **`main` is production for every client at once**: a merge reaches Jessi,
  Ian and every other client on their next load.
- Every client except Josh and Jessi runs signed out, in local mode, so local
  code runs on their phones on every load. Tests 126 (unit, every client
  state) and 172-175 (every other client: coach clients installed through the real wizard,
  self-serve programs seeded)
  require their programs never change, and both must stay green.
- Jessi's program is one table, `JESSI_PROGRAM` in `js/migrations.jessi.js`;
  before changing it, his coach preset or `migrateJessiSplit`, read
  `docs/clients/jessi-migration.md`. His migration **only touches a config
  carrying his `splitRevision` stamp**, and Jessi-only behaviour
  (his weekday-map Day, the day lock, the Day toggle, the cable stack) keys
  off the same stamp through `isJessiConfig`. Never write that field for
  anyone else, and never identify him by a config's shape (categories, day
  names, day count): other clients share those.
- Jessi follows Josh's program: a program change in gym-tracker goes to
  Jessi too, unless Josh says it is "just for me" (his PR increments stay
  his own).
- Clients can add their own exercises, so there is no fixed roster to key
  off and anything per-exercise must cope with a name nobody anticipated.

## Notes on the app

- Firestore write promises (`set`, `delete`, `batch.commit`) resolve only
  when the server acknowledges the write and stay pending offline, so order
  later writes by when they are called, not on those promises. A test fake
  must hold a `set()` open to catch this (case 154 does).
- A change to saved data must handle old rows that lack newer fields or use
  older field names, which `migrateWorkoutHistory` in `js/migrations.js`
  records. For example, a history row's old `workoutDayNumber` name stands for
  `day`, so a change must handle it.
- The app is split into `js/` modules loaded by `index.html`, with no build
  step.
- Every local URL in `index.html` carries one matching `?v=` integer, raised
  above `main`'s value whenever an app file ships; the rule and its checks are
  in `tests/README.md`.
- On `gym-local:` Firebase stays uninitialized (no sign-in, no network
  calls) unless you opt in with
  `localStorage.setItem('gym-local:enableFirebaseDev', 'true')` to test
  sign-in itself.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (jmadkins99/public-gym-app), managed with `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created only when a term or decision gets settled. See `docs/agents/domain.md`.
