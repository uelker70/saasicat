// The moves an add-on retirement announced, made at their date (`SC-BUN-080`).
//
// A booking told that its add-on version is being retired continues on the
// replacement from its date. As for a plan version, nothing moves it at that
// moment: a run every quarter of an hour finds every booking whose date has
// come and that is still on the version retired, and moves it — so a run that
// did not happen is caught up by the next, and a tenant who takes a newer
// version before that run came has the booking moved first (`makeDueMoveOf`).
// What the booking pays for the time between the date and the move is the
// replacement's price all the same: the charge journal prices no period of it
// from the date until the move has written the contract with the replacement
// (`SC-BUN-050`).
//
// The move keeps what the notice promised: it binds the replacement whatever
// its sale, since moving a booking books nothing new (`SC-BUN-051`). It is
// claimed only while the booking is still on the version retired, so a second
// run, or the put-back below, never writes over it. The booking keeps its row,
// its period, its terms and its rhythm (`SC-BUN-080`). The move and the
// contract it writes are one: where the contract cannot be written, the booking
// goes back, and the next run makes both.
//
// A booking that has ended — or whose subscription has — is not moved, even
// where the run missed its date: the source of a contract hands no line for an
// ended booking, so a move would write a contract without it. The booking ran
// on the version retired until it ended, and the journal charges those periods
// at that version (`SC-BUN-050`).
//
// A booking whose replacement the plan of its date and the other add-ons that
// stay, each on the version it runs on then, hold whole is not moved: it ends at its date (`heldAtItsDate`), its end
// recorded and named in the contract the run writes, so nothing of it is
// charged from then and a period already charged from then is credited. The
// end and that contract are one, as the move and its contract are. Where it
// cannot be read whether the replacement is held, the booking stays on the
// version retired, and the next run asks again.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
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
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    endInsteadOfMoving,
    heldAtItsDate,
    unreadAtItsDateMessage,
} from './add-on-held-at-its-date.js';
import { chargeWhatItRanOn, putBookingBack } from './booking-move-guards.js';
import { bookingsOfVersion } from './bundle-bookings-of-version.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, wouldWriteAFirstContract } from './freeze-contract-after.js';
import { isNoneToSucceed } from '../subscription-contract/subscription-contract.service.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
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
import { partyRefusalOf, type PartyRefusal } from './party-refusal.js';

/** The name the run writes its audit entries under: `job:platform:add-on-retirement-moves`. */
const JOB = 'add-on-retirement-moves';

/**
 * Why a move was not made, as its audit entry and the log say it: also an
 * end at the date in its place that could not be written, or whether the
 * replacement is held that could not be read.
 */
type MoveFailure =
    PartyRefusal | 'no-contract' | 'contract-not-written' | 'add-on-not-ended' | 'held-not-read';

/**
 * Why a contract the run wrote is not written: `no-contract` where none is in
 * force for it to succeed (`SC-BUN-092`), which the freeze refuses in its write.
 */
type UnwrittenContract = Extract<MoveFailure, 'no-contract' | 'contract-not-written'>;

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
    ) {}

    /** Moves every booking whose add-on retirement has taken effect by `now`. */
    async moveDue(now: Date): Promise<RetirementMoveRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const due = await bundleRetirementNoticesDue(this.notices, now);
            const unread: UnreadPlans = new Map();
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
                    const outcome = await this.move(notice, booking, sub, now, unread);
                    if (outcome === 'moved') moved += 1;
                    if (outcome === 'failed') failed += 1;
                }
            }
            if (unread.size > 0) this.logger.error(unreadAtItsDateMessage(unread));
            return { moved, failed };
        });
    }

    /**
     * Moves `booking` of `tenantId` where the date it was told has come and no
     * run has moved it yet, by the path of the run, before a newer version is
     * taken for it: `sub` and `booking` as read for that. Answers whether the
     * booking no longer stands as read — moved or ended here, or by a run or a
     * request at the same moment —, so it has to be read again.
     *
     * The period from that date waits for the contract the move writes. Once
     * the booking is off the version retired no run moves it, and nothing
     * would charge that period any more. A trial is charged nothing, and waits
     * for the run.
     *
     * Never throws: a move that cannot be made is recorded as the run records
     * it, and what the tenant asked for goes on without it.
     */
    async makeDueMoveOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
    ): Promise<boolean> {
        if (sub.status === 'TRIAL' || !sub.id) return false;
        if (bookingOverBy(booking, cancellationLandsAt(sub), now)) return false;
        try {
            const due = toldBundleRetirementNotices(
                await this.notices.listForSubscription(sub.id),
            ).filter(
                (notice) =>
                    notice.subscriptionBundleId === booking.id &&
                    notice.retired.bundleVersionId === booking.bundleVersionId &&
                    new Date(notice.effectiveAt) <= now,
            );
            if (due.length === 0) return false;
            const unread: UnreadPlans = new Map();
            for (const notice of due) {
                const outcome = await this.move(notice, booking, sub, now, unread);
                if (outcome === 'moved' || outcome === 'ended') return true;
            }
            if (unread.size > 0) this.logger.error(unreadAtItsDateMessage(unread));
            const stands = await this.bookings.findById(booking.id);
            return stands !== null && stands.bundleVersionId !== booking.bundleVersionId;
        } catch (error) {
            this.logger.error(
                `The retirement move of booking ${booking.id} of tenant ${tenantId} could not be ` +
                    `made before the version they asked for, which goes on without it: ${String(error)}`,
            );
            return false;
        }
    }

    private async move(
        notice: BundleVersionRetiredNotice,
        booking: SubscriptionBundleRecord,
        readByTheRun: SubscriptionUsageRecord,
        now: Date,
        unread: UnreadPlans,
    ): Promise<'moved' | 'ended' | 'failed' | 'changed'> {
        const { tenantId } = notice;
        // Before the booking is moved or ended: either writes a contract, and
        // with none to succeed it would be one nobody concluded (`SC-BUN-092`).
        if (await wouldWriteAFirstContract(this.contractFreeze, tenantId, readByTheRun, now)) {
            return this.failed(notice, 'no-contract');
        }
        // Asked first, as every platform change asks it: a move written and a
        // contract that cannot name its party would leave the booking on one
        // version and its contract on the other.
        try {
            await this.contractFreeze?.assertPartyFor(
                tenantId,
                contractUnlessTrialOf(readByTheRun, now),
            );
        } catch (error) {
            const { reason, extra } = partyRefusalOf(error);
            return this.failed(notice, reason, extra);
        }
        const held = await this.heldAtTheDate(notice, booking, readByTheRun, unread);
        if (held === 'unread') return this.failed(notice, 'held-not-read', {}, { logged: false });
        if (held) return this.endAtTheDate(notice, booking, held, now);
        // `moveToVersion` is required where retiring is on. Nothing claimed:
        // the booking left the version between the read and the write, and the
        // next run decides afresh. Not conditional on its cancellation: one
        // cancelled meanwhile for a later day runs until then, and the version
        // it is on is retired.
        const moved = await this.bookings.moveToVersion!(
            booking.id,
            notice.retired.bundleVersionId,
            notice.replacement.bundleVersionId,
        );
        if (!moved) return 'changed';
        this.entitlements.invalidateTenant(tenantId);
        // The subscription as it stands now that the booking is claimed, not
        // as the run read it, possibly minutes before: a cancellation declared
        // since has ended the contract in force on its date, and the contract
        // the move writes has to end on the same one; a trial may have
        // converted since, and needs that contract now.
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (
            sub?.id !== notice.subscriptionId ||
            bookingOverBy(moved, cancellationLandsAt(sub), now)
        ) {
            // Over since the run read it: nothing is left to move, and the
            // next run finds it ended on the version retired.
            if (await this.putBack(notice)) return 'changed';
            return this.failed(notice, 'contract-not-written', { putBack: false });
        }
        // A trial commits to no period and is charged nothing; its contract is
        // frozen when it converts, from the bookings as they stand by then.
        const isTrial = sub.status === 'TRIAL';
        const unwritten = isTrial ? null : await this.writeContract(notice, sub, now);
        if (unwritten) {
            // Left half made, the booking would run on the replacement under a
            // contract naming the version retired, and every period from its
            // date would wait for a contract no run writes.
            return this.failed(notice, unwritten, { putBack: await this.putBack(notice) });
        }
        await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_MOVE');
        // In a trial too, which charges nothing: a contract that begins later
        // is written with the version moved to.
        await recordChargesAfter(this.charges, tenantId, 'an add-on retirement move', this.logger);
        return 'moved';
    }

    /**
     * Whether the plan of the booking's date and the other add-ons hold the
     * replacement whole (`heldAtItsDate`); null where the run is built without
     * what it takes to end a booking, and moves it.
     */
    private async heldAtTheDate(
        notice: BundleVersionRetiredNotice,
        booking: SubscriptionBundleRecord,
        subscription: SubscriptionUsageRecord,
        unread: UnreadPlans,
    ): Promise<CoveredAddOn | null | 'unread'> {
        if (!this.addOnEnds || !this.bundles) return null;
        return heldAtItsDate(
            {
                bookings: this.bookings,
                bundles: this.bundles,
                notices: this.notices,
                plans: this.plans,
                catalogs: this.catalogs,
                addOnsAhead: this.addOnsAhead,
                entitlements: this.entitlements,
            },
            {
                subscription,
                booking,
                to: notice.replacement.bundleVersionId,
                at: new Date(notice.effectiveAt),
            },
            unread,
        );
    }

    /**
     * Ends the booking at its date in place of the move, and writes the
     * contract that names the end. Where that contract cannot be written the
     * booking is put back, and the next run decides afresh; where it cannot
     * be put back either, it stays ended, its end recorded, and the journal
     * writes the contract that credits it.
     */
    private async endAtTheDate(
        notice: BundleVersionRetiredNotice,
        booking: SubscriptionBundleRecord,
        addOn: CoveredAddOn,
        now: Date,
    ): Promise<'ended' | 'failed' | 'changed'> {
        const { tenantId } = notice;
        // As the run reads it now, not minutes before: a cancellation declared
        // since ends the contract the end writes, and a trial may have
        // converted.
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (
            sub?.id !== notice.subscriptionId ||
            bookingOverBy(booking, cancellationLandsAt(sub), now)
        ) {
            return 'changed';
        }
        // A trial commits to no period and is charged nothing, so nothing is
        // credited; its contract is frozen when it converts.
        const isTrial = sub.status === 'TRIAL';
        const at = new Date(notice.effectiveAt);
        const ended = await endInsteadOfMoving(this.addOnEnds!, {
            tenantId,
            subscriptionId: notice.subscriptionId,
            addOn,
            at,
            by: {
                kind: 'add-on-retirement-move',
                toBundleVersionId: notice.replacement.bundleVersionId,
            },
            recorded: !isTrial,
        });
        if (ended === 'changed') return 'changed';
        if ('failed' in ended) {
            return this.failed(notice, 'add-on-not-ended', { error: String(ended.failed) });
        }
        this.entitlements.invalidateTenant(tenantId);
        const unwritten = isTrial ? null : await this.writeEndContract(notice, sub, now);
        if (unwritten) {
            await this.addOnEnds!.putBack(tenantId, ended);
            this.entitlements.invalidateTenant(tenantId);
            return this.failed(notice, unwritten, { ended: true });
        }
        this.logger.log(
            `Booking ${notice.subscriptionBundleId} of tenant ${tenantId} ended on ` +
                `${notice.effectiveAt} instead of moving to version ${notice.replacement.version} ` +
                `of ${notice.replacement.bundleKey}: ${addOn.coveredBy} includes every feature of it.`,
        );
        await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED', {
            coveredBy: addOn.coveredBy,
            endedAt: (ended[0]?.endedAt ?? at).toISOString(),
        });
        // In a trial too, for the contract that begins later.
        await recordChargesAfter(this.charges, tenantId, 'an add-on retirement end', this.logger);
        return 'ended';
    }

    /**
     * Freezes the contract of the booking's end at its date, which names the
     * end and no longer the booking; null once it is written, or why it was not.
     */
    private async writeEndContract(
        notice: BundleVersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<UnwrittenContract | null> {
        if (!this.contractFreeze) return null;
        try {
            await this.contractFreeze.freezeOnPlanChange(
                notice.tenantId,
                sub.planVersion.planId,
                // SAFETY: the usage port types the rhythm as a string, but the
                // column behind it is the `BillingCycle` enum in the canonical
                // schema, so the database holds it to the two values.
                sub.billingCycle as BillingCycle,
                now,
                cancellationLandsAt(sub),
                { endsAddOns: [notice.subscriptionBundleId], onlyAsSuccessor: true },
            );
            return null;
        } catch (error) {
            if (isNoneToSucceed(error)) return 'no-contract';
            this.logger.error(
                `The contract for the end of booking ${notice.subscriptionBundleId} at its date ` +
                    `could not be written (tenant ${notice.tenantId}): ${String(error)}`,
            );
            return 'contract-not-written';
        }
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

    /**
     * Moves the booking back onto the version retired, where the move cannot
     * stand; whether that was written. Where it was not, the booking is on the
     * replacement without its contract, the log says so, and the run goes on
     * with the next.
     */
    private putBack(notice: BundleVersionRetiredNotice): Promise<boolean> {
        return putBookingBack(this.bookings, this.entitlements, this.logger, {
            tenantId: notice.tenantId,
            subscriptionBundleId: notice.subscriptionBundleId,
            from: notice.retired.bundleVersionId,
            to: notice.replacement.bundleVersionId,
        });
    }

    /**
     * Freezes the move's contract, its add-on line marked with the retirement;
     * null once it is written, or why it was not.
     */
    private async writeContract(
        notice: BundleVersionRetiredNotice,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<UnwrittenContract | null> {
        if (!this.contractFreeze) return null;
        try {
            // The plan stays as it is: the usage port types the rhythm as a
            // string, and the column behind it holds the two values.
            await this.contractFreeze.freezeOnPlanChange(
                notice.tenantId,
                sub.planVersion.planId,
                sub.billingCycle as BillingCycle,
                now,
                sub.canceledEffectiveAt ?? sub.canceledAt ?? null,
                {
                    retirementId: notice.retirementId,
                    kind: 'move',
                    addOn: {
                        bundleVersionId: notice.replacement.bundleVersionId,
                        subscriptionBundleId: notice.subscriptionBundleId,
                    },
                    onlyAsSuccessor: true,
                },
            );
            return null;
        } catch (error) {
            if (isNoneToSucceed(error)) return 'no-contract';
            this.logger.error(
                `The contract for the move of booking ${notice.subscriptionBundleId} could not ` +
                    `be written (tenant ${notice.tenantId}): ${String(error)}`,
            );
            return 'contract-not-written';
        }
    }

    /**
     * Says that the move was not made and audits it once; `logged: false`
     * where the run says it once for all the bookings it concerns.
     */
    private async failed(
        notice: BundleVersionRetiredNotice,
        reason: MoveFailure,
        extra: Record<string, unknown> = {},
        { logged = true }: { readonly logged?: boolean } = {},
    ): Promise<'failed'> {
        // A booking that could not be put back is no longer on the version
        // retired, which is all a run reads.
        const next =
            extra.putBack === false
                ? 'It is on the replacement without its contract, and no run tries it again.'
                : 'The next run tries again while it is on the version retired.';
        if (logged) {
            this.logger.error(
                `Booking ${notice.subscriptionBundleId} of tenant ${notice.tenantId} could not be ` +
                    `moved to version ${notice.replacement.version} of ` +
                    `${notice.replacement.bundleKey}: ${reason}. ${next}`,
            );
        }
        const key = `${notice.subscriptionBundleId}:${notice.retirementId}:${reason}`;
        // Reserved before the write, so a run overlapping this one writes no
        // second entry, and released where the write fails, so the next run
        // tries it again.
        if (!this.auditedFailures.has(key)) {
            this.auditedFailures.add(key);
            const written = await this.auditMove(notice, 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED', {
                reason,
                ...extra,
            });
            if (!written) this.auditedFailures.delete(key);
        }
        return 'failed';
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
