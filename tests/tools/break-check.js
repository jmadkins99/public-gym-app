// Deliberate break check. Breaks one app file on purpose, runs the one case
// that should catch it, and always puts the file back.
//
// Usage (from anywhere):
//
//   node tests/tools/break-check.js <app file> <find> <replace> <case pattern>
//   node tests/tools/break-check.js js/migrations.jessi.js 'JESSI_SPLIT_REVISION = 20;' 'JESSI_SPLIT_REVISION = 19;' 125-
//
// Many case headers say "To verify this test is real: break X and check N
// fails". Done by hand, a search that matched nothing leaves the app unbroken,
// the case passes, and nothing says the break never applied (ticket #45). So
// this tool:
//
//   - refuses, changing nothing, unless <find> appears in the file exactly
//     once. It is matched literally, byte for byte (no regex, no line-ending
//     conversion: a file with CRLF line endings needs \r\n in <find>; in bash
//     write multi-line text as $'one\r\ntwo');
//   - refuses unless <case pattern> matches exactly one case, by the same
//     substring rule as `run.sh <pattern>`;
//   - replaces it with <replace> and runs that case through run.sh;
//   - exits 0 only if the case FAILED, printing the case's output;
//   - exits 1 if the case passed: the break was not caught;
//   - exits 2 on a refusal or an error, 130 on an interrupt;
//   - restores the file's exact original bytes whatever happens. Ctrl+C,
//     SIGTERM and a closed terminal are caught and restore at once. A hard
//     kill cannot be caught, so the original is first saved beside the file
//     as `<file>.break-check-backup.json`, and the next run on that file
//     restores it (or, if the file has changed since, refuses and says so).
//
// `--tests-dir <dir>` points it at another tests folder (run.sh plus cases/);
// case 155 uses it to run in a sandbox. It is not needed otherwise.

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const REFUSED = 2;

function refuse(msg) {
    console.error(`break-check: refused: ${msg}`);
    process.exit(REFUSED);
}

function countMatches(buf, needle) {
    let n = 0;
    for (let i = buf.indexOf(needle); i !== -1; i = buf.indexOf(needle, i + 1)) n++;
    return n;
}

function main(argv) {
    let testsDir = path.join(__dirname, '..');
    const args = [];
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--tests-dir') testsDir = path.resolve(argv[++i] || '');
        else args.push(argv[i]);
    }
    if (args.length !== 4) {
        refuse('usage: node tests/tools/break-check.js <app file> <find> <replace> <case pattern>');
    }
    const [fileArg, find, replace, pattern] = args;
    const file = path.resolve(fileArg);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) refuse(`no such file: ${file}`);
    if (!find) refuse('the text to find is empty');
    if (find === replace) refuse('the replacement is the same as the text, so nothing would break');

    recoverInterrupted(file);

    const original = fs.readFileSync(file);
    const needle = Buffer.from(find, 'utf8');
    const n = countMatches(original, needle);
    if (n === 0) {
        const hint = original.includes('\r\n') && find.includes('\n') && !find.includes('\r\n')
            ? ' The file has CRLF line endings; write \\r\\n in the text.' : '';
        refuse(`the text was not found in ${file}, so the break would not apply.${hint}`);
    }
    if (n > 1) refuse(`the text appears ${n} times in ${file}; widen it until it appears exactly once.`);

    // Same rule as run.sh's filter: a substring of the case's file name.
    const casesDir = path.join(testsDir, 'cases');
    const cases = fs.existsSync(casesDir)
        ? fs.readdirSync(casesDir).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).filter(c => c.includes(pattern))
        : [];
    if (cases.length === 0) refuse(`"${pattern}" matches no case in ${casesDir}`);
    if (cases.length > 1) {
        refuse(`"${pattern}" matches ${cases.length} cases; a break check runs exactly one:\n  ${cases.join('\n  ')}`);
    }
    const name = cases[0];

    const i = original.indexOf(needle);
    const broken = Buffer.concat([original.subarray(0, i), Buffer.from(replace, 'utf8'), original.subarray(i + needle.length)]);

    // The backup goes down before the break, and comes off after the restore,
    // so at every moment either the file is original or the backup exists.
    const backup = backupPath(file);
    fs.writeFileSync(backup, JSON.stringify({ original: original.toString('base64'), broken: broken.toString('base64') }));
    let restored = false;
    const restore = () => {
        if (restored) return;
        restored = true;
        fs.writeFileSync(file, original);
        fs.rmSync(backup, { force: true });
    };
    process.on('exit', restore); // an uncaught error still puts the file back

    let child = null;
    const onSignal = (sig) => {
        restore();
        if (child) killTree(child);
        console.error(`break-check: interrupted (${sig}); ${file} restored.`);
        process.exit(130);
    };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, onSignal);

    fs.writeFileSync(file, broken);
    console.log(`break-check: broke ${file}; running ${name}...`);
    child = runCase(testsDir, name, (out, err) => {
        restore();
        if (err) {
            console.error(`break-check: error: could not run run.sh: ${err.message}`);
            process.exitCode = REFUSED;
            return;
        }
        // run.sh prints "▶ <name> ... PASS|FAIL", then a failed case's output
        // between two rules.
        const verdict = (out.match(new RegExp(`▶ ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\.\\.\\. (PASS|FAIL)`)) || [])[1];
        if (verdict === 'FAIL') {
            const block = out.split('─── output')[1];
            const output = block ? block.slice(block.indexOf('\n') + 1).split('\n────')[0] : out;
            console.log(`break-check: caught. ${name} failed with:\n${output}`);
            console.log(`break-check: ${file} restored.`);
            process.exitCode = 0;
        } else if (verdict === 'PASS') {
            console.error(`break-check: NOT caught: ${name} passed with the break applied. ${file} restored.`);
            process.exitCode = 1;
        } else {
            console.error(`break-check: error: run.sh reported no result for ${name}. Its output:\n${out}`);
            process.exitCode = REFUSED;
        }
    });
}

function backupPath(file) {
    return `${file}.break-check-backup.json`;
}

// A backup left by a run that was killed too hard to clean up. Restore from it
// only if the file is still exactly as that run broke it; anything else means
// someone has edited it since, and overwriting would lose that.
function recoverInterrupted(file) {
    const backup = backupPath(file);
    if (!fs.existsSync(backup)) return;
    let saved;
    try {
        const j = JSON.parse(fs.readFileSync(backup, 'utf8'));
        saved = { original: Buffer.from(j.original, 'base64'), broken: Buffer.from(j.broken, 'base64') };
    } catch (e) {
        refuse(`${backup} is left from an interrupted run but cannot be read (${e.message}). Check ${file} by hand (git diff), then delete the backup.`);
    }
    const current = fs.readFileSync(file);
    if (current.equals(saved.broken)) {
        fs.writeFileSync(file, saved.original);
        fs.rmSync(backup, { force: true });
        console.log(`break-check: restored ${file} from an interrupted run's backup.`);
    } else if (current.equals(saved.original)) {
        fs.rmSync(backup, { force: true });
    } else {
        refuse(`${backup} is left from an interrupted run, and ${file} has changed since that run broke it, so it was not restored. ` +
            `Check the file by hand (git diff; the backup's "original" field is the file's bytes in base64), then delete the backup.`);
    }
}

// Stops run.sh and the case it started. On Linux and macOS run.sh leads its
// own process group (detached), so one signal reaches all of it.
function killTree(child) {
    try {
        if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
            process.kill(-child.pid, 'SIGTERM');
        }
    } catch (_) {
        // Already gone.
    }
}

// Runs one case through run.sh. Calls back with run.sh's whole output.
function runCase(testsDir, name, done) {
    const env = Object.assign({}, process.env, { TEST_CASES: name, TEST_JOBS: '1' });
    delete env.TEST_SHARD; // CI shards the outer run; a one-case run must not be sliced
    const child = spawn('bash', ['run.sh'], {
        cwd: testsDir, env, windowsHide: true, detached: process.platform !== 'win32',
    });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    let finished = false; // 'error' can be followed by 'close'
    const finish = err => { if (!finished) { finished = true; done(out, err); } };
    child.on('error', finish);
    child.on('close', () => finish(null));
    return child;
}

main(process.argv.slice(2));
