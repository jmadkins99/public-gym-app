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
// Deliberate breaks, each turning a named assertion red:
//   - change one local ?v= in index.html (js/utils.js?v=29 to ?v=28): the
//     real-index check fails and names 28, 29;
//   - sharedVersion ignores a URL with no ?v=: "a missing ?v= is named";
//   - sharedVersion accepts a non-integer ?v=: "a non-integer ?v= fails";
//   - LOCAL_URL treats CDN or data: URLs as local: "CDN and data: URLs are
//     not local";
//   - LOCAL_URL reads only double-quoted src/href: "a single-quoted URL is
//     read" and "a stale single-quoted URL is named";
//   - LOCAL_URL needs no space around =: "spaces around = are read".

const fs = require('fs');
const path = require('path');
const { eq, ok } = require('../lib/assert');
const { sharedVersion } = require('../lib/cachebust');

const tag = (u) => '<script src="' + u + '"></script>\n';

eq(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js?v=3')), { v: 3 }, 'two local URLs with the same ?v= share it');
ok(/\?v=3, \?v=4/.test(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js?v=4')).error), 'mixed values are named');
ok(/\(none\)/.test(sharedVersion(tag('js/a.js?v=3') + tag('js/b.js')).error), 'a missing ?v= is named');
ok(sharedVersion(tag('js/a.js?v=x')).error, 'a non-integer ?v= fails');
eq(
  sharedVersion(tag('js/a.js?v=3') + tag('https://cdn.example/x.js') + '<link rel="icon" href="data:image/svg+xml,a">'),
  { v: 3 }, 'CDN and data: URLs are not local');
eq(sharedVersion("<script src='js/a.js?v=3'></script>"), { v: 3 }, 'a single-quoted URL is read');
ok(/\?v=3, \?v=2/.test(sharedVersion(tag('js/a.js?v=3') + "<script src='js/b.js?v=2'></script>").error),
  'a stale single-quoted URL is named');
ok(/\?v=3, \?v=2/.test(sharedVersion(tag('js/a.js?v=3') + '<link href = "css/b.css?v=2">').error),
  'spaces around = are read');
ok(/\?v=3, \?v=2/.test(sharedVersion(tag('js/a.js?v=3') + "<link href\n=\n'css/b.css?v=2'>").error),
  'a stale URL with newlines around = is named');
eq(sharedVersion("<script src='https://cdn.example/x.js'></script>" + tag('js/a.js?v=3')), { v: 3 },
  'a single-quoted CDN URL is not local');

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const r = sharedVersion(html);
ok(!r.error, r.error);
console.log('PASS: every local URL in index.html carries ?v=' + r.v);
