// What this test covers
// ----------------------
// The shared `eq` assertion compares contents, not key order (ticket #61):
//   1. Objects with the same fields in a different order are equal, at any
//      depth, including inside arrays.
//   2. Arrays in a different order are different.
//   3. A changed value is different.
//   4. A failure prints the expected and actual values.
//   5. Value rules are JSON.stringify's: a hole is null, undefined in an array
//      is null, an undefined object field is dropped, toJSON runs once and
//      gets its key.
//
// Deliberate breaks, each turning a named assertion red:
//   - compare with plain JSON.stringify (key order matters): "same fields in
//     another order ... are equal";
//   - sort array elements too: "arrays in a different order must differ";
//   - skip a changed value (compare keys only): "a changed value must differ";
//   - skip holes in arrays (the old canonical): "a hole must differ from
//     an empty array" and "a hole is null, as in JSON.stringify";
//   - treat undefined array elements as dropped: "an undefined element must
//     differ from a value";
//   - ignore toJSON: "two different Dates must differ";
//   - call toJSON twice or without the key: "toJSON runs once" and
//     "toJSON gets its key";
//   - omit expected or actual from the failure text: "failure must print
//     expected and actual".

const { eq } = require('../lib/assert');

const fails = (a, b) => {
    try { eq(a, b, 'probe'); } catch (e) { return e.message; }
    return null;
};

eq(fails({ a: 1, b: { c: 2, d: [{ x: 1, y: 2 }] } }, { b: { d: [{ y: 2, x: 1 }], c: 2 }, a: 1 }), null,
    'same fields in another order, at any depth, are equal');
if (!fails([1, 2], [2, 1])) throw new Error('arrays in a different order must differ');
if (!fails({ a: 1 }, { a: 2 })) throw new Error('a changed value must differ');
// Value rules stay JSON.stringify's: a hole in an array is null, a missing
// or undefined object field is dropped, and toJSON is honoured (two Dates).
eq(fails([0, 4, undefined], [0, 4, null]), null, 'undefined in an array is null, as a page returns it');
if (!fails([0, 4, undefined], [0, 4, 5])) throw new Error('an undefined element must differ from a value');
eq(fails({ a: 1, b: undefined }, { a: 1 }), null, 'an undefined object field is dropped');
if (!fails(new Date(0), new Date(1000))) throw new Error('two different Dates must differ');
eq(fails({ d: new Date(5) }, { d: new Date(5) }), null, 'equal Dates are equal');
if (!fails(Array(1), [])) throw new Error('a hole must differ from an empty array');
eq(fails(Array(2), [null, null]), null, 'a hole is null, as in JSON.stringify');
eq(fails({ a: [, 1] }, { a: [null, 1] }), null, 'a hole nested in an object is null');
const calls = [];
const probe = { toJSON(key) { calls.push(key); return { z: 1, a: 2 }; } };
eq(fails({ p: probe }, { p: { a: 2, z: 1 } }), null, 'toJSON output is compared, key-sorted');
eq(calls, ['p'], 'toJSON runs once and gets its key');
const msg = fails({ a: 1 }, { a: 2 });
if (!/expected: \{"a":2\}/.test(msg) || !/actual:\s+\{"a":1\}/.test(msg)) {
    throw new Error('failure must print expected and actual, got: ' + msg);
}
console.log('[PASS] 167');
