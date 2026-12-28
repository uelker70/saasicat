// SubscriptionBundlePreviewService (#37) — preview for mid-cycle
// bundle add/cancel in the tenant self-service, analogous to PlanChangePreviewService.
//
// Add preview returns:
//   - Proration: prorated amount until period end (shared helper
//     `computeProration`, currentPriceNet = 0 — only something is added)
//   - Follow-up period price in the current billing cycle
//   - Redundancy hint (sakarel AK-13 double-payment trap): features
//     already included in the plan version the subscription is bound to or
//     in another running bundle — a blocker where that is all of them, as the
//     booking refuses it, a warning where it is some
//   - Dependency check against `requires` (#35): missing requires-features
//     are reported and block
//   - Self-service policy: sales-only bundles (SelfServiceBlockedBundles)
//
// Cancel preview returns the effective date
// (`max(end of the period that runs, minimumTermEndsAt)`, shared with the mutation via
// `resolveBundleCancelEffectiveAt`) and the savings from the next period on.
// Deliberately no prorated credit: cancellations take effect at the earliest
// at period end, the booking stays active until then.
//
// SubscriptionContract continuation (decision, #37): mid-cycle add/
// cancel does NOT persist a new contract state on the platform. The
// entitlement aggregation reads the `subscription_bundles` junction at
// runtime. Consumers that use the V3 contract freeze
// (`ContractFreezePort`) must re-freeze after a successful add/cancel
// (`freezeOnPlanChange` with an unchanged plan = amendment as new
// contract state) — otherwise the EntitlementService would read back the old
// frozen snapshot. Deliberately a consumer hook instead of
// platform automation: the freeze needs app context (prices, VAT,
// bundle sources via ContractFreezeSourcePort).

import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type {
    QuotedTaxView,
    BillingCycle,
    BookingPriceAtRetirement,
    BundleCoverage,
    BundleRepository,
    BundleRow,
    BundleVersionRow,
    CatalogEntryRepository,
    PlanCatalogSettings,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
} from '@saasicat/core';
import {
    BILLING_ERROR_CODES,
    assertBillingCycle,
    calendarMonthsAfterInZone,
    installationZoneOf,
} from '@saasicat/core';

import {
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    BUNDLE_REPOSITORY_TOKEN,
} from '../catalog/catalog.tokens.js';
import { codedError } from '../errors/coded-error.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import { bundleVersionNotFound, bundleVersionNotOnSale } from './bundle-version-not-on-sale.js';
import {
    addOnAlreadyBooked,
    runningBundleVersions,
    stayingBundleVersionsToday,
} from './add-on-already-booked.js';
import { addOnCoverage, coveredRefusal, planNamed, plansAheadNamed } from './add-on-covered.js';
import {
    dependencyRefusal,
    featureNeedsOf,
    missingDependenciesOf,
    type GrantsOfTenants,
} from './add-on-dependencies.js';
import {
    addOnMisfits,
    misfitRefusal,
    plansAheadRefusals,
    type PlanAhead,
} from './add-on-fits-plan.js';
import {
    bundleFirstPeriodEnd,
    bundleFirstPeriodStart,
    bundleNextPeriodEnd,
    planCyclesOf,
    DEFAULT_BUNDLE_MINIMUM_TERM_MONTHS,
    type PlanCycles,
} from './bundle-period.js';
import { shareOfWholeCycle } from './bundle-period-share.js';
import type { BillingCalendar } from './billing-period.js';
import { bookingPriceAtRetirement } from './add-on-prices-at-retirement.js';
import type { RetiringSubscription } from './retirement-reach.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    endOfTheBookingsPeriodNow,
    periodOfTheBookingEndedToday,
    type PlanOfABooking,
} from './period-running-now.js';
import { computeProration, type ProrationDto } from './proration.js';
import { noAddOnsOf, type AddOnsOfAPlanChange } from './add-ons-a-plan-change-ends.js';
import { refusalBesideTheContract } from './contract-ahead.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { contractTaxPeriod, shownTaxPeriod } from '../tax/tax-treatments.js';
import {
    SELF_SERVICE_BLOCKED_BUNDLES_TOKEN,
    type SelfServiceBlockedBundles,
} from './self-service-policy.js';
import {
    clampToParent,
    resolveBundleCancelEffectiveAt,
    type SubscriptionBundleConfig,
} from './subscription-bundles.service.js';
import {
    SUBSCRIPTION_BUNDLE_CONFIG_TOKEN,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
} from './subscription-bundles.tokens.js';

export interface SubscriptionBundlePreviewIssue {
    code: string;
    message: string;
    /**
     * The values the sentence names, beside it rather than inside it — the same
     * contract `PlanChangePreviewIssue` carries, so one consumer mechanism
     * resolves the issues of both previews.
     * A list of names (`missing`) is an array, as the write's refusal sends it.
     */
    params?: Record<string, string | number | readonly string[]>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
}

/** Subscription context — the controller reads it from the SubscriptionUsagePort. */
export interface SubscriptionBundlePreviewContext {
    /**
     * The tenant, whose account credits what a booking ends. Without it the
     * add-ons running are not weighed against the one booked, and the preview
     * names none that ends.
     */
    tenantId?: string;
    subscriptionId: string;
    /** PlanKey of the current subscription (plan compatibility + redundancy source). */
    currentPlanKey: string;
    /**
     * The features of the plan version the subscription is bound to — the
     * plan the booking is measured against, handed over as it is to the
     * booking, so the two read one version: what the tenant booked, not the
     * version on sale. Required rather than optional for the same reason.
     */
    planFeatures: readonly string[];
    /** The rhythm the plan is billed in. */
    billingCycle: BillingCycle;
    /** Subscription status (TRIAL/ACTIVE/...). No proration during TRIAL. */
    status: string;
    /**
     * When the trial ends, in a trial: the first period charged starts then,
     * and its tax is decided over it. Left out, the first period from now.
     */
    trialEndsAt?: Date | null;
    /**
     * Whether the booking writes a contract, as the booking route decides it:
     * only then does the tax adapter's refusal of the subscriber stand in its
     * way. Left out, it does outside a trial.
     */
    writesAContract?: boolean;
    /**
     * The contract that has not begun and that the booking is written into,
     * where there is one: the add-on has to run beside its plan too, and the
     * tax adapter is asked over its first period.
     */
    contractAhead?: SubscriptionContractRecord | null;
    startedAt: Date | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    /**
     * When the parent subscription ends, or null while it runs on.
     *
     * The dialog states the date the booking will be committed to, and the
     * mutation caps that date at the parent's end. A preview that does not cap
     * it describes a different contract from the one that is written.
     */
    parentEndsAt: Date | null;
    /**
     * The calendar the plan is billed in: its window's zone, and the day of the
     * month where it is known (`resolvePlanCalendar`).
     *
     * The bundle's periods land on this day, so the preview needs the same
     * value the booking uses. Reading it from the plan's period end instead
     * would hand on a date a short month has already clamped, and the quoted
     * first period would then differ from the one written.
     */
    planCalendar: BillingCalendar;
    /**
     * The plans the subscription is already set to move to, each from when it
     * moves — what the booking is handed, so the preview refuses what the
     * booking would.
     */
    plansAhead: readonly PlanAhead[];
    /**
     * The subscription as its row stands: the periods it still has ahead say
     * from when the add-on costs what it costs beside a retirement's
     * replacement. Left out, the preview names no such price.
     */
    subscription?: RetiringSubscription;
}

export interface BundlePreviewSnapshot {
    bundleKey: string;
    label: string;
    bundleVersionId: string;
    features: string[];
    quotas: Record<string, number>;
}

/** AK-13: feature is already paid for elsewhere — double-payment hint. */
export interface RedundantFeatureHint {
    featureKey: string;
    coveredBy: 'PLAN' | 'BUNDLE';
    /** planKey or bundleKey of the covering source. */
    coveredByKey: string;
}

/**
 * The preview of a booking: what it costs now, and — the fields of
 * `AddOnsOfAPlanChange` but its hints, which are in `warnings` — the add-ons
 * running beside it that it holds whole and ends, each with its credit, and
 * what is left to pay once they are credited. Nothing ends where a blocker
 * refuses the booking.
 */
export interface SubscriptionBundleAddPreviewDto
    extends Omit<AddOnsOfAPlanChange, 'warnings'>, QuotedTaxView {
    action: 'add';
    bundle: BundlePreviewSnapshot;
    billingCycle: string;
    /**
     * Prorated amount until period end. `null` during TRIAL (no paid
     * period yet) or without a list price for the cycle.
     */
    proration: ProrationDto | null;
    /** List price per follow-up period in the current cycle; null = no price maintained. */
    nextPeriodPriceNet: number | null;
    /**
     * What it costs once a retirement the subscriber was told of has moved the
     * subscription to another plan, and from when (`SC-SUB-062`). Null where
     * that changes nothing for the add-on, and where a blocker refuses the
     * booking.
     */
    priceAtRetirement: BookingPriceAtRetirement | null;
    minimumTermMonths: number;
    /** Projected minimum-term end from `now`; null = no minimum term. */
    minimumTermEndsAt: Date | null;
    /**
     * End of the first billing period, on the plan's billing day.
     *
     * Shorter than a full cycle in the usual case, and charged pro rata for
     * exactly that stretch (`proration`). Null where the plan has no period to
     * align to — a trial, or a subscription not yet started.
     */
    firstPeriodEnd: Date | null;
    /**
     * The day the bundle ends because the plan does, or null while the plan
     * runs on.
     *
     * Ending with the plan is not a cancellation: no notice is needed, and the
     * period the bundle is in when it happens is not credited. The alignment
     * exists so that day is a period boundary — this field is what remains
     * when the plan is already ending on a day the bundle has been paid past.
     */
    endsWithPlanAt: Date | null;
    redundantFeatures: RedundantFeatureHint[];
    /**
     * requires-features (#35) that neither the plan nor active bundles nor the
     * bundle itself cover. Non-empty ⇒ blocker
     * BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED.
     */
    missingRequires: string[];
    blockers: SubscriptionBundlePreviewIssue[];
    warnings: SubscriptionBundlePreviewIssue[];
}

export interface SubscriptionBundleCancelPreviewDto {
    action: 'cancel';
    subscriptionBundleId: string;
    bundle: BundlePreviewSnapshot;
    billingCycle: string;
    /** Effective date = max(end of the period that runs, minimumTermEndsAt). */
    effectiveAt: Date;
    /**
     * What the first period no longer paid for would have cost, net: from the
     * effective date to the plan's next day, a whole one or its share
     * (`SC-BUN-104`). Null where no price is maintained.
     */
    nextPeriodSavingsNet: number | null;
    blockers: SubscriptionBundlePreviewIssue[];
    warnings: SubscriptionBundlePreviewIssue[];
}

@Injectable()
export class SubscriptionBundlePreviewService {
    private readonly defaultMinTermMonths: number;

    constructor(
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly subscriptionBundles: SubscriptionBundleRepository,
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository,
        // Optional — requires source (curated FeatureCatalogEntries).
        // Without an adapter the dependency check is skipped (graceful).
        @Optional()
        @Inject(CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntries: CatalogEntryRepository | null = null,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_BUNDLES_TOKEN)
        private readonly blockedBundles: SelfServiceBlockedBundles | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_CONFIG_TOKEN)
        config: SubscriptionBundleConfig = {},
        // The zone a refusal's days and a minimum term's end are read in; UTC
        // where the file names none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Where a refusal reads the name of the plan, as the booking does; by
        // its key without (`planNamed`).
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // Exported by `TenantBillingModule`: the add-ons a booking holds whole,
        // which it ends. Without it the preview names none.
        @Optional()
        @Inject(AddOnsBesideAChangeService)
        private readonly addOnBookings: AddOnsBesideAChangeService | null = null,
        // The tax the tenant's subscriber is charged, which the preview states
        // beside the amounts. Provided with contracts (`contractFreeze`), and
        // without them there is no subscriber to decide it for.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Pick<
            SubscriberService,
            'quotedTaxFor' | 'grossOfOneInvoice' | 'refusalOfQuoted'
        > | null = null,
        // Which features the tenant has beside its plan and its add-ons, as the
        // booking reads it; without it only those bring any.
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: (GrantsOfTenants & NamesOfFeatures) | null = null,
    ) {
        this.defaultMinTermMonths =
            config.defaultMinimumTermMonths ?? DEFAULT_BUNDLE_MINIMUM_TERM_MONTHS;
    }

    async previewAdd(
        ctx: SubscriptionBundlePreviewContext,
        input: {
            bundleVersionId: string;
            minimumTermMonths?: number;
            /** The bundle's own rhythm. Defaults to the plan's, as the booking does. */
            billingCycle?: BillingCycle;
        },
        now = new Date(),
    ): Promise<SubscriptionBundleAddPreviewDto> {
        assertBillingCycle(ctx.billingCycle, `The subscription ${ctx.subscriptionId}`);
        if (input.billingCycle !== undefined) {
            assertBillingCycle(
                input.billingCycle,
                `An add-on booking for subscription ${ctx.subscriptionId}`,
            );
        }
        const bundleVersion = await this.bundles.findVersionById(input.bundleVersionId);
        if (!bundleVersion) {
            throw new NotFoundException(bundleVersionNotFound(input.bundleVersionId));
        }

        const blockers: SubscriptionBundlePreviewIssue[] = [];
        const warnings: SubscriptionBundlePreviewIssue[] = [];

        // The bundle's rhythm, not the plan's — the same default the booking
        // takes. Quoting the plan's rhythm for a bundle asked for in another one
        // prices a contract nobody is about to sign. Whether it can run beside
        // the plan, and beside every plan the subscription is set to move to,
        // is the booking's own rule, and every reason it fails is shown.
        const planCycle = ctx.billingCycle;
        const billingCycle = input.billingCycle ?? planCycle;
        const plan = {
            planKey: ctx.currentPlanKey,
            billingCycle: planCycle,
            features: ctx.planFeatures,
        };
        for (const misfit of addOnMisfits(bundleVersion, plan, billingCycle)) {
            blockers.push(misfitRefusal(misfit, bundleVersion, plan, billingCycle));
        }
        const activeBundleVersions = await runningBundleVersions(
            this.subscriptionBundles,
            this.bundles,
            ctx.subscriptionId,
        );
        // What the plan and the other add-ons running already hold: all of it
        // is the booking's refusal, some of it a warning, and the hints name
        // what holds each feature either way.
        const standingNames = await standingNamesFrom(this.entitlements);
        const coverage = addOnCoverage(standingNames, bundleVersion, plan, activeBundleVersions);
        if (coverage.covered) {
            const planName = await planNamed(this.catalogs, plan.planKey);
            blockers.push(coveredRefusal(bundleVersion.label, planName, coverage));
        }
        blockers.push(
            ...plansAheadRefusals(
                standingNames,
                bundleVersion,
                billingCycle,
                {
                    plans: await plansAheadNamed(this.catalogs, ctx.plansAhead),
                    staying: await stayingBundleVersionsToday(
                        this.subscriptionBundles,
                        this.bundles,
                        ctx.subscriptionId,
                    ),
                    parentEndsAt: ctx.parentEndsAt,
                },
                installationZoneOf(this.settings),
            ),
        );

        this.collectBookabilityBlockers(
            bundleVersion,
            await this.bundles.findById(bundleVersion.bundleId),
            blockers,
            now,
        );

        const alreadyBooked = addOnAlreadyBooked(
            ctx.subscriptionId,
            activeBundleVersions,
            bundleVersion,
        );
        if (alreadyBooked) blockers.push(alreadyBooked);
        // Said once, where the plan it runs beside now refuses it for the same reason.
        const beside =
            ctx.contractAhead &&
            refusalBesideTheContract(standingNames, ctx.contractAhead, bundleVersion, billingCycle);
        if (beside && !blockers.some((blocker) => blocker.code === beside.code)) {
            blockers.push(beside);
        }

        const missingRequires = missingDependenciesOf(
            bundleVersion,
            { plan, addOns: activeBundleVersions },
            await featureNeedsOf(ctx.tenantId ?? null, this.catalogEntries, this.entitlements),
        );
        const lacksWhatItNeeds = dependencyRefusal(missingRequires);
        if (lacksWhatItNeeds) blockers.push(lacksWhatItNeeds);

        // Null where the plan has no price in that rhythm, which the rule above
        // has already refused; there is then nothing to prorate either.
        const priceNet = resolveBundlePriceNet(bundleVersion, ctx.currentPlanKey, billingCycle);
        // Resolved by the one function the booking route uses, so the two cannot
        // reach different days and quote a period the booking would not store.
        const { calendar: planCalendar } = planOf(ctx);
        // The plan's actual boundary, or none. Projecting one from `startedAt`
        // quoted a first period for a subscription that has no paid window —
        // a trial, or one awaiting sales — while the booking passes the same
        // null through and stores no window at all. The preview would then have
        // named a commitment nobody wrote, on a date the eventual paid window
        // need not land on.
        const planPeriodEnd = ctx.currentPeriodEnd;
        // The bundle runs on the plan's day, in the bundle's own rhythm. What it
        // is charged against is its own period, not the plan's: a monthly
        // bundle beside a yearly plan is billed for its month, and prorating it
        // against the plan's year charged a fraction of a year at a monthly
        // price.
        const firstPeriodEnd = bundleFirstPeriodEnd({
            startedAt: now,
            cycle: billingCycle,
            planPeriodStart: ctx.currentPeriodStart,
            planPeriodEnd,
            planCalendar,
        });
        // With no contract in force until a later one begins, a first period
        // over by then is under none, and nothing is charged without one.
        const underAContract =
            !ctx.contractAhead ||
            (firstPeriodEnd !== null && firstPeriodEnd > ctx.contractAhead.effectiveFrom);
        const proration =
            ctx.status !== 'TRIAL' && priceNet !== null && firstPeriodEnd !== null && underAContract
                ? computeProration({
                      periodStart: bundleFirstPeriodStart(
                          firstPeriodEnd,
                          billingCycle,
                          planCalendar,
                      ),
                      periodEnd: firstPeriodEnd,
                      now,
                      currentPriceNet: 0,
                      targetPriceNet: priceNet,
                  })
                : null;

        // The tax the booking is charged at, over the period its first charge
        // covers, and the adapter's refusal of the subscriber where the booking
        // writes a contract — named here, before the tenant confirms.
        const zone = installationZoneOf(this.settings);
        const tax =
            ctx.tenantId === undefined
                ? undefined
                : await this.subscribers?.quotedTaxFor(
                      { tenantId: ctx.tenantId },
                      proration
                          ? { from: now, until: proration.periodEnd }
                          : shownTaxPeriod(
                                ctx.contractAhead?.effectiveFrom ?? ctx.trialEndsAt ?? now,
                                billingCycle,
                                zone,
                            ),
                  );
        const writesAContract = ctx.writesAContract ?? ctx.status !== 'TRIAL';
        const taxOfTheContract =
            tax && ctx.tenantId !== undefined && ctx.contractAhead
                ? await this.subscribers?.quotedTaxFor(
                      { tenantId: ctx.tenantId },
                      contractTaxPeriod(
                          {
                              ...ctx.contractAhead,
                              billingCycle: ctx.contractAhead.priceSnapshot.billingCycle,
                          },
                          zone,
                      ),
                  )
                : tax;
        const refusal =
            taxOfTheContract && writesAContract
                ? this.subscribers!.refusalOfQuoted(taxOfTheContract)
                : null;
        if (refusal) blockers.push(refusal);

        // What the booking charges now, less what the add-ons it holds whole
        // credit as they end — none where it is refused.
        const chargeNet = proration?.prorataDeltaNet ?? 0;
        const addOns =
            blockers.length === 0 && ctx.tenantId && this.addOnBookings
                ? await this.addOnBookings.ofBooking(
                      {
                          tenantId: ctx.tenantId,
                          subscriptionId: ctx.subscriptionId,
                          planKey: ctx.currentPlanKey,
                          planFeatures: ctx.planFeatures,
                          billingCycle: planCycle,
                          at: now,
                          zone,
                      },
                      bundleVersion.id,
                      chargeNet,
                  )
                : noAddOnsOf(chargeNet);
        // The add-ons the booking ends are not paid twice: what they held is
        // not redundant, and the hint weighs the add-on against the others.
        const staying = await this.stayingBeside(ctx, activeBundleVersions, addOns, now);
        const redundantFeatures = redundantFeatureHints(
            addOnCoverage(standingNames, bundleVersion, plan, staying),
            ctx.currentPlanKey,
        );
        if (redundantFeatures.length > 0 && !coverage.covered) {
            warnings.push(
                codedError(BILLING_ERROR_CODES.REDUNDANT_FEATURES, {
                    count: redundantFeatures.length,
                }),
            );
        }

        const { warnings: addOnHints, ...addOnFields } = addOns;
        warnings.push(...addOnHints);

        const minimumTermMonths = input.minimumTermMonths ?? this.defaultMinTermMonths;

        return {
            action: 'add',
            bundle: toSnapshot(bundleVersion),
            billingCycle,
            proration,
            nextPeriodPriceNet: priceNet,
            priceAtRetirement:
                blockers.length === 0 && ctx.subscription
                    ? bookingPriceAtRetirement(
                          { version: bundleVersion, billingCycle, firstPeriodEnd, priceNet },
                          ctx.subscription,
                          ctx.plansAhead,
                          zone,
                      )
                    : null,
            minimumTermMonths,
            // The same cap the mutation applies, for the same reason and by the
            // same rule: a zero-month term stays uncommitted.
            minimumTermEndsAt: clampToParent(
                minimumTermMonths > 0
                    ? calendarMonthsAfterInZone(
                          now,
                          minimumTermMonths,
                          installationZoneOf(this.settings),
                      )
                    : null,
                ctx.parentEndsAt,
            ),
            firstPeriodEnd,
            endsWithPlanAt: ctx.parentEndsAt,
            redundantFeatures,
            missingRequires,
            blockers,
            warnings,
            ...addOnFields,
            ...(tax && {
                tax,
                // One invoice: the booking's own charge, with no credit beside it.
                dueGross:
                    proration && blockers.length === 0 && addOnFields.addOnsEnding.length === 0
                        ? this.subscribers!.grossOfOneInvoice(tax, addOnFields.dueNet)
                        : null,
            }),
        };
    }

    async previewCancel(
        ctx: SubscriptionBundlePreviewContext,
        input: {
            subscriptionBundleId: string;
            /**
             * The subscription as its row stands, which the cancellation reads
             * too (`CancelBundleFromSubscriptionInput`). The billing day of
             * `ctx.planCalendar` is resolved where the row records none, and
             * counted with it the day shown could be another than the one recorded.
             */
            plan: PlanOfABooking;
            /** As for the cancellation itself (`CancelBundleFromSubscriptionInput`). */
            minimumTermLapses?: boolean;
        },
        now = new Date(),
    ): Promise<SubscriptionBundleCancelPreviewDto> {
        assertBillingCycle(ctx.billingCycle, `The subscription ${ctx.subscriptionId}`);
        const existing = await this.subscriptionBundles.findById(input.subscriptionBundleId);
        if (!existing || existing.subscriptionId !== ctx.subscriptionId) {
            throw new NotFoundException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, {
                    subscriptionBundleId: input.subscriptionBundleId,
                }),
            );
        }
        const bundleVersion = await this.bundles.findVersionById(existing.bundleVersionId);
        if (!bundleVersion) {
            throw new NotFoundException(bundleVersionNotFound(existing.bundleVersionId));
        }

        const blockers: SubscriptionBundlePreviewIssue[] = [];
        const warnings: SubscriptionBundlePreviewIssue[] = [];
        if (existing.canceledAt !== null) {
            blockers.push(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED, {
                    subscriptionBundleId: existing.id,
                }),
            );
        }

        // The booking's own period, with the plan's as the fallback for a row
        // written before bundles had one. Quoting the plan's boundary for a
        // monthly bundle beside a yearly plan named a date up to a year past
        // the one the cancellation would actually land on.
        const bookingPeriodEnd = endOfTheBookingsPeriodNow(existing, input.plan, now);
        const minimumTermEndsAt = input.minimumTermLapses ? null : existing.minimumTermEndsAt;
        const effectiveAt = resolveBundleCancelEffectiveAt({
            parentEndsAt: ctx.parentEndsAt,
            canceledAt: now,
            currentPeriodEnd: bookingPeriodEnd,
            endedToday: periodOfTheBookingEndedToday(
                { ...existing, minimumTermEndsAt },
                input.plan,
                now,
                installationZoneOf(this.settings),
            ),
            minimumTermEndsAt,
        });
        const periodEnd = bookingPeriodEnd ?? now;
        if (minimumTermEndsAt && minimumTermEndsAt.getTime() > periodEnd.getTime()) {
            warnings.push({
                code: BILLING_ERROR_CODES.MINIMUM_TERM_BINDS,
                message:
                    'The minimum term extends beyond the end of the period — the ' +
                    'cancellation only takes effect when the minimum term ends.',
            });
        }

        // The rhythm this booking actually runs in, which need not be the plan's
        // — a monthly bundle beside a yearly plan saves a month per period, not
        // a year. Older rows predate the column and fall back to the plan's,
        // which is what they were booked in.
        const bookedCycle = existing.billingCycle ?? ctx.billingCycle;
        const priceNet = resolveBundlePriceNet(bundleVersion, ctx.currentPlanKey, bookedCycle);
        return {
            action: 'cancel',
            subscriptionBundleId: existing.id,
            bundle: toSnapshot(bundleVersion),
            billingCycle: bookedCycle,
            effectiveAt,
            nextPeriodSavingsNet:
                priceNet === null ? null : savedFrom(effectiveAt, priceNet, bookedCycle, ctx),
            blockers,
            warnings,
        };
    }

    /**
     * The add-on versions running that stay once the booking has ended
     * those it holds whole.
     */
    private async stayingBeside(
        ctx: SubscriptionBundlePreviewContext,
        running: BundleVersionRow[],
        addOns: AddOnsOfAPlanChange,
        now: Date,
    ): Promise<BundleVersionRow[]> {
        if (addOns.addOnsEnding.length === 0) return running;
        const ending = new Set(addOns.addOnsEnding.map((one) => one.subscriptionBundleId));
        const bookings = await this.subscriptionBundles.listActiveBySubscription(
            ctx.subscriptionId,
            now,
        );
        const endingVersions = new Set(
            bookings.filter((one) => ending.has(one.id)).map((one) => one.bundleVersionId),
        );
        return running.filter((version) => !endingVersions.has(version.id));
    }

    /** Bookability checks — same codes as `addBundleToSubscription` (422 path). */
    private collectBookabilityBlockers(
        bundleVersion: BundleVersionRow,
        bundle: BundleRow | null,
        blockers: SubscriptionBundlePreviewIssue[],
        asOf: Date,
    ): void {
        const notOnSale = bundleVersionNotOnSale(bundleVersion, bundle, asOf);
        if (notOnSale) blockers.push(notOnSale);
        if (this.blockedBundles?.bundleKeys?.includes(bundleVersion.bundleKey)) {
            blockers.push(
                codedError(BILLING_ERROR_CODES.BUNDLE_NOT_SELF_SERVICE, {
                    bundleKey: bundleVersion.bundleKey,
                }),
            );
        }
    }
}

/** The cycles of the plan the booking hangs off, as the booking route resolves them. */
function planOf(ctx: SubscriptionBundlePreviewContext): PlanCycles {
    return planCyclesOf({
        billingAnchorDay: ctx.planCalendar.anchorDay,
        billingTimeZone: ctx.planCalendar.timeZone,
        currentPeriodStart: ctx.currentPeriodStart,
        currentPeriodEnd: ctx.currentPeriodEnd,
        startedAt: ctx.startedAt,
    });
}

/**
 * What an add-on at `priceNet` a cycle would have cost from `effectiveAt` to the
 * end of the period it would have been in. A whole cycle where the plan has no
 * window whose days say otherwise.
 */
function savedFrom(
    effectiveAt: Date,
    priceNet: number,
    cycle: BillingCycle,
    ctx: SubscriptionBundlePreviewContext,
): number {
    if (ctx.currentPeriodEnd === null) return priceNet;
    const plan = planOf(ctx);
    const period = { start: effectiveAt, end: bundleNextPeriodEnd(effectiveAt, cycle, plan) };
    return shareOfWholeCycle(priceNet, period, cycle, plan);
}

/** Each feature something else already holds, by the plan's key or the add-on's. */
function redundantFeatureHints(
    coverage: BundleCoverage<BundleVersionRow>,
    planKey: string,
): RedundantFeatureHint[] {
    return coverage.heldFeatures.map(({ featureKey, heldBy }) =>
        heldBy.kind === 'plan'
            ? { featureKey, coveredBy: 'PLAN', coveredByKey: planKey }
            : { featureKey, coveredBy: 'BUNDLE', coveredByKey: heldBy.bundle.bundleKey },
    );
}

function toSnapshot(bundleVersion: BundleVersionRow): BundlePreviewSnapshot {
    return {
        bundleKey: bundleVersion.bundleKey,
        label: bundleVersion.label,
        bundleVersionId: bundleVersion.id,
        features: [...(bundleVersion.features ?? [])],
        quotas: { ...bundleVersion.quotas },
    };
}
