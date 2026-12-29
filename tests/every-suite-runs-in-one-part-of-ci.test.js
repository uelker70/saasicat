// CI divides the suites over jobs that run beside each other, and some of those
// jobs over a matrix. Each suite is run by exactly one part: none by two, which
// would only cost time, and above all none by nobody, which no red job would
// ever say. A suite that itself runs in parts has every one of them once, all of
// the same total, and where the ratchet runs them, one step that joins them: a
// part compares no number.
//
// Both sides are read, not listed. What there is to run is every `test` script
// of a workspace package and every directory `tests/integration`; what a step
// measures is asked of `scripts/coverage-ratchet.mjs` itself, with the arguments
// and the environment that step gives it. A step is understood when it calls the
// ratchet or `pnpm --filter <package> <script>`, with nothing behind it but a
// shard: whatever else a suite is wrapped in leaves it without a part here. So
// does a key of the
// step that is not named below, and a condition on a step that is not there.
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
const WITHOUT_DATABASE = packages.flatMap(({ name, scripts = {} }) =>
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

/** A suite, or one part of it, or the step that joins its parts. */
const labelOf = (suite, detail) => (detail ? `${suite}, ${detail}` : suite);
const JOINED = 'its parts joined';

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
            const [measured, detail] = line.split(', ');
            const [dir, contract] = measured.split(' (');
            const suite = `${inPackages(dir).name} ${contract ? 'test:integration' : 'test'}`;
            return labelOf(suite, detail);
        });
}

const { coverage } = JSON.parse(read('package.json')).scripts;
const wordsOf = ({ run = '' }) => run.trim().replaceAll('"', '').split(/\s+/);

const SHARD = '--shard=';

/** The packages and the script of `pnpm [options] --filter <package> … <script> [--shard=1/2]`. */
function filtered(words) {
    if (words[0] !== 'pnpm') return { names: [], script: '' };
    const names = words.filter((_, at) => words[at - 1] === '--filter');
    const shard = words.at(-1).startsWith(SHARD) ? words.at(-1).slice(SHARD.length) : null;
    return {
        names,
        script: words.at(shard ? -2 : -1),
        part: shard && `shard ${shard.replace('/', ' of ')}`,
    };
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
            return measuredBy(words.slice(own.length), step.env);
        }
    }
    const { names, script, part } = filtered(words);
    return /^test(:|$)/.test(script) && !NO_SUITE.includes(script)
        ? names.map((name) => labelOf(`${name} ${script}`, part))
        : [];
}

/**
 * What a suite asks of CI: to run once, or where it is divided, each part of the
 * total once. The total is that of the first part found, so one of another total
 * is a part too many.
 */
function wantedOf(suite, found) {
    const divided = found
        .map((label) => label.split(', '))
        .find(([own, part]) => own === suite && part);
    if (!divided) return [suite];
    const [kind, , , total] = divided[1].split(' ');
    return Array.from({ length: Number(total) }, (_, at) =>
        labelOf(suite, `${kind} ${at + 1} of ${total}`),
    );
}

/** Every suite `jobs` do not run exactly once where it belongs, with how often they do. */
function misplaced(jobs) {
    const steps = partsOf({ jobs }).flatMap((part) =>
        part.steps.filter((step, at) => counts(step, part.steps.slice(0, at))),
    );
    const hasDatabase = (step) => step.env?.SAASICAT_TEST_DATABASE_URL !== undefined;
    const joins = (label) => label.endsWith(JOINED);
    const runs = (step) => suitesOf(step).filter((label) => !joins(label));
    const without = steps.filter((step) => !hasDatabase(step)).flatMap(runs);
    // Beside a package's contract the ratchet measures its unit suite once more,
    // as the lower of its two numbers. That is no part of its own; the suite of
    // a package without a contract there is one too many.
    const isAPartsOwn = (suite, _, suites) => !suites.includes(`${suite}:integration`);
    const withOne = steps.filter(hasDatabase).flatMap((step) => runs(step).filter(isAPartsOwn));

    const counted = (expected, found, where) =>
        [...new Set([...expected, ...found])]
            .map((label) => [
                label,
                found.filter((one) => one === label).length,
                expected.includes(label) ? 1 : 0,
            ])
            .filter(([, times, wanted]) => times !== wanted)
            .map(([label, times]) => `${label}: ${times} times${where}`);
    const wanted = (suites, found) => suites.flatMap((suite) => wantedOf(suite, found));
    // A part of the ratchet compares no number, so its suite is joined once. It
    // needs no database for that: it reads what the parts left.
    const unjoined = [...without, ...withOne]
        .map((label) => label.split(', part '))
        .filter(([, part]) => part)
        .map(([suite]) => labelOf(suite, JOINED));
    return [
        ...counted(wanted(WITHOUT_DATABASE, without), without, ' without a database'),
        ...counted(wanted(WITH_DATABASE, withOne), withOne, ' with a database'),
        ...counted([...new Set(unjoined)], steps.flatMap(suitesOf).filter(joins), ''),
    ];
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
            measured.filter((suite) => !WITHOUT_DATABASE.includes(suite)),
            [],
        );
        assert.ok(WITH_DATABASE.length >= 4, `only ${WITH_DATABASE.join(', ')}`);
    });

    test('is run by exactly one part, where it has the database it needs', () => {
        assert.deepEqual(misplaced(workflow.jobs), []);
    });

    test('is missed where its job is gone', () => {
        const jobs = changed((all) => delete all['nest-suite']);
        assert.deepEqual(misplaced(jobs), [
            '@saasicat/nest test: 0 times without a database',
            '@saasicat/nest test, its parts joined: 1 times',
        ]);
    });

    test('is missed where one of its parts is gone, runs twice, or counts another total', () => {
        const parts = (job, edit) => misplaced(changed((all) => edit(all[job].strategy.matrix)));
        const [nest, e2e] = ['@saasicat/nest test, part', '@saasicat/ui-vue test:e2e, shard'];
        const gone = ({ include }) => include.pop();
        assert.deepEqual(parts('nest-suite', gone), [`${nest} 2 of 2: 0 times without a database`]);
        assert.deepEqual(parts('e2e', gone), [`${e2e} 2 of 2: 0 times without a database`]);
        const doubled = ({ include }) => (include[1].number = 1);
        assert.deepEqual(parts('nest-suite', doubled), [
            `${nest} 1 of 2: 2 times without a database`,
            `${nest} 2 of 2: 0 times without a database`,
        ]);
        const inThree = changed((all) => {
            const { steps } = all.e2e;
            steps.at(-1).run = steps.at(-1).run.replace(/2$/, '3');
        });
        assert.deepEqual(misplaced(inThree), [`${e2e} 3 of 3: 0 times without a database`]);
        const ofAnother = ({ include }) => {
            include[1].suites = include[1].suites.replace('2/2', '2/3');
        };
        const prisma = '@saasicat/adapter-prisma test:integration, part';
        assert.deepEqual(parts('persistence-contract', ofAnother), [
            `${prisma} 2 of 2: 0 times with a database`,
            `${prisma} 2 of 3: 1 times with a database`,
        ]);
    });

    test('is missed where nothing joins its parts, or two steps do', () => {
        const joining = (edit) =>
            misplaced(changed((all) => edit(all['coverage-of-the-parts'].strategy.matrix)));
        const prisma = '@saasicat/adapter-prisma test:integration, its parts joined';
        assert.deepEqual(
            joining(({ include }) => include.pop()),
            [`${prisma}: 0 times`],
        );
        assert.deepEqual(
            joining(({ include }) => include.push({ package: 'adapter-prisma' })),
            [`${prisma}: 2 times`],
        );
        assert.deepEqual(
            joining(({ include }) => include.push({ package: 'core' })),
            ['@saasicat/core test, its parts joined: 1 times'],
        );
    });

    test('is missed where its part of the matrix is gone', () => {
        const without = (part) =>
            changed((all) => {
                const matrix = matrixOf(all);
                matrix.include = matrix.include.filter((one) => one.part !== part);
            });
        assert.deepEqual(misplaced(without('adapter-drizzle')), [
            '@saasicat/adapter-drizzle test:integration: 0 times with a database',
        ]);
        assert.deepEqual(misplaced(without('migrations and notes app')).sort(), [
            '@saasicat/spec test:integration: 0 times with a database',
            'notesapp-example test:integration: 0 times with a database',
        ]);
    });

    test('is seen where a second part runs it too', () => {
        const jobs = changed((all) => {
            const migrations = matrixOf(all).include.at(-1);
            migrations.suites = `${RATCHET} --only=adapter-drizzle,nest`;
        });
        assert.deepEqual(misplaced(jobs).sort(), [
            '@saasicat/adapter-drizzle test:integration: 2 times with a database',
            '@saasicat/nest test: 1 times with a database',
            '@saasicat/spec test:integration: 0 times with a database',
            'notesapp-example test:integration: 0 times with a database',
        ]);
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
            'notesapp-example test: 0 times without a database',
            'notesapp-exmaple test: 1 times without a database',
        ]);
    });

    test('is missed where its failure is passed over, or its step asks for something else', () => {
        const step = (all) =>
            all['component-tests'].steps.find(({ run = '' }) =>
                run.endsWith('ui-vue test:component'),
            );
        const expected = ['@saasicat/ui-vue test:component: 0 times without a database'];
        const forgiven = changed((all) => (step(all).run += ' || true'));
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
        const nest = [
            '@saasicat/nest test: 0 times without a database',
            '@saasicat/nest test, its parts joined: 1 times',
        ];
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
        assert.deepEqual(misplaced(misspelled), [
            ...WITH_DATABASE.map((suite) => `${suite}: 0 times with a database`),
            '@saasicat/adapter-prisma test:integration, its parts joined: 1 times',
        ]);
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
