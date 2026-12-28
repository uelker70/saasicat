// A newer add-on version offered to a booking, as the tests build it: Reports
// v1 booked and a v2 on sale, subscriptions and bookings kept in memory, and
// the offer, the switch and the run over them.
//
// t1 holds a yearly Standard subscription whose year ends on 1 January 2027,
// and a monthly booking of Reports v1 (9.90 a month, 10 reports) whose period
// runs from 1 October to 1 November. It is 15 October.

import { cancellationStandsAsRead } from '@saasicat/core';

import {
    BundleVersionOfferService,
    BundleVersionSwitchRunService,
    BundleVersionSwitchService,
} from '../../dist/billing/index.js';
import {
    NOTHING_DUE_ON_THE_PLAN,
    NOW,
    RETIRED,
    addOnVersion,
    bookingOf,
    catalogueOf,
    subscriptionOf,
} from './add-on-retirement-fixtures.js';
import { lockOverBookings, recordingFreeze } from './an-add-on-switch-under-its-lock.js';
import { auditLogFailing } from './audit-log.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';

export { NOW };

/** Reports v1, the version booked, whose sale ended when v2 took over on 1 October. */
export const BOOKED = RETIRED;

/** Reports v2 on sale from 1 October, with `fields` deciding what kind of offer it is. */
export function offeredVersion(fields = {}) {
    return addOnVersion('bv-2', {
        version: 2,
        validFrom: '2026-10-01T00:00:00.000Z',
        ...fields,
    });
}

/** The same price, twenty reports: nothing dearer, nothing less. */
export const IMPROVEMENT = offeredVersion({ quotas: { reports: 20 } });
/** 12.90 a month and 129 a year, twenty reports: more for more. */
export const MORE_FOR_MORE = offeredVersion({
    monthlyNet: '12.90',
    yearlyNet: '129.00',
    quotas: { reports: 20 },
});
/** The same price, five reports: takes something away. */
export const TAKES_AWAY = offeredVersion({ quotas: { reports: 5 } });

/** Export v1, another add-on: one feature, EXPORT, at 5.00 a month. */
export const EXPORT = addOnVersion('bv-export', {
    bundleId: 'b-export',
    bundleKey: 'EXPORT',
    label: 'Export',
    features: ['EXPORT'],
    quotas: {},
    monthlyNet: '5.00',
    yearlyNet: '50.00',
});

/** Reports v2 bringing EXPORT beside REPORTS, at the same price: an improvement. */
export const WITH_EXPORT = offeredVersion({ features: ['REPORTS', 'EXPORT'] });

/** t1's monthly booking of Export, running since March unless said. */
export function exportBookedOf(tenantId, overrides = {}) {
    return bookedOf(tenantId, {
        id: `sb-${tenantId}-export`,
        bundleVersionId: EXPORT.id,
        ...overrides,
    });
}

/** The subscription of `tenantId` on a version of its plan that holds `features`. */
export function onAPlanHolding(tenantId, features, overrides = {}) {
    return subscriptionOf(tenantId, {
        planVersion: { id: 'pv-standard-2', planId: 'STANDARD', version: 2, features },
        ...overrides,
    });
}

/** A booking of `tenantId`, on v1 unless said, with no switch scheduled. */
export function bookedOf(tenantId, overrides = {}) {
    return bookingOf(tenantId, {
        pendingBundleVersionId: null,
        pendingVersionEffectiveAt: null,
        ...overrides,
    });
}

/** The booking store over `rows`, with every method the platform asks of one. */
export function bookingStore(rows) {
    return {
        rows,
        async findById(id) {
            return rows.find((row) => row.id === id) ?? null;
        },
        async listBySubscription(subscriptionId) {
            return rows.filter((row) => row.subscriptionId === subscriptionId);
        },
        async listActiveBySubscription(subscriptionId, asOf = new Date()) {
            return rows.filter(
                (row) =>
                    row.subscriptionId === subscriptionId &&
                    (row.canceledAt === null || row.canceledEffectiveAt > asOf),
            );
        },
        async listOfVersion(bundleVersionId) {
            return rows.filter((row) => row.bundleVersionId === bundleVersionId);
        },
        async moveToVersion(id, from, to, { whileCancellation } = {}) {
            const at = rows.findIndex(
                (row) =>
                    row.id === id &&
                    row.bundleVersionId === from &&
                    (!whileCancellation || cancellationStandsAsRead(row, whileCancellation)),
            );
            if (at === -1) return null;
            rows[at] = { ...rows[at], bundleVersionId: to };
            return rows[at];
        },
        async scheduleVersion(id, { from, to, effectiveAt, agreement, whileCancellation }) {
            const at = rows.findIndex(
                (row) =>
                    row.id === id &&
                    row.bundleVersionId === from &&
                    !row.pendingBundleVersionId &&
                    (!whileCancellation || cancellationStandsAsRead(row, whileCancellation)),
            );
            if (at === -1) return null;
            rows[at] = {
                ...rows[at],
                pendingBundleVersionId: to,
                pendingVersionEffectiveAt: effectiveAt,
                pendingAgreement: agreement,
            };
            return rows[at];
        },
        async unscheduleVersion(id, to) {
            const at = rows.findIndex((row) => row.id === id && row.pendingBundleVersionId === to);
            if (at === -1) return null;
            rows[at] = {
                ...rows[at],
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                pendingAgreement: null,
            };
            return rows[at];
        },
        async listScheduledVersionsDue(asOf) {
            return rows.filter(
                (row) => row.pendingVersionEffectiveAt && row.pendingVersionEffectiveAt <= asOf,
            );
        },
    };
}

/** The usage port over `subscriptions` (`{ tenantId, subscription }`). */
export function usageOf(subscriptions) {
    return {
        async listByIds(ids) {
            return subscriptions.filter(({ subscription }) => ids.includes(subscription.id));
        },
        async findForTenant(tenantId) {
            return subscriptions.find((row) => row.tenantId === tenantId)?.subscription ?? null;
        },
    };
}

/**
 * The offer, the switch and the run over one world. `ahead` are the plans the
 * subscription is set to move to, listed by `plansAhead` unless a `PlansAhead`
 * of its own is given; `told` the add-on retirements it was told
 * of; `withRun: false` leaves the run out, as an installation without the
 * quarter-hourly steps has none; `journalFailures` is how many times the
 * journal fails to record before it records again, `auditFailures` how many
 * times the audit log fails to write. `beforeTheLock(rows, attempt)` is what
 * another request commits to the bookings once a switch is decided, before it is
 * written. `names` is what features go by today (`namesWhere`), `planSteps`
 * what becomes of the steps of the plan that are due: none unless given.
 */
export function offering({
    versions = [BOOKED, IMPROVEMENT],
    subscriptions = [subscriptionOf('t1')],
    bookings = [bookedOf('t1')],
    deleted = [],
    ahead = [],
    plansAhead = { of: async () => ahead, inRhythmOf: async () => ahead },
    told = [],
    blocked = null,
    withRun = true,
    store = bookingStore(bookings),
    noParty = [],
    partyRefusal = null,
    freezeFails = false,
    beforeTheLock = null,
    journalFailures = 0,
    auditFailures = 0,
    settings = null,
    names = NAMES_AS_WRITTEN,
    planSteps = NOTHING_DUE_ON_THE_PLAN,
} = {}) {
    const catalogue = catalogueOf(versions, { deleted });
    const usage = usageOf(subscriptions);
    const frozen = [];
    const agreements = [];
    const invalidated = [];
    const recorded = [];
    const asked = [];
    const askedWhileOn = [];
    const audited = [];
    const audit = auditLogFailing(audited, auditFailures);
    const contractFreeze = recordingFreeze({
        frozen,
        agreements,
        asked(tenantId, intended) {
            asked.push({ tenantId, intended });
            askedWhileOn.push(
                store.rows.find((row) => row.id === `sb-${tenantId}`)?.bundleVersionId,
            );
            if (noParty.includes(tenantId)) throw new Error('no party');
            // As the platform refuses a party it has: `{ tenants, error }`.
            if (partyRefusal?.tenants.includes(tenantId)) throw partyRefusal.error;
        },
        async writes() {
            if (freezeFails) throw new Error('the contract store is down');
        },
    });
    const entitlements = { ...names, invalidateTenant: (tenantId) => invalidated.push(tenantId) };
    let failuresLeft = journalFailures;
    const charges = {
        async recordDueCharges(tenantId) {
            if (failuresLeft > 0) {
                failuresLeft -= 1;
                throw new Error('the journal is down');
            }
            recorded.push(tenantId);
        },
    };
    const lock = lockOverBookings({
        usage,
        store,
        rows: store.rows,
        entitlements,
        beforeTheLock: beforeTheLock && ((attempt) => beforeTheLock(store.rows, attempt)),
    });
    const run = withRun
        ? new BundleVersionSwitchRunService(
              store,
              usage,
              entitlements,
              null,
              contractFreeze,
              charges,
              audit,
              // Nothing that holds the version, and no retirement.
              ...Array(7).fill(null),
              lock,
          )
        : null;
    const offers = new BundleVersionOfferService(
        store,
        catalogue,
        plansAhead,
        blocked,
        run,
        { of: async () => told },
        settings,
        entitlements,
        planSteps,
    );
    const switches = new BundleVersionSwitchService(
        offers,
        usage,
        store,
        contractFreeze,
        charges,
        settings,
        null,
        null,
        lock,
    );
    return {
        offers,
        switches,
        run,
        lock,
        store,
        usage,
        catalogue,
        subscriptions,
        frozen,
        agreements,
        invalidated,
        recorded,
        asked,
        askedWhileOn,
        audited,
    };
}

/** The booking `id` as the store holds it now. */
export const bookingIn = (world, id) => world.store.rows.find((row) => row.id === id);

/** What `offers.offerFor` answers for the booking of `tenantId` at `at`. */
export async function offerOf(world, tenantId = 't1', at = NOW) {
    const sub = await world.usage.findForTenant(tenantId);
    return world.offers.offerFor(tenantId, sub, bookingIn(world, `sb-${tenantId}`), at);
}

/** The retirement of Reports v1 told to the booking of `tenantId`, onto `replacement` on 1 December. */
export function toldOnto(replacement, tenantId = 't1', retired = BOOKED.id) {
    return {
        subscriptionBundleId: `sb-${tenantId}`,
        retiredBundleVersionId: retired,
        replacementBundleVersionId: replacement,
        effectiveAt: '2026-12-01T00:00:00.000Z',
    };
}
