// `<app> tenants resume-deletion`, as an operator runs it: first to see what is
// missing of the subscriber's commercial record, then with `--apply` to let the
// deletion go on, with the second factor and, against production, a
// confirmation. It is the only way to resume one.
//
// What counts as missing and what may be accepted is the platform's
// (`TenantDeletionResumeService`), and the command is tested over that very
// service, with the run that halted the deletion and goes on with it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    DATA,
    FILES,
    REASON,
    RESUMED_AT,
    T1,
    WHOLE,
    aHaltedDeletion,
    anInstallationWhoseStoresTake,
    nextRun,
    resumeByHand,
    theRecord,
} from '../../nest/tests/helpers/halted-deletion.js';
import { DAY, DELETES_ON, ENDED_AT } from '../../nest/tests/helpers/tenant-deletion.js';
import { outcomeOf } from './helpers/operator-cli.js';
import {
    ACTOR,
    CONFIRMED,
    STEPS,
    assertSays,
    namesAPerson,
    nextCallIn,
    resumingIn,
} from './helpers/tenants-cli.js';

/** What the operator types to resume what `preview` shows, with `given` beside it. */
const typed = (preview, given = {}) => ({
    apply: true,
    yes: true,
    preview: preview.digest,
    ...given,
});
const ACCEPTING = { acceptLoss: true, reason: REASON };

/** Puts back what the stores took of the commercial record. */
const putBack = (world) => void (world.counts = { ...WHOLE });

/** Everything kept of the deletions, for a refusal to leave as it is. */
const stateOf = (world) =>
    structuredClone({
        deletions: world.records.deletions,
        holds: world.holds.holds,
        audited: world.audit.entries,
        storesAsked: world.calls,
    });

/** Runs the command and asserts that it was refused with `code` and `exitCode`, writing nothing. */
async function assertRefused(world, command, flags, { code, exitCode, args = [T1] }) {
    const before = stateOf(world);
    const { stdout, error } = await outcomeOf(command, flags, args);
    assert.ok(error, `was not refused but printed:\n${stdout}`);
    assert.deepEqual([error.code, error.exitCode], [code, exitCode], error.stack);
    assert.deepEqual(stateOf(world), before, 'a refusal writes nothing');
    return { stdout, error };
}

describe('looking at a halted deletion before it is resumed', () => {
    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('shows what is missing, asks for the identity alone and writes nothing', async () => {
        const world = await aHaltedDeletion();
        const before = stateOf(world);
        const { ctx, calls, command } = resumingIn(world);

        const { stdout, error } = await outcomeOf(command, {}, [T1]);

        assert.equal(error, null);
        const { digest, haltedDays } = await world.operator.preview(T1);
        assertSays(stdout, [
            'tenant t1',
            'nothing is written',
            `Deletion day: ${DELETES_ON}`,
            `Halted since ${haltedDays.from}, after store ${DATA} erased`,
            'invoices: 14 before, 13 now (1 missing)',
            'payments: 13 before, 13 now',
            'contracts: 2 before, 2 now',
            'Put back',
        ]);
        assert.equal(stdout.split('missing)').length - 1, 1, 'one part is missing');
        assert.equal(
            nextCallIn(stdout),
            `<app> tenants resume-deletion t1 --apply --preview ${digest} --accept-loss --reason ""`,
        );
        assert.deepEqual(ctx.asked, ['identity', 'super-admin', 'preview']);
        assert.deepEqual(calls[0].given, [T1]);
        assert.deepEqual(stateOf(world), before);
    });

    test('resumes nothing without --apply, whatever else is typed', async () => {
        const world = await aHaltedDeletion();
        const { ctx, command } = resumingIn(world);
        const preview = await world.operator.preview(T1);
        const flags = { ...typed(preview, ACCEPTING), apply: undefined };

        assert.equal((await outcomeOf(command, flags, [T1])).error, null);

        assert.deepEqual(theRecord(world).resumptions, []);
        assert.equal(ctx.asked.at(-1), 'preview');
    });

    test('of one whole again asks for no loss and no reason', async () => {
        const world = await aHaltedDeletion();
        putBack(world);
        const { command } = resumingIn(world);

        const { stdout } = await outcomeOf(command, { as: 'night@example.com' }, [T1]);

        const { digest } = await world.operator.preview(T1);
        assertSays(stdout, ['Nothing is missing any more']);
        assert.equal(
            nextCallIn(stdout),
            `<app> tenants resume-deletion t1 --as night@example.com --apply --preview ${digest}`,
        );
    });

    test('halted again after a loss was accepted counts against what was accepted', async () => {
        const world = await aHaltedDeletion({ [DATA]: { invoices: 1 }, [FILES]: { payments: 1 } });
        await resumeByHand(world, ACCEPTING);
        assert.deepEqual((await nextRun(world)).run, { deleted: 0, halted: 1, failed: 0 });
        const { command } = resumingIn(world);

        const { stdout } = await outcomeOf(command, {}, [T1]);

        assertSays(stdout, [
            `after store ${FILES} erased`,
            'invoices: 13 before, 13 now',
            'payments: 13 before, 12 now (1 missing)',
        ]);
    });

    test('in a database that is not marked: what is missing, no call to run next, exit code 6', async () => {
        const world = await aHaltedDeletion();
        world.marks.mark = null;
        const { command } = resumingIn(world);

        const { stdout, error } = await assertRefused(
            world,
            command,
            {},
            { code: 'TENANT_DELETION_INSTALLATION_UNMARKED', exitCode: 6 },
        );

        assertSays(stdout, ['invoices: 14 before, 13 now (1 missing)']);
        assert.ok(!stdout.includes(error.message), 'why is said once, as the error');
        assert.equal(nextCallIn(stdout), null);
    });

    test('with -o json prints the answer of the service as it is', async () => {
        const world = await aHaltedDeletion();
        const { command } = resumingIn(world);

        const { stdout } = await outcomeOf(command, { output: 'json' }, [T1]);

        assert.deepEqual(JSON.parse(stdout), await world.operator.preview(T1));
    });
});

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
describe('what is asked for before a deletion is resumed', () => {
    test('the identity, the second factor and the confirmation, in this order, before the service', async () => {
        const world = await aHaltedDeletion();
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        const { ctx, command } = resumingIn(world);

        const { error } = await outcomeOf(command, flags, [T1]);

        assert.equal(error, null);
        assert.deepEqual(ctx.asked, [...CONFIRMED, 'resume']);
    });

    for (const step of STEPS) {
        test(`where ${step} refuses, the service is not asked`, async () => {
            const world = await aHaltedDeletion();
            const flags = typed(await world.operator.preview(T1), ACCEPTING);
            const { ctx, calls, command } = resumingIn(world, { refuse: step });

            await assertRefused(world, command, flags, { code: 'REFUSED', exitCode: 1 });

            assert.equal(ctx.asked.at(-1), `${step} refused`);
            assert.deepEqual(calls, []);
        });
    }
});

describe('resuming a deletion from the command line', () => {
    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('with the loss accepted: kept with its reason, audited once, and the next run goes on', async () => {
        const world = await aHaltedDeletion();
        const preview = await world.operator.preview(T1);
        const { ctx, calls, command } = resumingIn(world);

        const { stdout, error } = await outcomeOf(command, typed(preview, ACCEPTING), [T1]);

        assert.equal(error, null);
        assert.deepEqual(calls[0].given, [
            T1,
            { previewDigest: preview.digest, acceptLoss: true, reason: REASON },
            ACTOR,
        ]);
        assert.deepEqual(theRecord(world).resumptions, [
            {
                at: RESUMED_AT,
                lossAccepted: { reason: REASON, counts: { ...WHOLE, invoices: 13 } },
            },
        ]);
        assert.deepEqual(
            world.audit.entries.map(({ action, actor }) => [action, actor]),
            [['TENANT_DELETION_RESUMED', ACTOR]],
        );
        assert.deepEqual(ctx.logged, [], 'the command writes no entry of its own');
        assertSays(stdout, ['tenant t1', '2026-12-04', 'the loss is accepted', 'the next run']);
        assert.ok(!stdout.includes(REASON), 'the reason stays with the record');
        assert.deepEqual((await nextRun(world)).run, { deleted: 1, halted: 0, failed: 0 });
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('whole again: goes on without a loss or a reason', async () => {
        const world = await aHaltedDeletion();
        putBack(world);
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1));

        const { stdout, error } = await outcomeOf(command, flags, [T1]);

        assert.equal(error, null);
        assert.ok(!stdout.includes('loss'), stdout);
        assert.equal(theRecord(world).resumptions[0].lossAccepted, null);
        assert.deepEqual((await nextRun(world)).run, { deleted: 1, halted: 0, failed: 0 });
    });

    test('with -o json prints the answer of the service as it is', async () => {
        const world = await aHaltedDeletion();
        putBack(world);
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1), { output: 'json' });

        const { stdout } = await outcomeOf(command, flags, [T1]);

        assert.deepEqual(JSON.parse(stdout), {
            tenantId: T1,
            at: RESUMED_AT.toISOString(),
            atDays: { until: '2026-12-04', from: '2026-12-04' },
            lossAccepted: null,
        });
    });

    test('hands on what was typed as it was typed, also where it is blank or missing', async () => {
        for (const given of [
            { acceptLoss: true, reason: '' },
            { acceptLoss: true, reason: '  x ' },
            { reason: 'without accepting' },
            { preview: '' },
            { preview: undefined },
        ]) {
            const world = await aHaltedDeletion();
            const flags = typed(await world.operator.preview(T1), given);
            const { calls, command } = resumingIn(world);

            await outcomeOf(command, flags, [T1]);

            assert.deepEqual(calls[0].given[1], {
                previewDigest: flags.preview,
                acceptLoss: flags.acceptLoss,
                reason: flags.reason,
            });
        }
    });
});

describe('a resumption the command is refused', () => {
    for (const [what, given, code, exitCode] of [
        ['a loss not accepted', {}, 'TENANT_DELETION_RECORD_STILL_SHORT', 6],
        [
            'a reason without the loss accepted',
            { reason: REASON },
            'TENANT_DELETION_RECORD_STILL_SHORT',
            6,
        ],
        [
            'a loss accepted with an empty reason',
            { acceptLoss: true, reason: '' },
            'TENANT_DELETION_LOSS_REASON_REQUIRED',
            1,
        ],
        [
            'a loss accepted without a reason',
            { acceptLoss: true },
            'TENANT_DELETION_LOSS_REASON_REQUIRED',
            1,
        ],
        [
            'a reason too long',
            { acceptLoss: true, reason: 'a'.repeat(501) },
            'TENANT_DELETION_REASON_TOO_LONG',
            1,
        ],
    ]) {
        test(`${what}: exit code ${exitCode}, with the code of the service`, async () => {
            const world = await aHaltedDeletion();
            const { command } = resumingIn(world);
            const flags = typed(await world.operator.preview(T1), given);
            await assertRefused(world, command, flags, { code, exitCode });
        });
    }

    test('a loss accepted where nothing is missing: exit code 6', async () => {
        const world = await aHaltedDeletion();
        putBack(world);
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        await assertRefused(world, command, flags, {
            code: 'TENANT_DELETION_NO_LOSS_TO_ACCEPT',
            exitCode: 6,
        });
    });

    test('more went missing since it was looked at: exit code 6, with what is missing now', async () => {
        const world = await aHaltedDeletion();
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        world.counts = { ...world.counts, payments: 11 };

        const { error } = await assertRefused(world, command, flags, {
            code: 'TENANT_DELETION_PREVIEW_CHANGED',
            exitCode: 6,
        });

        const { digest } = await world.operator.preview(T1);
        assertSays(error.message, ['payments: 13 before, 11 now (2 missing)']);
        assert.ok(nextCallIn(error.message).includes(` --preview ${digest} --accept-loss `));
    });

    for (const [what, args] of [
        ['an id there is no deletion of', ['t9']],
        ['the slug in place of the id', ['weber']],
        ['an empty id', ['']],
    ]) {
        test(`${what}: exit code 1, looking and resuming`, async () => {
            const world = await aHaltedDeletion();
            const { command } = resumingIn(world);
            const flags = typed(await world.operator.preview(T1), ACCEPTING);
            const expected = { code: 'TENANT_DELETION_NOT_FOUND', exitCode: 1, args };
            await assertRefused(world, command, {}, expected);
            await assertRefused(world, command, flags, expected);
        });
    }

    test('resumed already: exit code 6, looking and resuming again', async () => {
        const world = await aHaltedDeletion();
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        assert.equal((await outcomeOf(command, flags, [T1])).error, null);

        const expected = { code: 'TENANT_DELETION_NOT_HALTED', exitCode: 6 };
        await assertRefused(world, command, {}, expected);
        await assertRefused(world, command, flags, expected);
    });

    test('closed: exit code 6', async () => {
        const world = await anInstallationWhoseStoresTake({});
        assert.deepEqual((await nextRun(world, DAY)).run, { deleted: 1, halted: 0, failed: 0 });
        const { command } = resumingIn(world);
        await assertRefused(world, command, {}, { code: 'TENANT_DELETION_CLOSED', exitCode: 6 });
    });
});

describe('what the command reaches and what it says', () => {
    test('reads and writes across tenants, and asks the application for no tenant', async () => {
        const world = await aHaltedDeletion();
        const { calls, command } = resumingIn(world);
        await outcomeOf(command, {}, [T1]);
        await outcomeOf(command, typed(await world.operator.preview(T1), ACCEPTING), [T1]);
        assert.deepEqual(
            calls.map(({ what, lifted }) => [what, lifted]),
            [
                ['preview', true],
                ['resume', true],
            ],
        );
    });

    test('and does the same where there is no policy to lift', async () => {
        const world = await aHaltedDeletion();
        const { command } = resumingIn(world, { bound: false });
        assert.equal((await outcomeOf(command, {}, [T1])).error, null);
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        assert.equal((await outcomeOf(command, flags, [T1])).error, null);
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('names nobody of the tenant, in text and in JSON', async () => {
        const world = await aHaltedDeletion();
        await world.ends.recordExportDownload({
            tenantId: T1,
            subscriptionId: `subscription-${T1}`,
            downloadedAt: ENDED_AT,
            downloadedBy: 'web:anna@weber.example:session-9',
            downloadedByUserId: 'user-anna',
            size: 48211,
        });
        const { command } = resumingIn(world);
        const flags = typed(await world.operator.preview(T1), ACCEPTING);
        const said = [];
        for (const each of [{}, { output: 'json' }, { ...flags, preview: '' }, flags, {}]) {
            const { stdout, error } = await outcomeOf(command, each, [T1]);
            said.push(stdout, error?.message ?? '');
        }
        assert.ok(!namesAPerson(said.join('\n')), said.join('\n'));
    });
});
