// The operator deletes a tenant with their own hand before its day
// (`SC-ADM-019`, `SC-ADM-020`): they confirm the preview they were shown with
// the tenant's name, the kind of reason and the reason. From then on nobody acts
// in the tenant, its record says who brought the deletion forward by role and
// why (`SC-PRIV-029`), and the next run erases its data.
//
// Every refusal is asked two things: its code, and that nothing was written.
// What changed between the preview and the confirmation, or while the
// application was still answering, is refused with the preview as it stands.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { Reflector } from '@nestjs/core';

import { TenantAccessService } from '../dist/index.js';
import { anInstallationInMemory } from './helpers/a-return-beside-a-deletion.js';
import {
    assertAReturnFirstLeavesNothingToDelete,
    assertASuspensionFirstShowsTheOperatorAnotherPreview,
    assertTheOperatorFirstLeavesTheRunNothingToBegin,
    assertTheOperatorFirstRefusesTheReturn,
    assertTheOperatorFirstRefusesTheSuspension,
    assertTheRunFirstLeavesNothingToBegin,
    assertTwoOperatorsBeginOneDeletion,
} from './helpers/an-operator-beside-a-deletion.js';
import {
    KEPT,
    LAST_MOMENT,
    NOT_BY_HAND,
    OPERATOR,
    OPERATOR_TAG,
    REASON,
    SUBSCRIPTION,
    TENANT,
    WEEKS_BEFORE,
    anInstallation,
    confirming,
    inState,
    refusalOf,
    stateOf,
} from './helpers/operator-deletion.js';
import {
    DAY,
    DELETES_ON,
    ENDED_AT,
    anOperatorOver,
    contracted,
    ended,
    endedAt,
    recordOf,
} from './helpers/tenant-deletion.js';

const A_MINUTE = 60_000;
const A_MINUTE_LATER = new Date(WEEKS_BEFORE.getTime() + A_MINUTE);
const NEXT_RUN = new Date(WEEKS_BEFORE.getTime() + 15 * A_MINUTE);
const BEGUN = { tenantId: TENANT.id, deletesOn: DELETES_ON };
const YEAR_START = new Date('2026-01-01T00:00:00.000Z');

const suspend = (tenant, since = WEEKS_BEFORE) =>
    tenant.holds.record({
        tenantId: TENANT.id,
        kind: 'suspended',
        reference: null,
        note: 'Chargeback',
        since,
        recordedBy: OPERATOR_TAG,
    });

async function reactivate(tenant, at) {
    const open = await tenant.holds.listOpen(TENANT.id);
    const { id } = open.find((hold) => hold.kind === 'suspended');
    await tenant.holds.lift(id, at, OPERATOR_TAG);
}

/** Looks and confirms at `at`, with `given` in place of some of what is sent. */
async function deleteByHand(tenant, { given, at = WEEKS_BEFORE } = {}) {
    const preview = await tenant.operator.preview(TENANT, at);
    return tenant.operator.confirm(TENANT, confirming(preview, given), OPERATOR, at);
}

/** Asserts that `call` is refused with `status` and `code`, and that it wrote nothing. */
async function assertRefused(tenant, call, status, code) {
    const before = await stateOf(tenant);
    const refused = await refusalOf(call());
    assert.deepEqual([refused.status, refused.body.code], [status, code]);
    assert.deepEqual(await stateOf(tenant), before, 'a refusal writes nothing');
    return refused.body;
}

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
describe('a deletion the operator confirmed', () => {
    test('is recorded with the operator by role, their reason as written and what the tenant keeps', async () => {
        const tenant = await anInstallation();
        const reason = `  ${REASON}\n`;

        const answer = await deleteByHand(tenant, { given: { reason } });

        assert.deepEqual(answer, { ...BEGUN, startedAt: WEEKS_BEFORE.toISOString() });
        const { id, stores, ...record } = recordOf(tenant, TENANT.id);
        assert.ok(id);
        assert.deepEqual(
            stores.map(({ store, position, erasedAt }) => [store, position, erasedAt]),
            [
                ['files', 0, null],
                ['data', 1, null],
            ],
        );
        assert.deepEqual(record, {
            tenantId: TENANT.id,
            subscriberId: `subscriber-${TENANT.id}`,
            subscriptionId: SUBSCRIPTION,
            subscriptionEndId: tenant.ends.ends[0].id,
            deletesOn: DELETES_ON,
            exportOfferedFrom: ENDED_AT,
            exportBlockedBySuspension: false,
            heldPastDay: null,
            byOperator: { category: 'authority-order', reason, confirmedAt: WEEKS_BEFORE },
            keep: KEPT,
            startedAt: WEEKS_BEFORE,
            commercialBefore: null,
            commercialAfter: null,
            claimedAt: null,
            attempts: 0,
            lastFailure: null,
            halt: null,
            resumptions: [],
            closedAt: null,
        });
    });

    test('closes the tenant for everybody, the operator acting as it included, and erases nothing yet', async () => {
        const tenant = await anInstallation();
        await deleteByHand(tenant);

        const [, deleting] = await tenant.holds.listOpen(TENANT.id);
        const { id, liftedAt, liftedBy, ...reason } = deleting;
        assert.ok(id);
        assert.deepEqual([liftedAt, liftedBy], [null, null]);
        assert.deepEqual(reason, {
            tenantId: TENANT.id,
            kind: 'deleting',
            reference: SUBSCRIPTION,
            note: null,
            since: WEEKS_BEFORE,
            recordedBy: 'operator',
        });
        assert.deepEqual(tenant.calls, [], 'no store was asked anything');
        const access = new TenantAccessService(tenant.holds, new Reflector());
        for (const actingAsOperator of [false, true]) {
            const read = access.assertAllowed(TENANT.id, { writes: false, actingAsOperator });
            assert.equal((await refusalOf(read)).body.code, 'TENANT_BEING_DELETED');
        }
    });

    test('is carried out by the next run, weeks before the day, and nothing kept names who confirmed it', async () => {
        const tenant = await anInstallation();
        await deleteByHand(tenant);

        assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), {
            deleted: 1,
            halted: 0,
            failed: 0,
        });

        const record = recordOf(tenant, TENANT.id);
        assert.ok(record.closedAt);
        assert.deepEqual(record.startedAt, WEEKS_BEFORE);
        assert.equal(record.byOperator.reason, REASON);
        assert.ok(tenant.calls.includes(`data.erase:${TENANT.id}`));
        const { audited: _audited, ...kept } = await stateOf(tenant);
        assert.doesNotMatch(JSON.stringify(kept), /ops@example\.com|user-ops/);
    });

    test('is written to the audit log after it began: who, which day and what kind, never the reason', async () => {
        const tenant = await anInstallation();
        const seen = [];
        tenant.audit.log = async (entry) => {
            seen.push({ entry, begun: recordOf(tenant, TENANT.id) !== undefined });
        };
        await deleteByHand(tenant);
        assert.deepEqual(seen, [
            {
                begun: true,
                entry: {
                    actor: OPERATOR,
                    entity: 'TenantDeletion',
                    entityId: recordOf(tenant, TENANT.id).id,
                    action: 'TENANT_DELETION_BROUGHT_FORWARD',
                    changes: {
                        subscriptionId: SUBSCRIPTION,
                        deletesOn: DELETES_ON,
                        category: 'authority-order',
                    },
                    tenantId: TENANT.id,
                },
            },
        ]);
    });

    test('stands where the audit log cannot be written, and the log says so', async () => {
        const tenant = await anInstallation();
        tenant.audit.log = async () => {
            throw new Error('the audit log is unreachable');
        };
        const answer = await deleteByHand(tenant);
        assert.deepEqual(answer, { ...BEGUN, startedAt: WEEKS_BEFORE.toISOString() });
        assert.ok(recordOf(tenant, TENANT.id));
        assert.match(tenant.operatorSaid.error.join('\n'), /TENANT_DELETION_BROUGHT_FORWARD.*t1/);
    });

    test('needs no audit log', async () => {
        const tenant = await anInstallation();
        const { service } = anOperatorOver(tenant, { audit: null });
        tenant.operator = service;
        await deleteByHand(tenant);
        assert.ok(recordOf(tenant, TENANT.id));
    });

    test('can be confirmed until the last moment before the day, and a while after it was shown', async () => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        const answer = await tenant.operator.confirm(
            TENANT,
            confirming(preview),
            OPERATOR,
            LAST_MOMENT,
        );
        assert.equal(answer.startedAt, LAST_MOMENT.toISOString());
    });

    test('is not confirmed at the first moment of the day, which is the run’s', async () => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, LAST_MOMENT);
        await assertRefused(
            tenant,
            () => tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, DAY),
            409,
            'TENANT_DELETION_LEFT_TO_THE_RUN',
        );
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a tenant whose deletion the platform holds', () => {
    test('a suspended one is deleted, and its record says the suspension blocked the export', async () => {
        const tenant = await anInstallation();
        await suspend(tenant, new Date(WEEKS_BEFORE.getTime() - A_MINUTE));
        await deleteByHand(tenant);
        const record = recordOf(tenant, TENANT.id);
        assert.deepEqual([record.exportBlockedBySuspension, record.heldPastDay], [true, null]);
        assert.equal((await tenant.run.deleteDue(NEXT_RUN)).deleted, 1);
    });

    test('one that was suspended after its end is recorded as blocked as well', async () => {
        const tenant = await anInstallation();
        await suspend(tenant, new Date(WEEKS_BEFORE.getTime() - 2 * A_MINUTE));
        await reactivate(tenant, new Date(WEEKS_BEFORE.getTime() - A_MINUTE));
        await deleteByHand(tenant);
        assert.equal(recordOf(tenant, TENANT.id).exportBlockedBySuspension, true);
    });

    for (const [what, prepare] of [
        ['a pilot', (tenant) => tenant.subscriptions.pilots.add(SUBSCRIPTION)],
        [
            'one whose subscription cannot be read',
            (tenant) => {
                tenant.subscriptions.listByIds = async () => {
                    throw new Error('the subscriptions are unreachable');
                };
            },
        ],
    ]) {
        test(`${what} is deleted, and the run carries it out`, async () => {
            const tenant = await anInstallation();
            prepare(tenant);
            await deleteByHand(tenant);
            assert.equal(recordOf(tenant, TENANT.id).heldPastDay, null);
            assert.equal((await tenant.run.deleteDue(NEXT_RUN)).deleted, 1);
        });
    }
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('a tenant that cannot be deleted by hand', () => {
    for (const state of NOT_BY_HAND) {
        test(`${state.what}: ${state.body.code}, before anything else is judged`, async () => {
            const { tenant, at } = await inState(state);
            const body = await assertRefused(
                tenant,
                () => tenant.operator.confirm(TENANT, {}, OPERATOR, at),
                409,
                state.body.code,
            );
            const { message, ...refused } = body;
            assert.ok(message);
            assert.deepEqual(refused, state.body);
            assert.equal(tenant.askedToKeep, 0, 'the application is asked nothing');
        });
    }

    test('where the application does not say what it keeps: 503, nothing begun', async () => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        tenant.answer = async () => {
            throw new Error('unreachable');
        };
        await assertRefused(
            tenant,
            () => tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, WEEKS_BEFORE),
            503,
            'TENANT_DELETION_KEEP_NOT_ANSWERED',
        );
    });
});

/**
 * Everything the operator is shown that can change before they confirm: what
 * changes it, and the tenant as the application names it afterwards where that
 * is what changed.
 */
const CHANGES = [
    { what: 'its name', tenant: { ...TENANT, name: 'Fahrschule Weber GmbH' } },
    { what: 'its slug', tenant: { ...TENANT, slug: 'weber-2' } },
    {
        what: 'its deletion day',
        change: (tenant) => void (tenant.ends.ends[0].deletesOn = '2026-12-02'),
    },
    {
        what: 'the end that decides, of a second subscription',
        change: (tenant) =>
            endedAt(tenant, TENANT.id, {
                subscriptionId: 'subscription-t1-b',
                endsAt: ENDED_AT,
                deletesOn: DELETES_ON,
            }).then((end) => {
                // Recorded after the first: the one that landed last decides.
                tenant.ends.ends.find(({ id }) => id === end.id).endsAt = A_MINUTE_LATER;
            }),
    },
    {
        what: 'a pilot it became',
        change: (tenant) => void tenant.subscriptions.pilots.add(SUBSCRIPTION),
    },
    {
        what: 'whether it is a pilot, which cannot be told any more',
        change: (tenant) => {
            tenant.subscriptions.listByIds = async () => [];
        },
    },
    { what: 'a suspension', change: suspend },
    {
        what: 'a suspension lifted again',
        change: async (tenant) => {
            await suspend(tenant);
            await reactivate(tenant, A_MINUTE_LATER);
        },
    },
    {
        what: 'what it keeps',
        change: (tenant) => {
            tenant.answer = async () => [{ ...KEPT[0], count: 413 }, KEPT[1]];
        },
    },
    {
        what: 'a download of its export',
        change: (tenant) =>
            tenant.ends.recordExportDownload({
                tenantId: TENANT.id,
                subscriptionId: SUBSCRIPTION,
                downloadedAt: WEEKS_BEFORE,
                downloadedBy: 'web:anna@example.com:session-9',
                fileName: 'weber.zip',
                size: 2048,
            }),
    },
    {
        what: 'the subscriber its record would be kept with',
        change: (tenant) => {
            tenant.subscribers.findByTenantId = async () => ({ id: 'subscriber-merged' });
        },
    },
];

/** What of `CHANGES` is written outside the application's answers, so it can land while it answers. */
const DURING_THE_ANSWER = CHANGES.filter(({ what, change }) => change && what !== 'what it keeps');

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('what changed since the preview', () => {
    for (const { what, change, tenant: named = TENANT } of CHANGES) {
        test(`${what}: refused with the preview as it stands, which then begins it`, async () => {
            const tenant = await anInstallation();
            const at = new Date(A_MINUTE_LATER.getTime() + A_MINUTE);
            const preview = await tenant.operator.preview(TENANT, at);
            await change?.(tenant);

            const given = { typedName: named.name };
            const { preview: standing } = await assertRefused(
                tenant,
                () => tenant.operator.confirm(named, confirming(preview, given), OPERATOR, at),
                409,
                'TENANT_DELETION_PREVIEW_CHANGED',
            );

            assert.notEqual(standing.digest, preview.digest);
            assert.deepEqual(standing, await tenant.operator.preview(named, at));
            await tenant.operator.confirm(named, confirming(standing, given), OPERATOR, at);
            assert.ok(recordOf(tenant, TENANT.id));
        });
    }

    test('not the time, nor the order the application lists its lines in', async () => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        tenant.answer = async () => [...KEPT].reverse();
        await tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, A_MINUTE_LATER);
        assert.ok(recordOf(tenant, TENANT.id));
    });

    for (const previewDigest of [undefined, null, '', 7, 'f'.repeat(64)]) {
        test(`a confirmation that names ${JSON.stringify(previewDigest)} as its preview`, async () => {
            const tenant = await anInstallation();
            const given = { previewDigest };
            const { preview } = await assertRefused(
                tenant,
                () =>
                    tenant.operator.confirm(TENANT, confirming({}, given), OPERATOR, WEEKS_BEFORE),
                409,
                'TENANT_DELETION_PREVIEW_CHANGED',
            );
            assert.deepEqual(preview, await tenant.operator.preview(TENANT, WEEKS_BEFORE));
        });
    }

    test('the preview of another tenant begins nothing, for either', async () => {
        const tenant = await anInstallation();
        await ended(tenant, 't2');
        const other = { id: 't2', slug: 'weber-2', name: TENANT.name };
        const preview = await tenant.operator.preview(other, WEEKS_BEFORE);
        await assertRefused(
            tenant,
            () => tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, WEEKS_BEFORE),
            409,
            'TENANT_DELETION_PREVIEW_CHANGED',
        );
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('what changes while the application still answers', () => {
    /** Confirms a preview, and has `change` land while the application says what the tenant keeps. */
    async function confirmedDuring(tenant, change) {
        const at = new Date(A_MINUTE_LATER.getTime() + A_MINUTE);
        const preview = await tenant.operator.preview(TENANT, at);
        let before;
        tenant.answer = async () => {
            await change(tenant);
            before = await stateOf(tenant);
            tenant.answer = async () => structuredClone(KEPT);
            return structuredClone(KEPT);
        };
        const refused = await refusalOf(
            tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, at),
        );
        assert.deepEqual(await stateOf(tenant), before, 'nothing but the change was written');
        return refused.body;
    }

    for (const { what, change } of DURING_THE_ANSWER) {
        test(`${what}: refused with the preview as it stands`, async () => {
            const tenant = await anInstallation();
            const body = await confirmedDuring(tenant, change);
            assert.equal(body.code, 'TENANT_DELETION_PREVIEW_CHANGED');
            const at = new Date(A_MINUTE_LATER.getTime() + A_MINUTE);
            assert.deepEqual(body.preview, await tenant.operator.preview(TENANT, at));
        });
    }

    for (const { what, change, code } of [
        {
            what: 'a contract that runs on',
            change: (tenant) => contracted(tenant, TENANT.id, YEAR_START),
            code: 'TENANT_DELETION_CONTRACT_STILL_RUNNING',
        },
        {
            what: 'its last subscriber link closed',
            change: (tenant) => tenant.subscribers.unlinkTenant(TENANT.id, WEEKS_BEFORE),
            code: 'TENANT_DELETION_NO_SUBSCRIBER',
        },
        {
            what: 'its return',
            change: async ({ holds, ends }) => {
                const [reason] = await holds.listOpen(TENANT.id);
                await holds.lift(reason.id, WEEKS_BEFORE, 'web:anna@example.com:tenant-billing');
                await ends.lift(SUBSCRIPTION, WEEKS_BEFORE);
            },
            code: 'TENANT_DELETION_NO_END',
        },
        {
            what: 'its deletion begun by another operator',
            change: async (tenant) => {
                const { service } = anOperatorOver(tenant);
                const preview = await service.preview(TENANT, WEEKS_BEFORE);
                await service.confirm(TENANT, confirming(preview), OPERATOR, WEEKS_BEFORE);
            },
            code: 'TENANT_DELETION_BEGUN',
        },
    ]) {
        test(`${what}: ${code}`, async () => {
            const tenant = await anInstallation();
            assert.equal((await confirmedDuring(tenant, change)).code, code);
        });
    }
});

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
describe('what the confirmation lacks', () => {
    const refusedFor = async (given, code) => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        return assertRefused(
            tenant,
            () =>
                tenant.operator.confirm(TENANT, confirming(preview, given), OPERATOR, WEEKS_BEFORE),
            422,
            code,
        );
    };

    for (const typedName of ['Fahrschule', 'fahrschule weber', 'weber', '', '  ', undefined, 7]) {
        test(`the name typed as ${JSON.stringify(typedName)}`, async () => {
            const body = await refusedFor({ typedName }, 'TENANT_DELETION_NAME_NOT_MATCHING');
            assert.deepEqual(body.params, { name: TENANT.name });
        });
    }

    for (const category of ['nonpayment', '', undefined, null, ['abuse']]) {
        test(`the kind of reason given as ${JSON.stringify(category)}`, async () => {
            const body = await refusedFor({ category }, 'TENANT_DELETION_CATEGORY_NOT_KNOWN');
            assert.deepEqual(body.params, {
                categories: ['abuse', 'authority-order', 'tenant-request', 'other-legal'],
            });
        });
    }

    test('that the deletion was due, before its day', async () => {
        const body = await refusedFor({ category: 'due' }, 'TENANT_DELETION_CATEGORY_NOT_DUE_YET');
        assert.deepEqual(body.params, { deletesOn: DELETES_ON });
        assert.deepEqual(body.dayParams, ['deletesOn']);
    });

    for (const reason of ['', ' \n\t', undefined, null, { text: REASON }]) {
        test(`the reason given as ${JSON.stringify(reason)}`, () =>
            refusedFor({ reason }, 'TENANT_DELETION_REASON_REQUIRED'));
    }

    test('a reason of 501 characters', async () => {
        const reason = 'x'.repeat(501);
        const body = await refusedFor({ reason }, 'TENANT_DELETION_REASON_TOO_LONG');
        assert.deepEqual(body.params, { max: 500 });
    });

    test('a reason with a character the database refuses', () =>
        refusedFor({ reason: 'Chargeback\u0000' }, 'TENANT_DELETION_REASON_INVALID_CHARACTER'));

    test('everything: the name is asked for first', () =>
        refusedFor(
            { typedName: '', category: '', reason: '' },
            'TENANT_DELETION_NAME_NOT_MATCHING',
        ));

    test('everything but the name: the kind of reason is asked for next', () =>
        refusedFor({ category: '', reason: '' }, 'TENANT_DELETION_CATEGORY_NOT_KNOWN'));

    for (const [what, given] of [
        ['the name with spaces around and inside it', { typedName: '  Fahrschule   Weber ' }],
        ['a reason of one character', { reason: 'x' }],
        ['a reason of 500 letters', { reason: 'x'.repeat(500) }],
        ['a reason of 500 emoji', { reason: '\u{1F6A8}'.repeat(500) }],
        ['abuse', { category: 'abuse' }],
        ['the tenant’s own request', { category: 'tenant-request' }],
        ['another legal reason', { category: 'other-legal' }],
    ]) {
        test(`${what} is taken`, async () => {
            const tenant = await anInstallation();
            await deleteByHand(tenant, { given });
            const { category, reason } = recordOf(tenant, TENANT.id).byOperator;
            assert.deepEqual(
                { category, reason },
                {
                    category: given.category ?? 'authority-order',
                    reason: given.reason ?? REASON,
                },
            );
        });
    }
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('a confirmation that cannot be written', () => {
    test('begins nothing and audits nothing, and the next one begins it', async () => {
        const tenant = await anInstallation();
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        const before = await stateOf(tenant);
        const confirm = () =>
            tenant.operator.confirm(TENANT, confirming(preview), OPERATOR, WEEKS_BEFORE);

        tenant.transactions.failNext = true;
        await assert.rejects(confirm(), /the transaction failed/);
        assert.deepEqual(await stateOf(tenant), before);

        await confirm();
        assert.ok(recordOf(tenant, TENANT.id));
        assert.equal(tenant.audit.entries.length, 1);
    });

    test('where nothing keeps the reasons: a sentence, never that no end is recorded', async () => {
        const tenant = await anInstallation({ ports: { holds: null } });
        const confirm = tenant.operator.confirm(TENANT, {}, OPERATOR, WEEKS_BEFORE);
        await assert.rejects(confirm, /SaaSiCatModule/);
    });

    for (const id of ['', ' ', 't1 ', undefined]) {
        test(`for the tenant ${JSON.stringify(id)}: refused before anything is read`, async () => {
            const tenant = await anInstallation();
            const read = [];
            tenant.holds.listAllOf = async (asked) => void read.push(asked);
            await assert.rejects(
                tenant.operator.confirm({ ...TENANT, id }, {}, OPERATOR, WEEKS_BEFORE),
            );
            assert.deepEqual(read, []);
        });
    }
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe(
    'the operator and whoever else decides about the tenant at that moment',
    { timeout: 20_000 },
    () => {
        test('the tenant came back first: the operator waits, and there is no end to delete it after', () =>
            assertAReturnFirstLeavesNothingToDelete(anInstallationInMemory()));

        test('the operator first: the return waits, and is refused as the tenant is being deleted', () =>
            assertTheOperatorFirstRefusesTheReturn(anInstallationInMemory()));

        test('the run first as the day comes: the operator waits, and is told it has begun', () =>
            assertTheRunFirstLeavesNothingToBegin(anInstallationInMemory()));

        test('the operator first as the day comes: the run waits, and begins no second deletion', () =>
            assertTheOperatorFirstLeavesTheRunNothingToBegin(anInstallationInMemory()));

        test('two operators: the second waits, and one deletion has begun, with the first’s reason', () =>
            assertTwoOperatorsBeginOneDeletion(anInstallationInMemory()));

        test('a suspension first: the operator waits, and is shown the preview that names it', () =>
            assertASuspensionFirstShowsTheOperatorAnotherPreview(anInstallationInMemory()));

        test('the operator first: the suspension waits, and is refused as the deletion has begun', () =>
            assertTheOperatorFirstRefusesTheSuspension(anInstallationInMemory()));
    },
);
