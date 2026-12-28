import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A test that makes a folder in the system's temporary directory removes it.
// Nothing else does: on a machine that runs for weeks every run leaves its
// folders behind, thousands of them beside those of every other program.
//
// Read from the source, so it sees a file that never removes anything. It does
// not see one that removes only some of the folders it makes: make one for the
// file, remove it in `after`, and put the others inside.

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const MAKES = /\bmkdtemp(?:Sync)?\(/;
// Without `recursive`, `rm` deletes a file and leaves the folder it lay in.
const REMOVES = /\brm(?:Sync)?\([^;]*\brecursive: true/;

const leavesItsFolders = (source) => MAKES.test(source) && !REMOVES.test(source);

const ofTheTests = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path.split('/').includes('tests') && /\.[cm]?[jt]s$/.test(path))
    .map((path) => ({ path, source: readFileSync(join(ROOT, path), 'utf8') }));

describe('a test that makes a folder', () => {
    test('removes it', () => {
        const making = ofTheTests.filter(({ source }) => MAKES.test(source));
        assert.ok(making.length > 0, 'no test makes a folder: this reads the wrong files');

        const leaving = making.filter(({ source }) => leavesItsFolders(source));
        assert.deepEqual(
            leaving.map(({ path }) => path),
            [],
            'these tests leave their folders behind: remove them in `after` or `finally`',
        );
    });

    for (const [what, source, leaves] of [
        ['made and left', "const out = mkdtempSync(join(tmpdir(), 'out-'));", true],
        ['made with a promise and left', "const out = await mkdtemp(join(tmpdir(), 'x-'));", true],
        [
            'made, and only its file deleted',
            "const out = mkdtempSync('x-');\nunlinkSync(join(out, 'a'));",
            true,
        ],
        [
            'made, and only its file removed',
            "const out = mkdtempSync('x-');\nrmSync(join(out, 'a'));",
            true,
        ],
        [
            'made, its file removed, and another folder made with its parents',
            "const out = mkdtempSync('x-');\nrmSync(join(out, 'a'));\nmkdirSync(join(out, 'b'), { recursive: true });",
            true,
        ],
        [
            'made and removed',
            "const out = mkdtempSync('x-');\nafter(() => rmSync(out, { recursive: true }));",
            false,
        ],
        ['never made', "writeFileSync('a', 'b');", false],
    ]) {
        test(`${what}: ${leaves ? 'is named' : 'is not named'}`, () => {
            assert.equal(leavesItsFolders(source), leaves);
        });
    }
});
