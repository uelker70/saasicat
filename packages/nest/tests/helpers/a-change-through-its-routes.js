// The tenant of `a-change-composed-ahead.js`, changing its plan through what
// the platform hands out: the plan route, the offer of a version, the early
// switch to a retired version's replacement, the run that makes a scheduled
// change on its date, and the add-on route another tab books through. The
// services, the freeze, the contract service, the account and the lock are the
// platform's own; the stores are kept in memory, on one transaction runner
// that takes back what a transaction wrote.

import {
    AddOnsBesideAChangeService,
    BookingLock,
    BundleRetirementMoveService,
    BundleRetirementSwitchService,
    BundleVersionOfferService,
    BundleVersionRetirementService,
    BundleVersionSwitchRunService,
    BundleVersionSwitchService,
    ContractAheadService,
    CoveredAddOnEndService,
    EndAtOnceService,
    PlanChangePreviewService,
    PlanStepsWaitedForService,
    PlansAheadService,
    RetirementMoveService,
    RetirementSwitchService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    SubscriptionEndService,
    VersionOfferService,
    VersionRetirementService,
    VersionSwitchService,
} from '../../dist/billing/index.js';
import {
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
} from '../../dist/testing/index.js';
import { aTenantAboutToChange } from './a-change-composed-ahead.js';
import { auditLogFailing } from './audit-log.js';
import {
    clearingTheChange,
    dueChangesOf,
    subscriptionRecordOf,
    subscriptionStore,
} from './covered-add-ons.js';
import { discountsOverAccount } from './discounts-as-charged.js';
import { movingBookings } from './moving-a-booking.js';
import { rowLocks, rowsUnder, runnerOf } from './row-locks.js';
import { scheduledChangeRun } from './scheduled-change-run.js';
import { subscriptionBundleRoutes } from './subscription-bundle-routes.js';
import {
    cancellationsOver,
    onboardingAddOnsOver,
    tenantBillingRoutes,
} from './tenant-billing-routes.js';
import { sendingPort } from './version-notices.js';

const DAY = 86_400_000;
/** What the file agrees, as the contract of the tenant does unless told otherwise. */
const AGREED_NOTICE = { monthly: 14, yearly: 14 };
const REQUEST = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };

/**
 * Where a change writes, in the order it does: any of them may fail (`failAt`).
 * `change` is the plan, or the booking a switch moves or schedules. A run that
 * makes a scheduled switch also fails at `clear`, where it takes the schedule off
 * the booking.
 */
export const PLACES = ['change', 'end', 'record', 'contract', 'commit'];

/** Whoever ends the subscription or an add-on at once, as `beforeTheLock` is told of them. */
export const END_AT_ONCE = 'end at once';

/**
 * That tenant, and:
 *
 * - `beforeItComposes(work)`: `work()` runs once, when a change has read the
 *   add-ons it ends and is about to compose its contract.
 * - `beforeTheLock(work)`: `work(attempt, who)` runs each time a change, or an end
 *   at once, is decided and about to take the lock, counted from 1; `who` is
 *   `END_AT_ONCE` for the second.
 * - `beforeAMoveLocks(work)`: the same for a retirement's move, counted on its own,
 *   and `beforeAnAddOnMoveLocks(work)` for the move or the end of an add-on whose
 *   version is retired, `beforeAnAddOnSwitchLocks(work)` for one whose tenant
 *   scheduled a switch for the end of its term.
 * - `beforeABookingLocks(work)`: `work()` runs once, when the booking of an
 *   add-on, or the undoing of a cancellation, is decided and about to take the
 *   lock.
 * - `beforeAnAddOnEnds(work)`: `work()` runs once, when the cancellation of an
 *   add-on has read its booking and is about to write.
 * - `whileItWrites(work)`: `work(beside)` runs once, when the change has
 *   written the plan and holds the lock; `beside(write)` commits `write` on
 *   another connection.
 * - `failAt(place, error)`: the store throws `error` there, once; beside
 *   `PLACES`, at `end of the contract`, where the contract of a subscription
 *   that ended is ended.
 * - `queryFailsOnce()`: the application's query for due changes throws, the next
 *   time it is asked.
 *
 * `binds(input)` names the version the store binds for a change, in place of
 * the one it is given, and `changesWritten` is what it was given.
 *
 * `cancels(expectedEffectiveAt)` declares the cancellation of the subscription,
 * with the day its page showed where one is given, `endsAddOn(version)` that of
 * its booking, each through its route; `wouldCancelTo()` is the day the page
 * shows. `endsAtOnce` ends the subscription, or a booking, under a withdrawal it
 * was told of; `toldOfEnds` is what the subscriber was told of it.
 * `bringsEndsForward: false` keeps the subscription and its bookings in stores
 * that cannot bring a declared end forward.
 *
 * `recordsTheEnds(now)` is the run that records the subscriptions that ended,
 * `endsOnRecord()` what it recorded and `heldTenants()` whom it holds to reading.
 *
 * `timeZone` is the zone the file names; left out, the routes read no file.
 * `agreedNotice` is the notice it names, which whoever changes the plan agrees to,
 * and `terms` the terms.
 * `noticeInTheFile` is the notice a cancellation is owed where no contract is in
 * force; none unless named.
 *
 * `scheduledChangesAreMade: false` is an installation without the run that
 * makes scheduled changes. `names(found, now)` is what the query port of that
 * run answers, in place of the changes `found` due, and `rlsBypass` the frame it
 * is asked in. `versionsAreRetired: false` is an installation that retires no
 * plan versions; else `tellsOfTheRetirement` tells the tenant of one and
 * `runsTheMoves(now)` is the run that makes its move. `retirements` answers a
 * cancellation which retirement is on its way (`pendingFor`); none unless named.
 *
 * `subscribers` is the subscriber service the preview of a change and the offer
 * of a version state the tax from; none unless named.
 *
 * `catalogEntries` is the catalogue that says what each feature needs; none
 * unless named.
 *
 * `keepsContracts: false` has an add-on switched as in an installation that keeps
 * no contracts. `alsoSold` are add-on versions beside those of the tenant's catalogue, and
 * `sells(version)` puts one on sale later, or in place of the one it shares its
 * id with. `offerOf(version)` is the newer version offered beside the booking
 * of `version`, `takes(version, onto, shown)` takes it, `tellsOfTheAddOns` tells
 * the tenant that the version of an add-on is retired, and `movesEarly(version,
 * onto)` takes the early switch to its replacement.
 *
 * A contract written on another transaction than the lock's outlives the
 * lock's rollback, as in a database; so does a booking moved beside it.
 */
export async function aTenantChangingItsPlan(t, options = {}) {
    const alsoSold = [...(options.alsoSold ?? [])];
    const tenant = await aTenantAboutToChange(t, { ...options, alsoSold });
    const { account, transactions, platform } = tenant;
    const { catalogs, entitlements, bookings, bundles, notices, plans, announcedMoves } = platform;
    account.subscription.tenantId = 't1';
    const charges = options.keepsAnAccount === false ? null : account.service;
    const { subscribers = null, catalogEntries = null } = options;
    const hooks = {
        beforeItComposes: null,
        beforeTheLock: null,
        beforeAMoveLocks: null,
        beforeAnAddOnMoveLocks: null,
        beforeAnAddOnSwitchLocks: null,
        beforeABookingLocks: null,
        beforeAnAddOnEnds: null,
        whileItWrites: null,
        fault: null,
    };
    const freeze = new Proxy(tenant.freeze, {
        get(target, key) {
            const member = target[key];
            if (typeof member !== 'function') return member;
            if (key !== 'composeForAChange') return member.bind(target);
            return async (...args) => {
                const work = hooks.beforeItComposes;
                hooks.beforeItComposes = null;
                await work?.();
                return target.composeForAChange(...args);
            };
        },
    });
    let attempts = 0;

    /** Throws the fault set for `place`, once. */
    const failsAt = (place) => {
        if (hooks.fault?.place !== place) return;
        const { error } = hooks.fault;
        hooks.fault = null;
        throw error;
    };

    // The transactions a change's lock holds open.
    const held = new Set();
    const contractsOnTheirOwn = (method) => {
        const write = account.contracts[method].bind(account.contracts);
        account.contracts[method] = (...args) => {
            if (method === 'create' && held.size > 0) failsAt('contract');
            if (method === 'terminate') failsAt('end of the contract');
            const onTheLock = held.size === 0 || args.some((one) => held.has(one));
            return onTheLock ? write(...args) : transactions.beside(() => write(...args));
        };
    };
    for (const method of ['create', 'supersede', 'terminate']) contractsOnTheirOwn(method);

    const moving = movingBookings(account.bookings, () => failsAt('change'));
    const onTheLockOrBeside = (write, args) =>
        held.size === 0 || held.has(args.at(-1))
            ? write(...args)
            : transactions.beside(() => write(...args));
    const { unscheduleVersion } = moving;
    moving.unscheduleVersion = async (...args) => {
        failsAt('clear');
        return onTheLockOrBeside(unscheduleVersion, args);
    };
    for (const method of ['moveToVersion', 'scheduleVersion']) {
        const write = moving[method];
        moving[method] = async (...args) => {
            const moved = await onTheLockOrBeside(write, args);
            const work = hooks.whileItWrites;
            hooks.whileItWrites = null;
            await work?.(transactions.beside);
            return moved;
        };
    }
    Object.assign(bookings, moving);

    const locks = rowLocks();
    let moveAttempts = 0;
    let addOnMoveAttempts = 0;
    let addOnSwitchAttempts = 0;
    const lockOf = (who) => {
        const runner = runnerOf(locks, who, undefined, transactions);
        const writesAChange = who !== 'booking';
        return new BookingLock(
            {
                async run(work) {
                    if (who === 'booking') {
                        const meanwhile = hooks.beforeABookingLocks;
                        hooks.beforeABookingLocks = null;
                        await meanwhile?.();
                    }
                    if (who === 'change' || who === END_AT_ONCE) {
                        attempts += 1;
                        await hooks.beforeTheLock?.(attempts, who);
                    }
                    if (who === 'move') {
                        moveAttempts += 1;
                        await hooks.beforeAMoveLocks?.(moveAttempts);
                    }
                    if (who === 'add-on move') {
                        addOnMoveAttempts += 1;
                        await hooks.beforeAnAddOnMoveLocks?.(addOnMoveAttempts);
                    }
                    if (who === 'add-on switch') {
                        addOnSwitchAttempts += 1;
                        await hooks.beforeAnAddOnSwitchLocks?.(addOnSwitchAttempts);
                    }
                    if (writesAChange && hooks.fault?.place === 'commit') {
                        transactions.failToCommit(hooks.fault.error);
                        hooks.fault = null;
                    }
                    return runner.run(async (tx) => {
                        if (writesAChange) held.add(tx);
                        try {
                            return await work(tx);
                        } finally {
                            held.delete(tx);
                        }
                    });
                },
            },
            rowsUnder(locks, async () => subscriptionRecordOf({ ...account.subscription })),
            bookings,
            entitlements,
            account.contracts,
        );
    };
    const lock = lockOf('change');

    const asItIsGiven = ({ planId, keepsBoundVersion, quotedPlanVersionId }) =>
        quotedPlanVersionId ??
        (keepsBoundVersion && account.subscription.planVersion.planId === planId
            ? account.subscription.planVersion.id
            : tenant.onSale(planId));
    const store = subscriptionStore(account, t, {
        transactions,
        versionIdOf: options.binds ?? asItIsGiven,
    });
    const writes = {
        ...clearingTheChange(account, store),
        async cancelSubscription(
            _tenantId,
            { canceledAt, effectiveAt: canceledEffectiveAt, minimumTermUntil, terminateNow },
        ) {
            const isFree = !cancellationOf(account).canceledEffectiveAt;
            if (isFree) {
                Object.assign(account.subscription, {
                    canceledAt,
                    canceledEffectiveAt,
                    ...(minimumTermUntil && { minimumTermUntil }),
                    ...(terminateNow && { status: 'CANCELED' }),
                });
            }
            return { ...cancellationOf(account), alreadyCanceled: !isFree };
        },
        async endNow(_tenantId, { at, expectedCanceledEffectiveAt }) {
            const { canceledEffectiveAt } = cancellationOf(account);
            const ended = canceledEffectiveAt?.getTime() === expectedCanceledEffectiveAt.getTime();
            if (ended) {
                Object.assign(account.subscription, {
                    canceledAt: at,
                    canceledEffectiveAt: at,
                    status: 'CANCELED',
                });
            }
            return { ...cancellationOf(account), ended };
        },
    };
    const changePlanImmediate = writes.changePlanImmediate;
    writes.changePlanImmediate = async (...args) => {
        failsAt('change');
        const answer = await changePlanImmediate(...args);
        const work = hooks.whileItWrites;
        hooks.whileItWrites = null;
        await work?.(transactions.beside);
        return answer;
    };

    const toldOfEnds = [];
    /**
     * `write` of an end at once, failing at `place` where told to; on another
     * transaction than the lock's it outlives the lock's rollback. Once the
     * booking has ended, what `whileItWrites` was handed runs.
     */
    const writtenByAnEndAtOnce =
        (place, write) =>
        async (...args) => {
            failsAt(place);
            const written = await onTheLockOrBeside(write, args);
            const work = place === 'end' ? hooks.whileItWrites : null;
            if (work) hooks.whileItWrites = null;
            await work?.(transactions.beside);
            return written;
        };

    const { schedulePlanChange } = writes;
    writes.schedulePlanChange = async (...args) => {
        failsAt('change');
        return schedulePlanChange(...args);
    };

    const usage = {
        findForTenant: async () => ({ ...account.subscription }),
        listBoundToVersion: async (id) =>
            account.subscription.planVersion.id === id
                ? [{ tenantId: 't1', subscription: { ...account.subscription } }]
                : [],
        listByIds: async (ids) =>
            ids.includes(account.subscription.id)
                ? [{ tenantId: 't1', subscription: { ...account.subscription } }]
                : [],
    };
    const usageSnapshot = { snapshot: async () => ({}) };
    const addOnEnds = new CoveredAddOnEndService(
        {
            ...bookings,
            cancel: async (...args) => {
                failsAt('end');
                return bookings.cancel(...args);
            },
        },
        notices && {
            ...notices,
            record: async (...args) => {
                failsAt('record');
                return notices.record(...args);
            },
        },
    );
    const weighs = new AddOnsBesideAChangeService(
        bookings,
        bundles,
        charges,
        catalogs,
        addOnEnds,
        entitlements,
        plans,
        null,
        announcedMoves,
    );
    const planPreview = new PlanChangePreviewService(
        catalogs,
        entitlements,
        usage,
        usageSnapshot,
        null,
        null,
        bookings,
        account.contracts,
        plans,
        bundles,
        null,
        null,
        charges,
        subscribers,
        announcedMoves,
    );
    const audited = [];
    const { scheduledChangesAreMade = true, names = (found) => found, rlsBypass = null } = options;
    const settings = { timeZone: options.timeZone ?? 'UTC' };
    const dueByTheAccount = dueChangesOf(account);
    let queryIsDown = false;
    const query = {
        async findDuePendingPlanChanges(now) {
            const found = await dueByTheAccount.findDuePendingPlanChanges(now);
            if (!queryIsDown) return names(found, now);
            queryIsDown = false;
            throw new Error('the application cannot say which changes are due');
        },
    };
    const retired = new VersionRetirementService(
        plans,
        usage,
        notices,
        sendingPort(),
        { list: async () => [] },
        transactions,
        settings,
        null,
        null,
        bookings,
        bundles,
        null,
        weighs,
        null,
        entitlements,
    );
    // The subscription with the plan version it is bound to, features included.
    const subscribed = async () => ({
        ...account.subscription,
        planVersion: await plans.findVersionById(account.subscription.planVersion.id),
    });
    const usageWithTheVersion = {
        ...usage,
        findForTenant: subscribed,
        listByIds: async (ids) => {
            const listed = await usage.listByIds(ids);
            const subscription = await subscribed();
            return listed.map((one) => ({ ...one, subscription }));
        },
    };
    const addOnsOnSale = {
        ...bundles,
        findById: async (id) => ({ id, deletedAt: null }),
        findActiveBundleVersion: async (bundleId) =>
            alsoSold
                .filter((version) => version.bundleId === bundleId)
                .sort((a, b) => b.version - a.version)[0] ?? null,
    };
    const plansAhead = new PlansAheadService(retired, plans, catalogs);
    const retirements = new BundleVersionRetirementService(
        addOnsOnSale,
        bookings,
        usage,
        notices,
        sendingPort(),
        { list: async () => [] },
        transactions,
        settings,
        null,
        null,
        plans,
        catalogs,
        null,
        entitlements,
    );
    const addOnsAhead = { of: (id) => retirements.addOnsAhead(id) };
    const auditOfAddOns = auditLogFailing(audited, 0);
    const contractFreeze = options.keepsContracts === false ? null : freeze;
    const planSteps = new PlanStepsWaitedForService(
        settings,
        scheduledChangesAreMade ? query : null,
        options.versionsAreRetired === false ? null : retired,
        notices,
        contractFreeze,
        rlsBypass,
    );
    const dueMovesOfAddOns = new BundleRetirementMoveService(
        bookings,
        usageWithTheVersion,
        notices,
        entitlements,
        rlsBypass,
        freeze,
        charges,
        auditOfAddOns,
        addOnEnds,
        addOnsOnSale,
        plans,
        catalogs,
        addOnsAhead,
        lockOf('add-on move'),
        planSteps,
    );
    const dueAddOnSteps = new BundleVersionSwitchRunService(
        bookings,
        usageWithTheVersion,
        entitlements,
        rlsBypass,
        freeze,
        charges,
        auditOfAddOns,
        addOnEnds,
        addOnsOnSale,
        notices,
        plans,
        catalogs,
        addOnsAhead,
        dueMovesOfAddOns,
        lockOf('add-on switch'),
        planSteps,
    );
    const moves = new RetirementMoveService(
        usage,
        notices,
        writes,
        rlsBypass,
        freeze,
        charges,
        auditLogFailing(audited, 0),
        settings,
        weighs,
        addOnEnds,
        lockOf('move'),
        scheduledChangesAreMade ? query : null,
        dueAddOnSteps,
    );
    const dueMoves = options.versionsAreRetired === false ? null : moves;
    const run = scheduledChangeRun({
        query,
        writes,
        entitlements,
        contractFreeze: freeze,
        rlsBypass,
        usage,
        audit: auditLogFailing(audited, 0),
        settings,
        addOns: weighs,
        addOnEnds,
        lock,
        charges,
        dueMoves,
        dueAddOnSteps,
    });
    const dueChanges = scheduledChangesAreMade ? run : null;
    const settingsOfTheFile = options.timeZone && {
        ...settings,
        tenantBilling: { cancellationNoticeDays: options.agreedNotice ?? AGREED_NOTICE },
        terms: options.terms,
    };
    const addOnService = new SubscriptionBundlesService(
        {
            ...bookings,
            cancel: async (...args) => {
                const meanwhile = hooks.beforeAnAddOnEnds;
                hooks.beforeAnAddOnEnds = null;
                await meanwhile?.();
                return bookings.cancel(...args);
            },
        },
        addOnsOnSale,
        {},
        null,
        settingsOfTheFile ?? null,
        null,
        entitlements,
        catalogEntries,
    );
    const routePorts = {
        entitlements,
        planPreview,
        subscriptionUsage: usage,
        usageSnapshot,
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze: freeze,
        charges,
        coveredAddOnEnds: addOnEnds,
        transactions,
        bookings,
        addOnBookings: weighs,
        bookingLock: lock,
        contracts: account.contracts,
        noticeDays: options.noticeInTheFile,
        dueChanges,
        dueMoves,
        dueAddOnSteps,
        retirements: options.retirements,
        notices,
        promoCodes: options.promoCodes ?? null,
        settings: settingsOfTheFile,
        subscriptionBundles: addOnService,
    };
    const cancellations = cancellationsOver(routePorts);
    const routes = tenantBillingRoutes({
        ...routePorts,
        cancellations,
        // The add-ons chosen at onboarding are weighed against the version bound.
        onboardingAddOns: onboardingAddOnsOver({
            ...routePorts,
            subscriptionUsage: usageWithTheVersion,
        }),
    });
    const contractsAhead = new ContractAheadService(
        tenant.contracts,
        catalogs,
        bookings,
        bundles,
        lock,
        entitlements,
        discountsOverAccount(tenant.contracts, account, charges && account.ledger),
        notices,
    );
    const endsAtOnce = new EndAtOnceService(
        { list: async () => account.withdrawals },
        notices && { ...notices, record: writtenByAnEndAtOnce('record', notices.record) },
        usage,
        {
            ...writes,
            cancelSubscription: writtenByAnEndAtOnce('end', writes.cancelSubscription),
            endNow:
                options.bringsEndsForward === false
                    ? undefined
                    : writtenByAnEndAtOnce('end', writes.endNow),
        },
        catalogs,
        entitlements,
        { tell: async (notice, subject) => toldOfEnds.push({ notice, subject }) },
        {
            ...bookings,
            cancel: writtenByAnEndAtOnce('end', bookings.cancel),
            ...(options.bringsEndsForward === false
                ? { endNow: undefined }
                : { endNow: writtenByAnEndAtOnce('end', bookings.endNow) }),
        },
        bundles,
        contractFreeze,
        charges,
        settings,
        null,
        null,
        null,
        dueChanges,
        dueMoves,
        dueAddOnSteps,
        contractFreeze && contractsAhead,
        lockOf(END_AT_ONCE),
    );
    const ends = new FakeSubscriptionEndRepository();
    const holds = new FakeTenantAccessHoldRepository();
    const subscriptionEnds = new SubscriptionEndService(
        {
            ...usage,
            listCancelled: async () => {
                const { id: subscriptionId, tenantId } = account.subscription;
                const cancellation = cancellationOf(account);
                return cancellation.canceledEffectiveAt
                    ? [{ tenantId, subscriptionId, ...cancellation }]
                    : [];
            },
        },
        ends,
        { readOnlyDays: 30, reminderDaysBefore: [10] },
        settings,
        rlsBypass,
        holds,
        bookings,
        contractFreeze,
        charges,
    );
    subscriptionEnds.onModuleInit();
    const offers = new VersionOfferService(
        usage,
        plans,
        null,
        null,
        null,
        weighs,
        account.contracts,
        subscribers,
        entitlements,
        announcedMoves,
    );
    const switches = new VersionSwitchService(
        offers,
        usage,
        usageSnapshot,
        writes,
        entitlements,
        freeze,
        charges,
        null,
        addOnEnds,
        lock,
        weighs,
        dueMoves,
        dueChanges,
        dueAddOnSteps,
    );
    const earlySwitches = new RetirementSwitchService(
        retired,
        usage,
        writes,
        null,
        freeze,
        charges,
        bookings,
        bundles,
        addOnsAhead,
        settings,
        weighs,
        addOnEnds,
        subscribers,
        lock,
        options.keepsContracts === false ? null : account.contracts,
        dueChanges,
        dueMoves,
        dueAddOnSteps,
    );
    const addOnSwitches = addOnSwitchesOver();
    const addOnPorts = {
        service: addOnService,
        previewService: new SubscriptionBundlePreviewService(
            bookings,
            addOnsOnSale,
            catalogEntries,
            null,
            {},
            settings,
            catalogs,
            weighs,
            null,
            entitlements,
        ),
        subscriptionUsage: usageWithTheVersion,
        tenantIdResolver: () => 't1',
        contractFreeze: freeze,
        charges,
        plansAhead,
        planSteps,
        addOnBookings: weighs,
        bookings,
        contracts: account.contracts,
        transactions,
        bookingLock: lockOf('booking'),
        dueChanges,
        dueMoves,
        dueAddOnSteps,
    };
    const addOnRoute = subscriptionBundleRoutes(addOnPorts);
    const addOnRouteThatMakesNothing = subscriptionBundleRoutes({
        ...addOnPorts,
        dueChanges: null,
        dueMoves: null,
        dueAddOnSteps: null,
        planSteps: null,
        plansAhead: { of: async () => [] },
    });

    /** The early switch to a retired add-on version's replacement, and the newer versions offered. */
    function addOnSwitchesOver() {
        const offered = new BundleVersionOfferService(
            bookings,
            addOnsOnSale,
            plansAhead,
            null,
            dueAddOnSteps,
            addOnsAhead,
            settings,
            entitlements,
            planSteps,
        );
        return {
            run: dueAddOnSteps,
            dueMoves: dueMovesOfAddOns,
            offers: offered,
            versions: new BundleVersionSwitchService(
                offered,
                usageWithTheVersion,
                bookings,
                contractFreeze,
                charges,
                { ...settings, tenantBilling: { cancellationNoticeDays: AGREED_NOTICE } },
                contractFreeze && contractsAhead,
                dueAddOnSteps,
                lock,
                dueChanges,
                dueMoves,
            ),
            early: new BundleRetirementSwitchService(
                retirements,
                addOnsOnSale,
                bookings,
                usageWithTheVersion,
                plansAhead,
                entitlements,
                contractFreeze,
                charges,
                settings,
                catalogs,
                lock,
                planSteps,
                options.keepsContracts === false ? null : account.contracts,
            ),
        };
    }

    const bookingOn = ({ id }) =>
        account.bookings.find((one) => one.bundleVersionId === id && !one.canceledAt) ??
        account.bookings.find((one) => one.bundleVersionId === id);

    return {
        ...tenant,
        /** What the services a test composes itself read and write through. */
        ports: { usage, writes, planPreview, dueChanges, dueMoves, charges },
        locks,
        audited,
        changesWritten: store.calls.changes,
        attempts: () => attempts,
        beforeItComposes: (work) => (hooks.beforeItComposes = work),
        beforeTheLock: (work) => (hooks.beforeTheLock = work),
        beforeAMoveLocks: (work) => (hooks.beforeAMoveLocks = work),
        moveAttempts: () => moveAttempts,
        beforeAnAddOnMoveLocks: (work) => (hooks.beforeAnAddOnMoveLocks = work),
        addOnMoveAttempts: () => addOnMoveAttempts,
        beforeAnAddOnSwitchLocks: (work) => (hooks.beforeAnAddOnSwitchLocks = work),
        addOnSwitchAttempts: () => addOnSwitchAttempts,
        beforeABookingLocks: (work) => (hooks.beforeABookingLocks = work),
        beforeAnAddOnEnds: (work) => (hooks.beforeAnAddOnEnds = work),
        whileItWrites: (work) => (hooks.whileItWrites = work),
        failAt: (place, error) => (hooks.fault = { place, error }),
        queryFailsOnce: () => void (queryIsDown = true),
        /** Changes to `plan` at the version its preview shows, as the page does. */
        change: (plan, billingCycle = 'MONTHLY') =>
            routes.changePlan(REQUEST, {
                plan,
                billingCycle,
                planVersionId: tenant.onSale(plan),
            }),
        /**
         * Activates `plan` through the onboarding route, at the version on sale,
         * with `chosen` beside it: `promoCode`, `bundleVersionIds`.
         */
        activates: (plan, billingCycle = 'MONTHLY', chosen = {}) =>
            routes.completeOnboardingSubscription(REQUEST, { plan, billingCycle, ...chosen }),
        takeTheOffer: () => switches.take('t1', tenant.onSale('STANDARD'), new Date()),
        /** The offer of the newer version as the page shows it. */
        offer: () => offers.termsFor('t1', { ...account.subscription }, new Date()),
        /** Takes the early switch to `planVersionId`, the replacement the tenant was told of. */
        switchesEarly: (planVersionId, shown) =>
            earlySwitches.switchNow('t1', planVersionId, new Date(), shown),
        /** What the card of the retirement says of switching now. */
        cardOfTheRetirement: () =>
            earlySwitches.termsFor('t1', { ...account.subscription }, new Date()),
        bookingOn,
        /** Puts the add-on version `version` on sale, in place of the one with its id. */
        sells(version) {
            const at = alsoSold.findIndex((one) => one.id === version.id);
            alsoSold.splice(at === -1 ? alsoSold.length : at, 1, version);
        },
        /** The newer version offered beside the booking of `version`, or null. */
        offerOf: async (version) =>
            addOnSwitches.offers.offerFor(
                't1',
                await subscribed(),
                { ...bookingOn(version) },
                new Date(),
            ),
        /** Takes `onto` for the booking of `version`, offered as the kind `shown` where one is named. */
        takes: (version, onto, shown) =>
            addOnSwitches.versions.take('t1', bookingOn(version).id, onto.id, new Date(), shown),
        /** Takes the early switch of the booking of `version` to `onto`, the replacement told of. */
        movesEarly: (version, onto) =>
            addOnSwitches.early.switchNow('t1', bookingOn(version).id, onto.id, new Date()),
        /** What the card of an add-on's retirement says of switching now. */
        cardOfTheAddOn: async (version) =>
            addOnSwitches.early.openFor(await subscribed(), { ...bookingOn(version) }, new Date()),
        /** The add-on version `from` is retired for `to` on `on`, and the tenant was told. */
        tellsOfTheAddOns(from, to, on) {
            account.toldOfAddOnRetirement(bookingOn(from).id, {
                retired: from.id,
                replacement: to.id,
                effectiveAt: on,
            });
            const { content } = account.told.at(-1);
            Object.assign(content, {
                kind: 'bundle-version-retired',
                tenantId: 't1',
                subscriptionId: account.subscription.id,
                retired: { ...content.retired, features: from.features },
                replacement: { ...content.replacement, features: to.features },
                lastDayToCancel: new Date(on.getTime() - DAY).toISOString().slice(0, 10),
            });
        },
        runsTheMovesOfAddOns: (now) => addOnSwitches.dueMoves.moveDue(now),
        runsTheSwitchesOfAddOns: (now) => addOnSwitches.run.switchDue(now),
        book: (version, billingCycle = 'MONTHLY') =>
            addOnRoute.add(REQUEST, { bundleVersionId: version.id, billingCycle }),
        /**
         * Books `version` as where nothing is known to be due or to come,
         * whatever is: what the run then finds booked is what a test asks of.
         */
        booksPastWhatIsDue: (version, billingCycle = 'MONTHLY') =>
            addOnRouteThatMakesNothing.add(REQUEST, { bundleVersionId: version.id, billingCycle }),
        previewOfBooking: (version, billingCycle = 'MONTHLY') =>
            addOnRoute.preview(REQUEST, { bundleVersionId: version.id, billingCycle }),
        cancels: (expectedEffectiveAt) =>
            routes.cancelSubscription(REQUEST, expectedEffectiveAt ? { expectedEffectiveAt } : {}),
        /** The day the page names for a cancellation declared now. */
        async wouldCancelTo() {
            const { cancellation } = await cancellations.projectionFor(
                't1',
                { ...account.subscription },
                new Date(),
            );
            return cancellation.effectiveAt;
        },
        endsAtOnce,
        toldOfEnds,
        /** The run that records at `now` the subscriptions that ended, the ends it recorded and whom it holds. */
        recordsTheEnds: (now = new Date()) => subscriptionEnds.recordEnded(now),
        endsOnRecord: () => ends.ends,
        heldTenants: () => holds.holds,
        endsAddOn: ({ id }, expectedEffectiveAt) =>
            addOnRoute.cancel(
                REQUEST,
                account.bookings.find((one) => one.bundleVersionId === id && !one.canceledAt).id,
                expectedEffectiveAt ? { expectedEffectiveAt } : {},
            ),
        /** What the page shows of cancelling its booking of `version` now. */
        previewOfEnding: ({ id }) =>
            addOnRoute.preview(REQUEST, {
                subscriptionBundleId: account.bookings.find(
                    (one) => one.bundleVersionId === id && !one.canceledAt,
                ).id,
            }),
        /** What the list says undoing the cancellation of its booking of `version` ends and credits. */
        async offerToUndoTheEndOf({ id }) {
            const rows = await addOnRoute.list(REQUEST);
            return rows.find((one) => one.bundleVersionId === id && one.reactivation).reactivation;
        },
        /** Undoes the cancellation of its booking of `version`, through its route. */
        undoesTheEndOf: ({ id }) =>
            addOnRoute.reactivate(
                REQUEST,
                account.bookings.find((one) => one.bundleVersionId === id && one.canceledAt).id,
            ),
        /** What the page asks for before a change, through its route. */
        previewOfTheRoute: (plan, billingCycle = 'MONTHLY') =>
            routes.previewPlanChange(REQUEST, { plan, billingCycle }),
        preview: (plan, billingCycle = 'MONTHLY') =>
            planPreview.preview('t1', plan, billingCycle, new Date()),
        /** Schedules the change to `plan` at the version `names`, as the route records one. */
        schedule({ plan, names, cycle = 'MONTHLY', at, agreement = null }) {
            Object.assign(account.subscription, {
                pendingPlan: plan,
                pendingBillingCycle: cycle,
                pendingEffectiveAt: at,
                pendingChangeVersionId: names,
                pendingAgreement: agreement,
            });
        },
        /** The plan version `from` is retired for `to` on `on`, and the tenant was told. */
        async tellsOfTheRetirement(from, to, on) {
            const [retired, replacement] = await Promise.all(
                [from, to].map((id) => plans.findVersionById(id)),
            );
            const before = account.told.filter(({ kind }) => kind === 'version-retired');
            account.told.push({
                tenantId: 't1',
                subscriptionId: account.subscription.id,
                kind: 'version-retired',
                subject: from,
                delivery: { recipients: ['anna@kundin.example'], channel: 'email' },
                content: {
                    kind: 'version-retired',
                    tenantId: 't1',
                    subscriptionId: account.subscription.id,
                    retirementId: `ret-${before.length + 1}`,
                    retired: toldOf(retired),
                    replacement: toldOf(replacement),
                    changes: [],
                    billingCycle: account.subscription.billingCycle,
                    effectiveAt: on.toISOString(),
                    lastDayToCancel: new Date(on.getTime() - DAY).toISOString().slice(0, 10),
                },
            });
        },
        runsTheMoves: (now) => moves.moveDue(now),
        run(moment) {
            tenant.at(moment);
            return run.materializeDuePlanChanges(moment);
        },
        contractAt: (moment) => account.contracts.findActiveByTenantId('t1', moment),
        /** Everything a change writes, to compare one moment with another. */
        async stands() {
            const { subscription } = account;
            return structuredClone({
                subscription,
                bookings: account.bookings,
                told: account.told,
                contracts: [...account.contracts.byId.values()],
                account: account.ledger.rows,
            });
        },
        /**
         * What the account charges in the months `starts`. The renewal job runs
         * on the seventh of each, when every period of the month has begun.
         */
        async chargedBy(starts) {
            for (const start of starts.slice(1)) {
                const seventh = new Date(start.getTime() + 6 * DAY);
                tenant.at(seventh);
                await account.renew(seventh);
            }
            const month = (date) => date.toISOString().slice(0, 7);
            return starts.map((start) => {
                const cents = account.ledger.rows
                    .filter((row) => month(row.periodStart) === month(start))
                    .reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);
                return cents / 100;
            });
        },
    };
}

/** The cancellation of the tenant's subscription as it is stored. */
const cancellationOf = ({ subscription }) => ({
    canceledAt: subscription.canceledAt ?? null,
    canceledEffectiveAt: subscription.canceledEffectiveAt ?? null,
    status: subscription.status,
});

/** A plan version as a retirement's notice names it. */
const toldOf = ({ id, planId, version, features, quotas, monthlyNet, yearlyNet }) => ({
    planKey: planId,
    planVersionId: id,
    version,
    features,
    quotas,
    monthlyNet: Number(monthlyNet),
    yearlyNet: Number(yearlyNet),
    validUntil: null,
    endsAt: null,
});
