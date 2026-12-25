// The checks that run no suite are jobs of their own beside the suites, so what
// they find is known within minutes. A job that fails ends no other one: one run
// names everything that is red, and a job run again leaves those that passed as
// they are. That no job waits for the checks is held by
// `a-push-to-main-skips-only-what-a-pull-request-tested.test.js`.
//
// Which commands are checks is read from the root `package.json`: every linter,
// the typecheck, the formatting, the repository's own tests and the guard of the
// requirements. A new one that CI does not run fails here.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

const { scripts } = JSON.parse(read('package.json'));
const workflow = parse(read('.github/workflows/ci.yml'));
const jobs = Object.entries(workflow.jobs);

const checkScripts = Object.keys(scripts).filter(
    (name) =>
        /^(lint|typecheck|format:check|test:repo|requirements:guard)/.test(name) &&
        !name.endsWith(':update'),
);
const runs =
    (script) =>
    ({ run = '' }) =>
        run.split(/\s+/).includes(script) || run.includes(scripts[script]);
const jobsThatRun = (script) =>
    jobs.filter(([, { steps }]) => steps.some(runs(script))).map(([name]) => name);

const SUITES = ['coverage', 'test:component', 'test:integration', 'test:e2e'];
const isSuite = ({ run = '' }) => run.split(/\s+/).some((word) => SUITES.includes(word));

describe('the checks that run no suite', () => {
    test('are each run once, in a job without one', () => {
        assert.ok(checkScripts.includes('typecheck') && checkScripts.includes('lint'));
        const withSuites = jobs
            .filter(([, { steps }]) => steps.some(isSuite))
            .map(([name]) => name);
        assert.ok(withSuites.length > 0);
        const misplaced = checkScripts
            .map((script) => [script, jobsThatRun(script)])
            .filter(([, where]) => where.length !== 1 || withSuites.includes(where[0]));
        assert.deepEqual(misplaced, []);
    });
});

describe('a job that fails', () => {
    test('ends no other one', () => {
        const ending = jobs
            .filter(
                ([, { permissions, strategy }]) =>
                    permissions?.actions === 'write' ||
                    (strategy && strategy['fail-fast'] !== false),
            )
            .map(([name]) => name);
        assert.deepEqual(ending, []);
        assert.deepEqual(workflow.permissions, { contents: 'read' });
    });
});
