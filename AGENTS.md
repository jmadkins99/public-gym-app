# AGENTS.md

Working agreement for public-gym-app, the clients' app.

## Getting to main

`main` is protected by the ruleset "protect main"
(https://github.com/jmadkins99/public-gym-app/rules/25797432), which nobody
can bypass: no direct pushes; merge only by squash, once the `test` check is
green on a branch up to date with `main`. So start each ticket on a fresh branch off an up-to-date
`main` (`git checkout main && git pull && git checkout -b feat/<name>`), and
merge it as `C:/Users/josh/Documents/programming/workflow/docs/merging/merging-a-pr.md`
says.

## Screenshot check: only what tests can't cover

If a change has something the E2E tests can't verify (how it looks or feels),
take screenshots of the changed screens at phone and desktop sizes, and show
them to Josh as the root AGENTS.md says (Showing Josh screenshots). Take them
with `tests/tools/screens.js` as `docs/screenshots/taking-screenshots.md`
says, then wait for his OK before pushing. A change the tests fully cover
needs no check, unless clients see it on load (a new default, a migration's
result, a newly visible control), since that reaches every client at once.

When Josh asks for localhost, serve the app with
`python -m http.server 8001 --directory /c/Users/josh/Documents/programming/public-gym-app`,
end the reply with the link and a short list of what to click and what
should happen, and stop the server once he replies.

## Tests

Locally, run only the cases your ticket touches, by a substring of the case
name (`run.sh 127`, `run.sh jessi`):

```bash
cd tests && bash run.sh <pattern>
```

The CI shards (`shard 1`-`shard 4`) run the full suite and are the gate before
merge, so push and let them run; a full local `bash run.sh` is optional
(`TEST_JOBS=n` sets the job count, `TEST_SHARD=i/n` runs one slice).

Read a failing case's log where the run prints it inline, at the end under
its name; never rerun the suite to see output, and never pipe a run through
`tail` or `head` (redirect it to a file instead).

This runner has no `tests/.last-run/`, FLAKY retry, `check-runner.sh` or
machine-wide test lock until Spec 2 (T1–T6 in `docs/port/catalog.md`) brings
them over from gym-tracker and rewrites this section.

## CI

On a branch push, `shard 1`–`shard 4` split the full suite across four
runners (`TEST_SHARD` in `tests/run.sh`), and `test` passes only if all four
did. On the merge push to `main` the shards are skipped and `test` accepts
that, which is safe since the ruleset merges only an up-to-date green
branch, and `deploy` publishes to GitHub Pages in about 30 seconds. If `deploy` (the only Pages deploy, in the
`tests` workflow) fails, the site stays on the previous version: say so
plainly and fix forward on a new branch.

## Clients

- **`main` is production for every client at once**: a merge reaches Jessi,
  Ian and every other client on their next load.
- Every client except Josh and Jessi runs signed out, in local mode, so local
  code runs on their phones on every load. Tests 126 (unit, every client
  state) and 127 (every other client installed through the real wizard)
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

- Static site: React + Babel standalone from a CDN, no build step, split into
  `js/` modules loaded by `index.html`, so editing a file and reloading is
  the whole dev cycle.
- Every local URL in `index.html` carries the same `?v=` integer, raised
  above `main`'s whenever an app file ships so clients drop their cached
  copy (case 165 and the `?v= bump` CI job check this; see
  `tests/README.md`).
- Phones render the app at 0.75 scale, so a 44px tap target is 59 CSS px.
- Babel standalone in the browser silently ignores an object-rest
  destructure (`const { a, ...rest } = obj`), so copy and `delete` instead
  (`Object.assign({}, obj)`).
- Firestore write promises (`set`, `delete`, `batch.commit`) resolve only
  when the server acknowledges the write and stay pending offline, so order
  later writes by when they are called, not on those promises. A test fake
  must hold a `set()` open to catch this (case 154 does).
- A change to saved data must handle old rows that lack newer fields or use
  older field names (recorded in `migrateWorkoutHistory` in
  `js/migrations.js`, such as a history row's `workoutDayNumber` for `day`),
  and survive Settings → Export then Import.
- `localStorage` is namespaced by path (`js/utils.js`): served from
  `localhost` it is `gym-local:`, so **the local tab starts empty and never
  touches real `public-gym-app:` data**. Seed state by hand or via
  Settings → import when a check needs history.
- On `gym-local:` Firebase stays uninitialized (no sign-in, no network
  calls) unless you opt in with
  `localStorage.setItem('gym-local:enableFirebaseDev', 'true')` to test
  sign-in itself.
- Port **8001** is public-gym-app's (gym-tracker owns 8000, kanban 8003);
  gym-tracker also uses the `gym-local:` namespace, so sharing a port
  overwrites local test data.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (jmadkins99/public-gym-app), managed with `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created only when a term or decision gets settled. See `docs/agents/domain.md`.
