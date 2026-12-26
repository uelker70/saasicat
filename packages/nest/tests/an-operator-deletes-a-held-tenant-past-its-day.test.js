// A pilot, a suspended tenant, one whose change of plan is due and not made or one
// whose account cannot be read was held on its deletion day, and the operator
// decides that it is deleted all the same (`SC-ADM-075`). They are shown what
// holds it and since when a run had found it held, and confirm as before the
// day: the preview, the name, the kind of reason — that the deletion was due is
// one from that day on — and the reason.
//
// Whoever reads the record later finds in it since when the deletion was held
// and by what, and that the operator let it go on, when and why (`SC-PRIV-029`).
// Where nothing holds it any more by the time they confirm, nothing begins here:
// the next run takes it as it takes every tenant due.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { Reflector } from '@nestjs/core';

import { TenantAccessService } from '../dist/index.js';
import { anInstallationInMemory } from './helpers/a-return-beside-a-deletion.js';
import {
    HELD_PAST_ITS_DAY,
    assertAReturnFirstLeavesNothingToDelete,
    assertTheOperatorFirstRefusesTheReturn,
    assertTheRunFirstTakesATenantNothingHoldsAnyMore,
    assertTwoOperatorsBeginOneDeletion,
} from './helpers/an-operator-beside-a-deletion.js';
import { THIS_INSTALLATION } from './helpers/installation-mark.js';
import {
    KEPT,
    LAST_MOMENT,
    OPERATOR,
    REASON,
    SUBSCRIPTION,
    TENANT,
    WEEKS_AFTER,
    WEEKS_BEFORE,
    anInstallation,
    assertRefused,
    confirming,
    deleteByHand,
    reactivate,
    refusalOf,
    stateOf,
    suspend,
} from './helpers/operator-deletion.js';
import {
    DAY,
    DELETES_ON,
    aSubscriberForEveryTenant,
    anOperatorOver,
    contracted,
    endedAt,
    leaveAChangeDue,
    makeTheChange,
    recordOf,
    setUp,
} from './helpers/tenant-deletion.js';

const NEXT_RUN = new Date(WEEKS_AFTER.getTime() + 15 * 60_000);
const DUE = { category: 'due' };
const DELETED = { deleted: 1, halted: 0, failed: 0 };
const HELD = { deleted: 0, halted: 1, failed: 0 };
const NOTHING_DONE = { deleted: 0, halted: 0, failed: 0 };
const EVERY_KIND = ['abuse', 'authority-order', 'tenant-request', 'other-legal', 'due'];

const markPilot = (tenant) => void tenant.subscriptions.pilots.add(SUBSCRIPTION);
const unmarkPilot = (tenant) => void tenant.subscriptions.pilots.delete(SUBSCRIPTION);
const leaveChangeDue = (tenant) => leaveAChangeDue(tenant, TENANT.id);
const makeChange = (tenant) => void makeTheChange(tenant, TENANT.id);
const breakAccount = (tenant) => tenant.charges.break();
/** Has the application's port answer nothing for the subscription. */
const hideSubscription = (tenant) => {
    tenant.subscriptions.listByIds = async () => [];
};
/** Has it answer again, as the port is built to. */
const showSubscription = (tenant) => void delete tenant.subscriptions.listByIds;

const aPilot = async (options) => {
    const tenant = await anInstallation(options);
    markPilot(tenant);
    return tenant;
};

/**
 * What holds a tenant past its day: how it comes about, every reason named for
 * it, and those among them that are a hold the platform found, which alone the
 * record of the deletion keeps.
 */
const HOLDS = [
    { what: 'a pilot', hold: markPilot, heldBy: ['pilot'], found: ['pilot'] },
    { what: 'a suspended tenant', hold: suspend, heldBy: ['suspended'], found: ['suspended'] },
    {
        what: 'a suspended pilot',
        hold: async (tenant) => {
            markPilot(tenant);
            await suspend(tenant);
        },
        heldBy: ['pilot', 'suspended'],
        found: ['pilot', 'suspended'],
    },
    {
        what: 'a tenant whose change of plan is due and not made',
        hold: leaveChangeDue,
        heldBy: ['plan-change-due'],
        found: ['plan-change-due'],
    },
    {
        what: 'a suspended pilot whose change of plan is due and not made',
        hold: async (tenant) => {
            markPilot(tenant);
            await suspend(tenant);
            await leaveChangeDue(tenant);
        },
        heldBy: ['pilot', 'suspended', 'plan-change-due'],
        found: ['pilot', 'suspended', 'plan-change-due'],
    },
    {
        what: 'a suspended tenant of which nobody can tell whether it is a pilot',
        hold: async (tenant) => {
            hideSubscription(tenant);
            await suspend(tenant);
        },
        heldBy: ['pilot-unknown', 'suspended'],
        found: ['suspended'],
    },
    {
        what: 'a tenant of which nobody can tell whether it is a pilot',
        hold: hideSubscription,
        heldBy: ['pilot-unknown'],
        found: null,
    },
    {
        what: 'a tenant whose account cannot be read',
        hold: breakAccount,
        heldBy: ['account-unreadable'],
        found: null,
    },
    {
        what: 'a pilot whose account cannot be read',
        hold: async (tenant) => {
            markPilot(tenant);
            breakAccount(tenant);
        },
        heldBy: ['pilot', 'account-unreadable'],
        found: ['pilot'],
    },
];

const reasonsOf = ({ heldBy }) => heldBy.map(({ reason }) => reason);
/** What the record keeps of a deletion held by `by` from `from` on. */
const heldFrom = (from, by) => by && { from, by };
/** A hold `by` found with the first moment of the deletion day, as JSON carries it to a page. */
const shownHeldFromItsDay = (by) =>
    by && {
        from: DAY.toISOString(),
        fromDays: { until: '2026-11-30', from: DELETES_ON },
        by,
    };

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('what the operator is shown of a tenant held past its day', () => {
    for (const { what, hold, heldBy, found } of HOLDS) {
        test(`${what}: can be deleted from the first moment of the day, as due or for a legal reason`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            for (const at of [DAY, WEEKS_AFTER]) {
                const shown = await tenant.operator.preview(TENANT, at);
                assert.deepEqual([shown.refusal, shown.dayHasCome], [null, true]);
                assert.equal(shown.deletesOn, DELETES_ON);
                assert.deepEqual(reasonsOf(shown), heldBy);
                assert.deepEqual(shown.categories, EVERY_KIND);
                assert.equal(shown.heldPastDay, null, 'no run has found it held yet');
                assert.ok(shown.digest);
            }
        });

        test(`${what}: since when a run had found it held, and by what`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            assert.deepEqual(await tenant.run.deleteDue(DAY), HELD);
            const shown = await tenant.operator.preview(TENANT, WEEKS_AFTER);
            assert.deepEqual(shown.heldPastDay, shownHeldFromItsDay(found));
        });
    }

    test('a pilot before its day has been held by nothing yet', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(LAST_MOMENT);
        const shown = await tenant.operator.preview(TENANT, LAST_MOMENT);
        assert.deepEqual([shown.dayHasCome, shown.heldPastDay], [false, null]);
    });

    test('a pilot suspended since: both hold it, and the first finding stays', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(DAY);
        await suspend(tenant, WEEKS_AFTER);
        await tenant.run.deleteDue(WEEKS_AFTER);
        const shown = await tenant.operator.preview(TENANT, WEEKS_AFTER);
        assert.deepEqual(reasonsOf(shown), ['pilot', 'suspended']);
        assert.deepEqual(shown.heldPastDay, shownHeldFromItsDay(['pilot']));
    });

    test('one nothing holds any more is the run’s: no fingerprint, the application asked nothing, what had held it still said', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(DAY);
        unmarkPilot(tenant);
        const shown = await tenant.operator.preview(TENANT, WEEKS_AFTER);
        assert.equal(shown.refusal.code, 'TENANT_DELETION_LEFT_TO_THE_RUN');
        assert.equal('digest' in shown, false);
        assert.equal(tenant.askedToKeep, 0);
        assert.deepEqual(reasonsOf(shown), []);
        assert.deepEqual(shown.heldPastDay, shownHeldFromItsDay(['pilot']));
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a held tenant the operator deletes past its day', () => {
    for (const { what, hold, found } of HOLDS) {
        test(`${what}: its record says since when a run had found it held and by what, and why the operator let it go on`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            await tenant.run.deleteDue(DAY);

            const answer = await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });

            const startedAt = WEEKS_AFTER.toISOString();
            assert.deepEqual(answer, { tenantId: TENANT.id, deletesOn: DELETES_ON, startedAt });
            const record = recordOf(tenant, TENANT.id);
            assert.deepEqual(record.heldPastDay, heldFrom(DAY, found));
            assert.deepEqual(record.byOperator, {
                category: 'due',
                reason: REASON,
                confirmedAt: WEEKS_AFTER,
            });
            assert.deepEqual([record.deletesOn, record.startedAt], [DELETES_ON, WEEKS_AFTER]);
            assert.equal(
                record.exportBlockedBySuspension,
                Boolean(found?.includes('suspended')),
                'whether the export could not be taken meanwhile',
            );
        });

        test(`${what}: where no run had found it, its record says it was held from the confirmation on`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
            const record = recordOf(tenant, TENANT.id);
            assert.deepEqual(record.heldPastDay, heldFrom(WEEKS_AFTER, found));
            assert.equal(record.byOperator.reason, REASON);
        });

        test(`${what}: the next run erases and closes it while that still holds, and nothing kept names who confirmed it`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            await tenant.run.deleteDue(DAY);
            await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
            assert.deepEqual(tenant.calls, [], 'nothing is erased before the run');

            assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), DELETED);

            const record = recordOf(tenant, TENANT.id);
            assert.ok(record.closedAt);
            assert.deepEqual(record.heldPastDay, heldFrom(DAY, found));
            assert.equal(record.byOperator.category, 'due');
            assert.ok(tenant.calls.includes(`data.erase:${TENANT.id}`));
            const { audited: _audited, ...kept } = await stateOf(tenant);
            assert.doesNotMatch(JSON.stringify(kept), /ops@example\.com|user-ops/);
        });
    }

    test('found held as a pilot, though nobody can tell any more whether it is one: the finding stands', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(DAY);
        hideSubscription(tenant);
        await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
        assert.deepEqual(recordOf(tenant, TENANT.id).heldPastDay, heldFrom(DAY, ['pilot']));
    });

    test('found held as a pilot and suspended by now: the record keeps the finding, the audit log what held it then', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(DAY);
        unmarkPilot(tenant);
        await suspend(tenant);
        await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
        assert.deepEqual(recordOf(tenant, TENANT.id).heldPastDay, heldFrom(DAY, ['pilot']));
        assert.deepEqual(tenant.audit.entries[0].changes.heldBy, ['suspended']);
    });

    test('what held it past the day of an earlier end is not said of the one that decides', async () => {
        const tenant = await aPilot();
        await tenant.run.deleteDue(DAY);
        const later = 'subscription-t1-b';
        await endedAt(tenant, TENANT.id, {
            subscriptionId: later,
            endsAt: new Date('2026-12-02T12:00:00.000Z'),
            deletesOn: '2026-12-14',
        });
        tenant.subscriptions.pilots.add(later);

        await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });

        const { subscriptionId, heldPastDay } = recordOf(tenant, TENANT.id);
        assert.equal(subscriptionId, later);
        assert.deepEqual(heldPastDay, heldFrom(WEEKS_AFTER, ['pilot']));
    });

    for (const category of EVERY_KIND) {
        test(`the kind of reason ${category} is taken`, async () => {
            const tenant = await aPilot();
            await deleteByHand(tenant, { at: WEEKS_AFTER, given: { category } });
            assert.equal(recordOf(tenant, TENANT.id).byOperator.category, category);
        });
    }

    test('a suspended one is closed for everybody from then on, the operator acting as it included', async () => {
        const tenant = await anInstallation();
        await suspend(tenant);
        await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
        const access = new TenantAccessService(tenant.holds, new Reflector());
        for (const actingAsOperator of [false, true]) {
            const read = access.assertAllowed(TENANT.id, { writes: false, actingAsOperator });
            assert.equal((await refusalOf(read)).body.code, 'TENANT_BEING_DELETED');
        }
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('the audit log of a held tenant the operator deletes', () => {
    for (const { what, hold, heldBy } of HOLDS) {
        test(`${what}: says once it began who let it go, due on which day, held by what, never the reason`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            await tenant.run.deleteDue(DAY);
            const seen = [];
            tenant.audit.log = async (entry) => {
                seen.push({ entry, begun: recordOf(tenant, TENANT.id) !== undefined });
            };
            await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
            assert.deepEqual(seen, [
                {
                    begun: true,
                    entry: {
                        actor: OPERATOR,
                        entity: 'TenantDeletion',
                        entityId: recordOf(tenant, TENANT.id).id,
                        action: 'TENANT_DELETION_RELEASED',
                        changes: {
                            subscriptionId: SUBSCRIPTION,
                            deletesOn: DELETES_ON,
                            category: 'due',
                            heldBy,
                        },
                        tenantId: TENANT.id,
                    },
                },
            ]);
        });
    }

    test('before its day a pilot is brought forward, not released: nothing had held it yet', async () => {
        const tenant = await aPilot();
        await deleteByHand(tenant, { at: LAST_MOMENT });
        const [{ action, changes }] = tenant.audit.entries;
        assert.equal(action, 'TENANT_DELETION_BROUGHT_FORWARD');
        assert.equal('heldBy' in changes, false);
        assert.equal(recordOf(tenant, TENANT.id).heldPastDay, null);
    });

    test('before its day a tenant whose change of plan is due is brought forward for a legal reason', async () => {
        const tenant = await anInstallation();
        await leaveChangeDue(tenant);
        const preview = await tenant.operator.preview(TENANT, WEEKS_BEFORE);
        assert.deepEqual([preview.refusal, preview.dayHasCome], [null, false]);
        assert.deepEqual(reasonsOf(preview), ['plan-change-due']);
        await deleteByHand(tenant, { at: WEEKS_BEFORE });
        assert.equal(tenant.audit.entries[0].action, 'TENANT_DELETION_BROUGHT_FORWARD');
        assert.equal(recordOf(tenant, TENANT.id).heldPastDay, null);
    });

    test('where it cannot be written, the deletion stands and the server log says which entry is missing', async () => {
        const tenant = await aPilot();
        tenant.audit.log = async () => {
            throw new Error('the audit log is unreachable');
        };
        await deleteByHand(tenant, { at: WEEKS_AFTER, given: DUE });
        assert.ok(recordOf(tenant, TENANT.id));
        assert.match(tenant.operatorSaid.error.join('\n'), /TENANT_DELETION_RELEASED.*t1/);
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
describe('a pilot past its day that something else holds as well', () => {
    test('a change of plan that is due does not refuse it, and a contract running past the end does all the same', async () => {
        const tenant = await anInstallation();
        await leaveChangeDue(tenant);
        const contract = await contracted(tenant, TENANT.id, new Date('2026-01-01T00:00:00.000Z'));
        const body = await assertRefused(
            tenant,
            () => tenant.operator.confirm(TENANT, {}, OPERATOR, WEEKS_AFTER),
            409,
            'TENANT_DELETION_CONTRACT_STILL_RUNNING',
        );
        assert.deepEqual(body.params, { contractId: contract.id });
    });

    for (const { what, options, prepare, body } of [
        {
            what: 'a contract runs past the end',
            prepare: (tenant) =>
                contracted(tenant, TENANT.id, new Date('2026-01-01T00:00:00.000Z')),
            body: {
                code: 'TENANT_DELETION_CONTRACT_STILL_RUNNING',
                params: { contractId: 'contract-1' },
            },
        },
        {
            what: 'the database is marked as no installation',
            options: { marked: null },
            body: {
                code: 'TENANT_DELETION_INSTALLATION_UNMARKED',
                params: { expected: THIS_INSTALLATION },
            },
        },
        {
            what: 'the database is marked as another installation',
            options: { marked: 'production' },
            body: {
                code: 'TENANT_DELETION_INSTALLATION_DIFFERS',
                params: { expected: THIS_INSTALLATION, marked: 'production' },
            },
        },
        {
            what: 'it has no subscriber',
            prepare: (tenant) => tenant.subscribers.unlinkTenant(TENANT.id, WEEKS_BEFORE),
            body: { code: 'TENANT_DELETION_NO_SUBSCRIBER' },
        },
    ]) {
        test(`${what}: ${body.code}, and nothing is written`, async () => {
            const tenant = await aPilot({ ...options, subscribers: aSubscriberForEveryTenant() });
            await prepare?.(tenant);
            const { message, ...refused } = await assertRefused(
                tenant,
                () => tenant.operator.confirm(TENANT, {}, OPERATOR, WEEKS_AFTER),
                409,
                body.code,
            );
            assert.ok(message);
            assert.deepEqual(refused, body);
            assert.equal(tenant.askedToKeep, 0, 'the application is asked nothing');
        });
    }
});

/**
 * How the last thing that held the tenant falls, and what had held it.
 * `underTheLock` marks what the platform keeps itself and so reads once more
 * under the lock; a pilot's mark is the application's, which no lock is on.
 */
const FALLEN = [
    { what: 'the pilot’s mark was taken off', hold: markPilot, fall: unmarkPilot, had: ['pilot'] },
    {
        what: 'the suspension was lifted',
        hold: suspend,
        fall: (tenant) => reactivate(tenant, WEEKS_AFTER),
        had: ['suspended'],
        underTheLock: true,
    },
    {
        what: 'the change of plan was made',
        hold: leaveChangeDue,
        fall: makeChange,
        had: ['plan-change-due'],
    },
    {
        what: 'the subscription of which nobody could tell is no pilot',
        hold: hideSubscription,
        fall: showSubscription,
        had: null,
    },
    {
        what: 'the account can be read again',
        hold: breakAccount,
        fall: (tenant) => tenant.charges.mend(),
        had: null,
    },
];

/** What changes of a held tenant and leaves it held: how it stood, what changes, what holds it then. */
const STILL_HELD = [
    {
        what: 'one of two holds fell',
        hold: HOLDS[2].hold,
        change: unmarkPilot,
        heldBy: ['suspended'],
    },
    {
        what: 'a suspended tenant’s change of plan was made',
        hold: async (tenant) => {
            await suspend(tenant);
            await leaveChangeDue(tenant);
        },
        change: makeChange,
        heldBy: ['suspended'],
    },
    {
        what: 'the subscription of which nobody could tell is a pilot',
        hold: async (tenant) => {
            markPilot(tenant);
            hideSubscription(tenant);
        },
        change: showSubscription,
        heldBy: ['pilot'],
    },
    {
        what: 'a run has found it held',
        hold: markPilot,
        change: ({ ends }) =>
            ends.recordDeletionHeld(ends.ends[0].id, { from: DAY, by: ['pilot'] }),
        heldBy: ['pilot'],
        underTheLock: true,
    },
];

/** A tenant held past its day that the operator has looked at: `confirm` confirms what they saw. */
async function lookedAt(hold) {
    const tenant = await anInstallation();
    await hold(tenant);
    await tenant.run.deleteDue(LAST_MOMENT);
    const preview = await tenant.operator.preview(TENANT, WEEKS_AFTER);
    assert.equal(preview.refusal, null);
    const confirm = (shown = preview, at = WEEKS_AFTER) =>
        tenant.operator.confirm(TENANT, confirming(shown, DUE), OPERATOR, at);
    return { tenant, confirm };
}

/** When a change lands after the operator's look, and how it is made to land then. */
const MOMENTS = [
    { when: 'before they confirm', land: (_tenant, change) => change() },
    {
        when: 'while the application answers what the tenant keeps',
        land: (tenant, change) => {
            tenant.answer = async () => {
                tenant.answer = async () => structuredClone(KEPT);
                await change();
                return structuredClone(KEPT);
            };
        },
    },
];
const AS_THE_TRANSACTION_OPENS = {
    when: 'as the transaction that would begin it opens',
    land: ({ transactions }, change) => {
        const run = transactions.run;
        transactions.run = async (work) => {
            transactions.run = run;
            await change();
            return run(work);
        };
    },
};
const momentsOf = ({ underTheLock }) =>
    underTheLock ? [...MOMENTS, AS_THE_TRANSACTION_OPENS] : MOMENTS;

/** Has `change` land at `moment`, and keeps the tenant's state right after it in `state`. */
async function landing(tenant, moment, change) {
    const landed = {};
    await moment.land(tenant, async () => {
        await change(tenant);
        landed.state = await stateOf(tenant);
    });
    return landed;
}

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('what held the tenant falls after the operator looked', () => {
    for (const fallen of FALLEN) {
        const { what, hold, fall, had } = fallen;
        for (const moment of momentsOf(fallen)) {
            test(`${what} ${moment.when}: nothing begins here, and the next run deletes it as its own`, async () => {
                const { tenant, confirm } = await lookedAt(hold);
                const landed = await landing(tenant, moment, fall);

                const { status, body } = await refusalOf(confirm());

                assert.deepEqual([status, body.code], [409, 'TENANT_DELETION_LEFT_TO_THE_RUN']);
                assert.deepEqual(await stateOf(tenant), landed.state, 'nothing was written');
                assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), DELETED);
                const { byOperator, heldPastDay } = recordOf(tenant, TENANT.id);
                assert.deepEqual([byOperator, heldPastDay], [null, null]);
            });
        }

        test(`${what} after a run had found it: the run’s record says what had held it, and names no operator`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            await tenant.run.deleteDue(DAY);
            const preview = await tenant.operator.preview(TENANT, WEEKS_AFTER);
            await fall(tenant);
            await assertRefused(
                tenant,
                () =>
                    tenant.operator.confirm(
                        TENANT,
                        confirming(preview, DUE),
                        OPERATOR,
                        WEEKS_AFTER,
                    ),
                409,
                'TENANT_DELETION_LEFT_TO_THE_RUN',
            );
            assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), DELETED);
            const { byOperator, heldPastDay } = recordOf(tenant, TENANT.id);
            assert.equal(byOperator, null);
            assert.deepEqual(heldPastDay, heldFrom(DAY, had));
        });
    }
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('what holds the tenant changes after the operator looked', () => {
    for (const changed of STILL_HELD) {
        const { what, hold, change, heldBy } = changed;
        for (const moment of momentsOf(changed)) {
            test(`${what} ${moment.when}: refused with the preview as it stands, which then begins it`, async () => {
                const { tenant, confirm } = await lookedAt(hold);
                const landed = await landing(tenant, moment, change);

                const { status, body } = await refusalOf(confirm());

                assert.deepEqual([status, body.code], [409, 'TENANT_DELETION_PREVIEW_CHANGED']);
                assert.deepEqual(await stateOf(tenant), landed.state, 'nothing was written');
                assert.deepEqual(reasonsOf(body.preview), heldBy);
                await confirm(body.preview);
                assert.ok(recordOf(tenant, TENANT.id));
            });
        }
    }

    test('the day came since: what was shown as early is due now, and is confirmed as that', async () => {
        const tenant = await aPilot();
        const preview = await tenant.operator.preview(TENANT, LAST_MOMENT);
        const confirm = (shown, given) =>
            tenant.operator.confirm(TENANT, confirming(shown, given), OPERATOR, DAY);

        const { preview: standing } = await assertRefused(
            tenant,
            () => confirm(preview),
            409,
            'TENANT_DELETION_PREVIEW_CHANGED',
        );

        assert.deepEqual([standing.dayHasCome, standing.categories], [true, EVERY_KIND]);
        await confirm(standing, DUE);
        assert.deepEqual(recordOf(tenant, TENANT.id).heldPastDay, heldFrom(DAY, ['pilot']));
        assert.equal(tenant.audit.entries[0].action, 'TENANT_DELETION_RELEASED');
    });

    test('a confirmation that cannot be written begins nothing and audits nothing, and the next one begins it', async () => {
        const { tenant, confirm } = await lookedAt(markPilot);
        const before = await stateOf(tenant);
        tenant.transactions.failNext = true;
        await assert.rejects(confirm(), /the transaction failed/);
        assert.deepEqual(await stateOf(tenant), before);
        await confirm();
        assert.deepEqual(recordOf(tenant, TENANT.id).heldPastDay, heldFrom(WEEKS_AFTER, ['pilot']));
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a run that comes to the tenant after the operator began its deletion', () => {
    /** The operator deleting the tenant at `at`, over the same ports as the run. */
    async function byHand(run, at) {
        const { service } = anOperatorOver(run);
        const preview = await service.preview(TENANT, at);
        await service.confirm(TENANT, confirming(preview, DUE), OPERATOR, at);
    }

    /**
     * Has `meanwhile` happen once the run has read what is due and what holds it:
     * as it spends its time on another tenant, before it comes to this one.
     */
    function beforeTheRunComesToIt(tenant, meanwhile) {
        const { findByTenantId } = tenant.subscribers;
        tenant.subscribers.findByTenantId = async (...args) => {
            tenant.subscribers.findByTenantId = findByTenantId;
            await meanwhile();
            return findByTenantId(...args);
        };
    }

    /** Asserts that the run left the operator's deletion as it was, and said nothing of it. */
    function assertLeftAlone(tenant) {
        const record = recordOf(tenant, TENANT.id);
        assert.deepEqual([record.byOperator.category, record.closedAt], ['due', null]);
        assert.equal(tenant.ends.ends[0].deletionHeld, null, 'no hold is kept of a begun deletion');
        assert.deepEqual([tenant.said.warn, tenant.said.error], [[], []]);
    }

    for (const [what, hold] of [
        ['a pilot', markPilot],
        ['a suspended tenant', suspend],
    ]) {
        test(`${what} it had read as held is begun: it keeps no hold and says none, and the next run closes it`, async () => {
            const tenant = await anInstallation();
            await hold(tenant);
            beforeTheRunComesToIt(tenant, () => byHand(tenant, WEEKS_AFTER));

            assert.deepEqual(await tenant.run.deleteDue(WEEKS_AFTER), NOTHING_DONE);
            assertLeftAlone(tenant);
            assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), DELETED);
        });

        test(`${what} held and begun while the application answers the run: the same`, async () => {
            let tenant;
            const keep = {
                keep: async () => {
                    await hold(tenant);
                    await byHand(tenant, WEEKS_AFTER);
                    return [];
                },
            };
            tenant = await anInstallation({ keep });

            assert.deepEqual(await tenant.run.deleteDue(WEEKS_AFTER), NOTHING_DONE);
            assertLeftAlone(tenant);
            assert.deepEqual(await tenant.run.deleteDue(NEXT_RUN), DELETED);
        });
    }

    test('one that another run has closed since, its subscriber’s link with it, is not held for having no subscriber', async () => {
        const tenant = await aPilot({ subscribers: aSubscriberForEveryTenant() });
        beforeTheRunComesToIt(tenant, async () => {
            await byHand(tenant, WEEKS_AFTER);
            const { ports, subscribers } = tenant;
            const other = await setUp({ shared: ports, subscribers });
            assert.deepEqual(await other.service.deleteDue(WEEKS_AFTER), DELETED);
        });

        assert.deepEqual(await tenant.run.deleteDue(WEEKS_AFTER), NOTHING_DONE);
        assert.deepEqual([tenant.said.warn, tenant.said.error], [[], []]);
    });
});

// @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe(
    'the operator and whoever else decides about a held tenant at that moment',
    { timeout: 20_000 },
    () => {
        test('the held pilot came back first: the operator waits, and there is no end to delete it after', () =>
            assertAReturnFirstLeavesNothingToDelete(anInstallationInMemory(), HELD_PAST_ITS_DAY));

        test('the operator first: the return waits, and is refused as the tenant is being deleted', () =>
            assertTheOperatorFirstRefusesTheReturn(anInstallationInMemory(), HELD_PAST_ITS_DAY));

        test('the mark fell and the run was first: the operator waits, and is told it has begun', () =>
            assertTheRunFirstTakesATenantNothingHoldsAnyMore(anInstallationInMemory()));

        test('two operators: the second waits, and one deletion has begun, with the first’s reason', () =>
            assertTwoOperatorsBeginOneDeletion(anInstallationInMemory(), HELD_PAST_ITS_DAY));
    },
);
