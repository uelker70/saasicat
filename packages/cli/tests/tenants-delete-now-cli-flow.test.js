// `<app> tenants delete-now`, as an operator runs it: first to see what stands
// and what would go, then with `--apply` to delete, with the second factor and,
// against production, a confirmation.
//
// What may be deleted, when and for which reason is the platform's
// (`TenantOperatorDeletionService`), and the command is tested over that very
// service: here is what it asks for and in which order, what it hands on, what
// it prints and which exit code a script sees.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { OPERATOR_DELETION_CATEGORIES } from '@saasicat/core';

import {
    KEPT,
    NOT_BY_HAND,
    REASON,
    TENANT,
    WEEKS_AFTER,
    WEEKS_BEFORE,
    anInstallation,
    confirming,
    inState,
    stateOf,
    suspend,
} from '../../nest/tests/helpers/operator-deletion.js';
import {
    DAY,
    DELETES_ON,
    ENDED_AT,
    leaveAChangeDue,
    workedOut,
} from '../../nest/tests/helpers/tenant-deletion.js';
import { outcomeOf } from './helpers/operator-cli.js';
import {
    ACTOR,
    CONFIRMED,
    STEPS,
    assertSays,
    deletingIn,
    namesAPerson,
    nextCallIn,
} from './helpers/tenants-cli.js';

const SLUG = TENANT.slug;

/** What the operator types to confirm `preview`, with `given` in place of some of it. */
const typed = (preview, given = {}) => ({
    apply: true,
    yes: true,
    preview: preview.digest,
    name: TENANT.name,
    category: 'authority-order',
    reason: REASON,
    ...given,
});

/** The preview the service answers now, without the command. */
const standing = (tenant, at = WEEKS_BEFORE) => tenant.operator.preview(TENANT, at);

/** An export the tenant's administrator took at `downloadedAt`. */
const downloaded = (tenant, downloadedAt, downloadedBy = 'web:anna@weber.example:session-9') =>
    tenant.ends.recordExportDownload({
        tenantId: TENANT.id,
        subscriptionId: `subscription-${TENANT.id}`,
        downloadedAt,
        downloadedBy,
        downloadedByUserId: 'user-anna',
        size: 48211,
    });

/** The kinds of reason `text` lists, each a line with what it means after it. */
const kindsIn = (text) =>
    text
        .split('\n')
        .map((line) => line.trim().split('  ')[0])
        .filter((word) => OPERATOR_DELETION_CATEGORIES.includes(word));

/** A tenant suspended before its day and found held by the run on it. */
async function heldPastItsDay() {
    const tenant = await anInstallation();
    await suspend(tenant);
    assert.deepEqual(await tenant.run.deleteDue(DAY), { deleted: 0, halted: 1, failed: 0 });
    return tenant;
}

/** Runs the command and asserts that it was refused with `code` and `exitCode`, writing nothing. */
async function assertRefused(tenant, command, flags, { code, exitCode, args = [SLUG] }) {
    const before = await stateOf(tenant);
    const { stdout, error } = await outcomeOf(command, flags, args);
    assert.ok(error, `was not refused but printed:\n${stdout}`);
    assert.deepEqual([error.code, error.exitCode], [code, exitCode], error.stack);
    assert.deepEqual(await stateOf(tenant), before, 'a refusal writes nothing');
    return { stdout, error };
}

describe('looking at a deletion before it is begun', () => {
    test('shows what stands and what would go, asks for the identity alone and writes nothing', async () => {
        const tenant = await anInstallation();
        await downloaded(tenant, new Date('2026-11-03T08:12:00.000Z'));
        const before = await stateOf(tenant);
        const { ctx, calls, command } = deletingIn(tenant);

        const { stdout, error } = await outcomeOf(command, {}, [SLUG]);

        assert.equal(error, null);
        const { digest } = await standing(tenant);
        assertSays(stdout, [
            'Fahrschule Weber',
            `weber (id t1)`,
            `${DELETES_ON}, not reached yet`,
            'nothing is written',
            '2026-10-31 13:00:00',
            '2026-11-03 09:12:00',
            '48211 bytes',
            'Receipts: 412',
            'Contracts: 3',
            'Europe/Berlin',
            'cannot be undone',
            'names nobody',
        ]);
        assert.equal(
            nextCallIn(stdout),
            `<app> tenants delete-now weber --apply --preview ${digest} --name "" --category "" --reason ""`,
        );
        assert.deepEqual(ctx.asked, ['identity', 'super-admin', 'tenant', 'preview']);
        assert.equal(calls.at(-1).given[0].id, TENANT.id);
        assert.deepEqual(await stateOf(tenant), before);
    });

    test('deletes nothing without --apply, whatever else is typed', async () => {
        const tenant = await anInstallation();
        const { ctx, command } = deletingIn(tenant);
        const flags = { ...typed(await standing(tenant)), apply: undefined };

        assert.equal((await outcomeOf(command, flags, [SLUG])).error, null);

        assert.deepEqual(tenant.records.deletions, []);
        assert.equal(ctx.asked.at(-1), 'preview');
    });

    test('names the kinds of reason that can be given now, each with what it means', async () => {
        const early = await anInstallation();
        const { stdout } = await outcomeOf(deletingIn(early).command, {}, [SLUG]);
        assert.deepEqual(kindsIn(stdout), (await standing(early)).categories);
        assert.ok(!kindsIn(stdout).includes('due'));

        const held = await heldPastItsDay();
        const late = await outcomeOf(deletingIn(held, { at: WEEKS_AFTER }).command, {}, [SLUG]);
        assert.deepEqual(kindsIn(late.stdout), (await standing(held, WEEKS_AFTER)).categories);
        assert.ok(kindsIn(late.stdout).includes('due'));
    });

    test('of a tenant held past its day says by what, and since when', async () => {
        const tenant = await heldPastItsDay();
        const { command } = deletingIn(tenant, { at: WEEKS_AFTER });

        const { stdout, error } = await outcomeOf(command, {}, [SLUG]);

        assert.equal(error, null);
        assertSays(stdout, [
            `${DELETES_ON}, which has come`,
            'the operator has suspended it',
            'Held past its day since 2026-12-01',
            'A suspension kept the export from being taken',
        ]);
        assert.ok(nextCallIn(stdout).includes((await standing(tenant, WEEKS_AFTER)).digest));
    });

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('of a tenant whose change of plan is due and not made says what deleting it loses', async () => {
        const tenant = await anInstallation();
        await leaveAChangeDue(tenant, TENANT.id);
        assert.deepEqual(await tenant.run.deleteDue(DAY), { deleted: 0, halted: 1, failed: 0 });
        const { command } = deletingIn(tenant, { at: WEEKS_AFTER });

        const { stdout, error } = await outcomeOf(command, {}, [SLUG]);

        assert.equal(error, null);
        assertSays(stdout, [
            'a change of its plan is due and not made',
            'deleting the tenant loses what it owes from then on',
            'Held past its day since 2026-12-01',
        ]);
        assert.ok(kindsIn(stdout).includes('due'));
    });

    // @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
    const eur = (amountNet) => [{ currency: 'EUR', amountNet }];
    const LOST_SINCE_THE_CHANGE =
        'a change of its plan is due and not made, so nothing is charged since the date of the change';
    for (const { what, open, prepare, says } of [
        {
            what: 'an amount is open',
            open: { charges: eur(49.5) },
            says: [
                'Not charged yet: 49.50 EUR net. Deleting the tenant loses it',
                'unless its account is charged before',
            ],
        },
        {
            what: 'a credit is open',
            open: { charges: eur(-24.5) },
            says: ['Not credited yet: 24.50 EUR net. Deleting the tenant loses it'],
        },
        {
            what: 'an amount is open for a period no renewal opened',
            open: { awaitingRenewal: eur(49) },
            says: [
                'Not renewed and so not charged yet: 49.00 EUR net. Deleting the tenant loses it',
                'unless the renewal catches up before',
            ],
        },
        {
            what: 'an amount is open and a change of its plan is due',
            open: { charges: eur(49.5), awaitingRenewal: eur(49), changeDueSince: new Date(0) },
            prepare: (tenant) => leaveAChangeDue(tenant, TENANT.id),
            says: [
                `Held by: ${LOST_SINCE_THE_CHANGE}`,
                'Not charged yet for the time before the change of its plan: 49.50 EUR net.',
                'Not renewed and so not charged yet for the time before the change of its plan: 49.00 EUR net.',
                'unless the change of its plan and the renewal are made up for before',
            ],
        },
        {
            what: 'an amount is open up to a change of its plan no hold names',
            open: { charges: eur(49.5), changeDueSince: new Date(0) },
            prepare: ({ subscriptions }) => {
                subscriptions.listByIds = async () => [];
            },
            says: [
                'Held by: whether its subscription is a pilot cannot be told',
                `Besides, ${LOST_SINCE_THE_CHANGE}`,
                'Not charged yet for the time before the change of its plan: 49.50 EUR net.',
            ],
        },
    ]) {
        test(`of a tenant of which ${what} says how much deleting it loses`, async () => {
            const tenant = await anInstallation();
            tenant.charges.workOutDueCharges = async () => workedOut(open);
            await prepare?.(tenant);
            const { command } = deletingIn(tenant);

            const { stdout, error } = await outcomeOf(command, {}, [SLUG]);

            assert.equal(error, null);
            assertSays(stdout, says);
        });
    }

    // @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
    test('of a tenant of which nothing is open says nothing of it', async () => {
        const { command } = deletingIn(await anInstallation());

        const { stdout } = await outcomeOf(command, {}, [SLUG]);

        assert.doesNotMatch(stdout, /Not (charged|credited|renewed)/);
    });

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('of a tenant whose account cannot be read says that nobody knows what is lost', async () => {
        const tenant = await anInstallation();
        tenant.charges.break();
        const { command } = deletingIn(tenant, { at: WEEKS_AFTER });

        const { stdout, error } = await outcomeOf(command, {}, [SLUG]);

        assert.equal(error, null);
        assertSays(stdout, [
            'what it still owes cannot be worked out',
            'nobody knows how much; the server log says why',
        ]);
        assert.doesNotMatch(stdout, /Not (charged|credited|renewed)/, 'no amount is claimed');
        assert.ok(kindsIn(stdout).includes('due'));
    });

    test('writes moments as a clock of the installation shows them', async () => {
        const tenant = await anInstallation();
        await downloaded(tenant, new Date('2026-11-08T23:30:00.000Z'));
        const { command } = deletingIn(tenant);

        const { stdout } = await outcomeOf(command, {}, [SLUG]);

        assertSays(stdout, ['2026-11-09 00:30:00']);
        assert.ok(!stdout.includes('2026-11-08'), stdout);
        assert.ok(!stdout.includes(ENDED_AT.toISOString()), stdout);
    });

    test('says so where nobody took the export, nothing holds it and nothing is kept', async () => {
        const tenant = await anInstallation();
        tenant.answer = async () => [];
        const { command } = deletingIn(tenant);

        const { stdout } = await outcomeOf(command, {}, [SLUG]);

        assertSays(stdout, ['nobody has taken it', 'Held by: nothing', 'nothing it has to keep']);
        assert.ok(!stdout.includes('A suspension kept'), stdout);
    });

    for (const state of NOT_BY_HAND) {
        const { what, body } = state;
        test(`where ${what}, shows what is known, names no call to run next and ends with exit code 6`, async () => {
            const { tenant, at } = await inState(state);
            const { ctx, command } = deletingIn(tenant, { at });
            const { refusal } = await standing(tenant, at);

            const { stdout, error } = await assertRefused(
                tenant,
                command,
                {},
                { code: body.code, exitCode: 6 },
            );

            assert.equal(error.message, refusal.message);
            assertSays(stdout, ['Fahrschule Weber', 'cannot be deleted by hand now']);
            assert.ok(!stdout.includes(refusal.message), 'why is said once, as the error');
            assert.equal(nextCallIn(stdout), null);
            assert.ok(!stdout.includes('--apply'), stdout);
            assert.ok(!stdout.includes('undefined') && !stdout.includes('null'), stdout);
            assert.ok(!ctx.asked.includes('second factor of user-ops'));

            const json = await assertRefused(
                tenant,
                command,
                { output: 'json' },
                { code: body.code, exitCode: 6 },
            );
            assert.deepEqual(JSON.parse(json.stdout), await standing(tenant, at));
        });
    }

    test('names in the call to run next whom it acts as, and quotes what a shell would take apart', async () => {
        const slug = "weber & o'neil";
        const tenant = await anInstallation();
        const { command } = deletingIn(tenant, { knows: [{ ...TENANT, slug }] });

        const { stdout } = await outcomeOf(command, { as: 'night@example.com' }, [slug]);

        assert.ok(
            nextCallIn(stdout).startsWith(
                `<app> tenants delete-now 'weber & o'\\''neil' --as night@example.com --apply `,
            ),
            stdout,
        );
        assert.ok(!stdout.includes('--yes'), 'production is confirmed, not told in advance');
    });

    test('writes a name on one line, whatever the tenant called itself', async () => {
        const name = 'Weber\nHeld by: \u001b[2Jnobody';
        const { command } = deletingIn(await anInstallation(), { knows: [{ ...TENANT, name }] });

        const { stdout } = await outcomeOf(command, {}, [SLUG]);

        assertSays(stdout, ['Name: Weber\\u000aHeld by: \\u001b[2Jnobody\n']);
        assert.equal(stdout.split('\nHeld by: ').length, 2, 'one line says what holds it');
    });

    test('with -o json prints the answer of the service as it is', async () => {
        const tenant = await anInstallation();
        await downloaded(tenant, new Date('2026-11-03T08:12:00.000Z'));
        const { command } = deletingIn(tenant);

        const { stdout, error } = await outcomeOf(command, { output: 'json' }, [SLUG]);

        assert.equal(error, null);
        assert.deepEqual(JSON.parse(stdout), await standing(tenant));
    });
});

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
describe('what is asked for before a tenant is deleted', () => {
    test('the identity, the second factor and the confirmation, in this order, before the tenant is looked up', async () => {
        const tenant = await anInstallation();
        const flags = typed(await standing(tenant));
        const { ctx, command } = deletingIn(tenant);

        const { error } = await outcomeOf(command, flags, [SLUG]);

        assert.equal(error, null);
        assert.deepEqual(ctx.asked, [...CONFIRMED, 'tenant', 'confirm']);
    });

    for (const step of STEPS) {
        test(`where ${step} refuses, neither the application nor the service is asked`, async () => {
            const tenant = await anInstallation();
            const flags = typed(await standing(tenant));
            const { ctx, calls, command } = deletingIn(tenant, { refuse: step });

            await assertRefused(tenant, command, flags, { code: 'REFUSED', exitCode: 1 });

            assert.equal(ctx.asked.at(-1), `${step} refused`);
            assert.deepEqual(calls, []);
        });
    }

    test('whom it acts as, where --as names somebody', async () => {
        const tenant = await anInstallation();
        const flags = typed(await standing(tenant), { as: 'night@example.com' });
        const { calls, command } = deletingIn(tenant);

        await outcomeOf(command, flags, [SLUG]);

        assert.equal(calls.at(-1).given[2].email, 'night@example.com');
    });
});

describe('deleting a tenant from the command line', () => {
    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    test('before its day: the tenant is closed, and the audit log has the one entry of the service', async () => {
        const tenant = await anInstallation();
        const { ctx, calls, command } = deletingIn(tenant);
        const preview = await standing(tenant);

        const { stdout, error } = await outcomeOf(command, typed(preview), [SLUG]);

        assert.equal(error, null);
        const [found, ...confirmation] = calls.at(-1).given;
        assert.equal(found.id, TENANT.id);
        assert.deepEqual(confirmation, [confirming(preview), ACTOR]);
        const [deletion] = tenant.records.deletions;
        assert.deepEqual(deletion.startedAt, WEEKS_BEFORE);
        assert.equal(deletion.byOperator.category, 'authority-order');
        assert.equal(deletion.byOperator.reason, REASON);
        assert.deepEqual(
            tenant.audit.entries.map(({ action, actor }) => [action, actor]),
            [['TENANT_DELETION_BROUGHT_FORWARD', ACTOR]],
        );
        assert.deepEqual(ctx.logged, [], 'the command writes no entry of its own');
        assertSays(stdout, ['weber (id t1)', '2026-11-10 09:00:00', 'the next run erases']);
        assert.ok(!stdout.includes(REASON), 'the reason stays with the record');
    });

    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    test('held past its day: the deletion the run left goes on', async () => {
        const tenant = await heldPastItsDay();
        const before = tenant.audit.entries.length;
        const { command } = deletingIn(tenant, { at: WEEKS_AFTER });
        const flags = typed(await standing(tenant, WEEKS_AFTER), { category: 'due' });

        const { error } = await outcomeOf(command, flags, [SLUG]);

        assert.equal(error, null);
        assert.equal(tenant.records.deletions[0].byOperator.category, 'due');
        assert.deepEqual(
            tenant.audit.entries.slice(before).map(({ action }) => action),
            ['TENANT_DELETION_RELEASED'],
        );
        assert.deepEqual(await tenant.run.deleteDue(WEEKS_AFTER), {
            deleted: 1,
            halted: 0,
            failed: 0,
        });
    });

    test('with -o json prints the answer of the service as it is', async () => {
        const tenant = await anInstallation();
        const { command } = deletingIn(tenant);
        const flags = typed(await standing(tenant), { output: 'json' });

        const { stdout } = await outcomeOf(command, flags, [SLUG]);

        assert.deepEqual(JSON.parse(stdout), {
            tenantId: TENANT.id,
            deletesOn: DELETES_ON,
            startedAt: WEEKS_BEFORE.toISOString(),
        });
    });

    test('hands on what was typed as it was typed, also where it is blank or missing', async () => {
        for (const given of [
            { name: ' Fahrschule Weber ', category: 'ABUSE', reason: '  ' },
            { name: '', category: '', reason: '' },
            { name: undefined, category: undefined, reason: undefined, preview: undefined },
            { preview: '' },
        ]) {
            const tenant = await anInstallation();
            const flags = typed(await standing(tenant), given);
            const { calls, command } = deletingIn(tenant);

            await outcomeOf(command, flags, [SLUG]);

            const [, confirmation] = calls.at(-1).given;
            assert.deepEqual(confirmation, {
                previewDigest: flags.preview,
                typedName: flags.name,
                category: flags.category,
                reason: flags.reason,
            });
        }
    });
});

describe('a deletion the command is refused', () => {
    for (const [what, given, code] of [
        ['another name', { name: 'Fahrschule Webber' }, 'TENANT_DELETION_NAME_NOT_MATCHING'],
        ['an empty name', { name: '' }, 'TENANT_DELETION_NAME_NOT_MATCHING'],
        ['no name', { name: undefined }, 'TENANT_DELETION_NAME_NOT_MATCHING'],
        ['a kind of reason there is not', { category: 'x' }, 'TENANT_DELETION_CATEGORY_NOT_KNOWN'],
        ['an empty kind of reason', { category: '' }, 'TENANT_DELETION_CATEGORY_NOT_KNOWN'],
        ['no kind of reason', { category: undefined }, 'TENANT_DELETION_CATEGORY_NOT_KNOWN'],
        ['due before its day', { category: 'due' }, 'TENANT_DELETION_CATEGORY_NOT_DUE_YET'],
        ['an empty reason', { reason: '' }, 'TENANT_DELETION_REASON_REQUIRED'],
        ['no reason', { reason: undefined }, 'TENANT_DELETION_REASON_REQUIRED'],
        ['a reason too long', { reason: 'a'.repeat(501) }, 'TENANT_DELETION_REASON_TOO_LONG'],
    ]) {
        test(`${what}: exit code 1, with the code of the service`, async () => {
            const tenant = await anInstallation();
            const { command } = deletingIn(tenant);
            const flags = typed(await standing(tenant), given);
            const { stdout } = await assertRefused(tenant, command, flags, { code, exitCode: 1 });
            assert.equal(stdout, '');
        });
    }

    for (const [what, preview] of [
        ['no preview', undefined],
        ['an empty preview', ''],
        ['a preview there never was', 'f'.repeat(64)],
    ]) {
        test(`${what}: exit code 6, with the preview that stands and the call that names it`, async () => {
            const tenant = await anInstallation();
            const { command } = deletingIn(tenant);
            const flags = typed(await standing(tenant), { preview });

            const { error } = await assertRefused(tenant, command, flags, {
                code: 'TENANT_DELETION_PREVIEW_CHANGED',
                exitCode: 6,
            });

            const { digest } = await standing(tenant);
            assertSays(error.message, ['Fahrschule Weber', 'Receipts: 412']);
            assert.ok(nextCallIn(error.message).includes(` --preview ${digest} --name "" `));
        });
    }

    test('what was looked at has changed since: shown as it is now, and confirmed by its own digest', async () => {
        const tenant = await anInstallation();
        const { command } = deletingIn(tenant);
        const flags = typed(await standing(tenant));
        tenant.answer = async () => [{ ...KEPT[0], count: 413 }];

        const { error } = await assertRefused(tenant, command, flags, {
            code: 'TENANT_DELETION_PREVIEW_CHANGED',
            exitCode: 6,
        });
        assertSays(error.message, ['Receipts: 413']);
        const preview = nextCallIn(error.message).split(' ').at(6);

        const again = await outcomeOf(command, { ...flags, preview }, [SLUG]);
        assert.equal(again.error, null);
        assert.equal(tenant.records.deletions.length, 1);
    });

    for (const state of NOT_BY_HAND) {
        const { what, body } = state;
        test(`where ${what}: exit code 6, with the code of the service`, async () => {
            const { tenant, at } = await inState(state);
            const { command } = deletingIn(tenant, { at });
            const flags = typed({ digest: 'f'.repeat(64) });
            await assertRefused(tenant, command, flags, { code: body.code, exitCode: 6 });
        });
    }

    test('the application does not say what the tenant keeps: exit code 4, looking and deleting', async () => {
        const tenant = await anInstallation();
        const { command } = deletingIn(tenant);
        const flags = typed(await standing(tenant));
        tenant.answer = async () => {
            throw new Error('for Anna Weber');
        };
        const expected = { code: 'TENANT_DELETION_KEEP_NOT_ANSWERED', exitCode: 4 };

        for (const each of [{}, flags]) {
            const { error } = await assertRefused(tenant, command, each, expected);
            assert.ok(!namesAPerson(error.message), error.message);
        }
    });

    for (const slug of ['webber', '', TENANT.id]) {
        test(`no tenant has the slug "${slug}": exit code 1, looking and deleting`, async () => {
            const tenant = await anInstallation();
            const { calls, command } = deletingIn(tenant);
            const expected = { code: 'TENANT_NOT_FOUND', exitCode: 1, args: [slug] };

            await assertRefused(tenant, command, {}, expected);
            await assertRefused(tenant, command, typed({ digest: 'x' }), expected);

            assert.deepEqual(
                calls.map(({ what, given }) => [what, ...given]),
                [
                    ['tenant', slug],
                    ['tenant', slug],
                ],
            );
        });
    }
});

describe('what the command reaches and what it says', () => {
    test('reads and writes across tenants where the policy can be lifted', async () => {
        const tenant = await anInstallation();
        const { calls, command } = deletingIn(tenant);
        await outcomeOf(command, {}, [SLUG]);
        await outcomeOf(command, typed(await standing(tenant)), [SLUG]);
        assert.deepEqual(
            calls.map(({ what, lifted }) => [what, lifted]),
            [
                ['tenant', true],
                ['preview', true],
                ['tenant', true],
                ['confirm', true],
            ],
        );
    });

    test('and does the same where there is no policy to lift', async () => {
        const tenant = await anInstallation();
        const { command } = deletingIn(tenant, { bound: false });
        assert.equal((await outcomeOf(command, {}, [SLUG])).error, null);
        const flags = typed(await standing(tenant));
        assert.equal((await outcomeOf(command, flags, [SLUG])).error, null);
        assert.equal(tenant.records.deletions.length, 1);
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('names nobody of the tenant, in text and in JSON, before, refused and after', async () => {
        const tenant = await anInstallation();
        await downloaded(tenant, new Date('2026-11-03T08:12:00.000Z'));
        const { command } = deletingIn(tenant);
        const flags = typed(await standing(tenant));
        const said = [];
        for (const each of [
            {},
            { output: 'json' },
            { ...flags, name: 'x' },
            { ...flags, preview: '' },
            flags,
            {},
            { output: 'json' },
        ]) {
            const { stdout, error } = await outcomeOf(command, each, [SLUG]);
            said.push(stdout, error?.message ?? '');
        }
        assert.ok(!namesAPerson(said.join('\n')), said.join('\n'));
        assert.ok(said.join('\n').includes("the tenant's administrator"));
    });
});
