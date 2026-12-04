# Jessi's program and its migration

Read this before changing `JESSI_PROGRAM`, his coach preset or
`migrateJessiSplit` in `js/migrations.jessi.js`. The Clients section of
`AGENTS.md` still applies.

- His coach preset is built from `JESSI_PROGRAM`, and `migrateJessiSplit`
  rebuilds an existing device from it on each `JESSI_SPLIT_REVISION` bump.
- That migration **only touches a config carrying his `splitRevision`
  stamp**.
- The rebuild **preserves unknown fields**: it spreads the existing exercise
  and overrides only `category` and `order`.
- The one exception is revision 20 (Full Body to Anterior/Posterior, Nov
  2026), a deliberate clean slate that replaced his saved days with the
  table; later revisions are back to the preserving rule.
