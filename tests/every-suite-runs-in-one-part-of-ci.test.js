// CI divides the suites over jobs that run beside each other, and some of those
// jobs over a matrix. Each suite is run by exactly one part: none by two, which
// would only cost time, and above all none by nobody, which no red job would
// ever say. A suite in shards has each shard of one total once, and where the
// ratchet runs them, one step that joins them: a shard compares no number.
//
// Both sides are read, not listed. What there is to run is every `test` script
// of a workspace package and every directory `tests/integration`; what a step
// measures is asked of `scripts/coverage-ratchet.mjs` itself, with the arguments
// and the environment that step gives it. A step is understood when it calls the
// ratchet or `pnpm --filter <package> <script>`, with nothing behind it but a
// shard: whatever else a suite is wrapped in leaves it without a part here. So
// does a key of the step that is not named below, and a condition on a step that
// is not there.
//
// That a job runs its steps, and fails with them, is held by
// `a-check-answers-beside-the-suites.test.js` and
// `a-push-to-main-skips-only-what-a-pull-request-tested.test.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const workflow = parse(read('.github/workflows/ci.yml'));

const RATCHET = 'node scripts/coverage-ratchet.mjs';
/** With one of these the ratchet runs no suite, or records its number instead of comparing it. */
const COMPARES_NOTHING = ['--list', '--update'];
const RUNS_ON = "${{ !cancelled() && steps.prepared.outcome == 'success' }}";
/** What a step that runs a suite may say. Any other key may forgive its failure. */
const STEP_KEYS = ['env', 'if', 'name', 'run', 'timeout-minutes'];

/** Scripts named like a suite that are no suite of their own. */
const NO_SUITE = [
    'test:shipped-source', // a check, which `a-check-answers-beside-the-suites` holds
    'test:visual', // a project of the Playwright run that `test:e2e` starts whole
    'test:visual:update', // records what `test:visual` compares with
];

const packages = parse(read('pnpm-workspace.yaml'))
    .packages.flatMap((pattern) => globSync(`${pattern}/package.json`, { cwd: ROOT }))
    .map((manifest) => ({ dir: dirname(manifest), ...JSON.parse(read(manifest)) }));
const inPackages = (dir) => packages.find((candidate) => candidate.dir === join('packages', dir));

const keepsIntegrationTests = ({ dir }) => {
    const tests = join(ROOT, dir, 'tests/integration');
    return existsSync(tests) && readdirSync(tests).some((file) => file.includes('.test.'));
};
const WITH_DATABASE = packages
    .filter(keepsIntegrationTests)
    .map(({ name }) => `${name} test:integration`);
const WITHOUT_ONE = packages.flatMap(({ name, scripts = {} }) =>
    Object.keys(scripts)
        .filter((script) => /^test(:|$)/.test(script))
        .filter((script) => script !== 'test:integration' && !NO_SUITE.includes(script))
        .map((script) => `${name} ${script}`),
);

/** Every job as often as its matrix runs it, with the matrix's values filled in. */
function partsOf({ jobs }) {
    return Object.entries(jobs).flatMap(([id, job]) => {
        const { include, ...rest } = job.strategy?.matrix ?? { include: [{}] };
        assert.deepEqual(rest, {}, `${id}: this guard reads a matrix written as \`include\``);
        return include.map((values) => {
            const fill = (text) =>
                text.replace(/\$\{\{ matrix\.([a-z]+) \}\}/g, (_, key) => values[key]);
            const {
                name = id,
                defaults,
                steps,
            } = JSON.parse(JSON.stringify(job), (_, value) =>
                typeof value === 'string' ? fill(value) : value,
            );
            const withDefaults = (step) => (step.run ? { ...defaults?.run, ...step } : step);
            return { name, steps: steps.map(withDefaults) };
        });
    });
}

/** How the ratchet says that it runs a package's contract as well. */
const WITH_CONTRACT = ' (with the contract)';

const answers = new Map();

/** The suites a call of the ratchet runs, as the script itself answers, asked once a call. */
function measuredBy(args, env = {}) {
    const call = JSON.stringify([args, env]);
    if (!answers.has(call)) answers.set(call, askTheRatchet(args, env));
    return answers.get(call);
}

function askTheRatchet(args, env) {
    const { SAASICAT_TEST_DATABASE_URL: _, ...clean } = process.env;
    const { status, stdout, stderr } = spawnSync(
        process.execPath,
        ['scripts/coverage-ratchet.mjs', ...args, '--list'],
        { cwd: ROOT, encoding: 'utf8', env: { ...clean, ...env } },
    );
    if (status !== 0) throw new Error(stderr);
    return stdout
        .trim()
        .split('\n')
        .map((line) => {
            const [dir, ...detail] = line.split(' ');
            const { name } = inPackages(dir);
            return line.endsWith(WITH_CONTRACT)
                ? `${name} test:integration`
                : [name, 'test', ...detail].join(' ');
        });
}

const { coverage } = JSON.parse(read('package.json')).scripts;
const wordsOf = ({ run = '' }) => run.trim().replaceAll('"', '').split(/\s+/);

/** The packages, the script and the shard of `pnpm … --filter <package> … <script> [--shard=1/2]`. */
function filtered(words) {
    if (words[0] !== 'pnpm') return { names: [], script: '', shard: null };
    const names = words.filter((_, at) => words[at - 1] === '--filter');
    const [option, shard] = words.at(-1).split('=');
    return option === '--shard'
        ? { names, script: words.at(-2), shard }
        : { names, script: words.at(-1), shard: null };
}

/**
 * What a suite asks of CI: to run once, or where it is divided, each shard of the
 * total the first one found names. Only the ratchet divides a `test` script, and
 * its shards compare no number until one step joins them.
 */
function wantedOf(suite, found) {
    const divided = found.find((one) => one.startsWith(`${suite} shard `));
    if (!divided) return [suite];
    const total = Number(divided.split('/').at(-1));
    const shards = Array.from({ length: total }, (_, at) => `${suite} shard ${at + 1}/${total}`);
    return suite.endsWith(' test') ? [...shards, `${suite} joined`] : shards;
}

/**
 * Whether the step runs, and fails with its command. The condition is false
 * where no earlier step has the id it asks about, and a skipped step is green.
 */
function counts(step, earlier) {
    if (!Object.keys(step).every((key) => STEP_KEYS.includes(key))) return false;
    if (step.if === undefined) return true;
    return step.if === RUNS_ON && earlier.some(({ id }) => id === 'prepared');
}

function suitesOf(step) {
    const words = wordsOf(step);
    for (const call of [RATCHET, 'pnpm run coverage']) {
        const own = call.split(' ');
        if (own.every((word, at) => words[at] === word)) {
            const args = words.slice(own.length);
            return args.some((arg) => COMPARES_NOTHING.includes(arg))
                ? []
                : measuredBy(args, step.env);
        }
    }
    const { names, script, shard } = filtered(words);
    return /^test(:|$)/.test(script) && !NO_SUITE.includes(script)
        ? names.map((name) => `${name} ${script}${shard === null ? '' : ` shard ${shard}`}`)
        : [];
}

/** Every suite `jobs` do not run exactly once, with how often they do. */
function misplaced(jobs) {
    const steps = partsOf({ jobs }).flatMap((part) =>
        part.steps.filter((step, at) => counts(step, part.steps.slice(0, at))),
    );
    // What needs a database does not run without one.
    const runs = (step) =>
        step.env?.SAASICAT_TEST_DATABASE_URL === undefined
            ? suitesOf(step).filter((suite) => !WITH_DATABASE.includes(suite))
            : suitesOf(step);
    const found = steps.flatMap(runs);
    const wanted = [...WITHOUT_ONE, ...WITH_DATABASE].flatMap((suite) => wantedOf(suite, found));
    return [...new Set([...wanted, ...found])]
        .map((suite) => ({ suite, times: found.filter((one) => one === suite).length }))
        .filter(({ suite, times }) => times !== 1 || !wanted.includes(suite))
        .map(({ suite, times }) => `${suite}: ${times} times`);
}

/** `ci.yml` with one thing changed. */
function changed(change) {
    const jobs = structuredClone(workflow.jobs);
    change(jobs);
    return jobs;
}
const matrixOf = (jobs) => jobs['persistence-contract'].strategy.matrix;

describe('every suite of the workspace', () => {
    test('is found: each package the ratchet measures, and what only a database runs', () => {
        assert.ok(coverage.endsWith(`&& ${RATCHET}`), coverage);
        const measured = measuredBy([]);
        assert.ok(measured.length >= 8, `only ${measured.length} packages are measured`);
        assert.deepEqual(
            measured.filter((suite) => !WITHOUT_ONE.includes(suite)),
            [],
        );
        assert.ok(WITH_DATABASE.length >= 4, `only ${WITH_DATABASE.join(', ')}`);
    });

    test('is run by exactly one part, with the database it needs', () => {
        assert.deepEqual(misplaced(workflow.jobs), []);
    });

    test('is missed where its job is gone', () => {
        const jobs = changed((all) => delete all['nest-suite']);
        assert.deepEqual(misplaced(jobs), [
            '@saasicat/nest test: 0 times',
            '@saasicat/nest test joined: 1 times',
        ]);
    });

    for (const [suite, id] of [
        ['@saasicat/nest test', 'nest-suite'],
        ['@saasicat/ui-vue test:e2e', 'e2e'],
    ]) {
        test(`is missed where a shard of ${id} is gone, runs twice, or is of another total`, () => {
            const after = (edit) => {
                const jobs = changed((all) => {
                    const { steps, strategy } = all[id];
                    const running = steps.find(({ run = '' }) => run.includes(' --shard='));
                    edit(strategy.matrix.include, running, steps);
                });
                return misplaced(jobs);
            };
            const shard = (which, times) => `${suite} shard ${which}: ${times} times`;
            assert.deepEqual(
                after((include) => include.pop()),
                [shard('2/2', 0)],
            );
            assert.deepEqual(
                after((include) => (include[1].shard = 1)),
                [shard('1/2', 2), shard('2/2', 0)],
            );
            assert.deepEqual(
                after((_, running) => (running.run = running.run.replace(/2$/, '3'))),
                [shard('3/3', 0)],
            );
            assert.deepEqual(
                after((_, running, steps) =>
                    steps.push({ run: running.run.replace(/ --shard=.*/, '') }),
                ),
                [`${suite}: 2 times`],
            );
        });
    }

    test('is missed where its shards are not joined, or twice', () => {
        const joining = (edit) => {
            const jobs = changed((all) => {
                const { steps } = all['nest-coverage'];
                edit(
                    steps,
                    steps.find(({ run = '' }) => run.includes(' --join=')),
                );
            });
            return misplaced(jobs);
        };
        const joined = (times) => [`@saasicat/nest test joined: ${times} times`];
        assert.deepEqual(
            joining((steps, step) => steps.splice(steps.indexOf(step), 1)),
            joined(0),
        );
        assert.deepEqual(
            joining((steps, step) => steps.push(step)),
            joined(2),
        );
        assert.deepEqual(
            joining((_, step) => (step.run += ' --list')),
            joined(0),
        );
    });

    test('is missed where its part of the matrix is gone', () => {
        const without = (part) =>
            changed((all) => {
                const matrix = matrixOf(all);
                matrix.include = matrix.include.filter((one) => one.part !== part);
            });
        assert.deepEqual(misplaced(without('adapter-drizzle')), [
            '@saasicat/adapter-drizzle test: 0 times',
            '@saasicat/adapter-drizzle test:integration: 0 times',
        ]);
        assert.deepEqual(misplaced(without('migrations and notes app')).sort(), [
            '@saasicat/spec test:integration: 0 times',
            'notesapp-example test:integration: 0 times',
        ]);
    });

    test('is seen where a second part runs it too', () => {
        const measuredToo = changed((all) => {
            const { steps } = all['build-and-test'];
            const step = steps.find(({ run = '' }) => run.startsWith('pnpm run coverage '));
            step.run = step.run.replace(',adapter-drizzle', '');
        });
        assert.deepEqual(misplaced(measuredToo), ['@saasicat/adapter-drizzle test: 2 times']);
        const withItsContract = changed((all) => {
            const [prisma, drizzle] = matrixOf(all).include;
            drizzle.suites = prisma.suites.replace('=adapter-prisma', '=adapter-prisma,core');
        });
        assert.deepEqual(misplaced(withItsContract).sort(), [
            '@saasicat/adapter-drizzle test: 0 times',
            '@saasicat/adapter-drizzle test:integration: 0 times',
            '@saasicat/adapter-prisma test: 2 times',
            '@saasicat/adapter-prisma test:integration: 2 times',
            '@saasicat/core test: 2 times',
        ]);
    });

    test('is missed where what needs a database gets none', () => {
        const jobs = changed((all) => {
            for (const step of all['persistence-contract'].steps) delete step.env;
        });
        assert.deepEqual(
            misplaced(jobs),
            WITH_DATABASE.map((suite) => `${suite}: 0 times`),
        );
    });

    test('is missed where its package is misspelled', () => {
        const ratchet = changed((all) => {
            matrixOf(all).include[0].suites = `${RATCHET} --only=adapter-prsima`;
        });
        assert.throws(
            () => misplaced(ratchet),
            /names no package it can measure: "adapter-prsima"/,
        );
        const filter = changed((all) => {
            const step = all['build-and-test'].steps.find(
                ({ run }) => run === 'pnpm --filter notesapp-example test',
            );
            step.run = 'pnpm --filter notesapp-exmaple test';
        });
        assert.deepEqual(misplaced(filter), [
            'notesapp-example test: 0 times',
            'notesapp-exmaple test: 1 times',
        ]);
    });

    test('is missed where its failure is passed over, or its step asks for something else', () => {
        const step = (all) =>
            all['component-tests'].steps.find(({ run = '' }) =>
                run.endsWith('ui-vue test:component'),
            );
        const expected = ['@saasicat/ui-vue test:component: 0 times'];
        const forgiven = changed((all) => (step(all).run += ' || true'));
        for (const option of [' --list', ' --update']) {
            const jobs = changed((all) => {
                const { steps } = all['build-and-test'];
                steps.find(({ run = '' }) => run.startsWith('pnpm run coverage ')).run += option;
            });
            assert.ok(misplaced(jobs).includes('@saasicat/core test: 0 times'), option);
        }
        const conditional = changed((all) => (step(all).if = "${{ matrix.part == 'none' }}"));
        const shell = 'bash {0} || true';
        const inAShell = changed((all) => (step(all).shell = shell));
        const inTheShellOfItsJob = changed(
            (all) => (all['component-tests'].defaults = { run: { shell } }),
        );
        assert.deepEqual(misplaced(forgiven), expected);
        assert.deepEqual(misplaced(conditional), expected);
        assert.deepEqual(misplaced(inAShell), expected);
        assert.deepEqual(
            misplaced(inTheShellOfItsJob).filter((suite) => expected.includes(suite)),
            expected,
        );
    });

    test('is missed where no step before it is the one its condition asks about', () => {
        const preparing = ({ id }) => id === 'prepared';
        const nest = ['@saasicat/nest test: 0 times', '@saasicat/nest test joined: 1 times'];
        const gone = changed((all) => delete all['nest-suite'].steps.find(preparing).id);
        assert.deepEqual(misplaced(gone), nest);
        const behind = changed((all) => {
            const { steps } = all['nest-suite'];
            steps.push(...steps.splice(steps.findIndex(preparing), 1));
        });
        assert.deepEqual(misplaced(behind), nest);
        const misspelled = changed((all) => {
            all['persistence-contract'].steps.find(preparing).id = 'prepare';
        });
        const missed = misplaced(misspelled);
        for (const suite of WITH_DATABASE) assert.ok(missed.includes(`${suite}: 0 times`), suite);
    });
});

const parts = partsOf(workflow);

describe('the parts of CI', () => {
    const twice = (names) => names.filter((name, at) => names.indexOf(name) !== at);

    test('have a name each, so a red one says which', () => {
        assert.deepEqual(twice(parts.map(({ name }) => name)), []);
    });

    test('upload no artifact under the name of another, which would fail the second', () => {
        const artifacts = parts
            .flatMap(({ steps }) => steps)
            .filter(({ uses = '' }) => uses.startsWith('actions/upload-artifact@'))
            .map((step) => step.with.name);
        assert.ok(artifacts.length > 1);
        assert.deepEqual(twice(artifacts), []);
    });

    test('run suites that share a database one after the other, each also after a failed one', () => {
        const sharing = parts
            .flatMap(({ steps }) => steps)
            .map(wordsOf)
            .filter((words) => {
                const { names, script } = filtered(words);
                return names.length > 1 && script.startsWith('test');
            });
        assert.ok(sharing.length > 0);
        for (const words of sharing) {
            assert.ok(words.includes('--workspace-concurrency=1'), words.join(' '));
            assert.ok(words.includes('--no-bail'), words.join(' '));
        }
    });
});
