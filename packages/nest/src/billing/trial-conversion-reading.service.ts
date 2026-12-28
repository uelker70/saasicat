// Everything the conversion of a trial is decided from (`trial-conversion.ts`),
// read through the installation's own ports. Read and nothing else: what it
// means is the decision's, which is a function of what is read here.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type BundleRepository,
    type PlanCatalogSettings,
    type PlanRepository,
    type SubscriptionBundleRepository,
    type SubscriptionContractRepository,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { planNamed } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import { featuresKeptPast } from './add-on-version-at.js';
import { isMovedBy } from './contract-ahead.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import { versionTheChangeBinds } from './features-the-change-binds.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { retiredBundleVersionsOf } from './retirement-notices.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import type {
    BookingToConvert,
    PlanVersionToConvertTo,
    TrialToConvert,
} from './trial-conversion.js';

@Injectable()
export class TrialConversionReadingService {
    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: Pick<TenantSubscriptionWritePort, 'bindsPlanVersion'>,
        // Optional: without it a plan is named by its key.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // Optional: without the file's settings the installation counts in UTC.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Optional: the version a scheduled change binds is read here, or from
        // the catalogue where nothing reads versions.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        // Both optional, and bound together: without bookings no add-on runs.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Optional: an installation without contracts converts without one.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
        // Both optional: where add-on versions are retired, what a booking told
        // of it moves to, and the retirement that moved it.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
        // The names the plan and the add-ons are weighed by. Provided wherever
        // this module is; null only in a service constructed directly.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: NamesOfFeatures | null = null,
    ) {}

    /** Whether the installation reads bookings; without them the decision reads none beside any trial. */
    get readsBookings(): boolean {
        return this.bookings !== null;
    }

    /** The end of the trial `tenantId` is or was in, or null where it has none. */
    async trialEndOf(tenantId: string): Promise<Date | null> {
        return (await this.subscriptions.findForTenant(tenantId))?.trialEndsAt ?? null;
    }

    /** The trial of `tenantId` as it stands. Of any other subscription only it and its contracts are read. */
    async read(tenantId: string): Promise<TrialToConvert> {
        const subscription = await this.subscriptions.findForTenant(tenantId);
        const isTrial = subscription?.status === 'TRIAL';
        const standingNames = await standingNamesFrom(this.entitlements);
        return {
            tenantId,
            subscription,
            planName: subscription ? await planNamed(this.catalogs, subscription.plan) : '',
            changeBinds: isTrial ? await this.changeOf(subscription) : null,
            contracts: (await this.contracts?.list({ tenantId })) ?? null,
            bookings: isTrial ? await this.bookingsOf(subscription, standingNames) : [],
            standingNames,
            bindsPlanVersion: this.writes.bindsPlanVersion !== false,
            timeZone: installationZoneOf(this.settings),
        };
    }

    private async changeOf(
        subscription: SubscriptionUsageRecord,
    ): Promise<PlanVersionToConvertTo | null> {
        const { pendingPlan } = subscription;
        const binds = await versionTheChangeBinds(subscription, {
            plans: this.plans,
            catalogs: this.catalogs,
        });
        if (!pendingPlan || !binds) return null;
        return {
            id: binds.id,
            name: await planNamed(this.catalogs, pendingPlan),
            features: binds.features,
        };
    }

    /**
     * Every booking of the subscription, ended ones included, each on the
     * version it is on: a contract line is told apart from one agreed beyond
     * the bookings by the booking that ended. None where the port names no
     * subscription id: without one the conversion is refused.
     */
    private async bookingsOf(
        { id, trialEndsAt }: SubscriptionUsageRecord,
        standingNames: StandingNames,
    ): Promise<BookingToConvert[]> {
        if (!this.bookings || !trialEndsAt || !id) return [];
        const bookings = await this.bookings.listBySubscription(id);
        if (bookings.length === 0) return [];
        const bundles = this.bundles;
        if (!bundles) {
            throw new Error(
                `Subscription ${id} has add-ons booked, and nothing reads their versions: ` +
                    '`bundleRepository` is bound beside `subscriptionBundleRepository`.',
            );
        }
        const ahead = (await this.addOnsAhead?.of(id)) ?? [];
        const moves = retiredBundleVersionsOf((await this.notices?.listForSubscription(id)) ?? []);
        return Promise.all(
            bookings.map(async (booking) => {
                const version = await bundles.findVersionById(booking.bundleVersionId);
                if (!version) {
                    // Left out, it would run on and never be charged.
                    throw new Error(
                        `Add-on version '${booking.bundleVersionId}' is booked and cannot be read.`,
                    );
                }
                return {
                    booking,
                    version,
                    keeps: await featuresKeptPast(bundles, booking, {
                        at: trialEndsAt,
                        told: ahead,
                        features: version.features,
                        standingNames,
                    }),
                    movedBy: moves.find((move) => isMovedBy(move, booking))?.retirementId,
                };
            }),
        );
    }
}
