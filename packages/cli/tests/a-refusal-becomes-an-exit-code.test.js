// What the exit code of an operator's command says of a refusal by one of the
// platform's services, whichever command it is: a conflict, a service that did
// not answer, any other refusal — and that a failure nobody expected is passed
// on as it is, for the application's entry point to end with its own code.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';

import { InstallationCliFlow, MaintenanceCliFlow } from '../dist/index.js';
import { cliErrorOf, recordingContext } from './helpers/operator-cli.js';

const SENTENCE = 'A sentence for the operator.';

/** What each command comes to where its service throws `thrown`. */
const COMMANDS = {
    'installation mark': (thrown) =>
        new InstallationCliFlow(recordingContext(), {
            mark: async () => {
                throw thrown;
            },
        }).mark('probe', { yes: true }),
    'maintenance on': (thrown) =>
        new MaintenanceCliFlow(recordingContext(), {
            lock: async () => {
                throw thrown;
            },
        }).on({ yes: true, until: '2026-10-02T23:00+02:00' }),
};

const refused = (status, code = 'SOME_CODE') =>
    new HttpException({ ...(code && { code }), message: SENTENCE }, status);

for (const [name, run] of Object.entries(COMMANDS)) {
    describe(`${name}, refused by its service`, () => {
        for (const [status, exitCode] of [
            [400, 1],
            [404, 1],
            [409, 6],
            [422, 1],
            [503, 4],
        ]) {
            test(`with ${status} and a code ends with exit code ${exitCode}, the code and the sentence`, async () => {
                const error = await cliErrorOf(() => run(refused(status)));
                assert.deepEqual(
                    [error.code, error.message, error.exitCode],
                    ['SOME_CODE', SENTENCE, exitCode],
                );
            });
        }

        for (const [what, thrown] of [
            ['with 503 and no code', refused(503, null)],
            ['with 500 and a code', refused(500)],
            ['with 502 and a code', refused(502)],
            ['with 504 and a code', refused(504)],
            ['with no status', new TypeError('not a refusal')],
        ]) {
            test(`${what} is passed on as it is`, async () => {
                await assert.rejects(run(thrown), (error) => error === thrown);
            });
        }
    });
}
