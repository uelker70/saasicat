// A tenant whose subscription ended comes back before its deletion day with a
// new subscription on the same row, at the catalogue's current terms
// (`SC-CANC-039`). The new subscription, its contract, and the lift of the end
// and of the reason it put the tenant in are written in one transaction, which
// first locks that reason: a deletion that begins beside the return locks the
// same one, so exactly one of the two acts on it.
//
// Fahrschule Weber's subscription ended on 30 September, its data is deleted
// on 30 October, Berlin time. The subscription, its subscriber and its payment
// method are stood in for; the contract is composed and written by the
// platform's own services, over the in-memory stores a deletion runs on
// (`helpers/subscription-return.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';

import { TaxTreatments, TenantDataExportService } from '../dist/billing/index.js';
import { TenantAccessService } from '../dist/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { FakeSubscriberRepository } from '../dist/testing/index.js';
import {
    ADMIN,
    ADMIN_TAG,
    DELETES_ON,
    DELETION_DAY,
    ENDED,
    LAST_MOMENT,
    RETURN_AT,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    V2,
    V3,
    V4,
    aDeletionHeldAtItsBeginning,
    aReturnHeldAfterItsChecks,
    aReturnHeldAtItsWrite,
    aRunThatListed,
    aTenantThatEnded,
    concludedBeforeTheContractsAreRead,
    contractsOf,
    deletedAfterASecondEnd,
    endsOf,
    firstEndedReasonOf,
    reasonsOf,
    refusedWritingNothing,
    untilItWaitsOrEnds,
    whatIsKept,
} from './helpers/subscription-return.js';
import { aRateCutAfter } from './helpers/invoice-run.js';
import {
    TAX_SETTINGS,
    TEST_TAX_ADAPTER,
    incompleteAddressRefusal,
    unsupportedTaxCase,
} from './helpers/tax-adapter.js';
import { RUN, SubscriptionsOfTheEnds, contracted } from './helpers/tenant-deletion.js';

/**
 * One month on from the return, at the time of day it came back in Berlin:
 * ten o'clock on 20 October in summer time, ten o'clock on 20 November in
 * winter time. The first period of the new subscription.
 */
const FIRST_PERIOD_ENDS = new Date('2026-11-20T09:00:00.000Z');

/** A quarter of an hour after the end: the run that records it. */
const RECORDED = new Date('2026-09-30T22:15:00.000Z');

/** An hour after the return: an add-on the tenant books on the subscription it came back on. */
const BOOKED_SINCE = new Date('2026-10-20T09:00:00.000Z');

const refusedWith = (code) => (error) => error.response?.code === code;

/** When the booking `id` was cancelled and when that lands, as kept. */
async function bookingEndOf(tenant, id) {
    const booking = await tenant.bookings.findById(id);
    return [booking.canceledAt, booking.canceledEffectiveAt];
}

/** Holds `tenantId` back with an open reason of `kind`. */
const heldBy = (tenant, kind, since = ENDED) =>
    tenant.holds.record({
        tenantId: TENANT,
        kind,
        reference: kind === 'overdue' ? 'invoice-2026-09' : SUBSCRIPTION,
        note: null,
        since,
        recordedBy: kind === 'suspended' ? 'cli:ops' : RUN,
    });

const accessOver = (tenant) => new TenantAccessService(tenant.holds, new Reflector());

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a tenant that comes back before its deletion day', () => {
    test('on 20 October: the end and its reason lifted, the subscription running on the version on sale, its contract in force from then', async () => {
        const tenant = await aTenantThatEnded();

        const returned = await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.deepEqual(returned, {
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
            planVersionId: V3.id,
            periodStart: RETURN_AT,
            periodEnd: FIRST_PERIOD_ENDS,
        });
        const row = tenant.subscription.row;
        assert.deepEqual(
            {
                status: row.status,
                plan: row.plan,
                billingCycle: row.billingCycle,
                planVersionId: row.planVersionId,
                currentPeriodStart: row.currentPeriodStart,
                currentPeriodEnd: row.currentPeriodEnd,
                canceledAt: row.canceledAt,
                canceledEffectiveAt: row.canceledEffectiveAt,
            },
            {
                status: 'ACTIVE',
                plan: 'STANDARD',
                billingCycle: 'MONTHLY',
                planVersionId: V3.id,
                currentPeriodStart: RETURN_AT,
                currentPeriodEnd: FIRST_PERIOD_ENDS,
                canceledAt: null,
                canceledEffectiveAt: null,
            },
        );
        const [reason] = reasonsOf(tenant);
        assert.equal(reason.kind, 'ended');
        assert.deepEqual([reason.liftedAt, reason.liftedBy], [RETURN_AT, ADMIN_TAG]);
        const [end] = endsOf(tenant);
        // The end is lifted, and names nobody it did not name before.
        assert.deepEqual(
            { liftedAt: end.liftedAt, recordedBy: end.recordedBy },
            { liftedAt: RETURN_AT, recordedBy: RUN },
        );
        assert.equal((await accessOver(tenant).accessOf(TENANT)).state, 'open');
    });

    test('its contract is the catalogue of today, priced and granting what the version on sale does', async () => {
        const tenant = await aTenantThatEnded();

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        const [contract] = await contractsOf(tenant);
        const planLine = contract.lineItems.find((line) => line.kind === 'plan');
        assert.deepEqual(
            {
                effectiveFrom: contract.effectiveFrom,
                effectiveUntil: contract.effectiveUntil,
                originalPlanVersionId: contract.originalPlanVersionId,
                planVersion: planLine.sourceVersionId,
                priceNet: planLine.priceNet,
                lines: contract.lineItems.map((line) => line.kind),
                granted: contract.entitlementSnapshot,
            },
            {
                effectiveFrom: RETURN_AT,
                effectiveUntil: null,
                originalPlanVersionId: V3.id,
                planVersion: V3.id,
                priceNet: 59,
                lines: ['plan'],
                granted: { plan: 'STANDARD', quotas: { users: 8 }, features: ['CORE', 'REPORTS'] },
            },
        );
        assert.deepEqual(tenant.calls.invalidated, [TENANT]);
        assert.deepEqual(tenant.calls.charged, [TENANT, TENANT], 'before its window, and after');
    });

    test('is audited for the tenant, naming the end it lifted', async () => {
        const tenant = await aTenantThatEnded();

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.deepEqual(tenant.calls.audited, [
            {
                actor: ADMIN,
                entity: 'Subscription',
                entityId: TENANT,
                tenantId: TENANT,
                action: 'SUBSCRIPTION_RETURNED',
                changes: {
                    plan: 'STANDARD',
                    billingCycle: 'MONTHLY',
                    planVersionId: V3.id,
                    endedAt: ENDED.toISOString(),
                    deletesOn: DELETES_ON,
                    endedSpecialTerms: [],
                },
            },
        ]);
    });

    test('a pilot that comes back is a pilot no more: its contract grants what it bought', async () => {
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.isPilot, false);
        const [contract] = await contractsOf(tenant);
        assert.deepEqual(contract.entitlementSnapshot, {
            plan: 'STANDARD',
            quotas: { users: 8 },
            features: ['CORE', 'REPORTS'],
        });
        assert.deepEqual(tenant.calls.audited[0].changes.endedSpecialTerms, ['isPilot']);
    });

    test('limits and a price of the operator’s own end with it: its contract is the catalogue’s, and the audit names what ended', async () => {
        const tenant = await aTenantThatEnded({
            row: {
                customLimits: { quotas: { users: 50 }, features: ['API'] },
                customMonthlyNet: 39,
                customNote: 'Framework agreement 2025',
            },
        });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        const [contract] = await contractsOf(tenant);
        assert.deepEqual(contract.entitlementSnapshot, {
            plan: 'STANDARD',
            quotas: { users: 8 },
            features: ['CORE', 'REPORTS'],
        });
        assert.deepEqual(tenant.calls.audited[0].changes.endedSpecialTerms, [
            'customLimits',
            'customMonthlyNet',
        ]);
    });

    test('an add-on of the subscription that ended stays ended with it: the return grants it not, and no contract of it names it', async () => {
        const tenant = await aTenantThatEnded({ ended: false });
        const booked = await tenant.bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: new Date('2026-03-01T00:00:00.000Z'),
        });
        await tenant.subscriptionEnds.recordEnded(RECORDED);

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.deepEqual(await bookingEndOf(tenant, booked.id), [ENDED, ENDED]);
        const [contract] = await contractsOf(tenant);
        assert.deepEqual(
            contract.lineItems.map((line) => line.kind),
            ['plan'],
        );
        assert.deepEqual(contract.entitlementSnapshot.features, ['CORE', 'REPORTS']);
        const granted = await tenant.entitlements.computeLimits(TENANT, BOOKED_SINCE);
        assert.deepEqual([...granted.features].sort(), ['CORE', 'REPORTS']);
    });

    test('an invoice still unpaid keeps it read-only for that invoice alone', async () => {
        const tenant = await aTenantThatEnded();
        await heldBy(tenant, 'overdue', new Date('2026-09-15T00:00:00.000Z'));

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        const access = await accessOver(tenant).accessOf(TENANT);
        assert.equal(access.state, 'read-only');
        assert.deepEqual(
            access.holds.map((hold) => hold.kind),
            ['overdue'],
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the deletion day, in the installation’s days, is where coming back stops', () => {
    test('the last moment of the day before is still in time', async () => {
        const tenant = await aTenantThatEnded();

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, LAST_MOMENT);

        assert.equal(endsOf(tenant)[0].liftedAt, LAST_MOMENT);
    });

    test('from midnight of the deletion day it is refused, naming the day, and nothing is written', async () => {
        const tenant = await aTenantThatEnded();

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, DELETION_DAY),
            'TENANT_RETURN_DELETION_DAY_REACHED',
        );
        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, DELETION_DAY),
            (error) => {
                assert.equal(error.response.params.deletesOn, DELETES_ON);
                // Said to be a day, so a page writes it as it writes days.
                assert.deepEqual(error.response.dayParams, ['deletesOn']);
                return true;
            },
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a return that is refused writes nothing', () => {
    test('once the deletion has begun, as the tenant is answered wherever it asks', async () => {
        const tenant = await aTenantThatEnded();
        await heldBy(tenant, 'deleting', RETURN_AT);

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'TENANT_BEING_DELETED',
        );
    });

    test('while the operator suspends the tenant', async () => {
        const tenant = await aTenantThatEnded();
        await heldBy(tenant, 'suspended', RETURN_AT);

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'TENANT_SUSPENDED',
        );
    });

    test('where no end is recorded to come back from', async () => {
        const tenant = await aTenantThatEnded({ ended: false });

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'TENANT_RETURN_NOT_ENDED',
        );
    });

    test('a second time: the tenant came back already', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        tenant.calls.audited.length = 0;

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, LAST_MOMENT),
            'TENANT_RETURN_NOT_ENDED',
        );
    });

    test('where the contract cannot be written: the subscription, the reason and the end stay as they were', async () => {
        const tenant = await aTenantThatEnded();
        tenant.contracts.failNext = true;
        const before = await whatIsKept(tenant);

        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            /connection reset/,
        );

        assert.deepEqual(await whatIsKept(tenant), before);
    });

    test('where the transaction fails as it ends: no contract stays either', async () => {
        const tenant = await aTenantThatEnded();
        tenant.transactions.failNext = true;
        const before = await whatIsKept(tenant);

        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            /the transaction failed/,
        );

        assert.deepEqual(await whatIsKept(tenant), before);
    });

    test('a tenant without a subscriber is refused before anything is written, an add-on included', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: new Date('2026-03-01T00:00:00.000Z'),
        });
        tenant.state.subscriberMissing = true;

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'SUBSCRIBER_REQUIRED',
        );
    });

    test('where a gateway takes payment methods and the subscriber has none in use', async () => {
        const tenant = await aTenantThatEnded({ gateway: true });

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'TENANT_RETURN_PAYMENT_METHOD_REQUIRED',
        );
    });

    test('a plan sold only by a contract of its own, or one the catalogue does not sell', async () => {
        const tenant = await aTenantThatEnded();

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(
                TENANT,
                { plan: 'ENTERPRISE', billingCycle: 'MONTHLY' },
                ADMIN,
                RETURN_AT,
            ),
            'PLAN_NOT_SELF_SERVICE',
        );
        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(
                TENANT,
                { plan: 'PLATINUM', billingCycle: 'MONTHLY' },
                ADMIN,
                RETURN_AT,
            ),
            'PLAN_NOT_IN_CATALOG',
        );
    });

    test('where a contract came to run while the return was being taken out, which looking again resolves', async () => {
        const tenant = await aTenantThatEnded();
        const runningFrom = tenant.contractService.runningFrom.bind(tenant.contractService);
        let asked = 0;
        tenant.contractService.runningFrom = async (tenantId, at) => {
            asked += 1;
            if (asked === 2) await contracted(tenant, TENANT, RETURN_AT);
            return runningFrom(tenantId, at);
        };

        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            refusedWith('SUBSCRIPTION_CONTRACT_CHANGED'),
        );
        assert.equal((await contractsOf(tenant)).length, 1, 'the one written beside it');
        assert.deepEqual(
            endsOf(tenant).map((end) => end.liftedAt),
            [null],
        );
    });
});

// @requirement SC-SUB-063 — A first contract ends with its subscription, and none begins once that is over
describe('a contract written beside a return, or on its way since before the end', () => {
    const A_MOMENT_LATER = new Date(RETURN_AT.getTime() + 1);

    for (const [name, from] of [
        ['that runs', RETURN_AT],
        ['that begins later', A_MOMENT_LATER],
    ]) {
        test(`one ${name}, written once the return is being written: refused, and all of the return taken back`, async () => {
            const tenant = await aTenantThatEnded();
            const before = await whatIsKept(tenant);
            const held = aReturnHeldAtItsWrite(tenant);

            const returning = tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
            await held.arrived;
            await contracted(tenant, TENANT, from);
            held.open();

            await assert.rejects(returning, refusedWith('SUBSCRIPTION_CONTRACT_CHANGED'));
            assert.deepEqual(await whatIsKept(tenant), { ...before, contracts: 1 });
            assert.deepEqual(tenant.calls.audited, []);
        });
    }

    test('one that is over by the return, written once the return is being written: the tenant comes back', async () => {
        const tenant = await aTenantThatEnded();
        const held = aReturnHeldAtItsWrite(tenant);

        const returning = tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        await held.arrived;
        await contracted(tenant, TENANT, new Date('2026-01-01T00:00:00.000Z'), RETURN_AT);
        held.open();

        await returning;
        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });

    const A_DAY_BEFORE_THE_END = new Date(ENDED.getTime() - 86_400_000);
    for (const [name, from, written] of [
        ['from the end on', ENDED, []],
        ['from a day before the end', A_DAY_BEFORE_THE_END, [ENDED]],
    ]) {
        const onItsWay = async () => {
            const tenant = await aTenantThatEnded();
            const freezing = tenant.freeze
                .freezeOnPlanChange(TENANT, 'STANDARD', 'MONTHLY', from, null)
                .then(
                    () => null,
                    (error) => error.response?.code,
                );
            assert.equal(
                await freezing,
                written.length > 0 ? null : 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED',
            );
            assert.deepEqual(
                (await contractsOf(tenant)).map((contract) => contract.effectiveUntil),
                written,
            );
            return tenant;
        };

        test(`the first contract of a change made before it, ${name}: the tenant can come back`, async () => {
            const tenant = await onItsWay();

            await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

            assert.equal(tenant.subscription.row.status, 'ACTIVE');
        });

        test(`the first contract of a change made before it, ${name}: the tenant is deleted on its day`, async () => {
            const tenant = await onItsWay();

            assert.deepEqual(await tenant.run.service.deleteDue(DELETION_DAY), {
                deleted: 1,
                halted: 0,
                failed: 0,
            });
        });
    }
});

// @requirement SC-CANC-036 — A tenant that cannot come back because a contract still runs is told so
describe('a contract that still runs although the subscription ended', () => {
    const BEFORE = new Date('2026-01-01T00:00:00.000Z');
    const AFTER_THE_RETURN = new Date(RETURN_AT.getTime() + 1);

    for (const [name, from, until] of [
        ['the ended subscription’s, recorded without an end', BEFORE, null],
        ['one whose end lies a moment after the return', BEFORE, AFTER_THE_RETURN],
        ['one that begins only later', AFTER_THE_RETURN, null],
    ]) {
        test(`${name}: refused before anything is written, naming the contract to the operator`, async () => {
            const tenant = await aTenantThatEnded();
            const running = await contracted(tenant, TENANT, from, until);

            await refusedWritingNothing(
                tenant,
                tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
                'TENANT_RETURN_CONTRACT_STILL_RUNNING',
            );
            await assert.rejects(
                tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
                (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.deepEqual(error.response.params, { contractId: running.id });
                    assert.ok(error.response.message.startsWith(`Contract '${running.id}'`));
                    assert.match(error.response.message, /end that contract/);
                    return true;
                },
            );
        });
    }

    test('one that ended by the moment of the return keeps nobody from coming back', async () => {
        const tenant = await aTenantThatEnded();
        await contracted(tenant, TENANT, BEFORE, RETURN_AT);

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });

    test('the preview says it, with the deletion day that still applies', async () => {
        const tenant = await aTenantThatEnded();
        await contracted(tenant, TENANT, BEFORE);

        assert.deepEqual(await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT), {
            refusal: 'contract-still-running',
            deletesOn: DELETES_ON,
        });
    });

    test('once the operator ended it, the tenant comes back', async () => {
        const tenant = await aTenantThatEnded();
        const running = await contracted(tenant, TENANT, BEFORE);
        await tenant.contractService.terminate(running.id, {
            tenantId: TENANT,
            effectiveUntil: ENDED,
            status: 'terminated',
        });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });

    test('what refuses the return for good is said first: the deletion day, a suspension', async () => {
        const tenant = await aTenantThatEnded();
        await contracted(tenant, TENANT, BEFORE);
        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, DELETION_DAY),
            refusedWith('TENANT_RETURN_DELETION_DAY_REACHED'),
        );

        await heldBy(tenant, 'suspended');
        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            refusedWith('TENANT_SUSPENDED'),
        );
    });

    test('the contract of a return concluded beside this one is not mistaken for it', async () => {
        const tenant = await aTenantThatEnded();
        concludedBeforeTheContractsAreRead(tenant, () =>
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
        );

        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            refusedWith('TENANT_RETURN_NOT_ENDED'),
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('with a payment method where a gateway takes them', () => {
    test('a tenant whose subscriber has one in use comes back', async () => {
        const tenant = await aTenantThatEnded({
            gateway: true,
            paymentMethod: { id: 'pm-1', subscriberId: 'subscriber-t1' },
        });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });

    test('without a gateway none is asked for', async () => {
        const tenant = await aTenantThatEnded({ gateway: false, paymentMethod: null });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a return and a deletion beside it lock the same reason', { timeout: 5000 }, () => {
    test('the deletion first: the return waits for it, finds the tenant being deleted and is refused', async () => {
        const tenant = await aTenantThatEnded();
        const held = aDeletionHeldAtItsBeginning(tenant);

        const deleting = tenant.run.service.deleteDue(DELETION_DAY);
        await held.arrived;
        const returning = tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, LAST_MOMENT);
        await untilItWaitsOrEnds(tenant.holds, returning);
        held.open();

        await assert.rejects(returning, refusedWith('TENANT_BEING_DELETED'));
        await deleting;
        assert.equal(endsOf(tenant)[0].liftedAt, null);
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
        assert.equal((await contractsOf(tenant)).length, 0);
    });

    test('the return first: the deletion waits for it, finds the reason lifted and begins nothing', async () => {
        const tenant = await aTenantThatEnded();
        const held = aReturnHeldAtItsWrite(tenant);

        const returning = tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, LAST_MOMENT);
        await held.arrived;
        const deleting = tenant.run.service.deleteDue(DELETION_DAY);
        await untilItWaitsOrEnds(tenant.holds, deleting);
        held.open();

        await returning;
        assert.deepEqual(await deleting, { deleted: 0, halted: 0, failed: 0 });
        assert.deepEqual(tenant.records.deletions, []);
        assert.deepEqual(
            reasonsOf(tenant).filter((reason) => reason.liftedAt === null),
            [],
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('two returns beside each other', { timeout: 5000 }, () => {
    test('the one that waited is refused, and ends no add-on the tenant booked once the other took it back', async () => {
        const tenant = await aTenantThatEnded();
        const held = aReturnHeldAfterItsChecks(tenant);

        const waiting = tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        await held.arrived;
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        const bookedSince = await tenant.bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: BOOKED_SINCE,
        });
        held.open();

        await assert.rejects(waiting, refusedWith('TENANT_RETURN_NOT_ENDED'));
        assert.deepEqual(await bookingEndOf(tenant, bookedSince.id), [null, null]);
        assert.equal((await contractsOf(tenant)).length, 1);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('after it came back', () => {
    test('a cancellation that lands again is recorded as an end of its own, with a day of its own', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        const secondEnd = new Date('2027-03-31T22:00:00.000Z');
        const declared = new Date('2027-02-10T09:00:00.000Z');

        const told = await tenant.subscriptionEnds.announce(
            { tenantId: TENANT, subscriptionId: SUBSCRIPTION, by: ADMIN_TAG },
            secondEnd,
            tenant.subscriptionEnds.deletionFor(SUBSCRIPTION, secondEnd, declared),
            declared,
        );
        Object.assign(tenant.subscription.row, {
            canceledAt: declared,
            canceledEffectiveAt: secondEnd,
        });
        const recorded = await tenant.subscriptionEnds.recordEnded(
            new Date('2027-03-31T22:15:00.000Z'),
        );

        assert.deepEqual(told, {
            days: { readOnlyDays: 30, readOnlyUntil: '2027-04-30', deletesOn: '2027-05-01' },
            onRecord: false,
        });
        assert.deepEqual(recorded, { ended: 1 });
        const standing = endsOf(tenant).filter((end) => end.liftedAt === null);
        assert.deepEqual(
            standing.map((end) => [end.endsAt, end.deletesOn]),
            [[secondEnd, '2027-05-01']],
        );
        const open = reasonsOf(tenant).filter((reason) => reason.liftedAt === null);
        assert.deepEqual(
            open.map((reason) => reason.kind),
            ['ended'],
        );
    });

    test('its export is no longer offered: no end stands', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        const exports = new TenantDataExportService(
            tenant.ends,
            {
                export: async () => ({
                    content: new Uint8Array([1]),
                    mediaType: 'application/zip',
                }),
            },
            new SubscriptionsOfTheEnds(tenant.ends),
            accessOver(tenant),
        );

        await assert.rejects(
            exports.take(TENANT, ADMIN, RETURN_AT),
            refusedWith('TENANT_EXPORT_NOT_OFFERED'),
        );
    });

    test('once deleted after a later end, the reason it lifted names the tenant’s administrator, not the operator', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        const [contract] = await contractsOf(tenant);

        const deleted = await deletedAfterASecondEnd(tenant, contract.id);

        assert.equal(deleted.deleted, 1);
        assert.equal(firstEndedReasonOf(tenant).liftedBy, 'tenant-admin');
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('what the tenant is shown before it comes back', () => {
    test('the catalogue of today: the version on sale, its price, its first period and the notice it is owed', async () => {
        const tenant = await aTenantThatEnded({ gateway: true });

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.deepEqual(preview, {
            refusal: null,
            deletesOn: DELETES_ON,
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
            planVersionId: V3.id,
            periodStart: RETURN_AT,
            periodEnd: FIRST_PERIOD_ENDS,
            blockers: [],
            price: {
                currency: 'EUR',
                billingCycle: 'monthly',
                subtotalNet: 59,
                discountNet: 0,
                totalNet: 59,
                vatRate: 19,
                totalGross: 70.21,
            },
            dueNet: null,
            proration: null,
            earlierContractNet: null,
            openPeriods: null,
            cancellationNoticeDays: 30,
            paymentMethodRequired: true,
        });
    });

    test('an add-on of the subscription that ended costs nothing in it', async () => {
        const tenant = await aTenantThatEnded();
        await tenant.bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: new Date('2026-03-01T00:00:00.000Z'),
        });

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.equal(preview.price.totalNet, 59);
        assert.equal(
            (await tenant.bookings.listActiveBySubscription(SUBSCRIPTION, RETURN_AT)).length,
            1,
        );
    });

    test('from the deletion day, why not — and nothing is written', async () => {
        const tenant = await aTenantThatEnded();
        const before = await whatIsKept(tenant);

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, DELETION_DAY);

        assert.deepEqual(preview, { refusal: 'deletion-day-reached', deletesOn: DELETES_ON });
        assert.deepEqual(await whatIsKept(tenant), before);
    });

    test('the price of the version it paid until then is not the one shown', async () => {
        const tenant = await aTenantThatEnded();

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.notEqual(preview.planVersionId, V2.id);
        assert.notEqual(preview.price.totalNet, 49);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the plan it comes back on is refused as a plan change to it would be', () => {
    const STARTER_MONTHLY = { plan: 'STARTER', billingCycle: 'MONTHLY' };

    test('one whose limits the tenant’s use today exceeds, naming the quota, and nothing is written', async () => {
        const tenant = await aTenantThatEnded({ usage: { users: 5 } });
        const before = await whatIsKept(tenant);

        await assert.rejects(
            tenant.service.takeOut(TENANT, STARTER_MONTHLY, ADMIN, RETURN_AT),
            (error) => {
                assert.equal(error.getStatus(), 400);
                assert.deepEqual(error.response, {
                    code: 'PLAN_CHANGE_BLOCKED',
                    message: 'The plan change is blocked.',
                    blockers: [
                        {
                            code: 'QUOTA_OVER_TARGET',
                            message:
                                'Current usage 5 exceeds the limit of 3 (users) you would have ' +
                                'on the Starter plan. Please reduce usage first.',
                            params: {
                                used: '5',
                                targetMax: 3,
                                quotaKey: 'users',
                                planName: 'Starter',
                            },
                        },
                    ],
                });
                return true;
            },
        );
        assert.deepEqual(await whatIsKept(tenant), before);
        assert.deepEqual(tenant.calls.audited, []);
    });

    test('a rhythm the plan is not sold in', async () => {
        const tenant = await aTenantThatEnded();

        await assert.rejects(
            tenant.service.takeOut(
                TENANT,
                { plan: 'FLEX', billingCycle: 'YEARLY' },
                ADMIN,
                RETURN_AT,
            ),
            (error) => {
                assert.equal(error.response?.code, 'PLAN_CHANGE_BLOCKED');
                assert.deepEqual(
                    error.response.blockers.map((blocker) => blocker.code),
                    ['PLAN_NOT_SOLD_IN_CYCLE'],
                );
                return true;
            },
        );
    });

    test('measured against the version on sale, not the one it paid until then', async () => {
        // The version it ended on held five users, the one on sale holds eight.
        const tenant = await aTenantThatEnded({ usage: { users: 7 } });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.planVersionId, V3.id);
    });

    test('a special contract it ended on is over, not left: it comes back on a plan of the catalogue', async () => {
        const tenant = await aTenantThatEnded({
            row: { plan: 'ENTERPRISE', planVersionId: 'pv-enterprise-1' },
        });

        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);

        assert.equal(tenant.subscription.row.plan, 'STANDARD');
    });

    test('shown before it comes back, as a plan change’s preview shows them, without a price', async () => {
        const tenant = await aTenantThatEnded({ usage: { users: 5 } });

        const preview = await tenant.service.preview(TENANT, STARTER_MONTHLY, RETURN_AT);

        assert.deepEqual(
            preview.blockers.map((blocker) => blocker.code),
            ['QUOTA_OVER_TARGET'],
        );
        assert.equal(preview.price, null);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the version it comes back on is the one its preview showed', () => {
    // The page opened at 08:00 and showed V3 at 59 €; V4 at 69 € succeeds it
    // on sale five minutes later, while the page is still open.
    const SUCCESSOR_FROM = new Date('2026-10-20T08:05:00.000Z');
    const JUST_BEFORE = new Date(SUCCESSOR_FROM.getTime() - 1);

    test('named, and still on sale a millisecond before its successor, it is bound and priced', async () => {
        const tenant = await aTenantThatEnded({ successorFrom: SUCCESSOR_FROM });
        const shown = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        const returned = await tenant.service.takeOut(
            TENANT,
            { ...STANDARD_MONTHLY, planVersionId: shown.planVersionId },
            ADMIN,
            JUST_BEFORE,
        );

        assert.equal(returned.planVersionId, V3.id);
        assert.equal(tenant.subscription.row.planVersionId, V3.id);
        const [contract] = await contractsOf(tenant);
        assert.equal(contract.priceSnapshot.totalNet, 59);
    });

    test('no longer on sale from its successor’s start, it is refused with the preview as it stands, and nothing is written', async () => {
        const tenant = await aTenantThatEnded({ successorFrom: SUCCESSOR_FROM });
        const before = await whatIsKept(tenant);

        await assert.rejects(
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, SUCCESSOR_FROM),
            (error) => {
                assert.equal(error.getStatus(), 409);
                const body = error.getResponse();
                assert.equal(body.code, 'PLAN_CHANGE_QUOTE_CHANGED');
                assert.deepEqual(body.params, { planVersionId: V3.id });
                assert.equal(body.preview.planVersionId, V4.id);
                assert.equal(body.preview.price.totalNet, 69);
                assert.equal(body.preview.periodStartDays.from, '2026-10-20');
                return true;
            },
        );
        assert.deepEqual(await whatIsKept(tenant), before);
        assert.deepEqual(tenant.calls.audited, []);

        await tenant.service.takeOut(
            TENANT,
            { ...STANDARD_MONTHLY, planVersionId: V4.id },
            ADMIN,
            SUCCESSOR_FROM,
        );
        assert.equal(tenant.subscription.row.planVersionId, V4.id);
    });

    test('one that stops taking bookings between the check and the write is not bound, and nothing is written', async () => {
        const tenant = await aTenantThatEnded();
        // Read on sale by the return, ended before its write.
        tenant.subscription.versionsEndedSinceRead.add(V3.id);

        await refusedWritingNothing(
            tenant,
            tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT),
            'SUBSCRIPTION_CHANGED',
        );
    });

    for (const [what, planVersionId] of [
        ['none at all', undefined],
        ['null', null],
        ['an empty one', ''],
    ]) {
        test(`naming ${what} is refused, naming the plan, and nothing is written`, async () => {
            const tenant = await aTenantThatEnded();
            const before = await whatIsKept(tenant);

            await assert.rejects(
                tenant.service.takeOut(
                    TENANT,
                    { ...STANDARD_MONTHLY, planVersionId },
                    ADMIN,
                    RETURN_AT,
                ),
                (error) => {
                    assert.equal(error.getStatus(), 400);
                    assert.equal(error.getResponse().code, 'PLAN_CHANGE_VERSION_NOT_NAMED');
                    assert.deepEqual(error.getResponse().params, { planKey: 'STANDARD' });
                    return true;
                },
            );
            assert.deepEqual(await whatIsKept(tenant), before);
            assert.deepEqual(tenant.calls.audited, []);
        });
    }

    test('where the installation binds no version, its preview shows none and the return names none', async () => {
        const tenant = await aTenantThatEnded({ bindsPlanVersion: false });
        const { plan, billingCycle } = STANDARD_MONTHLY;

        const shown = await tenant.service.preview(TENANT, { plan, billingCycle }, RETURN_AT);
        await tenant.service.takeOut(TENANT, { plan, billingCycle }, ADMIN, RETURN_AT);

        assert.equal(shown.planVersionId, null);
        assert.equal(tenant.subscription.row.canceledEffectiveAt, null);
        assert.equal(tenant.subscription.row.planVersionId, null);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('taking the tenant back inside a transaction of the caller', () => {
    test('lifts the end and its reason in it, and with it taken back, nothing is lifted', async () => {
        const tenant = await aTenantThatEnded();

        const lifted = await tenant.transactions.run((tx) =>
            tenant.service.takeBackWithin(TENANT, RETURN_AT, ADMIN_TAG, tx),
        );
        assert.deepEqual([lifted.subscriptionId, lifted.endsAt], [SUBSCRIPTION, ENDED]);
        assert.equal(endsOf(tenant)[0].liftedAt, RETURN_AT);
        assert.equal(reasonsOf(tenant)[0].liftedBy, ADMIN_TAG);

        const again = await aTenantThatEnded();
        again.transactions.failNext = true;
        await assert.rejects(
            again.transactions.run((tx) =>
                again.service.takeBackWithin(TENANT, RETURN_AT, ADMIN_TAG, tx),
            ),
        );
        assert.equal(endsOf(again)[0].liftedAt, null);
        assert.equal(reasonsOf(again)[0].liftedAt, null);
    });

    test('answers none where no end stands, and refuses from the deletion day', async () => {
        const open = await aTenantThatEnded({ ended: false });
        assert.equal(
            await open.transactions.run((tx) =>
                open.service.takeBackWithin(TENANT, RETURN_AT, ADMIN_TAG, tx),
            ),
            null,
        );

        const late = await aTenantThatEnded();
        await assert.rejects(
            late.transactions.run((tx) =>
                late.service.takeBackWithin(TENANT, DELETION_DAY, ADMIN_TAG, tx),
            ),
            refusedWith('TENANT_RETURN_DELETION_DAY_REACHED'),
        );
        assert.equal(endsOf(late)[0].liftedAt, null);
    });
});

/** A quarter of an hour after the return, and the one after: the runs that record the ends. */
const RUN_AFTER_THE_RETURN = new Date('2026-10-20T08:15:00.000Z');
const NEXT_RUN = new Date('2026-10-20T08:30:00.000Z');

/** What `service` logs as errors and as warnings from now on. */
function whatItSays(service) {
    const said = { errors: [], warnings: [] };
    service.logger.error = (message) => said.errors.push(message);
    service.logger.warn = (message) => said.warnings.push(message);
    return said;
}

/**
 * A way back of the application's own that leaves the cancellation standing:
 * the end lifted in its transaction, and its subscription written as running
 * again from the return with both cancellation dates as they were.
 */
const takenBackLeavingTheCancellation = (tenant) =>
    tenant.transactions.run(async (tx) => {
        await tenant.service.takeBackWithin(TENANT, RETURN_AT, ADMIN_TAG, tx);
        Object.assign(tenant.subscription.row, {
            currentPeriodStart: RETURN_AT,
            currentPeriodEnd: FIRST_PERIOD_ENDS,
        });
    });

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a way back of the application’s own that leaves the cancellation standing', () => {
    test('the run records no end of it and holds the tenant no second time, and says why, naming the subscription', async () => {
        const tenant = await aTenantThatEnded();
        await takenBackLeavingTheCancellation(tenant);
        const said = whatItSays(tenant.subscriptionEnds);

        assert.deepEqual(await tenant.subscriptionEnds.recordEnded(RUN_AFTER_THE_RETURN), {
            ended: 0,
        });

        assert.deepEqual(
            reasonsOf(tenant).map((reason) => [reason.kind, reason.liftedBy]),
            [['ended', ADMIN_TAG]],
            'no reason beside the one the way back lifted',
        );
        assert.deepEqual(
            endsOf(tenant).map((end) => end.liftedAt),
            [RETURN_AT],
        );
        assert.equal((await accessOver(tenant).accessOf(TENANT)).state, 'open');
        assert.equal(said.errors.length, 1);
        assert.ok(said.errors[0].includes(SUBSCRIPTION), said.errors[0]);
        assert.ok(said.errors[0].includes('left its cancellation standing'), said.errors[0]);
        assert.deepEqual(said.warnings, []);
    });

    test('nor does the run after it, which says so again', async () => {
        const tenant = await aTenantThatEnded();
        await takenBackLeavingTheCancellation(tenant);
        const said = whatItSays(tenant.subscriptionEnds);
        await tenant.subscriptionEnds.recordEnded(RUN_AFTER_THE_RETURN);

        assert.deepEqual(await tenant.subscriptionEnds.recordEnded(NEXT_RUN), { ended: 0 });

        assert.equal(reasonsOf(tenant).length, 1);
        assert.equal(endsOf(tenant).length, 1);
        assert.equal((await accessOver(tenant).accessOf(TENANT)).state, 'open');
        assert.equal(said.errors.length, 2);
        assert.deepEqual(said.warnings, []);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a run that read the subscription before its tenant came back through the route', () => {
    test('records no end and holds the tenant no second time, and has nothing to say', async () => {
        const tenant = await aTenantThatEnded();
        const run = aRunThatListed(tenant, await tenant.subscription.listCancelled());
        await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, RETURN_AT);
        const said = whatItSays(run);

        assert.deepEqual(await run.recordEnded(RUN_AFTER_THE_RETURN), { ended: 0 });

        assert.equal(reasonsOf(tenant).length, 1);
        assert.equal((await accessOver(tenant).accessOf(TENANT)).state, 'open');
        assert.deepEqual(said, { errors: [], warnings: [] });
    });
});

const RETURN_SETTINGS = { ...TAX_SETTINGS, app: { name: 'Test App' } };

/** The test adapter for an issuer under the small business scheme: no tax in Germany. */
const SMALL_BUSINESS = {
    ...TEST_TAX_ADAPTER,
    decide(request) {
        const decision = TEST_TAX_ADAPTER.decide(request);
        if (!decision.supported || decision.treatment.kind !== 'standard') return decision;
        return {
            supported: true,
            treatment: { ...decision.treatment, kind: 'small-business', rate: 0 },
        };
    },
};

/**
 * `TENANT` ended, its subscriber of `details` — created without the adapter,
 * so the address may have gaps — and the return preview and its contract
 * stating the tax `adapter` decides, the file's rate without one.
 */
async function endedWithSubscriber(details, adapter) {
    const settings = adapter
        ? RETURN_SETTINGS
        : { ...RETURN_SETTINGS, tax: undefined, vatRate: 19 };
    const repo = new FakeSubscriberRepository();
    await new SubscriberService(repo, settings).createForTenant(TENANT, {
        legalName: 'Fahrschule Weber',
        addressLine1: 'Hauptstraße 1',
        postalCode: '10115',
        city: 'Berlin',
        country: 'DE',
        ...details,
    });
    const taxes = adapter ? new TaxTreatments(settings, adapter) : null;
    return aTenantThatEnded({ subscribers: new SubscriberService(repo, settings, taxes), taxes });
}

describe('the tax a tenant coming back is told', () => {
    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('without a tax adapter, the file’s rate — the rate its contract is priced at', async () => {
        const tenant = await endedWithSubscriber({}, null);

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.deepEqual(preview.tax, { basis: 'file', rate: 19 });
        assert.equal(preview.price.vatRate, 19);
    });

    for (const [name, adapter, kind, rate] of [
        ['the standard treatment', TEST_TAX_ADAPTER, 'standard', 19],
        ['the small business scheme', SMALL_BUSINESS, 'small-business', 0],
    ]) {
        // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
        test(`with an adapter, ${name}: the kind beside the rate its contract is priced at`, async () => {
            const tenant = await endedWithSubscriber({}, adapter);

            const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

            assert.deepEqual(preview.tax, { basis: 'decided', kind, rate });
            assert.equal(preview.price.vatRate, rate);
            assert.deepEqual(preview.blockers, []);
        });
    }

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('its rate is decided over the first period, as its contract’s is', async () => {
        // 16 % for a period ending after 1 November: the first month from 20 October.
        const tenant = await endedWithSubscriber({}, aRateCutAfter('2026-11-01', TEST_TAX_ADAPTER));

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.deepEqual(preview.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.equal(preview.price.vatRate, 16);
    });

    for (const [subscriber, details, refusal] of [
        ['the adapter cannot treat', { country: 'FR' }, async () => unsupportedTaxCase()],
        [
            'whose invoice address has gaps',
            { city: null },
            () => incompleteAddressRefusal(['city']),
        ],
    ]) {
        // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
        test(`for a subscriber ${subscriber}, the refusal its contract would meet is a blocker, not a refused preview`, async () => {
            const tenant = await endedWithSubscriber(details, TEST_TAX_ADAPTER);

            const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

            assert.equal(preview.tax.basis, 'undecided');
            assert.deepEqual(preview.blockers, [(await refusal()).getResponse()]);
            assert.equal(preview.price, null);
        });
    }

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('without a subscriber service it states no tax', async () => {
        const tenant = await aTenantThatEnded();

        const preview = await tenant.service.preview(TENANT, STANDARD_MONTHLY, RETURN_AT);

        assert.equal('tax' in preview, false);
    });
});
