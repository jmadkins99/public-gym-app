// Orders and slices the cases by measured duration (timings.json, seconds per
// case), longest first, so the slow cases start early and the shards finish
// together.
//
//   printf '%s\n' name... | node lib/schedule.js [i/n]
//       prints the names in start order; with i/n, only shard i's names. Each
//       case goes to exactly one shard (greedy: the next-longest case to the
//       lightest shard). A case missing from timings.json gets DEFAULT_SECONDS.
//
//   printf '%s %s\n' name seconds... | node lib/schedule.js --write
//       rewrites timings.json from "name seconds" lines.

const fs = require('fs');
const path = require('path');

const TIMINGS = path.join(__dirname, '..', 'timings.json');
const DEFAULT_SECONDS = 30;

const lines = fs.readFileSync(0, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);

if (process.argv[2] === '--write') {
    const out = {};
    for (const l of lines) { const [name, s] = l.split(/\s+/); out[name] = Number(s); }
    const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(TIMINGS, JSON.stringify(sorted, null, 2) + '\n');
    process.exit(0);
}

const timings = fs.existsSync(TIMINGS) ? JSON.parse(fs.readFileSync(TIMINGS, 'utf8')) : {};
const weight = (name) => (name in timings ? timings[name] : DEFAULT_SECONDS);
const byWeight = lines.slice().sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));

const shard = process.argv[2];
if (!shard) { console.log(byWeight.join('\n')); process.exit(0); }

const [i, n] = shard.split('/').map(Number);
const loads = Array(n).fill(0);
const mine = [];
for (const name of byWeight) {
    const k = loads.indexOf(Math.min(...loads));
    loads[k] += weight(name);
    if (k + 1 === i) mine.push(name);
}
console.log(mine.join('\n'));
