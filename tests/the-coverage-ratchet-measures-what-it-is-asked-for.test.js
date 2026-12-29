// What the coverage ratchet does with a selection. CI divides the packages over
// jobs with `--only` and `--except`, so a selection that quietly measured
// nothing would leave a package untested behind a green gate, and one that wrote
// the baseline without the packages it left out would drop their numbers for
// good.
//
// CI also runs the longest suite in shards. Their number is that of the suite
// only where every shard is there, each ran its own files against one build, and
// the join counts what the whole run would have counted.
//
// The script runs as it is, in a workspace of three small packages: it finds the
// packages, the baseline and the report from where it lies.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    copyFileSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../scripts/', import.meta.url));
/** The ratchet, and what it reads of its own. */
const OWN_FILES = ['coverage-ratchet.mjs', 'coverage-shards.mjs', 'coverage-join.mjs'];
const FULL = { line: 100, branch: 100, funcs: 100 };
/** No measurement reaches it, so a package that is compared with it fails. */
const OUT_OF_REACH = { line: 200, branch: 200, funcs: 200 };

const scratch = [];
after(() => scratch.forEach((root) => rmSync(root, { recursive: true, force: true })));

const writerIn = (root) => (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
};

/** A workspace of `apple`, `pear` and `stored`, which has a contract suite. */
function workspace(baseline = { apple: FULL, pear: FULL, stored: FULL }) {
    const root = mkdtempSync(join(tmpdir(), 'saasicat-ratchet-'));
    scratch.push(root);
    const write = writerIn(root);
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
    // Stands in for the script that connects to a server and names another database.
    write(
        'scripts/a-database-per-test-process.mjs',
        "process.env.SAASICAT_TEST_DATABASE_URL += '_own';\n",
    );
    write('packages/no-suite/package.json', '{}');
    mkdirSync(join(root, 'scripts'), { recursive: true });
    for (const file of OWN_FILES) copyFileSync(join(SCRIPTS, file), join(root, 'scripts', file));
    write('coverage-baseline.json', JSON.stringify(baseline));
    return workspaceAt(root);
}

/** The workspace that lies in `root`: what runs in it, and what it left. */
function workspaceAt(root) {
    const { NODE_TEST_CONTEXT: _, SAASICAT_TEST_DATABASE_URL: __, ...env } = process.env;
    const read = (path) =>
        existsSync(join(root, path)) ? JSON.parse(readFileSync(join(root, path), 'utf8')) : null;
    return {
        root,
        write: writerIn(root),
        run(args = [], extra = {}) {
            const { status, stdout, stderr } = spawnSync(
                process.execPath,
                ['scripts/coverage-ratchet.mjs', ...args],
                { cwd: root, encoding: 'utf8', env: { ...env, ...extra } },
            );
            return { status, stdout, stderr };
        },
        measured: () => Object.keys(read('coverage-report.json')?.measured ?? {}),
        numbers: () => read('coverage-report.json')?.measured,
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

    test('and gives the files of a contract a database each, a run without one nothing', () => {
        const { run, write } = workspace();
        const expecting = (url) =>
            `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
            `import { one } from '../../dist/index.js';\n` +
            `test('has it', () => {\n    one();\n` +
            `    assert.equal(process.env.SAASICAT_TEST_DATABASE_URL, ${url});\n});\n`;
        write(
            'packages/stored/tests/integration/two.test.js',
            expecting(`'${DATABASE.SAASICAT_TEST_DATABASE_URL}_own'`),
        );
        const { status, stderr } = run(['--only=stored'], DATABASE);
        assert.equal(status, 0, stderr);
        assert.match(stderr, /with the contract, 2 tests/);
        write(
            'packages/apple/tests/one.test.js',
            expecting('undefined').replace('../../dist', '../dist'),
        );
        assert.equal(run(['--only=apple']).status, 0);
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
        ['a shard of every package', ['--shard=1/2'], '--only'],
        ['a shard of all packages but one', ['--except=pear', '--shard=1/2'], '--only'],
        ['a shard of two packages', ['--only=apple,pear', '--shard=1/2'], 'one package'],
        ['the only shard', ['--only=apple', '--shard=1/1'], '--shard=1/1'],
        ['a shard beyond the last', ['--only=apple', '--shard=3/2'], '--shard=3/2'],
        ['a shard before the first', ['--only=apple', '--shard=0/2'], '--shard=0/2'],
        ['a shard of an unknown total', ['--only=apple', '--shard=1'], '--shard=1'],
        ['a shard that is no number', ['--only=apple', '--shard=one/2'], '--shard=one/2'],
        ['two shards', ['--only=apple', '--shard=1/2', '--shard=2/2'], '--shard=2/2'],
        ['a shard in an update', ['--update', '--only=apple', '--shard=1/2'], 'whole run'],
        ['a shard of a suite with a contract', ['--only=stored', '--shard=1/2'], 'contract'],
        ['a join in an update', ['--update', '--join=apple'], 'whole run'],
        ['a join of two packages', ['--join=apple,pear'], 'one package'],
        ['a join of a suite with a contract', ['--join=stored'], 'contract'],
        ['a join of a package that does not exist', ['--join=aple'], '"aple"'],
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

    test('says which shard runs, and what is joined', () => {
        const { run } = workspace();
        const line = (...args) => run([...args, '--list']).stdout;
        assert.equal(line('--only=apple', '--shard=1/2'), 'apple shard 1/2\n');
        assert.equal(line('--join=apple'), 'apple joined\n');
    });
});

/** What the suite of `apple` reaches of its source: each test file another part of it. */
const FRUIT = [
    'export function kind(n) {',
    "    if (n === 1) return 'seed';",
    "    if (n === 2) return 'blossom';",
    "    if (n === 3) return 'fruit';",
    "    return 'compost';",
    '}',
    'export function never() {',
    "    return 'reached';",
    '}',
    '',
].join('\n');

/** A workspace whose `apple` has five test files, which together leave some of it unreached. */
function orchard(baseline = { apple: { line: 0, branch: 0, funcs: 0 } }) {
    const fresh = workspace(baseline);
    fresh.write('packages/apple/dist/index.js', "export { kind, never } from './chunk.js';\n");
    fresh.write('packages/apple/dist/chunk.js', FRUIT);
    for (const [name, n] of Object.entries({ one: 1, two: 2, three: 3, four: 1, five: 2 })) {
        fresh.write(
            `packages/apple/tests/${name}.test.js`,
            "import { test } from 'node:test';\n" +
                "import { kind } from '../dist/index.js';\n" +
                `test('${name}', () => void kind(${n}));\n`,
        );
    }
    // Loaded a second time it counts as another file, in a shard as in a whole run.
    fresh.write(
        'packages/apple/tests/two.test.js',
        "import { test } from 'node:test';\n" +
            "test('two', async () => {\n" +
            "    const { kind } = await import('../dist/chunk.js?again');\n" +
            '    kind(2);\n' +
            '});\n',
    );
    return fresh;
}

const shardOf = (run, number, of = 2, name = 'apple') =>
    run([`--only=${name}`, `--shard=${number}/${of}`]);
const kept = (root, ...path) => join(root, 'coverage-shards/apple', ...path);

describe('a suite in shards', () => {
    test('counts what the whole run counts, where no shard alone does', () => {
        const { root, run, numbers } = orchard();
        assert.equal(run(['--only=apple']).status, 0);
        const { apple: whole } = numbers();
        assert.ok(whole.line < 100 && whole.branch < 100 && whole.funcs < 100, 'something is left');

        const ran = [1, 2, 3].map((number) => {
            const { status, stdout, stderr } = shardOf(run, number, 3);
            assert.equal(status, 0, stderr);
            return stdout
                .match(/shard \d of 3: (\d+) tests in (\d+) files/)
                .slice(1)
                .map(Number);
        });
        assert.deepEqual(ran, [
            [2, 2],
            [2, 2],
            [1, 1],
        ]);
        // Counted where neither the build nor another run of the suite is at hand.
        rmSync(join(root, 'packages/apple/dist'), { recursive: true });
        const { status, stderr } = run(['--join=apple']);
        assert.equal(status, 0, stderr);
        assert.match(stderr, /, 5 tests \(/);
        assert.deepEqual(numbers(), { apple: whole });
    });

    test('fails where its number dropped', () => {
        const { run } = orchard({ apple: OUT_OF_REACH });
        for (const number of [1, 2]) assert.equal(shardOf(run, number).status, 0);
        const { status, stderr } = run(['--join=apple']);
        assert.equal(status, 1);
        assert.match(stderr, /apple: line coverage/);
    });

    test('fails in the shard whose test fails, which leaves nothing to join', () => {
        const { root, run, write } = orchard();
        assert.equal(shardOf(run, 1).status, 0);
        assert.equal(shardOf(run, 2).status, 0);
        write(
            'packages/apple/tests/one.test.js',
            "import { test } from 'node:test';\ntest('one', () => { throw new Error('rotten'); });\n",
        );
        // Sorted: five, four, one, three, two. The third is in the first shard.
        const { status, stderr } = shardOf(run, 1);
        assert.equal(status, 1);
        assert.match(stderr, /rotten/);
        assert.equal(existsSync(kept(root, '1-of-2')), false);
        assert.match(run(['--join=apple']).stderr, /the shards to join are 2-of-2, not 1-of-2 and/);
    });

    test('is not divided into more shards than it has files', () => {
        const { stderr, status } = shardOf(workspace().run, 2, 2, 'pear');
        assert.equal(status, 1);
        assert.match(stderr, /pear: no test file is left for this shard/);
    });
});

describe('the shards of a suite are not joined', () => {
    let whole;
    before(() => {
        whole = orchard();
        for (const number of [1, 2]) assert.equal(shardOf(whole.run, number).status, 0);
        assert.equal(whole.run(['--join=apple']).status, 0, 'as they are, they are joined');
    });
    const change = (root, shard, edit) => {
        const description = kept(root, shard, 'shard.json');
        const about = JSON.parse(readFileSync(description, 'utf8'));
        edit(about);
        writeFileSync(description, JSON.stringify(about));
    };
    const broken = [
        [
            'where there is none',
            ({ root }) => rmSync(kept(root), { recursive: true }),
            /apple: the shards to join are none\./,
        ],
        [
            'where one is missing',
            ({ root }) => rmSync(kept(root, '1-of-2'), { recursive: true }),
            /apple: the shards to join are 2-of-2, not 1-of-2 and 2-of-2/,
        ],
        [
            'where one belongs to another total',
            ({ run }) => assert.equal(shardOf(run, 3, 3).status, 0),
            /apple: the shards to join are 1-of-2 and 2-of-2 and 3-of-3, not/,
        ],
        [
            'where one broke off while it was kept',
            ({ root }) => rmSync(kept(root, '2-of-2', 'shard.json')),
            /apple: shard 2-of-2 is not complete/,
        ],
        [
            'where a test file came to the suite that no shard ran',
            ({ write }) => write('packages/apple/tests/six.test.js', ''),
            /the shards are not the suite: tests\/six\.test\.js ran 0 times/,
        ],
        [
            'where two shards ran the same file',
            ({ root }) => change(root, '2-of-2', ({ files }) => files.push('tests/one.test.js')),
            /the shards are not the suite: tests\/one\.test\.js ran 2 times/,
        ],
        [
            'where a shard ran a file the suite no longer has',
            ({ root }) => rmSync(join(root, 'packages/apple/tests/one.test.js')),
            /the shards are not the suite: tests\/one\.test\.js is not in it/,
        ],
        [
            'where they measured two builds',
            ({ write, run }) => {
                write('packages/apple/dist/chunk.js', `${FRUIT}// built again\n`);
                assert.equal(shardOf(run, 2).status, 0);
            },
            /apple: shard 2-of-2 measured another build of dist\/chunk\.js/,
        ],
        [
            'where they reached nothing of the package',
            ({ root }) => {
                for (const shard of ['1-of-2', '2-of-2']) {
                    change(root, shard, (about) => (about.sources = []));
                }
            },
            /apple: the shards measured no source/,
        ],
        [
            'where the raw data of one process of one shard is gone',
            ({ root }) => {
                const raw = kept(root, '2-of-2', 'raw');
                rmSync(join(raw, readdirSync(raw)[0]));
            },
            /apple: shard 2-of-2 is not complete/,
        ],
        [
            'where all raw data of one shard is gone',
            ({ root }) => rmSync(kept(root, '2-of-2', 'raw'), { recursive: true }),
            /apple: shard 2-of-2 is not complete/,
        ],
        [
            'where the raw data says nothing of what they measured',
            ({ root }) => {
                for (const shard of ['1-of-2', '2-of-2']) {
                    const raw = kept(root, shard, 'raw');
                    for (const file of readdirSync(raw)) writeFileSync(join(raw, file), '[]');
                }
            },
            /apple: the joined run did not count dist\/index\.js, dist\/chunk\.js/,
        ],
    ];
    for (const [what, breakIt, said] of broken) {
        test(what, () => {
            const root = mkdtempSync(join(tmpdir(), 'saasicat-ratchet-'));
            scratch.push(root);
            cpSync(whole.root, root, { recursive: true });
            const made = workspaceAt(root);
            breakIt(made);
            const { status, stderr } = made.run(['--join=apple']);
            assert.equal(status, 1);
            assert.match(stderr, said);
        });
    }
});
