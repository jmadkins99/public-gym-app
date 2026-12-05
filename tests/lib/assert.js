// Tiny assertion helpers. Throw on failure — the test runner sees the
// non-zero exit code and reports the case as a [FAIL].

// JSON.stringify with every object's keys sorted, so two objects with the
// same fields in a different order compare equal, at any depth. Arrays keep
// their order. Every other rule is JSON.stringify's own, because it does the
// walking: toJSON is called once, with its key; a hole or an undefined or
// function in an array is null; in an object it is dropped. The replacer sees
// each value after toJSON and returns a key-sorted copy of a plain object.
function canonical(v) {
    return JSON.stringify(v, (key, val) => {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
            return Object.fromEntries(Object.keys(val).sort().map(k => [k, val[k]]));
        }
        return val;
    });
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
