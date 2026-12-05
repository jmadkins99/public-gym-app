#!/usr/bin/env node
// CI check for the ?v= cache-bust (ticket #42). Usage:
//   node tools/check-cache-bust.js <base-ref> [head-ref=HEAD]
// Fails (exit 1) when head changes an app file (js/, css/ or index.html)
// since its merge-base with base, but index.html's ?v= at head is not higher
// than at base. A head that changes only tests or docs passes with no bump.
// Run from anywhere inside the repo; refs are git refs.
const { execFileSync } = require('child_process');
const { sharedVersion } = require('../lib/cachebust');

const [base, head = 'HEAD'] = process.argv.slice(2);
if (!base) { console.error('usage: check-cache-bust.js <base-ref> [head-ref]'); process.exit(2); }

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
const changed = git('diff', '--name-only', '--no-renames', base + '...' + head)
  .split('\n').filter(Boolean);
const app = changed.filter(f => /^(js\/|css\/)/.test(f) || f === 'index.html');
if (!app.length) { console.log('No app file changed; no ?v= bump needed.'); process.exit(0); }

const at = ref => sharedVersion(git('show', ref + ':index.html'));
const b = at(base), h = at(head);
if (b.error || h.error) {
  console.error('Cannot read ?v=: ' + (b.error ? base + ': ' + b.error : head + ': ' + h.error));
  process.exit(1);
}
if (h.v > b.v) { console.log('?v= raised from ' + b.v + ' to ' + h.v + '.'); process.exit(0); }
console.error('This branch changes app files (' + app.slice(0, 5).join(', ') +
  (app.length > 5 ? ', ...' : '') + ") but index.html's ?v= is " + h.v +
  ", not higher than " + base + "'s " + b.v + '. Bump every local ?v= in index.html, or clients keep a cached copy.');
process.exit(1);
