// A trial that ran out on 16 November 2026, on STANDARD at 49 a month, and the
// platform's own modules composed over it: `TrialConversionService` as an
// application is handed it, with the entitlements, the contract and the
// journal behind it. Only the stores are the test's, kept in memory; a
// transaction that throws takes back what it wrote to any of them.

import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    NO_SCHEDULED_CHANGE,
    cancellationStandsAsRead,
    columnsOfPeriodOpened,
} from '@saasicat/core';

import { AdminAuditService, RLS_BYPASS_PORT_TOKEN } from '../../dist/admin/index.js';
import {
    PlanCatalogModule,
    RetirementMoveService,
    TenantBillingModule,
    TrialConversionService,
} from '../../dist/billing/index.js';
import { PLAN_REPOSITORY_TOKEN } from '../../dist/catalog/index.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../../dist/discovery/index.js';
import { ENTITLEMENT_SERVICE_TOKEN, EntitlementModule } from '../../dist/entitlement/index.js';
import { PromoCodesService } from '../../dist/promo/index.js';

import { transactionsWithContracts } from './a-contract-ahead.js';
import { PARTIES, anAccount, line, utc } from './charge-journal.js';
import { fakeSubscriberRepo } from './conclusion.js';
import { addOnLine, bookingStore, noticeStoreOver, versionOf } from './covered-add-ons.js';
import { discoveryWhere } from './features-of-the-code.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { TAX_SETTINGS } from './tax-adapter.js';

export const TRIAL_ENDED = utc('2026-11-16');
export const NEXT_MONTH = utc('2026-12-16');
export const NEXT_YEAR = utc('2027-11-16');

const HOUR = 3_600_000;
const SECOND = 1_000;
export const hoursAfter = (at, hours) => new Date(at.getTime() + hours * HOUR);
export const secondsAfter = (at, seconds) => new Date(at.getTime() + seconds * SECOND);
export const AN_HOUR_LATE = hoursAfter(TRIAL_ENDED, 1);

const MONTHS_PAID_A_YEAR = 10;
const sold = (id, key, name, features, monthlyNet, extra = {}) => ({
    id,
    key,
    name,
    features,
    monthlyNet,
    yearlyNet: monthlyNet * MONTHS_PAID_A_YEAR,
    ...extra,
});

/** The plan versions sold: BUSINESS holds the document store DMS brings. */
export const PLANS = {
    basic: sold('pv-basic', 'BASIC', 'Basic', [], 19),
    standard: sold('pv-standard', 'STANDARD', 'Standard', ['DASH'], 49),
    business: sold('pv-business', 'BUSINESS', 'Business', ['DASH', 'DMS'], 89),
    // By the month only.
    monthly: sold('pv-monthly', 'MONTHLY_ONLY', 'Monthly', ['DASH'], 29, { yearlyNet: null }),
};
const planOf = (key) => Object.values(PLANS).find((plan) => plan.key === key);
const planOnVersion = (id) => Object.values(PLANS).find((plan) => plan.id === id);
export const catalogPlan = ({ key, name, features, monthlyNet, yearlyNet }) => ({
    id: key,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet,
    quotas: {},
    features,
});
const versionRow = (plan) => plan && boundPlanVersion(catalogPlan(plan), plan.id);

/** What a subscription bound to `plan` reads of its version. */
const bindingTo = (plan) => ({
    id: plan.id,
    planId: plan.key,
    features: plan.features,
    quotas: {},
});

/** The row of a trial on `plan`, as the usage port answers it. */
export function trialOn(plan = PLANS.standard, overrides = {}) {
    return {
        id: 'sub-1',
        plan: plan.key,
        planVersion: bindingTo(plan),
        billingCycle: 'MONTHLY',
        status: 'TRIAL',
        isPilot: false,
        trialEndsAt: TRIAL_ENDED,
        startedAt: null,
        currentPeriodStart: null,
        currentPeriodEnd: null,
        billingAnchorDay: null,
        billingTimeZone: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        pendingChangeVersionId: null,
        pendingAgreement: null,
        customLimits: null,
        ...overrides,
    };
}

export const agreedAt = (at) => ({
    termsVersion: '1',
    cancellationNoticeDays: 14,
    agreedAt: at,
});

/** The columns of a change to `plan` scheduled for the trial's end. */
export const scheduled = (plan, overrides = {}) => ({
    pendingPlan: plan.key,
    pendingBillingCycle: 'MONTHLY',
    pendingEffectiveAt: TRIAL_ENDED,
    pendingChangeVersionId: plan.id,
    pendingAgreement: agreedAt(utc('2026-11-05')),
    ...overrides,
});

export function planLine(plan, cycle = 'MONTHLY') {
    const yearly = cycle === 'YEARLY';
    return line('plan', plan.key, yearly ? plan.yearlyNet : plan.monthlyNet, {
        sourceVersionId: plan.id,
        titleSnapshot: plan.name,
        billingCycle: yearly ? 'yearly' : 'monthly',
        featuresSnapshot: plan.features,
    });
}

/** A contract of the tenant, agreed to on 10 November and in force from the trial's end. */
export function contractOn(plan, overrides = {}) {
    const { cycle = 'MONTHLY', addOns = [], lines = [], ...columns } = overrides;
    const billingCycle = cycle === 'YEARLY' ? 'yearly' : 'monthly';
    return {
        tenantId: 't1',
        parties: PARTIES,
        status: 'active',
        effectiveFrom: TRIAL_ENDED,
        effectiveUntil: null,
        ...agreedAt(utc('2026-11-10')),
        originalOfferId: 'offer-1',
        originalPlanVersionId: plan.id,
        originalBundleVersionIds: addOns.map((one) => one.id),
        entitlementSnapshot: null,
        priceSnapshot: {
            currency: 'EUR',
            billingCycle,
            subtotalNet: 0,
            discountNet: 0,
            totalNet: 0,
            vatRate: 19,
            totalGross: 0,
        },
        lineItems: [planLine(plan, cycle), ...addOns.map((one) => addOnLine(one)), ...lines],
        ...columns,
    };
}

/** A booking of `version` made on 12 November, in the trial, and so without a period. */
export function booked(version, overrides = {}) {
    return {
        id: `booking-${version.id}`,
        subscriptionId: 'sub-1',
        bundleVersionId: version.id,
        startedAt: utc('2026-11-12'),
        minimumTermEndsAt: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        billingCycle: 'MONTHLY',
        currentPeriodStart: null,
        currentPeriodEnd: null,
        pendingBundleVersionId: null,
        pendingVersionEffectiveAt: null,
        pendingAgreement: null,
        agreement: agreedAt(utc('2026-11-12')),
        ...overrides,
    };
}

/**
 * The write that converts a trial, claimed as the adapters claim it: only a
 * trial that is uncancelled and bound to the version the call read.
 */
function convertingPort(account, bindsPlanVersion) {
    return {
        bindsPlanVersion,
        async convertTrial(_tenantId, input) {
            const row = account.subscription;
            const converted =
                row.status === 'TRIAL' &&
                row.trialEndsAt?.getTime() === input.trialEndsAt.getTime() &&
                cancellationStandsAsRead(row, { canceledAt: null, canceledEffectiveAt: null }) &&
                (!bindsPlanVersion || row.planVersion.id === input.expectedPlanVersionId);
            if (!converted) return { converted };
            Object.assign(row, {
                plan: input.planId,
                billingCycle: input.cycle,
                status: 'ACTIVE',
                ...(bindsPlanVersion && {
                    planVersion: bindingTo(planOnVersion(input.planVersionId)),
                }),
                ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
                ...NO_SCHEDULED_CHANGE,
            });
            return { converted };
        },
        /** Binds a retirement's replacement, which opens no window and keeps the change scheduled. */
        async changePlanImmediate(_tenantId, input) {
            const row = account.subscription;
            const claimed = row.planVersion.id === input.expectedPlanVersionId;
            if (claimed) {
                Object.assign(row, {
                    plan: input.planId,
                    planVersion: bindingTo(planOnVersion(input.quotedPlanVersionId)),
                });
            }
            return { claimed };
        },
    };
}

/** Tells the trial of `account` that its version is retired for `replacement` from its end on. */
function toldOfTheReplacement(account, replacement) {
    const { id: subscriptionId, planVersion } = account.subscription;
    const named = ({ id, key, features, monthlyNet, yearlyNet }) => ({
        planKey: key,
        planVersionId: id,
        version: 1,
        features,
        quotas: {},
        monthlyNet,
        yearlyNet,
        validUntil: null,
        endsAt: null,
    });
    const kind = 'version-retired';
    account.told.push({
        tenantId: 't1',
        subscriptionId,
        kind,
        subject: planVersion.id,
        delivery: { recipients: ['anna@kundin.example'], channel: 'email' },
        content: {
            kind,
            tenantId: 't1',
            subscriptionId,
            retirementId: 'ret-1',
            changes: [],
            retired: named(planOnVersion(planVersion.id)),
            replacement: named(replacement),
            billingCycle: account.subscription.billingCycle,
            effectiveAt: TRIAL_ENDED.toISOString(),
            lastDayToCancel: '2026-11-15',
        },
    });
}

const day = (at) => at.toISOString().slice(0, 'YYYY-MM-DD'.length);

/**
 * The tenant's trial, and the application's service over it. `subscription` is
 * the row, or null for a tenant without one; `contracts` and `bookings` what
 * the stores hold; `versions` add-on versions beside `ADD_ONS`. `keeps` leaves
 * out what an installation does not wire: `contracts` (false for no contracts,
 * `'read'` for contracts it writes itself), `journal`, `bookings` (false for no bookings,
 * `'granted'` for bookings the entitlements read and the billing does not).
 * `sourceLines` is what the application's own source says is booked. `code` is
 * a promo code redeemed in the trial, `customer` details of the subscriber, or
 * null for a tenant without one, `taxAdapter` who decides the tax. `ports`
 * replaces methods of the write port and `store` those of the booking store;
 * `boundVersion` is what the application's source answers as the version bound.
 * `continuesOn` is the plan the tenant was told replaces theirs, retired from
 * the trial's end on, which the run of the moves then makes (`runsTheMoves`).
 * `retired` lists add-on versions the bookings were told are retired, and
 * `withdrawn` the features withdrawn from the trial's end on, by `id` and
 * `featureKey`. `replacing` names, for each feature the code says replaced
 * another, the one it replaced.
 */
export async function aTrial(
    t,
    {
        subscription = trialOn(),
        contracts = [],
        bookings = [],
        versions = [],
        withdrawn = [],
        keeps: { contracts: keepsContracts = true, journal = true, bookings: books = true } = {},
        sourceLines = [],
        code = null,
        customer = {},
        taxAdapter = null,
        timeZone = 'UTC',
        bindsPlanVersion = true,
        ports = {},
        store: storeOverrides = {},
        boundVersion = (id) => versionRow(planOnVersion(id)),
        continuesOn = null,
        retired = [],
        auditFails = false,
        replacing = {},
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: utc('2026-11-10').getTime() });
    const account = anAccount({ subscription: subscription ?? {} });
    for (const contract of contracts) await account.contracts.create(contract);
    account.bookings.push(...bookings.map((booking) => ({ ...booking })));
    for (const withdrawal of withdrawn) {
        account.toldOfWithdrawal({
            effectiveFrom: TRIAL_ENDED,
            liftedFrom: null,
            liftedAt: null,
            ...withdrawal,
        });
    }
    if (continuesOn) toldOfTheReplacement(account, continuesOn);
    const store = Object.assign(bookingStore(account), storeOverrides);
    const allVersions = new Map(versions.map((version) => [version.id, version]));
    const bundles = {
        findVersionById: async (id) => allVersions.get(id) ?? versionOf(id),
    };
    const rowOf = async (tenantId) =>
        subscription && tenantId === 't1' ? { ...account.subscription, tenantId } : null;
    const notices = continuesOn ? noticeStoreOver(account) : account.notices;
    const boundTo = async (id) =>
        account.subscription.planVersion?.id === id
            ? [{ tenantId: 't1', subscription: await rowOf('t1') }]
            : [];

    const writes = { ...convertingPort(account, bindsPlanVersion), ...ports };
    const seen = { audited: [], bypassed: 0, meanwhile: [] };
    const over = transactionsWithContracts(account);
    // What another request commits after the call has read and before it holds
    // the subscription: one of `seen.meanwhile` before each transaction.
    const transactions = {
        async run(work) {
            await seen.meanwhile.shift()?.();
            return over.run(work);
        },
    };
    const customers = fakeSubscriberRepo(customer ? ['t1'] : []);
    customers.findCurrentVatIdCheck = async () => null;
    if (customer) Object.assign(customers.rows[0], customer);

    const catalog = {
        currency: 'EUR',
        issuer: TAX_SETTINGS.issuer,
        ...(taxAdapter ? { tax: TAX_SETTINGS.tax } : { vatRate: 19 }),
        schemaVersion: 1,
        app: { name: 'Test App' },
        timeZone,
        tenantBilling: {
            cancellationNoticeDays: { monthly: 14, yearly: 90 },
            selfServiceBlockedPlans: { asTarget: [], asSource: [] },
        },
        plans: Object.values(PLANS).map(catalogPlan),
    };
    const application = [
        {
            provide: PLAN_REPOSITORY_TOKEN,
            useValue: {
                findVersionById: async (id) => versionRow(planOnVersion(id)) ?? null,
                findActivePlanVersion: async (key) => versionRow(planOf(key)) ?? null,
            },
        },
        { provide: DISCOVERY_SNAPSHOT_TOKEN, useValue: discoveryWhere(replacing) },
        {
            provide: PromoCodesService,
            useValue: { redeemedCodeFor: async () => code, redeemedAt: async () => null },
        },
        {
            provide: AdminAuditService,
            useValue: {
                async log(entry) {
                    if (auditFails) throw new Error('the audit log is down');
                    seen.audited.push(entry);
                },
            },
        },
        {
            provide: RLS_BYPASS_PORT_TOKEN,
            useValue: {
                async runWithBypass(work) {
                    seen.bypassed += 1;
                    return work();
                },
            },
        },
        {
            provide: Symbol.for('saasicat/nest/AddOnsAhead'),
            useValue: { of: async () => retired },
        },
        {
            provide: Symbol.for('saasicat/nest/SubscriptionNoticeRepository'),
            useValue: notices,
        },
    ];
    const bookingPortsWhere = (reads) =>
        reads ? { subscriptionBundleRepository: store, bundleRepository: bundles } : {};
    const moduleRef = await Test.createTestingModule({
        imports: [
            PlanCatalogModule.forRootWithCatalog(catalog, {
                ...(taxAdapter && {
                    taxAdapter: { adapterName: taxAdapter.name, create: () => taxAdapter },
                }),
            }),
            {
                module: class ApplicationModule {},
                global: true,
                providers: application,
                exports: application.map(({ provide }) => provide),
            },
            EntitlementModule.forRoot({
                global: true,
                subscriptionRepository: { findByTenantId: rowOf, findByTenantIdLocked: rowOf },
                planVersionRepository: {
                    findActive: async (key) => versionRow(planOf(key)) ?? null,
                },
                transactionRunner: transactions,
                ...(keepsContracts && { subscriptionContractRepository: account.contracts }),
                ...bookingPortsWhere(books !== false),
            }),
            TenantBillingModule.forRoot({
                authGuards: [class Guard {}],
                subscriptionUsagePort: {
                    findForTenant: rowOf,
                    ...(continuesOn && { listBoundToVersion: boundTo }),
                },
                usageSnapshotPort: { snapshot: async () => ({}) },
                subscriptionWritePort: writes,
                ...bookingPortsWhere(books === true),
                ...(keepsContracts === 'read' && {
                    subscriptionContractRepository: account.contracts,
                }),
                ...(keepsContracts === true && {
                    contractFreeze: {
                        sourcePort: {
                            findBoundPlanVersion: async () =>
                                boundVersion(account.subscription.planVersion.id),
                            loadBookedBundles: async () => ({
                                lineItems: sourceLines,
                                bundleVersionIds: sourceLines.map((one) => one.sourceVersionId),
                            }),
                        },
                        subscriptionContractRepository: account.contracts,
                        subscriberRepository: customers,
                    },
                    ...(journal && { chargeJournal: { ledgerRepository: account.ledger } }),
                }),
                ...((withdrawn.length > 0 || continuesOn) && {
                    notices: { port: { notify: async () => null }, record: notices },
                    versionNotices: {
                        includeCron: false,
                        ...(withdrawn.length > 0 && {
                            featureWithdrawals: {
                                repository: { list: async () => account.withdrawals },
                                transactionRunner: transactions,
                            },
                        }),
                        ...(continuesOn && {
                            retirements: {
                                repository: { list: async () => [] },
                                transactionRunner: transactions,
                            },
                        }),
                    },
                }),
            }),
        ],
    }).compile();
    t.after(() => moduleRef.close());
    const service = moduleRef.get(TrialConversionService);

    const labelOf = (charge) => {
        if (charge.source === 'plan') return account.subscription.plan;
        if (charge.source === 'discount') return charge.sourceRef;
        const booking = account.bookings.find((one) => one.id === charge.sourceRef);
        return (allVersions.get(booking.bundleVersionId) ?? versionOf(booking.bundleVersionId))
            .label;
    };
    const all = () => account.contracts.list({ tenantId: 't1' });
    return {
        account,
        store,
        writes,
        /** What was audited, how often the frame was entered, and what others commit meanwhile. */
        seen,
        /** What the tenant may use, as the platform answers it. */
        limits: () =>
            moduleRef.get(ENTITLEMENT_SERVICE_TOKEN, { strict: false }).computeLimits('t1'),
        /** Converts the trial, an hour after it ended where `now` says nothing else. */
        async convert({ now = AN_HOUR_LATE, tenantId = 't1', ...options } = {}) {
            t.mock.timers.setTime(now.getTime());
            return service.convert(tenantId, options, now);
        },
        /** The run at `now` that moves a subscription whose version is retired by then. */
        async runsTheMoves(now) {
            t.mock.timers.setTime(now.getTime());
            return moduleRef.get(RetirementMoveService).moveDue(now);
        },
        /** Every contract of the tenant, in the order they were written. */
        contracts: async () => (await all()).sort((a, b) => a.id.localeCompare(b.id)),
        /** The contract `answer` names. */
        contractOf: async (answer) =>
            (await all()).find((one) => one.id === answer.contract.contractId),
        /**
         * The journal as `[what, from, until, net]`, days in UTC, the plan
         * first, a discount after what it reduces.
         */
        charged: () =>
            account.ledger.rows.map((charge) => [
                labelOf(charge),
                day(charge.periodStart),
                day(charge.periodEnd),
                charge.amountNet,
            ]),
        /** The days each booking is paid for, in the order they were opened. */
        periods: () =>
            store.writes
                .filter(([write]) => write === 'openFirstPeriod')
                .map(([, ...opened]) => opened),
        /** The plan's window. */
        window: () => [
            account.subscription.currentPeriodStart,
            account.subscription.currentPeriodEnd,
        ],
        /** Everything the stores hold, to compare before and after. */
        stored: async () =>
            structuredClone({
                subscription: account.subscription,
                bookings: account.bookings,
                contracts: await all(),
                charges: account.ledger.rows,
                told: account.told,
            }),
    };
}

/** How `converting` was refused, as its status and code, with the values it names. */
export async function refusalOf(converting) {
    try {
        await converting;
    } catch (error) {
        if (typeof error.getResponse !== 'function') throw error;
        const { code, params } = error.getResponse();
        return [error.getStatus(), code, params];
    }
    throw new Error('The trial was converted.');
}
