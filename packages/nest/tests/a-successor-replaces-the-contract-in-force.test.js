// A successor takes the place of the contract in force: the one ends,
// superseded, and the other is written — both, or neither, and only while the
// contract being replaced is still as it was read.
//
// Two writers reach this: a plan change (the freeze) and an operator's refresh.
// Each reads the contract in force, composes a successor, and writes it; if the
// other gets there in between, the tenant must not end up with two contracts
// in force, nor with none.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { givenPlanCatalogSource } from '../dist/billing/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakeSubscriptionContractRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import { aContractFreeze } from './helpers/a-contract-freeze.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import { partiesNamed } from './helpers/contract-parties.js';
import { boundPlanVersion, usageRecord } from './helpers/subscription-fixtures.js';
import { TransactionsHeldToTheirConnection } from './helpers/transactions-held-to-their-connection.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const SIGNED = new Date('2026-06-01T00:00:00.000Z');
const LATER = new Date('2026-07-01T00:00:00.000Z');

const PRICE = {
    currency: 'EUR',
    billingCycle: 'monthly',
    subtotalNet: 49,
    discountNet: 0,
    totalNet: 49,
    vatRate: 19,
    totalGross: 58.31,
};

const PLAN_LINE = {
    kind: 'plan',
    sourceKey: 'STANDARD',
    sourceVersionId: 'pv-1',
    titleSnapshot: 'Standard',
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet: 49,
    priceGross: 58.31,
    billingCycle: 'monthly',
    currency: 'EUR',
    taxRate: 19,
    taxAmount: 9.31,
    minimumTermUntil: null,
    featuresSnapshot: ['CORE'],
    quotaEffectsSnapshot: { users: 5 },
    metadata: null,
};

function contractData(overrides = {}) {
    return {
        tenantId: 't1',
        status: 'active',
        effectiveFrom: SIGNED,
        priceSnapshot: PRICE,
        entitlementSnapshot: { plan: 'STANDARD', quotas: { users: 5 }, features: ['CORE'] },
        lineItems: [PLAN_LINE],
        ...overrides,
    };
}

/**
 * A contract service over an in-memory store whose writes are recorded with
 * their transaction; `kept` is how the service reaches that store.
 */
function contractsWith({ runner = new FakeTransactionRunner(), kept = (repo) => repo } = {}) {
    const repo = new FakeSubscriptionContractRepository();
    const writes = [];
    const supersede = repo.supersede.bind(repo);
    const create = repo.create.bind(repo);
    repo.supersede = async (id, data, tx) => {
        writes.push(['supersede', tx]);
        return supersede(id, data, tx);
    };
    repo.create = async (data, tx) => {
        writes.push(['create', tx]);
        return create(data, tx);
    };
    const subscriber = { parties: partiesNamed('Tenant One GmbH') };
    const service = new SubscriptionContractService(
        kept(repo),
        {
            requireForTenant: async () => ({ id: 'subscriber-t1' }),
            contractPartyFor: async () => ({ parties: subscriber.parties, origin: null }),
        },
        runner,
    );
    return { repo, service, writes, subscriber, runner };
}

async function inForce(t) {
    return t.repo.create({ ...contractData(), parties: partiesNamed('Tenant One GmbH') });
}

describe('writing a successor', () => {
    // @requirement SC-SEC-001 — A tenant never sees another tenant's data
    test("refuses a successor for one tenant in place of another tenant's contract", async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.writes.length = 0;

        await assert.rejects(
            t.service.writeSuccessor(
                previous,
                contractData({ tenantId: 't2', effectiveFrom: LATER }),
                LATER,
            ),
            /cannot replace contract .* which belongs to tenant 't1'/,
        );
        assert.deepEqual(t.writes, [], 'nothing was written');
        assert.equal((await t.repo.findById(previous.id)).status, 'active');
    });

    test('ends the contract in force as superseded and writes the successor, on one transaction', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.writes.length = 0;

        const next = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        const ended = await t.repo.findById(previous.id);
        assert.equal(ended.status, 'superseded');
        assert.equal(ended.effectiveUntil.toISOString(), LATER.toISOString());
        assert.equal((await t.repo.findActiveByTenantId('t1', LATER)).id, next.id);
        assert.equal(t.runner.runCount, 1);
        assert.deepEqual(
            t.writes,
            [
                ['supersede', FakeTransactionRunner.TX_SENTINEL],
                ['create', FakeTransactionRunner.TX_SENTINEL],
            ],
            'both writes on the transaction the runner opened',
        );
    });

    test("on a caller's transaction it opens none, and writes both there", async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.writes.length = 0;
        const handed = { of: 'the caller' };

        const next = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
            {},
            handed,
        );

        assert.deepEqual(t.writes, [
            ['supersede', handed],
            ['create', handed],
        ]);
        assert.equal(t.runner.runCount, 0);
        assert.equal((await t.repo.findActiveByTenantId('t1', LATER)).id, next.id);
    });

    test("on a caller's transaction it is refused as on its own", async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.writes.length = 0;
        const next = contractData({ effectiveFrom: LATER });
        const write = (before, data, options = {}) =>
            t.service.writeSuccessor(before, data, LATER, options, { of: 'the caller' });

        await assert.rejects(
            () => write(previous, { ...next, tenantId: 't2' }),
            /which belongs to tenant 't1'/,
        );
        await assert.rejects(
            () => write(null, { ...next, tenantId: 't2' }, { onlyAsSuccessor: true }),
            (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED',
        );
        assert.deepEqual(t.writes, [], 'nothing was written');

        await write(previous, next);
        assert.equal(await write(previous, next), null, 'it moved since it was read');
    });

    test('without a runner the two are written one after the other', async () => {
        const t = contractsWith({ runner: null });
        const previous = await inForce(t);

        const next = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        assert.equal((await t.repo.findActiveByTenantId('t1', LATER)).id, next.id);
    });

    test('a successor that cannot be written is refused before the contract in force ends', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.writes.length = 0;

        await assert.rejects(() =>
            t.service.writeSuccessor(
                previous,
                contractData({ effectiveFrom: LATER, lineItems: [] }),
                LATER,
            ),
        );
        await assert.rejects(
            () => t.service.writeSuccessor(previous, contractData(), SIGNED),
            (error) =>
                error.getResponse().code === 'SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START',
        );

        assert.deepEqual(t.writes, []);
        assert.equal((await t.repo.findById(previous.id)).status, 'active');
    });

    test('a contract that moved since it was read is not superseded twice, and nothing is written', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        // Another writer got there first.
        await t.repo.supersede(previous.id, {
            tenantId: previous.tenantId,
            at: LATER,
            readEffectiveUntil: null,
        });
        await t.repo.create({
            ...contractData({ effectiveFrom: LATER }),
            parties: partiesNamed('x'),
        });

        const written = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        assert.equal(written, null);
        assert.equal((await t.repo.list({ tenantId: 't1' })).length, 2, 'no third contract');
    });

    test('a contract whose end was declared since it was read is not superseded either', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        await t.repo.terminate(previous.id, {
            tenantId: previous.tenantId,
            effectiveUntil: new Date('2026-12-31'),
            status: null,
        });

        const written = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        assert.equal(written, null);
    });

    test('with nothing in force it writes the first contract, and one that ended does not stand in its way', async () => {
        const t = contractsWith();
        const ended = await inForce(t);
        await t.repo.terminate(ended.id, {
            tenantId: ended.tenantId,
            effectiveUntil: LATER,
            status: 'terminated',
        });
        const after = new Date('2026-08-01T00:00:00.000Z');

        const first = await t.service.writeSuccessor(
            null,
            contractData({ effectiveFrom: after }),
            after,
        );

        assert.equal((await t.repo.findActiveByTenantId('t1', after)).id, first.id);
    });

    describe('in place of one that ended since', () => {
        const ENDED = new Date(LATER.getTime() + 3 * 86_400_000);
        /** The contract ended three days past `LATER`, as `t` holds it, and its successor from `LATER`. */
        async function endedPastIt(t) {
            const { id, tenantId } = await inForce(t);
            const ended = { tenantId, effectiveUntil: ENDED, status: 'terminated' };
            const previous = await t.repo.terminate(id, ended);
            const writes = (options) =>
                t.service.writeSuccessor(
                    previous,
                    contractData({ effectiveFrom: LATER, effectiveUntil: ENDED }),
                    LATER,
                    options,
                );
            return { id, writes };
        }

        test('is refused, unless the caller says that it wants that one', async () => {
            const t = contractsWith();
            const { id, writes } = await endedPastIt(t);

            await assert.rejects(
                () => writes(),
                (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_ALREADY_CLOSED',
            );

            const written = await writes({ alsoOfOneEnded: true });
            assert.equal(written.effectiveFrom.toISOString(), LATER.toISOString());
            const { status, effectiveUntil } = await t.repo.findById(id);
            assert.deepEqual([status, effectiveUntil], ['superseded', LATER]);
        });

        test('is not written beside one that runs from then on, and leaves the ended one as it is', async () => {
            const t = contractsWith();
            const { id, writes } = await endedPastIt(t);
            await t.repo.create({
                ...contractData({ effectiveFrom: ENDED }),
                parties: partiesNamed('Tenant One GmbH'),
            });

            assert.equal(await writes({ alsoOfOneEnded: true }), null);

            assert.equal((await t.repo.findById(id)).status, 'terminated');
            assert.equal((await t.repo.list({ tenantId: 't1' })).length, 2);
        });

        test('is not taken for one that was superseded, whose successor has its place', async () => {
            const t = contractsWith();
            const running = await inForce(t);
            const previous = await t.repo.supersede(running.id, {
                tenantId: 't1',
                at: ENDED,
                readEffectiveUntil: null,
            });

            await assert.rejects(
                () =>
                    t.service.writeSuccessor(
                        previous,
                        contractData({ effectiveFrom: LATER }),
                        LATER,
                        { alsoOfOneEnded: true },
                    ),
                (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_ALREADY_CLOSED',
            );
        });
    });

    test('with nothing in force, it asks for a running contract on the transaction it is written on', async () => {
        const transactions = new TransactionsHeldToTheirConnection();
        const t = contractsWith({
            runner: transactions.runner(),
            kept: (repo) => transactions.held(repo, 'contracts'),
        });

        const first = await t.service.writeSuccessor(
            null,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );
        const second = await t.service.writeSuccessor(
            null,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        assert.deepEqual(transactions.refused, []);
        assert.deepEqual(
            (await t.repo.list({ tenantId: 't1' })).map(({ id }) => id),
            [first.id],
        );
        assert.equal(second, null);
    });

    test('with nothing in force at its moment, it is not written beside a contract that begins later', async () => {
        // Two writers a few milliseconds apart: the later one superseded the
        // contract in force and wrote its successor from its own moment, so the
        // earlier one finds nothing in force at its moment.
        const t = contractsWith();
        const previous = await inForce(t);
        const earlier = new Date('2026-07-01T00:00:00.000Z');
        const later = new Date('2026-07-01T00:00:00.005Z');
        await t.repo.supersede(previous.id, {
            tenantId: previous.tenantId,
            at: later,
            readEffectiveUntil: null,
        });
        const theirs = await t.repo.create({
            ...contractData({ effectiveFrom: later }),
            parties: partiesNamed('Tenant One GmbH'),
        });
        assert.equal(await t.repo.findActiveByTenantId('t1', earlier), null);

        const written = await t.service.writeSuccessor(
            null,
            contractData({ effectiveFrom: earlier }),
            earlier,
        );

        assert.equal(written, null);
        const running = (await t.repo.list({ tenantId: 't1' })).filter(
            (c) => c.status === 'active',
        );
        assert.deepEqual(
            running.map((c) => c.id),
            [theirs.id],
            'one contract in force from the later moment on',
        );
    });

    test('the parties are copied afresh, unless the successor keeps the ones agreed', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        t.subscriber.parties = partiesNamed('Tenant One AG');

        const fresh = await t.service.writeSuccessor(
            previous,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );
        assert.equal(fresh.subscriber.legalName, 'Tenant One AG');

        const later = new Date('2026-08-01T00:00:00.000Z');
        const kept = await t.service.writeSuccessor(
            fresh,
            contractData({ effectiveFrom: later }),
            later,
            {
                keepParties: true,
            },
        );
        assert.equal(kept.subscriber.legalName, 'Tenant One AG');
        assert.equal(kept.partiesMigrated, false);
    });

    // @requirement SC-AUD-020 — A contract is concluded with both parties, and carries them as they were that day
    test('a successor of a contract the migration copied copies both parties afresh', async () => {
        // The migration copied the subscriber and could name no issuer; a plan
        // change concludes its successor with both parties as they stand now,
        // so that one is invoiced and the copy it replaces is not passed on.
        const t = contractsWith();
        const migrated = await t.repo.create({
            ...contractData(),
            parties: partiesNamed('Tenant One', { issuer: null }),
            partiesMigrated: true,
        });
        t.subscriber.parties = partiesNamed('Tenant One GmbH');

        const fresh = await t.service.writeSuccessor(
            migrated,
            contractData({ effectiveFrom: LATER }),
            LATER,
        );

        assert.equal(fresh.partiesMigrated, false);
        assert.equal(fresh.subscriber.legalName, 'Tenant One GmbH');
        assert.equal(fresh.issuer.legalName, 'Example Software GmbH');
    });
});

/**
 * Lets another writer take the place of the contract in force, from `LATER`,
 * between the read of it and the write of its successor: `meanwhile` is what
 * that writer changed first.
 */
function anotherWriterFirst(t, previous, meanwhile = () => {}) {
    const supersede = t.repo.supersede.bind(t.repo);
    let pending = async () => {
        meanwhile();
        await supersede(previous.id, {
            tenantId: previous.tenantId,
            at: LATER,
            readEffectiveUntil: null,
        });
        return t.repo.create({
            ...contractData({ effectiveFrom: LATER }),
            parties: partiesNamed('Tenant One GmbH'),
        });
    };
    const written = {};
    t.repo.supersede = async (...args) => {
        const lands = pending;
        pending = null;
        if (lands) written.contract = await lands();
        return supersede(...args);
    };
    return written;
}

// @requirement SC-CHG-056 — A contract is composed from what runs when it is written, or not written
describe('replacing the contract in force', () => {
    const AT = new Date('2026-08-01T00:00:00.000Z');

    /** The one contract of `t1` that runs, or a failure where several do. */
    async function theOneRunning(t) {
        const running = (await t.repo.list({ tenantId: 't1' })).filter(
            (c) => c.status === 'active',
        );
        assert.equal(running.length, 1, 'one contract in force');
        return running[0];
    }

    /** Replaces the contract in force while another writer does, between the read and the write. */
    async function replacedBesideAnotherWriter() {
        const t = contractsWith();
        const other = anotherWriterFirst(t, await inForce(t));
        const replace = () =>
            t.service.replaceActiveContract('t1', contractData({ effectiveFrom: AT }), AT);
        await assert.rejects(
            replace,
            (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_CHANGED',
        );
        return { t, replace, other };
    }

    test('is refused where it moved in between: the contract handed in was not composed beside the new one', async () => {
        const { t, other } = await replacedBesideAnotherWriter();

        assert.equal((await theOneRunning(t)).id, other.contract.id, 'the other writer’s stands');
    });

    test('writes against the new one once the caller, having decided again, asks again', async () => {
        const { t, replace, other } = await replacedBesideAnotherWriter();

        const { previous, next } = await replace();

        assert.equal(previous.id, other.contract.id);
        assert.equal((await theOneRunning(t)).id, next.id);
    });
});

/** The plan the freezes below price. */
const plan = {
    id: 'STANDARD',
    name: 'Standard',
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: {},
    features: [],
};

/**
 * The freeze over `t`, reading what is bound and booked from `source`
 * where it says, and the subscription from `subscriptions` where given.
 */
function freezeOver(t, source = {}, subscriptions = null) {
    return aContractFreeze({
        catalogs: givenPlanCatalogSource({
            schemaVersion: 1,
            app: { name: 'Demo' },
            currency: 'EUR',
            vatRate: 19,
            plans: [plan],
        }),
        entitlements: {
            computeContractLimits: async () => ({
                limits: { plan: 'STANDARD', quotas: {}, features: new Set() },
                leftOutBundleVersionIds: [],
            }),
            ...NAMES_AS_WRITTEN,
            invalidateTenant() {},
        },
        contracts: t.service,
        source: {
            findBoundPlanVersion: async () => boundPlanVersion(plan, 'pv-1'),
            loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
            ...source,
        },
        discounts: discountsFromTheContract(t.service),
        subscriptions,
    });
}

// @requirement SC-CHG-056 — A contract is composed from what runs when it is written, or not written
describe('a plan change beside another writer', () => {
    /** A moment after `LATER`: when the freeze that loses its first attempt takes effect. */
    const A_MOMENT_AFTER = new Date(LATER.getTime() + 5);

    const DMS_LINE = {
        kind: 'bundle',
        sourceKey: 'DMS',
        sourceVersionId: 'bv-dms',
        titleSnapshot: 'DMS',
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: 15,
        billingCycle: 'monthly',
        minimumTermUntil: null,
        featuresSnapshot: ['DMS'],
        quotaEffectsSnapshot: {},
        metadata: null,
    };

    test('a successor that lost its first attempt is composed again, from what is booked by then', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        let booked = [DMS_LINE];
        const freeze = freezeOver(t, {
            loadBookedBundles: async () => ({
                lineItems: booked,
                bundleVersionIds: booked.map((item) => item.sourceVersionId),
            }),
        });
        // The other writer is the change that ended DMS, and its contract.
        anotherWriterFirst(t, previous, () => {
            booked = [];
        });

        await freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', A_MOMENT_AFTER, null);

        const now = await t.repo.findActiveByTenantId('t1', A_MOMENT_AFTER);
        assert.deepEqual(
            now.lineItems.map((item) => [item.kind, item.sourceKey]),
            [['plan', 'STANDARD']],
            'DMS, ended meanwhile, is not written back into the contract',
        );
    });

    test('nor is one composed before another writer’s contract written over it as it was composed', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        let booked = [DMS_LINE];
        // The other writer — the change that ended DMS — writes its contract
        // right after this freeze read what is booked.
        let lands = async () => {
            booked = [];
            await t.repo.supersede(previous.id, {
                tenantId: previous.tenantId,
                at: LATER,
                readEffectiveUntil: null,
            });
            await t.repo.create({
                ...contractData({ effectiveFrom: LATER }),
                parties: partiesNamed('Tenant One GmbH'),
            });
        };
        const freeze = freezeOver(t, {
            async loadBookedBundles() {
                const read = {
                    lineItems: booked,
                    bundleVersionIds: booked.map((item) => item.sourceVersionId),
                };
                const now = lands;
                lands = null;
                await now?.();
                return read;
            },
        });

        await freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', A_MOMENT_AFTER, null);

        const now = await t.repo.findActiveByTenantId('t1', A_MOMENT_AFTER);
        assert.deepEqual(
            now.lineItems.map((item) => [item.kind, item.sourceKey]),
            [['plan', 'STANDARD']],
            'DMS, ended meanwhile, is not written back into the contract',
        );
    });

    /** The day the cancellation of the cases below lands. */
    const CANCELLED_FOR = new Date('2027-01-31T23:00:00.000Z');

    /**
     * Freezes the contract of a change that read the subscription ending at
     * `asRead`, over the contract a cancellation ended on `CANCELLED_FOR`,
     * where the subscription ends at `asItStands` when it is asked: where the
     * contract written ends.
     */
    async function endWrittenOver(asRead, asItStands) {
        const t = contractsWith();
        const previous = await inForce(t);
        await t.repo.terminate(previous.id, {
            tenantId: previous.tenantId,
            effectiveUntil: CANCELLED_FOR,
            status: null,
        });
        const freeze = freezeOver(
            t,
            {},
            { findForTenant: async () => usageRecord({ canceledEffectiveAt: asItStands }) },
        );

        await freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', A_MOMENT_AFTER, asRead);

        const written = await t.repo.findActiveByTenantId('t1', A_MOMENT_AFTER);
        assert.notEqual(written.id, previous.id);
        return written.effectiveUntil?.toISOString() ?? null;
    }

    // @requirement SC-CANC-047 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
    test('a change that read the subscription before its cancellation writes a contract that ends with it', async () => {
        assert.equal(
            await endWrittenOver(null, CANCELLED_FOR),
            CANCELLED_FOR.toISOString(),
            'the contract runs on although the subscription ends',
        );
    });

    // @requirement SC-CANC-047 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
    test('and one that read a later end writes the end the subscription has', async () => {
        assert.equal(
            await endWrittenOver(new Date('2027-06-30T22:00:00.000Z'), CANCELLED_FOR),
            CANCELLED_FOR.toISOString(),
        );
    });

    test('a contract capped for a subscription that runs on again is replaced by one without an end', async () => {
        assert.equal(await endWrittenOver(null, null), null);
    });

    test('and refused where the subscription is bound to another plan by then, the other writer’s contract left in force', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        let bound = boundPlanVersion(plan, 'pv-1');
        const freeze = freezeOver(t, { findBoundPlanVersion: async () => bound });
        // The other writer is a change of plan, and its contract.
        const other = anotherWriterFirst(t, previous, () => {
            bound = boundPlanVersion({ ...plan, id: 'BUSINESS', name: 'Business' }, 'pv-business');
        });

        await assert.rejects(
            () => freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', A_MOMENT_AFTER, null),
            /asked to record plan 'STANDARD', but the subscription is bound to 'BUSINESS'/,
        );

        const now = await t.repo.findActiveByTenantId('t1', A_MOMENT_AFTER);
        assert.equal(now.id, other.contract.id, 'the contract of the change of plan stands');
        assert.equal((await t.repo.list({ tenantId: 't1' })).length, 2, 'no third contract');
    });

    test('a plan change a moment before another writer’s successor is refused, not written beside it', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        const earlier = new Date('2026-07-01T00:00:00.000Z');
        const later = new Date('2026-07-01T00:00:00.005Z');
        await t.repo.supersede(previous.id, {
            tenantId: previous.tenantId,
            at: later,
            readEffectiveUntil: null,
        });
        await t.repo.create({
            ...contractData({ effectiveFrom: later }),
            parties: partiesNamed('Tenant One GmbH'),
        });

        await assert.rejects(
            () => freezeOver(t).freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', earlier, null),
            (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_CHANGED',
        );
        const inForceLater = await t.repo.list({ tenantId: 't1', asOf: later });
        assert.equal(inForceLater.length, 1, 'one contract in force');
    });

    test('refuses with SUBSCRIPTION_CONTRACT_CHANGED rather than write a second contract in force', async () => {
        const t = contractsWith();
        await inForce(t);
        t.repo.supersede = async () => null;

        await assert.rejects(
            () => freezeOver(t).freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', LATER, null),
            (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_CHANGED',
        );
        assert.equal((await t.repo.list({ tenantId: 't1' })).length, 1);
    });
});

// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
// @requirement SC-BUN-092 — A run on an add-on's date writes no first contract
describe('a contract a run writes in nobody’s place', () => {
    const ONLY_AS_SUCCESSOR = { onlyAsSuccessor: true };
    const noneToSucceed = (error) =>
        error.getResponse().code === 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED';

    test('is refused with SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED where none is in force, and nothing is written', async () => {
        const t = contractsWith();
        const ended = await inForce(t);
        await t.repo.terminate(ended.id, {
            tenantId: ended.tenantId,
            effectiveUntil: LATER,
            status: 'terminated',
        });
        const after = new Date('2026-08-01T00:00:00.000Z');

        await assert.rejects(
            () =>
                t.service.writeSuccessor(
                    null,
                    contractData({ effectiveFrom: after }),
                    after,
                    ONLY_AS_SUCCESSOR,
                ),
            (error) => {
                assert.deepEqual(error.getResponse().params, {
                    tenantId: 't1',
                    at: after.toISOString(),
                });
                return noneToSucceed(error);
            },
        );
        assert.deepEqual(
            (await t.repo.list({ tenantId: 't1' })).map(({ id }) => id),
            [ended.id],
        );
    });

    test('is refused so by the freeze that writes it, which writes nothing', async () => {
        const t = contractsWith();

        await assert.rejects(
            () =>
                freezeOver(t).freezeOnPlanChange(
                    't1',
                    'STANDARD',
                    'MONTHLY',
                    LATER,
                    null,
                    ONLY_AS_SUCCESSOR,
                ),
            noneToSucceed,
        );
        assert.deepEqual(await t.repo.list({ tenantId: 't1' }), []);
    });

    test('is refused where the contract in force ends as the freeze writes over it, and nothing is created', async () => {
        const t = contractsWith();
        const previous = await inForce(t);
        const endedAt = new Date('2026-06-15T00:00:00.000Z');
        const setUp = t.writes.length;
        const supersede = t.repo.supersede;
        // Another end comes first: the supersede's condition fails, and the
        // freeze reads again and finds nothing in force at its moment.
        t.repo.supersede = async (id, data, tx) => {
            t.repo.supersede = supersede;
            await t.repo.terminate(id, {
                tenantId: previous.tenantId,
                effectiveUntil: endedAt,
                status: 'terminated',
            });
            return supersede(id, data, tx);
        };

        await assert.rejects(
            () =>
                freezeOver(t).freezeOnPlanChange(
                    't1',
                    'STANDARD',
                    'MONTHLY',
                    LATER,
                    null,
                    ONLY_AS_SUCCESSOR,
                ),
            noneToSucceed,
        );
        assert.deepEqual(
            t.writes.slice(setUp).map(([what]) => what),
            ['supersede'],
            'a first contract was created',
        );
        assert.deepEqual(
            (await t.repo.list({ tenantId: 't1' })).map(({ id, status }) => [id, status]),
            [[previous.id, 'terminated']],
        );
    });

    test('succeeds the contract in force', async () => {
        const t = contractsWith();
        const previous = await inForce(t);

        await freezeOver(t).freezeOnPlanChange(
            't1',
            'STANDARD',
            'MONTHLY',
            LATER,
            null,
            ONLY_AS_SUCCESSOR,
        );

        const contracts = await t.repo.list({ tenantId: 't1' });
        assert.equal(contracts.find(({ id }) => id === previous.id).status, 'superseded');
        assert.equal((await t.repo.findActiveByTenantId('t1', LATER)).id === previous.id, false);
        assert.equal(contracts.length, 2);
    });
});

// @requirement SC-ENTL-029 — An operator carries a changed vocabulary into running contracts, and sees it first
describe('a successor that copies its lines as they stand', () => {
    const STANDARD = () => line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' });

    async function chargedThroughFebruary(withSuccessor) {
        const account = anAccount();
        await account.contract({ lineItems: [STANDARD()] });
        await account.charge(utc('2026-01-10'));
        if (withSuccessor) {
            await account.supersede(utc('2026-01-15'));
            await account.contract({ effectiveFrom: utc('2026-01-15'), lineItems: [STANDARD()] });
        }
        await account.charge(utc('2026-01-20'));
        account.roll(utc('2026-02-01'), utc('2026-03-01'));
        await account.charge(utc('2026-02-01'));
        return account.entries();
    }

    test('gives rise to no charge of its own, in its first period or after', async () => {
        assert.deepEqual(await chargedThroughFebruary(true), await chargedThroughFebruary(false));
        assert.deepEqual(await chargedThroughFebruary(true), [
            ['2026-01-01', 'plan', 'activation', 49],
            ['2026-02-01', 'plan', 'renewal', 49],
        ]);
    });
});
