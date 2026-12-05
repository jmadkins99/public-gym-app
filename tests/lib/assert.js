// Tiny assertion helpers. Throw on failure — the test runner sees the
// non-zero exit code and reports the case as a [FAIL].

// JSON with every object's keys sorted, so two objects with the same fields
// in a different order compare equal, at any depth. Arrays keep their order.
// Every other value follows JSON.stringify's rules: toJSON is honoured, an
// undefined or function in an array is null, and in an object it is dropped.
function canonical(v) {
    if (v && typeof v.toJSON === 'function') v = v.toJSON();
    if (Array.isArray(v)) {
        return '[' + v.map(x => (canonical(x) === undefined ? 'null' : canonical(x))).join(',') + ']';
    }
    if (v && typeof v === 'object') {
        return '{' + Object.keys(v).sort()
            .map(k => [k, canonical(v[k])]).filter(([, c]) => c !== undefined)
            .map(([k, c]) => JSON.stringify(k) + ':' + c).join(',') + '}';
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
