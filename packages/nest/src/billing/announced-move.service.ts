// What a retirement's move was to do from its date on, for a tenant who leaves
// the version before any run could make it: what the subscriber was told their
// plan costs then, what each add-on would have cost beside the replacement, and
// which add-ons the replacement includes. Weighed as the move itself weighs
// them (`addOnsOfAScheduledChange`), so a tenant is charged and told the same
// whether it was made or not.
//
// Asked by the account, for what it charges, and by whoever makes the change
// that takes the move's place, for what it ends. It reads and writes nothing, and
// it reads no account: the account asks it.

import { Inject, Injectable, Optional } from '@nestjs/common';
import { assertBillingCycle } from '@saasicat/core';
import type {
    BillingCycle,
    BundleRepository,
    PlanCatalogSettings,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionNoticeRecord,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TransactionContext,
    VersionRetiredNotice,
} from '@saasicat/core';
import { installationZoneOf } from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { planNamed } from './add-on-covered.js';
import { addOnsOfAScheduledChange, type MoveLeftBehind } from './add-ons-a-plan-change-ends.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import type {
    AnnouncedPrices,
    MissedMove,
    NetPerRhythm,
} from './charges/a-move-that-comes-no-more.js';
import { standingNamesFrom } from './coverage-by-todays-names.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { dueRetirementMovesOf, toldBundleRetirementNotices } from './retirement-notices.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** The account of a tenant whose move was never made, as the add-ons of it are read. */
export interface AccountLeftBehind {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscription: SubscriptionUsageRecord;
    /** Every booking of the subscription, ended ones included. */
    readonly bookings: readonly SubscriptionBundleRecord[];
    /** Every notice the subscription was told. */
    readonly told: readonly SubscriptionNoticeRecord[];
}

/** The due move of a plan a change takes the place of: what it was to end, and what it announced. */
export interface PlanMoveLeftBehind extends MoveLeftBehind {
    /** The version left, with the price told for the plan; the add-ons are not priced here. */
    readonly missed: MissedMove;
}

/** An add-on the replacement includes, and when the move was to end it. */
export interface AddOnEndedByTheMove {
    readonly subscriptionBundleId: string;
    readonly at: Date;
}

@Injectable()
export class AnnouncedMoveService {
    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>,
        // Optional: without notices no retirement was told, and no move is due.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<
            SubscriptionNoticeRepository,
            'listForSubscription'
        > | null = null,
        // Optional: without bookings and their versions nothing runs beside the plan.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<SubscriptionBundleRepository, 'endNow'> | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: Pick<BundleRepository, 'findVersionById'> | null = null,
        // Optional: without the catalogue the replacement is named by its key.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'standingNames'> | null = null,
        // Optional only so that the service can be built without; the platform
        // always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
    ) {}

    /**
     * The move due on `tenantId` at `now` that a change taking the tenant off
     * the version takes the place of; null where none is.
     */
    async leftBehindOn(tenantId: string, now: Date): Promise<PlanMoveLeftBehind | null> {
        if (!this.notices) return null;
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) return null;
        const [due] = dueRetirementMovesOf(
            await this.notices.listForSubscription(sub.id),
            sub,
            now,
        );
        if (!due) return null;
        const leftBehind = await this.asLeftBehind(due);
        const missed = {
            planVersionId: due.retired.planVersionId,
            from: leftBehind.at,
            retirementId: due.retirementId,
            announced: { plan: due.replacement, addOns: new Map() },
        };
        return { ...leftBehind, missed };
    }

    /**
     * What `notice` announced from its date on: the prices of the replacement as
     * the subscriber was told, and what each of `bundleVersionIds` costs beside
     * its plan. Read on `tx` where the caller holds one.
     */
    async pricesOf(
        { replacement }: VersionRetiredNotice,
        bundleVersionIds: Iterable<string>,
        tx?: TransactionContext,
    ): Promise<AnnouncedPrices> {
        const addOns = new Map<string, NetPerRhythm>();
        for (const id of bundleVersionIds) {
            const version = await this.bundles?.findVersionById(id, tx);
            if (!version) continue;
            const netIn = (rhythm: BillingCycle) =>
                resolveBundlePriceNet(version, replacement.planKey, rhythm);
            addOns.set(id, { monthlyNet: netIn('MONTHLY'), yearlyNet: netIn('YEARLY') });
        }
        return { plan: replacement, addOns };
    }

    /**
     * Which bookings the move of `notice` was to end, and when, of those that ran
     * while the subscription was on the version retired after its date, which was
     * until `until`. One cut short by the end of the subscription or by the
     * change that left the version ran until then as far as this is concerned.
     */
    async endedBy(
        notice: VersionRetiredNotice,
        { tenantId, subscriptionId, subscription, bookings, told }: AccountLeftBehind,
        until: Date,
        tx?: TransactionContext,
    ): Promise<AddOnEndedByTheMove[]> {
        const { bundles } = this;
        const at = new Date(notice.effectiveAt);
        const ranThen = bookings.filter((booking) => {
            const endsAt = cancellationLandsAt(booking);
            return booking.startedAt < until && (endsAt === null || endsAt > at);
        });
        if (!bundles || ranThen.length === 0) return [];
        // The rhythm they were in then; once they have left, what they were told of it.
        const { billingCycle } =
            subscription.planVersion?.id === notice.retired.planVersionId ? subscription : notice;
        assertBillingCycle(billingCycle, `The subscription of tenant ${tenantId}`);
        const running = ranThen.map((booking) => {
            const endsAt = cancellationLandsAt(booking);
            return endsAt && endsAt >= until
                ? { ...booking, canceledAt: null, canceledEffectiveAt: null }
                : booking;
        });
        const { target } = await this.asLeftBehind(notice);
        const { addOnsEnding } = await addOnsOfAScheduledChange(
            {
                bookings: {
                    listActiveBySubscription: async (_id, asOf = at) =>
                        running.filter((booking) => {
                            const endsAt = cancellationLandsAt(booking);
                            return endsAt === null || endsAt > asOf;
                        }),
                    endNow: this.bookings?.endNow,
                },
                bundles: { findVersionById: (id) => bundles.findVersionById(id, tx) },
                charges: null,
                addOnsAhead: {
                    of: async () =>
                        toldBundleRetirementNotices(told).map((one) => ({
                            subscriptionBundleId: one.subscriptionBundleId,
                            retiredBundleVersionId: one.retired.bundleVersionId,
                            replacementBundleVersionId: one.replacement.bundleVersionId,
                            effectiveAt: one.effectiveAt,
                        })),
                },
                standingNames: await standingNamesFrom(this.entitlements),
            },
            {
                tenantId,
                // Told of the plan they are on, the retired version's: what an
                // add-on costs beside it decides which of two that hold each
                // other ends.
                subscription: {
                    id: subscriptionId,
                    plan: notice.retired.planKey,
                    billingCycle,
                },
                target,
                keepsVersion: false,
                at,
                until,
                chargeNet: 0,
                zone: installationZoneOf(this.settings),
            },
        );
        return addOnsEnding.map(({ subscriptionBundleId, endsAt }) => ({
            subscriptionBundleId,
            at: endsAt,
        }));
    }

    private async asLeftBehind({
        effectiveAt,
        replacement: { planKey, features },
    }: VersionRetiredNotice): Promise<MoveLeftBehind> {
        return {
            at: new Date(effectiveAt),
            target: { name: await planNamed(this.catalogs, planKey), features },
        };
    }
}
