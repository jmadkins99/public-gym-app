// Reads the ?v= cache-bust off index.html's local URLs, for case 165 and
// tools/check-cache-bust.js. A local URL is a src or href that is not
// http(s):, protocol-relative or a data: URI.
// Either quote style and spaces around the = are read.
const LOCAL_URL = /\b(?:src|href)\s*=\s*(?:"((?!https?:|\/\/|data:)[^"]*)"|'((?!https?:|\/\/|data:)[^']*)')/gi;

// Every local URL in the html as { url, v }, v being the ?v= text, or null
// when the URL has none.
function localVersions(html) {
  const out = [];
  let m;
  LOCAL_URL.lastIndex = 0;
  while ((m = LOCAL_URL.exec(html))) {
    const url = m[1] !== undefined ? m[1] : m[2];
    const q = /[?&]v=([^&]*)/.exec(url);
    out.push({ url, v: q ? q[1] : null });
  }
  return out;
}

// The one ?v= every local URL shares as { v }, or { error } naming what was
// found.
function sharedVersion(html) {
  const found = localVersions(html);
  if (!found.length) return { error: 'no local URLs found in index.html' };
  const bad = found.filter(f => f.v === null || !/^\d+$/.test(f.v));
  const values = [...new Set(found.map(f => f.v))];
  if (bad.length || values.length > 1) {
    return {
      error: 'local ?v= values are not all the same integer; found: ' +
        values.map(v => (v === null ? '(none)' : '?v=' + v)).join(', ') +
        (bad.length ? ' (no or non-integer ?v= on: ' + bad.map(b => b.url).join(', ') + ')' : ''),
    };
  }
  return { v: Number(values[0]) };
}

module.exports = { localVersions, sharedVersion };
