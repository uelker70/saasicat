// What an activation at onboarding decides before it is written: the plan
// chosen, read against the subscription and the preview at one moment, refused
// where the subscription has ended, where it was concluded through an offer
// whose agreement still runs, where the change scheduled before it is due and
// cannot be made, where the preview blocks it, or where its contract could not
// be written; otherwise the window it opens and the add-ons the plan includes,
// which end with it. It reads through the application's ports, so it runs before
// the lock on the subscription the activation is written under
// (`BookingLock.writeAsDecided`), and writes nothing but what is due and not
// made yet: that is made first, and the tenant asked again.

import { BadRequestException, ConflictException } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    type SubscriptionContractRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { codedError } from '../errors/coded-error.js';
import { initialPeriodWindow } from './billing-period.js';
import { SUBSCRIPTION_CHANGED } from './booking-lock.js';
import type { ContractFreezePort } from './contract-freeze.tokens.js';
import { agreementFromAnOffer } from '../subscription-contract/agreement-from-an-offer.js';
import { contractInForceThen } from '../subscription-contract/contract-runs-from.js';
import type { CompleteOnboardingSubscriptionDto } from './dto/onboarding-subscription.dto.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';
import { makesWhatItStandsOn, type MakesWhatIsDue } from './make-what-was-due.js';
import type { PlanChangePreviewService } from './plan-change-preview.service.js';
import { subscriptionNotFound } from './subscription-not-found.js';

/** What an activation is decided over. */
export interface ActivationDeciders extends MakesWhatIsDue {
    readonly subscriptionUsage: SubscriptionUsagePort;
    readonly planPreview: PlanChangePreviewService;
    readonly contractFreeze: ContractFreezePort | null;
    /** Null where the installation keeps no contracts: then no agreement was concluded from an offer. */
    readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null;
}

/** An activation decided: the subscription as read, its moment, and what it writes. */
export interface ActivationDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly at: Date;
    readonly wasTrial: boolean;
    /** The window it opens, in the installation's zone; null in a trial, which keeps the one it has. */
    readonly period: { readonly start: Date; readonly end: Date } | null;
    /**
     * The version of the plan it was decided beside, the one on sale; null
     * where nothing reads plan versions. The store reads what is on sale
     * itself as it writes, so the write is held to this one
     * (`BookingLock.assertBoundTo`).
     */
    readonly planVersionId: string | null;
    /** The add-ons that version includes, which end with it. */
    readonly addOnsEnding: readonly CoveredAddOn[];
    /**
     * Whether a contract of the tenant began before it, in force or ended. A
     * charge points at a contract line, so without one no period before the
     * activation can be owed.
     */
    readonly followsAContract: boolean;
    /** The end of the contract the tenant leaves; null where it has none, or none runs. */
    readonly contractLeftEndsAt: Date | null;
}

/**
 * Decides the activation `dto` asks of `tenantId` at `at`, a window opened in
 * `zone`, over `ports`: what the store writes, or the refusal, thrown.
 */
export async function decideActivation(
    ports: ActivationDeciders,
    dto: CompleteOnboardingSubscriptionDto,
    tenantId: string,
    at: Date,
    zone: string,
): Promise<ActivationDecided> {
    const sub = await ports.subscriptionUsage.findForTenant(tenantId);
    if (!sub) {
        throw subscriptionNotFound(tenantId);
    }

    // Onboarding is a first activation, and a subscription that has ended
    // is not one. Its own guard rather than the plan route's: they are two
    // routes, and only one of them was checked.
    if (cancellationHasLanded(sub, at)) {
        throw new ConflictException({
            ...codedError(BILLING_ERROR_CODES.SUBSCRIPTION_ENDED),
            canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
        });
    }

    // A tenant who concluded an offer is past onboarding for as long as that
    // agreement runs, through every successor a booking or a plan change
    // wrote: a second click on "activate" in a tab opened before the offer
    // was concluded would otherwise replace it at the catalogue's prices. The
    // plan route is the way to change its plan. Any other contract does not
    // stop an activation — one on a subscription already charged ends the
    // add-ons its plan includes and credits their rest (`SC-CHG-054`) — and a
    // return after an end begins a new agreement.
    const contracts = ports.contracts ? await ports.contracts.list({ tenantId }) : [];
    const fromAnOffer = agreementFromAnOffer(contracts, at);
    if (fromAnOffer) {
        throw new ConflictException(
            codedError(BILLING_ERROR_CODES.SUBSCRIPTION_CONCLUDED_FROM_OFFER, {
                offerId: fromAnOffer.concluded.originalOfferId,
                effectiveFrom: fromAnOffer.running.effectiveFrom,
            }),
        );
    }

    // What was due and not made yet holds from its date, and no run makes it
    // once the plan chosen is bound: the time since would be charged by nobody.
    // As before a plan change, it is made first and the page asked again, once,
    // and a change that cannot be made refuses this one.
    const due = await makesWhatItStandsOn(ports, tenantId, sub, at);
    if (due.isMoved) throw new ConflictException(SUBSCRIPTION_CHANGED);
    if (due.refusal) throw due.refusal;

    // Plan-change blockers (defense-in-depth, as in changePlan). Asked
    // about today: onboarding sets the plan at once, whatever day the
    // preview would schedule the same change for.
    const preview = await ports.planPreview.preview(tenantId, dto.plan, dto.billingCycle, at, {
        appliedAt: at,
    });
    if (preview.blockers.length > 0) {
        throw new BadRequestException({
            ...codedError(BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED),
            blockers: preview.blockers,
        });
    }

    const { planVersionId } = preview.target;
    const wasTrial = sub.status === 'TRIAL';
    // Outside a trial the activation ends in a contract: asked whole here,
    // while nothing has moved, at the version on sale it binds, as the plan
    // route asks it (`SC-CHG-027`). A trial commits to no period; its
    // contract is frozen when it converts.
    if (!wasTrial) {
        await ports.contractFreeze?.assertContractFor(
            tenantId,
            { plan: dto.plan, planVersionId },
            { effectiveFrom: at, cycle: dto.billingCycle, endsAt: null },
            { endsAddOns: preview.addOnsEnding.map((ending) => ending.subscriptionBundleId) },
        );
    }

    return {
        sub,
        at,
        wasTrial,
        period: wasTrial ? null : initialPeriodWindow(at, dto.billingCycle, zone),
        planVersionId,
        addOnsEnding: preview.addOnsEnding,
        followsAContract: contracts.some((contract) => contract.effectiveFrom < at),
        contractLeftEndsAt: contractInForceThen(contracts, at)?.effectiveUntil ?? null,
    };
}
