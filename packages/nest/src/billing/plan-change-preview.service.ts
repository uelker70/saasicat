import {
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import type {
    BillingCycle,
    BundleRepository,
    PlanCatalog,
    PlanCatalogSettings,
    PlanDef,
    PlanRepository,
    QuotedTaxView,
    SubscriptionBundleRepository,
    SubscriptionContractRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TransactionContext,
    UsageSnapshotPort,
} from '@saasicat/core';
import { BILLING_ERROR_CODES, assertBillingCycle, installationZoneOf } from '@saasicat/core';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { shownTaxPeriod, type TaxPeriod } from '../tax/tax-treatments.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    planDefOfVersion,
    findPlan,
    getPlanPriceNet,
    isPlanNotSoldInCycle,
    listPriceNet,
    planNotSoldInCycle,
} from './plan-helpers.js';
import { initialPeriodWindow, termEndOf } from './billing-period.js';
import {
    continuationMisfitRefusal,
    heldAddOnMisfits,
    heldMisfitRefusal,
    type AddOnMisfit,
    type ContinuesOn,
    type AddOnsAhead,
    type PlanBeside,
} from './add-on-fits-plan.js';
import { addOnInTheWay } from './add-on-in-the-way.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    TRIAL_PROJECTION_PORT_TOKEN,
    USAGE_SNAPSHOT_PORT_TOKEN,
    type TrialProjectionPort,
} from './tenant-billing.tokens.js';
import {
    SELF_SERVICE_BLOCKED_PLANS_TOKEN,
    type SelfServiceBlockedPlans,
} from './self-service-policy.js';
import {
    cycleDirectionOf,
    planDirectionOf,
    type CycleDirection,
    type PlanDirection,
} from './plan-change-direction.js';
import { awaitsItsRenewal, periodRunningNow, type PeriodOfARow } from './period-running-now.js';
import { planPricePaid } from './plan-price-paid.js';
import { computeNewPeriodCharge, computeProration, type ProrationDto } from './proration.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import {
    exceedsTarget,
    quotaOverTargetBlockers,
    type QuotaAgainstTarget,
} from './quota-over-target.js';
import { versionOnSale } from './version-on-sale.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { planLineNotYetWritten, type PlanLineNotYetWritten } from './charges/unwritten-records.js';
import {
    addOnsOfAPlanChange,
    addOnsOfAScheduledChange,
    noAddOnsOf,
    type AddOnEndingWithChange,
    type AddOnOverlapping,
} from './add-ons-a-plan-change-ends.js';
import { grantedBy, runningAt } from './add-ons-running-at.js';

// PlanChangePreviewService — platform variant (data-driven).
//
// Compared to an app's own hardwiring (fixed users/vehicles/storageGb):
//   - LimitsCheck holds the usage against what the tenant has once the change
//     has taken effect (`EntitlementService.computeLimitsAfter`): the plan, the
//     add-ons still running then and special limits. It iterates over the
//     union of quota keys from today's entitlement, that one and the usage.
//   - Prices come from the version the subscription is bound to where the
//     plan stays, and from the version of another plan on sale now, read as a
//     row, where it moves — the version a scheduled change then records.
//     The PlanCatalog stands in where no repository reads versions.
//   - Plan rank is derived from the catalog order; non-marketed plans
//     (ENTERPRISE) get rank `Number.POSITIVE_INFINITY`.

export type PlanChangeType = 'UPGRADE' | 'DOWNGRADE' | 'CYCLE_CHANGE' | 'NOOP';

export interface PlanSnapshotDto {
    id: string;
    name: string;
    monthlyNet: number | null;
    yearlyNet: number | null;
    quotas: Record<string, number>;
    features: string[];
}

export interface LimitsCheckRow {
    used: number;
    /** What the tenant has today: plan, add-ons and special limits together. */
    currentMax: number;
    /**
     * What it has once the change has taken effect: the target plan, the
     * add-ons still running then and special limits together. `target.plan.quotas`
     * is the plan alone.
     */
    targetMax: number;
    /**
     * Whether today's usage is above `targetMax`. Another plan is refused for
     * it, with a blocker; where the plan stays it refuses nothing.
     */
    exceeded: boolean;
}

export interface PlanChangePreviewIssue {
    code: string;
    /**
     * English display text, and the last rung of the ladder rather than the
     * first: `resolveErrorMessage` prefers the reader's catalogue and reaches
     * this only for a code nobody has translated. It stays on the wire because
     * a blocker that renders as an empty line leaves someone with a disabled
     * button and no reason.
     */
    message: string;
    /**
     * The values the sentence needs, beside it rather than inside it.
     *
     * Without these a client holding the code still cannot rebuild the
     * sentence — it would have to parse English prose for the numbers. Every
     * template in the shipped catalogues names only what appears here, and
     * `preview-issues-are-translatable.test.js` holds that.
     * A list of names (`missing`) is an array, as the write's refusal sends it.
     */
    params?: Record<string, string | number | readonly string[]>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
}

/**
 * A plan change as the tenant is shown it before confirming. Its tax
 * (`QuotedTaxView`) is decided over the period the change is invoiced for: the
 * one its charge covers where it is made now, otherwise the first period after
 * it takes effect, or after the trial.
 */
export interface PlanChangePreviewDto extends QuotedTaxView {
    changeType: PlanChangeType;
    /**
     * The two answers `changeType` collapses into one.
     *
     * A page needs them apart to explain a deferred upgrade: the plan went up,
     * the period got shorter, and it is the second that decided the date.
     */
    planDirection: PlanDirection;
    cycleDirection: CycleDirection;
    current: { plan: PlanSnapshotDto; billingCycle: string };
    /**
     * `planVersionId` is the version the target is priced at, and the one the
     * change binds: the version kept where the plan stays, the version live
     * now where it moves to another plan (`SC-CHG-022`). Null where no
     * repository reads plan versions and the catalogue is all there is.
     */
    target: { plan: PlanSnapshotDto; billingCycle: string; planVersionId: string | null };
    /** For upgrade/NOOP: immediately (null). Otherwise period end. */
    effectiveAt: Date | null;
    isImmediate: boolean;
    /**
     * Projected new trial end after the change (app trial logic, e.g.
     * carry-over of the remaining time). `null` if no TrialProjectionPort is
     * configured, the subscription is not in a trial, or nothing changes.
     * The wizard uses this to show "regular from the end of the trial".
     */
    projectedTrialEndsAt: Date | null;
    proration: ProrationDto | null;
    /** Map quotaKey → LimitsCheckRow across all quota dimensions of today, of the change and of the usage. */
    limitsCheck: Record<string, LimitsCheckRow>;
    /** What the tenant has today and no longer once the change has taken effect. */
    featuresLost: string[];
    /** What the target plan brings that the tenant does not have today. */
    featuresGained: string[];
    /** Hard prevention reasons — e.g. usage above what the change leaves. */
    blockers: PlanChangePreviewIssue[];
    /** Non-blocking hints — e.g. feature loss. */
    warnings: PlanChangePreviewIssue[];
    /**
     * The add-ons a change made now ends because the plan it binds includes
     * every feature of them, each with the unused rest credited for it; for a
     * change that waits for the end of the term, those that will end when it
     * takes effect (`endsAt`), with nothing credited — as things stand now:
     * the run that makes the change reads them again on that day. Empty for a
     * change refused.
     */
    addOnsEnding: AddOnEndingWithChange[];
    /**
     * The add-ons the plan includes that are cancelled for a later day the
     * store cannot bring forward: they run on, paid twice, until their last day.
     */
    addOnsOverlapping: AddOnOverlapping[];
    /** The currency of the credits; null where nothing is credited. */
    creditCurrency: string | null;
    /** What the change costs, net, less what it credits — never below 0. */
    dueNet: number;
    /** What the credits leave over once the change is paid, net: credited to the account. */
    creditToAccountNet: number;
    /**
     * What the change moves at the same moment on the contract it leaves, net
     * and signed, positive where the subscriber owes it: what is left of a
     * discount is taken off the new period there, and what a feature
     * withdrawal took off the days it no longer reduces is owed again. It is
     * on that contract's own invoice and in neither `dueNet` nor
     * `creditToAccountNet`, which hold what the add-ons that end give back;
     * the three together are everything the change asks. Null where nothing is
     * moved there, for a change not made now, and where one stands refused.
     */
    earlierContractNet: number | null;
}

export interface PlanChangeContext {
    /** Current period start time from the subscription, if present. */
    currentPeriodStart: Date | null;
    /** Current period end from the subscription, if present. */
    currentPeriodEnd: Date | null;
    /**
     * End of what was committed to, which can outlast the period.
     *
     * They coincide until a notice period pushes one past the other. A change
     * scheduled to the period end alone would then materialise inside the
     * commitment this rule exists to protect — the customer keeps the plan they
     * are bound to for eleven months and loses it in the twelfth.
     */
    minimumTermUntil: Date | null;
    /** TRIAL end, if status === 'TRIAL'. */
    trialEndsAt: Date | null;
    /**
     * The cancellation, because it decides what a change may still do.
     *
     * A cancellation was measured against the term of the cycle it was declared
     * under, so that cycle cannot move while it is outstanding. The route
     * refuses such a change; without the same answer here, a reader is walked
     * through the whole wizard — the acknowledgement included — and meets the
     * refusal only when they press confirm.
     */
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    /** Subscription status (TRIAL/ACTIVE/...). */
    status: string;
    /** Current cycle of the subscription (for cycle-change classification). */
    currentBillingCycle: string;
    /** Current plan of the subscription. */
    currentPlan: string;
    /** Subscription start, if present (for the periodEndAfter fallback). */
    startedAt: Date | null;
    /** The zone the window counts its periods in, or null for UTC (`billingCalendarOf`). */
    billingTimeZone: string | null;
}

/**
 * What the version a subscription is bound to says about its plan. `none` where
 * nothing can be read — no repository that reads versions, or no version bound
 * — and the catalogue is then all there is. `unreadable` where a version is
 * bound but the repository does not find it, or finds one of another plan: the
 * subscription came with its version joined, so the store's reads disagree,
 * and neither the version nor the catalogue says what the subscription pays.
 */
type BoundPlanReading =
    | { readonly kind: 'none' }
    | { readonly kind: 'read'; readonly plan: PlanDef }
    | { readonly kind: 'unreadable'; readonly planVersionId: string };

/** How a plan change is asked about. */
export interface PlanChangeAsked {
    /**
     * When the caller applies the change itself, as onboarding does at once:
     * the add-ons still booked are asked about then, rather than about the day
     * the preview would schedule the change for.
     */
    appliedAt?: Date;
}

@Injectable()
export class PlanChangePreviewService {
    private readonly logger = new Logger(PlanChangePreviewService.name);

    constructor(
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        // Explicit @Inject — the tsup build has no emitDecoratorMetadata,
        // so class-type reflection doesn't work; NestJS would otherwise throw
        // an UndefinedDependencyException on this parameter.
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(USAGE_SNAPSHOT_PORT_TOKEN)
        private readonly usageSnapshot: UsageSnapshotPort,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_PLANS_TOKEN)
        private readonly blockedPlans: SelfServiceBlockedPlans | null = null,
        @Optional()
        @Inject(TRIAL_PROJECTION_PORT_TOKEN)
        private readonly trialProjection: TrialProjectionPort | null = null,
        // Optional — a consumer without the bundle module has no bookings to
        // check, and the rhythm rule below then has nothing to say.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly subscriptionBundles: SubscriptionBundleRepository | null = null,
        // Optional — where contracts are frozen, the plan line of the one in
        // force is what the customer pays for the period they are in, and the
        // catalogue may list the plan at another price by now.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository | null = null,
        // The version the subscription is bound to is what it pays for, and a
        // change that leaves the plan as it is keeps it. Without a repository
        // that reads versions, the catalogue's prices stand in.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        // The add-on versions the bookings name, to ask whether each can run
        // on the target plan at all. `TenantBillingModule` refuses to start
        // with bookings and without these.
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Where add-on versions are retired: a booking told of one continues
        // on the replacement, which has to run beside the target plan too.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // The zone the days a blocker names are read in; UTC where the file
        // names none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Where the journal keeps the account, an add-on a change ends is
        // credited what is left of its period, and the preview says how much.
        // Appended last: tests build this service by position.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // The tax the tenant's subscriber is charged, which the preview states
        // beside the amounts. Provided with contracts (`contractFreeze`), and
        // without them there is no subscriber to decide it for.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Pick<
            SubscriberService,
            'quotedTaxFor' | 'grossOfOneInvoice' | 'refusalOfQuoted'
        > | null = null,
    ) {}

    async preview(
        tenantId: string,
        targetPlan: string,
        targetCycle: string,
        now = new Date(),
        options: PlanChangeAsked = {},
    ): Promise<PlanChangePreviewDto> {
        assertBillingCycle(targetCycle, `A change of tenant ${tenantId} to ${targetPlan}`);
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        assertBillingCycle(sub.billingCycle, `The subscription of tenant ${tenantId}`);

        // One read for the whole preview: the target's existence, both prices
        // and the ranking that decides between upgrade and downgrade all come
        // from the same plans.
        const catalog = await this.catalogs.current();
        const targetPlanDef = findPlan(catalog, targetPlan);
        if (!targetPlanDef) throw planNotInCatalog(targetPlan);

        const ctx: PlanChangeContext = {
            currentPeriodStart: sub.currentPeriodStart,
            currentPeriodEnd: sub.currentPeriodEnd,
            minimumTermUntil: sub.minimumTermUntil ?? null,
            trialEndsAt: sub.trialEndsAt,
            canceledAt: sub.canceledAt ?? null,
            canceledEffectiveAt: sub.canceledEffectiveAt ?? null,
            status: sub.status,
            currentBillingCycle: sub.billingCycle,
            currentPlan: sub.plan,
            startedAt: sub.startedAt,
            billingTimeZone: sub.billingTimeZone,
        };

        // The tenant's current entitlements come from the entitlement cache, up
        // to a minute old (`SC-PLAN-026`), rather than from the reading above.
        // Handing that reading on would bypass the cache and cost the
        // subscription, contract and bundle reads on every preview; what the
        // preview charges is priced from the reading, and the contract a change
        // freezes computes its own entitlements fresh.
        const [currentLimits, usage] = await Promise.all([
            this.entitlements.computeLimits(tenantId, now),
            this.usageSnapshot.snapshot(tenantId),
        ]);

        // The version bound, read by the rules the contract freeze bills it by:
        // a price the row does not carry is a rhythm it is not sold in, never
        // a free one.
        // A binding that cannot be read is refused rather than quoted from the
        // catalogue, whose price is the newest one and not the one paid.
        const bound = await this.readBoundPlan(catalog, sub);
        if (bound.kind === 'unreadable') {
            throw boundPlanVersionUnreadable(sub.plan, bound.planVersionId);
        }
        const boundDef = bound.kind === 'read' ? bound.plan : null;
        const currentPlanDef = findPlan(catalog, currentLimits.plan);
        const currentSnap: PlanSnapshotDto = {
            id: currentLimits.plan,
            name: currentPlanDef?.name ?? currentLimits.plan,
            ...(boundDef
                ? {
                      monthlyNet: listPriceNet(boundDef, 'MONTHLY' as BillingCycle),
                      yearlyNet: listPriceNet(boundDef, 'YEARLY' as BillingCycle),
                  }
                : {
                      monthlyNet: getPlanPriceNet(
                          catalog,
                          currentLimits.plan,
                          'MONTHLY' as BillingCycle,
                      ),
                      yearlyNet: getPlanPriceNet(
                          catalog,
                          currentLimits.plan,
                          'YEARLY' as BillingCycle,
                      ),
                  }),
            quotas: currentLimits.quotas,
            features: Array.from(currentLimits.features).sort(),
        };

        // A change that leaves the plan as it is moves the rhythm and keeps the
        // version bound (`keepsBoundVersion`): it is quoted at that version's
        // price, and what the tenant may use does not change with it — not at
        // the version the catalogue sells to new customers now.
        const keptDef = boundDef && targetPlan === sub.plan ? boundDef : null;
        // Another plan is quoted at the version on sale now, read as a row, so
        // the version a scheduled change records is the one priced here
        // (`SC-CHG-022`). The catalogue is built by the same rule, and stands
        // in where no repository reads versions.
        const quoted = keptDef ? null : await this.readVersionOnSale(catalog, targetPlan, now);
        const quotedDef = quoted?.plan ?? targetPlanDef;
        const targetSnap: PlanSnapshotDto = keptDef
            ? {
                  ...currentSnap,
                  id: targetPlanDef.id,
                  name: targetPlanDef.name ?? targetPlanDef.id,
              }
            : {
                  id: targetPlanDef.id,
                  name: targetPlanDef.name ?? targetPlanDef.id,
                  monthlyNet: listPriceNet(quotedDef, 'MONTHLY' as BillingCycle),
                  yearlyNet: listPriceNet(quotedDef, 'YEARLY' as BillingCycle),
                  quotas: quotedDef.quotas,
                  features: quotedDef.features.slice().sort(),
              };
        const targetVersionId = keptDef
            ? (sub.planVersion?.id ?? null)
            : (quoted?.versionId ?? null);

        const changeType = this.classify(
            catalog,
            sub.plan,
            sub.billingCycle,
            targetPlan,
            targetCycle,
        );

        // An immediate change may improve the service; it may not shorten the
        // commitment. Everything else waits for the term to end, which is where
        // the shorter period may legitimately begin.
        //
        // A trial commits to nothing, so there is nothing for the second half
        // to protect. Its cycle is what the subscription will be billed on
        // AFTER the trial, not a period anyone is inside, and deferring an
        // upgrade to the end of it withholds the very entitlements the customer
        // asked to try. `status` is what separates the two cases — no
        // arrangement of the dates does, because a trial has a period end like
        // any other subscription.
        const planDirection = planDirectionOf(catalog, sub.plan, targetPlan);
        const cycleDirection = cycleDirectionOf(sub.billingCycle, targetCycle);
        const commits = ctx.status !== 'TRIAL';
        const isImmediate = planDirection === 'UP' && (!commits || cycleDirection !== 'SHORTER');
        const effectiveAt = isImmediate ? null : termEndOf(ctx, now);

        // When the change lands: today where the caller applies it itself
        // (`appliedAt`). Everything asked of the add-ons beside it is asked
        // as of then — one that has ended by then neither counts nor stands in
        // the way, and one that has moved onto another version is on that one.
        const changeLandsAt = options.appliedAt ?? effectiveAt ?? now;
        // The route keeps the version bound wherever the plan stays.
        const keepsVersion = targetPlan === sub.plan;
        // Where the bookings are read; null without the bundle module, which
        // is a consumer that has no bookings at all.
        const addOnStores = this.subscriptionBundles && {
            bookings: this.subscriptionBundles,
            bundles: this.bundles,
            charges: this.charges,
            addOnsAhead: this.addOnsAhead,
        };
        const subscription = sub.id
            ? { id: sub.id, plan: sub.plan, billingCycle: sub.billingCycle }
            : null;
        const running =
            addOnStores && subscription
                ? await runningAt(addOnStores, { subscription, at: changeLandsAt })
                : [];

        // Usage is held against what the tenant then has, not against the plan
        // alone: an add-on that runs on goes on raising its quotas and
        // granting its features (`SC-CHG-035`). One the change ends is counted
        // too and distorts nothing: it raises no quota, and the plan and the
        // add-ons that stay grant its features (`SC-CHG-039`). One that cannot
        // run beside the target is counted as well, since it refuses the change
        // itself, below, and is then the one reason to give.
        const limitsThen = await this.entitlements.computeLimitsAfter(
            tenantId,
            {
                binds: keepsVersion
                    ? null
                    : {
                          planId: targetPlan,
                          quotas: quotedDef.quotas,
                          features: quotedDef.features,
                      },
                addOns: grantedBy(running),
            },
            now,
            catalog,
        );
        const limitsCheck = limitsCheckOf(usage, currentLimits.quotas, limitsThen.quotas);
        const currentFeatureSet = currentLimits.features;
        const featuresLost = Array.from(currentFeatureSet)
            .filter((f) => !limitsThen.features.has(f))
            .sort();
        const featuresGained = targetSnap.features.filter((f) => !currentFeatureSet.has(f));

        const billed = { ...sub, billingCycle: sub.billingCycle };
        const proration =
            isImmediate && ctx.status !== 'TRIAL'
                ? this.computeProration(billed, now, cycleDirection, {
                      currentPriceNet:
                          (await planPricePaid(
                              this.contracts,
                              tenantId,
                              sub.plan,
                              sub.billingCycle,
                              now,
                          )) ??
                          priceForCycle(currentSnap, sub.billingCycle) ??
                          0,
                      targetPriceNet: priceForCycle(targetSnap, targetCycle) ?? 0,
                      remainderNet:
                          cycleDirection === 'SAME' ? null : await this.restSetOffBy(tenantId, now),
                  })
                : null;

        const blockers: PlanChangePreviewIssue[] = [];
        const warnings: PlanChangePreviewIssue[] = [];

        // Said here as well as at the write, because a blocker is what the
        // wizard reads: without it the reader picks a cycle, reads the
        // consequence, ticks the acknowledgement and meets a 409 on confirm.
        //
        // Two different refusals, and the wider one comes first. A subscription
        // that has ENDED refuses every plan change, not only a cycle change —
        // so a same-cycle upgrade was previewed as an ordinary immediate change
        // and rejected on submit.
        const landsAt = ctx.canceledEffectiveAt ?? ctx.canceledAt;
        if (landsAt !== null && landsAt <= now) {
            blockers.push({
                code: BILLING_ERROR_CODES.SUBSCRIPTION_ENDED,
                message: 'This subscription has ended. Its plan can no longer be changed.',
            });
        } else if (landsAt !== null && cycleDirection !== 'SAME') {
            blockers.push({
                code: BILLING_ERROR_CODES.CANCELLATION_LOCKS_THE_CYCLE,
                message:
                    'This subscription is cancelled, so its billing cycle cannot change. ' +
                    'The plan can.',
            });
        }

        const blockedSources = this.blockedPlans?.asSource ?? [];
        if (blockedSources.includes(sub.plan)) {
            blockers.push({
                code: BILLING_ERROR_CODES.PLAN_LOCKED,
                message: `Active ${currentSnap.name} special contract — please contact the contract manager to change plans.`,
                params: { planName: currentSnap.name, planKey: sub.plan },
            });
        }

        // A change that keeps the version is sold in the rhythm that version
        // carries, whatever the catalogue offers new customers. It takes
        // nothing from the tenant either, so usage does not refuse it, not
        // even usage above the limits already: what an add-on that ends by
        // then takes is its cancellation's doing, and `limitsCheck` and
        // `featuresLost` show it.
        blockers.push(
            ...this.targetBlockers(
                keptDef ?? quotedDef,
                { key: targetPlan, name: targetSnap.name },
                targetCycle,
                keepsVersion
                    ? []
                    : Object.entries(limitsCheck).map(([quotaKey, { used, targetMax }]) => ({
                          quotaKey,
                          used,
                          targetMax,
                      })),
            ),
        );

        // The sentence says the change takes them, and that a larger plan brings
        // them back: true of another plan only.
        if (featuresLost.length > 0 && !keepsVersion) {
            // Two codes rather than a number in the sentence. A template
            // interpolates, it does not inflect: putting a count into a plural
            // no language has formed yields "1 features" in English and
            // "1 Funktionen" in German. Which language inflects how is known
            // only to its own entry, so the singular gets an entry of its own.
            warnings.push({
                code:
                    featuresLost.length === 1
                        ? BILLING_ERROR_CODES.FEATURE_LOST
                        : BILLING_ERROR_CODES.FEATURES_LOST,
                message: `Switching means losing access to ${featuresLost.length} feature${featuresLost.length === 1 ? '' : 's'}. Existing data is retained and never deleted — upgrading again unlocks it.`,
                params: { count: featuresLost.length },
            });
        }

        if (changeType === 'NOOP') {
            warnings.push({
                code: BILLING_ERROR_CODES.NO_CHANGE,
                message: 'Target plan and billing cycle already match the current state.',
            });
        }

        // Not a blocker: the change is allowed, it simply cannot start today.
        // Refusing it would be wrong — the customer may have a monthly plan
        // from the end of their term. What they may not have is the shorter
        // commitment starting inside the one they are still paying for, and
        // saying so before they confirm is the whole point of a preview.
        if (planDirection === 'UP' && cycleDirection === 'SHORTER') {
            warnings.push({
                code: BILLING_ERROR_CODES.CYCLE_SHORTENS_AT_TERM_END,
                message: `A ${targetCycle.toLowerCase()} ${targetSnap.name} cannot start inside the ${sub.billingCycle.toLowerCase()} term you are in. The upgrade takes effect when that term ends; to have it today, keep the ${sub.billingCycle.toLowerCase()} cycle.`,
                params: {
                    targetCycle: targetCycle.toLowerCase(),
                    currentCycle: sub.billingCycle.toLowerCase(),
                    planName: targetSnap.name,
                },
            });
        }

        // Every add-on still booked when the change lands has to be able to
        // run on the target plan: allowed there, priced there in the rhythm it
        // is billed in, and in no longer a rhythm than the plan's
        // (`addOnMisfits`). Otherwise the booking sits in a state the model
        // calls impossible — a yearly bundle committed beside a plan that can
        // end twelve times before its period does, or an add-on running on a
        // plan it was never sold for, at a price nobody set.
        //
        // Refused rather than converted or ended. Ending it early owes the
        // customer the difference — the thing the alignment of add-on periods
        // exists to avoid — and converting it invents a price nobody agreed.
        // Once the add-on has ended, the change goes through.
        //
        // Asked as of the day the change lands, not today. A tenant
        // following the advice below cancels the add-on for the same boundary
        // the change takes effect at, and the booking is still active until
        // then, so asking about today would refuse the very move the message
        // told them to make.
        // The features of the version the change binds: the one kept, or the
        // one quoted — not the snapshot above, which shows what is granted
        // today, add-ons and any trial or pilot over the plan included.
        const target: PlanBeside = {
            planKey: targetPlan,
            billingCycle: targetCycle,
            features: (keptDef ?? quotedDef).features,
        };
        for (const held of await this.bookingsTheTargetCannotCarry(
            sub,
            target,
            changeLandsAt,
            now,
        )) {
            const { continuesOn } = held;
            blockers.push(
                continuesOn
                    ? continuationMisfitRefusal(
                          { bundleName: held.bundleName, continuesOn },
                          { planName: targetSnap.name },
                      )
                    : heldMisfitRefusal(held.misfit, held, {
                          planName: targetSnap.name,
                          billingCycle: target.billingCycle,
                      }),
            );
        }

        // An activation sets the plan at once, whatever day the same change
        // would be scheduled for.
        const madeNow = isImmediate || options.appliedAt !== undefined;

        // The tax the change is charged at, and the adapter's refusal of the
        // subscriber as the contract the change ends in would meet it — named
        // here, before the tenant confirms. A change made now in a trial ends
        // in no contract, and nothing refuses it; one scheduled in a trial
        // asks its contract when it is scheduled.
        const zone = installationZoneOf(this.settings);
        const tax = await this.subscribers?.quotedTaxFor(
            { tenantId },
            taxPeriodOfPlanChange({
                proration,
                effectiveAt,
                appliedAt: options.appliedAt ?? null,
                sub,
                now,
                targetCycle,
                zone,
            }),
        );
        const endsInAContract = !(madeNow && ctx.status === 'TRIAL');
        const refusal = tax && endsInAContract ? this.subscribers!.refusalOfQuoted(tax) : null;
        if (refusal) blockers.push(refusal);

        // The add-ons the target holds whole end with a change made now, and
        // their rest is set off against what it costs; one that waits for the
        // end of the term names those that will end when it takes effect, and
        // credits nothing. "Does not fit" is asked first, and a change refused
        // ends nothing.
        const chargeNet = proration?.prorataDeltaNet ?? 0;
        // A subscription that ends by the time a scheduled change would take
        // effect takes its add-ons with it, and the change is declined then.
        const endsFirst = !madeNow && landsAt !== null && landsAt <= changeLandsAt;
        const addOns =
            blockers.length === 0 && !endsFirst && addOnStores && subscription
                ? await (madeNow ? addOnsOfAPlanChange : addOnsOfAScheduledChange)(addOnStores, {
                      tenantId,
                      subscription,
                      target: { name: targetSnap.name, features: target.features },
                      keepsVersion,
                      at: changeLandsAt,
                      running,
                      chargeNet,
                      zone,
                  })
                : noAddOnsOf(chargeNet);
        warnings.push(...addOns.warnings);

        // Only a period of its own moves anything there: in the same rhythm
        // the period charged, its discounts and its reductions run on.
        const earlierContractNet =
            proration?.basis === 'newPeriod' && blockers.length === 0
                ? await this.movedOnTheContractLeft(
                      tenantId,
                      {
                          plan: targetSnap,
                          planVersionId: targetVersionId,
                          currency: catalog.currency,
                          billingCycle: targetCycle,
                          priceNet: proration.targetPriceNet,
                      },
                      now,
                  )
                : null;

        // Trial projection (app-specific) — only relevant during an active trial.
        const projectedTrialEndsAt =
            this.trialProjection && sub.status === 'TRIAL'
                ? await this.trialProjection.projectTrialEndsAt({
                      currentPlan: sub.plan,
                      targetPlan,
                      currentTrialEndsAt: sub.trialEndsAt,
                      status: sub.status,
                      now,
                  })
                : null;

        return {
            changeType,
            planDirection,
            cycleDirection,
            current: { plan: currentSnap, billingCycle: sub.billingCycle },
            target: { plan: targetSnap, billingCycle: targetCycle, planVersionId: targetVersionId },
            effectiveAt,
            isImmediate,
            projectedTrialEndsAt,
            proration,
            limitsCheck,
            featuresLost,
            featuresGained,
            blockers,
            warnings,
            addOnsEnding: addOns.addOnsEnding,
            addOnsOverlapping: addOns.addOnsOverlapping,
            creditCurrency: addOns.creditCurrency,
            dueNet: addOns.dueNet,
            creditToAccountNet: addOns.creditToAccountNet,
            earlierContractNet,
            ...(tax && {
                tax,
                // One invoice: the change's own charge, with no credit beside
                // it, and no period of a renewal still to come. An activation
                // is charged the window it opens, not this difference.
                dueGross:
                    proration &&
                    options.appliedAt === undefined &&
                    blockers.length === 0 &&
                    addOns.addOnsEnding.length === 0 &&
                    !(cycleDirection === 'SAME' && awaitsItsRenewal(sub, now))
                        ? this.subscribers!.grossOfOneInvoice(tax, addOns.dueNet)
                        : null,
            }),
        };
    }

    /**
     * What stands in the way of a subscription that ended starting again on
     * `targetPlan` in `targetCycle` at `now` (`SC-CANC-039`): what the target
     * refuses a plan change onto it (`targetBlockers`), asked of its version
     * on sale, which starting again binds. Nothing of the subscription that
     * ended is asked — its end is what starting again lifts, its add-ons end
     * with it, and the plan it was on, a special contract's included, is over
     * rather than left. `preview` reads the subscription as it stands,
     * which for one that ended refuses every change.
     */
    async blockersOfStartingAgain(
        tenantId: string,
        targetPlan: string,
        targetCycle: BillingCycle,
        now: Date,
    ): Promise<PlanChangePreviewIssue[]> {
        assertBillingCycle(targetCycle, `A return of tenant ${tenantId} to ${targetPlan}`);
        const catalog = await this.catalogs.current();
        const targetPlanDef = findPlan(catalog, targetPlan);
        if (!targetPlanDef) throw planNotInCatalog(targetPlan);
        const onSale = await this.readVersionOnSale(catalog, targetPlan, now);
        const soldAs = onSale?.plan ?? targetPlanDef;
        const usage = await this.usageSnapshot.snapshot(tenantId);
        const quotaKeys = new Set([...Object.keys(soldAs.quotas), ...Object.keys(usage)]);
        return this.targetBlockers(
            soldAs,
            { key: targetPlan, name: targetPlanDef.name ?? targetPlanDef.id },
            targetCycle,
            [...quotaKeys].map((quotaKey) => ({
                quotaKey,
                used: usage[quotaKey] ?? 0,
                targetMax: soldAs.quotas[quotaKey] ?? 0,
            })),
        );
    }

    /**
     * Whether `planKey` is sold in `cycle` to a subscription that starts again
     * on it at `now`: the rhythm `blockersOfStartingAgain` would refuse, on
     * its own. False for a plan the catalogue does not hold. Its version is
     * read on `tx` where the caller holds one.
     */
    async startsAgainInRhythm(
        planKey: string,
        cycle: BillingCycle,
        now: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const catalog = await this.catalogs.current();
        const planDef = findPlan(catalog, planKey);
        if (!planDef) return false;
        const onSale = await this.readVersionOnSale(catalog, planKey, now, tx);
        return !isPlanNotSoldInCycle(onSale?.plan ?? planDef, cycle);
    }

    /**
     * What a plan change meets of the target itself, sold as `soldAs`: a
     * rhythm it is not sold in, a plan sold only by a contract of its own, and
     * usage today it would not hold. One answer for a change and for a
     * subscription that starts again on the target, so the two are refused
     * alike.
     */
    private targetBlockers(
        soldAs: PlanDef,
        target: { readonly key: string; readonly name: string },
        cycle: BillingCycle,
        quotas: readonly QuotaAgainstTarget[],
    ): PlanChangePreviewIssue[] {
        const blockers: PlanChangePreviewIssue[] = [];
        if (isPlanNotSoldInCycle(soldAs, cycle)) blockers.push(planNotSoldInCycle(soldAs, cycle));
        if ((this.blockedPlans?.asTarget ?? []).includes(target.key)) {
            blockers.push({
                code: BILLING_ERROR_CODES.PLAN_NOT_SELF_SERVICE,
                message: `${target.name} is only activated via a special contract. Please contact the contract manager.`,
                params: { planName: target.name, planKey: target.key },
            });
        }
        blockers.push(...quotaOverTargetBlockers(quotas, target.name));
        return blockers;
    }

    /**
     * The bookings still running when the change lands whose add-on cannot run
     * on the target plan, each with the first reason, its name and the earliest
     * day it can end — or the version it continues on, where that is the one
     * in the way (`addOnInTheWay`). Empty without the bundle module, which
     * is a consumer that has no bookings at all rather than one whose bookings
     * are being ignored.
     */
    private async bookingsTheTargetCannotCarry(
        sub: Pick<
            SubscriptionUsageRecord,
            'id' | 'currentPeriodEnd' | 'canceledAt' | 'canceledEffectiveAt'
        >,
        target: PlanBeside,
        landsAt: Date,
        now: Date,
    ): Promise<
        Array<{
            misfit: AddOnMisfit;
            bundleName: string;
            until: string;
            lastDay: string;
            continuesOn: ContinuesOn | null;
        }>
    > {
        const subscriptionId = sub.id;
        if (!this.subscriptionBundles || !subscriptionId) return [];
        const held = await heldAddOnMisfits(
            this.subscriptionBundles,
            this.bundles,
            { id: subscriptionId, endsAt: cancellationLandsAt(sub) },
            target,
            landsAt,
            (await this.addOnsAhead?.of(subscriptionId)) ?? [],
        );
        const zone = installationZoneOf(this.settings);
        return held.map((one) => ({ misfit: one.misfit, ...addOnInTheWay(one, sub, now, zone) }));
    }

    /**
     * What the subscription pays for its plan per billing cycle, net: the
     * version it is bound to, priced as the contract freeze bills it. Where no
     * repository reads versions, or the subscription is bound to none, the
     * catalogue is the only reading there is and its price stands in. Null
     * where the plan is not sold in the rhythm, or is sold under a special
     * contract whose price no catalogue holds, and where the version bound
     * cannot be read: the catalogue's price there would be the newest one
     * shown as the one paid. That case is logged rather than thrown, so the
     * account read it sits in still answers with everything else.
     */
    async planPriceNet(
        sub: Pick<SubscriptionUsageRecord, 'plan' | 'billingCycle' | 'planVersion'>,
    ): Promise<number | null> {
        const catalog = await this.catalogs.current();
        const bound = await this.readBoundPlan(catalog, sub);
        if (bound.kind === 'unreadable') {
            this.logger.warn(
                `A subscription on plan '${sub.plan}' is bound to plan version ` +
                    `'${bound.planVersionId}', which the plan repository does not read as a ` +
                    'version of that plan. Its price is shown as unknown until the binding is repaired.',
            );
            return null;
        }
        const plan = bound.kind === 'read' ? bound.plan : findPlan(catalog, sub.plan);
        return plan ? listPriceNet(plan, sub.billingCycle as BillingCycle) : null;
    }

    /**
     * The plan key is compared as the contract freeze compares it: a version
     * row carries its plan's key, whatever the schema stores.
     */
    private async readBoundPlan(
        catalog: PlanCatalog,
        sub: Pick<SubscriptionUsageRecord, 'plan' | 'planVersion'>,
    ): Promise<BoundPlanReading> {
        const planVersionId = sub.planVersion?.id;
        if (!planVersionId || !this.plans?.findVersionById) return { kind: 'none' };
        const bound = await this.plans.findVersionById(planVersionId);
        if (!bound || bound.planId !== sub.plan) return { kind: 'unreadable', planVersionId };
        return { kind: 'read', plan: planDefOfVersion(catalog, sub.plan, bound) };
    }

    /**
     * The id of the version of `planKey` on sale at `asOf` — the one an
     * activation then binds — or null where nothing reads versions, or none
     * is on sale.
     */
    async versionOnSaleOf(planKey: string, asOf: Date): Promise<string | null> {
        if (!this.plans) return null;
        return (await versionOnSale(this.plans, planKey, asOf))?.id ?? null;
    }

    /** The version of a plan on sale at `asOf`, as a plan and with its id; null where nothing reads versions. */
    private async readVersionOnSale(
        catalog: PlanCatalog,
        planKey: string,
        asOf: Date,
        tx?: TransactionContext,
    ): Promise<{ versionId: string; plan: PlanDef } | null> {
        if (!this.plans) return null;
        const onSale = await versionOnSale(this.plans, planKey, asOf, tx);
        return onSale
            ? { versionId: onSale.id, plan: planDefOfVersion(catalog, planKey, onSale) }
            : null;
    }

    private classify(
        catalog: PlanCatalog,
        currentPlan: string,
        currentCycle: string,
        targetPlan: string,
        targetCycle: string,
    ): PlanChangeType {
        if (currentPlan === targetPlan && currentCycle === targetCycle) return 'NOOP';
        if (currentPlan === targetPlan) return 'CYCLE_CHANGE';
        return planDirectionOf(catalog, currentPlan, targetPlan) === 'UP' ? 'UPGRADE' : 'DOWNGRADE';
    }

    /**
     * What a period of its own opened now sets off of the one the tenant is
     * in, as the journal writes it — at what that period still costs, after
     * its discounts and what was taken back or credited of it (`SC-PRIC-116`);
     * null where no journal keeps the account.
     */
    private async restSetOffBy(tenantId: string, now: Date): Promise<number | null> {
        return (await this.charges?.restSetOffAt(tenantId, now)) ?? null;
    }

    /**
     * What the account books at `now` on the contracts before it once `target`
     * opens a period of its own then, worked out by the derivation that writes
     * it (`SubscriberChargeService.chargesOfOpening`). The contract is not
     * composed for it: of the one to come, nothing but its plan's price turns
     * the entries on the others, and what the add-ons move is named with them.
     * Null where no journal keeps the account.
     */
    private async movedOnTheContractLeft(
        tenantId: string,
        target: PlanLineNotYetWritten,
        now: Date,
    ): Promise<number | null> {
        const { planVersionId, billingCycle } = target;
        const timeZone = installationZoneOf(this.settings);
        const period = initialPeriodWindow(now, billingCycle, timeZone);
        const opened = await this.charges?.chargesOfOpening(tenantId, {
            billingCycle,
            planVersionId,
            periodStart: period.start,
            periodEnd: period.end,
            timeZone,
            contract: {
                effectiveFrom: now,
                lineItems: [planLineNotYetWritten(target)],
            },
        });
        return opened?.earlierContractNet ?? null;
    }

    /**
     * What the change costs today: the difference over what is left of the
     * period that runs now in the same rhythm (`periodRunningNow`), or a period
     * of its own less the rest of the one the row names — `remainderNet` where
     * the journal says it, else at `currentPriceNet`.
     */
    private computeProration(
        sub: PeriodOfARow,
        now: Date,
        cycleDirection: CycleDirection,
        {
            currentPriceNet,
            targetPriceNet,
            remainderNet,
        }: { currentPriceNet: number; targetPriceNet: number; remainderNet: number | null },
    ): ProrationDto {
        const running = periodRunningNow(sub, now);
        // A subscription with no period yet has nothing paid to run inside:
        // the change opens its first period, in full.
        if (sub.currentPeriodEnd === null || running === null) {
            return computeNewPeriodCharge({
                periodStart: now,
                periodEnd: now,
                now,
                currentPriceNet,
                targetPriceNet,
            });
        }
        // In the same rhythm the target runs inside the period already paid
        // (`SC-CHG-020`); a longer rhythm is a period of its own that starts
        // today (`SC-CHG-021`), and taking a difference between a year's price
        // and a month's over what is left of the month prices nothing.
        const prices = { now, currentPriceNet, targetPriceNet };
        if (cycleDirection === 'SAME') {
            return computeProration({
                ...prices,
                periodStart: running.start,
                periodEnd: running.end,
            });
        }
        return computeNewPeriodCharge({
            ...prices,
            periodStart: sub.currentPeriodStart ?? sub.startedAt ?? now,
            periodEnd: sub.currentPeriodEnd,
            ...(remainderNet !== null && { remainderNet }),
        });
    }
}

/** Every quota of `today`, of `then` and of the usage, held against what `then` allows. */
function limitsCheckOf(
    usage: Readonly<Record<string, number>>,
    today: Readonly<Record<string, number>>,
    then: Readonly<Record<string, number>>,
): Record<string, LimitsCheckRow> {
    const rows: Record<string, LimitsCheckRow> = {};
    for (const key of new Set([today, then, usage].flatMap((one) => Object.keys(one)))) {
        const used = usage[key] ?? 0;
        const targetMax = then[key] ?? 0;
        rows[key] = {
            used,
            currentMax: today[key] ?? 0,
            targetMax,
            exceeded: exceedsTarget(used, targetMax),
        };
    }
    return rows;
}

function planNotInCatalog(planKey: string): NotFoundException {
    return new NotFoundException({
        code: BILLING_ERROR_CODES.PLAN_NOT_IN_CATALOG,
        message: `Plan "${planKey}" is not in the catalog`,
        params: { planKey },
    });
}

/**
 * The period the invoice for a plan change covers, which its rate is decided
 * over. An activation (`appliedAt`) is charged for the window it opens,
 * whichever way the plan moves: from that day, or from the end of a trial. A
 * change charged now covers the rest of the period it runs inside, or the
 * period a longer rhythm opens today (`SC-CHG-020`, `SC-CHG-021`); any other
 * the first period in the target rhythm from the day it takes effect, or from
 * the end of a trial.
 */
function taxPeriodOfPlanChange(change: {
    proration: ProrationDto | null;
    effectiveAt: Date | null;
    appliedAt: Date | null;
    sub: { trialEndsAt: Date | null; status: string };
    now: Date;
    targetCycle: BillingCycle;
    zone: string;
}): TaxPeriod {
    const { proration, now, targetCycle, zone } = change;
    const trialEnd = change.sub.status === 'TRIAL' ? change.sub.trialEndsAt : null;
    if (change.appliedAt) return shownTaxPeriod(trialEnd ?? change.appliedAt, targetCycle, zone);
    if (proration?.basis === 'difference') return { from: now, until: proration.periodEnd };
    if (proration) return shownTaxPeriod(now, targetCycle, zone);
    return shownTaxPeriod(change.effectiveAt ?? trialEnd ?? now, targetCycle, zone);
}

function priceForCycle(snap: PlanSnapshotDto, cycle: string): number | null {
    return cycle === 'YEARLY' ? snap.yearlyNet : snap.monthlyNet;
}

function boundPlanVersionUnreadable(
    planKey: string,
    planVersionId: string,
): UnprocessableEntityException {
    return new UnprocessableEntityException({
        code: BILLING_ERROR_CODES.BOUND_PLAN_VERSION_UNREADABLE,
        message:
            `The plan version this subscription is bound to (${planVersionId}) cannot be read ` +
            `for plan "${planKey}", so no change can be quoted.`,
        params: { planKey, planVersionId },
    });
}
