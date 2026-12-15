// What this test covers
// ----------------------
// tests/tools/break-check.js runs one deliberate break check end to end and
// refuses a break that did not apply (ticket #50). On ticket #45 a hand-made
// break whose search pattern matched nothing left the app unbroken, the case
// passed, and nothing said the break never applied.
//
// The tool is driven as a process, the way an agent runs it, against a
// sandbox: a fixture "app file" (CRLF line endings, a BOM and a non-UTF-8
// byte, so a lossy rewrite shows) and a fixture tests folder holding a copy
// of a run.sh that starts the kit's real runner, plus tiny fixture cases. Breaking a
// real app file here would break whatever cases run beside this one.
// Checks:
//   1. Text that is not in the file is refused, and the file is unchanged.
//   2. Text that is in the file twice is refused, and the file is unchanged.
//   3. Text that only matches as a regex pattern is refused (matched literally).
//   4. A case pattern that matches no case, or two, is refused.
//   5. A break the case catches exits 0, prints the case's failure message,
//      the case saw the replacement, and the file is restored byte for byte.
//   6. A break the case does not catch exits 1, says the case passed, the case
//      saw the replacement, and the file is restored byte for byte.
//   7. A case that fails without any break is refused before the break, and
//      the file is unchanged.
//   8. An interrupt (SIGINT) mid-run restores the file before the tool exits.
//      Skipped on Windows, where a process cannot be sent a catchable signal;
//      CI runs on Linux.
//   9. A hard kill mid-run leaves a backup beside the file. The next run
//      refuses, keeping the edit, if the file was edited since, and otherwise
//      restores the file from it.
//
// To verify this test is real: in break-check.js, skip the not-found refusal
// and check 1 fails; count only the first match and check 2 fails; build the
// search as a RegExp and check 3 fails; skip the case-count refusals and check
// 4 fails; write the restore through a utf8 string and checks 5 and 6 fail;
// return 0 for a passing case and check 6 fails; skip the unbroken run and
// check 7 fails; drop the SIGINT handler and check 8 fails; skip writing the
// backup, or restore over an edited file, and check 9 fails.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { eq, ok, contains } = require('web-test-kit/lib/assert');

const TOOL = path.join(__dirname, '..', 'tools', 'break-check.js');
const TESTS = path.join(__dirname, '..');

// BOM, CRLF line endings, and a lone 0xff byte no utf8 round trip keeps.
const ORIGINAL = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('const LIMIT = 5;\r\nconst HANG = 0;\r\n// ITEM a\r\n// ITEM b\r\nconst SPARE = 1;\r\n// x', 'utf8'),
    Buffer.from([0xff]),
    Buffer.from('\r\n'),
]);

function makeSandbox() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'break-check-'));
    const tests = path.join(root, 'tests');
    fs.mkdirSync(path.join(tests, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(tests, 'cases'));
    fs.mkdirSync(path.join(tests, 'node_modules')); // so run.sh skips npm install
    fs.writeFileSync(path.join(tests, 'package.json'), '{"name":"sandbox","private":true}\n');
    // The kit's runner, run from the sandbox's cases. Its lock and last-run
    // folder are the sandbox's own (set in the tool's environment below), or
    // the nested run would wait forever on the lock the suite running this
    // case holds.
    const kitRun = path.join(TESTS, 'node_modules', 'web-test-kit', 'run.sh').replace(/\\/g, '/');
    fs.writeFileSync(path.join(tests, 'run.sh'), `#!/usr/bin/env bash\ncd "$(dirname "$0")" || exit 1\nexec bash '${kitRun}' "$@"\n`);
    const app = path.join(root, 'app.js');
    fs.writeFileSync(app, ORIGINAL);
    const appLit = JSON.stringify(app);
    const seen = path.join(root, 'seen');
    // Guards LIMIT: fails with a recognisable message when it changes. Saves
    // the text it read, so a check can see which bytes the case ran against.
    fs.writeFileSync(path.join(tests, 'cases', '1-guards-limit.js'),
        `const s = require('fs').readFileSync(${appLit}, 'utf8');\n` +
        `require('fs').writeFileSync(${JSON.stringify(seen)}, s);\n` +
        `if (!s.includes('LIMIT = 5;')) { console.error('LIMIT is no longer 5'); process.exit(1); }\n`);
    // Passes whatever HANG is, but while HANG = 1 it waits for the file to be
    // restored (so an interrupt lands mid-run), giving up after 30 s. Its
    // markers are written only while HANG = 1, so the tool's unbroken run
    // leaves none.
    fs.writeFileSync(path.join(tests, 'cases', '2-waits-on-hang.js'),
        `const fs = require('fs');\n` +
        `if (!fs.readFileSync(${appLit}, 'utf8').includes('HANG = 1')) process.exit(0);\n` +
        `fs.writeFileSync(${JSON.stringify(path.join(root, 'hang-started'))}, '');\n` +
        `const done = c => { fs.writeFileSync(${JSON.stringify(path.join(root, 'hang-done'))}, ''); process.exit(c); };\n` +
        `const t0 = Date.now();\n` +
        `const tick = () => {\n` +
        `  if (!fs.readFileSync(${appLit}, 'utf8').includes('HANG = 1')) done(0);\n` +
        `  if (Date.now() - t0 > 30000) done(1);\n` +
        `  setTimeout(tick, 100);\n` +
        `};\n` +
        `tick();\n`);
    // Always fails, after saving the text it read, like case 1.
    fs.writeFileSync(path.join(tests, 'cases', '3-already-fails.js'),
        `require('fs').writeFileSync(${JSON.stringify(seen)}, require('fs').readFileSync(${appLit}, 'utf8'));\n` +
        `console.error('fails without any break'); process.exit(1);\n`);
    const env = Object.assign({}, process.env, {
        TEST_LOCK_FILE: path.join(root, 'test.lock'), TEST_OUT_DIR: path.join(root, 'last-run'),
    });
    return { root, tests, app, seen, env };
}

function run(sb, args) {
    const r = spawnSync(process.execPath, [TOOL, '--tests-dir', sb.tests, ...args], { encoding: 'utf8', env: sb.env });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

async function waitForFile(file, label, ms = 20000) {
    const t0 = Date.now();
    while (!fs.existsSync(file)) {
        if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${label}`);
        await new Promise(res => setTimeout(res, 50));
    }
}

// Starts a break the hang case waits on, and resolves once that case is
// running, so whatever the caller does next lands mid-run.
async function startHung(sb) {
    for (const m of ['hang-started', 'hang-done']) fs.rmSync(path.join(sb.root, m), { force: true });
    const child = spawn(process.execPath, [TOOL, '--tests-dir', sb.tests, sb.app, 'HANG = 0;', 'HANG = 1;', '2-waits'],
        { stdio: ['ignore', 'pipe', 'pipe'], env: sb.env });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    const exited = new Promise(res => child.on('exit', code => res(code)));
    await waitForFile(path.join(sb.root, 'hang-started'), 'the hang case to start');
    return { child, exited, out: () => out };
}

function unchanged(sb, label) {
    ok(fs.readFileSync(sb.app).equals(ORIGINAL), `${label}: the app file should be byte-for-byte unchanged`);
}

(async () => {
    const sb = makeSandbox();
    try {
        // 1. Missing match.
        let r = run(sb, [sb.app, 'LIMIT = 6;', 'LIMIT = 7;', '1-guards']);
        ok(r.code !== 0, `1: a missing match should exit non-zero, got ${r.code}:\n${r.out}`);
        contains(r.out, 'not found', '1: a missing match should say the text was not found');
        unchanged(sb, '1');

        // 2. Repeated match.
        r = run(sb, [sb.app, '// ITEM', '// GONE', '1-guards']);
        ok(r.code !== 0, `2: a repeated match should exit non-zero, got ${r.code}:\n${r.out}`);
        contains(r.out, '2 times', '2: a repeated match should say how many times the text appears');
        unchanged(sb, '2');

        // 3. Literal, not a pattern: "LIMIT . 5" matches "LIMIT = 5" as a regex.
        r = run(sb, [sb.app, 'LIMIT . 5', 'LIMIT = 6', '1-guards']);
        ok(r.code !== 0, `3: text that only matches as a regex should be refused, got ${r.code}:\n${r.out}`);
        contains(r.out, 'not found', '3: text that only matches as a regex should be reported not found');
        unchanged(sb, '3');

        // 4. The case pattern must match exactly one case.
        r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', 'no-such-case']);
        ok(r.code !== 0, `4: a pattern matching no case should be refused, got ${r.code}:\n${r.out}`);
        contains(r.out, 'matches no case', '4: a pattern matching no case should say so');
        // "ai" is in 2-waits-on-hang and 3-already-fails, not 1-guards-limit.
        r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', 'ai']);
        ok(r.code !== 0, `4: a pattern matching two cases should be refused, got ${r.code}:\n${r.out}`);
        contains(r.out, 'matches 2 cases', '4: a pattern matching two cases should say so');
        unchanged(sb, '4');

        // 5. A caught break: the case fails, the tool succeeds.
        r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', '1-guards']);
        eq(r.code, 0, `5: a caught break should exit 0; output:\n${r.out}`);
        contains(r.out, 'LIMIT is no longer 5', "5: a caught break should print the case's failure message");
        contains(fs.readFileSync(sb.seen, 'utf8'), 'LIMIT = 6;', '5: the case should have run against the replacement');
        unchanged(sb, '5');
        ok(!fs.existsSync(sb.app + '.break-check-backup.json'), '5: no backup should be left behind');

        // 6. An uncaught break: the case passes, the tool fails.
        r = run(sb, [sb.app, 'const SPARE = 1;', 'const SPARE = 2;', '1-guards']);
        eq(r.code, 1, `6: an uncaught break should exit 1; output:\n${r.out}`);
        contains(r.out, 'passed', '6: an uncaught break should say the case passed');
        contains(fs.readFileSync(sb.seen, 'utf8'), 'const SPARE = 2;', '6: the case should have run against the replacement');
        unchanged(sb, '6');

        // 7. A case that already fails proves nothing, so it is refused, and
        // before the break: the only run it got saw the original text.
        fs.rmSync(sb.seen, { force: true });
        r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', '3-already']);
        eq(fs.readFileSync(sb.seen, 'utf8'), ORIGINAL.toString('utf8'), '7: the case should have run only against the original text');
        eq(r.code, 2, `7: a case failing without the break should be refused (exit 2); output:\n${r.out}`);
        contains(r.out, 'does not pass before the break', '7: the refusal should say the case fails unbroken');
        contains(r.out, 'fails without any break', "7: the refusal should print the case's failure");
        unchanged(sb, '7');

        const backup = sb.app + '.break-check-backup.json';

        // 8. An interrupt mid-run restores the file before the tool exits.
        if (process.platform === 'win32') {
            console.log('SKIP 8: Windows cannot send a process a catchable SIGINT; CI (Linux) runs it.');
        } else {
            const hung = await startHung(sb);
            hung.child.kill('SIGINT');
            const code = await hung.exited;
            eq(code, 130, `8: an interrupted run should exit 130; output:\n${hung.out()}`);
            unchanged(sb, '8');
            ok(!fs.existsSync(backup), '8: an interrupted run should leave no backup behind');
        }

        // 9. A hard kill cannot be caught: the backup lets the next run restore.
        {
            const hung = await startHung(sb);
            hung.child.kill('SIGKILL');
            await hung.exited;
            const broken = fs.readFileSync(sb.app);
            ok(broken.includes('HANG = 1'), '9: after a hard kill the file is still broken (the setup this check needs)');
            ok(fs.existsSync(backup), '9: a hard-killed run should leave its backup beside the file');

            // A file edited since the kill is not overwritten.
            const edited = Buffer.concat([broken, Buffer.from('// edited')]);
            fs.writeFileSync(sb.app, edited);
            r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', '1-guards']);
            ok(r.code !== 0, `9: a backup over an edited file should be refused; output:\n${r.out}`);
            contains(r.out, 'changed since', '9: the refusal should say the file changed since the interrupted run');
            ok(fs.readFileSync(sb.app).equals(edited), '9: the refusal should leave the edited file as it was');
            ok(fs.existsSync(backup), '9: the refusal should keep the backup');

            // Unedited, the next run restores it and carries on.
            fs.writeFileSync(sb.app, broken);
            r = run(sb, [sb.app, 'LIMIT = 5;', 'LIMIT = 6;', '1-guards']);
            contains(r.out, 'interrupted run', '9: the next run should say it restored the file from an interrupted run');
            eq(r.code, 0, `9: after restoring, the next run should go on with its own check; output:\n${r.out}`);
            unchanged(sb, '9');
            ok(!fs.existsSync(backup), '9: the restore should remove the backup');
            await waitForFile(path.join(sb.root, 'hang-done'), '9: the hung case to finish');
        }

        console.log('PASS: break-check tool');
    } finally {
        // Best effort: on Windows a hard-killed run's leftover run.sh can hold
        // the folder for a moment, and that must not hide the real result.
        try { fs.rmSync(sb.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (_) {}
    }
})().catch(err => {
    console.error(err.stack || err.message);
    process.exit(1);
});
