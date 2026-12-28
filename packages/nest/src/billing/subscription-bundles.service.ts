// SubscriptionBundlesService — domain layer over the
// `subscription_bundles` junction.
//
// Responsibilities:
//   1. `addBundleToSubscription`: checks that the bundle is still in the
//      catalogue and the version on sale + that it can run beside the plan,
//      and beside every plan the subscription is set to move to (allowed,
//      priced in its rhythm, no longer rhythm than the plan's) + that it adds
//      a feature the plan and the other running add-ons do not hold + that
//      one of them brings each feature it needs and does not bring itself +
//      idempotency (no second running booking of the same bundle, whichever version
//      either names); sets the minimum-term default (none, configurable via
//      token).
//   2. `cancelBundleFromSubscription`: computes
//      `canceledEffectiveAt = max(end of the period that runs, minimumTermEndsAt)`
//      — the booking thus stays active until the later of the two limits.
//
// Deliberately free of the Subscription repo: the caller (tenant self-service
// controller, onboarding service, admin endpoint) provides the domain
// data (`currentPlanKey`, the subscription's row) itself. This keeps the
// service trivially isolatable in tests and without a tenant lookup.

import {
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    BillingCycle,
    BundleRepository,
    BundleStanding,
    BundleVersionRow,
    CatalogEntryRepository,
    PlanCatalogSettings,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionBundleView,
    TransactionContext,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import type { BillingCalendar } from './billing-period.js';
import { SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { bundleFirstPeriodEnd, DEFAULT_BUNDLE_MINIMUM_TERM_MONTHS } from './bundle-period.js';
import { landsElsewhereThanShown } from './cancellation-terms-changed.js';
import {
    addOnAlreadyBooked,
    runningBundleVersions,
    stayingBundleVersionsToday,
} from './add-on-already-booked.js';
import {
    addOnCovered,
    addOnStanding,
    coveredRefusal,
    planNamed,
    plansAheadNamed,
    type ChosenAddOn,
    type PlanNamed,
} from './add-on-covered.js';
import {
    dependencyRefusal,
    featureNeedsOf,
    lackingInSelection,
    missingDependenciesOf,
    type FeatureNeeds,
    type GrantsOfTenants,
    type SuppliersOfFeatures,
} from './add-on-dependencies.js';
import {
    addOnMisfits,
    misfitRefusal,
    plansAheadRefusals,
    type PlanAhead,
    type PlanBeside,
    type WhatLiesAhead,
} from './add-on-fits-plan.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import {
    endedEarlierToday,
    endOfTheBookingsPeriodNow,
    periodOfTheBookingEndedToday,
    type PlanOfABooking,
} from './period-running-now.js';
import {
    coveredBundlesInSelection,
    standingNamesFrom,
    type NamesOfFeatures,
} from './coverage-by-todays-names.js';
import {
    BUNDLE_REPOSITORY_TOKEN,
    CATALOG_ENTRY_REPOSITORY_TOKEN,
} from '../catalog/catalog.tokens.js';
import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import {
    bundleVersionNotFound,
    bundleVersionNotOnSale,
    type BundleBookingRefusal,
} from './bundle-version-not-on-sale.js';
import { BILLING_ERROR_CODES, calendarMonthsAfterInZone, installationZoneOf } from '@saasicat/core';
import {
    SELF_SERVICE_BLOCKED_BUNDLES_TOKEN,
    type SelfServiceBlockedBundles,
} from './self-service-policy.js';
import {
    SUBSCRIPTION_BUNDLE_CONFIG_TOKEN,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
} from './subscription-bundles.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';

export interface SubscriptionBundleConfig {
    /**
     * Default minimum term in months on `add`. Default = 0 — no commitment,
     * so an add-on can be cancelled to its own period end. An operator who
     * wants one configures it.
     */
    defaultMinimumTermMonths?: number;
}

export interface AddBundleToSubscriptionInput {
    subscriptionId: string;
    bundleVersionId: string;
    /** PlanKey of the current subscription for the plan-compatibility check. */
    currentPlanKey: string;
    /**
     * The features of the plan version the subscription is bound to
     * (`SC-SUB-024`, `SubscriptionUsageRecord.planVersion.features`) — what
     * the tenant booked, not the version on sale and not a plan a trial, a
     * pilot or a wait on sales grants over it.
     *
     * Required rather than optional, like `parentEndsAt`: an add-on is measured
     * against the plan it runs beside, and a caller that left them out would
     * measure it against a plan with nothing in it.
     */
    planFeatures: readonly string[];
    /** Default = now (service time). */
    startedAt?: Date;
    /**
     * Override for the minimum term (months). Default = the configured
     * `defaultMinimumTermMonths`, which is none unless an operator sets one.
     * `0` explicitly means "no minimum term" (`minimumTermEndsAt = null`).
     */
    minimumTermMonths?: number;
    /**
     * When the parent subscription ends, or null while it runs on.
     *
     * A bundle cannot commit past the subscription that pays for it. With a
     * cancellation outstanding, a twelve-month default term on a subscription
     * ending in three weeks binds a customer to something that has three weeks
     * left to give — and once the parent ends, entitlement resolution grants
     * nothing through it.
     *
     * Required rather than optional: a caller that omits it commits the
     * customer for longer than the contract can deliver, and the omission is
     * invisible.
     */
    parentEndsAt: Date | null;
    /**
     * The plan's rhythm, its current period end, and the day it is billed on.
     *
     * A bundle runs in step with the plan that pays for it: its periods end on
     * the plan's day, and its first one is short. Aligned here, at booking,
     * rather than trimmed when the plan ends — a trim means somebody was
     * committed to more than they received, and then owed the difference.
     *
     * The plan's cycle is also the ceiling for the bundle's: a bundle may run
     * in a shorter rhythm, never a longer one.
     */
    planCycle: BillingCycle;
    /** When the plan's current period began, if it has one. */
    planPeriodStart: Date | null;
    planPeriodEnd: Date | null;
    /** The calendar of the plan's window, its day resolved (`resolvePlanCalendar`). */
    planCalendar: BillingCalendar;
    /** The bundle's own rhythm. Defaults to the plan's. */
    billingCycle?: BillingCycle;
    /**
     * What decides whether the add-on has the features it needs
     * (`SubscriptionBundlesService.featureNeedsOf`), read before the lock by a
     * caller that books on a transaction: it is read on none. Left out, the
     * booking reads it itself, without the features agreed for the tenant
     * alone, since it is not told whose subscription it books on.
     */
    featureNeeds?: FeatureNeeds;
    /**
     * The names by which the add-on is weighed against the plan and the other
     * add-ons (`SubscriptionBundlesService.standingNames`), read before the
     * lock like `featureNeeds`. Left out, the booking reads them itself.
     */
    standingNames?: StandingNames;
    /**
     * The versions of the add-ons booked with this one on the same
     * transaction, all of them or none: each may bring what another needs,
     * whichever is written first. None unless named.
     */
    bookedWith?: readonly string[];
    /**
     * The plans the subscription is already set to move to — a scheduled
     * change, a retirement it has been told of — each from when it moves.
     *
     * Required rather than optional, like `parentEndsAt`: a booking made after
     * a change was scheduled has to run on the plan that change moves to, and
     * a caller that leaves the list out books an add-on onto a plan it was
     * never sold for without anything saying so. An empty list says nothing
     * is scheduled.
     */
    plansAhead: readonly PlanAhead[];
}

/** A booking of each add-on chosen together: everything a booking names but the add-ons. */
export type AddOnSelectionInput = Omit<
    AddBundleToSubscriptionInput,
    'bundleVersionId' | 'bookedWith'
>;

export interface CancelBundleFromSubscriptionInput {
    /** The tenant the caller acts for, whose cached entitlements are dropped once the cancellation is written. */
    tenantId: string;
    /** The subscription the caller acts for; a booking of another reads as not found. */
    subscriptionId: string;
    subscriptionBundleId: string;
    /** Default = now. */
    canceledAt?: Date;
    /**
     * Whether the minimum term lapses: while an add-on retirement the
     * subscription was told of is still to take effect, the booking may be
     * cancelled without it (`SC-BUN-045`) — the term is what the operator is
     * changing.
     */
    minimumTermLapses?: boolean;
    /**
     * The subscription the booking runs beside, as its row stands. The
     * cancellation takes effect at the end of the period the booking is in at
     * `now` (`endOfTheBookingsPeriodNow`), or of its minimum term where that is
     * later; immediately where neither has one. On the day a period ended, and
     * before a renewal opened the next, at that end
     * (`periodOfTheBookingEndedToday`).
     *
     * Required: without it, a cancellation made before a late renewal would land
     * on a period that is over, and nothing would say so.
     */
    plan: PlanOfABooking;
    /**
     * The moment by the server's clock, which says what period runs, whatever
     * date the cancellation is declared for. Default = `canceledAt`.
     */
    now?: Date;
    /**
     * The date the page showed the add-on ends on, the preview's `effectiveAt`.
     * The booking is cancelled only while it ends then
     * (`landsElsewhereThanShown`). Left out, nothing is compared.
     */
    expectedEffectiveAt?: Date;
    /**
     * When the parent subscription ends, or null while it runs on.
     *
     * A bundle cannot be held past the plan that pays for it, and the term was
     * written at booking — before any cancellation declared since. Reading the
     * boundary here is what makes that harmless: no clamp at insert time can
     * see a cancellation that had not happened yet.
     */
    parentEndsAt: Date | null;
}

export interface ReactivateBundleInput {
    /** The subscription the caller acts for; a booking of another reads as not found. */
    subscriptionId: string;
    subscriptionBundleId: string;
    /**
     * The plan the subscription is on, its rhythm, when it ends, and the plans
     * it is already set to move to — what a booking is checked against.
     * Undoing a cancellation keeps the add-on running past the day it was
     * going to end, and a change scheduled or a retirement told in the
     * meantime may have been let through only because it was ending.
     */
    currentPlanKey: string;
    /** The features of the plan version the subscription is bound to, as for a booking. */
    planFeatures: readonly string[];
    planCycle: BillingCycle;
    parentEndsAt: Date | null;
    plansAhead: readonly PlanAhead[];
    /** What decides whether the add-on has the features it needs, as for a booking. */
    featureNeeds?: FeatureNeeds;
    /** The names by which the add-on is weighed against what runs beside it, as for a booking. */
    standingNames?: StandingNames;
}

/**
 * An add-on as a tenant's store shows it beside the subscription's plan: its
 * list price in both rhythms, resolved for that plan — `null` where none is
 * maintained, which the booking refuses with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`
 * — and how much of it the plan and the add-ons running hold already.
 */
export interface BundleOnThePlan {
    monthlyNet: number | null;
    yearlyNet: number | null;
    standing: BundleStanding;
}

@Injectable()
export class SubscriptionBundlesService {
    private readonly defaultMinTermMonths: number;

    constructor(
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly repo: SubscriptionBundleRepository,
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository,
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_CONFIG_TOKEN)
        config: SubscriptionBundleConfig = {},
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_BUNDLES_TOKEN)
        private readonly blockedBundles: SelfServiceBlockedBundles | null = null,
        // What a booking records as agreed, for a contract written for it
        // later, and the zone a refusal's days and a minimum term's end are
        // read in. Optional only so a test can build the service directly.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings:
            (AgreementSettings & Pick<PlanCatalogSettings, 'timeZone'>) | null = null,
        // Where a refusal and the store read the name of the plan; by its key
        // without (`planNamed`).
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // What caches a tenant's limits, and says which features it has beside
        // its plan and its add-ons. Without it nothing is cached, and only the
        // plan and the add-ons bring any.
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements:
            | (Pick<EntitlementService, 'invalidateTenant'> & GrantsOfTenants & NamesOfFeatures)
            | null = null,
        // What each feature needs, as the preview reads it; without it no
        // add-on is held to need any.
        @Optional()
        @Inject(CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntries: Pick<CatalogEntryRepository, 'listFeatures'> | null = null,
    ) {
        this.defaultMinTermMonths =
            config.defaultMinimumTermMonths ?? DEFAULT_BUNDLE_MINIMUM_TERM_MONTHS;
    }

    /** All bundle bookings of a subscription (for the "My Bundles" page). */
    /**
     * The tenant's bookings, with the price each one is actually billed at.
     *
     * `planKey` is required because a price is not a property of a bundle
     * alone: a `BundlePricingOverride` can set a different one per plan, and
     * the rhythm decides which of the two figures applies. Returning the base
     * monthly price regardless — which this did until 2026-08-27 — puts a
     * number on the tenant's screen that nobody is charged, and on a yearly
     * booking it was out by whatever the yearly price is.
     */
    async listForSubscription(
        subscriptionId: string,
        planKey: string,
        planCycle: BillingCycle,
    ): Promise<SubscriptionBundleView[]> {
        const records = await this.repo.listBySubscription(subscriptionId);
        // Label, key and price come from the booked BundleVersion: the catalogue
        // leaves out filtered and superseded versions, and without a label the
        // page can call the booking no more than an add-on.
        return Promise.all(
            records.map(async (r) => {
                const [bv, pending] = await Promise.all([
                    this.bundles.findVersionById(r.bundleVersionId),
                    r.pendingBundleVersionId
                        ? this.bundles.findVersionById(r.pendingBundleVersionId)
                        : null,
                ]);
                // A booking made before the column existed took the plan's
                // rhythm, because that was the only thing it could take.
                const cycle = r.billingCycle ?? planCycle;
                return {
                    ...r,
                    bundleKey: bv?.bundleKey ?? null,
                    label: bv?.label ?? null,
                    priceNet: bv ? resolveBundlePriceNet(bv, planKey, cycle) : null,
                    pendingVersion: pending?.version ?? null,
                };
            }),
        );
    }

    /**
     * The given bundle versions as the store of the subscription
     * `subscriptionId`, on `plan`, shows them: prices in both rhythms resolved
     * for the plan, and what the plan's bound version and the add-ons running
     * hold of each.
     *
     * The public catalogue cannot answer this: it has no tenant and therefore
     * no plan, so it serves the base prices and a bundle priced only through an
     * override reads as having no price at all. A tenant UI that treated those
     * fields as final hid such a bundle behind "not available in this rhythm"
     * while the booking would have gone through. Nor can a browser judge what
     * is covered: it knows what the tenant is granted, which a trial, a pilot
     * or a wait on sales sets apart from the plan booked, and a booking is
     * judged against the plan booked.
     */
    async resolvePricesFor(
        plan: Pick<PlanBeside, 'planKey' | 'features'>,
        subscriptionId: string,
        bundleVersionIds: string[],
    ): Promise<Record<string, BundleOnThePlan>> {
        const running = await runningBundleVersions(this.repo, this.bundles, subscriptionId);
        const named: PlanNamed = {
            name: await planNamed(this.catalogs, plan.planKey),
            features: plan.features,
        };
        const standingNames = await this.standingNames();
        const entries = await Promise.all(
            bundleVersionIds.map(async (id) => {
                const bv = await this.bundles.findVersionById(id);
                // Only what the tenant could have been shown. The caller names
                // ids, and an authenticated tenant can name one that never
                // appeared in their catalogue — a draft, a version that is not
                // on sale, or one whose bundle has been deleted — and would
                // then be told its plan-specific pricing.
                if (!bv) return null;
                const bundle = await this.bundles.findById(bv.bundleId);
                if (bundleVersionNotOnSale(bv, bundle, new Date()) !== null) return null;
                const entry: BundleOnThePlan = {
                    monthlyNet: resolveBundlePriceNet(bv, plan.planKey, 'MONTHLY'),
                    yearlyNet: resolveBundlePriceNet(bv, plan.planKey, 'YEARLY'),
                    standing: addOnStanding(standingNames, bv, named, running),
                };
                return [id, entry] as const;
            }),
        );
        return Object.fromEntries(entries.filter((entry) => entry !== null));
    }

    /**
     * The name of each add-on version of `bundleVersionIds` the catalogue
     * holds, by the version's id — on sale or not, so an add-on that was not
     * booked can be named to whoever chose it.
     */
    async namesOf(bundleVersionIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
        const versions = await Promise.all(
            bundleVersionIds.map((id) => this.bundles.findVersionById(id)),
        );
        return new Map(
            versions.flatMap((version) => (version ? [[version.id, version.label]] : [])),
        );
    }

    /** The needs an add-on of `tenantId` is judged by, for a booking under a lock (`featureNeedsOf`). */
    featureNeedsOf(tenantId: string | null): Promise<FeatureNeeds> {
        return featureNeedsOf(tenantId, this.catalogEntries, this.entitlements);
    }

    /** The names an add-on is weighed by, for a booking under a lock (`standingNamesFrom`). */
    standingNames(): Promise<StandingNames> {
        return standingNamesFrom(this.entitlements);
    }

    /**
     * Books `input`, judged against the bookings running as `tx` reads them,
     * and written on it, where given: the route books under the lock on the
     * subscription (`BookingLock`), and what it judges and writes is then what
     * a conclusion waiting for that lock reads. Without `tx` — a seed, a test —
     * on the store's own connection.
     */
    async addBundleToSubscription(
        input: AddBundleToSubscriptionInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const bundleVersion = await this.bundles.findVersionById(input.bundleVersionId, tx);
        if (!bundleVersion)
            throw new NotFoundException(bundleVersionNotFound(input.bundleVersionId));
        const surroundings = await this.surroundingsOf(input, tx);
        const refusal =
            (await this.bookingRefusal(bundleVersion, input, surroundings)) ??
            (await this.dependencyRefusalOf(bundleVersion, input, surroundings, tx));
        if (refusal) throw new UnprocessableEntityException(refusal);

        const billingCycle = input.billingCycle ?? input.planCycle;
        const startedAt = input.startedAt ?? new Date();
        const currentPeriodEnd = bundleFirstPeriodEnd({
            startedAt,
            cycle: billingCycle,
            planPeriodStart: input.planPeriodStart,
            planPeriodEnd: input.planPeriodEnd,
            planCalendar: input.planCalendar,
        });
        const minimumTermMonths = input.minimumTermMonths ?? this.defaultMinTermMonths;
        // Clamped to the parent's end rather than refused there. A customer who
        // has cancelled for the end of the month may still want a bundle for
        // this month, and the bundle price is per period rather than per term —
        // so a shorter commitment cannot overcharge them, it only stops binding
        // them beyond what they can use.
        //
        // A minimum term ends on the day of the month it began on in the
        // installation's zone, or on the last day of a month too short for it.
        const minimumTermEndsAt = clampToParent(
            minimumTermMonths > 0
                ? calendarMonthsAfterInZone(
                      startedAt,
                      minimumTermMonths,
                      installationZoneOf(this.settings),
                  )
                : null,
            input.parentEndsAt,
        );

        return this.repo.add(
            {
                subscriptionId: input.subscriptionId,
                bundleVersionId: input.bundleVersionId,
                startedAt,
                minimumTermEndsAt,
                billingCycle,
                // Both ends together or neither. A start without an end is a window
                // that cannot be reasoned about: it is not running (nothing says
                // when it stops) and it is not absent (something is written), and
                // every reader would have to pick one. A booking made while its plan
                // had no period has no period of its own either, and says so.
                currentPeriodStart: currentPeriodEnd === null ? null : startedAt,
                currentPeriodEnd,
                // In the plan's rhythm: the contract the booking is written into
                // is the plan's, and its notice is that rhythm's.
                agreement: agreementNamed(this.settings, input.planCycle, new Date()),
            },
            tx,
        );
    }

    /**
     * Cancels the booking for the end of the period it is in, as `input`
     * reads it. Refused with `SUBSCRIPTION_CHANGED`, nothing written, where that
     * is another date than the page showed, and where a renewal or a change made
     * at once moves the booking on to another period before it is written; asked
     * again, it is decided on that one.
     */
    async cancelBundleFromSubscription(
        input: CancelBundleFromSubscriptionInput,
    ): Promise<SubscriptionBundleRecord> {
        const existing = await this.ownBooking(input.subscriptionId, input.subscriptionBundleId);
        if (existing.canceledAt !== null) {
            throw new UnprocessableEntityException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED, {
                    subscriptionBundleId: input.subscriptionBundleId,
                }),
            );
        }

        const canceledAt = input.canceledAt ?? new Date();
        const now = input.now ?? canceledAt;
        const minimumTermEndsAt = input.minimumTermLapses ? null : existing.minimumTermEndsAt;
        const timeZone = installationZoneOf(this.settings);
        const endedToday = periodOfTheBookingEndedToday(
            { ...existing, minimumTermEndsAt },
            input.plan,
            now,
            timeZone,
        );
        // A date the caller names for a later day is not that period's last one.
        // Later on the same day it still is: a browser's clock may run ahead.
        const namesALaterDay =
            endedToday !== null &&
            canceledAt > now &&
            !endedEarlierToday(endedToday, canceledAt, timeZone);
        const canceledEffectiveAt = resolveBundleCancelEffectiveAt({
            canceledAt,
            // The booking's own period, not the plan's. A monthly bundle beside
            // a yearly plan ends its month long before the plan ends its year,
            // and reading the plan's boundary kept such a booking committed —
            // and billed — until the annual renewal. The plan's boundary is the
            // fallback for a booking made before bundles had periods, which is
            // what those were billed against.
            currentPeriodEnd: endOfTheBookingsPeriodNow(existing, input.plan, now),
            endedToday: namesALaterDay ? null : endedToday,
            minimumTermEndsAt,
            parentEndsAt: input.parentEndsAt,
        });

        // A dialog can stay open across a renewal or a change made in another
        // tab: the add-on is paid for longer by then, and ends on a day nobody
        // confirmed.
        if (landsElsewhereThanShown(input.expectedEffectiveAt ?? null, canceledEffectiveAt, now)) {
            throw new ConflictException(SUBSCRIPTION_CHANGED);
        }
        // A booking cancelled or removed in the meantime is refused with the
        // code the checks above give. One whose period moved on is not decided
        // again: the end was dated by the period read, and a change made at once
        // charges the next one and opens it, so this end would take a month that
        // is paid.
        const cancelled = await answeringRefusals(
            () =>
                this.repo.cancel(input.subscriptionBundleId, {
                    canceledAt,
                    canceledEffectiveAt,
                    whilePeriod: { currentPeriodEnd: existing.currentPeriodEnd },
                }),
            {
                [BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_VERSION_MOVED]: () =>
                    new ConflictException(SUBSCRIPTION_CHANGED),
            },
        );
        // Whoever cancels, the limits change where it takes effect at once,
        // and only a re-frozen contract would drop them otherwise — a trial
        // writes none.
        this.entitlements?.invalidateTenant(input.tenantId);
        return cancelled;
    }

    /**
     * "Undo cancellation" — only as long as the cancellation is not yet effective
     * (the bundle runs until `canceledEffectiveAt`). After that, re-booking is the way.
     *
     * Checked like a booking: the add-on has to be able to run beside the plan
     * and beside every plan the subscription is set to move to, and add
     * something to the plan and the other add-ons running, since it now runs
     * past the day it was going to end. The booking itself is not one of
     * those others. What it needs has to be there too, as for a booking.
     *
     * Where `tx` is given, the booking and the bookings running are read on
     * it and the undoing is written on it — as `addBundleToSubscription` is.
     */
    async reactivateBundle(
        input: ReactivateBundleInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const existing = await this.ownBooking(
            input.subscriptionId,
            input.subscriptionBundleId,
            tx,
        );
        if (existing.canceledAt === null) {
            throw new UnprocessableEntityException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_CANCELLED, {
                    subscriptionBundleId: input.subscriptionBundleId,
                }),
            );
        }
        if (existing.canceledEffectiveAt !== null && existing.canceledEffectiveAt <= new Date()) {
            throw new UnprocessableEntityException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE),
            );
        }
        const version = await this.bundles.findVersionById(existing.bundleVersionId, tx);
        if (!version) {
            throw new NotFoundException(bundleVersionNotFound(existing.bundleVersionId));
        }
        const surroundings = await this.surroundingsOf(input, tx);
        const refusal =
            whereItCannotRun(
                version,
                existing.billingCycle ?? input.planCycle,
                surroundings,
                installationZoneOf(this.settings),
            ) ?? (await this.dependencyRefusalOf(version, input, surroundings, tx));
        if (refusal) throw new UnprocessableEntityException(refusal);
        return this.repo.reactivate(input.subscriptionBundleId, tx);
    }

    /**
     * The add-ons of `bundleVersionIds`, chosen together and each to be booked
     * with `booking` — a sign-up —, that are not booked, each with its
     * refusal, keyed by version: first each its booking refuses on its own,
     * for the reason it would give were it chosen alone — not found, not on
     * sale, sold through a contract only, unable to run beside the plan,
     * booked already, covered by the plan and the add-ons running —; then
     * those that need a feature which the plan, the add-ons running and the
     * others chosen do not bring (`lackingInSelection`); then of
     * the rest those the plan and the others chosen cover, the members
     * `selectChargeableBundles` leaves out of the price a browser showed, so
     * the add-ons booked are the ones it charged for. Where two cover each
     * other, that rule drops the same one in the browser and here, since
     * neither orders them by anything but their version.
     *
     * One refused on its own, or for what it needs, covers nothing: taking part, it would drop an
     * add-on that can be booked and then be refused itself, and neither would
     * be booked.
     */
    async refusedInSelection(
        bundleVersionIds: readonly string[],
        booking: AddOnSelectionInput,
    ): Promise<ReadonlyMap<string, BundleBookingRefusal>> {
        const surroundings = await this.surroundingsOf(booking);
        const refused = new Map<string, BundleBookingRefusal>();
        const chosen: ChosenAddOn[] = [];
        for (const id of bundleVersionIds) {
            const version = await this.bundles.findVersionById(id);
            const refusal = version
                ? await this.bookingRefusal(version, booking, surroundings)
                : bundleVersionNotFound(id);
            if (refusal) refused.set(id, refusal);
            else if (version) {
                chosen.push({
                    bundleVersionId: version.id,
                    features: version.features,
                    label: version.label,
                });
            }
        }
        const lacking = lackingInSelection(
            chosen,
            suppliersIn(surroundings),
            booking.featureNeeds ?? (await this.featureNeedsOf(null)),
        );
        for (const [addOn, missing] of lacking) {
            const refusal = dependencyRefusal(missing);
            if (refusal) refused.set(addOn.bundleVersionId, refusal);
        }
        // What is left out here as covered takes nothing from the others: the
        // plan and those kept bring every feature it does.
        for (const { bundle, coverage } of coveredBundlesInSelection(
            surroundings.standingNames,
            booking.planFeatures,
            chosen.filter((addOn) => !lacking.has(addOn)),
        )) {
            refused.set(
                bundle.bundleVersionId,
                coveredRefusal(bundle.label, surroundings.plan.name, coverage),
            );
        }
        return refused;
    }

    /**
     * Why `version` cannot be booked as `booking` asks beside the add-ons
     * `running`, or null where it can — every check a booking makes before it
     * writes, in its order, but for what the add-on needs, which the others
     * chosen with it may bring; so a booking and a selection judged before its
     * bookings refuse the same add-ons for the same reasons.
     *
     * On sale by its window at the moment the booking starts, as the catalogue
     * shows it: a version whose start is still to come is refused, and a
     * superseded one is taken until its successor starts. Nor is any version
     * of a bundle that has been deleted, whatever its window says. Then the
     * self-service policy, which keeps add-ons sold through a contract out of
     * the store; then whether it can run beside the plans and adds anything
     * (`whereItCannotRun`); then whether the subscription has it already.
     */
    private async bookingRefusal(
        version: BundleVersionRow,
        booking: AddOnSelectionInput,
        surroundings: BookingSurroundings,
    ): Promise<BundleBookingRefusal | null> {
        const notOnSale = bundleVersionNotOnSale(
            version,
            await this.bundles.findById(version.bundleId),
            booking.startedAt ?? new Date(),
        );
        if (notOnSale) return notOnSale;
        if (this.blockedBundles?.bundleKeys?.includes(version.bundleKey)) {
            return codedError(BILLING_ERROR_CODES.BUNDLE_NOT_SELF_SERVICE, {
                bundleKey: version.bundleKey,
            });
        }
        // Refused here as well as in the preview, for the same reason the
        // publish gate refuses a priceless version: a booking with no price
        // hands the features over for nothing, one that adds nothing is paid
        // for twice, and the preview alone would be enforcement in the client.
        const cannotRun = whereItCannotRun(
            version,
            booking.billingCycle ?? booking.planCycle,
            surroundings,
            installationZoneOf(this.settings),
        );
        return (
            cannotRun ?? addOnAlreadyBooked(booking.subscriptionId, surroundings.running, version)
        );
    }

    /**
     * The refusal where `version` needs a feature that neither the plan, the
     * add-ons running nor those booked with it bring, or null.
     */
    private async dependencyRefusalOf(
        version: BundleVersionRow,
        input: Pick<AddBundleToSubscriptionInput, 'featureNeeds' | 'bookedWith'>,
        surroundings: BookingSurroundings,
        tx?: TransactionContext,
    ): Promise<BundleBookingRefusal | null> {
        const needs = input.featureNeeds ?? (await this.featureNeedsOf(null));
        const bookedWith = await Promise.all(
            (input.bookedWith ?? []).map((id) => this.bundles.findVersionById(id, tx)),
        );
        const { plan, addOns } = suppliersIn(surroundings);
        const beside = { plan, addOns: [...addOns, ...bookedWith.filter((one) => one !== null)] };
        return dependencyRefusal(missingDependenciesOf(version, beside, needs));
    }

    /**
     * What a booking on the subscription `of` names runs beside: its plan, by
     * the name the subscriber knows it by, the add-ons running, and what lies
     * ahead — read once for every add-on judged beside them, on `tx` where
     * given.
     */
    private async surroundingsOf(
        of: Pick<
            ReactivateBundleInput,
            | 'subscriptionId'
            | 'currentPlanKey'
            | 'planFeatures'
            | 'planCycle'
            | 'parentEndsAt'
            | 'plansAhead'
            | 'standingNames'
        >,
        tx?: TransactionContext,
    ): Promise<BookingSurroundings> {
        return {
            plan: {
                planKey: of.currentPlanKey,
                name: await planNamed(this.catalogs, of.currentPlanKey),
                billingCycle: of.planCycle,
                features: of.planFeatures,
            },
            running: await runningBundleVersions(this.repo, this.bundles, of.subscriptionId, tx),
            ahead: {
                plans: await plansAheadNamed(this.catalogs, of.plansAhead),
                staying: await stayingBundleVersionsToday(
                    this.repo,
                    this.bundles,
                    of.subscriptionId,
                    tx,
                ),
                parentEndsAt: of.parentEndsAt,
            },
            standingNames: of.standingNames ?? (await this.standingNames()),
        };
    }

    /**
     * The booking `subscriptionBundleId`, where it belongs to `subscriptionId`.
     *
     * A booking of another subscription reads as not found, as a missing one
     * does, so a request learns nothing about bookings that are not its own.
     */
    private async ownBooking(
        subscriptionId: string,
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const existing = await this.repo.findById(subscriptionBundleId, tx);
        if (!existing || existing.subscriptionId !== subscriptionId) {
            throw new NotFoundException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, {
                    subscriptionBundleId,
                }),
            );
        }
        return existing;
    }
}

/**
 * What a booking runs beside: the plan, by its name too, the add-ons running,
 * and what lies ahead — and the names all of them are weighed by.
 */
interface BookingSurroundings {
    readonly plan: PlanBeside & PlanNamed;
    readonly running: readonly BundleVersionRow[];
    readonly ahead: WhatLiesAhead;
    readonly standingNames: StandingNames;
}

/** What an add-on booked beside `surroundings` can take a feature it needs from. */
function suppliersIn({ plan, running }: BookingSurroundings): SuppliersOfFeatures {
    return { plan, addOns: running };
}

/**
 * The first reason a booking of `version`, billed in `addOnCycle`, cannot run
 * or would add nothing, or null: beside the plan; beside the plan and the
 * add-ons running, which hold every feature of it; or beside a plan the
 * subscription is set to move to while the booking still runs. One question
 * for a booking and for undoing a cancellation, which books the add-on past
 * the day it was going to end. A day a refusal names is read in `timeZone`.
 */
function whereItCannotRun(
    version: BundleVersionRow,
    addOnCycle: BillingCycle,
    beside: BookingSurroundings,
    timeZone: string,
): BundleBookingRefusal | null {
    const { plan, standingNames } = beside;
    const [misfit] = addOnMisfits(version, plan, addOnCycle);
    if (misfit) return misfitRefusal(misfit, version, plan, addOnCycle);
    const covered = addOnCovered(standingNames, version, plan, beside.running);
    if (covered) return covered;
    const [refusal] = plansAheadRefusals(
        standingNames,
        version,
        addOnCycle,
        beside.ahead,
        timeZone,
    );
    return refusal ?? null;
}

/**
 * Effective date of a bundle cancellation:
 * `max(currentPeriodEnd, minimumTermEndsAt)`, the first being the end of the
 * period the booking is in (`endOfTheBookingsPeriodNow`) — missing values fall
 * back to `canceledAt` (= immediate effect). On the last day of a period no
 * renewal has followed yet it is that period's end, `endedToday`. Shared
 * between the cancellation mutation and the preview (#37).
 */
export function resolveBundleCancelEffectiveAt(input: {
    canceledAt: Date;
    currentPeriodEnd: Date | null;
    /** Where the period ended earlier today (`periodOfTheBookingEndedToday`); null or left out for none. */
    endedToday?: Date | null;
    minimumTermEndsAt: Date | null;
    /** When the parent subscription ends, or null while it runs on. */
    parentEndsAt: Date | null;
}): Date {
    const periodEnd = input.currentPeriodEnd ?? input.canceledAt;
    const minTermEnd = input.minimumTermEndsAt ?? input.canceledAt;
    const laterOfTheTwo = periodEnd.getTime() >= minTermEnd.getTime() ? periodEnd : minTermEnd;
    const later = input.endedToday ?? laterOfTheTwo;
    // Read here rather than pinned at booking, and that is the point: a
    // cancellation declared AFTER the bundle was booked cannot change a term
    // already written, but it can be read now. Otherwise a booking made a
    // moment before the plan was cancelled holds the customer to a term the
    // plan will outlive — and no clamp at insert time can see a cancellation
    // that had not happened yet.
    if (input.parentEndsAt === null) return later;
    return later.getTime() <= input.parentEndsAt.getTime() ? later : input.parentEndsAt;
}

/**
 * The earlier of a bundle's own minimum term and the end of the subscription it
 * hangs off — a cap on a commitment, not a commitment of its own.
 *
 * A null own term is `minimumTermMonths: 0`, which the caller asked for and
 * which means there is no commitment to cap. Returning the parent's end there
 * would invent one: the booking could then not be cancelled until the parent
 * ended, which is the opposite of what a zero-month term is for, and possibly
 * a whole further period away.
 */
export function clampToParent(ownTermEndsAt: Date | null, parentEndsAt: Date | null): Date | null {
    if (ownTermEndsAt === null || parentEndsAt === null) return ownTermEndsAt;
    return ownTermEndsAt < parentEndsAt ? ownTermEndsAt : parentEndsAt;
}
