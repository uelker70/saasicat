// A tenant whose contract is composed twice around one change: before anything
// of the change is written, and by the freeze once it is made. The freeze, the
// contract service, the entitlements, the account, the discounts and what ends
// the add-ons are the platform's own; the source of the freeze reads the
// subscription as it stands, the way the example application's does, and the
// stores are kept in memory.
//
// Paid by the month since November 2026, which is charged; 16 November or
// 1 December is when the changes happen.

import { columnsOfPeriodOpened } from '@saasicat/core';

import {
    AnnouncedMoveService,
    BookingLock,
    CoveredAddOnEndService,
    SubscriptionContractFreezeService,
    TaxTreatments,
    givenPlanCatalogSource,
    initialPeriodWindow,
    resolveBundlePriceNet,
} from '../../dist/billing/index.js';
import { EntitlementService } from '../../dist/entitlement/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import { reductionsOver } from './a-contract-written-again.js';
import { anAccount, freezeBoundLater, line, utc } from './charge-journal.js';
import {
    ADD_ONS,
    addOn,
    bookingStore,
    noticeStoreOver,
    pricedLine,
    transactionsOver,
} from './covered-add-ons.js';
import { discountsOverAccount } from './discounts-as-charged.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { SUBSCRIBER_CATALOG, subscribersFor } from './subscribers.js';
import { TAX_SETTINGS, TEST_TAX_ADAPTER } from './tax-adapter.js';

export const NOVEMBER = utc('2026-11-01');
export const CHANGE = utc('2026-11-16');
export const DECEMBER = utc('2026-12-01');
export const JANUARY = utc('2027-01-01');

const SOLD_FROM = '2026-01-01T00:00:00.000Z';
const MONTHS_PAID_A_YEAR = 10;
const plan = (id, name, monthlyNet, features, users) => ({
    id,
    name,
    tagline: `${name}, by the month or the year`,
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * MONTHS_PAID_A_YEAR,
    quotas: { users },
    features,
});
const HELD_BY_BUSINESS = ['BASIC', 'EXPORT', 'DMS', 'CALENDAR', 'AUDIT'];
const versionRow = (id, of, { version = 1, ...window } = {}) => ({
    ...boundPlanVersion(of, id),
    version,
    publishedAt: SOLD_FROM,
    supersededAt: null,
    validFrom: SOLD_FROM,
    validUntil: null,
    endsAt: null,
    ...window,
});
/**
 * The versions of STANDARD and BUSINESS. Version 3 of STANDARD is on sale,
 * dearer than version 1 and with a feature and two users more; version 2 is
 * the cheaper one offered to those on version 1, and holds DMS. The fourth
 * ended before December. The fifth costs what version 3 does and holds DMS.
 * The sixth is version 3 at 55.
 * ECO is the plan below STANDARD.
 */
const PLAN_VERSIONS = Object.fromEntries(
    [
        versionRow('pv-standard', plan('STANDARD', 'Standard', 49, ['BASIC', 'EXPORT'], 5)),
        versionRow(
            'pv-standard-2',
            plan('STANDARD', 'Standard', 47, ['BASIC', 'EXPORT', 'DMS'], 6),
            { version: 2 },
        ),
        versionRow(
            'pv-standard-3',
            plan('STANDARD', 'Standard', 52, ['BASIC', 'EXPORT', 'NEW'], 7),
            { version: 3 },
        ),
        versionRow(
            'pv-standard-5',
            plan('STANDARD', 'Standard', 52, ['BASIC', 'EXPORT', 'DMS'], 7),
            { version: 5 },
        ),
        versionRow(
            'pv-standard-6',
            plan('STANDARD', 'Standard', 55, ['BASIC', 'EXPORT', 'NEW'], 7),
            { version: 6 },
        ),
        versionRow('pv-standard-ended', plan('STANDARD', 'Standard', 44, ['BASIC'], 4), {
            version: 4,
            endsAt: '2026-11-20T00:00:00.000Z',
        }),
        versionRow('pv-business', plan('BUSINESS', 'Business', 99, HELD_BY_BUSINESS, 50)),
        versionRow(
            'pv-business-2',
            plan('BUSINESS', 'Business', 94, [...HELD_BY_BUSINESS, 'NEW'], 50),
            { version: 2 },
        ),
        versionRow('pv-eco', plan('ECO', 'Eco', 29, ['BASIC'], 3)),
    ].map((version) => [version.id, version]),
);
export const ON_SALE = { ECO: 'pv-eco', STANDARD: 'pv-standard-3', BUSINESS: 'pv-business' };
const CATALOG = {
    ...SUBSCRIBER_CATALOG,
    plans: [
        plan('ECO', 'Eco', 29, ['BASIC'], 3),
        plan('STANDARD', 'Standard', 52, ['BASIC', 'EXPORT', 'NEW'], 7),
        plan('BUSINESS', 'Business', 99, HELD_BY_BUSINESS, 50),
    ],
};

/** 5 a month or 50 a year beside STANDARD, 3 or 30 beside BUSINESS, with ten gigabytes. */
export const WAREHOUSE = addOn('bv-warehouse', 'Warehouse', ['WAREHOUSE'], 5, {
    quotas: { gb: 10 },
    yearlyNet: '50.00',
    pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '3.00', yearlyNet: '30.00' }],
});
/** 12 a month beside either plan, with a feature neither brings. */
export const SIGNING = addOn('bv-signing', 'Signing', ['SIGN'], 12);
/** The version Storage is replaced by: 8 a month instead of 5. */
export const STORAGE_2 = addOn('bv-storage-2', 'Storage', [], 8, {
    bundleId: 'b-bv-storage',
    version: 2,
    quotas: { storageGb: 60 },
});
export const addOnVersion = (id, alsoSold = []) =>
    [WAREHOUSE, SIGNING, STORAGE_2, ...Object.values(ADD_ONS), ...alsoSold].find(
        (version) => version.id === id,
    ) ?? null;

/** A subscriber abroad whose number is validated: the adapter decides the reverse charge. */
const IN_AUSTRIA = {
    legalName: 'Kundin GmbH',
    addressLine1: 'Hauptplatz 1',
    postalCode: '1010',
    city: 'Wien',
    country: 'AT',
    business: true,
    vatId: 'ATU12345678',
};

/**
 * The contract service over the account's contracts, its rates decided by a tax
 * adapter with `taxAdapter`, and the store its subscribers are kept in. With
 * `terms`, a contract records what the file names: those and `agreedNotice`.
 */
async function contractServiceOver(
    account,
    transactions,
    { taxAdapter, terms, agreedNotice, timeZone },
) {
    if (!taxAdapter) {
        const { service, repository } = await subscribersFor(['t1'], CATALOG);
        const file = terms && {
            timeZone,
            terms,
            tenantBilling: { cancellationNoticeDays: agreedNotice },
        };
        return {
            contracts: new SubscriptionContractService(
                account.contracts,
                service,
                transactions,
                null,
                file ?? null,
            ),
            subscribers: repository,
            subscriberService: service,
        };
    }
    const settings = { ...CATALOG, ...TAX_SETTINGS, timeZone: 'UTC' };
    const { service, repository } = await subscribersFor([], settings);
    const { id } = await service.createForTenant('t1', IN_AUSTRIA);
    await repository.recordVatIdCheck(id, {
        vatId: IN_AUSTRIA.vatId,
        checkedAt: NOVEMBER,
        valid: true,
        service: 'VIES',
        confirmation: { requestIdentifier: 'R1' },
    });
    const taxes = new TaxTreatments(settings, TEST_TAX_ADAPTER);
    return {
        contracts: new SubscriptionContractService(account.contracts, service, transactions, taxes),
        subscribers: repository,
        subscriberService: service,
    };
}

/** The subscription as the entitlements read it. */
const entitledTo = ({ subscription }) => {
    const version = PLAN_VERSIONS[subscription.planVersion.id];
    return {
        ...subscription,
        tenantId: 't1',
        customLimits: subscription.customLimits ?? null,
        planVersionId: version.id,
        planVersion: version,
        billingWindow: {
            billingCycle: subscription.billingCycle,
            currentPeriodStart: subscription.currentPeriodStart,
            currentPeriodEnd: subscription.currentPeriodEnd,
        },
    };
};

/** The add-ons as a source of the freeze prices them, by `priceOf`: beside the plan the subscription has as it asks. */
const sourceOver = (account, bookings, { alsoSold, priceOf }) => ({
    findBoundPlanVersion: async () => PLAN_VERSIONS[account.subscription.planVersion.id],
    async loadBookedBundles(_tenantId, cycle) {
        const running = await bookings.listActiveBySubscription('sub-1');
        return {
            bundleVersionIds: running.map((booking) => booking.bundleVersionId),
            lineItems: running.map((booking) => {
                const version = addOnVersion(booking.bundleVersionId, alsoSold);
                const rhythm = booking.billingCycle ?? cycle.toUpperCase();
                return {
                    ...pricedLine(version, rhythm.toLowerCase()),
                    priceNet: priceOf(version, account.subscription.plan, rhythm),
                    minimumTermUntil: booking.minimumTermEndsAt,
                    quotaEffectsSnapshot: version.quotas,
                };
            }),
        };
    },
});

/**
 * That tenant, on `planVersionId` with `addOns` booked, its contract concluded
 * with `lines` beside them. `keepsAnAccount: false` is an installation without
 * a journal, `keepsRecords: false` one that keeps no notices, and `charged:
 * false` a journal nothing was written to yet. `redeemed` is a promo code no
 * contract records, and `unnamed` are add-ons booked whose contract could not
 * be written; `unreadable` is an add-on whose version the store cannot read.
 * `onSale` names the version of each plan on sale. `alsoSold` are add-on
 * versions beside those of this file, and `sourcePriceOf` is how the source of
 * the freeze prices one, by the version's own prices unless named.
 * It started at `startedAt` in the rhythm `cycle`, its add-ons by the month,
 * and `heals: true` has the account write a contract that is missing, as it
 * does where the platform composes both.
 * `readsBookings: false` leaves the freeze without the bookings, which the
 * entitlements and the source still read. `saysWhatIsBound: false` is a
 * subscription record that does not say which version is bound, as the freeze
 * reads it after a change. `scheduledChangesAreMade: false` is an installation
 * without the run that makes scheduled changes, `versionsAreRetired: false` one
 * without the run that makes a retirement's moves. `timeZone` is the zone of the
 * installation, and `noticeDays` the notice its contract agreed. `discovery`
 * is what the code says of its features, none unless named; `plannedOnly` names
 * those the catalogue marks as without code, and `withdrawals` the features the
 * operator has withdrawn. `underAContract: false` is a subscription that has
 * none and never had one.
 */
export async function aTenantAboutToChange(
    t,
    {
        planVersionId = 'pv-standard',
        startedAt = NOVEMBER,
        cycle = 'MONTHLY',
        heals = false,
        addOns = [],
        unnamed = [],
        subscription = {},
        lines = [],
        keepsAnAccount = true,
        keepsRecords = true,
        charged = true,
        redeemed = null,
        readsBookings = true,
        taxAdapter = false,
        onSale = ON_SALE,
        alsoSold = [],
        sourcePriceOf = resolveBundlePriceNet,
        unreadable = null,
        saysWhatIsBound = true,
        scheduledChangesAreMade = true,
        versionsAreRetired = true,
        timeZone = 'UTC',
        terms,
        agreedNotice,
        noticeDays,
        discovery = null,
        plannedOnly = [],
        withdrawals = [],
        underAContract = true,
        prepare = () => {},
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: startedAt.getTime() });
    const { planId, monthlyNet, yearlyNet, features } = PLAN_VERSIONS[planVersionId];
    const window = initialPeriodWindow(startedAt, cycle, 'UTC');
    const month = initialPeriodWindow(startedAt, 'MONTHLY', 'UTC');
    // The freeze and the reductions are composed over the account they heal, and
    // what a retirement's move had announced is read from the same stores.
    const healing = {};
    const announced = {};
    const account = anAccount({
        subscription: {
            plan: planId,
            planVersion: { id: planVersionId, planId },
            billingCycle: cycle,
            startedAt,
            ...columnsOfPeriodOpened(window.start, window.end, 'UTC'),
            ...subscription,
        },
        freeze: heals ? freezeBoundLater(() => healing.freeze) : null,
        lock: {
            decideUntilItHolds: (...given) => healing.lock.decideUntilItHolds(...given),
        },
        reductions: heals
            ? { recordReductions: (...given) => healing.reductions.recordReductions(...given) }
            : null,
        scheduledChangesAreMade,
        versionsAreRetired,
        announcedMoves: {
            pricesOf: (...given) => announced.moves.pricesOf(...given),
            endedBy: (...given) => announced.moves.endedBy(...given),
        },
        timeZone,
    });
    for (const version of [...addOns, ...unnamed]) {
        account.book({
            bundleVersionId: version.id,
            startedAt,
            currentPeriodStart: month.start,
            currentPeriodEnd: month.end,
            createdAt: startedAt,
        });
    }
    const concludes = underAContract ? account.contract : async () => null;
    await concludes({
        effectiveFrom: startedAt,
        until: account.subscription.canceledEffectiveAt,
        noticeDays,
        lineItems: [
            line('plan', planId, Number(cycle === 'YEARLY' ? yearlyNet : monthlyNet), {
                sourceVersionId: planVersionId,
                billingCycle: cycle.toLowerCase(),
                featuresSnapshot: features,
            }),
            ...addOns.map((version) =>
                line(
                    'bundle',
                    version.bundleKey,
                    resolveBundlePriceNet(version, planId, 'MONTHLY'),
                    {
                        sourceVersionId: version.id,
                        featuresSnapshot: version.features,
                    },
                ),
            ),
            ...lines,
        ],
    });
    if (charged) await account.charge(startedAt);
    prepare(account);

    const transactions = transactionsOver(account);
    const bookings = bookingStore(account);
    const bundles = {
        findVersionById: async (id) => (id === unreadable?.id ? null : addOnVersion(id, alsoSold)),
    };
    const recorded = noticeStoreOver(account);
    const notices = keepsRecords ? recorded : null;
    const gone = new Set();
    const plans = {
        findVersionById: async (id) => (gone.has(id) ? null : (PLAN_VERSIONS[id] ?? null)),
        findActivePlanVersion: async (planKey) => PLAN_VERSIONS[onSale[planKey]] ?? null,
    };
    const catalogs = givenPlanCatalogSource({
        ...CATALOG,
        features: plannedOnly.map((key) => ({ key, name: key, plannedOnly: true })),
    });
    const reads = async () => entitledTo(account);
    const subscriptionRows = { findByTenantId: reads, findByTenantIdLocked: reads };
    const entitlements = new EntitlementService(
        catalogs,
        subscriptionRows,
        { findActive: async (planKey) => PLAN_VERSIONS[onSale[planKey]] },
        transactions,
        null,
        bookings,
        bundles,
        account.contracts,
        discovery,
        { list: async () => withdrawals },
        { timeZone },
    );
    announced.moves = new AnnouncedMoveService(
        { findForTenant: async () => ({ ...account.subscription }) },
        notices,
        bookings,
        bundles,
        catalogs,
        entitlements,
        { timeZone },
    );
    const { contracts, subscribers, subscriberService } = await contractServiceOver(
        account,
        transactions,
        { taxAdapter, terms, agreedNotice, timeZone },
    );
    const ledger = keepsAnAccount ? account.ledger : null;
    const promo = { redeemed };
    const reductions = await reductionsOver(account, ledger);
    const lock = new BookingLock(
        transactions,
        subscriptionRows,
        bookings,
        entitlements,
        account.contracts,
    );
    const freeze = new SubscriptionContractFreezeService(
        catalogs,
        entitlements,
        contracts,
        sourceOver(account, bookings, { alsoSold, priceOf: sourcePriceOf }),
        discountsOverAccount(contracts, account, ledger),
        undefined,
        { findForTenant: async () => ({ ...account.subscription }) },
        {
            redeemedCodeFor: async () => promo.redeemed,
            redeemedAt: async () => promo.redeemed?.redeemedAt ?? null,
        },
        reductions,
        plans,
        notices,
        readsBookings ? bookings : null,
        lock,
        bundles,
        {
            ...subscriptionRows,
            findByTenantIdLocked: async () => {
                const { planVersionId, ...record } = await reads();
                return saysWhatIsBound ? { ...record, planVersionId } : record;
            },
        },
    );
    Object.assign(healing, { freeze, lock, reductions });

    const tenant = {
        account,
        contracts,
        freeze,
        reductions,
        transactions,
        /** What the services of a change are composed over, beside the freeze. */
        platform: {
            catalogs,
            entitlements,
            bookings,
            bundles,
            notices,
            plans,
            subscribers,
            subscriberService,
            announcedMoves: announced.moves,
        },
        /** The version of `planKey` on sale, as a change that names none binds it. */
        onSale: (planKey) => onSale[planKey],
        /** Redeems `code` for the subscription, as another request does. */
        redeems: (code) => {
            promo.redeemed = code;
        },
        /** From now on, the plan repository finds no version `id`. */
        losesTheVersion: (id) => gone.add(id),
        at: (moment) => t.mock.timers.setTime(moment.getTime()),
        /** The add-ons a change ends, as its preview names them. */
        ending: (addOns, coveredBy) =>
            addOns.map((version) => ({
                subscriptionBundleId: account.bookings.find(
                    (one) => one.bundleVersionId === version.id && one.canceledEffectiveAt === null,
                ).id,
                bundleName: version.label,
                coveredBy,
            })),
        /** The contract composed with nothing of `change` written, and the one it replaces. */
        ahead: (change) =>
            freeze.composeForAChange(
                't1',
                {
                    plan: change.plan,
                    planVersionId: change.names ?? null,
                    boundAt: change.effectiveFrom,
                    addOnsEnding: change.ends,
                    addOnsEndAt: endsAddOnsAt(change),
                    addOnsLeftOut: [],
                    addOnMoved: change.moves ?? null,
                    terms: change.terms ?? null,
                    onlyAsSuccessor: change.isMadeByARun ?? false,
                },
                intendedBy(change),
            ),
        /**
         * Writes `change` as the stores do: the plan, its window, the booking it
         * moves and the ends with their records; then `beside(tx)`, on the same
         * transaction.
         */
        async make(change, beside = async () => {}) {
            await transactions.run(async (tx) => {
                Object.assign(account.subscription, {
                    plan: change.plan,
                    planVersion: { id: change.binds, planId: change.plan },
                    billingCycle: change.cycle,
                    ...columnsOfPeriodOpened(change.effectiveFrom, change.opens ?? null, 'UTC'),
                });
                if (change.moves) {
                    const { subscriptionBundleId, to } = change.moves;
                    const moved = account.bookings.find((one) => one.id === subscriptionBundleId);
                    moved.bundleVersionId = to;
                }
                await new CoveredAddOnEndService(bookings, notices).end(
                    {
                        tenantId: 't1',
                        subscriptionId: 'sub-1',
                        addOns: change.ends,
                        at: endsAddOnsAt(change),
                        by: { kind: 'plan-change', planKey: change.plan },
                        recorded: true,
                    },
                    tx,
                );
                await beside(tx);
            });
        },
        /** The contract of `change` in the store, composed before the change and written with it. */
        async madeWithItsContract(change) {
            const composed = await tenant.ahead(change);
            await tenant.make(change, async (tx) => {
                const isWritten = await freeze.writeOfAChange(composed, tx, change.agreed);
                if (!isWritten) throw new Error('what the contract was composed from moved');
            });
            return account.contracts.findActiveByTenantId('t1', change.effectiveFrom);
        },
        /** The contract of `change` in the store, written by the freeze once the change was made. */
        async madeBeforeItsContract(change) {
            await tenant.make(change);
            const { effectiveFrom, cycle, endsAt } = intendedBy(change);
            await freeze.freezeOnPlanChange(
                't1',
                change.plan,
                cycle,
                effectiveFrom,
                endsAt,
                change.isMadeByARun
                    ? {
                          ...change.terms,
                          // A retirement's move keeps what was agreed on its own.
                          ...(typeof change.agreed === 'object' && { agreed: change.agreed }),
                          endsAddOns: change.ends.map((one) => one.subscriptionBundleId),
                          onlyAsSuccessor: true,
                      }
                    : change.terms,
            );
            return account.contracts.findActiveByTenantId('t1', effectiveFrom);
        },
        /** What the freeze writes once `change` is made, and the contract it takes the place of. */
        async written(change) {
            const { effectiveFrom, cycle, endsAt } = intendedBy(change);
            const write = t.mock.method(contracts, 'writeSuccessor');
            await freeze.freezeOnPlanChange('t1', change.plan, cycle, effectiveFrom, endsAt);
            const [previous, next] = write.mock.calls.at(-1).arguments;
            write.mock.restore();
            return { previous, next };
        },
        /** What the freeze would write for the subscription as it stands, or the refusal. */
        asItStands: (change) => {
            const { effectiveFrom, cycle, endsAt } = intendedBy(change);
            return freeze.composeOnPlanChange('t1', change.plan, cycle, effectiveFrom, endsAt);
        },
    };
    return tenant;
}

/** When the add-ons of a change end: as it takes effect, unless it is made after that. */
const endsAddOnsAt = ({ endsAddOnsAt: at, effectiveFrom }) => at ?? effectiveFrom;
export const intendedBy = ({ effectiveFrom, cycle, endsAt }) => ({ effectiveFrom, cycle, endsAt });
