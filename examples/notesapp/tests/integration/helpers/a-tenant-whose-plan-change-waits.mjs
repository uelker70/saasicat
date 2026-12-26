// A tenant of the notes app whose scheduled plan change comes due and cannot be
// made, and whose subscription ends a month later: `tenant-b` on PRO by the
// month with an add-on, moving to STARTER on 27 October 2026, for which the
// version of the add-on it booked has no price. It ends on 27 November, and its
// data is due for deletion on 27 December.
//
// Everything is done through the platform's services at the moment it would
// have happened, but for what the notes app has no code for: the version
// without a price, which no publication lets through, the subscription's row,
// and the renewal of its windows, which an application's own job writes.

import { createRequire } from 'node:module';

import { ENVIRONMENT } from './the-notes-apps-database.mjs';

const require = createRequire(import.meta.url);

export const TENANT = 'tenant-b';
/** What STARTER costs beside the add-on once somebody has given it that price. */
export const PRICE_BESIDE_STARTER = { planId: 'STARTER', monthlyNet: '8', yearlyNet: '80' };

const PRICE_BESIDE_PRO = { planId: 'PRO', monthlyNet: '6', yearlyNet: '60' };
const ZONE = 'Europe/Berlin';

export const MOMENTS = {
    started: new Date('2026-09-27T00:00:00+02:00'),
    scheduled: new Date('2026-10-12T10:00:00+02:00'),
    changeDue: new Date('2026-10-27T00:00:00+01:00'),
    renewed: new Date('2026-10-27T00:20:00+01:00'),
    changeTried: new Date('2026-10-27T01:00:00+01:00'),
    cancelled: new Date('2026-11-10T10:00:00+01:00'),
    ended: new Date('2026-11-27T00:00:00+01:00'),
    endRecorded: new Date('2026-11-27T00:05:00+01:00'),
};

/** The services of the platform started as `app` that this tenant's case is played through. */
export function platformOf(app) {
    const billing = require('@saasicat/nest/billing');
    return {
        addOns: app.get(billing.SubscriptionBundlesService),
        freeze: app.get(billing.CONTRACT_FREEZE_PORT_TOKEN),
        charges: app.get(billing.SubscriberChargeService),
        subscriptions: app.get(billing.SUBSCRIPTION_WRITE_PORT_TOKEN),
        changes: app.get(billing.PendingPlanMaterializationService),
        notMade: app.get(billing.ChangesNotMadeService),
        cancellations: app.get(billing.SubscriptionCancellationService),
        ends: app.get(billing.SubscriptionEndService),
        marks: app.get(billing.InstallationMarkService),
        deletions: app.get(billing.TenantDeletionService),
        reading: app.get(billing.TenantDeletionReadingService),
    };
}

/** Publishes a second version of the seeded add-on, sold beside PRO alone. */
async function versionWithoutAPriceForStarter(prisma) {
    const bundle = await prisma.bundle.findUniqueOrThrow({ where: { bundleKey: 'POWER_QUOTA' } });
    const first = await prisma.bundleVersion.findUniqueOrThrow({
        where: { bundleId_version: { bundleId: bundle.id, version: 1 } },
    });
    return prisma.bundleVersion.create({
        data: {
            bundleId: bundle.id,
            version: 2,
            baseVersionId: first.id,
            features: first.features,
            quotas: first.quotas,
            monthlyNet: null,
            yearlyNet: null,
            pricingOverrides: [PRICE_BESIDE_PRO],
            publishedAt: MOMENTS.started,
            changeNote: 'Sold beside PRO.',
        },
    });
}

/** Activates the subscription on PRO with its add-on, as the notes app's seed activates one. */
async function activate(prisma, platform, { bundleVersionId }) {
    const billing = require('@saasicat/nest/billing');
    const { columnsOfPeriodOpened } = require('@saasicat/core');
    const pro = await prisma.planVersion.findUniqueOrThrow({
        where: { planId_version: { planId: 'PRO', version: 1 } },
    });
    const window = billing.initialPeriodWindow(MOMENTS.started, 'MONTHLY', ZONE);
    const subscription = await prisma.subscription.create({
        data: {
            tenantId: TENANT,
            plan: 'PRO',
            billingCycle: 'MONTHLY',
            status: 'ACTIVE',
            planVersionId: pro.id,
            startedAt: MOMENTS.started,
            ...columnsOfPeriodOpened(window.start, window.end, ZONE),
        },
    });
    const booking = await platform.addOns.addBundleToSubscription({
        subscriptionId: subscription.id,
        bundleVersionId,
        currentPlanKey: 'PRO',
        planFeatures: pro.features,
        startedAt: MOMENTS.started,
        parentEndsAt: null,
        planCycle: 'MONTHLY',
        planPeriodStart: subscription.currentPeriodStart,
        planPeriodEnd: subscription.currentPeriodEnd,
        planCalendar: billing.billingCalendarOf(subscription),
        plansAhead: [],
    });
    await platform.freeze.freezeOnPlanChange(TENANT, 'PRO', 'MONTHLY', MOMENTS.started, null);
    await platform.charges.recordDueCharges(TENANT, MOMENTS.started);
    return { subscriptionId: subscription.id, bookingId: booking.id };
}

/** Schedules the change to STARTER, as code of an application's own does: the preview refuses it. */
async function scheduleTheChange(prisma, platform, bookingId) {
    const starter = await prisma.planVersion.findUniqueOrThrow({
        where: { planId_version: { planId: 'STARTER', version: 1 } },
    });
    const agreed = await prisma.subscriptionBundle.findUniqueOrThrow({ where: { id: bookingId } });
    const { claimed } = await platform.subscriptions.schedulePlanChange(TENANT, {
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: MOMENTS.changeDue,
        pendingChangeVersionId: starter.id,
        pendingAgreement: {
            termsVersion: agreed.agreedTermsVersion,
            cancellationNoticeDays: agreed.agreedCancellationNoticeDays ?? 0,
            agreedAt: MOMENTS.scheduled,
        },
        expectedCanceledAt: null,
    });
    if (!claimed) throw new Error('The change to STARTER was not scheduled.');
}

/** Moves the windows on at `now`, as the guide has an application's renewal job do it. */
async function renew(prisma, platform, subscriptionId, now) {
    const { computeNextBundlePeriod, computeNextPeriod } = require('@saasicat/nest/billing');
    await platform.charges.recordDueCharges(TENANT, now);
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    const window = computeNextPeriod(row, now);
    if (!window) throw new Error('The subscription had no period to move on to.');
    const plan = await prisma.subscription.update({ where: { id: row.id }, data: window });
    const bookings = await prisma.subscriptionBundle.findMany({ where: { subscriptionId } });
    for (const booking of bookings) {
        const next = computeNextBundlePeriod(
            booking,
            { ...plan, endsAt: plan.canceledEffectiveAt },
            now,
        );
        if (!next) throw new Error('The add-on had no period to move on to.');
        await prisma.subscriptionBundle.update({ where: { id: booking.id }, data: next });
    }
    await platform.charges.recordDueCharges(TENANT, now);
}

/**
 * Brings `tenant-b` to the state it is in after 27 November 2026, on a database
 * freshly seeded and marked as this installation's: its change due since
 * 27 October and refused by each run, its subscription over and its deletion
 * day set.
 */
export async function aTenantWhosePlanChangeWaits(prisma, platform) {
    const administrator = await prisma.user.findFirstOrThrow({ where: { tenantId: TENANT } });
    const actor = {
        userId: administrator.id,
        email: administrator.email,
        source: 'web',
        context: 'session',
    };
    await platform.marks.mark(ENVIRONMENT.SAASICAT_INSTALLATION, actor);

    const unpriced = await versionWithoutAPriceForStarter(prisma);
    const { subscriptionId, bookingId } = await activate(prisma, platform, {
        bundleVersionId: unpriced.id,
    });
    await scheduleTheChange(prisma, platform, bookingId);
    await renew(prisma, platform, subscriptionId, MOMENTS.renewed);
    await platform.changes.materializeDuePlanChanges(MOMENTS.changeTried);
    // After the change's date: declared before it, the cancellation would land
    // on it and settle the change.
    await platform.cancellations.declare(TENANT, {}, actor, MOMENTS.cancelled);
    // Ending the contract, the platform compares its end with its own clock, by
    // which it is over; on the day of the cancellation it was still in force.
    await prisma.subscriptionContract.updateMany({
        where: { tenantId: TENANT, status: 'terminated' },
        data: { status: 'active' },
    });
    await platform.ends.recordEnded(MOMENTS.endRecorded);
    return { subscriptionId, bookingId, bundleVersionId: unpriced.id };
}

/**
 * Gives the version booked the price it lacks. Written into its row: a version
 * that is published and booked takes no edit through the catalogue.
 */
export async function priceTheAddOnBesideStarter(prisma, bundleVersionId) {
    await prisma.bundleVersion.update({
        where: { id: bundleVersionId },
        data: { pricingOverrides: [PRICE_BESIDE_PRO, PRICE_BESIDE_STARTER] },
    });
}

/** What the account of `tenant-b` was charged from `from` on, the add-on first. */
export async function chargedFrom(prisma, from) {
    const entries = await prisma.subscriberLedgerEntry.findMany({
        where: { tenantId: TENANT, periodStart: { gte: from } },
        orderBy: [{ periodStart: 'asc' }, { source: 'asc' }],
    });
    return entries.map((entry) => ({
        source: entry.source,
        net: entry.amountNet.toFixed(2),
        from: entry.periodStart.toISOString(),
        until: entry.periodEnd.toISOString(),
    }));
}
