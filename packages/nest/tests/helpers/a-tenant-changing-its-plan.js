// A tenant on STANDARD whose plan is changed, and the platform around it: the
// plan routes, the preview, the run that makes a scheduled change on its date,
// the contract freeze, the account and the end of a booking are the platform's
// own; the stores are kept in memory (`helpers/charge-journal.js`). Shared by
// the tests of what a change of plan ends, and of what it waits for.

import {
    AddOnsBesideAChangeService,
    BookingLock,
    CoveredAddOnEndService,
    PlanChangePreviewService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { auditLogFailing } from './audit-log.js';
import { anAccount, line, utc } from './charge-journal.js';
import {
    ADD_ONS,
    addOnLine,
    bookingStore,
    clearingTheChange,
    contractFreezeOver,
    decidedWhile,
    dueChangesOf,
    endingStoreOver,
    entitlementsOf,
    subscriptionRecordOf,
    subscriptionStore,
    transactionsOver,
    versionOf,
} from './covered-add-ons.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';
import { rowLocks, rowsUnder, runnerOf } from './row-locks.js';
import { scheduledChangeRun } from './scheduled-change-run.js';
import { subscriptionBundleRoutes } from './subscription-bundle-routes.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { tenantBillingRoutes } from './tenant-billing-routes.js';

export const NOVEMBER = utc('2026-11-01');
export const DECEMBER = utc('2026-12-01');
export const CHANGE = utc('2026-11-16');
/** The morning of 1 December, when the run makes a change scheduled for that day. */
export const ON_THE_DAY = new Date('2026-12-01T04:20:00.000Z');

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
/**
 * `plans` as the freeze and the entitlements read them: each plan's own
 * version, and what features go by today (`names`).
 */
const planWorldOf = (plans, names = NAMES_AS_WRITTEN) => ({
    catalog: { ...CATALOG, plans: Object.values(plans) },
    boundVersionOf: (subscription) =>
        boundPlanVersion(plans[subscription.plan], subscription.planVersion?.id),
    names,
});
export const PLAN_WORLD = planWorldOf(PLANS);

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
 * it as `change` or `booking`, and the run as `run`; without it, the lock
 * excludes nobody but the run's own turns.
 *
 * `whileTheRunQueries(account)` is what the tenant does once the run has
 * found the due change and before it decides it.
 * `whileTheRunDecides(account, decision)` is what the tenant does while the
 * run decides a scheduled change, once it has read the add-ons the change
 * ends and before it takes the lock — at each decision, counted from 1.
 * `whileTheRunWrites(account, beside)` is what a write that takes no lock
 * does once the run has written the plan under the lock and before it ends
 * the add-ons: `beside(write)` commits `write` on another connection.
 * `planVersions` is where a version a scheduled change names is read, by the
 * run and by the freeze; none reads only the catalogue's plans. `asTheRunReadsIt(subscription)` is what
 * the installation's usage adapter answers the run of the subscription; left
 * out, every field.
 *
 * `on` is the plan it is on, `plans` those sold, and `names` what features go
 * by today (`namesWhere`).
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
        whileTheRunQueries = null,
        whileTheRunDecides = null,
        whileTheRunWrites = null,
        planVersions = null,
        asTheRunReadsIt = null,
        on = 'STANDARD',
        plans = PLANS,
        names = NAMES_AS_WRITTEN,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    const world = planWorldOf(plans, names);
    const catalogs = givenPlanCatalogSource(world.catalog);
    const onVersion = `pv-${on.toLowerCase()}`;
    // The journal writes a contract the account lacks through the same freeze
    // the route writes with.
    const freezeOfJournal = {};
    const account = anAccount({
        subscription: {
            plan: on,
            planVersion: { id: onVersion, planId: on },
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
                line('plan', on, plans[on].monthlyNet, { sourceVersionId: onVersion }),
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
    const entitlements = entitlementsOf(account, world);
    const freeze = contractFreezeOver(
        account,
        store,
        entitlements,
        { ...world, repository: planVersions },
        freezeOptions,
    );
    freezeOfJournal.freeze = freeze;
    const checked = [];
    const composed = [];
    const decidedThrough = meanwhile ? decidedWhile(freeze, () => meanwhile(account)) : freeze;
    const contractFreeze = {
        assertPartyFor: (...args) => decidedThrough.assertPartyFor(...args),
        assertContractFor: (...args) => {
            checked.push(args);
            return decidedThrough.assertContractFor(...args);
        },
        composeForAChange: (...args) => {
            composed.push(args);
            return decidedThrough.composeForAChange(...args);
        },
        writeOfAChange: (...args) => freeze.writeOfAChange(...args),
        freezeOnPlanChange: (...args) => freeze.freezeOnPlanChange(...args),
    };
    const charges = journal ? account.service : null;
    // A reading, as a store hands one out: the route keeps what it read.
    // The subscription as a store hands it out: with the features of the
    // version it is bound to.
    const usage = {
        findForTenant: async () => ({
            ...account.subscription,
            planVersion: {
                ...account.subscription.planVersion,
                features: world.boundVersionOf(account.subscription).features,
            },
        }),
    };
    // Reading usage takes a millisecond too, so a moment read after the
    // route's own is a different one, as it is between two statements.
    const usageSnapshot = {
        async snapshot() {
            t.mock.timers.tick(1);
            return {};
        },
    };
    const planPreview = new PlanChangePreviewService(
        catalogs,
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
        catalogs,
        coveredAddOnEnds,
        entitlements,
        planVersions,
    );
    const addOnBookingsOf = [store, catalogue, {}, null, null, catalogs, entitlements];
    // The lock on the subscription row, held on a transaction of `transactions`.
    const lockOf = (who) =>
        locks &&
        new BookingLock(
            runnerOf(locks, who, undefined, transactions),
            rowsUnder(locks, async () => subscriptionRecordOf(account.subscription)),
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
        subscriptionBundles: bookings ? new SubscriptionBundlesService(...addOnBookingsOf) : null,
        addOnBookings,
        bookingLock: lockOf('change') ?? undefined,
        contracts: account.contracts,
    });
    // The add-on route of another tab.
    const bookingRoute = subscriptionBundleRoutes({
        service: new SubscriptionBundlesService(...addOnBookingsOf),
        previewService: new SubscriptionBundlePreviewService(
            store,
            catalogue,
            null,
            null,
            {},
            null,
            catalogs,
            addOnBookings,
            subscribers,
            entitlements,
        ),
        subscriptionUsage: usage,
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
    const run = theRunOver({
        account,
        store: bookings ? store : null,
        entitlements,
        freeze,
        usage: asTheRunReadsIt
            ? { findForTenant: async () => asTheRunReadsIt({ ...account.subscription }) }
            : usage,
        addOnBookings,
        coveredAddOnEnds,
        writes,
        transactions,
        locks: locks ?? rowLocks(),
        charges,
        whileTheRunQueries,
        whileTheRunDecides,
        whileTheRunWrites,
    });
    t.mock.timers.setTime(now.getTime());
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        account,
        store,
        writes,
        transactions,
        checked,
        composed,
        audited: run.audited,
        invalidatedByTheRun: run.invalidated,
        decisionsOfTheRun: () => run.decisions,
        /** Schedules the change to `planKey` for `at`, as the route records one. */
        schedule(planKey, billingCycle = 'MONTHLY', at = DECEMBER) {
            Object.assign(account.subscription, {
                pendingPlan: planKey,
                pendingBillingCycle: billingCycle,
                pendingEffectiveAt: at,
                pendingChangeVersionId: null,
            });
        },
        /** Runs the materialization at `moment`, as the run of the day does. */
        run(moment = ON_THE_DAY) {
            t.mock.timers.setTime(moment.getTime());
            return run.service.materializeDuePlanChanges(moment);
        },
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
        previewBooking: (version) => bookingRoute.preview(request, { bundleVersionId: version.id }),
        inTheStore: (version) => bookingRoute.prices(request, { bundleVersionIds: [version.id] }),
        undoCancellation: (booking) => bookingRoute.reactivate(request, booking.id, {}),
    };
}

/**
 * The run that makes the scheduled change of `world.account` on its date,
 * under the lock `world.locks` holds as `run`, on the transactions the
 * account's subscription and bookings are written on. `invalidated` names
 * the plan each time it drops the tenant's cached entitlements, `audited`
 * what it records, `decisions` how often it read the add-ons a change ends.
 */
function theRunOver(world) {
    const { account, transactions } = world;
    const invalidated = [];
    const audited = [];
    const entitlements = {
        ...world.entitlements,
        invalidateTenant: (tenantId) => invalidated.push([tenantId, account.subscription.plan]),
    };
    // Its own writes, which clear the change they make, as the adapters do.
    const writes = clearingTheChange(account, { ...world.writes });
    const written = writes.changePlanImmediate;
    writes.changePlanImmediate = async (tenantId, input, tx) => {
        const answer = await written(tenantId, input, tx);
        await world.whileTheRunWrites?.(account, transactions.beside);
        return answer;
    };
    const ran = { invalidated, audited, decisions: 0 };
    const addOns = {
        async ofADueChange(due) {
            const read = await world.addOnBookings.ofADueChange(due);
            ran.decisions += 1;
            await world.whileTheRunDecides?.(account, ran.decisions);
            return read;
        },
    };
    const due = dueChangesOf(account);
    ran.service = scheduledChangeRun({
        query: {
            async findDuePendingPlanChanges(now) {
                const found = await due.findDuePendingPlanChanges(now);
                await world.whileTheRunQueries?.(account);
                return found;
            },
        },
        writes,
        entitlements,
        contractFreeze: world.freeze,
        usage: world.usage,
        audit: auditLogFailing(audited, 0),
        settings: { timeZone: 'UTC' },
        addOns,
        addOnEnds: world.coveredAddOnEnds,
        lock: new BookingLock(
            runnerOf(world.locks, 'run', undefined, transactions),
            rowsUnder(world.locks, async () => subscriptionRecordOf(account.subscription)),
            world.store,
            entitlements,
            account.contracts,
        ),
        charges: world.charges,
    });
    return ran;
}
