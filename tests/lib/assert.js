// Tiny assertion helpers. Throw on failure — the test runner sees the
// non-zero exit code and reports the case as a [FAIL].

// JSON with every object's keys sorted, so two objects with the same fields
// in a different order compare equal, at any depth. Arrays keep their order.
function canonical(v) {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') {
        return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
            .map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
}

function eq(actual, expected, msg) {
    const a = canonical(actual);
    const e = canonical(expected);
    if (a !== e) {
        throw new Error(`${msg || 'assertEq'}\n  expected: ${e}\n  actual:   ${a}`);
    }
}

function ok(cond, msg) {
    if (!cond) throw new Error(msg || 'assertOk: condition was falsy');
}

function contains(haystack, needle, msg) {
    if (!String(haystack).includes(needle)) {
        throw new Error(`${msg || 'assertContains'}\n  expected to contain: ${JSON.stringify(needle)}\n  actual: ${JSON.stringify(haystack)}`);
    }
}

module.exports = { eq, ok, contains, canonical };
