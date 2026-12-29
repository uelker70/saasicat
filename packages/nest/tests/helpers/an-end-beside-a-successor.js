// A contract ended with its subscription while another way writes a successor
// of it. An operator's refresh (`ContractRefreshService`) and the reductions of
// a withdrawn feature (`FeatureWithdrawalContractService`) replace the contract
// in force without the lock on the subscription, so a successor can land
// between the moment the end of the subscription reads the contract
// (`endOnCancellation`) and the moment it ends it. Whatever runs then has to
// end where the subscription does, and the contract replaced stays the closed
// document it became (`SC-CANC-047`). Run over the in-memory ports here and over
// both shipped adapters against PostgreSQL in theirs, since only a database
// shows that the condition is in the statement that writes the end.
//
// `installation` is the one of `a-contract-ends-with-its-subscription.js`.

import assert from 'node:assert/strict';

import { contractChangesOf, contractStandingOn } from '@saasicat/core';

import {
    ContractRefreshService,
    FeatureWithdrawalContractService,
} from '../../dist/billing/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import {
    aContractInForce,
    cancelled,
    freezeOver,
    momentsFromNow,
} from './a-contract-ends-with-its-subscription.js';
import { discountsFromTheContract } from './discounts-as-charged.js';
import { line } from './invoice-run.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';
import { SUBSCRIPTION, TENANT, V3 } from './subscription-return.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const OPERATOR = { userId: 'user-ops', email: 'ops@example.com', source: 'cli', context: 'host' };

/** The plan's line as the contract in force carries it, recording the version the subscription is bound to. */
const PLAN_LINE = { ...line('plan', V3.planId, 49), sourceVersionId: V3.id };

/** What the contract in force grants, before the code renamed `EXPORT`. */
const GRANTED = { plan: V3.planId, quotas: {}, features: ['EXPORT'] };

/** The contract service over `contracts`, its two writes of a successor on `transactions` where one is given. */
const serviceOver = (contracts, transactions) =>
    new SubscriptionContractService(contracts, null, transactions);

/** An operator carries the renamed feature into the contract in force. */
async function refreshes(contracts, transactions, at) {
    const service = serviceOver(contracts, transactions);
    const [outcome] = await new ContractRefreshService(
        service,
        {
            ...NOTHING_CACHED,
            contractFeaturesFor: async () => ({
                planVersionId: V3.id,
                features: new Set(['EXPORT_ALL']),
            }),
            withReplacements: (features) => features,
        },
        {},
        { current: async () => ({ plans: [] }) },
        { writeContractDue: async () => false },
        discountsFromTheContract(service),
    ).apply({ tenantId: TENANT }, 'features', OPERATOR, at);
    assert.equal(outcome?.refusal ?? null, null);
    return outcome?.successorId ?? null;
}

/** A withdrawn feature reduces the plan's line, and the contract in force records it. */
async function recordsReductions(contracts, transactions, at) {
    const service = serviceOver(contracts, transactions);
    const written = await new FeatureWithdrawalContractService(
        { list: async () => [{ id: 'fw-1', effectiveFrom: at, liftedFrom: null }] },
        {
            listForSubscription: async () => [
                {
                    kind: 'feature-withdrawn',
                    content: {
                        withdrawalId: 'fw-1',
                        featureKey: 'EXPORT',
                        featureLabel: 'Data export',
                        lines: [
                            {
                                line: 'plan',
                                key: V3.planId,
                                label: 'Standard',
                                subscriptionBundleId: null,
                                billingCycle: 'MONTHLY',
                                reductionNet: 5,
                            },
                        ],
                    },
                },
            ],
        },
        { findForTenant: async () => ({ id: SUBSCRIPTION }) },
        service,
        NOTHING_CACHED,
        discountsFromTheContract(service),
    ).recordReductions(TENANT, at);
    if (written !== 'written') return null;
    return (await contracts.findActiveByTenantId(TENANT, at)).id;
}

/** The two ways that replace the contract in force without the lock on the subscription. */
export const SUCCESSORS = {
    'an operator carries a feature vocabulary': refreshes,
    'a withdrawn feature reduces a line': recordsReductions,
};

/** Where the subscription ends: on a day ahead, its contract in force until then, or now. */
export const ENDS = { 'on the day a cancellation lands': false, 'at once': true };

/**
 * The contract in force, and the subscription ended — on the day its
 * cancellation lands, or `atOnce`: the contract, where the subscription ends,
 * and `end`, which ends the contract through the store it is handed.
 */
async function anEndedSubscription(installation, atOnce) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom, {
        lineItems: [PLAN_LINE],
        entitlementSnapshot: GRANTED,
    });
    await cancelled(installation, moments);
    if (atOnce) {
        const written = await installation.writes.endNow(TENANT, {
            at: moments.endsAtOnce,
            expectedCanceledEffectiveAt: moments.landsAt,
        });
        assert.equal(written.ended, true);
    }
    const endsAt = atOnce ? moments.endsAtOnce : moments.landsAt;
    return {
        contract,
        endsAt,
        end: (contracts = installation.ports.contracts) =>
            followed(freezeOver(installation, contracts).endOnCancellation(TENANT, endsAt)),
    };
}

/**
 * Asserts that `successorId` ends with the subscription — where it ends, or as
 * it begins where that is later, never in force: the register says so on the
 * day of the end, and the dossier reads the contract it replaced as the one the
 * subscription was cancelled under — that the contract replaced keeps the end
 * the successor gave it, and that nothing of the tenant runs past the end: what
 * a return and a deletion ask.
 */
async function assertTheSuccessorEnded({ ports }, { contract, endsAt }, successorId, atOnce) {
    const replaced = await ports.contracts.findById(contract.id);
    const successor = await ports.contracts.findById(successorId);
    const begins = successor.effectiveFrom.getTime();
    assert.deepEqual(
        {
            replaced: [replaced.status, replaced.effectiveUntil?.getTime()],
            successor: [successor.status, successor.effectiveUntil?.getTime()],
        },
        {
            replaced: ['superseded', begins],
            successor: atOnce ? ['terminated', begins] : ['active', endsAt.getTime()],
        },
        'the end is not on the contract that runs',
    );
    if (atOnce) {
        const day = endsAt.toISOString().slice(0, 10);
        const changes = contractChangesOf([replaced, successor]);
        assert.deepEqual(
            {
                standing: contractStandingOn(successor, day, 'UTC'),
                cancelled: [
                    changes.get(replaced.id).cancelled,
                    changes.get(successor.id).cancelled,
                ],
            },
            { standing: 'never-in-force', cancelled: [true, false] },
            'a successor begun after the end reads as a contract that was in force',
        );
    }
    assert.equal(
        await serviceOver(ports.contracts).runningFrom(TENANT, endsAt),
        null,
        'a contract runs past the end of its subscription',
    );
}

/**
 * The successor lands between the moment the end reads the contract and the
 * moment it ends it — its two writes on one transaction, or one after the
 * other where `transactions` is null.
 */
export async function assertTheSuccessorIsEndedInItsStead(
    installation,
    replaces,
    atOnce,
    transactions = installation.ports.transactions,
) {
    const { contracts } = installation.ports;
    const ended = await anEndedSubscription(installation, atOnce);
    const ending = stoppedBefore(contracts, 'terminate');

    const end = ended.end(ending.port);
    await untilStopped(ending, end);
    // Let through either way, or its transaction would stay open.
    const successorId = await replaces(contracts, transactions, new Date()).finally(ending.goOn);

    assert.notEqual(successorId, null, 'no successor was written');
    assert.ifError((await end.outcome).error);
    await assertTheSuccessorEnded(installation, ended, successorId, atOnce);
}

/**
 * The end comes while the successor is being written: the contract it replaces
 * is superseded on a transaction still open. The end reads that contract as
 * running, waits for it, and ends the successor. Only against a database, whose
 * other connections see nothing of an open transaction.
 */
export async function assertTheEndWaitsForTheSuccessorBeingWritten(installation, replaces, atOnce) {
    const { contracts, transactions } = installation.ports;
    const ended = await anEndedSubscription(installation, atOnce);
    const writing = stoppedBefore(contracts, 'create');

    const successor = followed(replaces(writing.port, transactions, new Date()));
    await untilStopped(writing, successor);
    const end = ended.end();
    // Let through either way, or its transaction would stay open.
    await assertWaits(end, 'the end').finally(writing.goOn);

    const written = await successor.outcome;
    assert.ifError(written.error);
    assert.ifError((await end.outcome).error);
    await assertTheSuccessorEnded(installation, ended, written.value, atOnce);
}

/** How long after an end at once a successor begins: a moment later, whatever the clock's grain, or at it. */
export const SUCCESSOR_BEGINS = { 'a moment after': 5, 'at the very moment of': 0 };

/**
 * The successor lands after the subscription ended at once and before the end
 * reads the contract, beginning `later` milliseconds after the end: nothing it
 * carries was in force by the moment the end names, and it is ended all the
 * same, as it begins.
 */
export async function assertASuccessorBegunAfterTheEndIsEnded(installation, replaces, later) {
    const { contracts, transactions } = installation.ports;
    const ended = await anEndedSubscription(installation, true);
    const successorId = await replaces(
        contracts,
        transactions,
        new Date(ended.endsAt.getTime() + later),
    );

    assert.ifError((await ended.end().outcome).error);

    await assertTheSuccessorEnded(installation, ended, successorId, true);
}

/**
 * A contract that begins after the subscription ended and took no other's place
 * is an agreement of its own: the end leaves it as it is.
 */
export async function assertAContractAheadIsLeft(installation) {
    const moments = momentsFromNow();
    await cancelled(installation, moments);
    const ahead = await aContractInForce(installation, moments.movedTo);

    await freezeOver(installation).endOnCancellation(TENANT, moments.landsAt);

    const left = await installation.ports.contracts.findById(ahead.id);
    assert.deepEqual([left.status, left.effectiveUntil], ['active', null]);
}

/**
 * The contract is ended between the moment a successor is composed over it and
 * the moment it is superseded: the successor is not written over the end. Where
 * it is composed again, over the contract as it ends, it ends there too.
 */
export async function assertNoSuccessorOutlivesTheEndBeforeIt(installation, replaces, atOnce) {
    const { contracts, transactions } = installation.ports;
    const ended = await anEndedSubscription(installation, atOnce);
    const superseding = stoppedBefore(contracts, 'supersede');

    const successor = followed(replaces(superseding.port, transactions, new Date()));
    await untilStopped(superseding, successor);
    const end = await ended.end().outcome.finally(superseding.goOn);

    assert.ifError(end.error);
    assert.ifError((await successor.outcome).error);
    const last = await serviceOver(contracts).runningFrom(TENANT, ended.contract.effectiveFrom);
    assert.deepEqual(
        [
            last?.effectiveUntil?.getTime() ?? null,
            (await contracts.findById(ended.contract.id)).status,
        ],
        atOnce
            ? [null, 'terminated']
            : [ended.endsAt.getTime(), last?.id === ended.contract.id ? 'active' : 'superseded'],
    );
    assert.equal(await serviceOver(contracts).runningFrom(TENANT, ended.endsAt), null);
}

/**
 * A successor takes the place of each contract the end reads: refused, with no
 * end written into a contract that was replaced, rather than reported as ended.
 */
export async function assertAnEndThatNeverHoldsStillIsRefused(installation) {
    const { contracts, transactions } = installation.ports;
    const ended = await anEndedSubscription(installation, false);
    const replacing = Object.values(SUCCESSORS);
    const successorIds = [];
    // Each a moment after the one before, whatever the clock's grain.
    let at = Date.now();
    const replacedEachTime = new Proxy(contracts, {
        get(target, name) {
            const value = target[name];
            if (typeof value !== 'function') return value;
            if (name !== 'terminate') return value.bind(target);
            return async (...args) => {
                const replaces = replacing.shift();
                assert.ok(replaces, 'the end is tried for good');
                at += 5;
                successorIds.push(await replaces(target, transactions, new Date(at)));
                return target.terminate(...args);
            };
        },
    });

    const { error } = await ended.end(replacedEachTime).outcome;

    assert.equal(error?.getResponse?.().code, 'SUBSCRIPTION_CONTRACT_CHANGED', String(error));
    assert.deepEqual(replacing, [], 'the contract was read again once');
    const [first, second] = await Promise.all(successorIds.map((id) => contracts.findById(id)));
    assert.deepEqual(
        [first.status, first.effectiveUntil?.getTime(), second.status, second.effectiveUntil],
        ['superseded', second.effectiveFrom.getTime(), 'active', null],
    );
}
