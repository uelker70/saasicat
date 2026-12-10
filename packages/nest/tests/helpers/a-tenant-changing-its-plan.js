// A tenant on STANDARD whose plan is changed, and the platform around it: the
// plan routes, the preview, the contract freeze, the account and the end of a
// booking are the platform's own; the stores are kept in memory
// (`helpers/charge-journal.js`). Shared by the tests of what a change of plan
// ends, and of what it waits for.

import {
    AddOnsBesideAChangeService,
    BookingLock,
    CoveredAddOnEndService,
    PlanChangePreviewService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { anAccount, line, utc } from './charge-journal.js';
import {
    ADD_ONS,
    addOnLine,
    bookingStore,
    contractFreezeOver,
    decidedWhile,
    endingStoreOver,
    entitlementsOf,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './covered-add-ons.js';
import { rowsUnder, runnerOf } from './row-locks.js';
import { subscriptionBundleRoutes } from './subscription-bundle-routes.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { tenantBillingRoutes } from './tenant-billing-routes.js';

export const NOVEMBER = utc('2026-11-01');
export const DECEMBER = utc('2026-12-01');
export const CHANGE = utc('2026-11-16');

const plan = (id, name, monthlyNet, yearlyNet, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet,
    quotas: {},
    features,
});
// In catalogue order, which ranks them: STANDARD, then STANDARD PLUS, then BUSINESS.
export const PLANS = {
    STANDARD: plan('STANDARD', 'Standard', 49, 490, []),
    STANDARD_PLUS: plan('STANDARD_PLUS', 'Standard Plus', 50, 500, ['DMS']),
    BUSINESS: plan('BUSINESS', 'Business', 99, 990, ['DMS', 'CALENDAR', 'AUDIT']),
};
export const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: Object.values(PLANS),
};
/** The plans as the freeze and the entitlements read them: each plan's own version. */
export const PLAN_WORLD = {
    catalog: CATALOG,
    boundVersionOf: (subscription) =>
        boundPlanVersion(PLANS[subscription.plan], subscription.planVersion?.id),
};

/**
 * A tenant on STANDARD in November with `addOns` booked and charged from the
 * 1st, and the platform around it at `now`. `journal: false` keeps no account;
 * `bookings: false` installs no booking module. `ends.readFails` and
 * `ends.recordFails` are the errors the bookings read and the record of the
 * ends throw where the add-ons are ended, as a store that is down does; the
 * preview still reads them. `subscribers` is the subscriber service the
 * preview states the tax from; none without. `meanwhile(account)` is what
 * the tenant does in another tab while a change is being decided
 * (`decidedWhile`), and `whileBooking(account)` what it does there while a
 * booking of the add-on route is. `locks` (`rowLocks`) is the lock on the subscription
 * row a change and a booking of another tab are written under, each holding
 * it as `change` or `booking`; without it, the lock excludes nobody.
 */
export async function aTenant(
    t,
    {
        addOns = [ADD_ONS.dms],
        subscription = {},
        now = CHANGE,
        store: storeOptions = {},
        freeze: freezeOptions = {},
        writes: writeOptions = {},
        ends = {},
        meanwhile = null,
        whileBooking = null,
        journal = true,
        bookings = true,
        charged = true,
        subscribers = null,
        locks = null,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    // The journal writes a contract a change left standing without one, through
    // the same freeze the route writes with.
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            ...subscription,
        },
        freeze: {
            freezeOnPlanChange: (...args) => freezeOfJournal.freeze.freezeOnPlanChange(...args),
            hasContractInForce: (...args) => freezeOfJournal.freeze.hasContractInForce(...args),
        },
    });
    if (charged) {
        await account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [
                line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                ...addOns.map(addOnLine),
            ],
        });
    }
    for (const version of addOns) {
        account.book({
            bundleVersionId: version.id,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            createdAt: NOVEMBER,
        });
    }
    if (charged) await account.charge(NOVEMBER);

    const store = bookingStore(account, storeOptions);
    const entitlements = entitlementsOf(account, PLAN_WORLD);
    const freeze = contractFreezeOver(account, store, entitlements, PLAN_WORLD, freezeOptions);
    freezeOfJournal.freeze = freeze;
    const checked = [];
    const decidedThrough = meanwhile ? decidedWhile(freeze, () => meanwhile(account)) : freeze;
    const contractFreeze = {
        assertPartyFor: (...args) => decidedThrough.assertPartyFor(...args),
        assertContractFor: (...args) => {
            checked.push(args);
            return decidedThrough.assertContractFor(...args);
        },
        freezeOnPlanChange: (...args) => freeze.freezeOnPlanChange(...args),
    };
    const charges = journal ? account.service : null;
    // A reading, as a store hands one out: the route keeps what it read.
    const usage = { findForTenant: async () => ({ ...account.subscription }) };
    // Reading usage takes a millisecond too, so a moment read after the
    // route's own is a different one, as it is between two statements.
    const usageSnapshot = {
        async snapshot() {
            t.mock.timers.tick(1);
            return {};
        },
    };
    const planPreview = new PlanChangePreviewService(
        givenPlanCatalogSource(CATALOG),
        entitlements,
        usage,
        usageSnapshot,
        null,
        null,
        bookings ? store : null,
        account.contracts,
        null,
        { findVersionById: async (id) => versionOf(id) },
        null,
        null,
        charges,
        subscribers,
    );
    // One transaction runner for the lock a change is written under, the
    // subscription it writes and the add-ons it ends: what fails on it is
    // taken back whole.
    const transactions = transactionsOver(account);
    const writes = subscriptionStore(account, t, { transactions, ...writeOptions });
    const coveredAddOnEnds = new CoveredAddOnEndService(
        transactions,
        bookings ? endingStoreOver(store, ends) : null,
        ends.recordFails ? { record: () => Promise.reject(ends.recordFails) } : account.notices,
    );
    const catalogue = {
        findVersionById: async (id) => versionOf(id),
        findById: async () => ({ deletedAt: null }),
    };
    const addOnBookings = new AddOnsBesideAChangeService(
        bookings ? store : null,
        catalogue,
        charges,
        givenPlanCatalogSource(CATALOG),
        coveredAddOnEnds,
        entitlements,
    );
    // The lock on the subscription row, held on a transaction of `transactions`.
    const lockOf = (who) =>
        locks &&
        new BookingLock(
            runnerOf(locks, who, undefined, transactions),
            rowsUnder(locks, async () => ({ ...account.subscription })),
            bookings ? store : null,
            entitlements,
            account.contracts,
        );
    const routes = tenantBillingRoutes({
        entitlements,
        planPreview,
        subscriptionUsage: usage,
        usageSnapshot,
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze,
        charges,
        coveredAddOnEnds,
        // The lock a plan change and the add-ons chosen at onboarding are
        // written under, on a transaction that takes back what it wrote where
        // it fails.
        transactions,
        bookings: bookings ? store : null,
        // Onboarding books the add-ons chosen with the plan beside it.
        subscriptionBundles: bookings ? new SubscriptionBundlesService(store, catalogue) : null,
        addOnBookings,
        bookingLock: lockOf('change') ?? undefined,
        contracts: account.contracts,
    });
    // The add-on route of another tab, which reads the features of the
    // version bound as a store hands them out.
    const bookingRoute = subscriptionBundleRoutes({
        service: new SubscriptionBundlesService(store, catalogue),
        previewService: {},
        subscriptionUsage: {
            findForTenant: async () => ({
                ...account.subscription,
                planVersion: {
                    ...account.subscription.planVersion,
                    features: PLAN_WORLD.boundVersionOf(account.subscription).features,
                },
            }),
        },
        tenantIdResolver: () => 't1',
        contractFreeze: whileBooking ? decidedWhile(freeze, () => whileBooking(account)) : freeze,
        charges,
        plansAhead: { of: async () => [] },
        addOnBookings,
        bookings: store,
        contracts: account.contracts,
        transactions,
        bookingLock: lockOf('booking') ?? undefined,
    });
    t.mock.timers.setTime(now.getTime());
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        account,
        store,
        writes,
        transactions,
        checked,
        preview: (planKey, cycle = 'MONTHLY') =>
            planPreview.preview('t1', planKey, cycle, new Date()),
        // As the activation asks it: about today, and applied today.
        previewOfAnActivation: (planKey, cycle = 'MONTHLY') => {
            const appliedAt = new Date();
            return planPreview.preview('t1', planKey, cycle, appliedAt, { appliedAt });
        },
        change: (planKey, billingCycle = 'MONTHLY') =>
            routes.changePlan(request, { plan: planKey, billingCycle }),
        onboard: (planKey, billingCycle = 'MONTHLY', bundleVersionIds) =>
            routes.completeOnboardingSubscription(request, {
                plan: planKey,
                billingCycle,
                bundleVersionIds,
            }),
        book: (version) => bookingRoute.add(request, { bundleVersionId: version.id }),
    };
}
