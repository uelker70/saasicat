// The checks that run no suite are jobs of their own beside the suites, so what
// they find is known within minutes. One run names everything that is red: in a
// job each check runs also after an earlier one failed, and a job that fails ends
// no other one. That no job waits for the checks is held by
// `a-push-to-main-skips-only-what-a-pull-request-tested.test.js`.
//
// Which commands are checks is read from the scripts: in the root `package.json`
// every linter, the typechecks, the formatting, the repository's own tests and
// the guard of the requirements, in a package the check of the source it ships. A
// new one that CI does not run fails here. Four are no script of their own and
// are named below.
//
// A job that checks is held to one shape instead of a list of what would switch
// a check off: the steps that prepare it, then one check a step, its command to
// the letter, and no key but those below. Whatever else forgives a failure is
// refused unnamed. A job that needs another key or option gets it here, where
// somebody asks whether a check can still fail with it.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

const { scripts } = JSON.parse(read('package.json'));
const workflow = parse(read('.github/workflows/ci.yml'));
const jobs = Object.entries(workflow.jobs);

/** Without the head the guard judges the merge GitHub made, which it skips. */
const OPTIONS = {
    'requirements:guard': ' -- --head ${{ github.event.pull_request.head.sha || github.sha }}',
};

const checks = [
    ...Object.keys(scripts)
        .filter((name) => /^(lint|typecheck|format:check|test:repo|requirements:guard)/.test(name))
        .filter((name) => !name.endsWith(':update'))
        .map((name) => [
            `pnpm run ${name}${OPTIONS[name] ?? ''}`,
            scripts[name],
            `pnpm exec ${scripts[name]}`,
        ]),
    ...readdirSync(new URL('../packages', import.meta.url))
        .map((name) => JSON.parse(read(`packages/${name}/package.json`)))
        .filter((manifest) => manifest.scripts?.['test:shipped-source'])
        .map(({ name }) => [`pnpm --filter ${name} test:shipped-source`]),
    ['node scripts/oxlint-gegenprobe.mts'],
    [
        'node packages/cli/bin/saasicat.js schema check --prisma-schema=examples/notesapp/prisma/schema.prisma --serves-tenants',
    ],
    ['pnpm dlx jscpd@4'],
    ['pnpm dlx jscpd@4 -c .jscpd.tests.json'],
];

const PREPARATIONS = ['pnpm install --frozen-lockfile', 'pnpm -r build'];
const JOB_KEYS = ['if', 'name', 'needs', 'runs-on', 'steps', 'timeout-minutes'];
const STEP_KEYS = ['id', 'if', 'name', 'run', 'timeout-minutes', 'uses', 'with'];

const is =
    (commands) =>
    ({ run = '' }) =>
        commands.includes(run.trim());
const isACheck = (step) => checks.some((commands) => is(commands)(step));
const checkJobs = jobs.filter(([, { steps }]) => steps.some(isACheck));

const RUNS_ON = "${{ !cancelled() && steps.prepared.outcome == 'success' }}";
/** The steps up to the one that prepares the job, and those after it. */
const cut = ({ steps }) => {
    const prepared = steps.findIndex(({ id }) => id === 'prepared') + 1;
    return { preparing: steps.slice(0, prepared), after: steps.slice(prepared) };
};
const prepared = jobs.filter(([, job]) => cut(job).preparing.length > 0);
const named = (entries) => entries.map(([name]) => name);

describe('the checks that run no suite', () => {
    test('are each run by one step', () => {
        assert.ok(scripts.typecheck && scripts.lint);
        const found = checks.map((commands) => [
            commands[0],
            jobs.flatMap(([, { steps }]) => steps).filter(is(commands)).length,
        ]);
        assert.deepEqual(
            found.filter(([, steps]) => steps !== 1),
            [],
        );
    });

    test('share their jobs with nothing else, a suite least of all', () => {
        assert.deepEqual(named(checkJobs), ['duplication', 'source-checks', 'workspace-checks']);
        const others = checkJobs.flatMap(([name, job]) => {
            const { preparing, after } = cut(job);
            return [
                ...preparing.filter((step) => step.run && !is(PREPARATIONS)(step)),
                ...after.filter((step) => step.run && !isACheck(step)),
            ].map((step) => `${name}: ${step.name}`);
        });
        assert.deepEqual(others, []);
    });

    test('are in jobs of one shape, which leaves a failure no way to be forgiven', () => {
        const strange = checkJobs.flatMap(([name, job]) =>
            [
                ...Object.keys(job).filter((key) => !JOB_KEYS.includes(key)),
                ...job.steps.flatMap(Object.keys).filter((key) => !STEP_KEYS.includes(key)),
            ].map((key) => `${name}: ${key}`),
        );
        assert.deepEqual(strange, []);
        assert.equal(workflow.defaults, undefined);
    });

    test('see `main` where they compare the branch with it', () => {
        const [, { steps }] = checkJobs.find(([, job]) =>
            job.steps.some(({ run = '' }) => run.startsWith('pnpm run requirements:guard ')),
        );
        const checkout = steps.find(({ uses = '' }) => uses.startsWith('actions/checkout@'));
        assert.equal(checkout.with['fetch-depth'], 0);
    });
});

describe('a check or a suite that fails', () => {
    test('keeps no later one of its job from running', () => {
        const silenced = prepared.flatMap(([name, job]) =>
            cut(job)
                .after.filter((step) => step.run && step.if !== RUNS_ON)
                .map((step) => `${name}: ${step.name}`),
        );
        assert.deepEqual(silenced, []);
        // `duplication` has nothing to prepare: its second check runs always.
        const unprepared = checkJobs.filter(([name]) => !named(prepared).includes(name));
        assert.deepEqual(named(unprepared), ['duplication']);
        assert.deepEqual(
            workflow.jobs.duplication.steps.filter(isACheck).map((step) => step.if),
            [undefined, 'always()'],
        );
    });

    test('is not skipped by a preparation that did not run', () => {
        const optional = prepared.flatMap(([name, job]) =>
            cut(job)
                .preparing.filter(
                    (step) => 'if' in step || 'continue-on-error' in step || isACheck(step),
                )
                .map((step) => `${name}: ${step.name}`),
        );
        assert.deepEqual(optional, []);
    });
});

describe('a job that fails', () => {
    test('fails the run', () => {
        // Only the lookup of a tested tree is forgiven: every job runs without it.
        const forgiven = jobs.flatMap(([name, job]) =>
            [job, ...job.steps]
                .filter((part) => 'continue-on-error' in part)
                .map((part) => `${name}: ${part.id ?? part.name}`),
        );
        assert.deepEqual(forgiven, ['tested-before: lookup']);
    });

    test('ends no other one', () => {
        const mayCancel = (permissions) =>
            permissions !== undefined &&
            (typeof permissions !== 'object' || permissions.actions === 'write');
        const ending = jobs.filter(
            ([, { permissions, strategy, concurrency }]) =>
                mayCancel(permissions) ||
                concurrency !== undefined ||
                (strategy && strategy['fail-fast'] !== false),
        );
        assert.deepEqual(named(ending), []);
        assert.deepEqual(workflow.permissions, { contents: 'read' });
    });
});
