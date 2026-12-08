// Taking a version offer: the switch to a newer version of the subscriber's
// own plan (`SC-SUB-021`).
//
// The offer decides and this carries it out. The offer is read again here
// rather than taken from the page: the caller names the version it was shown,
// and the switch goes ahead only while that is still the version offered — a
// version published, ended or taken in between, or a subscription that moved,
// is refused with the offer as it now stands. The write holds the row to what
// the decision was read from — the version bound, nothing scheduled, the
// cancellation — and binds the version named or nothing, so a change landing
// between the read and the write is refused rather than written over.
//
// What kind of offer it is decides how it is taken. An improvement and one
// that costs more for more apply at once, on the plan and in the rhythm the
// subscription has, and keep its term and its period. What that costs is the
// charge journal's to say, not this service's: a successor contract taking
// effect inside a paid period is charged the difference where its plan line is
// dearer, and nothing where it is not (`SC-CHG-020`, `SC-PRIC-109`) — so an
// improvement is free, and a version dearer only in the rhythm the subscriber
// does not pay in costs them nothing either. One that takes something away is
// scheduled for the end of the term like a downgrade, bound to the version
// offered, and refused like one while today's usage would not fit — and where
// that version stops being sold before the term ends, since it could not be
// bound then.
//
// A switch made now ends the add-ons the version offered includes whole, as a
// plan change made now does (`SC-CHG-029`): each end recorded and the booking
// ended once the switch is written, the contract written after them naming
// each, and the journal crediting their rest on the invoice of the switch.
// The offer named them; the page that showed it may name the ones it showed,
// and an offer that ends others by now is refused with the offer as it stands.
// A switch scheduled for the end of the term cancels nothing: the add-ons it
// includes end when the run makes it (`PendingPlanMaterializationService`),
// and until then they run and are paid for.

import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import type {
    BillingCycle,
    ImmediatePlanChangeInput,
    PlanCatalogSettings,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionWritePort,
    UsageSnapshotPort,
    VersionOfferTerms,
    VersionSwitchResult,
} from '@saasicat/core';
import { BILLING_ERROR_CODES, installationZoneOf, isVersionActiveAt } from '@saasicat/core';

import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { freezeOrTakeBack, takeBackPlanChange } from './contract-or-take-back.js';
import { endsTheAddOnsShown } from './add-ons-a-plan-change-ends.js';
import { CoveredAddOnEndService, endWithTheChange } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import { quotaOverTargetBlockers } from './quota-over-target.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import {
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    USAGE_SNAPSHOT_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { VersionOfferService } from './version-offer.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';

@Injectable()
export class VersionSwitchService {
    private readonly logger = new Logger(VersionSwitchService.name);

    constructor(
        @Inject(VersionOfferService) private readonly offers: VersionOfferService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(USAGE_SNAPSHOT_PORT_TOKEN) private readonly usage: UsageSnapshotPort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // What a switch scheduled now records as agreed, and the zone a
        // refusal's days are read in. Optional only so a test can build the
        // service directly; the platform always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings:
            (AgreementSettings & Pick<PlanCatalogSettings, 'timeZone'>) | null = null,
        // Ends the add-ons a switch made now includes; without it they run on.
        @Optional()
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
    ) {}

    /**
     * Takes the offer of `planVersionId`, provided it is still the one offered.
     * `recordsWhatStands` is the caller's record of a switch made — its audit
     * entry — for a switch that stands without its contract, which is refused
     * once that is written (`PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`).
     * `addOnsShown` are the bookings the page said would end, where it names
     * them: the switch goes ahead only while the offer ends those and no
     * other, as it does the version.
     */
    async take(
        tenantId: string,
        planVersionId: string,
        now = new Date(),
        recordsWhatStands: (result: VersionSwitchResult) => Promise<void> = async () => {},
        addOnsShown?: readonly string[],
    ): Promise<VersionSwitchResult> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub) {
            throw subscriptionNotFound(tenantId);
        }
        const offer = await this.offers.termsFor(tenantId, sub, now);
        if (
            offer?.offered.planVersionId !== planVersionId ||
            (addOnsShown && !endsTheAddOnsShown(offer, addOnsShown))
        ) {
            throw offerChanged(planVersionId, offer);
        }

        // Where contracts are frozen, a switch ends in one naming the tenant's
        // subscriber. Refused here, while nothing has moved, and asked of the
        // contract it ends in: from the end of the term where the switch waits
        // for it, or from today. A switch made today is one with its contract
        // (`SC-CHG-025`), so that contract is composed at the version offered
        // and checked whole; in a trial it ends in none, and asks for the party
        // alone.
        const atTermEnd = offer.class === 'takes-something-away';
        if (atTermEnd) {
            await this.contractFreeze?.assertPartyFor(
                tenantId,
                intendedContractOf(sub, new Date(offer.takesEffectAt)),
            );
        } else {
            await this.contractFreeze?.assertContractFor(
                tenantId,
                { plan: sub.plan, planVersionId: offer.offered.planVersionId },
                contractUnlessTrialOf(sub, now),
                { endsAddOns: offer.addOnsEnding.map((ending) => ending.subscriptionBundleId) },
            );
        }

        return atTermEnd
            ? this.scheduleAtTermEnd(tenantId, sub, offer, now)
            : this.switchNow(tenantId, sub, offer, now, recordsWhatStands);
    }

    private async switchNow(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
        recordsWhatStands: (result: VersionSwitchResult) => Promise<void>,
    ): Promise<VersionSwitchResult> {
        const cycle = sub.billingCycle as BillingCycle;
        // A version gone since the offer was read is refused by the store with
        // the code the offer would have given.
        const change: ImmediatePlanChangeInput = {
            planId: sub.plan,
            cycle,
            // The term and the period stay as they are: nothing restarts.
            periodStart: null,
            periodEnd: null,
            timeZone: installationZoneOf(this.settings),
            nextStatus: null,
            expectedCanceledAt: sub.canceledAt ?? null,
            expectedPlanVersionId: offer.bound.planVersionId,
            keepsBoundVersion: false,
            quotedPlanVersionId: offer.offered.planVersionId,
            quotedVersionOnly: true,
        };
        const result = await answeringRefusals(
            () => this.subscriptionWrite.changePlanImmediate(tenantId, change),
            {},
            installationZoneOf(this.settings),
        );
        if (!result.claimed) throw await this.refusedAfterTheRead(tenantId, offer, now);
        this.entitlements.invalidateTenant(tenantId);
        const made = {
            read: sub,
            wrote: change,
            boundAfter: offer.offered.planVersionId,
            what: 'a version switch',
        };
        const ports = {
            contractFreeze: this.contractFreeze,
            writes: this.subscriptionWrite,
            entitlements: this.entitlements,
            logger: this.logger,
        };
        const wasTrial = sub.status === 'TRIAL';
        // The add-ons the version offered includes end with it, after the
        // switch and before its contract, which credits them. A trial was
        // charged nothing, so their ends are not recorded.
        const endedAddOns = await endWithTheChange(
            this.addOnEnds,
            ports,
            {
                tenantId,
                subscriptionId: sub.id ?? null,
                addOns: offer.addOnsEnding,
                at: now,
                by: { kind: 'version-switch', planKey: sub.plan },
                recorded: !wasTrial,
            },
            { what: made.what, takeBack: () => takeBackPlanChange(ports, tenantId, made) },
        );
        if (endedAddOns.length > 0) this.entitlements.invalidateTenant(tenantId);

        // A trial commits to no period and is charged nothing; its contract is
        // frozen when it converts.
        if (!wasTrial) {
            const recordCharges = (): Promise<void> =>
                recordChargesAfter(this.charges, tenantId, 'a version switch', this.logger);
            await freezeOrTakeBack(
                ports,
                tenantId,
                {
                    plan: sub.plan,
                    cycle,
                    effectiveFrom: now,
                    endsAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                },
                {
                    ...made,
                    putsBackWithIt: () =>
                        this.addOnEnds?.putBack(tenantId, endedAddOns) ?? Promise.resolve(),
                },
                async () => {
                    await recordCharges();
                    await recordsWhatStands(resultOf(offer, true, now));
                },
            );
            await recordCharges();
        }
        return resultOf(offer, true, now);
    }

    private async scheduleAtTermEnd(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        offer: VersionOfferTerms,
        now: Date,
    ): Promise<VersionSwitchResult> {
        const takesEffectAt = new Date(offer.takesEffectAt);
        // A cancellation outstanding lands at the end of the term at the
        // latest, and a change due on a subscription that has ended is declined
        // when it comes due — so recording it would promise something that
        // never happens.
        const endsAt = sub.canceledEffectiveAt ?? sub.canceledAt ?? null;
        if (endsAt !== null && endsAt <= takesEffectAt) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.VERSION_SWITCH_AFTER_CANCELLATION,
                message:
                    'This subscription ends before this version would take effect, so it cannot be switched to.',
                params: {
                    canceledEffectiveAt: endsAt.toISOString(),
                    takesEffectAt: offer.takesEffectAt,
                },
            });
        }
        // Bound when the change comes due, so it has to be sold then.
        if (!isVersionActiveAt(offer.offered, takesEffectAt)) {
            throw new ConflictException({
                code: BILLING_ERROR_CODES.VERSION_ENDS_BEFORE_SWITCH,
                message:
                    'This version stops being sold before it would take effect, so it cannot be switched to.',
                params: {
                    takesEffectAt: offer.takesEffectAt,
                    validUntil: offer.offered.validUntil,
                    endsAt: offer.offered.endsAt,
                },
            });
        }
        await this.refuseWhatWouldNotFit(tenantId, offer);

        // A subscription gone since the offer was read is refused by the store
        // with the code a read would have given.
        const scheduled = await answeringRefusals(
            () =>
                this.subscriptionWrite.schedulePlanChange(tenantId, {
                    pendingPlan: sub.plan,
                    pendingBillingCycle: sub.billingCycle,
                    pendingEffectiveAt: takesEffectAt,
                    expectedCanceledAt: sub.canceledAt ?? null,
                    expectedPlanVersionId: offer.bound.planVersionId,
                    expectedPendingPlan: null,
                    pendingChangeVersionId: offer.offered.planVersionId,
                    pendingAgreement: agreementNamed(this.settings, sub.billingCycle, now),
                }),
            {},
            installationZoneOf(this.settings),
        );
        if (!scheduled.claimed) throw await this.refusedAfterTheRead(tenantId, offer, now);
        this.entitlements.invalidateTenant(tenantId);
        return resultOf(offer, false, takesEffectAt);
    }

    /**
     * Why a write claimed nothing, as far as can be told afterwards: where the
     * version named is no longer the one offered, that is the answer, with the
     * offer as it now stands; otherwise the subscription moved.
     */
    private async refusedAfterTheRead(
        tenantId: string,
        taken: VersionOfferTerms,
        now: Date,
    ): Promise<ConflictException> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        const offer = sub ? await this.offers.termsFor(tenantId, sub, now) : null;
        const named = taken.offered.planVersionId;
        return offer?.offered.planVersionId === named
            ? subscriptionChanged()
            : offerChanged(named, offer);
    }

    /** Refused like a downgrade: usage today that the version offered would not hold. */
    private async refuseWhatWouldNotFit(tenantId: string, offer: VersionOfferTerms): Promise<void> {
        const used = await this.usage.snapshot(tenantId);
        const target = offer.offered.quotas;
        const keys = new Set([...Object.keys(offer.bound.quotas), ...Object.keys(target)]);
        const blockers = quotaOverTargetBlockers(
            [...keys].map((quotaKey) => ({
                quotaKey,
                used: used[quotaKey] ?? 0,
                targetMax: target[quotaKey] ?? 0,
            })),
            offer.plan,
        );
        if (blockers.length === 0) return;
        throw new BadRequestException({
            code: BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED,
            message: 'Plan change is blocked.',
            blockers,
        });
    }
}

function resultOf(
    offer: VersionOfferTerms,
    immediate: boolean,
    takesEffectAt: Date,
): VersionSwitchResult {
    return {
        class: offer.class,
        fromPlanVersionId: offer.bound.planVersionId,
        planVersionId: offer.offered.planVersionId,
        immediate,
        takesEffectAt: takesEffectAt.toISOString(),
    };
}

function offerChanged(planVersionId: string, offer: VersionOfferTerms | null): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.VERSION_OFFER_CHANGED,
        message: 'The offer changed since it was shown. Look at the current one before switching.',
        params: { planVersionId },
        offer,
    });
}

function subscriptionChanged(): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
    });
}
