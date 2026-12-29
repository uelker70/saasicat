// The moves a retirement announced, made at their date (`SC-SUB-060`).
//
// A subscription told of a retirement continues on the replacement from the
// date it was told, at the replacement's price. Nothing moves it at that moment:
// a run every quarter of an hour finds every subscription whose date has come
// and that is still on the retired version, and moves it — so a run that did not
// happen, under a maintenance lock or on a stopped server, is caught up by the
// next. Before a scheduled change of that date or a later one is made, and
// before a tenant changes the plan or takes a version offered, the subscription
// is moved first, on its own (`makeDueMoveOf`). What the subscription pays for
// the time between the date and the move is all the same what it was told, the
// plan (`SC-PRIC-156`) and the add-ons beside it (`SC-PRIC-154`): the account
// charges nothing from the date on until the move is made, whose contract
// begins on the date, or says that it prices from there. Where the subscription
// leaves the version before, no move comes any more, and that time costs the lower
// of both prices (`charges/a-move-that-comes-no-more.ts`).
//
// A change the subscriber scheduled for a day before the date comes before the
// move as well, one of the rhythm alone included, which leaves the subscription
// on the version retired: moved first, the days in between would be charged at
// the replacement. So the move waits while such a change is due and the
// application's query names it to the run that makes it (`SC-CHG-052`). One the
// query does not name nobody makes, and the move does not wait for it. Waiting
// is no failure: the change is what an operator has to look at, and its own run
// records why it is not made.
//
// The steps due on the add-ons before the date are made before the move
// (`BundleVersionSwitchRunService.makeDueStepsOf`, `SC-CHG-055`): an add-on the
// replacement includes ends with the move, and nothing would charge it for the
// time it had moved to another price. Where one of them cannot be made the move
// stays due in the run, recorded as `add-on-step-not-made`. Something the tenant
// does goes past it.
//
// A subscription that has ended since the date is moved all the same, and its
// last period charged. One ended at once has no contract left to succeed, and
// is not moved.
//
// The move, the add-ons it ends and the contract it writes are one. All of it
// is decided before the lock an add-on booking takes on the subscription, the
// contract composed with it, and written under that lock on one transaction of
// that tenant's (`BookingLock.decideUntilItHolds`): where any of it fails,
// nothing of it is written, and the subscription waits on the version retired
// for the next run. It is written the way the subscriber's own changes are
// claimed: only while the subscription is still bound to the retired version
// and its cancellation is as read, so a change made in between is not written
// over. A change the subscriber scheduled survives it. Where the subscription,
// its add-ons, its contracts or what the contract was composed from moved
// between the decision and the lock, the move is decided again against what
// they are now, at the time it is by then; where they moved before every
// attempt, it fails as `subscription-moved`, and the next run decides it.
//
// An add-on the replacement includes whole, with the add-ons that stay, ends
// with the move (`SC-SUB-061`) — on the date, not when the run comes: from the
// date the replacement grants its features, so nothing of it is owed from then.
// An add-on booked since the date counts from its booking, and what only it
// holds ends then (`addOnsAScheduledChangeEnds`) — unless a change of plan due
// after the date came before the booking: the tenant counts on that plan by
// then, and the run of the change weighs the booking there. The move leaves it
// alone for as long as that change, or another one scheduled in its place, can
// still come. Where none that binds a version is to come any more and the
// tenant stays on the replacement, what was left is weighed beside that, from
// the moment that became so: whatever they do that takes a change off their
// subscription asks for it (`weighWhatWasLeftToAChange`), and the subscription
// as it stands then decides, not which change it was or whether it was due. An
// activation binds a version itself and weighs beside that one, its ends
// written with it (`PlanChangePreviewService.preview`); it asks for what a
// store could not end before. An end is written with its record, and the
// contract names it. No period of such an add-on that would begin on the date
// is charged, and the journal credits what is left of one charged before: on
// the invoice of the move for an end on the date, on one of its own, dated that
// day, for a later end. Which add-ons end is decided at the run, from those
// running at the date and those booked since; what the notice said is an
// announcement. A tenant that fails is named in the log, and the run goes on.

import {
    ConflictException,
    HttpException,
    Inject,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import {
    REFUSED_FOR_PUBLISHED_TERMS,
    assertBillingCycle,
    installationZoneOf,
    type PlanCatalogSettings,
    type RecordedChangeFailure,
    type RetirementMoveRun,
    type RlsBypassPort,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantSubscriptionWritePort,
    type TransactionContext,
    type VersionRetiredNotice,
} from '@saasicat/core';

import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { cancellationHasLanded } from '../entitlement/landed-cancellation.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { recordChargesBefore } from './charges/record-charges-before.js';
import { SubscriberChargeService, type BookingMoved } from './charges/subscriber-charge.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type ContractFreezePort,
    type ContractOfAChange,
} from './contract-freeze.tokens.js';
import {
    composeTheContract,
    ContractMoved,
    RefusedByItsContract,
    writeTheContract,
} from './contract-of-a-change.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { namedAsDueBy, type NamedAsDue } from './changes-named-as-due.js';
import {
    asItsEndLeavesIt,
    countingOnFrom,
    endedAt,
    failureToldApart,
    lateContractBeginsAt,
    whyNotConcluded,
    writeTheContractDueFirst,
    type DueMoveFirst,
    type NotConcluded,
    type TriedInVain,
} from './a-change-a-run-makes.js';
import { contractUnlessTrialOf, wouldWriteAFirstContract } from './freeze-contract-after.js';
import { scheduledChangeKeepsTheVersion } from './features-the-change-binds.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { bindReplacement } from './retirement-binding.js';
import {
    RETIREMENT_MOVE_FAILED,
    dueRetirementMovesOf,
    groupByRetiredVersion,
    isMovableBy,
    retirementNoticesDue,
    toldRetirementNotices,
} from './retirement-notices.js';
import { changeWaitedFor, isSettledByItsCancellation } from './scheduled-change.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    type PendingPlanQueryPort,
} from './tenant-billing.tokens.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { noAddOnsOf, type AddOnsOfAPlanChange } from './add-ons-a-plan-change-ends.js';
import { BookingLock, StandingMoved, type UnderTheBookingLock } from './booking-lock.js';
import { CoveredAddOnEndService, type EndedBooking } from './end-covered-add-ons.js';

/** The name the run writes its audit entries under: `job:platform:retirement-moves`. */
const JOB = 'retirement-moves';

/** Why a move was not made, as its audit entry and the log say it. */
type MoveFailure =
    | NotConcluded
    | {
          readonly reason:
              'replacement-not-bookable' | 'subscription-moved' | 'add-on-step-not-made';
      }
    | { readonly reason: 'add-ons-not-ended'; readonly error: string };

/** A move that was tried and not made, and recorded. */
interface MoveFailed {
    readonly failure: MoveFailure;
    /** What its contract refused it with, where that is why. */
    readonly refusal: HttpException | null;
}

/**
 * What became of one move: made, left to a later run because the subscription
 * changed or a change of its own comes first, or why it was not made.
 */
type MoveOutcome = 'moved' | 'left-due' | MoveFailed;

/**
 * Whether somebody can remove what a move failed for: the tenant, who completes
 * their address, whoever runs the application, or the next attempt. While they
 * can, a tenant whose own change waits for the move is refused what would take
 * its place (`TriedInVain`). Nobody makes a version that has ended take bookings
 * again, and nobody has to conclude a contract for one who has none. A step of
 * an add-on holds a tenant up in nothing they do, whatever it failed for.
 */
const CAN_BE_REMOVED: Readonly<Record<MoveFailure['reason'], boolean>> = {
    'contract-refused': true,
    'contract-not-written': true,
    'no-party': true,
    'identity-incomplete': true,
    'tax-not-supported': true,
    'add-ons-not-ended': true,
    'subscription-moved': true,
    failed: true,
    'replacement-not-bookable': false,
    'add-on-step-not-made': false,
    'no-contract': false,
};

/**
 * The move of `failed` as tried in vain; null where nobody removes its cause
 * (`CAN_BE_REMOVED`), which goes for terms already published as well.
 */
function triedInVain({ failure, refusal }: MoveFailed): TriedInVain | null {
    const isForPublishedTerms =
        failure.reason === 'contract-refused' &&
        failure.code !== null &&
        REFUSED_FOR_PUBLISHED_TERMS.has(failure.code);
    return CAN_BE_REMOVED[failure.reason] && !isForPublishedTerms ? { refusal } : null;
}

/** What a run, or a tenant's action that has a move made first, makes moves with. */
interface Moving {
    /** The time it is by then, counted on from the moment it was asked at. */
    readonly clock: () => Date;
    /** Whose due changes the application's query names, asked when first needed and once. */
    readonly named: NamedAsDue;
    /**
     * Whether what the tenant does takes the place of the change they
     * scheduled, or settles it, so that the move does not wait for it.
     */
    readonly aheadOfItsChange: boolean;
    /** Where what the tenant does ends the subscription, by now; null where nothing does. */
    readonly endsAt: Date | null;
    /** Whether the move is made though a step due before it on an add-on is not. */
    readonly passesAddOnSteps: boolean;
    /** Told that such a step moved a booking, which it did also where the move itself fails. */
    readonly onAddOnStepMade: () => void;
}

/** What a move is composed for: the add-ons weighed from `at` on, those booked before `until`. */
interface WeighedBesideTheReplacement {
    readonly now: Date;
    readonly moving: Moving;
    readonly at: Date;
    readonly until: Date | null;
    /**
     * Charges what came before `at`, once the contract refuses nothing; left out
     * where `at` has only just come. Throws where the account cannot be written.
     */
    readonly chargesFirst?: () => Promise<void>;
}

/** A move as decided before the lock: the subscription read for it, the add-ons it ends and its contract. */
interface MoveDecided {
    readonly sub: SubscriptionUsageRecord;
    /** When what it ends counts from: the date told, or the moment no change was to come any more. */
    readonly at: Date;
    readonly addOns: AddOnsOfAPlanChange;
    /** Null in a trial, and where no contracts are frozen. */
    readonly contract: ContractOfAChange | null;
}

/**
 * Thrown where a move is not made, before or under the lock: with the failure
 * its audit entry records, or none where a later run decides it afresh: the
 * subscription changed, or a change of its own comes first.
 */
class MoveNotMade extends Error {
    constructor(
        readonly failure: MoveFailure | null,
        /** What its contract refused it with, where that is why. */
        readonly refusal: HttpException | null = null,
    ) {
        super('The move was not made.');
    }
}

/** `MoveNotMade` where the contract of the move was refused, or not written, for `error`. */
function notConcluded(error: unknown): MoveNotMade {
    return new MoveNotMade(whyNotConcluded(error), error instanceof HttpException ? error : null);
}

@Injectable()
export class RetirementMoveService {
    private readonly logger = new Logger(RetirementMoveService.name);
    /**
     * The failures already written to the audit log by this process, so a move
     * that fails on every run is recorded once rather than every quarter of an
     * hour. A restart records it once more.
     */
    private readonly auditedFailures = new Set<string>();

    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: TenantSubscriptionWritePort,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // The installation's zone, which a plan change names. Optional only so
        // a test can build the service directly; the platform always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Both provided by the module that provides this run, so required in
        // the container: a move that weighs no add-on, or cannot end one,
        // ends none. Null only in a service constructed directly.
        @Inject(AddOnsBesideAChangeService)
        private readonly addOns: AddOnsBesideAChangeService | null = null,
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // The lock each move is written under, beside the tenant's bookings;
        // the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Names the changes subscribers scheduled that are due, where a run
        // makes them. The port and not that run, which has the move made first
        // itself: each asking for the other would be a cycle.
        @Optional()
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly scheduledChanges: PendingPlanQueryPort | null = null,
        // Makes what was due on the add-ons before a move. Absent where none
        // are sold or no notices are kept, and none has a step due then.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
    ) {}

    /** Moves every subscription whose retirement has taken effect by `now`. */
    async moveDue(now: Date): Promise<RetirementMoveRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const due = await retirementNoticesDue(this.notices, now);
            const moving = this.movingAt(now, countingOnFrom(now));
            let moved = 0;
            let failed = 0;
            for (const [retiredId, notices] of groupByRetiredVersion(due)) {
                // `listBoundToVersion` is required where retiring is on, and
                // a notice exists only where it was.
                const onIt = await this.subscriptions.listBoundToVersion!(retiredId);
                const byId = new Map(onIt.map((row) => [row.subscription.id, row.subscription]));
                for (const notice of notices) {
                    const sub = byId.get(notice.subscriptionId);
                    if (!sub || !isMovableBy(sub, notice)) continue;
                    const outcome = await this.moveOrName(notice, moving);
                    if (outcome === 'moved') moved += 1;
                    else if (outcome !== 'left-due') failed += 1;
                }
            }
            return { moved, failed };
        });
    }

    /**
     * Moves the subscription of `tenantId` where the date it was told has come
     * and no run has moved it yet, by the path of the run, before what takes it
     * off that version is decided on `read`, the subscription as read for it: a
     * change of plan, asked for or scheduled, a version offered, its end at
     * once, or a new subscription after its end.
     * `made` where it left the version retired — moved here, or by a run or a
     * request at the same moment —, so `read` no longer stands and has to be
     * read again.
     *
     * The periods from that date, of the plan and of the add-ons, wait for the
     * contract the move writes. Once the subscription is off the version retired
     * no run moves it, and nothing would charge those of the plan any more. A
     * trial is charged nothing, and waits for the run. Without a contract in
     * force no period waits, and no run makes the move until one is: that is
     * `none-due`, or whoever waits for the move would wait for good.
     *
     * `clock` is the time it is by then, where the caller has worked since
     * `now`: a contract concluded meanwhile is the one the move succeeds.
     *
     * `dueBy` is the moment that change counts from, where that is not `now`: a
     * scheduled change made late comes before a move told for a later date than
     * its own, which is left to the run.
     *
     * A move that comes after a change the subscriber scheduled waits for it
     * here as in the run. `aheadOfItsChange` makes it all the same, for an
     * action that takes the place of that change: no run makes the move once
     * the action is done, and nothing would charge the time since its date.
     * What was booked since the date of that change is left to it here too: the
     * action may still be refused, or not be confirmed, and the change then
     * comes after all.
     *
     * `endsAt` is where that action ends the subscription, by `now`: a
     * cancellation may land some hours back. The move is then the one a run
     * makes after that end. One told for the very end is not made, and the
     * contract of any other begins while the subscription still runs, so that a
     * period it prices can be charged later too.
     *
     * `passesAddOnSteps` makes the move though a step due before it on an
     * add-on is not made, as something the tenant does has it. `onAddOnStepMade`
     * is called where one was: the add-ons as read stand no more then, whatever
     * becomes of the move.
     *
     * Never throws: a move that cannot be made is recorded as the run records
     * it, and answered as tried in vain, with what its contract refused it with;
     * as `not-made` where it stays due and nobody removes the cause
     * (`CAN_BE_REMOVED`), or where it was left to a later run; and as `unread`
     * where a store failed that says whether one is due.
     */
    async makeDueMoveOf(
        tenantId: string,
        read: SubscriptionUsageRecord,
        now: Date,
        {
            clock = countingOnFrom(now),
            dueBy = now,
            endsAt = null,
            ...does
        }: Partial<Omit<Moving, 'named'>> & { readonly dueBy?: Date } = {},
    ): Promise<DueMoveFirst> {
        try {
            const due = await this.dueMovesOn(endsAt ? endedAt(read, endsAt) : read, dueBy);
            if (due.length === 0) return 'none-due';
            const moving = this.movingAt(now, clock, { ...does, endsAt });
            let staysDue = false;
            let inVain: TriedInVain | null = null;
            for (const notice of due) {
                const outcome = await this.moveOrName(notice, moving);
                if (outcome === 'moved') return 'made';
                const failed = outcome === 'left-due' ? null : outcome;
                if (failed?.failure.reason === 'no-contract') continue;
                staysDue = true;
                inVain ??= failed && triedInVain(failed);
            }
            const stands = await this.subscriptions.findForTenant(tenantId);
            if (!stands) return 'none-due';
            if (stands.planVersion?.id !== read.planVersion?.id) return 'made';
            return inVain ?? (staysDue ? 'not-made' : 'none-due');
        } catch (error) {
            this.logger.error(
                `Whether a retirement still moves tenant ${tenantId} before the change asked for ` +
                    `could not be read: ${String(error)}`,
            );
            return 'unread';
        }
    }

    /**
     * Weighs, for `tenantId`, who did something at `at` that may have taken a
     * change off their subscription, the add-ons a move left to it
     * (`leftToTheChangeFrom`): where nobody makes that change any more, an add-on
     * the replacement includes would be paid for twice for good. What ends does
     * so at `at`, not before: until then they counted on the plan of the change.
     *
     * Asked after everything that replaces or settles a scheduled change and
     * keeps the version bound, and decided from the subscription as it stands
     * then alone (`decideWhatWasLeft`). Where no move left anything it ends
     * nothing and takes no lock: a booking ends what it completes itself
     * (`addOnsABookingEnds`), so none runs on beside the replacement that it
     * includes.
     *
     * Never throws: what they did stands, and what cannot be ended runs on,
     * which the log says. The next plan they choose, an activation or their
     * cancellation weighs it again.
     */
    async weighWhatWasLeftToAChange(tenantId: string, at: Date): Promise<void> {
        const moving = this.movingAt(at, countingOnFrom(at));
        try {
            const underTheLock = await this.lock.decideUntilItHolds(
                tenantId,
                at,
                () => this.decideWhatWasLeft(tenantId, at, moving),
                ({ notice, decided }, tx, running) =>
                    this.writeWhatEnds(notice, decided, { tx, running }),
            );
            if (!underTheLock) throw new MoveNotMade({ reason: 'subscription-moved' });
        } catch (error) {
            const why = error instanceof MoveNotMade ? error.failure : { error: String(error) };
            // Nothing was left to weigh.
            if (!why) return;
            this.logger.error(
                `The add-ons tenant ${tenantId} runs beside the replacement of their plan could ` +
                    'not be weighed against it, with no change of plan to come any more: ' +
                    `${JSON.stringify(why)}. One it includes runs on and is charged until the ` +
                    'tenant chooses a plan again or cancels it.',
            );
            return;
        }
        await recordChargesAfter(this.charges, tenantId, 'add-ons a plan includes', this.logger);
    }

    /**
     * What `weighWhatWasLeftToAChange` ends at `at`, and its contract, with the
     * notice whose move brought the subscription onto the version it is on.
     * Throws `MoveNotMade` without a failure where none ends: the subscription is
     * on another version or has ended, or a change still weighs its add-ons.
     */
    private async decideWhatWasLeft(
        tenantId: string,
        at: Date,
        moving: Moving,
    ): Promise<{ readonly notice: VersionRetiredNotice; readonly decided: MoveDecided }> {
        const now = moving.clock();
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id || cancellationHasLanded(sub, now) || this.isStillToBindAVersion(sub)) {
            throw new MoveNotMade(null);
        }
        const told = toldRetirementNotices(await this.notices.listForSubscription(sub.id));
        const notice = told.find(
            ({ replacement, effectiveAt }) =>
                replacement.planVersionId === sub.planVersion?.id && new Date(effectiveAt) <= now,
        );
        if (!notice) throw new MoveNotMade(null);
        // Where none ends, no contract is asked for, which might refuse to be concluded.
        const { addOnsEnding } = await this.addOnsFrom(notice, sub, at, null);
        if (addOnsEnding.length === 0) throw new MoveNotMade(null);
        const decided = await this.composed(notice, sub, { now, moving, at, until: null });
        if (decided instanceof MoveNotMade) throw decided;
        return { notice, decided };
    }

    /**
     * Whether a change `sub` schedules, due or later, is still to come and binds
     * a version: it weighs the add-ons beside the plan it leads to as it is made.
     * Not one of the rhythm alone, which ends none, nor one their cancellation
     * settles, which nobody makes.
     */
    private isStillToBindAVersion(sub: SubscriptionUsageRecord): boolean {
        const { pendingPlan, pendingEffectiveAt } = sub;
        if (!pendingPlan || scheduledChangeKeepsTheVersion(sub)) return false;
        const zone = installationZoneOf(this.settings);
        return !(pendingEffectiveAt && isSettledByItsCancellation(sub, pendingEffectiveAt, zone));
    }

    /**
     * Whether `makeDueMoveOf` has a move to make on `read` at `now`, for a caller
     * that notes something before it is made. Never throws: where the notices
     * cannot be read, nobody could make one either. Reads on `tx` where the
     * caller has one open.
     */
    async hasDueMoveOn(
        read: SubscriptionUsageRecord,
        now: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        try {
            return (await this.dueMovesOn(read, now, tx)).length > 0;
        } catch (error) {
            this.logger.error(
                `Whether a retirement move is due on subscription ${read.id} could not be read: ` +
                    String(error),
            );
            return false;
        }
    }

    /**
     * What `makeDueMoveOf` would answer of the moves due on `read` by `dueBy`,
     * ahead of a change scheduled for later: each decided as it is there and
     * written nowhere, not even as a failure. `made` where the move would be. What
     * only the write finds out, a replacement that takes no bookings any more or a
     * store that fails, is not foreseen. Throws where a store it reads fails.
     */
    async foreseeDueMoveOf(
        read: SubscriptionUsageRecord,
        now: Date,
        dueBy: Date,
    ): Promise<DueMoveFirst> {
        const moving = this.movingAt(now, () => now);
        let foreseen: DueMoveFirst = 'none-due';
        for (const notice of await this.dueMovesOn(read, dueBy)) {
            const { failure, refusal } = await this.whyNotToBeMade(notice, moving);
            if (failure === undefined) return 'made';
            if (failure === null || failure.reason === 'no-contract') continue;
            const inVain = triedInVain({ failure, refusal });
            if (typeof foreseen !== 'object') foreseen = inVain ?? 'not-made';
        }
        return foreseen;
    }

    /**
     * Why the move of `notice` would not be made, as decided and before anything is
     * written: `failure` is undefined where it would be, and null where a later run
     * decides it afresh.
     */
    private async whyNotToBeMade(
        notice: VersionRetiredNotice,
        moving: Moving,
    ): Promise<{ failure?: MoveFailure | null; refusal: HttpException | null }> {
        try {
            const decided = await this.decide(notice, moving, null);
            return decided instanceof MoveNotMade ? decided : { refusal: null };
        } catch (error) {
            if (!(error instanceof MoveNotMade)) throw error;
            return error;
        }
    }

    /** The moves told for a day up to `dueBy` that a run is still to make on `read`; none in a trial. */
    private async dueMovesOn(
        read: SubscriptionUsageRecord,
        dueBy: Date,
        tx?: TransactionContext,
    ): Promise<VersionRetiredNotice[]> {
        if (read.status === 'TRIAL' || !read.id) return [];
        const records = await this.notices.listForSubscription(read.id, tx);
        return dueRetirementMovesOf(records, read, dueBy);
    }

    private movingAt(
        now: Date,
        clock: Moving['clock'],
        does: Partial<Omit<Moving, 'clock' | 'named'>> = {},
    ): Moving {
        return {
            clock,
            named: namedAsDueBy(this.scheduledChanges, this.rlsBypass, now),
            aheadOfItsChange: does.aheadOfItsChange ?? false,
            endsAt: does.endsAt ?? null,
            passesAddOnSteps: does.passesAddOnSteps ?? false,
            onAddOnStepMade: does.onAddOnStepMade ?? (() => {}),
        };
    }

    /**
     * Whether a change `sub` schedules for a day before the one of `notice` is
     * due at `now` and a run is still to make it, so the move comes after it.
     * On the same day the move comes first.
     */
    private async comesAfterAChange(
        { tenantId, effectiveAt }: VersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        now: Date,
        { named, aheadOfItsChange }: Moving,
    ): Promise<boolean> {
        if (aheadOfItsChange) return false;
        const due = this.changeDueOn(sub, now);
        return due !== null && due < new Date(effectiveAt) && (await named()).has(tenantId);
    }

    /**
     * The date from which an add-on booked is weighed by the change `sub`
     * schedules, beside the plan it leads to, and not by the move: where that
     * change is due as well, a run is still to make it, and it binds a version.
     * One of the rhythm alone weighs nothing, so it leaves every booking to the
     * move, and this is null.
     */
    private leftToTheChangeFrom(sub: SubscriptionUsageRecord, now: Date): Date | null {
        const due = this.changeDueOn(sub, now);
        return due && !scheduledChangeKeepsTheVersion(sub) ? due : null;
    }

    /** When the change `sub` schedules was due, where a run is still to make it at `now`; or null. */
    private changeDueOn(sub: SubscriptionUsageRecord, now: Date): Date | null {
        const zone = installationZoneOf(this.settings);
        return changeWaitedFor(sub, now, zone, Boolean(this.scheduledChanges));
    }

    /**
     * Moves one subscription; a store that throws on the way fails this one
     * move, which the log names, and leaves the run to the others.
     */
    private async moveOrName(notice: VersionRetiredNotice, moving: Moving): Promise<MoveOutcome> {
        try {
            return await this.move(notice, moving);
        } catch (error) {
            return this.failed(notice, { reason: 'failed', error: String(error) });
        }
    }

    /**
     * Whether a step due before the move of `notice` on an add-on stands in its
     * way, once every such step was tried. One due that very day comes after the
     * move. What of the plan was due before them is made by now, or passed over
     * with this move, so none of them waits for it. Throws `MoveNotMade` where
     * the move itself is not to be made now.
     */
    private async waitsForAnAddOn(notice: VersionRetiredNotice, moving: Moving): Promise<boolean> {
        if (!this.dueAddOnSteps) return false;
        await this.standingToBeMoved(notice, moving);
        const first = await this.dueAddOnSteps.makeDueStepsOf(notice.tenantId, moving.clock(), {
            clock: moving.clock,
            endsAt: moving.endsAt,
            before: new Date(notice.effectiveAt),
            passesThePlan: true,
        });
        if (first.isMoved) moving.onAddOnStepMade();
        return first.isNotMade && !moving.passesAddOnSteps;
    }

    /**
     * Moves one subscription, once what was due before on its add-ons is made:
     * decided before the lock on it, at the time `moving` says at each attempt,
     * and written under it with the add-ons the replacement includes and its
     * contract.
     */
    private async move(notice: VersionRetiredNotice, moving: Moving): Promise<MoveOutcome> {
        const { tenantId } = notice;
        let underTheLock;
        try {
            if (await this.waitsForAnAddOn(notice, moving)) {
                throw new MoveNotMade({ reason: 'add-on-step-not-made' });
            }
            await this.assertItHasItsContract(tenantId);
            underTheLock = await this.lock.decideUntilItHolds(
                tenantId,
                new Date(notice.effectiveAt),
                (_at, moved) => this.decide(notice, moving, moved),
                (decided, tx, running) => this.write(notice, decided, { tx, running }),
            );
        } catch (error) {
            if (!(error instanceof MoveNotMade)) throw error;
            return error.failure ? this.failed(notice, error.failure, error.refusal) : 'left-due';
        }
        if (!underTheLock) return this.failed(notice, { reason: 'subscription-moved' });
        const { sub, ended } = underTheLock.written;
        if (!ended) {
            // Either the subscription changed between the read and the write —
            // the next run decides afresh — or, where it is still as read, the
            // write refused the replacement: it takes no bookings any more.
            // Asked once the lock is let go, through the usage port.
            return (await this.stillAsRead(notice, sub))
                ? this.failed(notice, { reason: 'replacement-not-bookable' })
                : 'left-due';
        }
        const addOnsEnded = ended.map((booking) => booking.subscriptionBundleId);
        await this.auditMove(
            notice,
            'PLAN_VERSION_RETIREMENT_MOVE',
            addOnsEnded.length > 0 ? { addOnsEnded } : {},
        );
        // A trial is charged nothing.
        if (sub.status !== 'TRIAL') {
            await recordChargesAfter(this.charges, tenantId, 'a retirement move', this.logger);
        }
        return 'moved';
    }

    /** Throws `MoveNotMade` where the contract the move would succeed is due and cannot be written. */
    private async assertItHasItsContract(tenantId: string): Promise<void> {
        try {
            await writeTheContractDueFirst(this.contractFreeze, tenantId);
        } catch (error) {
            throw notConcluded(error);
        }
    }

    /**
     * The subscription of `notice`, read again, where the move is to be made
     * now: still on the version retired and still the platform's to move, with no
     * change of its own to come first. Throws `MoveNotMade` otherwise.
     */
    private async standingToBeMoved(
        notice: VersionRetiredNotice,
        moving: Moving,
    ): Promise<SubscriptionUsageRecord> {
        const { tenantId } = notice;
        const now = moving.clock();
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (
            !sub ||
            sub.id !== notice.subscriptionId ||
            sub.planVersion?.id !== notice.retired.planVersionId ||
            !isMovableBy(sub, notice)
        ) {
            throw new MoveNotMade(null);
        }
        if (await this.comesAfterAChange(notice, sub, now, moving)) throw new MoveNotMade(null);
        return sub;
    }

    /**
     * Decides the move `notice` announced at the time it is, before the lock: the
     * subscription read again — the run listed it before the lock read what a
     * decision stands on — where the move is still to be made, the add-ons
     * the replacement includes at the date, and the contract the move ends in,
     * in place of one the subscriber concluded (`SC-SUB-055`). A move that
     * cannot be made throws `MoveNotMade`; one whose contract cannot be
     * composed answers it instead, which is final only under the lock
     * (`RefusedByItsContract`): a subscription or an add-on moved since it was
     * read refuses a contract the move decided afresh would conclude.
     *
     * The periods begun before the date are charged first. The contract of the
     * move prices from there, so one a step of an add-on wrote late is in force on
     * no day beside it, and nothing would price the time before the date that
     * waited for that one any more. Where the account cannot be written, the move
     * stays due. With `moved` null nothing is charged: whoever asks only what
     * would become of the move leaves the account as it is.
     */
    private async decide(
        notice: VersionRetiredNotice,
        moving: Moving,
        moved: BookingMoved | null,
    ): Promise<MoveDecided | MoveNotMade> {
        const now = moving.clock();
        const sub = await this.standingToBeMoved(notice, moving);
        const until = this.leftToTheChangeFrom(sub, now);
        const at = new Date(notice.effectiveAt);
        return this.composed(notice, sub, {
            now,
            moving,
            at,
            until,
            ...(moved && {
                chargesFirst: () => recordChargesBefore(this.charges, notice.tenantId, at, moved),
            }),
        });
    }

    /**
     * What the move of `notice` ends from `at` on, before `until`, and the
     * contract it ends in, each as `decide` answers it. The contract counts and
     * prices from `at`: the date the subscriber was told, so what an add-on
     * costs from then does not depend on when this is made, or the moment no
     * change was to come any more (`weighWhatWasLeftToAChange`). Where the
     * tenant was under no contract then, it prices from the first one after
     * (`composeTheContract`): nobody agreed to pay for the time before.
     */
    private async composed(
        notice: VersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        { now, moving, at, until, chargesFirst }: WeighedBesideTheReplacement,
    ): Promise<MoveDecided | MoveNotMade> {
        const { tenantId } = notice;
        const ending = await asItsEndLeavesIt(this.contractFreeze, tenantId, sub, moving);
        if (await wouldWriteAFirstContract(this.contractFreeze, tenantId, ending, now)) {
            throw new MoveNotMade({ reason: 'no-contract' });
        }
        let addOns: AddOnsOfAPlanChange;
        try {
            addOns = await this.addOnsFrom(notice, sub, at, until);
        } catch (error) {
            throw new MoveNotMade({ reason: 'add-ons-not-ended', error: String(error) });
        }
        const begins = await lateContractBeginsAt(this.contractFreeze, tenantId, ending, {
            from: at,
            now,
        });
        const { replacement } = notice;
        const compose = async (): Promise<ContractOfAChange | MoveNotMade | null> => {
            try {
                return await composeTheContract(
                    this.contractFreeze,
                    tenantId,
                    {
                        plan: replacement.planKey,
                        planVersionId: replacement.planVersionId,
                        // Where the contract cannot begin then, it says that it
                        // prices from that moment, the add-ons included.
                        boundAt: at,
                        addOnsEnding: addOns.addOnsEnding,
                        addOnsEndAt: at,
                        addOnsLeftOut: [],
                        addOnMoved: null,
                        terms: { retirementId: notice.retirementId, kind: 'move' },
                        onlyAsSuccessor: true,
                    },
                    contractUnlessTrialOf(sub, begins),
                );
            } catch (error) {
                return notConcluded(error instanceof RefusedByItsContract ? error.refusal : error);
            }
        };
        let contract = await compose();
        // A trial is charged nothing.
        if (chargesFirst && !(contract instanceof MoveNotMade) && sub.status !== 'TRIAL') {
            await chargesFirst();
            // Composed again: a discount runs on for the periods the account has
            // not charged with it yet.
            contract = await compose();
        }
        return contract instanceof MoveNotMade ? contract : { sub, at, addOns, contract };
    }

    /**
     * Binds the replacement on the lock's transaction, ends the add-ons it
     * includes at the date beside it, each while it stands where it ran as
     * read under the lock, and writes the contract: the subscription it was
     * decided on and the bookings ended, null where the write claimed nothing
     * and nothing was written. An add-on that moved under the lock, by a write
     * that takes none, or something the contract was composed from, has the
     * move decided again (`StandingMoved`); a store that fails fails it. Either
     * way the transaction rolls back with the move.
     */
    private async write(
        notice: VersionRetiredNotice,
        decided: MoveDecided | MoveNotMade,
        lock: UnderTheBookingLock,
    ): Promise<{
        readonly sub: SubscriptionUsageRecord;
        readonly ended: readonly EndedBooking[] | null;
    }> {
        if (decided instanceof MoveNotMade) throw decided;
        const { tenantId } = notice;
        const { sub } = decided;
        const zone = installationZoneOf(this.settings);
        const { claimed } = await bindReplacement(
            this.writes,
            tenantId,
            sub,
            notice,
            zone,
            true,
            lock.tx,
        );
        if (!claimed) return { sub, ended: null };
        return { sub, ended: await this.writeWhatEnds(notice, decided, lock) };
    }

    /** Ends the add-ons `decided` names and writes its contract, on the lock's transaction. */
    private async writeWhatEnds(
        notice: VersionRetiredNotice,
        decided: MoveDecided,
        lock: UnderTheBookingLock,
    ): Promise<readonly EndedBooking[]> {
        const ended = await this.endAddOns(notice, decided, lock);
        try {
            await writeTheContract(this.contractFreeze, decided.contract, lock.tx, 'kept');
        } catch (error) {
            if (error instanceof ContractMoved) throw new StandingMoved();
            throw notConcluded(error);
        }
        return ended;
    }

    /** Ends the add-ons `decided` names from its moment, on the lock's transaction. */
    private async endAddOns(
        notice: VersionRetiredNotice,
        { sub, at, addOns }: MoveDecided,
        lock: UnderTheBookingLock,
    ): Promise<readonly EndedBooking[]> {
        if (!this.addOnEnds) return [];
        try {
            return await this.addOnEnds.endUnderTheLock(
                {
                    tenantId: notice.tenantId,
                    subscriptionId: sub.id ?? null,
                    addOns: addOns.addOnsEnding,
                    at,
                    by: { kind: 'retirement-move', planKey: notice.replacement.planKey },
                    // A trial was charged nothing, and its add-ons end with
                    // nothing to credit.
                    recorded: sub.status !== 'TRIAL',
                },
                lock,
            );
        } catch (error) {
            if (error instanceof ConflictException) throw new StandingMoved();
            throw new MoveNotMade({ reason: 'add-ons-not-ended', error: String(error) });
        }
    }

    /**
     * The add-ons the replacement includes whole at the date, with those that
     * stay: read as a change scheduled for that moment reads them, so one
     * cancelled for the date or earlier is gone by then, and one cancelled
     * for later that the store cannot bring forward runs on to its day.
     * Nothing is credited here; the journal credits from the contract. One
     * booked at `until` or later is weighed by the change due then.
     */
    private async addOnsFrom(
        notice: VersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        at: Date,
        until: Date | null,
    ): Promise<AddOnsOfAPlanChange> {
        if (!this.addOns) return noAddOnsOf(0);
        const billingCycle = sub.billingCycle;
        assertBillingCycle(billingCycle, `The subscription of tenant ${notice.tenantId}`);
        return this.addOns.ofScheduledVersionChange({
            tenantId: notice.tenantId,
            subscription: { id: sub.id ?? null, plan: sub.plan, billingCycle },
            target: { planKey: notice.replacement.planKey, features: notice.replacement.features },
            at,
            until,
            chargeNet: 0,
            zone: installationZoneOf(this.settings),
        });
    }

    /** Whether the subscription still holds what the write claimed it by. */
    private async stillAsRead(
        notice: VersionRetiredNotice,
        read: SubscriptionUsageRecord,
    ): Promise<boolean> {
        const now = await this.subscriptions.findForTenant(notice.tenantId);
        return (
            now?.planVersion?.id === notice.retired.planVersionId &&
            sameInstant(now.canceledAt ?? null, read.canceledAt ?? null) &&
            now.pendingPlan === read.pendingPlan &&
            now.pendingBillingCycle === read.pendingBillingCycle &&
            sameInstant(now.pendingEffectiveAt, read.pendingEffectiveAt) &&
            now.pendingChangeVersionId === read.pendingChangeVersionId
        );
    }

    private async failed(
        notice: VersionRetiredNotice,
        failure: MoveFailure,
        refusal: HttpException | null = null,
    ): Promise<MoveFailed> {
        this.logger.error(
            `Subscription ${notice.subscriptionId} of tenant ${notice.tenantId} could not be ` +
                `moved to version ${notice.replacement.version} of ${notice.replacement.planKey}: ` +
                failure.reason +
                ('error' in failure ? ` (${failure.error})` : '') +
                '. The next run tries again while it is on the version retired.',
        );
        const key = auditKeyOf(notice, failure);
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (!this.auditedFailures.has(key)) {
            this.auditedFailures.add(key);
            const written = await this.auditMove(notice, RETIREMENT_MOVE_FAILED, {
                ...(failure satisfies { readonly reason: RecordedChangeFailure }),
            });
            if (!written) this.auditedFailures.delete(key);
        }
        return { failure, refusal };
    }

    /** Writes the audit entry; whether it was written, or there is no audit log to write it to. */
    private async auditMove(
        notice: VersionRetiredNotice,
        action: string,
        extra: Record<string, unknown> = {},
    ): Promise<boolean> {
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                entity: 'Subscription',
                entityId: notice.subscriptionId,
                tenantId: notice.tenantId,
                action,
                changes: {
                    tenantId: notice.tenantId,
                    retirementId: notice.retirementId,
                    fromPlanVersionId: notice.retired.planVersionId,
                    toPlanVersionId: notice.replacement.planVersionId,
                    effectiveAt: notice.effectiveAt,
                    ...extra,
                },
            });
            return true;
        } catch (error) {
            // The move stands either way; the lost record of it is said loudly.
            this.logger.error(
                `Writing the audit entry ${action} for subscription ${notice.subscriptionId} failed.`,
                error instanceof Error ? error.stack : String(error),
            );
            return false;
        }
    }
}

/** One move failing for one reason (`failureToldApart`), so that it is recorded once. */
function auditKeyOf(
    { subscriptionId, retirementId }: VersionRetiredNotice,
    failure: MoveFailure,
): string {
    return JSON.stringify([subscriptionId, retirementId, ...failureToldApart(failure)]);
}

function sameInstant(a: Date | null, b: Date | null): boolean {
    return a === null || b === null ? a === b : a.getTime() === b.getTime();
}
