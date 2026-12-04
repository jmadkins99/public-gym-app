# Coding standards

Reviewers read this file. Each rule is a judgement call: cite it, quote the hunk, and say which broken implementation would slip through.

## Test assertions

A test case's assertion must fail when the behaviour it names is broken. Look for each **false pass** below in every changed case.

- **Name the break.** Each assertion catches a specific broken implementation, and the case header lists the deliberate breaks that make it fail. An assertion that no plausible break could turn red is noise.
- **Direct children only.** A filter on stored paths (the fake Firestore's `fake.stored`, localStorage keys) matches only the direct children of the collection or namespace it means. A prefix match also counts nested subcollections, which the app never reads.
- **Missing counts as wrong.** A check that every X has Y fails when Y is missing or empty, not only when Y has the wrong value (`d.entryId !== d.id`, not `d.entryId && d.entryId !== d.id`).
- **Keep identity apart from contents.** A doc's id comes from its path, kept separate from its data, so a payload field named `id` cannot hide a write to the wrong path.
- **Compare contents, not key order.** Compare objects structurally (sorted keys, arrays in order), so an assertion does not depend on the order the app happens to write fields in.
- **Break ties both ways.** When the app picks one row out of several (the submitted duplicate, the newest save), the case puts the winner first in one run and last in another, so "first wins" and "last wins" both fail.
