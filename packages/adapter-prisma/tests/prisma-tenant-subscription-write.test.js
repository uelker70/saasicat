import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BILLING_ERROR_CODES, isPersistenceRefusal } from '@saasicat/core';
import { PrismaTenantSubscriptionWriteAdapter } from '../dist/index.js';

/** Refused as the platform names the case, with what it names. */
function refusedAs(code, params) {
    return (error) => {
        assert.ok(isPersistenceRefusal(error), String(error));
        assert.equal(error.code, code);
        assert.deepEqual(error.params, params);
        return true;
    };
}

function subscriptionRow(overrides = {}) {
    return {
        id: 'subscription-1',
        tenantId: 'tenant-1',
        plan: 'STARTER',
        billingCycle: 'YEARLY',
        status: 'ACTIVE',
        canceledAt: null,
        currentPeriodEnd: null,
        ...overrides,
    };
}

/**
 * The data of the plan write. It is a conditional claim rather than a plain
 * update — the row is taken only while its cancellation is what the caller
 * read — so what it writes is asserted through `updateMany`.
 */
function planWrite(prisma) {
    const call = prisma.calls.subscriptionUpdateMany.at(0);
    assert.ok(call, 'the plan write never reached the store');
    return call.data;
}

/** A row matches when every condition in `where` holds. Dates compare by value. */
function matchesWhere(row, where) {
    return Object.entries(where).every(([column, expected]) => {
        const actual = row[column] ?? null;
        const wanted = expected ?? null;
        if (actual instanceof Date && wanted instanceof Date) {
            return actual.getTime() === wanted.getTime();
        }
        return actual === wanted;
    });
}

function fakePrisma({
    subscription = subscriptionRow(),
    plans = [
        { id: 'plan-starter', planKey: 'STARTER' },
        { id: 'plan-pro', planKey: 'PRO' },
    ],
    // Keyed by stored plan id in normalized mode, by plan key in the default
    // mode — a plan change binds a version in either.
    planVersions = [
        { id: 'version-starter', planId: 'plan-starter' },
        { id: 'version-pro', planId: 'plan-pro' },
        { id: 'version-starter-by-key', planId: 'STARTER' },
        { id: 'version-pro-by-key', planId: 'PRO' },
    ],
    subscriptionDelegate = 'subscription',
    planVersionDelegate = 'planVersion',
} = {}) {
    const calls = {
        transactions: 0,
        subscriptionUpdates: [],
        subscriptionUpdateMany: [],
        planVersionFindFirst: [],
    };
    const state = {
        subscription: structuredClone(subscription),
        redemptions: [],
    };
    const client = {
        calls,
        state,
        plan: {
            async findFirst({ where }) {
                return plans.find((plan) => plan.planKey === where.planKey) ?? null;
            },
            async findUnique({ where }) {
                return plans.find((plan) => plan.id === where.id) ?? null;
            },
        },
        async $transaction(work) {
            calls.transactions += 1;
            const snapshot = structuredClone(state);
            try {
                return await work(client);
            } catch (error) {
                state.subscription = snapshot.subscription;
                state.redemptions = snapshot.redemptions;
                throw error;
            }
        },
    };
    client[subscriptionDelegate] = {
        async findUnique({ where }) {
            if (
                (where.tenantId && where.tenantId === state.subscription.tenantId) ||
                (where.id && where.id === state.subscription.id)
            ) {
                return structuredClone(state.subscription);
            }
            return null;
        },
        async update({ data }) {
            calls.subscriptionUpdates.push(structuredClone(data));
            Object.assign(state.subscription, data);
            return structuredClone(state.subscription);
        },
        async updateMany({ where, data }) {
            calls.subscriptionUpdateMany.push({
                where: structuredClone(where),
                data: structuredClone(data),
            });
            // Every conditional claim in the adapter comes through here — the
            // accepted version, the cancellation, the plan change — so this
            // matches the whole `where` rather than the three columns one of
            // them happened to use first.
            if (!matchesWhere(state.subscription, where)) return { count: 0 };
            Object.assign(state.subscription, data);
            return { count: 1 };
        },
    };
    client[planVersionDelegate] = {
        async findFirst(args) {
            calls.planVersionFindFirst.push(args);
            return planVersions.find((version) => version.planId === args.where.planId) ?? null;
        },
        async findUnique({ where }) {
            return planVersions.find((version) => version.id === where.id) ?? null;
        },
    };
    client.promoCodeRedemption = {
        async create({ data }) {
            const row = { id: `redemption-${state.redemptions.length + 1}`, ...data };
            state.redemptions.push(row);
            return structuredClone(row);
        },
    };
    return client;
}

describe('PrismaTenantSubscriptionWriteAdapter', () => {
    test('by default a plan change binds the version it sells, and says so', async () => {
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma);

        assert.equal(adapter.bindsPlanVersion, true);
        assert.equal(adapter.applyOnboardingSelection, undefined);
        await adapter.changePlanImmediate('tenant-1', {
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: null,
        });

        assert.equal(planWrite(prisma).plan, 'PRO');
        assert.equal(planWrite(prisma).planVersionId, 'version-pro-by-key');
    });

    test('a schema without the plan-version model stops at construction, not at the first change', () => {
        const prisma = fakePrisma();
        delete prisma.planVersion;

        assert.throws(
            () => new PrismaTenantSubscriptionWriteAdapter(prisma),
            /no 'planVersion' delegate.*synchronizePlanVersion: false/s,
        );
        const optedOut = new PrismaTenantSubscriptionWriteAdapter(prisma, {
            tenantSubscription: { synchronizePlanVersion: false },
        });
        assert.equal(optedOut.bindsPlanVersion, false);
    });

    test('a schema without the planVersionId column is told which option, not only what Prisma said', async () => {
        // What Prisma answers for a column the model does not have.
        const withoutColumn = () => {
            const prisma = fakePrisma();
            const updateMany = prisma.subscription.updateMany;
            prisma.subscription.updateMany = async (args) => {
                if ('planVersionId' in args.data) {
                    throw new Error(
                        'Unknown argument `planVersionId`. Available options are marked with ?.',
                    );
                }
                return updateMany(args);
            };
            return prisma;
        };
        const input = {
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: null,
            expectedCanceledAt: null,
        };
        const namesTheOption = (error) => {
            assert.match(error.message, /synchronizePlanVersion: false/);
            assert.match(error.cause?.message ?? '', /Unknown argument `planVersionId`/);
            return true;
        };

        await assert.rejects(
            () =>
                new PrismaTenantSubscriptionWriteAdapter(withoutColumn()).changePlanImmediate(
                    'tenant-1',
                    input,
                ),
            namesTheOption,
        );
        const atomic = new PrismaTenantSubscriptionWriteAdapter(withoutColumn(), {
            tenantSubscription: { atomicOnboardingSelection: true },
        });
        await assert.rejects(
            () => atomic.applyOnboardingSelection('tenant-1', input, null),
            namesTheOption,
        );
    });

    test('opting out writes the plan alone, and says it does not bind', async () => {
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma, {
            tenantSubscription: { synchronizePlanVersion: false },
        });

        assert.equal(adapter.bindsPlanVersion, false);
        await adapter.changePlanImmediate('tenant-1', {
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: null,
        });

        assert.equal(prisma.calls.transactions, 0);
        assert.equal(prisma.calls.planVersionFindFirst.length, 0);
        assert.equal(planWrite(prisma).plan, 'PRO');
        assert.equal('planVersionId' in planWrite(prisma), false);
    });

    test('opening a window records the day the subscription is billed on, and its zone', () => {
        // Derived from the window rather than passed: the billing day IS the
        // day the window opens, and a field carrying it separately would be one
        // more place for the two to disagree.
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma);

        return adapter
            .changePlanImmediate('tenant-1', {
                planId: 'PRO',
                cycle: 'MONTHLY',
                periodStart: new Date('2026-01-31T00:00:00.000Z'),
                periodEnd: new Date('2026-02-28T00:00:00.000Z'),
                periodsCountFrom: new Date('2026-01-31T00:00:00.000Z'),
                minimumTermUntil: null,
                timeZone: 'UTC',
                nextStatus: null,
                expectedCanceledAt: null,
            })
            .then(() => {
                assert.equal(planWrite(prisma).billingAnchorDay, 31);
                assert.equal(planWrite(prisma).billingTimeZone, 'UTC');
            });
    });

    test('a window opened after the first records the day its periods count from', async () => {
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma);

        await adapter.changePlanImmediate('tenant-1', {
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: new Date('2026-02-28T00:00:00.000Z'),
            periodEnd: new Date('2026-03-31T00:00:00.000Z'),
            periodsCountFrom: new Date('2026-01-31T00:00:00.000Z'),
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: null,
            expectedCanceledAt: null,
        });

        assert.equal(planWrite(prisma).billingAnchorDay, 31);
    });

    test('and a change that opens none leaves it alone', () => {
        // The premise, and the half that matters: a renewal must not rewrite
        // the anchor. Reading its own previous result is the drift the anchor
        // exists to stop.
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma);

        return adapter
            .changePlanImmediate('tenant-1', {
                planId: 'PRO',
                cycle: 'MONTHLY',
                periodStart: null,
                periodEnd: null,
                periodsCountFrom: null,
                minimumTermUntil: null,
                timeZone: 'UTC',
                nextStatus: null,
                expectedCanceledAt: null,
            })
            .then(() => {
                assert.equal('billingAnchorDay' in planWrite(prisma), false);
                assert.equal('billingTimeZone' in planWrite(prisma), false);
            });
    });

    test('normalized mode binds semantic plan and active version atomically with named delegates', async () => {
        const prisma = fakePrisma({
            subscription: subscriptionRow(),
            subscriptionDelegate: 'membership',
            planVersionDelegate: 'billingPlanVersion',
        });
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma, {
            planBinding: { mode: 'normalized-plan-id' },
            delegates: { entitlementPlanVersion: 'billingPlanVersion' },
            tenantSubscription: {
                delegate: 'membership',
                synchronizePlanVersion: true,
            },
        });

        const result = await adapter.changePlanImmediate('tenant-1', {
            planId: 'PRO',
            cycle: 'YEARLY',
            periodStart: new Date('2026-07-24T00:00:00.000Z'),
            periodEnd: new Date('2027-07-24T00:00:00.000Z'),
            periodsCountFrom: new Date('2026-07-24T00:00:00.000Z'),
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: 'ACTIVE',
        });

        assert.deepEqual(result, { plan: 'PRO', billingCycle: 'YEARLY', claimed: true });
        assert.equal(prisma.calls.transactions, 1);
        assert.equal(prisma.calls.planVersionFindFirst[0].where.planId, 'plan-pro');
        assert.equal(prisma.calls.planVersionFindFirst[0].where.AND.length, 4);
        assert.deepEqual(prisma.calls.planVersionFindFirst[0].orderBy[0], {
            validFrom: { sort: 'desc', nulls: 'last' },
        });
        assert.equal(planWrite(prisma).plan, 'PRO');
        assert.equal(planWrite(prisma).planVersionId, 'version-pro');
    });

    // @requirement SC-SUB-024 — A subscription keeps its plan version until the subscriber takes another
    describe('a change that leaves the plan as it is', () => {
        const onProV1 = () =>
            fakePrisma({
                subscription: subscriptionRow({
                    plan: 'PRO',
                    planVersionId: 'version-pro-v1',
                }),
            });
        const toMonthly = (keepsBoundVersion) => ({
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            timeZone: 'UTC',
            nextStatus: null,
            expectedCanceledAt: null,
            keepsBoundVersion,
            quotedPlanVersionId: null,
        });
        const inNormalizedMode = (prisma) =>
            new PrismaTenantSubscriptionWriteAdapter(prisma, {
                planBinding: { mode: 'normalized-plan-id' },
                tenantSubscription: { synchronizePlanVersion: true },
            });

        test('keeps the bound version when it moves only the rhythm', async () => {
            const prisma = onProV1();

            await inNormalizedMode(prisma).changePlanImmediate('tenant-1', toMonthly(true));

            assert.equal(prisma.state.subscription.planVersionId, 'version-pro-v1');
            assert.equal(prisma.state.subscription.billingCycle, 'MONTHLY');
        });

        test('a sale binds the version in effect', async () => {
            const prisma = onProV1();

            await inNormalizedMode(prisma).changePlanImmediate('tenant-1', toMonthly(false));

            assert.equal(prisma.state.subscription.planVersionId, 'version-pro');
        });

        test('binds the version in effect where the subscription is bound to none', async () => {
            const prisma = fakePrisma({
                subscription: subscriptionRow({ plan: 'PRO', planVersionId: null }),
            });

            await inNormalizedMode(prisma).changePlanImmediate('tenant-1', toMonthly(true));

            assert.equal(prisma.state.subscription.planVersionId, 'version-pro');
        });

        test('a rebinding between its read and its write is not written over', async () => {
            const prisma = onProV1();
            const updateMany = prisma.subscription.updateMany.bind(prisma.subscription);
            prisma.subscription.updateMany = async (args) => {
                // A switch to a newer version lands first and moves the binding.
                prisma.state.subscription.planVersionId = 'version-pro';
                return updateMany(args);
            };

            const change = await inNormalizedMode(prisma).changePlanImmediate(
                'tenant-1',
                toMonthly(true),
            );

            assert.equal(change.claimed, false);
            assert.equal(prisma.state.subscription.billingCycle, 'YEARLY', 'nothing was written');
        });
    });

    // @requirement SC-CHG-022 — A scheduled change to another plan binds the version it was quoted at
    describe('a change to another plan', () => {
        const adapterOver = (prisma) =>
            new PrismaTenantSubscriptionWriteAdapter(prisma, {
                planBinding: { mode: 'normalized-plan-id' },
                tenantSubscription: { synchronizePlanVersion: true },
            });

        test('is scheduled with the version it was quoted at, and bound to it when it comes due', async () => {
            const prisma = fakePrisma({
                subscription: subscriptionRow({
                    plan: 'STARTER',
                    planVersionId: 'version-starter',
                }),
                planVersions: [
                    { id: 'version-starter', planId: 'plan-starter' },
                    // Live now, and what the write binds without a quote.
                    { id: 'version-pro', planId: 'plan-pro' },
                    // Quoted earlier, superseded since, and not ended.
                    { id: 'version-pro-quoted', planId: 'plan-pro', endsAt: null },
                ],
            });
            const adapter = adapterOver(prisma);

            await adapter.schedulePlanChange('tenant-1', {
                pendingPlan: 'PRO',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: new Date('2026-06-01T00:00:00.000Z'),
                expectedCanceledAt: null,
                pendingChangeVersionId: 'version-pro-quoted',
            });
            assert.equal(prisma.state.subscription.pendingChangeVersionId, 'version-pro-quoted');

            await adapter.changePlanImmediate('tenant-1', {
                planId: 'PRO',
                cycle: 'MONTHLY',
                periodStart: null,
                periodEnd: null,
                periodsCountFrom: null,
                minimumTermUntil: null,
                timeZone: 'UTC',
                nextStatus: null,
                expectedCanceledAt: null,
                keepsBoundVersion: true,
                quotedPlanVersionId: 'version-pro-quoted',
            });

            assert.equal(
                prisma.state.subscription.planVersionId,
                'version-pro-quoted',
                'the version quoted, not the one in effect',
            );
            assert.equal(prisma.state.subscription.pendingChangeVersionId, null);
            assert.equal(prisma.state.subscription.pendingPlan, null);
        });
    });

    test('a failing onboarding callback rolls plan and version back together', async () => {
        const prisma = fakePrisma();
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma, {
            planBinding: { mode: 'normalized-plan-id' },
            tenantSubscription: {
                synchronizePlanVersion: true,
                atomicOnboardingSelection: true,
            },
        });

        await assert.rejects(
            adapter.applyOnboardingSelection(
                'tenant-1',
                {
                    planId: 'PRO',
                    cycle: 'MONTHLY',
                    periodStart: null,
                    periodEnd: null,
                    timeZone: 'UTC',
                    nextStatus: null,
                },
                async (tx, subscriptionId) => {
                    assert.equal(prisma.state.subscription.plan, 'PRO');
                    assert.equal(prisma.state.subscription.planVersionId, 'version-pro');
                    await tx.promoCodeRedemption.create({
                        data: {
                            promoCodeId: 'promo-1',
                            subscriptionId,
                            tenantId: 'tenant-1',
                        },
                    });
                    assert.equal(prisma.state.redemptions.length, 1);
                    throw new Error('promo failed');
                },
            ),
            /promo failed/,
        );

        assert.equal(prisma.state.subscription.plan, 'STARTER');
        assert.equal(prisma.state.subscription.planVersionId, undefined);
        assert.equal(prisma.state.redemptions.length, 0);
    });
});

describe("a write never reaches another tenant's row", () => {
    // The store holds one tenant's subscription. Every call below asks for a
    // different one, so anything that came back or changed would be data the
    // caller has no claim to — which is the whole of the promise, at the seam
    // where it is either kept or lost.
    //
    // The adapter refuses rather than quietly doing nothing, which is the
    // better of the two: a silent no-op looks like success to the caller.

    const forAnotherTenant = () => {
        const prisma = fakePrisma({ subscription: subscriptionRow({ tenantId: 'tenant-1' }) });
        return { prisma, adapter: new PrismaTenantSubscriptionWriteAdapter(prisma) };
    };

    // @requirement SC-SEC-001 — A tenant never sees another tenant's data
    test('a plan change asked for by a stranger changes nothing', async () => {
        const { prisma, adapter } = forAnotherTenant();

        await assert.rejects(
            () =>
                adapter.changePlanImmediate('tenant-2', {
                    planId: 'PRO',
                    cycle: 'MONTHLY',
                    periodStart: null,
                    periodEnd: null,
                    periodsCountFrom: null,
                    minimumTermUntil: null,
                    timeZone: 'UTC',
                    nextStatus: null,
                }),
            refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND, { tenantId: 'tenant-2' }),
        );

        assert.equal(prisma.state.subscription.plan, 'STARTER');
        assert.equal(prisma.state.subscription.billingCycle, 'YEARLY');
        for (const call of prisma.calls.subscriptionUpdateMany) {
            assert.equal(call.where.tenantId, 'tenant-2', 'a write went out unscoped');
        }
    });

    // @requirement SC-SEC-001 — A tenant never sees another tenant's data
    test('a cancellation asked for by a stranger changes nothing', async () => {
        const { prisma, adapter } = forAnotherTenant();

        await assert.rejects(
            () =>
                adapter.cancelSubscription('tenant-2', {
                    canceledAt: new Date('2026-01-01T00:00:00.000Z'),
                    canceledEffectiveAt: null,
                    nextStatus: null,
                }),
            refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND, { tenantId: 'tenant-2' }),
        );

        assert.equal(prisma.state.subscription.canceledAt, null);
        assert.equal(prisma.state.subscription.status, 'ACTIVE');
    });

    test('and the same calls for the tenant that owns the row do take effect', async () => {
        // The counter-check: an adapter that wrote nothing at all would pass
        // both assertions above while being entirely broken.
        const { prisma, adapter } = forAnotherTenant();

        await adapter.changePlanImmediate('tenant-1', {
            planId: 'PRO',
            cycle: 'MONTHLY',
            periodStart: null,
            periodEnd: null,
            periodsCountFrom: null,
            minimumTermUntil: null,
            timeZone: 'UTC',
            nextStatus: null,
        });

        assert.equal(prisma.state.subscription.plan, 'PRO');
    });
});

describe('converting a trial where the write binds no version', () => {
    const TRIAL_ENDED = new Date('2026-11-16T00:00:00.000Z');
    const input = {
        trialEndsAt: TRIAL_ENDED,
        expectedPlanVersionId: null,
        planId: 'STARTER',
        cycle: 'MONTHLY',
        planVersionId: null,
        periodStart: TRIAL_ENDED,
        periodEnd: new Date('2026-12-16T00:00:00.000Z'),
        periodsCountFrom: TRIAL_ENDED,
        minimumTermUntil: null,
        timeZone: 'UTC',
    };
    const onATrial = () => {
        const prisma = fakePrisma({
            subscription: subscriptionRow({
                status: 'TRIAL',
                trialEndsAt: TRIAL_ENDED,
                planVersionId: 'kept-some-other-way',
            }),
        });
        const adapter = new PrismaTenantSubscriptionWriteAdapter(prisma, {
            tenantSubscription: { synchronizePlanVersion: false },
        });
        return { prisma, adapter };
    };

    test('converts it, and neither claims nor writes the column it does not keep', async () => {
        const { prisma, adapter } = onATrial();

        assert.deepEqual(await adapter.convertTrial('tenant-1', input), { converted: true });

        const [{ where, data }] = prisma.calls.subscriptionUpdateMany;
        assert.equal('planVersionId' in where, false);
        assert.equal('planVersionId' in data, false);
        assert.equal(prisma.state.subscription.status, 'ACTIVE');
    });

    test('refuses a version it is asked to bind, or to hold the row to, writing nothing', async () => {
        for (const named of ['planVersionId', 'expectedPlanVersionId']) {
            const { prisma, adapter } = onATrial();

            await assert.rejects(
                adapter.convertTrial('tenant-1', { ...input, [named]: 'version-starter-by-key' }),
                /version-starter-by-key.*synchronizePlanVersion/,
            );

            assert.equal(prisma.calls.subscriptionUpdateMany.length, 0);
        }
    });
});
