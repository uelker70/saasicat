// A newer version of a subscriber's plan, read as an offer.
//
// A subscription keeps the version it is bound to (`SC-SUB-019`); a version
// published since is offered, never applied. What kind of offer it is decides
// how it can be taken, and it is judged against the version bound — the one
// the subscriber has — rather than against the candidate's predecessor.
// Taking it is `VersionSwitchService`'s; this reads what it would be.
//
// The version offered is the one a booking made now would bind — on sale by
// its validity window, as checkout prices it — and only when it is newer than
// the version bound: a subscription bound ahead of a window is not offered the
// version before it. An offer is only made where it could be taken: a
// subscription that has ended cannot switch, a plan kept for a special contract
// is not changed by self-service, and a version not sold in the subscription's
// rhythm cannot be switched to without changing the rhythm too.
//
// Nor while a scheduled change of plan or rhythm is still to land. An offer is
// judged against what the subscriber has, and until that change lands it is
// not known what they will have: a version that takes something away would
// take effect on the day they leave the plan anyway.
//
// Beside a retirement told for the version bound, the replacement is the early
// switch's to offer and one that takes something away waits for the move
// (`leftToTheRetirement`); a newer version that applies at once stands beside
// the notice.
//
// An offer taken at once also says what it does to the add-ons beside the
// plan: each one the version offered includes whole ends with the switch, and
// the unused rest of what was charged for it is set off against what the
// switch costs — the difference of the plan line for what is left of the
// period, as the journal charges it (`SC-CHG-020`). Read at the moment the
// offer is read, which is the moment a switch taking it is made.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    PlanCatalogSettings,
    PlanRepository,
    PlanVersionRow,
    QuotedTaxBlockersView,
    SubscriptionContractRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    VersionOfferSide,
    VersionOfferView,
    VersionOfferWithDays,
    WithDays,
} from '@saasicat/core';
import {
    assertBillingCycle,
    classifyVersionOffer,
    installationZoneOf,
    isVersionActiveAt,
    withDays,
} from '@saasicat/core';

import { PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { SubscriberService } from '../subscriber/subscriber.service.js';
import { shownTaxPeriod, type TaxPeriod } from '../tax/tax-treatments.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import {
    addOnsViewOf,
    noAddOnsOf,
    type AddOnsOfAPlanChange,
} from './add-ons-a-plan-change-ends.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import { leftToTheRetirement } from './offer-beside-a-retirement.js';
import {
    awaitsItsRenewal,
    endOfTheTermRunningNow,
    periodRunningNow,
} from './period-running-now.js';
import { listPriceNet } from './plan-helpers.js';
import { AnnouncedMoveService } from './announced-move.service.js';
import { planPricePaid } from './plan-price-paid.js';
import { computeProration } from './proration.js';
import {
    SELF_SERVICE_BLOCKED_PLANS_TOKEN,
    type SelfServiceBlockedPlans,
} from './self-service-policy.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';
import { versionOnSale } from './version-on-sale.js';
import { VersionRetirementService } from './version-retirement.service.js';
import { comparedFieldsOf, planOfVersion, versionSideOf } from './version-sides.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';

/**
 * A scheduled change that has not landed yet. A change of rhythm alone is
 * scheduled with the plan it keeps, so `pendingPlan` names both.
 */
function awaitsAChange(sub: SubscriptionUsageRecord): boolean {
    return Boolean(sub.pendingPlan);
}

@Injectable()
export class VersionOfferService {
    private readonly logger = new Logger(VersionOfferService.name);

    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        // Optional — without a repository that reads versions there is no
        // version bound to compare, and so no offer.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_PLANS_TOKEN)
        private readonly blockedPlans: SelfServiceBlockedPlans | null = null,
        // Present where plan versions are retired; without it no retirement
        // is told, and none has a way of its own to leave an offer to.
        @Optional()
        @Inject(VersionRetirementService)
        private readonly retirements: Pick<
            VersionRetirementService,
            'toldRetirementsOf'
        > | null = null,
        // The zone the days beside `takesEffectAt` are read in, so every
        // answer that carries an offer — a refusal included — carries its
        // days; UTC where the file names none, or where a test builds the
        // service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Provided by this module, so required in the container: an offer
        // that weighs no add-on ends none. Null only in a service constructed
        // directly.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: AddOnsBesideAChangeService | null = null,
        // Optional — where contracts are frozen, the plan line of the one in
        // force is what the switch's difference is taken from.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository | null = null,
        // The tax the tenant's subscriber is charged, which the terms state
        // beside the amounts. Provided with contracts (`contractFreeze`), and
        // without them there is no subscriber to decide it for.
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: Pick<
            SubscriberService,
            'quotedTaxFor' | 'grossOfOneInvoice' | 'refusalOfQuoted'
        > | null = null,
        // The names the versions are compared by (`standingNamesFrom`). Provided
        // wherever this module is; null only in a service constructed directly.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: NamesOfFeatures | null = null,
        // Where plan versions are retired: an offer taken in place of a move
        // that was due costs the difference to the price told from its date.
        @Optional()
        @Inject(AnnouncedMoveService)
        private readonly announcedMoves: Pick<AnnouncedMoveService, 'leftBehindOn'> | null = null,
    ) {}

    /**
     * The offer for the tenant's subscription, with what taking it now does
     * to the add-ons beside the plan, or null where there is none it could
     * take.
     */
    async offerFor(tenantId: string, now = new Date()): Promise<VersionOfferWithDays | null> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        return this.termsFor(tenantId, sub, now);
    }

    /** The same, for a subscription the caller has already read. */
    async termsFor(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<VersionOfferWithDays | null> {
        const offer = await this.offerForSubscription(sub, now);
        if (!offer) return null;
        const addOns = await this.addOnsOfTaking(tenantId, sub, offer, now);
        return {
            ...offer,
            ...addOnsViewOf(addOns),
            // The version changes inside the period that runs and opens none, so
            // taking the offer charges of the time before it what the add-ons it
            // ends owe, and all that waited for the move of a retirement it takes
            // the place of. The rest is the next run's to charge.
            openPeriods: openPeriodsWithDays(addOns.openPeriods, installationZoneOf(this.settings)),
            ...(await this.taxOfTaking(tenantId, sub, offer, addOns, now)),
        };
    }

    /**
     * The tax taking `offer` is charged at, over the period its invoice
     * covers, and the refusal of the subscriber its contract would meet —
     * named here, before the tenant confirms. A switch made now in a trial
     * ends in no contract, and nothing refuses it. Its gross where what it
     * charges now is one invoice: none with a credit beside it, and none with
     * the period of a renewal still to come.
     */
    private async taxOfTaking(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferView,
        addOns: AddOnsOfAPlanChange,
        now: Date,
    ): Promise<QuotedTaxBlockersView> {
        const subscribers = this.subscribers;
        if (!subscribers) return {};
        const cycle = sub.billingCycle;
        assertBillingCycle(cycle, `The subscription of tenant ${tenantId}`);
        const tax = await subscribers.quotedTaxFor(
            { tenantId },
            taxPeriodOfTaking(sub, offer, { now, cycle, zone: installationZoneOf(this.settings) }),
        );
        const writesAContract = offer.class === 'takes-something-away' || sub.status !== 'TRIAL';
        const refusal = writesAContract ? subscribers.refusalOfQuoted(tax) : null;
        const blockers = refusal ? [refusal] : [];
        return {
            tax,
            blockers,
            dueGross:
                blockers.length === 0 &&
                addOns.addOnsEnding.length === 0 &&
                !awaitsItsRenewal(sub, now)
                    ? subscribers.grossOfOneInvoice(tax, addOns.dueNet)
                    : null,
        };
    }

    /**
     * The offer alone, for a subscription the caller has already read — as a
     * notice of it records it: what taking it does to the add-ons is read when
     * it is taken, not when it is told.
     */
    async offerForSubscription(
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<WithDays<VersionOfferView, 'takesEffectAt'> | null> {
        if (!this.couldSwitch(sub, now)) return null;

        const read = await this.readVersions(sub, now);
        if (!read) return null;
        const { boundRow, offeredRow } = read;
        if (offeredRow.version <= boundRow.version) return null;
        // The repository answers by window already; this holds a repository
        // of the application's own to the same rule, on the row it returned.
        if (!isVersionActiveAt(offeredRow, now)) return null;

        const standingNames = await standingNamesFrom(this.entitlements);
        const boundPlan = planOfVersion(standingNames, sub.plan, boundRow);
        const offeredPlan = planOfVersion(standingNames, sub.plan, offeredRow);
        if (listPriceNet(offeredPlan, sub.billingCycle as BillingCycle) === null) return null;

        const bound = versionSideOf(boundRow, boundPlan);
        const offered = versionSideOf(offeredRow, offeredPlan);
        const verdict = classifyVersionOffer(
            comparedFieldsOf(boundPlan),
            comparedFieldsOf(offeredPlan),
        );
        if (verdict.class === 'same') return null;
        const told =
            sub.id && this.retirements
                ? await this.retirements.toldRetirementsOf({ ...sub, id: sub.id })
                : [];
        const replacementsTold = told.map((notice) => notice.replacement.planVersionId);
        if (
            leftToTheRetirement({ versionId: offeredRow.id, kind: verdict.class }, replacementsTold)
        ) {
            return null;
        }

        const takesEffectAt =
            verdict.class === 'takes-something-away'
                ? endOfTheTermRunningNow(
                      // SAFETY: the usage port types the rhythm as a string, but
                      // the column behind it is the `BillingCycle` enum in the
                      // canonical schema, so the database holds it to the two
                      // values.
                      { ...sub, billingCycle: sub.billingCycle as BillingCycle },
                      now,
                  )
                : now;

        return withDays(
            {
                plan: sub.plan,
                bound,
                offered,
                class: verdict.class,
                changes: [...verdict.changes],
                takesEffectAt: takesEffectAt.toISOString(),
            },
            ['takesEffectAt'],
            installationZoneOf(this.settings),
        );
    }

    /**
     * What taking the offer now does to the add-ons beside the plan, and what
     * it costs once their rest is credited. One that takes something away
     * waits for the end of the term and costs nothing now; it names the
     * add-ons the version will include then, which end when it takes effect.
     */
    private async addOnsOfTaking(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferView,
        now: Date,
    ): Promise<AddOnsOfAPlanChange> {
        const cycle = sub.billingCycle;
        assertBillingCycle(cycle, `The subscription of tenant ${tenantId}`);
        if (offer.class === 'takes-something-away') {
            if (!this.addOns) return noAddOnsOf(0);
            return this.addOns.ofScheduledVersionChange({
                tenantId,
                subscription: { id: sub.id ?? null, plan: sub.plan, billingCycle: cycle },
                target: { planKey: sub.plan, features: offer.offered.features },
                at: new Date(offer.takesEffectAt),
                chargeNet: 0,
                zone: installationZoneOf(this.settings),
            });
        }
        const chargeNet = await this.chargeOfSwitching(tenantId, sub, offer, cycle, now);
        if (!this.addOns) return noAddOnsOf(chargeNet);
        return this.addOns.ofVersionChange({
            tenantId,
            subscription: { id: sub.id ?? null, plan: sub.plan, billingCycle: cycle },
            target: { planKey: sub.plan, features: offer.offered.features },
            at: now,
            chargeNet,
            chargesFirst: 'whatEnds',
            zone: installationZoneOf(this.settings),
        });
    }

    /**
     * What a switch made now is charged: the difference of the plan line for
     * what is left of the period that runs now (`periodRunningNow`), where the
     * version offered is dearer than what is paid (`SC-CHG-020`) — the contract
     * in force's plan line, or the version bound where no contract names one.
     * Nothing in a trial, and nothing before a first period: neither is a
     * period paid.
     */
    private async chargeOfSwitching(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferView,
        cycle: BillingCycle,
        now: Date,
    ): Promise<number> {
        const period = periodRunningNow({ ...sub, billingCycle: cycle }, now);
        if (sub.status === 'TRIAL' || period === null) return 0;
        const priceIn = (side: VersionOfferSide) =>
            cycle === 'YEARLY' ? side.yearlyNet : side.monthlyNet;
        const leftBehind = await this.announcedMoves?.leftBehindOn(tenantId, now);
        const paid =
            (await planPricePaid(
                this.contracts,
                { tenantId, plan: sub.plan, cycle, now },
                {
                    move: leftBehind?.missed ?? null,
                    periodStart: period.start,
                    targetVersionId: offer.offered.planVersionId,
                },
            )) ??
            priceIn(offer.bound) ??
            0;
        return computeProration({
            periodStart: period.start,
            periodEnd: period.end,
            now,
            currentPriceNet: paid,
            targetPriceNet: priceIn(offer.offered) ?? 0,
        }).prorataDeltaNet;
    }

    /**
     * Whether the subscription could take a switch at all: not ended, nothing
     * outstanding, not held for a special contract.
     */
    private couldSwitch(sub: SubscriptionUsageRecord, now: Date): boolean {
        if (cancellationHasLanded(sub, now) || awaitsAChange(sub)) return false;
        const blocked = [
            ...(this.blockedPlans?.asSource ?? []),
            ...(this.blockedPlans?.asTarget ?? []),
        ];
        return !blocked.includes(sub.plan);
    }

    /**
     * The version bound and the one on sale now. Null where either cannot be
     * read — a binding the repository does not find as a version of the plan is
     * logged, since the subscription came with it joined.
     */
    private async readVersions(
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<{ boundRow: PlanVersionRow; offeredRow: PlanVersionRow } | null> {
        const boundId = sub.planVersion?.id;
        const plans = this.plans;
        if (!boundId || !plans?.findVersionById) return null;
        const [boundRow, offeredRow] = await Promise.all([
            plans.findVersionById(boundId),
            versionOnSale(plans, sub.plan, now),
        ]);
        if (!boundRow || boundRow.planId !== sub.plan) {
            this.logger.warn(
                `A subscription on plan '${sub.plan}' is bound to plan version '${boundId}', ` +
                    'which the plan repository does not read as a version of that plan. ' +
                    'No newer version is offered until the binding is repaired.',
            );
            return null;
        }
        if (!offeredRow || offeredRow.planId !== sub.plan) return null;
        return { boundRow, offeredRow };
    }
}

/**
 * The period the invoice for taking `offer` covers, which its rate is decided
 * over: for a switch made now inside a paid period, the rest of that period,
 * which its charge covers (`chargeOfSwitching`); otherwise the first period
 * charged at the version offered — from the day it takes effect, from the end
 * of a trial, or from now before a first period.
 */
function taxPeriodOfTaking(
    sub: SubscriptionUsageRecord,
    offer: VersionOfferView,
    at: { now: Date; cycle: BillingCycle; zone: string },
): TaxPeriod {
    const { now, cycle, zone } = at;
    if (offer.class === 'takes-something-away') {
        return shownTaxPeriod(new Date(offer.takesEffectAt), cycle, zone);
    }
    if (sub.status === 'TRIAL') return shownTaxPeriod(sub.trialEndsAt ?? now, cycle, zone);
    const running = periodRunningNow({ ...sub, billingCycle: cycle }, now);
    return running ? { from: now, until: running.end } : shownTaxPeriod(now, cycle, zone);
}
