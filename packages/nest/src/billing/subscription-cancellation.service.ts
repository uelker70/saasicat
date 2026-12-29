// A tenant's cancellation of its subscription: what declaring one now would
// do, and declaring it.
//
// A tenant declares; the rules decide when it lands — the minimum term, the
// notice period the contract in force or the file names, a retirement on its
// way. What the account shows before the tenant confirms and what the
// declaration applies are worked out by the same method, and where the end of
// a subscription is recorded, both name the day the tenant's data is deleted
// on (`SC-CANC-021`). The tenant comes from the caller, who read it off the
// authenticated request; nothing here reads a request.
//
// A declaration is decided before the lock on the subscription and written
// under it (`BookingLock.decideUntilItHolds`). Where the subscription, its
// add-ons or its contracts moved in between — a renewal that opened and
// charged the next period, an offer concluded, a change of plan — it is
// decided again on what they are now: written as first decided, it would end
// the subscription before a period the subscriber has paid for. So it is where
// a change of plan charged that period and is not made: none of the three says
// so, and the account is asked. A page that
// named another day is asked again with the one that applies, and nothing is
// written (`SC-CANC-040`). A change of plan that is due and not made yet is made
// before the cancellation is decided, unless the cancellation settles it: the
// tenant leaves the plan they were shown from that date, at the end of its
// period. The move of a retirement that is due is made first only where the
// cancellation has landed as it is declared: a subscription that ends that very
// moment, or whose contract was replaced since the period ended, leaves a run
// none to succeed. Any other cancellation leaves the move to its run
// (`SC-SUB-060`), and so does this one where the move fails. What follows
// the cancellation — the end of its contract, the day announced, the audit
// entry — comes once it committed, so none of it can undo it (`SC-CANC-019`).

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    installationZoneOf,
    type AdminActor,
    type AnnouncedDeletion,
    type BillingCycle,
    type CalendarDay,
    type CancelSubscriptionResult,
    type PlanCatalogSettings,
    type SubscriptionBundleRepository,
    type SubscriptionContractRepository,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
    type TransactionContext,
    type VersionRetiredNotice,
} from '@saasicat/core';

import { AdminAuditService } from '../admin/admin-audit.service.js';
import { actorTagOf } from '../core/web-audit.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { answeringRefusals } from '../errors/answering-refusals.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import {
    successorAgreement,
    type AgreedBefore,
} from '../subscription-contract/contract-agreement.js';
import { inForceOrSucceededSince } from '../subscription-contract/contract-runs-from.js';
import { contractOwedAmong } from './activation-contract-due.js';
import { BookingLock, StandingMoved, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import {
    decideCancellationFor,
    NO_NOTICE_PERIOD,
    notBeforeABookingSince,
    noticeDaysFor,
    type CancellableSubscription,
    type CancellationDecision,
    type CancellationNoticePeriods,
} from './cancellation.js';
import { cancellationTermsChanged, landsElsewhereThanShown } from './cancellation-terms-changed.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { scheduledChangeKeepsTheVersion } from './features-the-change-binds.js';
import { endContractAfter } from './freeze-contract-after.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { RetirementMoveService } from './retirement-move.service.js';
import {
    dueChangeOf,
    onceTheDueChangeIsMade,
    rhythmTheChangeLandsIn,
    takesEffectByTheChange,
    windowOpenedBy,
} from './scheduled-change.js';
import {
    deletionDayDiffersFromShown,
    SubscriptionEndService,
    type DeletionOnConfirming,
} from './subscription-end.service.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    CANCELLATION_NOTICE_DAYS_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { VersionRetirementService } from './version-retirement.service.js';

/** What cancelling now would do, and what confirming it would tell the tenant of its deletion. */
export type ProjectedCancellation = CancellationDecision & {
    /**
     * The deletion day confirming now leaves on record, which is the day a
     * confirmation sent back with it is held to: counted from where cancelling
     * now would land; once a cancellation is declared, the day it was told, or
     * else the one counted from the date it lands on; once it has landed, null.
     * Null as well where the end of a subscription is not recorded, or the
     * subscription has no id.
     */
    deletion: AnnouncedDeletion | null;
};

/** What the account says of ending the subscription, read once. */
export interface CancellationProjection {
    cancellation: ProjectedCancellation;
    /** What the tenant was told when it confirmed its cancellation; null where it was told none. */
    announcedDeletion: AnnouncedDeletion | null;
    /** The retirement reaching the subscription that has not taken effect yet, or null. */
    retirement: VersionRetiredNotice | null;
}

/** What the page showed before the tenant confirmed; each is checked, not trusted. */
export interface ShownCancellation {
    expectedEffectiveAt?: string;
    expectedDeletesOn?: CalendarDay | null;
}

/** What declaring a cancellation answers, before the days of its moments are put beside them. */
export interface DeclaredCancellation {
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    status: string;
    termEndsAt: Date | null;
    noticeDeadline: Date | null;
    afterNoticeDeadline: boolean | null;
    deletion: AnnouncedDeletion | null;
    alreadyCanceled: boolean;
}

/** What the audit entry of a declared cancellation records. */
type CancellationAuditChanges = {
    canceledAt: string;
    effectiveAt: string;
    afterNoticeDeadline: boolean;
    status: string;
    /** The day announced, and the period it was counted with; null where none was recorded. */
    deletesOn: CalendarDay | null;
    readOnlyDays: number | null;
};

/** What the audit entry of a deletion day recorded by a repeat names. */
type DeletionDayAuditChanges = {
    /** When the cancellation the day was counted from lands. */
    effectiveAt: string;
    deletesOn: CalendarDay;
    readOnlyDays: number;
};

/**
 * An audit entry this service writes. A deletion day recorded by a repeat is
 * its own action rather than a second cancellation: the cancellation was
 * audited when it was declared, and counting cancellations by their entries
 * counts it once.
 */
type CancellationAuditEntry =
    | { action: 'CANCEL_SUBSCRIPTION'; changes: CancellationAuditChanges }
    | { action: 'ANNOUNCE_DELETION_DAY'; changes: DeletionDayAuditChanges };

/** A cancellation as decided before the lock: the subscription read for it, where it lands, and the day it tells. */
interface CancellationDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly decision: CancellationDecision;
    readonly unchargedFrom: Date | null;
    readonly deletion: AnnouncedDeletion | null;
}

/** The plan version a subscription is bound to, as far as a retirement asks for it. */
type BoundVersion = { readonly id: string } | null | undefined;

/** Where a cancellation lands, and the retirement on its way it was decided under. */
interface CancellationUnderRetirement {
    readonly decision: CancellationDecision;
    /**
     * The end gone by it reaches back to, since the account held no period from
     * there as it was decided; null where it reaches back to none.
     */
    readonly unchargedFrom: Date | null;
    readonly retirement: VersionRetiredNotice | null;
}

/**
 * Thrown where the subscription is cancelled already when a declaration is
 * decided: nothing is written, and the cancellation on record answers it.
 */
class CancellationOnRecord extends Error {
    constructor(
        readonly sub: SubscriptionUsageRecord,
        readonly landsAt: Date,
    ) {
        super('A cancellation is on record already.');
    }
}

@Injectable()
export class SubscriptionCancellationService {
    private readonly logger = new Logger(SubscriptionCancellationService.name);

    // Explicit @Inject: tsup/esbuild emit no `design:paramtypes`.
    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptionUsage: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly subscriptionWrite: TenantSubscriptionWritePort,
        // Zero unless an installation asked for a notice period. See the token.
        // `TenantBillingModule` always registers this, read from
        // `config/saas.yaml#tenantBilling`. `NO_NOTICE_PERIOD` is not a
        // configuration default — an application that omits the setting does
        // not boot — it is what lets this service be built directly in a test
        // that does not exercise a notice period.
        @Optional()
        @Inject(CANCELLATION_NOTICE_DAYS_TOKEN)
        private readonly cancellationNoticeDays: CancellationNoticePeriods = NO_NOTICE_PERIOD,
        // Where contracts are frozen, the one in force ends with the
        // subscription; a consumer without contracts has nothing to end.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        // Without it — a minimal deploy without AdminModule — no audit entry is
        // written.
        @Optional()
        @Inject(AdminAuditService)
        private readonly auditService: AdminAuditService | null = null,
        // Only where an operator may retire versions.
        @Optional()
        @Inject(VersionRetirementService)
        private readonly retirements: VersionRetirementService | null = null,
        // Where the installation keeps contracts, the one in force says the
        // notice a cancellation is owed; read from the store, which
        // `contractFreeze` or the option of the same name brings, whichever
        // module writes them.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<
            SubscriptionContractRepository,
            'findActiveByTenantId' | 'list'
        > | null = null,
        // The zone a refusal names its days in; UTC where the file names none,
        // or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Where the end of a subscription is recorded, a cancellation tells its
        // tenant the day its data is deleted on and records it; without it, no
        // day is told.
        @Optional()
        @Inject(SubscriptionEndService)
        private readonly subscriptionEnds: SubscriptionEndService | null = null,
        // The lock a declaration is written under; the module always provides
        // it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf'
        > | null = null,
        // Without add-ons there is none a cancellation could reach back past.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<
            SubscriptionBundleRepository,
            'listBySubscription'
        > | null = null,
        // Where the installation keeps an account, it says which period the
        // tenant has been charged for; without one nobody was.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: Pick<
            SubscriberChargeService,
            'holdAccountOf' | 'holdsAPeriodFrom' | 'recordDueCharges'
        > | null = null,
        // Present where plan versions are retired: a cancellation that has
        // landed as it is declared can leave a run no contract to make a due
        // move under, so the move comes first. One that settles a change leaves
        // nobody to weigh the add-ons a move left to it.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<
            RetirementMoveService,
            'makeDueMoveOf' | 'weighWhatWasLeftToAChange'
        > | null = null,
        // Present where add-ons are sold and notices kept: an add-on's step due
        // before a cancellation that has landed comes first, for the same reason.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
        // Where notices are kept, an activation whose contract is not written
        // yet says the notice it agreed to.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<
            SubscriptionNoticeRepository,
            'listForSubscription'
        > | null = null,
    ) {}

    /**
     * What the account of `sub` says at `now` of ending it: what cancelling
     * would do and tell, what was told when it was cancelled, and the
     * retirement on its way.
     */
    async projectionFor(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<CancellationProjection> {
        const { decision, retirement } = await this.projectCancellation(tenantId, sub, now);
        const told = declaredCancellationOf(sub)
            ? ((await this.subscriptionEnds?.announcedFor(sub.id)) ?? null)
            : null;
        return {
            cancellation: {
                ...decision,
                deletion:
                    this.deletionOnConfirming(sub, decision.effectiveAt, told, now)?.days ?? null,
            },
            announcedDeletion: told,
            retirement,
        };
    }

    /**
     * Declares the cancellation of `tenantId`'s subscription at `now`, made by
     * `actor` after a page showed `shown`, and answers what is recorded.
     *
     * Decided on the subscription as read, and written while that still
     * holds; where it moved meanwhile, decided again at `now`, and refused
     * with `SUBSCRIPTION_CHANGED`, nothing written, where it never holds still
     * (`BookingLock`).
     */
    async declare(
        tenantId: string,
        shown: ShownCancellation,
        actor: AdminActor,
        now: Date,
    ): Promise<DeclaredCancellation> {
        let foundUncancelled = false;
        let underTheLock;
        try {
            underTheLock = await this.lock.decideUntilItHolds(
                tenantId,
                now,
                async () => {
                    const sub = await this.uncancelled(tenantId);
                    foundUncancelled = true;
                    return this.decide(tenantId, sub, shown, now);
                },
                (decided, tx) => this.write(tenantId, decided, now, tx),
            );
        } catch (error) {
            if (!(error instanceof CancellationOnRecord)) throw error;
            const { sub, landsAt } = error;
            // Cancelled by another request since this one first read it: two
            // declarations arrived at once, and this is the one that lost. A
            // repeat is the one that finds the cancellation there.
            return foundUncancelled
                ? this.answerTheWinner(sub.id, {
                      canceledAt: sub.canceledAt ?? null,
                      canceledEffectiveAt: landsAt,
                      status: sub.status,
                  })
                : this.repeat(tenantId, sub, landsAt, shown, actor, now);
        }
        if (!underTheLock) throw new ConflictException(SUBSCRIPTION_CHANGED);
        const { decided, written } = underTheLock;
        const { sub, decision, deletion } = decided;
        // The store claims the row on its own as well: a cancellation it found
        // and the record read under the lock did not show is never taken for
        // this one.
        if (written.alreadyCanceled) return this.answerTheWinner(sub.id, written);
        // The frozen contract ends when the subscription does. Non-fatal, like
        // every other use of this port: the cancellation is already recorded,
        // and a consumer without contracts has nothing to end.
        await this.endContractAt(tenantId, decision.effectiveAt, 'a cancellation', now);
        await this.dueMoves?.weighWhatWasLeftToAChange(tenantId, now);
        // The days the page showed are recorded by the request that won the
        // cancellation, and by no other. Recording them can fail with the
        // cancellation already written, which stands (`SC-CANC-019`): its
        // audit entry is written all the same, naming no day, and the request
        // answers the failure. A repeat records them while the cancellation
        // has not landed, in an audit entry of their own; one that lands at
        // once has its day counted when its end is recorded.
        let announced: AnnouncedDeletion | null = null;
        try {
            const recorded =
                deletion &&
                (await this.subscriptionEnds?.announce(
                    { tenantId, subscriptionId: sub.id, by: actorTagOf(actor) },
                    decision.effectiveAt,
                    deletion,
                    now,
                ));
            announced = recorded?.days ?? null;
        } finally {
            await this.audit(actor, tenantId, {
                action: 'CANCEL_SUBSCRIPTION',
                changes: {
                    canceledAt: now.toISOString(),
                    effectiveAt: decision.effectiveAt.toISOString(),
                    afterNoticeDeadline: decision.afterNoticeDeadline,
                    status: written.status,
                    deletesOn: announced?.deletesOn ?? null,
                    readOnlyDays: announced?.readOnlyDays ?? null,
                },
            });
        }
        return {
            canceledAt: written.canceledAt,
            canceledEffectiveAt: written.canceledEffectiveAt,
            status: written.status,
            // What the page needs to say which period it landed in, and why.
            termEndsAt: decision.termEndsAt,
            noticeDeadline: decision.noticeDeadline,
            afterNoticeDeadline: decision.afterNoticeDeadline,
            deletion: announced,
            alreadyCanceled: false,
        };
    }

    /**
     * The subscription of `tenantId` as read, where it is not cancelled:
     * `CancellationOnRecord` where a cancellation is declared already, and
     * refused where the tenant has no subscription.
     */
    private async uncancelled(tenantId: string): Promise<SubscriptionUsageRecord> {
        const sub = await this.subscriptionUsage.findForTenant(tenantId);
        if (!sub) throw noSubscription();

        // Already cancelled? Say so, and leave its date as it is.
        //
        // Not politeness — arithmetic. With a notice period configured, running
        // the decision again against a later `now` can land the cancellation a
        // whole period further out: an on-time declaration landing January 2027,
        // retried after the deadline, becomes January 2028. The customer pressed
        // the same button twice and bought another year. A cancellation is
        // declared once; a repeat is a question about it, not a new one.
        const existing = declaredCancellationOf(sub);
        if (existing) throw new CancellationOnRecord(sub, existing);
        return sub;
    }

    /**
     * Decides the cancellation of `found`, `tenantId`'s subscription, declared
     * at `now`, before the lock: where it lands and the deletion day it tells,
     * held to what the page showed, and refused where they differ. Where a
     * change of plan was due that the cancellation does not settle, it is made
     * first and the cancellation decided on the subscription it leaves; one
     * that cannot be made refuses no cancellation.
     */
    private async decide(
        tenantId: string,
        found: SubscriptionUsageRecord,
        shown: ShownCancellation,
        now: Date,
    ): Promise<CancellationDecided> {
        let sub = found;
        // A tenant declares; the rules decide when it lands. The request
        // carries no way to ask for an end on the spot: honouring one would let
        // a customer end a term they are still inside — the one thing a
        // tenant's declaration may not do. Ending a contract on the spot is an
        // operator's act, and it goes through the operator's own path.
        let { decision, unchargedFrom } = await this.projectCancellation(tenantId, sub, now);
        if (await this.madeWhatWasDue(tenantId, sub, decision, now)) {
            sub = await this.uncancelled(tenantId);
            ({ decision, unchargedFrom } = await this.projectCancellation(tenantId, sub, now));
        }

        // What the page showed has to be what the customer agreed to. Refused
        // rather than silently applied, with the new date in the error so the
        // page can re-ask instead of guessing why.
        //
        // The deletion day is held to it by equality: it is a day, so two
        // readings of the clock agree on it unless a midnight passed between
        // them, and then the tenant is shown the new one first.
        const expected = shown.expectedEffectiveAt ? new Date(shown.expectedEffectiveAt) : null;
        const disagrees = landsElsewhereThanShown(expected, decision.effectiveAt, now);
        const deletion =
            this.deletionOnConfirming(sub, decision.effectiveAt, null, now)?.days ?? null;
        if (disagrees || deletionDayDiffersFromShown(shown.expectedDeletesOn, deletion)) {
            throw cancellationTermsChanged({ ...decision, deletion });
        }
        return { sub, decision, unchargedFrom, deletion };
    }

    /**
     * Whether the change of plan due on `sub` at `now` was made before the
     * cancellation `decision`, so that `sub` no longer stands. Not where the
     * cancellation takes effect by the date of the change, as on the last day
     * of the period before it: no day of the new plan is left, and making it
     * would commit the subscriber to a period they are leaving before.
     *
     * So too whether the move of a retirement or a step of an add-on was made:
     * only where the subscription ends by now, for otherwise a run always finds
     * the contract to make it under. Neither moves a date of the cancellation.
     */
    private async madeWhatWasDue(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        decision: CancellationDecision,
        now: Date,
    ): Promise<boolean> {
        const { pendingEffectiveAt } = sub;
        const isSettled = pendingEffectiveAt && landsBy(decision, pendingEffectiveAt, now);
        const endsAt = decision.effectiveAt <= now ? decision.effectiveAt : null;
        const makers = {
            dueContracts: this.contractFreeze,
            dueChanges: isSettled ? null : this.dueChanges,
            dueMoves: endsAt ? this.dueMoves : null,
            dueAddOnSteps: endsAt ? this.dueAddOnSteps : null,
        };
        return makesWhatWasDue(makers, tenantId, sub, now, { endsAt });
    }

    /**
     * Writes the cancellation `decided` on `tx`, the transaction of the lock.
     * One that reaches back is written only while the account still holds no
     * period from there, asked in the account's turn: a change of plan charges
     * before it takes the lock, and whichever of the two waits for that turn
     * reads what the other wrote. Where it holds one by now, it is decided again.
     */
    private async write(
        tenantId: string,
        { decision, unchargedFrom }: CancellationDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<CancelSubscriptionResult> {
        if (unchargedFrom && this.charges) {
            await this.charges.holdAccountOf(tenantId, tx);
            if (await this.charges.holdsAPeriodFrom(tenantId, unchargedFrom, tx)) {
                throw new StandingMoved();
            }
        }
        // Two further writes the decision implies, and neither is the client's
        // to ask for.
        //
        // `terminateNow` follows the DATE the rules returned, not a flag: it is
        // true exactly when they found nothing left to run — no period, no term,
        // as on a trial or a subscription still waiting for sales, where
        // `effectiveAt` is `now`, or a term that ended earlier today, where it
        // is that end. Without it the row keeps saying ACTIVE for
        // good, because nothing downstream would ever transition it:
        // `computeNextPeriod` returns early on a subscription whose period end
        // is null, and there is no other materialisation path.
        //
        // It is not what stops the entitlements: the entitlement service reads
        // the date a cancellation lands itself (`cancellationHasLanded`), and
        // from then on grants only what an ended subscription keeps, whatever
        // the status says.
        //
        // A declaration made after the notice deadline is the mirror image. It
        // buys the following period, and the commitment has to say so, because
        // every reader of the term end looks at `minimumTermUntil` rather than
        // at this cancellation — a downgrade scheduled meanwhile would otherwise
        // land at the old term end, inside the period just paid for.
        return answeringRefusals(
            () =>
                this.subscriptionWrite.cancelSubscription(
                    tenantId,
                    {
                        canceledAt: now,
                        effectiveAt: decision.effectiveAt,
                        terminateNow: decision.effectiveAt <= now,
                        minimumTermUntil: decision.afterNoticeDeadline
                            ? decision.effectiveAt
                            : undefined,
                    },
                    tx,
                ),
            { [BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND]: noSubscription },
            installationZoneOf(this.settings),
        );
    }

    /**
     * Ends the contract of `tenantId` with its subscription, which ends at
     * `endsAt`, for `reason`. Where that moment has come by `now`, what is due
     * is charged first: a run that moved the subscription just before the
     * cancellation wrote a contract that begins after that end. Ended with the
     * subscription it is in force on no day, and prices nothing any more.
     */
    private async endContractAt(
        tenantId: string,
        endsAt: Date,
        reason: string,
        now: Date,
    ): Promise<void> {
        if (endsAt <= now) await recordChargesAfter(this.charges, tenantId, reason, this.logger);
        await endContractAfter(this.contractFreeze, tenantId, endsAt, reason, this.logger);
    }

    /**
     * The answer of a declaration that came second to another at the same
     * moment: what the winner recorded. It neither audits a cancellation that
     * did not happen nor explains its own decision, which was never applied,
     * and it announces no day: it answers the one the winner recorded, where
     * that is on record yet (`SC-CANC-013`).
     */
    private async answerTheWinner(
        subscriptionId: string | undefined,
        recorded: Pick<CancelSubscriptionResult, 'canceledAt' | 'canceledEffectiveAt' | 'status'>,
    ): Promise<DeclaredCancellation> {
        return {
            canceledAt: recorded.canceledAt,
            canceledEffectiveAt: recorded.canceledEffectiveAt,
            status: recorded.status,
            termEndsAt: null,
            noticeDeadline: null,
            afterNoticeDeadline: null,
            deletion: (await this.subscriptionEnds?.announcedFor(subscriptionId)) ?? null,
            alreadyCanceled: true,
        };
    }

    /**
     * Answers a declaration repeated at `now` with the cancellation of `sub`
     * on record, which lands at `existing` and stays there, and makes good
     * what may be missing beside it: the end of its contract, and the deletion
     * day its tenant was never told.
     */
    private async repeat(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        existing: Date,
        shown: ShownCancellation,
        actor: AdminActor,
        now: Date,
    ): Promise<DeclaredCancellation> {
        // What the tenant was told is answered as it stands. Where it was
        // told nothing and the cancellation has not landed, it is told now,
        // checked against what its page showed as a first confirmation is:
        // the request that won the cancellation can fail after it, and
        // only a repeat comes back. One that has landed is never announced
        // afterwards — its end is recorded with a day counted then.
        const told = (await this.subscriptionEnds?.announcedFor(sub.id)) ?? null;
        const onConfirming = this.deletionOnConfirming(sub, existing, told, now);
        const toTell = onConfirming && !onConfirming.onRecord ? onConfirming.days : null;
        if (toTell && deletionDayDiffersFromShown(shown.expectedDeletesOn, toTell)) {
            throw cancellationTermsChanged({
                effectiveAt: existing,
                termEndsAt: null,
                noticeDeadline: null,
                afterNoticeDeadline: null,
                deletion: toTell,
            });
        }
        // Repairing rather than merely reporting. A cancellation can stand
        // with its contract still open: the contract call after the
        // cancellation write is non-fatal, and a row can be written by a
        // path that never makes the call. The run that records the end ends
        // such a contract only once the cancellation has landed
        // (`SC-CANC-046`), and only where ends are recorded, so a repeat ends
        // it now. Ending it again changes nothing: the lookup asks as of the
        // effective date, and a contract already capped there is gone. What is due and not made yet
        // stays with its runs: they make it under the contract ended here as
        // under any other that ended with its subscription, and in the order of
        // the dates (`SC-CHG-052`).
        await this.endContractAt(tenantId, existing, 'an existing cancellation', now);
        // A day this repeat records is audited, as made by whoever made
        // the request, and only then: a day on record already was audited
        // by the request that recorded it, and where recording fails the
        // request answers the failure, with no day to name.
        const recorded =
            toTell &&
            (await this.subscriptionEnds?.announce(
                { tenantId, subscriptionId: sub.id, by: actorTagOf(actor) },
                existing,
                toTell,
                now,
            ));
        if (recorded && !recorded.onRecord) {
            await this.audit(actor, tenantId, {
                action: 'ANNOUNCE_DELETION_DAY',
                changes: {
                    effectiveAt: existing.toISOString(),
                    deletesOn: recorded.days.deletesOn,
                    readOnlyDays: recorded.days.readOnlyDays,
                },
            });
        }
        const deletion = told ?? recorded?.days ?? null;
        return {
            canceledAt: sub.canceledAt ?? null,
            canceledEffectiveAt: existing,
            status: sub.status,
            // Null rather than recomputed, because the three below explain a
            // decision that was taken once and is not stored. Deriving them
            // from the effective date tells the wrong story exactly where it
            // matters: a declaration that landed a period late has an
            // earlier term end and `afterNoticeDeadline: true`, and a retry
            // would report the effective date as the term end and the late
            // declaration as on time. Null says "not recomputed", which is
            // the truth; the date, which is stored, is above.
            termEndsAt: null,
            noticeDeadline: null,
            afterNoticeDeadline: null,
            deletion,
            alreadyCanceled: true,
        };
    }

    /**
     * The deletion day confirming the cancellation of `sub` at `now` leaves on
     * record, and whether it is there already. The account states it as
     * `cancellation.deletion` and a confirmation is held to it, by this one
     * rule, so the day a page is shown is the day it is checked against:
     *
     * - before a cancellation is declared, the day counted from `landsAt`,
     *   where declaring one now would land;
     * - once one is declared and until it lands, `told`, the day it was told,
     *   or else the day counted from the date it lands on, which a repeat
     *   records;
     * - once it has landed, none: nothing is told afterwards, and its end is
     *   recorded with a day counted then.
     *
     * None as well where the end of a subscription is not recorded, or the
     * subscription has no id to record the day under.
     */
    private deletionOnConfirming(
        sub: SubscriptionUsageRecord,
        landsAt: Date,
        told: AnnouncedDeletion | null,
        now: Date,
    ): DeletionOnConfirming | null {
        const declared = declaredCancellationOf(sub);
        if (declared && cancellationHasLanded(sub, now)) return null;
        if (declared && told) return { days: told, onRecord: true };
        const days = this.subscriptionEnds?.deletionFor(sub.id, declared ?? landsAt, now) ?? null;
        return days && { days, onRecord: false };
    }

    /**
     * What a cancellation of `sub` declared at `now` would do, and the
     * retirement on its way it was decided under. One method, because the
     * account states the date and the declaration applies it, and two
     * constructions of the same input are two chances to disagree about a
     * rule the customer meets once.
     *
     * A change that is due holds from its date, made or not, where a run makes
     * changes at all: the declaration makes it first (`madeWhatWasDue`), so the
     * page says what it leaves. Not where the cancellation takes effect by the
     * date of the change, which then settles it.
     */
    private async projectCancellation(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<CancellationUnderRetirement> {
        const timeZone = installationZoneOf(this.settings);
        const read: CancellableSubscription = {
            status: sub.status,
            // SAFETY: the usage port types it as a string, but the column
            // behind it is the `BillingCycle` enum in the canonical schema,
            // so the database holds it to the two values.
            billingCycle: sub.billingCycle as BillingCycle,
            currentPeriodEnd: sub.currentPeriodEnd ?? null,
            minimumTermUntil: sub.minimumTermUntil ?? null,
            trialEndsAt: sub.trialEndsAt ?? null,
            billingAnchorDay: sub.billingAnchorDay ?? null,
            billingTimeZone: sub.billingTimeZone,
            canceledAt: sub.canceledAt,
            canceledEffectiveAt: sub.canceledEffectiveAt,
            pendingPlan: sub.pendingPlan,
            pendingBillingCycle: sub.pendingBillingCycle,
            pendingEffectiveAt: sub.pendingEffectiveAt,
        };
        const notice = await this.noticeOf(tenantId, sub, now);
        // A retirement on its way lets the subscriber leave without notice for
        // the end of the period they are in, whatever term they committed to:
        // the terms are what the operator is changing.
        const decided = async (
            on: CancellableSubscription,
            planVersion: BoundVersion,
            noticeDays: number,
        ): Promise<CancellationUnderRetirement> => {
            const retirement = await this.pendingRetirement(sub.id, planVersion, now);
            const terms = retirement ? { ...on, minimumTermUntil: null } : on;
            const days = retirement ? 0 : noticeDays;
            const decide = (runningIsCharged: boolean) =>
                decideCancellationFor(terms, now, days, timeZone, { runningIsCharged });
            const asTheRowSays = decide(false);
            const reachesBack = asTheRowSays.effectiveAt < now;
            const isCharged =
                reachesBack && (await this.paysPast(tenantId, asTheRowSays.effectiveAt));
            const decision = isCharged ? decide(true) : asTheRowSays;
            return {
                decision: await this.notBeforeABooking(sub, decision, now),
                unchargedFrom: reachesBack && !isCharged ? asTheRowSays.effectiveAt : null,
                retirement,
            };
        };

        const asItStands = await decided(read, sub.planVersion, notice.asItStands);
        const isDue = this.dueChanges !== null && dueChangeOf(sub, now, timeZone) !== null;
        const opens = isDue ? windowOpenedBy(sub, timeZone) : null;
        if (!opens || landsBy(asItStands.decision, opens.at, now)) return asItStands;
        return decided(
            onceTheDueChangeIsMade(read, opens, now),
            versionOnceTheChangeIsMade(sub),
            notice.onceTheDueChangeIsMade,
        );
    }

    /**
     * Whether the account of `tenantId` holds a period from `end`, which leaving
     * there would pay for in vain: a plan change made that day charged it before
     * it was refused.
     */
    private async paysPast(tenantId: string, end: Date): Promise<boolean> {
        return (await this.charges?.holdsAPeriodFrom(tenantId, end)) ?? false;
    }

    /**
     * `decision` of `sub` at `now`, held to the add-ons booked since the end it
     * reaches back to (`notBeforeABookingSince`); they are read only where it
     * does. Not where a change of plan is due: only a cancellation that takes
     * effect by its date settles it, and landing later would make the change and
     * buy its first period, a year at worst.
     */
    private async notBeforeABooking(
        sub: SubscriptionUsageRecord,
        decision: CancellationDecision,
        now: Date,
    ): Promise<CancellationDecision> {
        const isChangeDue = sub.pendingEffectiveAt !== null && sub.pendingEffectiveAt <= now;
        if (decision.effectiveAt >= now || isChangeDue || !this.bookings || !sub.id) {
            return decision;
        }
        const bookings = await this.bookings.listBySubscription(sub.id);
        return notBeforeABookingSince(decision, bookings, now);
    }

    /**
     * The notice a cancellation declared at `now` is owed: what the contract
     * in force recorded when the subscriber concluded or changed it
     * (`SC-CANC-048`), and never what the file names since. Where a change of
     * plan was due and has just been made for this cancellation, its contract
     * may begin a moment after `now` (`madeWhatWasDue`), and it is the one that
     * counts all the same. An activation whose contract is not written yet
     * counts before the one it takes the place of: the contract written later
     * records what it agreed to (`SC-CHG-057`). Without either — an
     * installation that keeps no contracts, or a subscription nothing was
     * confirmed for — the file's, for the rhythm of the subscription rather than of the
     * plan somebody is looking at: a customer on a yearly subscription is owed
     * the yearly notice even where the same plan is also sold monthly.
     *
     * `onceTheDueChangeIsMade` is what the contract of a change that is due will
     * record: what the subscriber agreed to as they scheduled it, or since
     * (`successorAgreement`).
     */
    private async noticeOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<{ readonly asItStands: number; readonly onceTheDueChangeIsMade: number }> {
        const named = (cycle: string) => noticeDaysFor(this.cancellationNoticeDays, cycle);
        const cycle = rhythmTheChangeLandsIn(sub);
        if (!this.contracts) {
            return { asItStands: named(sub.billingCycle), onceTheDueChangeIsMade: named(cycle) };
        }
        const agreed =
            (await this.agreedByAnActivation(this.contracts, tenantId, sub.id)) ??
            (await inForceOrSucceededSince(this.contracts, tenantId, now));
        const ofTheChange = successorAgreement(
            agreed,
            { priceSnapshot: { billingCycle: cycle } },
            sub.pendingAgreement ?? undefined,
            { termsVersion: null, cancellationNoticeDays: named(cycle), agreedAt: now },
        );
        return {
            asItStands: agreed?.cancellationNoticeDays ?? named(sub.billingCycle),
            onceTheDueChangeIsMade: ofTheChange.cancellationNoticeDays,
        };
    }

    /** What the activation of the subscription agreed to whose contract is not written yet, or null. */
    private async agreedByAnActivation(
        contracts: Pick<SubscriptionContractRepository, 'list'>,
        tenantId: string,
        subscriptionId: string | undefined,
    ): Promise<AgreedBefore | null> {
        if (!this.notices || !subscriptionId) return null;
        const told = await this.notices.listForSubscription(subscriptionId);
        const owed = await contractOwedAmong(told, () => contracts.list({ tenantId }));
        if (!owed) return null;
        const billingCycle = owed.billingCycle === 'YEARLY' ? 'yearly' : 'monthly';
        const id = `the activation at ${owed.at.toISOString()}`;
        return { ...owed.agreement, id, priceSnapshot: { billingCycle } };
    }

    /** The retirement of `planVersion` reaching the subscription that has not taken effect yet, or null. */
    private async pendingRetirement(
        subscriptionId: string | undefined,
        planVersion: BoundVersion,
        now: Date,
    ): Promise<VersionRetiredNotice | null> {
        if (!this.retirements || !subscriptionId) return null;
        return this.retirements.pendingFor({ id: subscriptionId, planVersion }, now);
    }

    /**
     * Writes an audit entry of the tenant's subscription, best effort: it does
     * not block the answer, and without `AdminAuditService` — a minimal deploy
     * without AdminModule — there is nothing to write it to.
     */
    private async audit(
        actor: AdminActor,
        tenantId: string,
        { action, changes }: CancellationAuditEntry,
    ): Promise<void> {
        if (!this.auditService) return;
        try {
            await this.auditService.log({
                actor,
                entity: 'Subscription',
                entityId: tenantId,
                tenantId,
                action,
                changes,
            });
        } catch {
            // Audit failures must not break the tenant write path.
            // (An observability gap is better than an operations outage.)
        }
    }
}

/**
 * The date the cancellation of `sub` lands on, where one is declared — its
 * effective date, or the date it was declared where the row names none — and
 * null where none is.
 */
function declaredCancellationOf(sub: SubscriptionUsageRecord): Date | null {
    return sub.canceledEffectiveAt ?? sub.canceledAt ?? null;
}

/**
 * The plan version `sub` is bound to once the change scheduled on it is made,
 * as far as the row says it: null where the change goes to the version of
 * another plan on sale by then, which no retirement has reached.
 */
function versionOnceTheChangeIsMade(sub: SubscriptionUsageRecord): BoundVersion {
    if (scheduledChangeKeepsTheVersion(sub)) return sub.planVersion;
    return sub.pendingChangeVersionId ? { id: sub.pendingChangeVersionId } : null;
}

/** Whether a cancellation declared at `now` and decided as `decision` takes effect by `changesAt`. */
function landsBy({ effectiveAt }: CancellationDecision, changesAt: Date, now: Date): boolean {
    return takesEffectByTheChange({ canceledAt: now, canceledEffectiveAt: effectiveAt }, changesAt);
}

/** The refusal of a declaration where the tenant has no subscription. */
function noSubscription(): NotFoundException {
    return new NotFoundException({
        code: BILLING_ERROR_CODES.NO_SUBSCRIPTION,
        message: 'This tenant has no subscription to cancel.',
    });
}
