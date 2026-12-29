// A tenant whose subscription ended, and the service it comes back through
// before its deletion day (`SC-CANC-039`), over the in-memory ports of a
// deletion (`./tenant-deletion.js`): one database, so a return and a deletion
// run lock and write the same rows. The contract is composed, checked and
// written by the platform's own services over the in-memory contract store;
// only what the application owns is stood in for — its subscription row, its
// subscriber and its payment method.

import assert from 'node:assert/strict';

import { Reflector } from '@nestjs/core';
import { columnsOfPeriodOpened, specialTermsOf } from '@saasicat/core';

import {
    FeatureWithdrawalContractService,
    PlanChangePreviewService,
    SubscriptionEndService,
    SubscriptionReturnService,
    TenantSubscriptionReturnController,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { EntitlementService } from '../../dist/entitlement/index.js';
import { TenantAccessService } from '../../dist/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import {
    FakeSubscriptionBundleRepository,
    FakeSubscriptionContractRepository,
    FakeTransactionRunner,
} from '../../dist/testing/index.js';
import { aContractFreeze } from './a-contract-freeze.js';
import { partiesNamed } from './contract-parties.js';
import { discountsFromTheContract } from './discounts-as-charged.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { ENDED_AT, LockingHolds, ZONE, aDatabase, endedAt, setUp } from './tenant-deletion.js';

export const TENANT = 'tenant-1';
export const SUBSCRIPTION = `subscription-${TENANT}`;
/** Midnight into 1 October in Berlin: the subscription's last day was 30 September. */
export const ENDED = new Date('2026-09-30T22:00:00.000Z');
export const DELETES_ON = '2026-10-30';
/** The morning of 20 October, ten days before the deletion day. */
export const RETURN_AT = new Date('2026-10-20T08:00:00.000Z');
/** The last moment of 29 October in Berlin, the day before the deletion day. */
export const LAST_MOMENT = new Date('2026-10-29T22:59:59.999Z');
/** Midnight into 30 October in Berlin: the deletion day has come. */
export const DELETION_DAY = new Date('2026-10-29T23:00:00.000Z');
/** The morning of 15 December, six weeks after the deletion day. */
export const WEEKS_AFTER_THE_DAY = new Date('2026-12-15T09:00:00.000Z');

/** STANDARD, monthly, at the version its preview showed. */
export const STANDARD_MONTHLY = Object.freeze({
    plan: 'STANDARD',
    billingCycle: 'MONTHLY',
    planVersionId: 'pv-standard-3',
});

/** The tenant's administrator, as the tenant's billing area names who acts. */
export const ADMIN = {
    userId: 'user-weber',
    email: 'anna@fahrschule-weber.example',
    source: 'web',
    context: 'tenant-billing',
};
export const ADMIN_TAG = 'web:anna@fahrschule-weber.example:tenant-billing';

const STARTER = {
    id: 'STARTER',
    name: 'Starter',
    tagline: '',
    marketed: true,
    monthlyNet: 19,
    yearlyNet: 190,
    quotas: { users: 3 },
    features: ['CORE'],
};
const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    tagline: '',
    marketed: true,
    monthlyNet: 59,
    yearlyNet: 590,
    quotas: { users: 8 },
    features: ['CORE', 'REPORTS'],
};
const ENTERPRISE = {
    id: 'ENTERPRISE',
    name: 'Enterprise',
    tagline: '',
    marketed: true,
    monthlyNet: 199,
    yearlyNet: 1990,
    quotas: { users: 100 },
    features: ['CORE', 'REPORTS', 'API'],
};
/** Sold by the month alone: it carries no yearly price. */
const FLEX = {
    id: 'FLEX',
    name: 'Flex',
    tagline: '',
    marketed: true,
    monthlyNet: 29,
    yearlyNet: null,
    quotas: { users: 8 },
    features: ['CORE'],
};
export const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Drive School' },
    currency: 'EUR',
    vatRate: 19,
    plans: [STARTER, STANDARD, ENTERPRISE, FLEX],
};

/** The version the subscription that ended was bound to: what it paid until then. */
export const V2 = boundPlanVersion(
    { ...STANDARD, monthlyNet: 49, yearlyNet: 490, quotas: { users: 5 }, features: ['CORE'] },
    'pv-standard-2',
);
/** The version on sale now, which a return buys. */
export const V3 = boundPlanVersion(STANDARD, STANDARD_MONTHLY.planVersionId);
/** The version that succeeds V3, on sale from the moment a test names (`successorFrom`). */
export const V4 = boundPlanVersion(
    { ...STANDARD, monthlyNet: 69, yearlyNet: 690 },
    'pv-standard-4',
);
const VERSIONS = [
    V2,
    V3,
    V4,
    boundPlanVersion(STARTER, 'pv-starter-1'),
    boundPlanVersion(ENTERPRISE, 'pv-enterprise-1'),
    boundPlanVersion(FLEX, 'pv-flex-1'),
];
const ON_SALE = {
    STARTER: 'pv-starter-1',
    STANDARD: V3.id,
    ENTERPRISE: 'pv-enterprise-1',
    FLEX: 'pv-flex-1',
};
const versionById = (id) => VERSIONS.find((version) => version.id === id) ?? null;

/** How long an ended tenant reads before its deletion day, and when it is reminded. */
const END_OF_SUBSCRIPTION = { readOnlyDays: 30, reminderDaysBefore: [10, 3] };

/** What the operator sells only by a contract of its own, and lets nobody leave by themselves. */
export const BLOCKED = { asTarget: ['ENTERPRISE'], asSource: ['ENTERPRISE'] };

/** A pilot is granted this plan, whatever its subscription names. */
const PILOTS_ARE_GRANTED = 'ENTERPRISE';

/** The add-on the subscription that ended had booked. */
const ARCHIVE = { bundleKey: 'ARCHIVE', label: 'Archive', features: ['ARCHIVE'], quotas: {} };

/**
 * The tenant's one subscription row, as the application keeps it: read by
 * each port in the shape it wants, and started again as both adapters do —
 * only while the cancellation read still stands and, where asked for alone,
 * while the version still takes bookings, and taken back with the
 * transaction it was written in.
 */
export class SubscriptionRow {
    bindsPlanVersion = true;
    /** Versions that stopped taking bookings after the return read them on sale, before its write. */
    versionsEndedSinceRead = new Set();

    constructor(overrides = {}) {
        this.row = {
            id: SUBSCRIPTION,
            tenantId: TENANT,
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
            status: 'ACTIVE',
            isPilot: false,
            pilotEndsAt: null,
            trialEndsAt: null,
            startedAt: new Date('2025-10-01T08:00:00.000Z'),
            currentPeriodStart: new Date('2026-08-31T22:00:00.000Z'),
            currentPeriodEnd: ENDED,
            billingAnchorDay: 1,
            billingTimeZone: 'Europe/Berlin',
            minimumTermUntil: null,
            canceledAt: new Date('2026-08-20T09:00:00.000Z'),
            canceledEffectiveAt: ENDED,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            planVersionId: V2.id,
            customLimits: null,
            customMonthlyNet: null,
            customNote: null,
            ...overrides,
        };
    }

    // ── the application's subscriptions, as the tenant routes read them ──

    async findForTenant(tenantId) {
        if (tenantId !== this.row.tenantId) return null;
        return { ...this.row, planVersion: versionById(this.row.planVersionId) };
    }

    async listCancelled() {
        const { id, tenantId, canceledAt, canceledEffectiveAt } = this.row;
        if (canceledAt === null && canceledEffectiveAt === null) return [];
        return [{ subscriptionId: id, tenantId, canceledAt, canceledEffectiveAt }];
    }

    async listByIds(subscriptionIds) {
        const { id, tenantId, isPilot } = this.row;
        return subscriptionIds.includes(id) ? [{ tenantId, subscription: { id, isPilot } }] : [];
    }

    // ── as the write starts it again ──

    async startAgain(tenantId, input, tx) {
        const row = this.row;
        if (
            tenantId !== row.tenantId ||
            row.canceledEffectiveAt?.getTime() !== input.expectedCanceledEffectiveAt.getTime() ||
            (input.quotedVersionOnly && this.versionsEndedSinceRead.has(input.planVersionId))
        ) {
            return { claimed: false, endedSpecialTerms: [] };
        }
        const endedSpecialTerms = specialTermsOf(row);
        const before = { ...row };
        tx?.undo.push(() => Object.assign(row, before));
        Object.assign(row, {
            plan: input.planId,
            billingCycle: input.cycle,
            status: 'ACTIVE',
            ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            isPilot: false,
            customLimits: null,
            customMonthlyNet: null,
            planVersionId: input.planVersionId,
        });
        return { claimed: true, endedSpecialTerms };
    }

    // ── as the entitlements read it ──

    async findByTenantId(tenantId) {
        if (tenantId !== this.row.tenantId) return null;
        const version = versionById(this.row.planVersionId);
        return {
            id: this.row.id,
            tenantId,
            plan: this.row.plan,
            status: this.row.status,
            isPilot: this.row.isPilot,
            trialEntitlementPlan: null,
            pendingPlan: this.row.pendingPlan,
            pendingEffectiveAt: this.row.pendingEffectiveAt,
            customLimits: this.row.customLimits,
            planVersionId: version.id,
            planVersion: {
                planId: version.planId,
                quotas: version.quotas,
                features: version.features,
            },
            canceledAt: this.row.canceledAt,
            canceledEffectiveAt: this.row.canceledEffectiveAt,
        };
    }

    async findByTenantIdLocked(tenantId) {
        return this.findByTenantId(tenantId);
    }
}

/** Contracts that a failed transaction takes back where they were written in it; `failNext` fails one write. */
class TransactionalContracts extends FakeSubscriptionContractRepository {
    failNext = false;

    async create(data, tx) {
        if (this.failNext) {
            this.failNext = false;
            throw new Error('connection reset');
        }
        const created = await super.create(data);
        tx?.undo.push(() => this.byId.delete(created.id));
        return created;
    }
}

/** The subscriber every contract is concluded with; `missing` makes it a tenant without one. */
function aSubscriber(state) {
    const requireForTenant = async (tenantId) => {
        if (state.subscriberMissing) {
            throw Object.assign(new Error(`Tenant '${tenantId}' has no subscriber.`), {
                response: { code: 'SUBSCRIBER_REQUIRED' },
            });
        }
        return { id: 'subscriber-t1' };
    };
    return {
        requireForTenant,
        async contractPartyFor(tenantId) {
            await requireForTenant(tenantId);
            return { parties: partiesNamed('Fahrschule Weber'), origin: null };
        },
        issuerNamed() {},
        // The file's rate, which no gross is stated at.
        quotedTaxFor: async () => ({ basis: 'file', rate: CATALOG.vatRate }),
        grossOfOneInvoice: () => null,
    };
}

/**
 * The tenant `TENANT`, its subscription ended at `ENDED` with `DELETES_ON` as
 * its deletion day, the run that deletes tenants, and the service it comes
 * back through — over one database, with the contract service and the
 * subscriber the return concludes with, for a conclusion of another path. `row` changes the subscription row,
 * `gateway` makes the installation take payment methods through a gateway,
 * `paymentMethod` is the subscriber's one in use there, `usage` what the
 * tenant uses today, `successorFrom` the moment V4 succeeds V3 on sale, and
 * `bindsPlanVersion: false` makes the subscription write bind no version.
 * `sale` is what is sold, as a test leaves it and may change it meanwhile:
 * the plans taken off sale (`gone`), those sold by the month alone
 * (`monthlyOnly`), and those sold only by a contract of their own
 * (`byContract`).
 * `withdrawals` are the features withdrawn, and `told` what the subscription
 * was told of them, whose reductions a contract written later carries.
 * `subscribers` is the subscriber service the preview states the tax from and
 * the contract names, with `taxes` the rates it is concluded at; without, a
 * subscriber the contract names and the file's rate.
 */
export async function aTenantThatEnded({
    row = {},
    gateway = false,
    paymentMethod = null,
    ended = true,
    usage = {},
    successorFrom = null,
    bindsPlanVersion = true,
    subscribers = null,
    taxes = null,
    withdrawals = [],
    told = [],
    sale: taken = {},
} = {}) {
    // `asked` is which plan's version on sale was read, and whether on a transaction.
    const sale = { gone: [], monthlyOnly: [], byContract: BLOCKED.asTarget, asked: [], ...taken };
    const blocked = {
        ...BLOCKED,
        get asTarget() {
            return sale.byContract;
        },
    };
    const ports = aDatabase();
    ports.holds = new LockingHolds();
    ports.contracts = new TransactionalContracts();
    const subscription = new SubscriptionRow(row);
    ports.subscriptions = subscription;
    await ports.marks.markIfUnmarked({
        identifier: THIS_INSTALLATION,
        markedAt: ENDED_AT,
        markedBy: 'cli:ops',
    });
    const run = await setUp({ shared: ports });
    const bookings = new FakeSubscriptionBundleRepository();
    const state = { subscriberMissing: false };
    const calls = { invalidated: [], audited: [], charged: [] };

    const asSold = (key, plan) =>
        sale.monthlyOnly.includes(key) ? { ...plan, yearlyNet: null } : plan;
    const catalogs = {
        ...givenPlanCatalogSource(CATALOG),
        current: async () => ({
            ...CATALOG,
            plans: CATALOG.plans
                .filter((plan) => !sale.gone.includes(plan.id))
                .map((plan) => asSold(plan.id, plan)),
        }),
    };
    const onSaleAt = (planKey, asOf) =>
        planKey === 'STANDARD' && successorFrom !== null && asOf >= successorFrom
            ? V4
            : versionById(ON_SALE[planKey]);
    const plans = {
        findVersionById: async (id) => versionById(id),
        findActivePlanVersion: async (planKey, asOf, tx) => {
            sale.asked.push([planKey, tx !== undefined]);
            return sale.gone.includes(planKey) ? null : asSold(planKey, onSaleAt(planKey, asOf));
        },
    };
    const entitlements = new EntitlementService(
        catalogs,
        subscription,
        {
            findActive: async (planId) => {
                const version = versionById(ON_SALE[planId]);
                return { planId, quotas: version.quotas, features: version.features };
            },
        },
        new FakeTransactionRunner(),
        { pilotEntitlementPlan: PILOTS_ARE_GRANTED },
        bookings,
        { findVersionById: async () => ARCHIVE },
        ports.contracts,
    );
    const invalidate = entitlements.invalidateTenant.bind(entitlements);
    entitlements.invalidateTenant = (tenantId) => {
        calls.invalidated.push(tenantId);
        invalidate(tenantId);
    };
    const subscriber = aSubscriber(state);
    const contracts = new SubscriptionContractService(
        ports.contracts,
        subscribers ?? subscriber,
        null,
        taxes,
    );
    const reductions = new FeatureWithdrawalContractService(
        { list: async () => withdrawals },
        { listForSubscription: async () => [...told].reverse() },
        subscription,
        contracts,
        entitlements,
        discountsFromTheContract(contracts, { withdrawals }),
        bookings,
        ports.ends,
    );
    const freeze = aContractFreeze({
        catalogs,
        entitlements,
        contracts,
        source: {
            findBoundPlanVersion: async () => versionById(subscription.row.planVersionId),
            loadBookedBundles: async () => {
                const running = await bookings.listActiveBySubscription(SUBSCRIPTION, RETURN_AT);
                return {
                    lineItems: running.map((booking) => ({
                        kind: 'bundle',
                        sourceKey: ARCHIVE.bundleKey,
                        sourceVersionId: booking.bundleVersionId,
                        titleSnapshot: ARCHIVE.label,
                        descriptionSnapshot: null,
                        quantity: 1,
                        unit: null,
                        priceNet: 10,
                        billingCycle: 'monthly',
                        minimumTermUntil: null,
                        featuresSnapshot: ARCHIVE.features,
                        quotaEffectsSnapshot: {},
                        metadata: null,
                    })),
                    bundleVersionIds: running.map((booking) => booking.bundleVersionId),
                };
            },
        },
        discounts: discountsFromTheContract(contracts),
        writes: subscription,
        subscriptions: subscription,
        reductions,
        plans,
        subscriptionOf: (tenantId) => subscription.findForTenant(tenantId),
        transactions: ports.transactions,
    });
    // An installation whose write binds no version keeps no contracts: the
    // freeze, built above against the binding write, refuses to start beside
    // one, so the return is given neither.
    subscription.bindsPlanVersion = bindsPlanVersion;
    const keepsContracts = bindsPlanVersion;
    // The check every tenant request passes, which the return answers as the
    // module's start registers it.
    const access = new TenantAccessService(ports.holds, new Reflector());
    const payments = {
        methods: { current: async () => paymentMethod },
        gateways: { forNewPaymentMethods: () => (gateway ? { name: 'stripe' } : null) },
    };
    // No account: nothing was charged before, and nothing is quoted of it.
    const charges = {
        recordDueCharges: async (tenantId) => calls.charged.push(tenantId),
        recordChargesBefore: async (tenantId) => calls.charged.push(tenantId),
        recordWaitedOn: async () => [],
        holdAccountOf: async () => {},
        recordDueChargesOn: async () => {},
        chargesOfOpening: async () => null,
        chargedPeriodAt: async () => null,
        accountBeforeAPeriodOpenedAt: async () => null,
    };
    const planChanges = new PlanChangePreviewService(
        catalogs,
        entitlements,
        subscription,
        { snapshot: async () => usage },
        blocked,
        null,
        bookings,
        ports.contracts,
        plans,
        null,
        null,
        ZONE,
    );
    const service = new SubscriptionReturnService(
        subscription,
        subscription,
        ports.ends,
        ports.transactions,
        catalogs,
        {
            ...ZONE,
            tenantBilling: { cancellationNoticeDays: { monthly: 30, yearly: 90 } },
        },
        entitlements,
        planChanges,
        ports.holds,
        plans,
        blocked,
        keepsContracts ? freeze : null,
        keepsContracts ? contracts : null,
        payments.methods,
        payments.gateways,
        charges,
        { log: async (entry) => calls.audited.push(entry) },
        access,
        subscribers,
    );
    service.onModuleInit();
    const subscriptionEnds = new SubscriptionEndService(
        subscription,
        ports.ends,
        END_OF_SUBSCRIPTION,
        ZONE,
        null,
        ports.holds,
        bookings,
    );
    subscriptionEnds.onModuleInit();
    if (ended) {
        await endedAt(run, TENANT, {
            subscriptionId: SUBSCRIPTION,
            endsAt: ENDED,
            deletesOn: DELETES_ON,
        });
    }
    return {
        ...run,
        run,
        subscription,
        bookings,
        entitlements,
        freeze,
        reductions,
        contractService: contracts,
        subscriber,
        state,
        calls,
        charges,
        sale,
        service,
        access,
        subscriptionEnds,
    };
}

/**
 * The run that records the ends over `tenant`'s stores, as one that listed
 * the cancelled subscriptions as `listed`, a moment before, and reads the
 * tenant's subscription as it stands.
 */
export function aRunThatListed(tenant, listed) {
    const run = new SubscriptionEndService(
        {
            findForTenant: (tenantId) => tenant.subscription.findForTenant(tenantId),
            listCancelled: async () => listed,
        },
        tenant.ends,
        END_OF_SUBSCRIPTION,
        ZONE,
        null,
        tenant.holds,
        tenant.bookings,
    );
    run.onModuleInit();
    return run;
}

/** The tenant's reasons, as kept. */
export const reasonsOf = (tenant) => tenant.holds.holds.filter((hold) => hold.tenantId === TENANT);

/** The tenant's ends, as kept. */
export const endsOf = (tenant) => tenant.ends.ends.filter((end) => end.tenantId === TENANT);

/** The tenant's contracts, as kept. */
export const contractsOf = (tenant) => tenant.contracts.list({ tenantId: TENANT });

/** What the stores hold of the tenant, to show a refused return wrote nothing. */
export async function whatIsKept(tenant) {
    return {
        subscription: { ...tenant.subscription.row },
        reasons: structuredClone(reasonsOf(tenant)),
        ends: structuredClone(endsOf(tenant)),
        contracts: (await contractsOf(tenant)).length,
        bookings: structuredClone(await tenant.bookings.listBySubscription(SUBSCRIPTION)),
    };
}

/**
 * Asserts that `attempt` is refused with `code`, and that the stores hold what
 * they held before; answers the body it was refused with.
 */
export async function refusedWritingNothing(tenant, attempt, code) {
    const before = await whatIsKept(tenant);
    const error = await attempt.then(
        () => assert.fail(`not refused, expected ${code}`),
        (refusal) => refusal,
    );
    assert.equal(error.response?.code, code, String(error));
    assert.deepEqual(await whatIsKept(tenant), before);
    assert.deepEqual(tenant.calls.audited, []);
    return error.response;
}

/** The reason the end at `ENDED` put the tenant in, as kept. */
export const firstEndedReasonOf = (tenant) =>
    reasonsOf(tenant).find(
        (reason) => reason.kind === 'ended' && reason.since.getTime() === ENDED.getTime(),
    );

/**
 * Ends the subscription the tenant came back on with `contractId` on 31 March
 * 2027, records that end, and runs the deletion on its deletion day: what the
 * run reports.
 */
export async function deletedAfterASecondEnd(tenant, contractId) {
    const secondEnd = new Date('2027-03-31T22:00:00.000Z');
    Object.assign(tenant.subscription.row, {
        canceledAt: new Date('2027-02-10T09:00:00.000Z'),
        canceledEffectiveAt: secondEnd,
    });
    await tenant.contracts.terminate(contractId, {
        tenantId: TENANT,
        effectiveUntil: secondEnd,
        status: 'terminated',
    });
    await tenant.subscriptionEnds.recordEnded(secondEnd);
    return tenant.run.service.deleteDue(new Date('2027-05-01T00:00:00.000Z'));
}

/** A barrier the tenant's deletion run waits at once it has the reason locked, before it begins. */
export function aDeletionHeldAtItsBeginning(tenant) {
    const held = aBarrier();
    const begin = tenant.records.begin.bind(tenant.records);
    tenant.records.begin = async (record, tx) => {
        await held.pass();
        return begin(record, tx);
    };
    return held;
}

/** A barrier a return waits at once it has the reason locked, before it starts the subscription again. */
export function aReturnHeldAtItsWrite(tenant) {
    const held = aBarrier();
    const startAgain = tenant.subscription.startAgain.bind(tenant.subscription);
    tenant.subscription.startAgain = async (tenantId, input, tx) => {
        await held.pass();
        return startAgain(tenantId, input, tx);
    };
    return held;
}

/**
 * A barrier the first return waits at once it found no contract of the tenant
 * running, the last thing it asks before it writes; a return after it passes.
 */
export function aReturnHeldAfterItsChecks(tenant) {
    const held = aBarrier();
    const runningFrom = tenant.contractService.runningFrom.bind(tenant.contractService);
    // Asked once while it is decided, and once more as the last of the checks.
    let asked = 0;
    tenant.contractService.runningFrom = async (tenantId, at) => {
        const running = await runningFrom(tenantId, at);
        asked += 1;
        if (asked === 2) await held.pass();
        return running;
    };
    return held;
}

/** Has `conclude` run to its end just before the tenant's contracts are first asked for. */
export function concludedBeforeTheContractsAreRead(tenant, conclude) {
    const runningFrom = tenant.contractService.runningFrom.bind(tenant.contractService);
    tenant.contractService.runningFrom = async (tenantId, at) => {
        tenant.contractService.runningFrom = runningFrom;
        await conclude();
        return runningFrom(tenantId, at);
    };
}

/**
 * A point a test holds a call at: `pass` is awaited by the call, `arrived`
 * resolves once it is there, and `open` lets it go on.
 */
export function aBarrier() {
    let open;
    const opened = new Promise((resolve) => {
        open = resolve;
    });
    let arrive;
    const arrived = new Promise((resolve) => {
        arrive = resolve;
    });
    return {
        open,
        arrived,
        async pass() {
            arrive();
            await opened;
        },
    };
}

/**
 * Resolves once `call` waits for a lock of `holds`, or has come to an end
 * without waiting for one; rejects after a thousand turns of neither, so that
 * a race that never meets fails rather than hangs.
 */
export async function untilItWaitsOrEnds(holds, call) {
    let ended = false;
    const end = () => {
        ended = true;
    };
    call.then(end, end);
    for (let turn = 0; turn < 1000; turn++) {
        if (holds.waiting > 0 || ended) return;
        await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('The call neither waited for the lock nor came to an end.');
}

/** A request of the tenant's user in `role`, as the session names them. */
export const requestOf = (role = 'TENANT_ADMIN', method = 'POST') => ({
    method,
    headers: {},
    user: { id: 'user-weber', email: 'anna@fahrschule-weber.example', tenantId: TENANT, role },
});

/** The route, over the tenant's stores, with the installation's zone. */
export const routeOf = (tenant) =>
    new TenantSubscriptionReturnController(
        tenant.service,
        ZONE,
        null,
        null,
        null,
        null,
        tenant.access,
    );
