// The moves an add-on retirement announced, made at their date (`SC-BUN-080`).
//
// A booking told that its add-on version is being retired continues on the
// replacement from its date. As for a plan version, nothing moves it at that
// moment: a run every quarter of an hour finds every booking whose date has
// come and that is still on the version retired, and moves it — so a run that
// did not happen is caught up by the next. A step of the plan due after that
// date, a switch of theirs due since, or something the tenant does before that
// run came has the booking moved first
// (`BundleVersionSwitchRunService.makeDueStepsOf`), and the move itself waits for
// a step of the plan due by its date (`SC-CHG-055`).
// What the booking pays for the time between the date and the move is the
// replacement's price all the same: the charge journal prices no period of it
// from the date until the move has written the contract with the replacement
// (`SC-BUN-109`).
//
// The move keeps what the notice promised: it binds the replacement whatever
// its sale, since moving a booking books nothing new (`SC-BUN-051`). It is
// claimed only while the booking is still on the version retired, so a second
// run never writes over it. The booking keeps its row, its period, its terms
// and its rhythm (`SC-BUN-080`). The move and the contract it writes are one,
// decided before the lock on the subscription and written under it
// (`makeTheStepOfAnAddOn`): where any of it fails, the booking stands on the
// version retired, and the next run makes both.
//
// A booking that has ended — or whose subscription has — is not moved, even
// where the run missed its date: the source of a contract hands no line for an
// ended booking, so a move would write a contract without it. The booking ran
// on the version retired until it ended, and the journal charges those periods
// at that version (`SC-BUN-109`).
//
// A booking whose replacement the plan of its date and the other add-ons that
// stay, each on the version it runs on then, hold whole is not moved: it ends at
// its date (`heldAtItsDate`), its end recorded and named in the contract the run
// writes, so nothing of it is charged from then and a period already charged
// from then is credited. The end and that contract are one, as the move and its
// contract are. Where it cannot be read whether the replacement is held, the
// booking stays on the version retired, and the next run asks again.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BundleRepository,
    BundleVersionRetiredNotice,
    PlanRepository,
    RetirementMoveRun,
    RlsBypassPort,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
} from '@saasicat/core';

import { AdminAuditService, platformJobActor } from '../admin/admin-audit.service.js';
import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { BUNDLE_REPOSITORY_TOKEN, PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { failureToldApart, type DueChangeFirst } from './a-change-a-run-makes.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import { unreadAtItsDateMessage } from './add-on-held-at-its-date.js';
import {
    isDueBefore,
    makeTheStepOfAnAddOn,
    makingAt,
    type AddOnStepFailure,
    type AddOnStepMade,
    type AddOnStepSources,
    type MakingAddOnSteps,
} from './add-on-step-at-its-date.js';
import { BookingLock } from './booking-lock.js';
import { chargeWhatItRanOn } from './booking-move-guards.js';
import { bookingsOfVersion } from './bundle-bookings-of-version.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import { PlanStepsWaitedForService } from './plan-steps-waited-for.service.js';
import {
    bundleRetirementNoticesDue,
    groupByRetiredBundleVersion,
    toldBundleRetirementNotices,
} from './retirement-notices.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    ADD_ONS_AHEAD_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** The name the run writes its audit entries under: `job:platform:add-on-retirement-moves`. */
const JOB = 'add-on-retirement-moves';

@Injectable()
export class BundleRetirementMoveService {
    private readonly logger = new Logger(BundleRetirementMoveService.name);
    /**
     * The failures already written to the audit log by this process, so a move
     * that fails on every run is recorded once rather than every quarter of an
     * hour. A restart records it once more.
     */
    private readonly auditedFailures = new Set<string>();
    /**
     * The bookings that ended before their move came whose charges this
     * process has recorded, so the journal is asked once rather than every
     * quarter of an hour.
     */
    private readonly endedUnmoved = new Set<string>();

    constructor(
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: EntitlementService,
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
        // Ends a booking at its date in place of the move, where the plan
        // and the other add-ons hold the replacement whole. Provided wherever
        // this run is; null only for a run built by hand, which then moves
        // every booking.
        @Inject(CoveredAddOnEndService)
        private readonly addOnEnds: CoveredAddOnEndService | null = null,
        // What the replacement holds; provided wherever bookings are.
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Where the version a change scheduled by the date binds is read, to
        // know the plan of that day (`planOnTheDate`). Optional as everywhere
        // else the plan versions are read: without them, a booking whose plan
        // changes by its date stays due, logged.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
        // The add-on retirements told, which move the other add-ons the
        // version is weighed beside by their date; present where add-on
        // versions are retired, and without it only their own switches do.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // The lock each booking is moved or ended under; the module always
        // provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // The steps of the plan a move waits for; the module always provides
        // it. Null only for a run built by hand, whose moves wait for none.
        @Inject(PlanStepsWaitedForService)
        private readonly planSteps: Pick<
            PlanStepsWaitedForService,
            'dueStepsOf' | 'namedBy'
        > | null = null,
    ) {}

    /** Moves every booking whose add-on retirement has taken effect by `now`. */
    async moveDue(now: Date): Promise<RetirementMoveRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const due = await bundleRetirementNoticesDue(this.notices, now);
            const making = makingAt(now, this.planSteps);
            let moved = 0;
            let failed = 0;
            for (const [retiredId, notices] of groupByRetiredBundleVersion(due)) {
                // `listOfVersion` and `listByIds` are required where retiring is
                // on, and a notice exists only where it was.
                const { bookings, owners } = await bookingsOfVersion(
                    this.bookings,
                    this.subscriptions,
                    retiredId,
                );
                for (const notice of notices) {
                    const booking = bookings.get(notice.subscriptionBundleId);
                    const sub = owners.get(notice.subscriptionId)?.subscription;
                    if (!booking || !sub) continue;
                    const subscriptionEndsAt = cancellationLandsAt(sub);
                    if (bookingOverBy(booking, subscriptionEndsAt, now)) {
                        // Over by its date, nothing is left to move; over
                        // since, it ran on the version retired until then.
                        const ranPastItsDate = !bookingOverBy(
                            booking,
                            subscriptionEndsAt,
                            new Date(notice.effectiveAt),
                        );
                        if (ranPastItsDate) await this.endedBeforeItsMove(notice);
                        continue;
                    }
                    if (isSwitchedBefore(booking, notice)) continue;
                    const { outcome } = await this.move(notice, making);
                    if (outcome === 'moved') moved += 1;
                    if (outcome === 'failed') failed += 1;
                }
            }
            this.sayWhatWasUnread(making);
            return { moved, failed };
        });
    }

    /**
     * Moves `booking` of `tenantId` where the date it was told has come and no
     * run has moved it yet, by the path of the run, before its own switch, a
     * step of the plan due after that date or something the tenant does takes
     * its place: `sub` and `booking` as read for that, and `told` the moves its
     * subscription was told of, read here where they are not given. `made`
     * where the booking no longer stands as read — moved or ended here, or moved
     * by a run or a request at the same moment —, so it has to be read again.
     *
     * The period from that date waits for the contract the move writes. Once
     * the booking is off the version retired no run moves it, and nothing
     * would charge that period any more. A trial is charged nothing, and waits
     * for the run. Without a contract in force no period waits, and no run
     * makes the move until one is: that is `none-due`.
     *
     * A move told for a later day than a switch the booking has scheduled is
     * `none-due` as well: that switch comes first, however late its run, and
     * takes the booking off the version retired (`isSwitchedBefore`). Nor is one
     * told for `before` or later, where that is given: what comes then comes
     * first.
     *
     * Never throws: a move that cannot be made is recorded as the run records
     * it, and answered as `not-made`. One that waits for a step of the plan, or
     * whose booking stands otherwise by now, is `left-due`: a later run asks
     * afresh, and nothing failed. What cannot be read is noted in `making`, for
     * whoever began it to say.
     */
    async makeDueMoveOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
        {
            making,
            before = null,
            told = null,
        }: {
            readonly making: MakingAddOnSteps;
            readonly before?: Date | null;
            readonly told?: readonly BundleVersionRetiredNotice[] | null;
        },
    ): Promise<DueChangeFirst | 'left-due'> {
        if (sub.status === 'TRIAL' || !sub.id) return 'none-due';
        if (bookingOverBy(booking, cancellationLandsAt(sub), now)) return 'none-due';
        try {
            const moves =
                told ?? toldBundleRetirementNotices(await this.notices.listForSubscription(sub.id));
            const due = moves.filter(
                (notice) =>
                    notice.subscriptionBundleId === booking.id &&
                    notice.retired.bundleVersionId === booking.bundleVersionId &&
                    isDueBefore(new Date(notice.effectiveAt), before, now) &&
                    !isSwitchedBefore(booking, notice),
            );
            if (due.length === 0) return 'none-due';
            let staysDue = false;
            let isLeft = false;
            for (const notice of due) {
                const made = await this.move(notice, making);
                if (made.outcome === 'moved' || made.outcome === 'ended') return 'made';
                if (made.outcome === 'left-due') isLeft = true;
                else if (made.failure.reason !== 'no-contract') staysDue = true;
            }
            const stands = await this.bookings.findById(booking.id);
            if (!stands) return 'none-due';
            if (stands.bundleVersionId !== booking.bundleVersionId) return 'made';
            if (staysDue) return 'not-made';
            return isLeft ? 'left-due' : 'none-due';
        } catch (error) {
            this.logger.error(
                `The retirement move of booking ${booking.id} of tenant ${tenantId} could not be ` +
                    `made before what comes after it: ${String(error)}`,
            );
            return 'not-made';
        }
    }

    /**
     * Moves the booking `notice` was told for, or ends it at its date where the
     * plan and the other add-ons hold the replacement whole, with its contract;
     * records what became of it, and has the account charge it.
     */
    private async move(
        notice: BundleVersionRetiredNotice,
        making: MakingAddOnSteps,
    ): Promise<AddOnStepMade> {
        const { tenantId, subscriptionId, subscriptionBundleId, retirementId } = notice;
        const { bundleVersionId } = notice.replacement;
        const made = await makeTheStepOfAnAddOn(
            this.sources(),
            {
                tenantId,
                subscriptionId,
                subscriptionBundleId,
                from: notice.retired.bundleVersionId,
                to: bundleVersionId,
                at: new Date(notice.effectiveAt),
                endedBy: { kind: 'add-on-retirement-move', toBundleVersionId: bundleVersionId },
                marks: {
                    retirementId,
                    kind: 'move',
                    addOn: { bundleVersionId, subscriptionBundleId },
                },
                wasScheduled: false,
            },
            making,
        );
        if (made.outcome === 'left-due') return made;
        if (made.outcome === 'failed') {
            await this.recordTheFailure(notice, made.failure);
            return made;
        }
        const hasEnded = made.outcome === 'ended';
        if (hasEnded) await this.recordTheEnd(notice, made);
        else await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_MOVE');
        // In a trial too, which charges nothing: a contract that begins later
        // is written with the version moved to, or without the add-on ended.
        await recordChargesAfter(
            this.charges,
            tenantId,
            hasEnded ? 'an add-on retirement end' : 'an add-on retirement move',
            this.logger,
        );
        return made;
    }

    /** What a move is decided from and written with. */
    private sources(): AddOnStepSources {
        return {
            lock: this.lock,
            bookings: this.bookings,
            subscriptions: this.subscriptions,
            contractFreeze: this.contractFreeze,
            planSteps: this.planSteps,
            addOnEnds: this.addOnEnds,
            bundles: this.bundles,
            notices: this.notices,
            plans: this.plans,
            catalogs: this.catalogs,
            addOnsAhead: this.addOnsAhead,
            entitlements: this.entitlements,
        };
    }

    private async recordTheEnd(
        notice: BundleVersionRetiredNotice,
        { coveredBy, endedAt }: Extract<AddOnStepMade, { outcome: 'ended' }>,
    ): Promise<void> {
        this.logger.log(
            `Booking ${notice.subscriptionBundleId} of tenant ${notice.tenantId} ended on ` +
                `${notice.effectiveAt} instead of moving to version ${notice.replacement.version} ` +
                `of ${notice.replacement.bundleKey}: ${coveredBy} includes every feature of it.`,
        );
        await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED', {
            coveredBy,
            endedAt: endedAt.toISOString(),
        });
    }

    private sayWhatWasUnread({ unread }: MakingAddOnSteps): void {
        if (unread.size > 0) this.logger.error(unreadAtItsDateMessage(unread));
    }

    /**
     * A booking that ran past its date and ended before a run moved it. Its
     * periods from the date waited for the move while it ran, and wait no more
     * now that it has ended; the journal is asked for them here, since nothing
     * else need ask it again for a subscription that has ended.
     */
    private async endedBeforeItsMove(notice: BundleVersionRetiredNotice): Promise<void> {
        const key = `${notice.subscriptionBundleId}:${notice.retirementId}`;
        if (this.endedUnmoved.has(key)) return;
        const charged = await chargeWhatItRanOn(
            this.subscriptions,
            this.charges,
            this.logger,
            notice,
        );
        // Not marked: the next run asks again.
        if (charged === 'failed') return;
        this.endedUnmoved.add(key);
        if (charged === 'unreachable') return;
        this.logger.warn(
            `Booking ${notice.subscriptionBundleId} of tenant ${notice.tenantId} ended before it ` +
                `moved to version ${notice.replacement.version} of ` +
                `${notice.replacement.bundleKey}. It is charged at the version it ran on.`,
        );
    }

    /** Says that the move was not made and audits it once. */
    private async recordTheFailure(
        notice: BundleVersionRetiredNotice,
        failure: AddOnStepFailure,
    ): Promise<void> {
        // The run says that once for all the bookings it concerns.
        if (failure.reason !== 'held-not-read') {
            this.logger.error(
                `Booking ${notice.subscriptionBundleId} of tenant ${notice.tenantId} could not be ` +
                    `moved to version ${notice.replacement.version} of ` +
                    `${notice.replacement.bundleKey}: ${failure.reason}` +
                    ('error' in failure ? ` (${failure.error})` : '') +
                    '. The next run tries again while it is on the version retired.',
            );
        }
        const key = JSON.stringify([
            notice.subscriptionBundleId,
            notice.retirementId,
            ...failureToldApart(failure),
        ]);
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (this.auditedFailures.has(key)) return;
        this.auditedFailures.add(key);
        const written = await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED', {
            ...failure,
        });
        if (!written) this.auditedFailures.delete(key);
    }

    /** Writes the audit entry; whether it was written, or there is no audit log to write it to. */
    private async auditMove(
        notice: BundleVersionRetiredNotice,
        action: string,
        extra: Record<string, unknown> = {},
    ): Promise<boolean> {
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                entity: 'SubscriptionBundle',
                entityId: notice.subscriptionBundleId,
                tenantId: notice.tenantId,
                action,
                changes: {
                    tenantId: notice.tenantId,
                    subscriptionId: notice.subscriptionId,
                    retirementId: notice.retirementId,
                    fromBundleVersionId: notice.retired.bundleVersionId,
                    toBundleVersionId: notice.replacement.bundleVersionId,
                    effectiveAt: notice.effectiveAt,
                    ...extra,
                },
            });
            return true;
        } catch (error) {
            // The move stands either way; the lost record of it is said loudly.
            this.logger.error(
                `Writing the audit entry ${action} for booking ${notice.subscriptionBundleId} failed.`,
                error instanceof Error ? error.stack : String(error),
            );
            return false;
        }
    }
}

/**
 * Whether the booking is scheduled to switch on a day before its move. That
 * switch, made by its own run, takes it off the version retired first; moved
 * before it, the days in between would cost the replacement.
 */
function isSwitchedBefore(
    { pendingVersionEffectiveAt: switchesAt }: SubscriptionBundleRecord,
    { effectiveAt }: BundleVersionRetiredNotice,
): boolean {
    return switchesAt !== null && switchesAt < new Date(effectiveAt);
}
