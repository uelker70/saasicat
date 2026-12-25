// What a plan change a tenant asks for decides before it is written: read
// against the subscription and the preview at one moment, refused where the
// preview blocks it, where its contract could not be written, or where the
// version or the add-ons it names are not those the page showed; otherwise
// what the store writes — made now, with the add-ons the plan includes and the
// contract it concludes, or scheduled for the date the preview names. The
// contract of a change made now is the caller's to compose: before it, the
// account charges what the window that ends still owes. It reads through the
// application's ports, so it runs before the lock on the subscription the
// change is written under (`BookingLock.writeAsDecided`), and writes nothing
// but what is due and not made yet, the move of a retirement and the change
// scheduled before: they are made first, and the tenant shown where that
// leaves them.

import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
    ImmediatePlanChangeInput,
    PlanCatalogSettings,
    ScheduledPlanChangeInput,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionWritePort,
} from '@saasicat/core';
import { BILLING_ERROR_CODES, installationZoneOf } from '@saasicat/core';

import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';
import type { IntendedContract } from '../subscription-contract/subscription-contract.service.js';
import { endsTheAddOnsShown } from './add-ons-a-plan-change-ends.js';
import { initialPeriodWindow } from './billing-period.js';
import { SUBSCRIPTION_CHANGED } from './booking-lock.js';
import type { ChangeOfAContract, ContractFreezePort } from './contract-freeze.tokens.js';
import type { ChangePlanDto } from './dto/tenant-billing.dto.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import type {
    PlanChangePreviewDto,
    PlanChangePreviewService,
} from './plan-change-preview.service.js';
import type { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import type { RetirementMoveService } from './retirement-move.service.js';
import { laterOf } from './charges/account-periods.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import type { TrialProjectionPort } from './tenant-billing.tokens.js';
import { assertNamesTheVersionShown } from './version-shown.js';

/** What a plan change is decided over. */
export interface PlanChangeDeciders {
    readonly subscriptionUsage: SubscriptionUsagePort;
    readonly planPreview: PlanChangePreviewService;
    readonly subscriptionWrite: TenantSubscriptionWritePort;
    readonly contractFreeze: ContractFreezePort | null;
    readonly trialProjection: TrialProjectionPort | null;
    readonly settings: (AgreementSettings & Pick<PlanCatalogSettings, 'timeZone'>) | null;
    /** Null where nothing makes the changes subscribers schedule. */
    readonly dueChanges: Pick<PendingPlanMaterializationService, 'makeDueChangeOf'> | null;
    /** Null where plan versions are not retired. */
    readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null;
}

/** A plan change made now, as decided: what is written, the add-ons it ends, and the contract it concludes. */
export interface PlanChangeMadeNow {
    readonly change: ImmediatePlanChangeInput;
    readonly addOnsEnding: readonly CoveredAddOn[];
    readonly wasTrial: boolean;
    readonly concludes: ChangeOfAContract;
    /** Null in a trial, which ends in no contract. */
    readonly intended: IntendedContract | null;
}

/** A plan change decided: the subscription as read, its moment, and what is written — now, or scheduled. */
export type PlanChangeDecided = {
    readonly sub: SubscriptionUsageRecord;
    readonly at: Date;
} & (
    | { readonly now: PlanChangeMadeNow; readonly scheduled: null }
    | { readonly now: null; readonly scheduled: ScheduledPlanChangeInput }
);

/**
 * Decides the change `dto` asks of `tenantId` at `at`, over `ports`: what the
 * store writes — made now, with the add-ons it ends, or scheduled — or the
 * refusal, thrown. `handOut` is the preview as the route hands it to the
 * tenant, which a change refused for a version it was not shown answers with.
 */
export async function decidePlanChange(
    ports: PlanChangeDeciders,
    dto: ChangePlanDto,
    tenantId: string,
    at: Date,
    handOut: (preview: PlanChangePreviewDto) => unknown,
): Promise<PlanChangeDecided> {
    const zone = installationZoneOf(ports.settings);
    const sub = await ports.subscriptionUsage.findForTenant(tenantId);
    if (!sub) {
        throw subscriptionNotFound(tenantId);
    }

    // A contract that is over cannot be changed, only started again — and
    // there is no route for that yet, deliberately. Without this the
    // immediate branch would prorate an upgrade and charge for it while
    // entitlement resolution grants nothing, because the cancellation it
    // reads has already landed.
    if (cancellationHasLanded(sub, at)) {
        throw new ConflictException({
            code: 'SUBSCRIPTION_ENDED',
            message: 'This subscription has ended. Its plan can no longer be changed.',
            canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
        });
    }

    // A retirement's move and a change scheduled before that are due and not
    // made yet hold from their date, so this one is decided on the subscription
    // they leave. The move comes first, as it does where both runs come on
    // time: it keeps the change scheduled. The page showed what the change
    // costs beside the plan before them, which is no answer any more: it is
    // asked again.
    const wasMoved = await ports.dueMoves?.makeDueMoveOf(tenantId, sub, at);
    const wasChanged = await ports.dueChanges?.makeDueChangeOf(tenantId, sub, at);
    if (wasMoved || wasChanged) throw new ConflictException(SUBSCRIPTION_CHANGED);

    // A cancellation is measured against the term of the cycle it was
    // declared under, so that cycle cannot change while it is outstanding.
    //
    // Allowing it produced a contract that contradicted itself. A monthly
    // subscription ending on the 1st, upgraded to a yearly plan, is an
    // immediate change — the plan goes up, the cycle gets longer — and the
    // suppression below then keeps the monthly window while the write puts
    // `YEARLY` beside it. The preview meanwhile prorates the yearly price
    // across the days left in the monthly period: a year bought, billed,
    // and over on the 1st.
    //
    // The plan may still move on the same cycle. What may not move is the
    // rhythm the ending was calculated in.
    const cancellationOutstanding = (sub.canceledEffectiveAt ?? sub.canceledAt) !== null;
    if (cancellationOutstanding && dto.billingCycle !== sub.billingCycle) {
        throw new ConflictException({
            code: 'CANCELLATION_LOCKS_THE_CYCLE',
            message:
                'This subscription is cancelled, so its billing cycle cannot change. ' +
                'The plan can.',
            canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
            billingCycle: sub.billingCycle,
        });
    }

    // The same preview the wizard renders, and for the same reason: this
    // route decides what happens, not the caller. Its blockers alone would
    // not be enough: when the change lands — now, resetting the period, or
    // at the end of a commitment the customer is still inside — carries
    // money too, and a caller's flag would hand that to whoever calls.
    const decision = await ports.planPreview.preview(tenantId, dto.plan, dto.billingCycle, at);
    if (decision.blockers.length > 0) {
        throw new BadRequestException({
            code: BILLING_ERROR_CODES.PLAN_CHANGE_BLOCKED,
            message: 'Plan change is blocked.',
            blockers: decision.blockers,
        });
    }
    // The preview already resolved this against the trial, the period and
    // the term; recomputing it here is a second answer waiting to differ.
    const scheduledAt = decision.effectiveAt ?? sub.currentPeriodEnd ?? at;

    // Where contracts are frozen, a plan change ends in one naming the
    // tenant's subscriber, at the tax decided for it. A change scheduled is
    // refused here where that could not be, asked of the contract from the
    // date it is scheduled for, in the rhythm asked for. A change made today
    // is refused by the contract it is written with.
    const cycle = dto.billingCycle;
    if (!decision.isImmediate) {
        await ports.contractFreeze?.assertPartyFor(
            tenantId,
            intendedContractOf(sub, scheduledAt, cycle),
        );
    }

    // The version a change binds is the one its preview showed
    // (`SC-CHG-023`). The preview is read again here, at the moment the
    // change is submitted; a version that went on sale since — a successor
    // whose start passed while the page was open — is not bound at a price
    // nobody saw (`assertNamesTheVersionShown`). Only a change that keeps
    // the version bound names none: the preview kept it, as it does when
    // the plan stays (`SC-SUB-024`). A subscription bound to no version has
    // nothing to keep, so its preview quotes the version on sale, and the
    // change names it like a change to another plan.
    const boundVersionId = sub.planVersion?.id ?? null;
    const quotedVersionId =
        decision.target.planVersionId !== boundVersionId ? decision.target.planVersionId : null;
    // The binding those decisions were taken from, claimed by the write
    // wherever the store binds versions: a change made in between — another
    // plan bound by someone else — is refused rather than undone by this one.
    const claimsBinding =
        ports.subscriptionWrite.bindsPlanVersion !== false
            ? { expectedPlanVersionId: boundVersionId }
            : {};
    await assertNamesTheVersionShown(
        { planKey: dto.plan, planVersionId: dto.planVersionId },
        quotedVersionId,
        () => Promise.resolve(handOut(decision)),
    );

    // The decisions above were taken against the cancellation as it stood
    // when this route read it, and the write claims the row only while that
    // still holds. A cancellation declared in between loses nothing and
    // changes nothing: the caller is told to look again.
    //
    // The claim compares `canceledAt`, which a passing minute does not
    // change — so a cancellation recorded BEFORE this request, landing
    // while the preview was computed, would satisfy it. The boundary is
    // therefore re-read here, against the clock as it is now rather than as
    // it was when the subscription was fetched.
    if (cancellationHasLanded(sub, new Date())) {
        throw new ConflictException({
            code: 'SUBSCRIPTION_ENDED',
            message: 'This subscription ended while the request was being decided.',
            canceledEffectiveAt: sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
        });
    }
    // What the subscriber agreed to is what the page showed them: a change
    // that ends other add-ons by now is refused before anything is written.
    if (dto.addOnsEnding && !endsTheAddOnsShown(decision, dto.addOnsEnding)) {
        throw new ConflictException(SUBSCRIPTION_CHANGED);
    }

    if (!decision.isImmediate) {
        return {
            sub,
            at,
            now: null,
            scheduled: {
                pendingPlan: dto.plan,
                pendingBillingCycle: dto.billingCycle,
                pendingEffectiveAt: scheduledAt,
                expectedCanceledAt: sub.canceledAt ?? null,
                ...claimsBinding,
                // The version the preview priced and the caller named, bound
                // when the change comes due (`SC-CHG-022`). A change that keeps
                // the version bound records none: it keeps whatever version is
                // bound by that day.
                pendingChangeVersionId: quotedVersionId,
                // What the subscriber agrees to by scheduling it, which the
                // contract it ends in records unless they agree to newer since.
                pendingAgreement: agreementNamed(ports.settings, dto.billingCycle, at),
            },
        };
    }

    const wasTrial = sub.status === 'TRIAL';
    // The window is the one the preview priced. In the same rhythm the
    // new plan runs inside the period already paid, on the same billing
    // day, charged the difference (`SC-CHG-020`); a longer rhythm, or a
    // subscription with no period yet, starts one today, charged in
    // full less the unused rest (`SC-CHG-021`). Deciding it here again
    // would be a second answer waiting to differ from the quote.
    //
    // Never during a trial, which commits to no period, and never with
    // a cancellation still to come: that ends the subscription on a
    // date this change does not move, and a fresh window would sell a
    // period the customer loses partway through.
    const opensPeriod = decision.proration?.basis === 'newPeriod';
    const period =
        wasTrial || cancellationOutstanding || !opensPeriod
            ? null
            : initialPeriodWindow(at, dto.billingCycle, zone);
    // #17: in trial, carry the remaining time over to the target package
    // (via the existing TrialProjectionPort — the same one that feeds the
    // wizard preview). `null` → target without trial: trial end stays unchanged.
    const trialEndsAt =
        wasTrial && ports.trialProjection
            ? await ports.trialProjection.projectTrialEndsAt({
                  currentPlan: sub.plan,
                  targetPlan: dto.plan,
                  currentTrialEndsAt: sub.trialEndsAt,
                  status: sub.status,
                  now: at,
              })
            : undefined;
    const change: ImmediatePlanChangeInput = {
        planId: dto.plan,
        cycle: dto.billingCycle,
        periodStart: period?.start ?? null,
        periodEnd: period?.end ?? null,
        periodsCountFrom: period?.start ?? null,
        timeZone: zone,
        nextStatus: wasTrial ? null : 'ACTIVE',
        trialEndsAt,
        // The window opened, or a longer commitment of the application's own:
        // a change made at once never shortens one (`SC-CHG-002`).
        minimumTermUntil: period && laterOf(period.end, sub.minimumTermUntil ?? period.end),
        expectedCanceledAt: sub.canceledAt ?? null,
        ...claimsBinding,
        // A change that keeps the plan keeps the version bound
        // (`SC-SUB-024`): the preview priced it at that version, and
        // moving the rhythm is no occasion to move it on to the one on
        // sale.
        keepsBoundVersion: dto.plan === sub.plan,
        // The version checked above, and no other: one that stops
        // taking bookings between the check and the write leaves the
        // row unclaimed rather than binding its successor.
        quotedPlanVersionId: quotedVersionId,
        quotedVersionOnly:
            quotedVersionId !== null && ports.subscriptionWrite.bindsPlanVersion !== false,
    };
    return {
        sub,
        at,
        now: {
            change,
            addOnsEnding: decision.addOnsEnding,
            wasTrial,
            concludes: {
                plan: dto.plan,
                planVersionId: decision.target.planVersionId,
                boundAt: period?.start ?? at,
                addOnsEnding: decision.addOnsEnding,
            },
            intended: contractUnlessTrialOf(sub, at, cycle),
        },
        scheduled: null,
    };
}
