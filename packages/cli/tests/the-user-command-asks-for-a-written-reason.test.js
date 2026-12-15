// What `<app> user …` asks for before it changes somebody's access: a written
// reason, before the application or the second factor is asked anything, and
// kept in the audit entry as it was written. The real command over a recording
// CLI context and a recording user store.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { UserCommands } from '../dist/index.js';
import { cliErrorOf, outcomeOf, recordingContext } from './helpers/operator-cli.js';

const PERSON = { id: 'user-anna', email: 'anna@example.com' };
const REASON = '  Locked out after a phone change, ticket 42 ';

function setUp() {
    const ctx = recordingContext();
    const called = [];
    const users = {
        async triggerPasswordReset(email) {
            called.push(['triggerPasswordReset', email]);
            return { user: PERSON };
        },
        async deactivate(email, reason) {
            called.push(['deactivate', email, reason]);
            return PERSON;
        },
        async reassignTenantAdmin(slug, email) {
            called.push(['reassignTenantAdmin', slug, email]);
            return { user: PERSON, tenantId: 'tenant-7', created: false, previousRole: 'MEMBER' };
        },
    };
    return { command: new UserCommands(ctx, users), ctx, called };
}

const WITHOUT_A_REASON = [
    ['without --reason', undefined],
    ['with an empty --reason', ''],
    ['with a --reason of blanks', ' \t '],
];

/** The refusal of `args` given `reason`, and what was asked and written before it. */
async function refusalOf(args, reason) {
    const { command, ctx, called } = setUp();
    const error = await cliErrorOf(() => command.run(args, { reason, to: PERSON.email }));
    return { error, asked: ctx.asked, logged: ctx.logged, called };
}

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('a password reset and a deactivation are given a written reason', () => {
    for (const sub of ['reset-password', 'deactivate']) {
        for (const [what, reason] of WITHOUT_A_REASON) {
            test(`user ${sub} ${what} is refused before the application or the second factor is asked`, async () => {
                const { error, asked, logged, called } = await refusalOf(
                    [sub, PERSON.email],
                    reason,
                );

                assert.deepEqual([error.code, error.exitCode], ['MISSING_FLAG', 1]);
                assert.match(error.message, /^--reason/);
                assert.deepEqual(asked, ['identity', 'super-admin']);
                assert.deepEqual([called, logged], [[], []]);
            });
        }
    }

    test('user reset-password keeps the reason as written in its audit entry', async () => {
        const { command, ctx, called } = setUp();

        const { error } = await outcomeOf(command, { reason: REASON }, [
            'reset-password',
            'Anna@Example.com',
        ]);

        assert.equal(error, null);
        assert.deepEqual(called, [['triggerPasswordReset', PERSON.email]]);
        assert.deepEqual(
            ctx.logged.map(({ action, entityId, changes }) => [action, entityId, changes]),
            [['USER_PASSWORD_RESET_TRIGGERED', PERSON.id, { reason: REASON }]],
        );
    });

    test('user deactivate hands the reason to the application and keeps it in its audit entry', async () => {
        const { command, ctx, called } = setUp();

        const { error } = await outcomeOf(command, { reason: REASON }, [
            'deactivate',
            'Anna@Example.com',
        ]);

        assert.equal(error, null);
        assert.deepEqual(called, [['deactivate', PERSON.email, REASON]]);
        assert.deepEqual(
            ctx.logged.map(({ action, entityId, changes }) => [action, entityId, changes]),
            [['USER_DEACTIVATED', PERSON.id, { reason: REASON, emergency: true }]],
        );
    });
});

describe('an emergency administrator is given a written reason too', () => {
    for (const [what, reason] of WITHOUT_A_REASON) {
        test(`user reassign-admin ${what} is refused before the application or the second factor is asked`, async () => {
            const { error, asked, logged, called } = await refusalOf(
                ['reassign-admin', 'acme'],
                reason,
            );

            assert.deepEqual([error.code, error.exitCode], ['MISSING_FLAG', 1]);
            assert.match(error.message, /^--reason/);
            assert.deepEqual(asked, ['identity', 'super-admin']);
            assert.deepEqual([called, logged], [[], []]);
        });
    }
});
