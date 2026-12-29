// A retirement takes effect: the subscriptions it reached move to the
// replacement at the date they were told, a subscriber may switch before that
// date at the price they had, a version subscriptions still move onto cannot
// end first, and the operator sees how far each retirement has come.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { BadRequestException, Logger, UnprocessableEntityException } from '@nestjs/common';
import { scheduledChangeAfterWrite, subscriptionGone } from '@saasicat/core';

import {
    BookingLock,
    RetirementMoveService,
    RetirementSwitchService,
    VersionNoticeCron,
} from '../dist/billing/index.js';
import { PlanVersionsService } from '../dist/catalog/index.js';
import { FakePlanRepository } from '../dist/testing/index.js';
import {
    DATE,
    REPLACEMENT_SIDE,
    noticeFor,
    retirementServiceOver,
    subscriptionOf,
    tenantOf,
    deliveredAllBut,
    recorded,
    told,
    usageOver,
} from './helpers/retirement-fixtures.js';
import { incompleteAddressRefusal, unsupportedTaxCase } from './helpers/tax-adapter.js';
import { auditLogFailing } from './helpers/audit-log.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { rowLocks, rowsUnder, runnerOf } from './helpers/row-locks.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';

const DAY = 24 * 60 * 60 * 1000;
const BEFORE = new Date('2026-03-20T10:00:00.000Z');
/**
 * A write that claims the row where `claims` says so, and then binds what was
 * asked — the plan and the version quoted — and leaves of the scheduled change
 * what the shared rule says, as an adapter does. A version in `ended` takes no
 * bookings: asked for alone, it is not bound.
 */
function writesOver(subs, claims = () => true, ended = []) {
    const calls = [];
    return {
        calls,
        async changePlanImmediate(tenantId, input) {
            calls.push({ tenantId, input });
            const refused = input.quotedVersionOnly && ended.includes(input.quotedPlanVersionId);
            const claimed = !refused && claims(tenantId, input);
            const sub = subs.find((candidate) => tenantOf(candidate) === tenantId);
            if (claimed && sub) {
                Object.assign(sub, scheduledChangeAfterWrite(sub, input));
                sub.plan = input.planId;
                sub.planVersion = { id: input.quotedPlanVersionId, planId: input.planId };
            }
            return { plan: input.planId, billingCycle: input.cycle, claimed };
        },
    };
}

/** The parts a move and a switch write through, each recording what it was asked. */
function sideEffects({ auditFailures = 0 } = {}) {
    const recorded = [];
    const invalidated = [];
    const audited = [];
    return {
        recorded,
        invalidated,
        audited,
        charges: {
            async recordDueCharges(tenantId) {
                recorded.push(tenantId);
                return [];
            },
            recordChargesBefore: async () => [],
            recordChargesOfAddOnsBefore: async () => [],
        },
        entitlements: { invalidateTenant: (tenantId) => invalidated.push(tenantId) },
        audit: auditLogFailing(audited, auditFailures),
    };
}

/** Transactions over `subs`: what a move wrote of them is taken back where it throws. */
function takenBackOver(subs) {
    return {
        async run(work) {
            const before = subs.map((sub) => ({ ...sub }));
            try {
                return await work({});
            } catch (error) {
                subs.forEach((sub, index) => Object.assign(sub, before[index]));
                throw error;
            }
        },
    };
}

/**
 * The run over `subs`, told `notices`, every part in memory. `party` meets
 * what the contract is asked for, `(tenantId, intended)`, and `freeze` writing
 * it, `(tenantId)`; `inForceAt` answers whether one is in force at a moment.
 * `scheduledChanges` is the application's query of the changes due.
 */
async function aRun({
    subs = [subscriptionOf('t1')],
    notices = [noticeFor('t1')],
    claims,
    party = async () => {},
    freeze = async () => {},
    inForceAt,
    bypass = null,
    delivered = true,
    auditFailures = 0,
    addOns = null,
    locks = null,
    scheduledChanges = null,
} = {}) {
    const effects = sideEffects({ auditFailures });
    const contracts = freezeOfAChange({
        check: (tenantId, ...asked) => party(tenantId, asked.at(-1)),
        write: (contract) => freeze(contract.next.tenantId),
        inForceAt,
    });
    const writes = writesOver(subs, claims);
    const record = await (delivered ? told : recorded)(...notices);
    const service = new RetirementMoveService(
        usageOver(subs),
        record,
        writes,
        bypass,
        contracts.port,
        effects.charges,
        effects.audit,
        null,
        addOns,
        null,
        locks
            ? new BookingLock(
                  runnerOf(locks, 'move'),
                  rowsUnder(locks, (tenantId) => usageOver(subs).findForTenant(tenantId)),
                  { listActiveBySubscription: async () => [] },
                  effects.entitlements,
              )
            : bookingLockOver({
                  subscriptionUsage: usageOver(subs),
                  entitlements: effects.entitlements,
                  transactions: takenBackOver(subs),
              }),
        scheduledChanges,
    );
    return {
        service,
        writes,
        subs,
        record,
        composed: contracts.calls.composed,
        frozen: contracts.calls.written,
        ...effects,
    };
}

async function storeGone() {
    throw new Error('database gone');
}

async function rejection(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    assert.fail('expected a refusal');
}

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
test('a run over several tenants asks once whose change is due, past the tenants’ policy, and holds up those alone', async () => {
    const changesItsRhythmBefore = {
        pendingPlan: 'STANDARD',
        pendingBillingCycle: 'YEARLY',
        pendingEffectiveAt: new Date(DATE.getTime() - DAY),
    };
    let isPastThePolicy = false;
    const asked = [];
    const { service, writes } = await aRun({
        subs: ['t1', 't2', 't3'].map((id) => subscriptionOf(id, changesItsRhythmBefore)),
        notices: ['t1', 't2', 't3'].map((id) => noticeFor(id)),
        bypass: {
            async runWithBypass(work) {
                isPastThePolicy = true;
                try {
                    return await work();
                } finally {
                    isPastThePolicy = false;
                }
            },
        },
        scheduledChanges: {
            async findDuePendingPlanChanges() {
                asked.push(isPastThePolicy);
                return [{ tenantId: 't1' }, { tenantId: 't3' }];
            },
        },
    });

    assert.deepEqual(await service.moveDue(DATE), { moved: 1, failed: 0 });

    assert.deepEqual(asked, [true]);
    assert.deepEqual(
        writes.calls.map(({ tenantId }) => tenantId),
        ['t2'],
    );
});

describe('the move of one tenant, made before what they ask for', () => {
    const moveOf = ({ service, subs: [sub] }, now = DATE) =>
        service.makeDueMoveOf('t1', { ...sub }, now);

    test('moves that tenant as the run does, and no other', async () => {
        const run = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
        });

        assert.equal(await moveOf(run), 'made');

        assert.deepEqual(
            run.writes.calls.map(({ tenantId }) => tenantId),
            ['t1'],
        );
        assert.equal(run.frozen.length, 1);
        assert.deepEqual(run.recorded, ['t1']);
        assert.deepEqual(
            run.audited.map(({ action }) => action),
            ['PLAN_VERSION_RETIREMENT_MOVE'],
        );
    });

    const changesAtTheDate = {
        pendingPlan: 'SMALL',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: DATE,
    };
    const endedAtTheDate = { canceledAt: BEFORE, canceledEffectiveAt: DATE };
    for (const [what, given, now] of [
        ['a millisecond before the date', {}, new Date(DATE.getTime() - 1)],
        ['told of none', { notices: [] }],
        ['announced and not delivered yet', { delivered: false }],
        [
            'in a trial, which waits for the run',
            { subs: [subscriptionOf('t1', { status: 'TRIAL' })] },
        ],
        ['ended by the date', { subs: [subscriptionOf('t1', endedAtTheDate)] }],
        [
            'leaving the version by a change of its own',
            { subs: [subscriptionOf('t1', changesAtTheDate)] },
        ],
        [
            'on another version already',
            { subs: [subscriptionOf('t1', { planVersion: { id: 'pv-9', planId: 'PLUS' } })] },
        ],
    ]) {
        test(`writes nothing where nothing is due: ${what}`, async () => {
            const run = await aRun(given);
            assert.equal(await moveOf(run, now), 'none-due');
            assert.deepEqual([run.writes.calls, run.frozen, run.recorded], [[], [], []]);
            assert.deepEqual(run.audited, []);
        });
    }

    test('one that fails is recorded once beside the run, and answers that it stays due', async () => {
        const run = await aRun({ claims: () => false });
        assert.equal(await moveOf(run), 'not-made');
        assert.deepEqual(await run.service.moveDue(DATE), { moved: 0, failed: 1 });
        assert.deepEqual(
            run.audited.map(({ action, changes }) => [action, changes.reason]),
            [['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'replacement-not-bookable']],
        );
    });

    test('one whose contract cannot be written is not made, and answers that it was tried in vain', async () => {
        const run = await aRun({
            freeze: async () => {
                throw new Error('the store is down');
            },
        });
        assert.deepEqual(await moveOf(run), { refusal: null });
        assert.equal(run.subs[0].planVersion.id, 'pv-1');
    });

    test('one the subscription changed under stays due where it is still on the version retired', async () => {
        const subs = [subscriptionOf('t1')];
        const run = await aRun({
            subs,
            claims: () => {
                subs[0].pendingBillingCycle = 'YEARLY';
                return false;
            },
        });
        assert.equal(await moveOf(run), 'not-made');
        assert.deepEqual(run.audited, []);
    });

    test('without a contract in force nothing waits for it, and it is recorded', async () => {
        const run = await aRun({ inForceAt: () => false });
        assert.equal(await moveOf(run), 'none-due');
        assert.equal(run.subs[0].planVersion.id, 'pv-1');
        assert.deepEqual(
            run.audited.map(({ changes }) => changes.reason),
            ['no-contract'],
        );
    });

    test('one a run made at the same moment answers that the subscription moved', async () => {
        const subs = [subscriptionOf('t1')];
        const run = await aRun({
            subs,
            claims: () => {
                Object.assign(subs[0], { planVersion: { id: 'pv-9', planId: 'PLUS' } });
                return false;
            },
        });
        assert.equal(await moveOf(run), 'made');
        assert.deepEqual(run.audited, []);
    });

    test('a store that cannot be read throws at nobody, and answers that it was not read', async (t) => {
        const run = await aRun();
        const logged = t.mock.method(Logger.prototype, 'error', () => {});
        run.record.listForSubscription = async () => {
            throw new Error('the notices are down');
        };
        assert.equal(await moveOf(run), 'unread');
        assert.match(logged.mock.calls[0].arguments[0], /tenant t1 .*the notices are down/);
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('the move at the date', () => {
    test('moves a subscription still on the version retired, keeping its term and what it scheduled', async (t) => {
        // The contract begins at the time it is by then.
        t.mock.timers.enable({ apis: ['Date'], now: DATE });
        const { service, writes, composed, frozen, recorded, invalidated } = await aRun();

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 1, failed: 0 });
        assert.deepEqual(writes.calls, [
            {
                tenantId: 't1',
                input: {
                    planId: 'PLUS',
                    cycle: 'MONTHLY',
                    periodStart: null,
                    periodEnd: null,
                    periodsCountFrom: null,
                    minimumTermUntil: null,
                    // No window opens; the installation names no zone.
                    timeZone: 'UTC',
                    nextStatus: null,
                    expectedCanceledAt: null,
                    expectedPlanVersionId: 'pv-1',
                    keepsBoundVersion: false,
                    quotedPlanVersionId: 'pv-9',
                    quotedVersionOnly: true,
                    keepsPendingChange: true,
                },
            },
        ]);
        const asked = [
            't1',
            {
                plan: 'PLUS',
                planVersionId: 'pv-9',
                boundAt: DATE,
                addOnsEnding: [],
                addOnsEndAt: DATE,
                addOnsLeftOut: [],
                addOnMoved: null,
                terms: { retirementId: 'ret-1', kind: 'move' },
                onlyAsSuccessor: true,
            },
            { effectiveFrom: DATE, cycle: 'MONTHLY', endsAt: null },
        ];
        // Composed again once the account is charged up to the date.
        assert.deepEqual(composed, [asked, asked]);
        assert.deepEqual(frozen, [['t1', 'PLUS', 'MONTHLY', DATE, null, 'kept']]);
        assert.deepEqual(recorded, ['t1']);
        assert.deepEqual(invalidated, ['t1']);
    });

    // @requirement SC-AUD-021 — An audit entry names the tenant it concerns, so the tenant's deletion takes it along
    test('records the move under the platform job, naming both versions', async () => {
        const { service, audited } = await aRun();

        await service.moveDue(DATE);

        assert.equal(audited.length, 1);
        const [entry] = audited;
        assert.deepEqual(entry.actor, {
            userId: null,
            email: 'platform',
            source: 'job',
            context: 'retirement-moves',
        });
        assert.equal(entry.action, 'PLAN_VERSION_RETIREMENT_MOVE');
        assert.equal(entry.entityId, 'sub-t1');
        assert.equal(entry.tenantId, 't1');
        assert.deepEqual(entry.changes, {
            tenantId: 't1',
            retirementId: 'ret-1',
            fromPlanVersionId: 'pv-1',
            toPlanVersionId: 'pv-9',
            effectiveAt: DATE.toISOString(),
        });
    });

    test('moves nothing before the date, and catches up a run that did not happen', async () => {
        const early = await aRun();
        const late = await aRun();

        const beforeIt = await early.service.moveDue(new Date(DATE.getTime() - 1));
        const weeksLater = await late.service.moveDue(new Date(DATE.getTime() + 40 * DAY));

        assert.deepEqual(beforeIt, { moved: 0, failed: 0 });
        assert.equal(early.writes.calls.length, 0);
        assert.equal(weeksLater.moved, 1);
    });

    test('leaves a subscription that has ended by its date, and moves one that ends after it', async () => {
        const endedAtTheDate = subscriptionOf('t1', {
            canceledAt: new Date('2026-05-01T00:00:00.000Z'),
            canceledEffectiveAt: DATE,
        });
        const endsAfter = subscriptionOf('t2', {
            canceledAt: new Date('2026-05-01T00:00:00.000Z'),
            canceledEffectiveAt: new Date(DATE.getTime() + 1),
        });
        const { service, writes, frozen } = await aRun({
            subs: [endedAtTheDate, endsAfter],
            notices: [noticeFor('t1'), noticeFor('t2')],
        });

        const run = await service.moveDue(DATE);

        assert.equal(run.moved, 1);
        assert.deepEqual(
            writes.calls.map((call) => call.tenantId),
            ['t2'],
        );
        // The contract it writes still ends when the subscription does.
        assert.deepEqual(frozen[0][4], new Date(DATE.getTime() + 1));
    });

    test('leaves a subscription whose own change takes it off the version by its date', async () => {
        const ownChangeAtTheDate = subscriptionOf('t1', {
            pendingPlan: 'SMALL',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: DATE,
        });
        const ownChangeAfter = subscriptionOf('t2', {
            pendingPlan: 'SMALL',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: new Date(DATE.getTime() + 1),
        });
        const { service, writes } = await aRun({
            subs: [ownChangeAtTheDate, ownChangeAfter],
            notices: [noticeFor('t1'), noticeFor('t2')],
        });

        await service.moveDue(DATE);

        assert.deepEqual(
            writes.calls.map((call) => [call.tenantId, call.input.keepsPendingChange]),
            [['t2', true]],
        );
    });

    test('moves a trial without a contract or a charge: both come when it converts', async () => {
        const asked = [];
        const { service, writes, frozen, recorded } = await aRun({
            subs: [subscriptionOf('t1', { status: 'TRIAL' })],
            // As a tax adapter that treats this subscriber for no contract.
            party: async (tenantId, intended) => {
                asked.push([tenantId, intended]);
                if (intended) throw unsupportedTaxCase();
            },
        });

        await service.moveDue(DATE);

        assert.equal(writes.calls.length, 1);
        assert.deepEqual(frozen, []);
        assert.deepEqual(recorded, []);
        assert.deepEqual(asked, [['t1', null]], 'the party is asked, the tax is not');
    });

    test('a subscription that changed between the read and the write is left to the next run', async () => {
        const subs = [subscriptionOf('t1')];
        const { service, audited } = await aRun({
            subs,
            claims: () => {
                subs[0].pendingPlan = 'SMALL';
                return false;
            },
        });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 0, failed: 0 });
        assert.deepEqual(audited, []);
    });

    test('a replacement the write refuses is a failure, recorded once however often it is tried', async () => {
        const { service, audited } = await aRun({ claims: () => false });

        const first = await service.moveDue(DATE);
        const second = await service.moveDue(new Date(DATE.getTime() + 15 * 60 * 1000));

        assert.equal(first.failed, 1);
        assert.equal(second.failed, 1);
        assert.deepEqual(
            audited.map((entry) => [entry.action, entry.changes.reason]),
            [['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'replacement-not-bookable']],
        );
    });

    test('a failure two runs at the same moment find is recorded once between them', async () => {
        const { service, audited } = await aRun({ claims: () => false });

        await Promise.all([service.moveDue(DATE), service.moveDue(DATE)]);

        assert.deepEqual(
            audited.map((entry) => entry.action),
            ['PLAN_VERSION_RETIREMENT_MOVE_FAILED'],
        );
    });

    test('a failure the audit log could not take is recorded by the next run', async () => {
        const { service, audited } = await aRun({ claims: () => false, auditFailures: 1 });

        await service.moveDue(DATE);
        assert.deepEqual(audited, []);
        await service.moveDue(new Date(DATE.getTime() + 15 * 60 * 1000));
        await service.moveDue(new Date(DATE.getTime() + 30 * 60 * 1000));

        assert.deepEqual(
            audited.map((entry) => [entry.action, entry.changes.reason]),
            [['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'replacement-not-bookable']],
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('moves nothing whose notice has reached nobody, however late it is', async () => {
        const { service, writes } = await aRun({ delivered: false });

        const run = await service.moveDue(new Date(DATE.getTime() + 40 * DAY));

        assert.deepEqual(run, { moved: 0, failed: 0 });
        assert.equal(writes.calls.length, 0);
    });

    test('a tenant without a subscriber to name is not moved at all', async () => {
        const { service, writes, audited } = await aRun({
            party: async () => {
                throw new UnprocessableEntityException({ code: 'SUBSCRIBER_REQUIRED' });
            },
        });

        const run = await service.moveDue(DATE);

        assert.equal(run.failed, 1);
        assert.equal(writes.calls.length, 0);
        assert.equal(audited[0].changes.reason, 'no-party');
    });

    test('the party is asked about the contract the move then writes', async () => {
        const asked = [];
        const { service, frozen } = await aRun({
            subs: [subscriptionOf('t1', { billingCycle: 'YEARLY' })],
            party: async (...args) => {
                asked.push(args);
            },
        });

        await service.moveDue(DATE);

        const [, , cycle, effectiveFrom, endsAt] = frozen[0];
        const written = ['t1', { effectiveFrom, cycle, endsAt }];
        // Asked again once the account is charged up to the date.
        assert.deepEqual(asked, [written, written]);
        assert.equal(cycle, 'YEARLY');
    });

    test('a subscriber the tax adapter supports no treatment for is not moved, and the failure says so', async () => {
        const { service, writes, audited } = await aRun({
            party: async () => {
                throw unsupportedTaxCase();
            },
        });

        const run = await service.moveDue(DATE);

        assert.equal(run.failed, 1);
        assert.equal(writes.calls.length, 0);
        assert.equal(audited[0].changes.reason, 'tax-not-supported');
    });

    test('a subscriber whose invoice address is incomplete is not moved, and the failure names the empty fields', async () => {
        const refusal = await incompleteAddressRefusal(['city']);
        const { service, writes, audited } = await aRun({
            party: async () => {
                throw refusal;
            },
        });

        const run = await service.moveDue(DATE);

        assert.equal(run.failed, 1);
        assert.equal(writes.calls.length, 0);
        assert.deepEqual(
            [audited[0].changes.reason, audited[0].changes.missing],
            ['identity-incomplete', ['city']],
            'the tenant has a subscriber: what is missing is its address',
        );
    });

    test('a tenant whose contract cannot be written is not moved, and the run goes on', async () => {
        const { service, subs, audited, recorded } = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
            freeze: async (tenantId) => {
                if (tenantId === 't1') throw new Error('database gone');
            },
        });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.deepEqual(
            subs.map((sub) => sub.planVersion.id),
            ['pv-1', 'pv-9'],
        );
        assert.deepEqual(recorded, ['t2'], 'only the one moved is charged');
        assert.deepEqual(
            audited.map(({ entityId, action, changes }) => [
                entityId,
                action,
                changes.reason,
                changes.error,
            ]),
            [
                [
                    'sub-t1',
                    'PLAN_VERSION_RETIREMENT_MOVE_FAILED',
                    'contract-not-written',
                    'Error: database gone',
                ],
                ['sub-t2', 'PLAN_VERSION_RETIREMENT_MOVE', undefined, undefined],
            ],
        );
    });

    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    test('a tenant whose add-ons cannot be read is not moved, named in the audit log, and the run goes on', async () => {
        const { service, subs, audited } = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
            addOns: {
                async ofScheduledVersionChange(change) {
                    if (change.tenantId === 't1') throw new Error('database gone');
                    return { addOnsEnding: [], addOnsOverlapping: [] };
                },
            },
        });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.deepEqual(
            subs.map((sub) => sub.planVersion.id),
            ['pv-1', 'pv-9'],
        );
        assert.deepEqual(
            audited.map(({ entityId, action, changes }) => [entityId, action, changes.reason]),
            [
                ['sub-t1', 'PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'add-ons-not-ended'],
                ['sub-t2', 'PLAN_VERSION_RETIREMENT_MOVE', undefined],
            ],
        );
    });

    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    test('a tenant whose subscription store throws is not moved, and the run goes on', async () => {
        const { service, subs, audited } = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
            claims: (tenantId) => {
                if (tenantId === 't1') throw new Error('database gone');
                return true;
            },
        });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.deepEqual(
            subs.map((sub) => sub.planVersion.id),
            ['pv-1', 'pv-9'],
        );
        assert.equal(audited[0].changes.reason, 'failed');
    });

    // @requirement SC-BUN-114 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
    test('each tenant is moved under its own lock, and one whose store throws there leaves the next moved', async () => {
        const locks = rowLocks();
        const { service, subs, audited } = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
            claims: (tenantId) => {
                if (tenantId === 't1') throw new Error('database gone');
                return true;
            },
            locks,
        });

        assert.deepEqual(await service.moveDue(DATE), { moved: 1, failed: 1 });

        assert.deepEqual(
            subs.map((sub) => sub.planVersion.id),
            ['pv-1', 'pv-9'],
        );
        assert.deepEqual(
            audited.map(({ entityId, action, changes }) => [entityId, action, changes.reason]),
            [
                ['sub-t1', 'PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'failed'],
                ['sub-t2', 'PLAN_VERSION_RETIREMENT_MOVE', undefined],
            ],
        );
        assert.deepEqual(locks.events, [
            ['asks', 'move', 't1'],
            ['holds', 'move', 't1'],
            ['lets go', 'move', 't1'],
            ['asks', 'move', 't2'],
            ['holds', 'move', 't2'],
            ['lets go', 'move', 't2'],
        ]);
    });

    test('a change of rhythm scheduled between the read and the write is left to the next run', async () => {
        const subs = [subscriptionOf('t1')];
        const { service, audited } = await aRun({
            subs,
            claims: () => {
                subs[0].pendingBillingCycle = 'YEARLY';
                return false;
            },
        });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 0, failed: 0 });
        assert.deepEqual(audited, []);
    });

    test('a subscription already on the replacement is left alone', async () => {
        const subs = [
            subscriptionOf('t1', { plan: 'PLUS', planVersion: { id: 'pv-9', planId: 'PLUS' } }),
        ];
        const { service, writes, frozen } = await aRun({ subs });

        const run = await service.moveDue(DATE);

        assert.deepEqual(run, { moved: 0, failed: 0 });
        assert.equal(writes.calls.length + frozen.length, 0);
    });

    test('runs across tenants: the write is made inside the bypass', async () => {
        let depth = 0;
        const inside = [];
        const bypass = {
            async runWithBypass(work) {
                depth += 1;
                try {
                    return await work();
                } finally {
                    depth -= 1;
                }
            },
        };
        const { service } = await aRun({
            bypass,
            claims: () => {
                inside.push(depth > 0);
                return true;
            },
        });

        await service.moveDue(DATE);

        assert.deepEqual(inside, [true]);
    });

    test('the quarter-hour run moves what is due after the notices, and pauses under maintenance', async () => {
        const calls = [];
        const notices = { sendDue: async () => (calls.push('notices'), { told: 0, failed: 0 }) };
        const retirements = {
            sendUndelivered: async () => (calls.push('retirement notices'), { told: 0, failed: 0 }),
        };
        const moves = {
            moveDue: async () => (calls.push('moves'), { moved: 0, failed: 0 }),
        };
        const running = new VersionNoticeCron(notices, null, retirements, moves);
        const locked = new VersionNoticeCron(
            notices,
            { isLocked: async () => true },
            retirements,
            moves,
        );

        await running.sendDueNotices();
        await locked.sendDueNotices();

        assert.deepEqual(calls, ['notices', 'retirement notices', 'moves']);
    });
});

/**
 * The switch over `sub`, with the retirement pending until DATE, and the
 * add-ons `bookings` holds. `check` and `write` are what its contract meets as
 * it is composed and as it is written (`freezeOfAChange`); `keepsContracts:
 * false` is an installation without contracts.
 */
function aSwitch({
    sub = subscriptionOf('t1'),
    notice = noticeFor('t1'),
    claims,
    check,
    write,
    keepsContracts = true,
    blockedPlans = null,
    ended,
    bookings = null,
    addOnsAhead = null,
    settings = null,
} = {}) {
    const { charges, recorded } = sideEffects();
    const { calls, port } = freezeOfAChange({ check, write });
    const subs = [sub];
    const writes = writesOver(subs, claims, ended);
    const retirements = {
        async pendingFor(subscription, now) {
            return subscription.planVersion?.id === notice.retired.planVersionId &&
                new Date(notice.effectiveAt) > now
                ? notice
                : null;
        },
    };
    const service = new RetirementSwitchService(
        retirements,
        usageOver(subs),
        writes,
        blockedPlans,
        keepsContracts ? port : null,
        charges,
        bookings,
        bookings && ADD_ONS,
        addOnsAhead,
        settings,
        null,
        null,
        null,
        bookingLockOver({ subscriptionUsage: usageOver(subs), bookings }),
    );
    return { service, writes, sub, recorded, ...calls };
}

/** Reports, sold for Standard only, and Exports, which any plan may book. */
const ADD_ONS = {
    async findVersionById(id) {
        const reports = id === 'bv-reports';
        return {
            id,
            label: reports ? 'Reports' : 'Exports',
            version: reports ? 2 : 1,
            compatibility: { planIds: reports ? ['STANDARD'] : [] },
            pricingOverrides: [],
            monthlyNet: '5.00',
            yearlyNet: '50.00',
        };
    },
};

/** The add-ons of the subscription of t1, each booked monthly and running to 1 April. */
function bookingsOf(...bundleVersionIds) {
    return bookingsEnding(new Date('2026-04-01T00:00:00.000Z'), ...bundleVersionIds);
}

/** The add-ons of the subscription of t1, each booked monthly and running to `periodEnd`. */
function bookingsEnding(periodEnd, ...bundleVersionIds) {
    const rows = bundleVersionIds.map((bundleVersionId, index) => ({
        id: `sb-${index + 1}`,
        subscriptionId: 'sub-t1',
        bundleVersionId,
        billingCycle: 'MONTHLY',
        currentPeriodEnd: periodEnd,
        minimumTermEndsAt: null,
        canceledAt: null,
        canceledEffectiveAt: null,
    }));
    return {
        async listActiveBySubscription(subscriptionId) {
            return rows.filter((row) => row.subscriptionId === subscriptionId);
        },
    };
}

// @requirement SC-SUB-059 — A subscriber may switch to the replacement early, at no more than they paid
describe('the free switch before the date', () => {
    test('moves at once, keeps the term, and holds the price until the date where the replacement costs more', async () => {
        const { service, writes, composed, written, recorded } = aSwitch();

        const result = await service.switchNow('t1', 'pv-9', BEFORE);

        assert.deepEqual(result, {
            fromPlanVersionId: 'pv-1',
            planVersionId: 'pv-9',
            heldUntilDay: '2026-06-30',
        });
        assert.deepEqual(writes.calls[0].input, {
            planId: 'PLUS',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            // No window opens; the installation names no zone.
            timeZone: 'UTC',
            nextStatus: null,
            expectedCanceledAt: null,
            expectedPlanVersionId: 'pv-1',
            keepsBoundVersion: false,
            quotedPlanVersionId: 'pv-9',
            quotedVersionOnly: true,
        });
        assert.deepEqual(composed, [
            [
                't1',
                {
                    plan: 'PLUS',
                    planVersionId: 'pv-9',
                    boundAt: BEFORE,
                    addOnsEnding: [],
                    addOnsEndAt: BEFORE,
                    addOnsLeftOut: [],
                    addOnMoved: null,
                    terms: {
                        retirementId: 'ret-1',
                        kind: 'switch',
                        priceHold: { amountNet: 3, until: DATE, lastDay: '2026-06-30' },
                        addOnPriceHolds: [],
                    },
                    onlyAsSuccessor: false,
                },
                { cycle: 'MONTHLY', effectiveFrom: BEFORE, endsAt: null },
            ],
        ]);
        assert.deepEqual(written, [['t1', 'PLUS', 'MONTHLY', BEFORE, null, undefined]]);
        assert.deepEqual(recorded, ['t1']);
    });

    test('asks for its contract before anything moves', async () => {
        const writtenBefore = [];
        const { service, writes } = aSwitch({
            check: async () => writtenBefore.push(writes.calls.length),
        });

        await service.switchNow('t1', 'pv-9', BEFORE);

        assert.deepEqual(writtenBefore, [0]);
    });

    test('holds the difference of the subscriber’s own rhythm', async () => {
        const { service, composed } = aSwitch({
            sub: subscriptionOf('t1', { billingCycle: 'YEARLY' }),
        });

        await service.switchNow('t1', 'pv-9', BEFORE);

        const [[, change, { cycle }]] = composed;
        assert.equal(cycle, 'YEARLY');
        assert.equal(change.terms.priceHold.amountNet, 30);
    });

    for (const [monthlyNet, held] of [
        [45, null],
        [49, null],
        [49.01, 0.01],
    ]) {
        test(`beside 49 a month, a replacement at ${monthlyNet} is held at ${held ?? 'nothing'}`, async () => {
            const notice = noticeFor('t1', { replacement: { ...REPLACEMENT_SIDE, monthlyNet } });
            const { service, composed } = aSwitch({ notice });

            const result = await service.switchNow('t1', 'pv-9', BEFORE);

            const [[, { terms }]] = composed;
            assert.equal(terms.priceHold?.amountNet ?? null, held);
            assert.equal(result.heldUntilDay, held && '2026-06-30');
        });
    }

    test('is refused where no retirement waits for its date', async () => {
        const { service, writes } = aSwitch();

        const error = await rejection(service.switchNow('t1', 'pv-9', DATE));

        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_NOT_PENDING');
        assert.equal(writes.calls.length, 0);
    });

    test('is refused, with the retirement as it stands, where the page named another version', async () => {
        const { service } = aSwitch();

        const error = await rejection(service.switchNow('t1', 'pv-8', BEFORE));

        assert.equal(error.getStatus(), 409);
        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_CHANGED');
        assert.equal(error.getResponse().retirement.replacement.planVersionId, 'pv-9');
    });

    test('opens only after the trial', async () => {
        const { service, writes } = aSwitch({ sub: subscriptionOf('t1', { status: 'TRIAL' }) });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_IN_TRIAL');
        assert.equal(writes.calls.length, 0);
    });

    test('is refused while something is outstanding, as a version offer is', async () => {
        const cases = [
            ['a change scheduled', { sub: subscriptionOf('t1', { pendingPlan: 'STANDARD' }) }],
            [
                'an ended subscription',
                {
                    sub: subscriptionOf('t1', {
                        canceledAt: new Date('2026-03-01T00:00:00.000Z'),
                        canceledEffectiveAt: new Date('2026-03-19T00:00:00.000Z'),
                    }),
                },
            ],
            [
                'a plan held for a special contract',
                { blockedPlans: { asSource: ['STANDARD'], asTarget: [] } },
            ],
            ['a replacement held for one', { blockedPlans: { asSource: [], asTarget: ['PLUS'] } }],
            [
                'a replacement with no price in the rhythm',
                {
                    sub: subscriptionOf('t1', { billingCycle: 'YEARLY' }),
                    notice: noticeFor('t1', {
                        replacement: { ...REPLACEMENT_SIDE, yearlyNet: null },
                    }),
                },
            ],
        ];
        for (const [name, options] of cases) {
            const { service, writes } = aSwitch(options);

            const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

            assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_NOT_OPEN', name);
            assert.equal(writes.calls.length, 0, name);
        }
    });

    // @requirement SC-CHG-024 — A plan change is refused while a booked add-on cannot run on the target plan
    test('is refused while an add-on running today cannot run on the replacement’s plan', async () => {
        const { service, writes, composed } = aSwitch({
            bookings: bookingsOf('bv-exports', 'bv-reports'),
        });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(error.getStatus(), 422);
        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW');
        assert.deepEqual(error.getResponse().params, {
            bundleName: 'Reports',
            planName: 'PLUS',
            until: '2026-04-01',
            lastDay: '2026-03-31',
        });
        assert.deepEqual(error.getResponse().dayParams, ['until', 'lastDay']);
        assert.equal(writes.calls.length, 0);
        assert.deepEqual(composed, []);
    });

    // @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
    test('answers a subscription gone while it was being switched as the check does', async () => {
        const { service } = aSwitch({
            claims: () => {
                throw subscriptionGone('t1');
            },
        });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(error.getStatus?.(), 404, String(error));
        assert.equal(error.getResponse().code, 'SUBSCRIPTION_NOT_FOUND');
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the add-on’s last day and the first without it in the installation’s zone', async () => {
        // Midnight before 1 April in Berlin: still 31 March in UTC.
        const { service } = aSwitch({
            bookings: bookingsEnding(new Date('2026-03-31T22:00:00.000Z'), 'bv-reports'),
            settings: { timeZone: 'Europe/Berlin' },
        });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW');
        assert.equal(error.getResponse().params.lastDay, '2026-03-31');
        assert.equal(error.getResponse().params.until, '2026-04-01');
    });

    // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
    test('is refused as well where an add-on was told it continues on a version the plan cannot carry, naming that version', async () => {
        const ahead = [
            {
                subscriptionBundleId: 'sb-1',
                retiredBundleVersionId: 'bv-exports',
                replacementBundleVersionId: 'bv-reports',
                effectiveAt: '2026-06-01T00:00:00.000Z',
            },
        ];
        const { service, writes } = aSwitch({
            bookings: bookingsOf('bv-exports'),
            addOnsAhead: { of: async () => ahead },
        });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        // Exports itself can follow; only the version it continues on cannot,
        // and cancelled it never reaches that version.
        assert.equal(
            error.getResponse().code,
            'RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW',
        );
        assert.deepEqual(error.getResponse().params, {
            bundleName: 'Reports',
            version: '2',
            from: '2026-06-01',
            planName: 'PLUS',
        });
        assert.equal(writes.calls.length, 0);
    });

    // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
    test('asks nothing of an add-on whose subscription ends by the date it continues from, and asks one that runs past it', async () => {
        const ahead = [
            {
                subscriptionBundleId: 'sb-1',
                retiredBundleVersionId: 'bv-exports',
                replacementBundleVersionId: 'bv-reports',
                effectiveAt: '2026-09-01T00:00:00.000Z',
            },
        ];
        const subscriptionEnding = (endsAt) =>
            aSwitch({
                sub: subscriptionOf('t1', {
                    canceledAt: new Date('2026-03-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date(endsAt),
                }),
                bookings: bookingsOf('bv-exports'),
                addOnsAhead: { of: async () => ahead },
            });
        const endingBy = subscriptionEnding('2026-09-01T00:00:00.000Z');
        const endingAfter = subscriptionEnding('2026-10-01T00:00:00.000Z');

        await endingBy.service.switchNow('t1', 'pv-9', BEFORE);
        const error = await rejection(endingAfter.service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(endingBy.writes.calls.length, 1);
        assert.equal(
            error.getResponse().code,
            'RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW',
        );
    });

    // @requirement SC-BUN-044 — An add-on retirement's replacement has to fit every plan a booking meets from its date
    test('names the day an add-on cancelled already ends, which cancelling again cannot move', async () => {
        const ahead = [
            {
                subscriptionBundleId: 'sb-1',
                retiredBundleVersionId: 'bv-exports',
                replacementBundleVersionId: 'bv-reports',
                effectiveAt: '2026-06-01T00:00:00.000Z',
            },
        ];
        // Cancelled under a minimum term, it lands after the date: reached, and
        // told the day it ends rather than to cancel it.
        const cancelled = {
            async listActiveBySubscription() {
                return [
                    {
                        id: 'sb-1',
                        subscriptionId: 'sub-t1',
                        bundleVersionId: 'bv-exports',
                        billingCycle: 'MONTHLY',
                        currentPeriodEnd: new Date('2026-04-01T00:00:00.000Z'),
                        minimumTermEndsAt: new Date('2026-09-01T00:00:00.000Z'),
                        canceledAt: new Date('2026-03-01T00:00:00.000Z'),
                        canceledEffectiveAt: new Date('2026-09-01T00:00:00.000Z'),
                    },
                ];
            },
        };
        const { service, writes } = aSwitch({
            bookings: cancelled,
            addOnsAhead: { of: async () => ahead },
        });

        const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

        assert.equal(error.getResponse().code, 'RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW');
        assert.equal(error.getResponse().params.until, '2026-09-01');
        assert.equal(writes.calls.length, 0);
    });

    // @requirement SC-CHG-024 — A plan change is refused while a booked add-on cannot run on the target plan
    test('goes through with the add-ons the replacement’s plan can carry', async () => {
        const { service, writes } = aSwitch({ bookings: bookingsOf('bv-exports') });

        await service.switchNow('t1', 'pv-9', BEFORE);

        assert.equal(writes.calls.length, 1);
    });

    for (const [why, options] of [
        ['the subscription changed between the read and the write', { claims: () => false }],
        ['the version named can no longer be booked, and binds no other', { ended: ['pv-9'] }],
    ]) {
        test(`is refused as changed where ${why}`, async () => {
            const { service, sub, written, recorded } = aSwitch(options);

            const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

            assert.equal(error.getStatus(), 409);
            assert.equal(error.getResponse().code, 'SUBSCRIPTION_CHANGED');
            assert.equal(sub.planVersion.id, 'pv-1');
            assert.deepEqual([written, recorded], [[], []]);
        });
    }

    for (const [how, options] of [
        ['composed', { check: storeGone }],
        ['written', { write: storeGone }],
    ]) {
        test(`whose contract cannot be ${how} is refused, and nothing is charged or put back`, async () => {
            const { service, writes, recorded } = aSwitch(options);

            const error = await rejection(service.switchNow('t1', 'pv-9', BEFORE));

            assert.equal(error.getStatus(), 503);
            assert.equal(error.getResponse().code, 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN');
            assert.deepEqual(
                writes.calls.map(({ input }) => input.quotedPlanVersionId),
                how === 'written' ? ['pv-9'] : [],
            );
            assert.deepEqual(recorded, []);
        });
    }

    test('is refused with the contract’s own reason before anything moves', async () => {
        for (const refusal of [
            new BadRequestException({ code: 'SUBSCRIBER_REQUIRED' }),
            await incompleteAddressRefusal(['city']),
            unsupportedTaxCase(),
        ]) {
            const { service, writes, written } = aSwitch({
                check: async () => {
                    throw refusal;
                },
            });

            assert.equal(await rejection(service.switchNow('t1', 'pv-9', BEFORE)), refusal);
            assert.deepEqual([writes.calls, written], [[], []]);
        }
    });

    test('is made as well where the installation keeps no contracts', async () => {
        const { service, sub, composed, recorded } = aSwitch({ keepsContracts: false });

        await service.switchNow('t1', 'pv-9', BEFORE);

        assert.equal(sub.planVersion.id, 'pv-9');
        assert.deepEqual([composed, recorded], [[], ['t1']]);
    });

    test('is offered with its terms where it is open, and not otherwise', async () => {
        const open = aSwitch();
        const inATrial = aSwitch({ sub: subscriptionOf('t1', { status: 'TRIAL' }) });

        const offered = await open.service.openFor(open.sub, BEFORE);
        const notOffered = await inATrial.service.openFor(inATrial.sub, BEFORE);

        assert.deepEqual(offered.terms, {
            priceNet: 52,
            held: { priceNet: 49, amountNet: 3, lastDay: '2026-06-30' },
        });
        assert.equal(notOffered, null);
    });
});

/** The retirement service over `subs`, told `notices`. */
/** The retirement service over `subs`, told `notices` and with `untold` recorded beside them, undelivered. */
async function announced({ subs, notices, untold = [] }) {
    const record = deliveredAllBut(
        await recorded(...notices, ...untold),
        untold.map((notice) => notice.subscriptionId),
    );
    return retirementServiceOver({ subs, record });
}

// @requirement SC-PLAN-029 — A version subscriptions still move onto cannot end before they have
describe('ending a version subscriptions still move onto', () => {
    const later = new Date('2026-08-01T00:00:00.000Z');

    async function check(
        subs,
        notices = [noticeFor('t1'), noticeFor('t2', { effectiveAt: later.toISOString() })],
    ) {
        return announced({ subs, notices });
    }

    test('is refused before the day after the last of their dates, and allowed from it', async () => {
        const service = await check([subscriptionOf('t1'), subscriptionOf('t2')]);
        const earliest = new Date('2026-08-02T00:00:00.000Z');

        const error = await rejection(
            service.assertMayEnd('pv-9', new Date(earliest.getTime() - 1), BEFORE),
        );
        await service.assertMayEnd('pv-9', earliest, BEFORE);
        // Up to the moment the first date comes, nothing is overdue yet.
        await service.assertMayEnd('pv-9', earliest, new Date(DATE.getTime() - 1));

        assert.equal(error.getStatus(), 422);
        assert.deepEqual(error.getResponse().code, 'PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES');
        assert.deepEqual(error.getResponse().params, {
            version: 3,
            planKey: 'PLUS',
            date: '2026-08-02',
        });
        // A client writes a day as its reader does only where it is told which value is one.
        assert.deepEqual(error.getResponse().dayParams, ['date']);
    });

    test('is allowed where nobody is left to move: moved already, or ended by their date', async () => {
        const moved = subscriptionOf('t1', { planVersion: { id: 'pv-9', planId: 'PLUS' } });
        const ended = subscriptionOf('t2', {
            canceledAt: new Date('2026-05-01T00:00:00.000Z'),
            canceledEffectiveAt: later,
        });
        const service = await check([moved, ended]);

        await service.assertMayEnd('pv-9', new Date('2026-04-01T00:00:00.000Z'), BEFORE);
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('is refused while a notice onto it has reached nobody, whatever end is asked for', async () => {
        const service = await announced({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1')],
            untold: [noticeFor('t2')],
        });

        const error = await rejection(
            service.assertMayEnd('pv-9', new Date('2028-01-01T00:00:00.000Z'), BEFORE),
        );

        assert.equal(error.getStatus(), 422);
        assert.equal(error.getResponse().code, 'PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED');
        assert.deepEqual(error.getResponse().params, { count: 1, version: 3, planKey: 'PLUS' });
    });

    test('is refused while a move is past its date and not made, whatever end is asked for', async () => {
        const service = await check([subscriptionOf('t1'), subscriptionOf('t2')]);

        const error = await rejection(
            service.assertMayEnd('pv-9', new Date('2027-06-01T00:00:00.000Z'), DATE),
        );

        assert.equal(error.getStatus(), 422);
        assert.equal(error.getResponse().code, 'PLAN_TERMINATE_WHILE_MOVES_OVERDUE');
        assert.deepEqual(error.getResponse().params, { count: 1, version: 3, planKey: 'PLUS' });
    });

    test('is allowed for a version no retirement names', async () => {
        const service = await check([subscriptionOf('t1'), subscriptionOf('t2')]);

        await service.assertMayEnd('pv-7', new Date('2026-04-01T00:00:00.000Z'), BEFORE);
    });

    test('is asked by the catalogue before it ends a version, which writes nothing when refused', async () => {
        const ended = [];
        const repo = new FakePlanRepository();
        repo.findVersionById = async () => ({
            id: 'pv-9',
            publishedAt: new Date(),
            supersededAt: null,
        });
        repo.terminate = async (id, endsAt) => (ended.push(id), { id, endsAt });
        const refusal = new Error('still moving');
        const endingCheck = {
            assertMayEnd: async () => {
                throw refusal;
            },
        };
        const versions = new PlanVersionsService(
            repo,
            null,
            { strictModeCheckMode: 'warn-only' },
            null,
            null,
            null,
            null,
            endingCheck,
        );

        const error = await rejection(
            versions.terminatePlanVersion('pv-9', new Date(Date.now() + 365 * DAY)),
        );

        assert.equal(error, refusal);
        assert.deepEqual(ended, []);
    });
});

// @requirement SC-SUB-033 — The operator sees how far each retirement has come
describe('how far a retirement has come', () => {
    test('counts the subscriptions it reached as moved, waiting, overdue or ended', async () => {
        const later = new Date('2026-09-01T00:00:00.000Z');
        const service = await announced({
            subs: [
                subscriptionOf('t1', { planVersion: { id: 'pv-9', planId: 'PLUS' } }),
                subscriptionOf('t2'),
                subscriptionOf('t3'),
                subscriptionOf('t4', {
                    canceledAt: new Date('2026-05-01T00:00:00.000Z'),
                    canceledEffectiveAt: DATE,
                }),
            ],
            notices: [
                noticeFor('t1'),
                noticeFor('t2', { effectiveAt: later.toISOString() }),
                noticeFor('t3'),
                noticeFor('t4'),
            ],
        });

        const [retirement] = await service.list(new Date('2026-07-02T00:00:00.000Z'));

        assert.deepEqual(retirement.progress, {
            moved: 1,
            waiting: 1,
            overdue: 1,
            ended: 1,
            notTold: 0,
            notToldReasons: {
                doesNotFit: 0,
                covered: 0,
                twelveMonths: 0,
                noLongerReached: 0,
                nobodyYet: 0,
            },
            reminded: 0,
        });
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('counts a subscription whose notice has reached nobody as not told, not as overdue', async () => {
        const service = await announced({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1')],
            untold: [noticeFor('t2')],
        });

        const [retirement] = await service.list(new Date('2026-07-02T00:00:00.000Z'));

        assert.deepEqual([retirement.progress.overdue, retirement.progress.notTold], [1, 1]);
    });

    // @requirement SC-SUB-039 — The operator sees why a retirement's notice still waits
    test('says why each notice not told yet waits, as the run that sends them would', async () => {
        // None is told: t1 has nothing holding it back; t2's subscription now
        // ends before the date a notice sent today would set; t3 was told of an
        // add-on retirement in April; t4 holds an add-on Plus cannot carry, and
        // was told of one in April too, counted by the first that holds it.
        const subs = [
            subscriptionOf('t1'),
            subscriptionOf('t2', {
                canceledAt: new Date('2026-04-02T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2026-07-15T00:00:00.000Z'),
            }),
            subscriptionOf('t3'),
            subscriptionOf('t4'),
        ];
        const record = await recorded(
            noticeFor('t1'),
            noticeFor('t2'),
            noticeFor('t3'),
            noticeFor('t4'),
        );
        await record.record(
            ['t3', 't4'].map((tenantId) => ({
                tenantId,
                subscriptionId: `sub-${tenantId}`,
                kind: 'bundle-version-retired',
                subject: 'bv-other',
                content: {},
            })),
            new Date('2026-04-01T00:00:00.000Z'),
        );
        for (const row of record.rows.values()) {
            if (row.kind !== 'bundle-version-retired') continue;
            Object.assign(row, {
                deliveredAt: new Date('2026-04-01T00:00:00.000Z'),
                delivery: { recipients: ['admin@example.com'], channel: 'email' },
            });
        }
        const service = retirementServiceOver({
            subs,
            record,
            bookings: {
                async listActiveBySubscription(subscriptionId) {
                    return subscriptionId === 'sub-t4'
                        ? [
                              {
                                  id: 'sb-4',
                                  subscriptionId,
                                  bundleVersionId: 'bv-standard-only',
                                  billingCycle: 'MONTHLY',
                              },
                          ]
                        : [];
                },
            },
            versions: {
                async findVersionById(id) {
                    return {
                        id,
                        label: 'Reports',
                        compatibility: { planIds: ['STANDARD'] },
                        pricingOverrides: [],
                        monthlyNet: '5.00',
                        yearlyNet: '50.00',
                    };
                },
            },
        });

        const [retirement] = await service.list(new Date('2026-04-15T00:00:00.000Z'));

        assert.equal(retirement.progress.notTold, 4);
        assert.deepEqual(retirement.progress.notToldReasons, {
            doesNotFit: 1,
            covered: 0,
            twelveMonths: 1,
            noLongerReached: 1,
            nobodyYet: 1,
        });
    });
});
