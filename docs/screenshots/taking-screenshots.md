# Taking screenshots for the Screenshot check

Read this when `AGENTS.md`'s Screenshot check says a change needs
screenshots. Show them to Josh as the shared rules' Showing Josh screenshots
section says.

Take the screenshots with `tests/tools/screens.js`. Copy
`tests/tools/screens.example.js` to the session scratchpad, edit its seed and
screens list to cover the changed screens, then run, from the repo root:

```bash
node tests/tools/screens.js <out dir in scratchpad> <your screens module>
```

It serves the app on its own free port, seeds only `gym-local:`, writes
phone and desktop PNGs, prints each path, and stops its server and Chrome
itself. Its header documents the module format.
