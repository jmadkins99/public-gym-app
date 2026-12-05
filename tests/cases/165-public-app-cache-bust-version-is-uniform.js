// What this test covers
// ----------------------
// Ticket 42: every local URL in index.html (script src, stylesheet href)
// carries the same ?v= integer, so one bump busts every file's cache. The
// case reads index.html and fails, naming the values it found, when the local
// ?v= values differ, or a local URL has none or a non-integer one. It also
// checks its own parser against small fixtures (mixed, missing, non-integer,
// CDN and data: URLs ignored). The CI half, tools/check-cache-bust.js, needs a
// branch history and is not a case; tests/README.md describes it.
//
// To verify this is real: change one local ?v= in index.html (say
// js/utils.js?v=29 to ?v=28): the real-index check fails and names 28, 29.

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { sharedVersion } = require('../lib/cachebust');

const tag = (u) => '<script src="' + u + '"></script>\n';

assert.deepStrictEqual(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js?v=3')), { v: 3 });
assert.ok(/\?v=3, \?v=4/.test(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js?v=4')).error), 'mixed values are named');
assert.ok(/\(none\)/.test(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js')).error), 'a missing ?v= is named');
assert.ok(sharedVersion(tag('js/a.js?v=x')).error, 'a non-integer ?v= fails');
assert.deepStrictEqual(
  sharedVersion(tag('js/a.js?v=3') + tag('https://cdn.example/x.js') + '<link rel="icon" href="data:image/svg+xml,a">'),
  { v: 3 }, 'CDN and data: URLs are not local');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const r = sharedVersion(html);
assert.ok(!r.error, r.error);
console.log('PASS: every local URL in index.html carries ?v=' + r.v);
