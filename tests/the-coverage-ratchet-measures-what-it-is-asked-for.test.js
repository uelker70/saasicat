// What the coverage ratchet does with a selection. CI divides the packages over
// jobs with `--only` and `--except`, so a selection that quietly measured
// nothing would leave a package untested behind a green gate, and one that wrote
// the baseline without the packages it left out would drop their numbers for
// good.
//
// The script runs as it is, in a workspace of three small packages: it finds the
// packages, the baseline and the report from where it lies.

import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/coverage-ratchet.mjs', import.meta.url));
const FULL = { line: 100, branch: 100, funcs: 100 };
/** No measurement reaches it, so a package that is compared with it fails. */
const OUT_OF_REACH = { line: 200, branch: 200, funcs: 200 };

const scratch = [];
after(() => scratch.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** A workspace of `apple`, `pear` and `stored`, which has a contract suite. */
function workspace(baseline = { apple: FULL, pear: FULL, stored: FULL }) {
    const root = mkdtempSync(join(tmpdir(), 'saasicat-ratchet-'));
    scratch.push(root);
    const write = (path, text) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
    };
    const suite =
        `import { test } from 'node:test';\nimport { one } from 'PACKAGE/dist/index.js';\n` +
        `test('one', () => one());\n`;
    for (const name of ['apple', 'pear', 'stored']) {
        write(
            `packages/${name}/package.json`,
            JSON.stringify({ type: 'module', scripts: { test: "node --test 'tests/*.test.js'" } }),
        );
        write(`packages/${name}/dist/index.js`, 'export const one = () => 1;\n');
        write(`packages/${name}/tests/one.test.js`, suite.replace('PACKAGE', '..'));
    }
    write('packages/stored/tests/integration/two.test.js', suite.replace('PACKAGE', '../..'));
    write('packages/no-suite/package.json', '{}');
    mkdirSync(join(root, 'scripts'));
    copyFileSync(SCRIPT, join(root, 'scripts/coverage-ratchet.mjs'));
    write('coverage-baseline.json', JSON.stringify(baseline));

    const { NODE_TEST_CONTEXT: _, SAASICAT_TEST_DATABASE_URL: __, ...env } = process.env;
    const read = (path) =>
        existsSync(join(root, path)) ? JSON.parse(readFileSync(join(root, path), 'utf8')) : null;
    return {
        run(args = [], extra = {}) {
            const { status, stdout, stderr } = spawnSync(
                process.execPath,
                ['scripts/coverage-ratchet.mjs', ...args],
                { cwd: root, encoding: 'utf8', env: { ...env, ...extra } },
            );
            return { status, stdout, stderr };
        },
        measured: () => Object.keys(read('coverage-report.json')?.measured ?? {}),
        baseline: () => read('coverage-baseline.json'),
    };
}

const DATABASE = { SAASICAT_TEST_DATABASE_URL: 'postgresql://nobody-connects' };

describe('the coverage ratchet measures', () => {
    const selections = [
        ['every package without a selection', [], ['apple', 'pear', 'stored']],
        ['the packages --only names', ['--only=pear'], ['pear']],
        ['several of them', ['--only=stored,apple'], ['stored', 'apple']],
        ['every package but those --except names', ['--except=pear'], ['apple', 'stored']],
        ['the same behind the `--` pnpm hands through', ['--', '--only=pear'], ['pear']],
    ];
    for (const [what, args, expected] of selections) {
        test(what, () => {
            const { run, measured } = workspace();
            const { status, stderr } = run(args);
            assert.equal(status, 0, stderr);
            assert.deepEqual(measured(), expected);
        });
    }

    test('and says how many tests each package ran', () => {
        const { stderr } = workspace().run(['--only=stored'], DATABASE);
        assert.match(stderr, /measuring stored … 100\.00% lines, 1 tests \(\d+ s\)/);
        assert.match(stderr, /100\.00% with the contract, 2 tests/);
    });

    test('and fails where a package it was asked for dropped, for no other one', () => {
        const { run } = workspace({ apple: OUT_OF_REACH, pear: FULL, stored: FULL });
        assert.equal(run(['--except=pear']).status, 1);
        assert.equal(run(['--only=apple']).status, 1);
        assert.equal(run(['--except=apple']).status, 0);
    });
});

describe('the coverage ratchet refuses, and measures nothing', () => {
    const refused = [
        ['a package that does not exist', ['--only=aple'], '"aple"'],
        ['one beside others that do', ['--only=apple,paer'], '"paer"'],
        ['a package it cannot measure', ['--only=no-suite'], '"no-suite"'],
        ['an exception that does not exist', ['--except=aple'], '"aple"'],
        ['an empty selection', ['--only='], '""'],
        ['a selection without a value', ['--except'], '""'],
        ['a package named twice', ['--only=pear,pear'], 'twice'],
        ['a selection of nothing', ['--except=apple,pear,stored'], 'nothing to measure'],
        ['two selections', ['--only=pear', '--except=apple'], '--except=apple'],
        ['an option it does not know', ['--onyl=pear'], '--onyl=pear'],
        ['a misspelled package in an update', ['--update', '--only=aple'], '"aple"'],
    ];
    for (const [what, args, named] of refused) {
        test(what, () => {
            const { run, measured, baseline } = workspace();
            const { status, stderr } = run(args);
            assert.equal(status, 1);
            assert.match(stderr, /^coverage-ratchet: [^\n]+\n$/);
            assert.ok(stderr.includes(named), stderr);
            assert.deepEqual(measured(), []);
            assert.deepEqual(Object.keys(baseline()), ['apple', 'pear', 'stored']);
        });
    }
});

describe('an update with a selection', () => {
    const low = { line: 1, branch: 1, funcs: 1 };
    const before = { apple: low, pear: low, stored: { ...low, withDatabase: low } };

    for (const args of [['--only=apple'], ['--except=pear,stored']]) {
        test(`records what ${args} measures and keeps every other number`, () => {
            const { run, baseline } = workspace(before);
            assert.equal(run(['--update', ...args]).status, 0);
            assert.deepEqual(baseline(), { ...before, apple: FULL });
        });
    }

    test('keeps the number of the contract where no database measured it', () => {
        const { run, baseline } = workspace(before);
        assert.equal(run(['--update', '--only=stored']).status, 0);
        assert.deepEqual(baseline().stored, { ...FULL, withDatabase: low });
    });
});

describe('--list', () => {
    test('names what a run would measure, one line a measurement, and measures nothing', () => {
        const { run, measured } = workspace();
        assert.deepEqual(run(['--except=pear', '--list']), {
            status: 0,
            stdout: 'apple\nstored\n',
            stderr: '',
        });
        assert.equal(
            run(['--list'], DATABASE).stdout,
            'apple\npear\nstored\nstored (with the contract)\n',
        );
        assert.deepEqual(measured(), []);
    });
});
