// The world a change that ends add-ons is tested in: the add-on versions on
// sale, a booking store that fails as the shipped adapters fail, the
// platform's contract freeze over an account kept in memory, and a
// subscription store that writes what a change binds. Shared by the tests of
// each way a change ends the add-ons it includes.

import { ConflictException } from '@nestjs/common';
import {
    CONTRACT_ERROR_CODES,
    bookingIsStillOn,
    cancellationStandsAsRead,
    columnsOfPeriodOpened,
    subscriptionBundleAlreadyCancelled,
    subscriptionBundleGone,
    subscriptionBundleMovedMeanwhile,
} from '@saasicat/core';

import {
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { PARTIES, line } from './charge-journal.js';
import { entitlementsGranting } from './subscription-fixtures.js';
import { discountsOverAccount } from './discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';

/** The rhythm a booking is billed in, as a contract line names it. */
const cycleOf = (booking) => (booking.billingCycle === 'YEARLY' ? 'yearly' : 'monthly');

export const addOn = (id, label, features, monthlyNet, extra = {}) => ({
    id,
    bundleId: `b-${id}`,
    bundleKey: label.toUpperCase().replace(/ /g, '_'),
    label,
    version: 1,
    features,
    quotas: {},
    compatibility: { planIds: [] },
    pricingOverrides: [],
    monthlyNet: monthlyNet.toFixed(2),
    yearlyNet: null,
    marketed: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    supersededAt: null,
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    ...extra,
});
export const ADD_ONS = {
    dms: addOn('bv-dms', 'DMS', ['DMS'], 15),
    calendar: addOn('bv-calendar', 'Calendar', ['CALENDAR'], 10),
    premium: addOn('bv-premium', 'Premium Allround', ['DMS', 'CALENDAR', 'AUDIT'], 25),
    archive: addOn('bv-archive-1', 'Archive', ['DMS', 'ARCHIVE_EXPORT'], 12),
    storage: addOn('bv-storage', 'Storage', [], 5, { quotas: { storageGb: 50 } }),
    dmsPlus: addOn('bv-dms-plus', 'DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } }),
    // Example N: A {DMS, ONLINE} and B {ONLINE, CALENDAR} hold each other's ONLINE.
    a: addOn('bv-a', 'A', ['DMS', 'ONLINE'], 20),
    b: addOn('bv-b', 'B', ['ONLINE', 'CALENDAR'], 10),
    // Sold beside STANDARD only: it cannot run on BUSINESS.
    dmsStandardOnly: addOn('bv-dms-standard', 'DMS', ['DMS'], 15, {
        compatibility: { planIds: ['STANDARD'] },
    }),
};
/**
 * Versions a booking moves onto, not on sale beside the others: version 2 of
 * Archive takes the export away; a second one brings the calendar instead,
 * and a third adds storage. Versions 2 of Premium Allround and of DMS, below.
 */
export const LATER_VERSIONS = {
    // DMS priced by the year too, which it can be billed in beside a plan by the year.
    dmsByTheYear: addOn('bv-dms-by-the-year', 'DMS', ['DMS'], 15, { yearlyNet: '150.00' }),
    archive2: addOn('bv-archive-2', 'Archive', ['DMS'], 12, {
        bundleId: 'b-bv-archive-1',
        version: 2,
    }),
    archive2Calendar: addOn('bv-archive-2c', 'Archive', ['DMS', 'CALENDAR'], 12, {
        bundleId: 'b-bv-archive-1',
        version: 2,
    }),
    archive2Storage: addOn('bv-archive-2s', 'Archive', ['DMS'], 14, {
        bundleId: 'b-bv-archive-1',
        version: 2,
        quotas: { storageGb: 10 },
    }),
    // Premium Allround's version 2 takes the calendar away.
    premium2: addOn('bv-premium-2', 'Premium Allround', ['DMS', 'AUDIT'], 25, {
        bundleId: 'b-bv-premium',
        version: 2,
    }),
    // Premium Allround's version 2 that keeps the calendar, and brings signing.
    premium2Sign: addOn(
        'bv-premium-2s',
        'Premium Allround',
        ['DMS', 'CALENDAR', 'AUDIT', 'SIGN'],
        25,
        {
            bundleId: 'b-bv-premium',
            version: 2,
        },
    ),
    // DMS's version 2 brings the calendar too.
    dms2: addOn('bv-dms-2', 'DMS', ['DMS', 'CALENDAR'], 15, {
        bundleId: 'b-bv-dms',
        version: 2,
    }),
    // The same, at the price of Archive's version 2 with the calendar.
    dms2AtTwelve: addOn('bv-dms-2-12', 'DMS', ['DMS', 'CALENDAR'], 12, {
        bundleId: 'b-bv-dms',
        version: 2,
    }),
    // DMS as it was, dearer in one version and cheaper than that in the next.
    dms2AtEighteen: addOn('bv-dms-2-18', 'DMS', ['DMS'], 18, { bundleId: 'b-bv-dms', version: 2 }),
    dms3AtSeventeen: addOn('bv-dms-3-17', 'DMS', ['DMS'], 17, {
        bundleId: 'b-bv-dms',
        version: 3,
    }),
    // A calendar dearer than Archive's version 2 with the calendar, not on sale.
    calendarAtTwenty: addOn('bv-calendar-20', 'Calendar', ['CALENDAR'], 20),
};
/**
 * Add-ons that name one feature by its old key and by the one that replaced
 * it, `NEW` for `OLD`, and the two parts, `A` and `B`, another was split into.
 */
export const RENAMING = {
    old: addOn('bv-old', 'DMS classic', ['OLD'], 15),
    new: addOn('bv-new', 'DMS', ['NEW'], 15),
    newAndMore: addOn('bv-new-x', 'DMS and more', ['NEW', 'X'], 15),
    partA: addOn('bv-part-a', 'Part A', ['A'], 15),
    partB: addOn('bv-part-b', 'Part B', ['B'], 15),
    archive1: addOn('bv-renamed-1', 'Archive', ['OLD', 'Y'], 12),
    archive2: addOn('bv-renamed-2', 'Archive', ['NEW', 'Y'], 12, {
        bundleId: 'b-bv-renamed-1',
        version: 2,
    }),
};
export const versionOf = (id) =>
    [ADD_ONS, LATER_VERSIONS, RENAMING]
        .flatMap((versions) => Object.values(versions))
        .find((version) => version.id === id) ?? null;

/** The price of `version` in `cycle` ('monthly' or 'yearly'), as a number. */
const priceIn = (version, cycle) =>
    Number(cycle === 'yearly' ? version.yearlyNet : version.monthlyNet);

/** The add-on line a contract carries for a booking of `version`, billed in `cycle`. */
export const addOnLine = (version, cycle = 'monthly') =>
    line('bundle', version.bundleKey, priceIn(version, cycle), {
        sourceVersionId: version.id,
        titleSnapshot: version.label,
        featuresSnapshot: version.features,
        billingCycle: cycle,
    });

/** The add-on line a source hands the freeze for a booking of `version`, before its money is recorded. */
export const pricedLine = (version, cycle = 'monthly') => ({
    kind: 'bundle',
    sourceKey: version.bundleKey,
    sourceVersionId: version.id,
    titleSnapshot: version.label,
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet: priceIn(version, cycle),
    billingCycle: cycle,
    minimumTermUntil: null,
    featuresSnapshot: version.features,
    quotaEffectsSnapshot: {},
    metadata: null,
});

/**
 * The bookings of the account, as a booking store keeps them. Without
 * `endNow`, a booking cancelled for later cannot be ended sooner; without
 * `restoreCancellation`, one ended cannot be put back. `moved` names bookings
 * whose cancellation moved meanwhile, which `endNow` then does not bring
 * forward. `refused` maps a booking to the refusal its `cancel` throws, as an
 * adapter's does where another request cancelled or removed it first; `fails`
 * maps one to the error its `cancel` throws, as a store that is down does.
 * `cancel` claims only a booking that is there and uncancelled, and refuses
 * any other as the adapters do. `add` books, and `reactivate` undoes a
 * cancellation, as an adapter writes them; each write calls `tick`, as the
 * clock moves on between two statements. `writes` lists every cancellation,
 * end and first period written, in order.
 */
export function bookingStore(
    account,
    { endNow = true, restore = true, moved = [], refused = {}, fails = {}, tick = () => {} } = {},
) {
    const find = (id) => account.bookings.find((one) => one.id === id) ?? null;
    const ownedBy = (subscriptionId) =>
        account.bookings.filter((one) => one.subscriptionId === subscriptionId);
    const same = (a, b) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
    const writes = [];
    const store = {
        writes,
        // A subscription's own bookings, and one by its id, each a row of its
        // own, as a database reads them: a change after the read does not reach
        // what was read.
        listBySubscription: async (subscriptionId) =>
            ownedBy(subscriptionId).map((one) => ({ ...one })),
        listActiveBySubscription: async (subscriptionId, asOf = new Date()) =>
            ownedBy(subscriptionId)
                .filter((one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > asOf)
                .map((one) => ({ ...one })),
        findById: async (id) => (find(id) ? { ...find(id) } : null),
        async cancel(id, { canceledAt, canceledEffectiveAt, whileOn }) {
            if (refused[id]) throw refused[id](id);
            if (fails[id]) throw fails[id];
            // Claimed only while uncancelled and where it was read, as the
            // adapters claim it.
            if (!find(id)) throw subscriptionBundleGone(id);
            if (find(id).canceledAt !== null) throw subscriptionBundleAlreadyCancelled(id);
            if (whileOn && !bookingIsStillOn(find(id), whileOn)) {
                throw subscriptionBundleMovedMeanwhile(id);
            }
            Object.assign(find(id), { canceledAt, canceledEffectiveAt });
            writes.push(['cancel', id, canceledAt, canceledEffectiveAt]);
            tick();
            return find(id);
        },
        async add(data) {
            const booking = account.book({ ...data, createdAt: data.startedAt });
            tick();
            return booking;
        },
        async reactivate(id) {
            Object.assign(find(id), { canceledAt: null, canceledEffectiveAt: null });
            tick();
            return find(id);
        },
        // Opened only while the booking has no period and stands as it was
        // read, as the adapters claim it.
        async openFirstPeriod(id, { subscriptionId, whileCancellation, periodStart, periodEnd }) {
            const booking = find(id);
            if (
                booking?.subscriptionId !== subscriptionId ||
                booking.currentPeriodStart !== null ||
                booking.currentPeriodEnd !== null ||
                !cancellationStandsAsRead(booking, whileCancellation)
            ) {
                return null;
            }
            Object.assign(booking, {
                currentPeriodStart: periodStart,
                currentPeriodEnd: periodEnd,
            });
            writes.push(['openFirstPeriod', id, periodStart, periodEnd]);
            return { ...booking };
        },
    };
    if (endNow) {
        store.endNow = async (id, { at, expectedCanceledEffectiveAt, whileOn }) => {
            const booking = find(id);
            if (
                moved.includes(id) ||
                !same(booking.canceledEffectiveAt, expectedCanceledEffectiveAt) ||
                (whileOn && !bookingIsStillOn(booking, whileOn))
            ) {
                return null;
            }
            Object.assign(booking, { canceledAt: at, canceledEffectiveAt: at });
            writes.push(['endNow', id, at]);
            return booking;
        };
    }
    if (restore) {
        store.restoreCancellation = async (id, { endedAt, canceledAt, canceledEffectiveAt }) => {
            const booking = find(id);
            if (!same(booking.canceledAt, endedAt) || !same(booking.canceledEffectiveAt, endedAt)) {
                return null;
            }
            Object.assign(booking, { canceledAt, canceledEffectiveAt });
            return booking;
        };
    }
    return store;
}

/**
 * A transaction runner over the account's subscription, its bookings, its
 * contracts and the notices it was told, as a database keeps them: what work
 * writes stands once it returns, and is undone where it throws — the
 * subscription is as it was read, a booking added is gone, a booking changed
 * is as it was read, a contract written is gone and the one it took the place
 * of in force, a notice recorded is forgotten. `beside(write)` runs `write` as
 * another request's transaction, committed while one of these is open: what it
 * writes to the subscription, a booking or a contract outlives that one's
 * rollback. `failToCommit(error)` fails the commit of the next one whose work
 * returns with `error`. `runs` counts the transactions opened, `rolledBack`
 * those undone.
 */
export function transactionsOver(account) {
    const open = [];
    let failsToCommit = null;
    const contracts = contractRowsOf(account);
    const runner = {
        runs: 0,
        rolledBack: 0,
        failToCommit(error) {
            failsToCommit = error;
        },
        async run(work) {
            runner.runs += 1;
            const read = {
                subscription: account.subscription ? { ...account.subscription } : null,
                bookings: account.bookings.map((one) => [one, { ...one }]),
                contracts: new Map(contracts),
                told: account.told?.length ?? 0,
            };
            open.push(read);
            try {
                const written = await work({ over: 'the account' });
                const error = failsToCommit;
                failsToCommit = null;
                if (error) throw error;
                return written;
            } catch (error) {
                runner.rolledBack += 1;
                if (read.subscription) putBackAsRead(account.subscription, read.subscription);
                account.bookings.splice(
                    0,
                    account.bookings.length,
                    ...read.bookings.map(([one, was]) => Object.assign(one, was)),
                );
                contracts.clear();
                for (const [id, was] of read.contracts) contracts.set(id, was);
                account.told?.splice(read.told);
                throw error;
            } finally {
                open.splice(open.indexOf(read), 1);
            }
        },
        async beside(write) {
            const subscriptionBefore = account.subscription ? { ...account.subscription } : null;
            const before = account.bookings.map((one) => [one, { ...one }]);
            const contractsBefore = new Map(contracts);
            const written = await write();
            for (const [id, contract] of contracts) {
                if (contractsBefore.get(id) === contract) continue;
                for (const read of open) read.contracts.set(id, contract);
            }
            for (const read of open) {
                if (subscriptionBefore && read.subscription) {
                    for (const key of changedKeys(account.subscription, subscriptionBefore)) {
                        read.subscription[key] = account.subscription[key];
                    }
                }
            }
            for (const [one, was] of before) {
                const changed = changedKeys(one, was);
                for (const read of open) {
                    const kept = read.bookings.find(([booking]) => booking === one)?.[1];
                    for (const key of kept ? changed : []) kept[key] = one[key];
                }
            }
            return written;
        },
    };
    return runner;
}

/** The contracts the account's repository keeps, by id; none where it keeps no fake of the platform's. */
const contractRowsOf = (account) => account.contracts?.byId ?? new Map();

/** The keys of `row` whose value is no longer the one `was` holds. */
const changedKeys = (row, was) =>
    [...new Set([...Object.keys(row), ...Object.keys(was)])].filter((key) => row[key] !== was[key]);

/** `row` back to `was`, the same object. */
function putBackAsRead(row, was) {
    for (const key of Object.keys(row)) if (!(key in was)) delete row[key];
    Object.assign(row, was);
}

/**
 * `freeze` as a change is decided through it, where `meanwhile` — another
 * request of the tenant's, committed while the change is being decided — runs
 * once, after the first time the decision asks for the contract: after the
 * change read what it stands on and what it would conclude, and before it
 * takes the lock.
 */
export function decidedWhile(freeze, meanwhile) {
    let pending = meanwhile;
    const checks = new Set(['assertPartyFor', 'assertContractFor', 'composeForAChange']);
    return new Proxy(freeze, {
        get(target, key) {
            const member = target[key];
            if (typeof member !== 'function') return member;
            if (!checks.has(key)) return member.bind(target);
            return async (...args) => {
                const checked = await member.apply(target, args);
                const now = pending;
                pending = null;
                await now?.();
                return checked;
            };
        },
    });
}

/**
 * What the tenant holds today: the features of the plan version it is bound
 * to (`plans.boundVersionOf`) and those of the add-ons running — and after a
 * change, those of the version it binds and of the add-ons that run on.
 * `plans.names` is what features go by today (`namesWhere`); as each version
 * was written where left out.
 */
export function entitlementsOf(account, plans) {
    return {
        async computeLimitsAfter(tenantId, change, now) {
            const { plan } = account.subscription;
            const { features } = plans.boundVersionOf(account.subscription);
            const bound = entitlementsGranting({ plan, quotas: {}, features });
            return bound.computeLimitsAfter(tenantId, change, now);
        },
        async computeLimits() {
            const running = account.bookings.filter(
                (one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > new Date(),
            );
            return {
                plan: account.subscription.plan,
                quotas: {},
                features: new Set([
                    ...plans.boundVersionOf(account.subscription).features,
                    ...running.flatMap((one) => versionOf(one.bundleVersionId)?.features ?? []),
                ]),
            };
        },
        async computeContractLimits() {
            return {
                limits: { plan: account.subscription.plan, quotas: {}, features: new Set() },
                leftOutBundleVersionIds: [],
            };
        },
        invalidateTenant() {},
        ...(plans.names ?? NAMES_AS_WRITTEN),
    };
}

/**
 * The platform's contract freeze over the account's contracts and bookings,
 * pricing the plan from `plans.catalog` and the version the subscription is
 * bound to (`plans.boundVersionOf`); `plans.repository` reads the versions a
 * change names, by id; what it does not read, each plan of the catalogue
 * sells one version of. The first `fails` contract writes fail, as a store
 * that is down does. `namesVersions: false` is a contract source that leaves
 * the add-on version off its lines. `reductions` writes those of the features
 * withdrawn (`FeatureWithdrawalContractService`). `ledger` is null where the
 * installation keeps no journal.
 */
export function contractFreezeOver(
    account,
    store,
    entitlements,
    plans,
    {
        fails = 0,
        namesVersions = true,
        reductions = null,
        ledger = account.ledger,
        promoCodes = null,
    } = {},
) {
    let failing = fails;
    const contracts = {
        taxAdapterDecides: false,
        installationZone: 'UTC',
        assertPartyFor: async () => {},
        findActiveByTenantId: (tenantId, at) =>
            account.contracts.findActiveByTenantId(tenantId, at),
        list: (filter) => account.contracts.list(filter),
        terminate: (id, data) => account.contracts.terminate(id, data),
        async writeSuccessor(previous, data, at, options = {}) {
            if (failing > 0) {
                failing -= 1;
                throw new Error('connection reset');
            }
            // The refusal the contract service gives a run's contract with
            // nothing in force for it to succeed.
            if (!previous && options.onlyAsSuccessor) {
                throw new ConflictException({
                    code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED,
                    params: { tenantId: data.tenantId, at: at.toISOString() },
                });
            }
            if (previous) {
                const replaced = await account.contracts.supersede(previous.id, {
                    tenantId: previous.tenantId,
                    at,
                    readEffectiveUntil: previous.effectiveUntil,
                });
                if (!replaced) return null;
            }
            return account.contracts.create({ ...data, parties: PARTIES });
        },
    };
    const source = {
        findBoundPlanVersion: async () => plans.boundVersionOf(account.subscription),
        async loadBookedBundles() {
            const running = account.bookings.filter(
                (one) => one.canceledEffectiveAt === null || one.canceledEffectiveAt > new Date(),
            );
            return {
                // Priced as a source hands them over; the freeze records the money.
                lineItems: running.map((one) => {
                    const line = pricedLine(versionOf(one.bundleVersionId), cycleOf(one));
                    return namesVersions ? line : { ...line, sourceVersionId: null };
                }),
                bundleVersionIds: running.map((one) => one.bundleVersionId),
            };
        },
    };
    return new SubscriptionContractFreezeService(
        givenPlanCatalogSource(plans.catalog),
        entitlements,
        contracts,
        source,
        discountsOverAccount(contracts, account, ledger),
        undefined,
        { findForTenant: async () => account.subscription },
        promoCodes,
        reductions,
        { ...soldFrom(plans), ...plans.repository },
        account.notices,
        store,
        undefined,
        { findVersionById: async (id) => versionOf(id) },
        { findByTenantIdLocked: async () => subscriptionRecordOf(account.subscription) },
    );
}

/** Each plan of `plans.catalog` as the one version it sells, under the id a store binds (`subscriptionStore`). */
function soldFrom(plans) {
    const sold = ({ id }) =>
        plans.boundVersionOf({ plan: id, planVersion: { id: `pv-${id.toLowerCase()}` } });
    const versions = () => plans.catalog.plans.map(sold);
    return {
        findVersionById: async (id) => versions().find((version) => version.id === id) ?? null,
        findActivePlanVersion: async (planKey) =>
            versions().find((version) => version.planId === planKey) ?? null,
    };
}

/**
 * What the subscription store writes: the plan, its version and, where the
 * change opens one, its window. The clock moves on by a millisecond with every
 * write, as it does between two statements, so a second reading of it is a
 * different moment. `takeBackFails` fails every write that puts a move back
 * (`restoresQuotedVersion`), as a store that is down does; `versionIdOf` names
 * the version a write binds; left out, it is the one quoted. A change scheduled
 * sets the pending fields, and claims nothing where `scheduleUnclaimed`, as a
 * row moved meanwhile does; a change made now claims nothing where
 * `changeUnclaimed`, or where the subscription is no longer bound to the
 * version it expects
 * (`expectedPlanVersionId`).
 *
 * A write handed a transaction of `transactions` (`transactionsOver`) goes on
 * it, and is undone with it; one handed none is written beside it, as on
 * another connection, and outlives its rollback. `calls.onTransaction` counts
 * the writes handed one.
 */
export function subscriptionStore(
    account,
    t,
    {
        takeBackFails = false,
        scheduleUnclaimed = false,
        changeUnclaimed = false,
        versionIdOf = (input) => input.quotedPlanVersionId ?? `pv-${input.planId.toLowerCase()}`,
        transactions = null,
    } = {},
) {
    const calls = { changes: [], scheduled: [], onTransaction: 0 };
    const writeOn = (tx, write) => {
        if (tx !== undefined) calls.onTransaction += 1;
        return tx === undefined && transactions ? transactions.beside(write) : write();
    };
    return {
        calls,
        schedulePlanChange: (_tenantId, input, tx) =>
            writeOn(tx, async () => {
                if (scheduleUnclaimed) return { claimed: false };
                calls.scheduled.push(input);
                Object.assign(account.subscription, {
                    pendingPlan: input.pendingPlan,
                    pendingBillingCycle: input.pendingBillingCycle,
                    pendingEffectiveAt: input.pendingEffectiveAt,
                    pendingChangeVersionId: input.pendingChangeVersionId ?? null,
                    pendingAgreement: input.pendingAgreement ?? null,
                });
                t.mock.timers.tick(1);
                return { claimed: true };
            }),
        changePlanImmediate: (_tenantId, input, tx) => writeOn(tx, () => changeNow(input)),
    };

    async function changeNow(input) {
        // Claimed only while the subscription is bound to the version the
        // write expects, as the adapters claim it.
        const movedOff =
            input.expectedPlanVersionId !== undefined &&
            account.subscription.planVersion?.id !== input.expectedPlanVersionId;
        if (changeUnclaimed || movedOff) {
            return { plan: account.subscription.plan, billingCycle: input.cycle, claimed: false };
        }
        if (input.restoresQuotedVersion && takeBackFails) throw new Error('connection reset');
        calls.changes.push(input);
        Object.assign(account.subscription, {
            plan: input.planId,
            billingCycle: input.cycle,
            planVersion: { id: versionIdOf(input), planId: input.planId },
        });
        Object.assign(
            account.subscription,
            columnsOfPeriodOpened(
                input.periodStart ?? null,
                input.periodEnd ?? null,
                input.timeZone ?? 'UTC',
                input.periodsCountFrom,
            ),
            input.minimumTermUntil ? { minimumTermUntil: input.minimumTermUntil } : {},
        );
        t.mock.timers.tick(1);
        return { plan: input.planId, billingCycle: input.cycle, claimed: true };
    }
}

/**
 * The changes the run finds due: the subscription's scheduled change, where
 * its moment has come and it is not in a trial, as the query port answers.
 */
export function dueChangesOf(account) {
    return {
        async findDuePendingPlanChanges(now) {
            const sub = account.subscription;
            if (!sub.pendingPlan || sub.pendingEffectiveAt > now || sub.status === 'TRIAL') {
                return [];
            }
            return [
                {
                    tenantId: 't1',
                    pendingPlan: sub.pendingPlan,
                    pendingBillingCycle: sub.pendingBillingCycle,
                    pendingChangeVersionId: sub.pendingChangeVersionId ?? null,
                    pendingEffectiveAt: sub.pendingEffectiveAt,
                    canceledAt: sub.canceledAt,
                    canceledEffectiveAt: sub.canceledEffectiveAt,
                },
            ];
        },
    };
}

/**
 * The subscription store, which clears the scheduled change when it makes it
 * and keeps it where the write says so (`keepsPendingChange`), as the adapters
 * do.
 */
export function clearingTheChange(account, writes) {
    const changePlanImmediate = writes.changePlanImmediate;
    writes.changePlanImmediate = async (tenantId, input, tx) => {
        const result = await changePlanImmediate(tenantId, input, tx);
        if (input.keepsPendingChange) return result;
        Object.assign(account.subscription, {
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            pendingChangeVersionId: null,
            pendingAgreement: null,
        });
        return result;
    };
    return writes;
}

/**
 * The notice store a run reads and an end is recorded into: keyed as the
 * adapters key it, so a record already there is kept and counts nothing.
 */
export function noticeStoreOver(account) {
    const keyOf = (record) =>
        [record.tenantId, record.subscriptionId, record.kind, record.subject].join('|');
    return {
        listForSubscription: account.notices.listForSubscription,
        listOfKindSince: async (kind) => account.told.filter((record) => record.kind === kind),
        async record(records) {
            const kept = new Set(account.told.map(keyOf));
            const fresh = records.filter((record) => !kept.has(keyOf(record)));
            for (const record of fresh) account.told.push({ ...record, delivery: null });
            return fresh.length;
        },
    };
}

/** The booking store the add-ons are ended through: `store`, whose read fails with `readFails`. */
export const endingStoreOver = (store, { readFails }) =>
    readFails ? { ...store, listActiveBySubscription: () => Promise.reject(readFails) } : store;

/** The add-ons a preview ends, as `[name, what includes it, credit]`. */
export const endingIn = (preview) =>
    preview.addOnsEnding.map((ending) => [ending.bundleName, ending.coveredBy, ending.creditNet]);

/** The hints a preview gives of the add-ons, as `[code, params]`. */
export const addOnHints = (preview) =>
    preview.warnings
        .filter((warning) => warning.code.startsWith('ADD_ON_'))
        .map((warning) => [warning.code, warning.params]);

export const credits = (account) =>
    account.ledger.rows
        .filter((row) => row.origin === 'credit')
        .map((row) => [row.sourceRef, row.amountNet]);

export const ends = (account) =>
    account.told
        .filter((record) => record.kind === 'add-on-ended-by-change')
        .map((record) => [record.content.subscriptionBundleId, record.content.endedAt]);

export const refusedWith = (code) => (error) => error.response?.code === code;

/** The cancellation a booking holds, as `[declared, effective]`. */
export const cancellationOf = (booking) => [booking.canceledAt, booking.canceledEffectiveAt];

/**
 * The subscription as the shipped subscription repositories hand it to the
 * lock (`SubscriptionRecord`): of the change it schedules, the plan, the
 * rhythm, the version and the moment, and nothing of what was agreed to.
 */
export function subscriptionRecordOf(sub) {
    return {
        id: sub.id,
        tenantId: sub.tenantId,
        plan: sub.plan,
        status: sub.status,
        isPilot: sub.isPilot,
        trialEntitlementPlan: sub.trialEntitlementPlan,
        pendingPlan: sub.pendingPlan,
        pendingEffectiveAt: sub.pendingEffectiveAt,
        customLimits: sub.customLimits,
        canceledAt: sub.canceledAt ?? null,
        canceledEffectiveAt: sub.canceledEffectiveAt ?? null,
        billingWindow: {
            billingCycle: sub.billingCycle,
            currentPeriodStart: sub.currentPeriodStart ?? null,
            currentPeriodEnd: sub.currentPeriodEnd ?? null,
        },
        pendingBillingCycle: sub.pendingBillingCycle ?? null,
        pendingChangeVersionId: sub.pendingChangeVersionId ?? null,
        planVersionId: sub.planVersion?.id,
        planVersion: sub.planVersion,
    };
}
