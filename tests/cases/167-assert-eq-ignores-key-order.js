// What this test covers
// ----------------------
// The shared `eq` assertion compares contents, not key order (ticket #61):
//   1. Objects with the same fields in a different order are equal, at any
//      depth, including inside arrays.
//   2. Arrays in a different order are different.
//   3. A changed value is different.
//   4. A failure prints the expected and actual values.

const { eq } = require('../lib/assert');

const fails = (a, b) => {
    try { eq(a, b, 'probe'); } catch (e) { return e.message; }
    return null;
};

eq(fails({ a: 1, b: { c: 2, d: [{ x: 1, y: 2 }] } }, { b: { d: [{ y: 2, x: 1 }], c: 2 }, a: 1 }), null,
    'same fields in another order, at any depth, are equal');
if (!fails([1, 2], [2, 1])) throw new Error('arrays in a different order must differ');
if (!fails({ a: 1 }, { a: 2 })) throw new Error('a changed value must differ');
const msg = fails({ a: 1 }, { a: 2 });
if (!/expected: \{"a":2\}/.test(msg) || !/actual:\s+\{"a":1\}/.test(msg)) {
    throw new Error('failure must print expected and actual, got: ' + msg);
}
console.log('[PASS] 167');
