// The checks that run no suite are jobs of their own beside the suites, so what
// they find is known within minutes. One run names everything that is red: in a
// job each check runs also after an earlier one failed, and a job that fails ends
// no other one. That no job waits for the checks is held by
// `a-push-to-main-skips-only-what-a-pull-request-tested.test.js`.
//
// Which commands are checks is read from the scripts: in the root `package.json`
// every linter, the typecheck, the formatting, the repository's own tests and the
// guard of the requirements, in a package the check of the source it ships. A new
// one that CI does not run fails here. Three checks are no script of their own and
// are named below.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

const { scripts } = JSON.parse(read('package.json'));
const workflow = parse(read('.github/workflows/ci.yml'));
const jobs = Object.entries(workflow.jobs);

const says = (run, command) => ` ${run.replace(/\s+/g, ' ')} `.includes(` ${command} `);

const checks = [
    ...Object.keys(scripts)
        .filter((name) => /^(lint|typecheck|format:check|test:repo|requirements:guard)/.test(name))
        .filter((name) => !name.endsWith(':update'))
        .map((name) => [`pnpm run ${name}`, scripts[name]]),
    ...readdirSync(new URL('../packages', import.meta.url))
        .map((name) => JSON.parse(read(`packages/${name}/package.json`)))
        .filter((manifest) => manifest.scripts?.['test:shipped-source'])
        .map(({ name }) => [`pnpm --filter ${name} test:shipped-source`]),
    ['node scripts/oxlint-gegenprobe.mts'],
    ['node packages/cli/bin/saasicat.js schema check'],
    ['pnpm dlx jscpd@4'],
    ['pnpm dlx jscpd@4 -c .jscpd.tests.json'],
];
const stepsThatRun = (commands) =>
    jobs.flatMap(([name, { steps }]) =>
        steps
            .filter(({ run = '' }) => commands.some((command) => says(run, command)))
            .map((step) => ({ job: name, ...step })),
    );
const checkSteps = checks.flatMap(stepsThatRun);
const checkJobs = new Set(checkSteps.map(({ job }) => job));

const SUITES = ['coverage', 'test:component', 'test:integration', 'test:e2e'];
const isSuite = ({ run = '' }) => run.split(/\s+/).some((word) => SUITES.includes(word));

describe('the checks that run no suite', () => {
    test('are each run, in one job without a suite', () => {
        assert.ok(scripts.typecheck && scripts.lint);
        const withSuites = jobs
            .filter(([, { steps }]) => steps.some(isSuite))
            .map(([name]) => name);
        assert.ok(withSuites.length > 0);
        const misplaced = checks
            .map((commands) => [
                commands[0],
                [...new Set(stepsThatRun(commands).map((s) => s.job))],
            ])
            .filter(([, where]) => where.length !== 1 || withSuites.includes(where[0]));
        assert.deepEqual(misplaced, []);
    });

    test('fail their job when they fail', () => {
        // A `||` inside `${{ }}` is the workflow's, not the shell's.
        const forgives = (run) => /\|\||;|\bset \+e\b/.test(run.replace(/\$\{\{[^}]*\}\}/g, ''));
        const forgiven = checkSteps
            .filter((step) => step['continue-on-error'] || forgives(step.run))
            .map(({ job, name }) => `${job}: ${name}`);
        assert.deepEqual(forgiven, []);
        assert.deepEqual(
            [...checkJobs].filter((name) => workflow.jobs[name]['continue-on-error']),
            [],
        );
    });

    test('compare with `main` where they ask what changed', () => {
        const [guard] = stepsThatRun(['pnpm run requirements:guard']);
        assert.ok(says(guard.run, '-- --head ${{ github.event.pull_request.head.sha ||'));
        const checkout = workflow.jobs[guard.job].steps.find(({ uses = '' }) =>
            uses.startsWith('actions/checkout@'),
        );
        assert.equal(checkout.with['fetch-depth'], 0);
    });
});

describe('a check that fails', () => {
    const RUNS_ON = "${{ !cancelled() && steps.prepared.outcome == 'success' }}";
    const afterItsPreparation = ({ steps }) =>
        steps.slice(steps.findIndex(({ id }) => id === 'prepared') + 1);

    test('keeps no later one of its job from running', () => {
        const several = jobs.filter(([, { steps }]) => steps.some(({ id }) => id === 'prepared'));
        const silenced = several.flatMap(([name, job]) =>
            afterItsPreparation(job)
                .filter((step) => step.run && step.if !== RUNS_ON)
                .map((step) => `${name}: ${step.name}`),
        );
        assert.deepEqual(silenced, []);
        // `duplication` has nothing to prepare: its second step runs always.
        const unprepared = [...checkJobs].filter(
            (name) => !several.some(([prepared]) => prepared === name),
        );
        assert.deepEqual(unprepared, ['duplication']);
        const [first, ...later] = checkSteps.filter(({ job }) => job === 'duplication');
        assert.equal(first.if, undefined);
        assert.ok(
            later.filter((step) => step.name !== first.name).every((s) => s.if === 'always()'),
        );
    });
});

describe('a job that fails', () => {
    test('ends no other one', () => {
        const mayCancel = (permissions) =>
            permissions !== undefined &&
            (typeof permissions !== 'object' || permissions.actions === 'write');
        const ending = jobs
            .filter(
                ([, { permissions, strategy, concurrency }]) =>
                    mayCancel(permissions) ||
                    concurrency !== undefined ||
                    (strategy && strategy['fail-fast'] !== false),
            )
            .map(([name]) => name);
        assert.deepEqual(ending, []);
        assert.deepEqual(workflow.permissions, { contents: 'read' });
    });
});
