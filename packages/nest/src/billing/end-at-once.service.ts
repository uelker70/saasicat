// Ending at once while a feature is withdrawn: the subscriber's other choice
// beside the reduction.
//
// A subscription the withdrawal reached may end at once, without notice, for
// as long as the feature is withdrawn and its plan — or its special terms —
// would grant it; a booking it reached may end alone, for as long as its
// version would. Whatever was declared before — a cancellation for the end of
// the term included — the end is the moment it is declared, and the unused
// rest of what was charged is credited to the account. Where the subscription
// ends, its tenant is told the day its data is deleted on before it confirms,
// and that day is recorded (`SC-CANC-021`) — where recording it fails, the end
// stands and is given its day when the run records it. Where a change of plan
// or the move of a retirement is due and not made yet, it is made before
// anything is ended, and the tenant is asked again: the credit they were shown
// was the old plan's. Everything here is decided by the server from what the
// subscription was told, never by what the request claims.

import { isDeepStrictEqual } from 'node:util';

import {
    ConflictException,
    HttpException,
    Inject,
    Injectable,
    Logger,
    Optional,
    ServiceUnavailableException,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    daysAround,
    endedAtOnceSubjectOf,
    installationZoneOf,
    isFeatureWithdrawnAt,
    withWithdrawalDays,
    type AnnouncedDeletion,
    type CalendarDay,
    type BundleRepository,
    type EndAtOncePreview,
    type EndedAtOnce,
    type EndedAtOnceNotice,
    type FeatureWithdrawalRepository,
    type PlanCatalogSettings,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionEndPort,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TenantFeatureWithdrawal,
    type TenantFeatureWithdrawalAsRead,
    type TenantSubscriptionWritePort,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { codedError } from '../errors/coded-error.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import {
    bookingCancellationOf,
    canBringForward,
    declaredEndOf,
    endBookingAt,
    putBookingBack,
    type BookingCancellation,
} from './end-a-booking.js';
import { FeatureWithdrawalService } from './feature-withdrawal.service.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import { lastMomentRunning } from './a-change-a-run-makes.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { rhythmTheChangeLandsIn } from './scheduled-change.js';
import {
    deletionDayDiffersFromShown,
    SubscriptionEndService,
    type DeletionOnConfirming,
} from './subscription-end.service.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
} from './tenant-billing.tokens.js';
import { withdrawalsToldIn, type ToldWithdrawal } from './withdrawals-told.js';

/** Who confirms an end at once, and what their page showed. */
export interface EndAtOnceConfirmation {
    /** Who confirmed, as the audit log tags an actor. */
    readonly by: string;
    /** The deletion day the page showed, where it showed one; checked, not trusted. */
    readonly expectedDeletesOn?: CalendarDay | null;
}

/** Everything the rights of one subscription are read from, read once. */
interface Situation {
    readonly subscription: SubscriptionUsageRecord & { readonly id: string };
    /** The withdrawals it was told of that count in its agreement. */
    readonly told: readonly ToldWithdrawal[];
    readonly bookings: readonly SubscriptionBundleRecord[];
    /** Whether the plan or the special terms grant a feature now, a `replaces` chain included. */
    readonly subscriptionGrants: (featureKey: string) => boolean;
    /** Whether a booking's version grants a feature now. */
    readonly bookingGrants: (booking: SubscriptionBundleRecord, featureKey: string) => boolean;
}

@Injectable()
export class EndAtOnceService {
    private readonly logger = new Logger(EndAtOnceService.name);

    constructor(
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly withdrawals: FeatureWithdrawalRepository,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_WRITE_PORT_TOKEN)
        private readonly writes: TenantSubscriptionWritePort,
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Inject(FeatureWithdrawalService)
        private readonly featureWithdrawals: FeatureWithdrawalService,
        // Optional: without bookings there is no booking to end.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository | null = null,
        // Optional: without contracts nothing is ended there.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        // Optional: without the journal nothing is credited.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // The zone the days of what the tenant is shown are read in; UTC where
        // the file names none, or where a test builds the service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Optional: where no end of a subscription is recorded, no deletion
        // day is told.
        @Optional()
        @Inject(SubscriptionEndService)
        private readonly subscriptionEnds: SubscriptionEndService | null = null,
        // Both optional: what says that the subscription ended before and was
        // concluded anew. Where neither is there, every withdrawal it was told
        // of counts.
        @Optional()
        @Inject(SubscriptionContractService)
        private readonly contracts: Pick<SubscriptionContractService, 'list'> | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_END_PORT_TOKEN)
        private readonly ends: Pick<SubscriptionEndPort, 'listEndsOfTenant'> | null = null,
        // Present where a run makes the changes subscribers schedule.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf'
        > | null = null,
        // Present where plan versions are retired: no contract is left to move
        // once the subscription ended at once, so a move that is due comes first.
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<
            RetirementMoveService,
            'makeDueMoveOf' | 'hasDueMoveOn'
        > | null = null,
        // Present where add-ons are sold and notices kept: makes what is due on them.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
    ) {}

    /** The installation's zone, which every day handed out here is read in. */
    private zone(): string {
        return installationZoneOf(this.settings);
    }

    /**
     * The withdrawals the tenant's subscription was told of that are not over,
     * less those announced before it was concluded anew after an end: what each
     * takes away and from when, what each line is reduced by and whether that
     * still holds, and what may end at once now — with the days of each
     * moment, in the installation's zone.
     */
    async withdrawalsOf(tenantId: string, now: Date): Promise<TenantFeatureWithdrawal[]> {
        const situation = await this.situationOf(tenantId, now);
        if (!situation) return [];
        return situation.told
            .filter(
                ({ withdrawal }) => withdrawal.liftedFrom === null || withdrawal.liftedFrom > now,
            )
            .map((told) => withWithdrawalDays(viewOf(told, situation, now), this.zone()));
    }

    /**
     * What ending the subscription — or the booking named — at once now would
     * credit, what it would still charge for the time before, and where the
     * subscription ends, the day its tenant's data is deleted on.
     */
    async preview(
        tenantId: string,
        withdrawalId: string,
        subscriptionBundleId: string | null,
        now: Date,
    ): Promise<EndAtOncePreview> {
        const situation = await this.situationOf(tenantId, now);
        const { told, booking } = this.assertMayEnd(
            situation,
            withdrawalId,
            subscriptionBundleId,
            now,
        );
        this.declaredEndToBringForward(situation!.subscription, booking);
        if (booking) await this.assertPartyWithout(tenantId, situation!.subscription, now);
        const deletion = await this.deletionOf(situation!.subscription, booking, now);
        return {
            endsAt: now.toISOString(),
            endsDays: daysAround(now, this.zone()),
            ...(await this.accountOf(tenantId, told, booking, now)),
            deletion: deletion?.days ?? null,
        };
    }

    /**
     * Ends the subscription — or the booking named — at once, at `now`: the
     * end is recorded as ending at once under the withdrawal before it is
     * written, so the account can credit the unused rest whatever fails after;
     * then the contract is ended, or written without the booking, the deletion
     * day its tenant was shown recorded where the subscription ended, the
     * account brought up to date, and the subscriber told. Nothing after the
     * end makes the request fail, save the contract without the booking: a
     * booking whose contract cannot be written is put back and the end refused
     * (`SC-BUN-067`). Otherwise the end has happened and cannot be repeated,
     * so a step that fails there is logged instead.
     *
     * Refused with nothing ended where a change of plan, the move of a
     * retirement or a step of an add-on was due and is made first, or where the
     * move, tried in vain, charged what came before its date: the credit shown
     * was reckoned before it.
     */
    async end(
        tenantId: string,
        withdrawalId: string,
        subscriptionBundleId: string | null,
        now: Date,
        confirmation: EndAtOnceConfirmation,
    ): Promise<EndedAtOnce> {
        const situation = await this.situationOf(tenantId, now);
        const { told, booking } = this.assertMayEnd(
            situation,
            withdrawalId,
            subscriptionBundleId,
            now,
        );
        const { subscription } = situation!;
        const isMoveDue = await this.dueMoves?.hasDueMoveOn(subscription, now);
        const shown = isMoveDue ? await this.accountOf(tenantId, told, booking, now) : null;
        if (await this.madeWhatWasDue(tenantId, subscription, booking, now)) {
            throw changedMeanwhile();
        }
        // Refused before anything is written.
        const declared = this.declaredEndToBringForward(subscription, booking);
        const deletion = await this.deletionOf(subscription, booking, now);
        if (deletionDayDiffersFromShown(confirmation.expectedDeletesOn, deletion?.days ?? null)) {
            throw changedMeanwhile({ deletion: deletion?.days ?? null });
        }
        if (booking) await this.assertPartyWithout(tenantId, subscription, now);
        const account = await this.accountOf(tenantId, told, booking, now);
        // A move tried in vain leaves the subscription as it is, but may have
        // charged what came before its date.
        if (shown && !isDeepStrictEqual(shown, account)) throw changedMeanwhile();
        const { content: notice, subject } = await this.recordEnd(
            told,
            subscription,
            booking,
            deletion?.days ?? null,
            now,
        );
        const at = now;
        if (booking) {
            const read = bookingCancellationOf(booking);
            if (!(await endBookingAt(this.bookings!, booking, declared, at))) {
                throw changedMeanwhile();
            }
            await this.freezeWithoutOrPutBack(tenantId, subscription, read, at);
        } else {
            await this.endSubscription(tenantId, declared, at);
            await this.endContract(tenantId, at);
        }
        this.entitlements.invalidateTenant(tenantId);
        const onRecord = await this.recordDeletion(
            deletion,
            tenantId,
            subscription.id,
            at,
            confirmation,
        );
        await this.recordCharges(tenantId, at);
        await this.tell(notice, subject);
        return {
            withdrawalId,
            subscriptionBundleId: booking?.id ?? null,
            endsAt: at.toISOString(),
            endsDays: daysAround(at, this.zone()),
            ...account,
            deletion: onRecord,
        };
    }

    // ── the rights ───────────────────────────────────────────────────────

    /**
     * Refuses an end the withdrawal does not open: one it did not reach, one
     * announced before the subscription was concluded anew, one while it does
     * not take the feature away, one of what has ended already, and one of a
     * subscription whose plan, or a booking whose version, no longer grants the
     * feature.
     */
    private assertMayEnd(
        situation: Situation | null,
        withdrawalId: string,
        subscriptionBundleId: string | null,
        now: Date,
    ): { told: ToldWithdrawal; booking: SubscriptionBundleRecord | null } {
        const told = situation?.told.find(({ withdrawal }) => withdrawal.id === withdrawalId);
        if (!situation || !told) throw doesNotReach();
        if (!isFeatureWithdrawnAt(told.withdrawal, now)) {
            throw new UnprocessableEntityException({
                code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_NOT_IN_EFFECT,
                message: `${told.withdrawal.featureKey} is not withdrawn now, so nothing can be ended at once because of it.`,
                params: { featureKey: told.withdrawal.featureKey },
            });
        }
        if (cancellationHasLanded(situation.subscription, now)) throw alreadyEnded();
        if (subscriptionBundleId === null) {
            if (!subscriptionEndable(told, situation)) throw doesNotReach();
            return { told, booking: null };
        }
        const reached = told.notice.lines.some(
            (line) => line.subscriptionBundleId === subscriptionBundleId,
        );
        const booking = situation.bookings.find((one) => one.id === subscriptionBundleId);
        if (!reached || !booking) throw doesNotReach();
        if (bookingEnded(booking, now)) throw alreadyEnded();
        if (!situation.bookingGrants(booking, told.withdrawal.featureKey)) throw doesNotReach();
        return { told, booking };
    }

    private async situationOf(tenantId: string, now: Date): Promise<Situation | null> {
        const subscription = await this.subscriptions.findForTenant(tenantId);
        if (!subscription?.id) return null;
        const { told } = await withdrawalsToldIn(
            {
                withdrawals: this.withdrawals,
                notices: this.notices,
                contracts: this.contracts,
                ends: this.ends,
            },
            { tenantId, id: subscription.id },
            { at: lastMomentRunning(subscription, now), isBeingWritten: false },
        );
        const bookings =
            told.length > 0 && this.bookings
                ? await this.bookings.listBySubscription(subscription.id)
                : [];
        const granted =
            told.length > 0
                ? ((
                      await this.entitlements.contractFeaturesFor(
                          tenantId,
                          [],
                          await this.catalogs.current(),
                      )
                  )?.features ?? new Set<string>())
                : new Set<string>();
        const versionFeatures = new Map<string, Set<string>>();
        for (const booking of bookings) {
            const version = await this.bundles?.findVersionById(booking.bundleVersionId);
            versionFeatures.set(
                booking.id,
                this.entitlements.withReplacements(new Set(version?.features ?? [])),
            );
        }
        return {
            subscription: { ...subscription, id: subscription.id },
            told,
            bookings,
            subscriptionGrants: (featureKey) => granted.has(featureKey),
            bookingGrants: (booking, featureKey) =>
                versionFeatures.get(booking.id)?.has(featureKey) ?? false,
        };
    }

    // ── the end ──────────────────────────────────────────────────────────

    /**
     * Whether what was due on `subscription` at `now` was made before the end
     * asked for: the change of plan, not where the subscription ends at the very
     * moment of it, which settles it, the move of a retirement, and the steps of
     * the add-ons. The end of an add-on alone settles no change, so the move does
     * not come ahead of one due before it, as in the run.
     */
    private async madeWhatWasDue(
        tenantId: string,
        subscription: Situation['subscription'],
        booking: SubscriptionBundleRecord | null,
        now: Date,
    ): Promise<boolean> {
        const endsAtItsDate =
            !booking && subscription.pendingEffectiveAt?.getTime() === now.getTime();
        const makers = {
            dueChanges: endsAtItsDate ? null : this.dueChanges,
            dueMoves: this.dueMoves,
            dueAddOnSteps: this.dueAddOnSteps,
        };
        return makesWhatWasDue(makers, tenantId, subscription, now, {
            aheadOfItsChange: !booking,
        });
    }

    /**
     * What ending the subscription at once at `now` tells its tenant of its
     * deletion: the days it was told when it cancelled for a later date, which
     * never move, or else the ones counted from `now`. Null for a booking,
     * which deletes nothing, and where no end of a subscription is recorded.
     */
    private async deletionOf(
        subscription: Situation['subscription'],
        booking: SubscriptionBundleRecord | null,
        now: Date,
    ): Promise<DeletionOnConfirming | null> {
        if (booking || !this.subscriptionEnds) return null;
        const announced = await this.subscriptionEnds.announcedFor(subscription.id);
        if (announced) return { days: announced, onRecord: true };
        const days = this.subscriptionEnds.deletionFor(subscription.id, now, now);
        return days && { days, onRecord: false };
    }

    /**
     * Records the days the tenant was shown where they are not on record yet,
     * by the request that ended the subscription, and answers what is on
     * record. Logged, not thrown: the end stands and an end at once has no
     * repeat, so a failure here answers null — nothing is on record — and the
     * run gives the end its day when it records it.
     */
    private async recordDeletion(
        deletion: DeletionOnConfirming | null,
        tenantId: string,
        subscriptionId: string,
        at: Date,
        { by }: EndAtOnceConfirmation,
    ): Promise<AnnouncedDeletion | null> {
        if (!deletion || deletion.onRecord || !this.subscriptionEnds) {
            return deletion?.days ?? null;
        }
        try {
            const recorded = await this.subscriptionEnds.announce(
                { tenantId, subscriptionId, by },
                at,
                deletion.days,
                at,
            );
            return recorded?.days ?? null;
        } catch (error) {
            this.logger.error(
                `Recording the deletion day after an end at once failed (tenant ${tenantId}); ` +
                    `the end stands and is given its day when the run records it: ${String(error)}`,
            );
            return null;
        }
    }

    /**
     * The end a cancellation declared for a later date names, which ending at
     * once brings forward — null where none is declared — or the refusal where
     * it cannot be brought forward here: the store has no `endNow`, or only
     * `canceledAt` carries the declared end, a shape no write produces any
     * more and one the guarded write, which compares `canceledEffectiveAt`,
     * can never match. Asked by the preview as by the end, so a credit is
     * shown only where the end it is shown for can happen.
     */
    private declaredEndToBringForward(
        subscription: Situation['subscription'],
        booking: SubscriptionBundleRecord | null,
    ): Date | null {
        const declared = booking ? declaredEndOf(booking) : cancellationLandsAt(subscription);
        if (!declared) return null;
        const canBring = booking
            ? this.bookings !== null && canBringForward(this.bookings, booking)
            : typeof this.writes.endNow === 'function' && subscription.canceledEffectiveAt !== null;
        if (canBring) return declared;
        // `date` is the day the cancellation lands, as the refusal has always
        // named it; `lastDay` the last day it still runs.
        const { until: lastDay, from: date } = daysAround(declared, this.zone());
        throw new UnprocessableEntityException({
            code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED,
            message:
                'Your cancellation is recorded and cannot be brought forward here: it runs ' +
                `until ${lastDay}, and until then the reduction applies.`,
            params: { date, lastDay },
            dayParams: ['date', 'lastDay'],
        });
    }

    /**
     * Records that it ends at `now`, before anything is ended: the account
     * credits from this record, so it must exist wherever the end does. An
     * attempt that fails below leaves its record behind; nothing sends,
     * counts or credits a record whose end did not happen, and a later
     * attempt records its own moment. It names the days of `deletion`, so the
     * subscriber's message can say them.
     */
    private async recordEnd(
        { notice, withdrawal }: ToldWithdrawal,
        subscription: Situation['subscription'],
        booking: SubscriptionBundleRecord | null,
        deletion: AnnouncedDeletion | null,
        now: Date,
    ): Promise<{ content: EndedAtOnceNotice; subject: string }> {
        const content: EndedAtOnceNotice = {
            kind: 'ended-at-once',
            tenantId: notice.tenantId,
            subscriptionId: subscription.id,
            subscriptionBundleId: booking?.id ?? null,
            withdrawalId: withdrawal.id,
            featureKey: withdrawal.featureKey,
            featureLabel: notice.featureLabel,
            endedAt: now.toISOString(),
            deletion,
        };
        const subject = endedAtOnceSubjectOf(booking?.id ?? subscription.id, now);
        await this.notices.record(
            [
                {
                    tenantId: notice.tenantId,
                    subscriptionId: subscription.id,
                    kind: 'ended-at-once',
                    subject,
                    content,
                },
            ],
            now,
        );
        return { content, subject };
    }

    private async endSubscription(
        tenantId: string,
        declared: Date | null,
        at: Date,
    ): Promise<void> {
        if (declared) {
            const ended = await this.writes.endNow!(tenantId, {
                at,
                expectedCanceledEffectiveAt: declared,
            });
            if (!ended.ended && ended.canceledEffectiveAt?.getTime() !== at.getTime()) {
                throw changedMeanwhile();
            }
            return;
        }
        const result = await this.writes.cancelSubscription(tenantId, {
            canceledAt: at,
            effectiveAt: at,
            terminateNow: true,
        });
        if (result.alreadyCanceled && result.canceledEffectiveAt?.getTime() !== at.getTime()) {
            throw changedMeanwhile();
        }
    }

    /**
     * Refuses ending the booking where the party of the contract without it
     * would be refused — no subscriber, or no tax treatment for them over that
     * contract's first period — while nothing has moved (`SC-BUN-067`). Only
     * what holds without the add-on is asked here: composed now, the contract
     * would still price the booking to be ended, and an add-on the source can
     * no longer price would refuse its own end. The contract is composed once
     * the booking has ended (`freezeWithoutOrPutBack`). In a trial, which
     * commits to no period, the subscriber alone.
     */
    private async assertPartyWithout(
        tenantId: string,
        subscription: Situation['subscription'],
        now: Date,
    ): Promise<void> {
        await this.contractFreeze?.assertPartyFor(
            tenantId,
            contractUnlessTrialOf(subscription, now),
        );
    }

    /**
     * Writes the contract without the booking ended at `at`, or puts the
     * booking back as it was read and refuses the end: with the contract's own
     * refusal where it gave one, with `FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN`
     * where the store failed (`SC-BUN-067`). Composed only now, the contract
     * prices the add-ons still running and no longer the one ended. Left ended
     * under the contract that names it, the booking would go on granting its
     * features, since the entitlements read that contract first. Where it
     * cannot be put back, the end stands — it has happened and has no repeat —
     * and the log names the booking without its contract.
     */
    private async freezeWithoutOrPutBack(
        tenantId: string,
        subscription: Situation['subscription'],
        read: BookingCancellation,
        at: Date,
    ): Promise<void> {
        if (!this.contractFreeze) return;
        const { cycle, endsAt } = intendedContractOf(subscription, at);
        try {
            await this.contractFreeze.freezeOnPlanChange(
                tenantId,
                subscription.plan,
                cycle,
                at,
                endsAt,
            );
        } catch (error) {
            if (await this.putBack(tenantId, read, at, error)) throw endRefusedFor(error);
        }
    }

    /**
     * Puts the booking ended at `at` back on the cancellation it was read
     * with; whether that was written. Either way the entitlements read it
     * again, and the log says which.
     */
    private async putBack(
        tenantId: string,
        read: BookingCancellation,
        at: Date,
        error: unknown,
    ): Promise<boolean> {
        const { subscriptionBundleId } = read;
        const why = await putBookingBack(this.bookings, read, at);
        this.entitlements.invalidateTenant(tenantId);
        if (why === true) {
            this.logger.error(
                `The contract without booking ${subscriptionBundleId} of tenant ${tenantId}, ` +
                    'ended at once, could not be written, and the booking was put back: ' +
                    String(error),
            );
            return true;
        }
        this.logger.error(
            `Booking ${subscriptionBundleId} of tenant ${tenantId} ended at once without its ` +
                `contract, and could not be put back (${why}): ${String(error)}`,
        );
        return false;
    }

    /** The contract ends when the subscription does; logged, not thrown: the end is recorded. */
    private async endContract(tenantId: string, at: Date): Promise<void> {
        if (!this.contractFreeze) return;
        try {
            await this.contractFreeze.endOnCancellation(tenantId, at);
        } catch (error) {
            this.logger.error(
                `Ending the contract after an end at once failed (tenant ${tenantId}): ${String(error)}`,
            );
        }
    }

    /** Writes the credit; logged, not thrown: the journal finds it again on its next call. */
    private async recordCharges(tenantId: string, at: Date): Promise<void> {
        if (!this.charges) return;
        try {
            await this.charges.recordDueCharges(tenantId, at);
        } catch (error) {
            this.logger.error(
                `Bringing the account up to date after an end at once failed (tenant ${tenantId}): ` +
                    String(error),
            );
        }
    }

    /** Tells the subscriber; a notice that cannot be sent now is sent by the next run. */
    private async tell(notice: EndedAtOnceNotice, subject: string): Promise<void> {
        try {
            await this.featureWithdrawals.tell(notice, subject);
        } catch (error) {
            this.logger.error(
                `The notice of an end at once could not be sent now; the next run tries again: ${String(error)}`,
            );
        }
    }

    /** What ending the subscription, or `booking`, at `at` credits and still charges. */
    private async accountOf(
        tenantId: string,
        { notice }: ToldWithdrawal,
        booking: SubscriptionBundleRecord | null,
        at: Date,
    ): Promise<Pick<EndAtOncePreview, 'creditNet' | 'currency' | 'openPeriods'>> {
        if (!this.charges) return { creditNet: 0, currency: null, openPeriods: null };
        const line = notice.lines.find(
            (one) => booking !== null && one.subscriptionBundleId === booking.id,
        );
        const addOn = booking && {
            subscriptionBundleId: booking.id,
            bundleName: line?.label ?? booking.bundleVersionId,
        };
        const account = await this.charges.accountOfAnEndAtOnce(tenantId, addOn, at);
        return { ...account, openPeriods: openPeriodsWithDays(account.openPeriods, this.zone()) };
    }
}

/** What the tenant sees of one withdrawal its subscription was told of, before its days are named. */
function viewOf(
    { notice, withdrawal }: ToldWithdrawal,
    situation: Situation,
    now: Date,
): TenantFeatureWithdrawalAsRead {
    const inEffect = isFeatureWithdrawnAt(withdrawal, now);
    const { subscription } = situation;
    const running = !cancellationHasLanded(subscription, now);
    const lines = notice.lines.map((line) => {
        if (line.subscriptionBundleId === null) {
            const reduced =
                running &&
                subscription.plan === line.key &&
                subscription.billingCycle === line.billingCycle &&
                situation.subscriptionGrants(withdrawal.featureKey);
            // A line the scheduled change brings: not ended, not begun.
            const scheduled =
                !reduced &&
                running &&
                subscription.pendingPlan === line.key &&
                rhythmTheChangeLandsIn(subscription) === line.billingCycle;
            return {
                ...line,
                reduced,
                fromChange: ahead(scheduled, subscription.pendingEffectiveAt, now),
            };
        }
        const booking = situation.bookings.find((one) => one.id === line.subscriptionBundleId);
        const runs = running && booking !== undefined && !bookingEnded(booking, now);
        const reduced =
            runs &&
            (booking.billingCycle ?? subscription.billingCycle) === line.billingCycle &&
            situation.bookingGrants(booking, withdrawal.featureKey);
        // Reached through the version a scheduled move brings it to.
        const moving = !reduced && runs && booking.pendingBundleVersionId !== null;
        return {
            ...line,
            reduced,
            fromChange: ahead(moving, booking?.pendingVersionEffectiveAt ?? null, now),
        };
    });
    const endableBookings = notice.lines.flatMap((line) => {
        const booking = situation.bookings.find((one) => one.id === line.subscriptionBundleId);
        return inEffect &&
            running &&
            booking &&
            !bookingEnded(booking, now) &&
            situation.bookingGrants(booking, withdrawal.featureKey)
            ? [booking.id]
            : [];
    });
    return {
        withdrawalId: withdrawal.id,
        featureKey: withdrawal.featureKey,
        featureLabel: notice.featureLabel,
        reason: withdrawal.reason,
        effectiveFrom: withdrawal.effectiveFrom.toISOString(),
        liftedFrom: withdrawal.liftedFrom?.toISOString() ?? null,
        inEffect,
        lines,
        specialTerms: notice.specialTerms,
        endable: {
            subscription:
                inEffect && running && subscriptionEndable({ notice, withdrawal }, situation),
            subscriptionBundleIds: endableBookings,
        },
    };
}

/** `at` as ISO 8601 where `applies` and it lies ahead of `now`; null otherwise. */
function ahead(applies: boolean, at: Date | null, now: Date): string | null {
    return applies && at !== null && at > now ? at.toISOString() : null;
}

/**
 * Whether the subscription may end at once under the withdrawal it was told
 * of: it was reached through its plan or its special terms, and its plan or
 * special terms still grant the feature. A change to a plan without it ends
 * the right with the feature it was about.
 */
function subscriptionEndable(
    { notice, withdrawal }: ToldWithdrawal,
    situation: Situation,
): boolean {
    const reachedThroughThePlan =
        notice.specialTerms || notice.lines.some((line) => line.subscriptionBundleId === null);
    return reachedThroughThePlan && situation.subscriptionGrants(withdrawal.featureKey);
}

function bookingEnded(booking: SubscriptionBundleRecord, now: Date): boolean {
    return booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= now;
}

function doesNotReach(): UnprocessableEntityException {
    return new UnprocessableEntityException({
        code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_DOES_NOT_REACH,
        message: 'This withdrawal does not reach your subscription, or no longer this booking.',
        params: {},
    });
}

/**
 * The refusal of an end whose booking was put back: the contract's own where
 * it gave one, otherwise that the store could not write it.
 */
function endRefusedFor(error: unknown): HttpException {
    if (error instanceof HttpException) return error;
    return new ServiceUnavailableException(
        codedError(BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN, {}),
    );
}

function alreadyEnded(): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_ALREADY_ENDED,
        message: 'This has ended already.',
        params: {},
    });
}

/**
 * The cancellation moved between the read and the write, or the deletion day
 * the page showed is not the one ending at once would tell; nothing was ended.
 * Ask again — with `deletion`, the days that apply now, where they are what
 * moved.
 */
function changedMeanwhile(now: { deletion?: AnnouncedDeletion | null } = {}): ConflictException {
    return new ConflictException({
        ...codedError(BILLING_ERROR_CODES.CANCELLATION_TERMS_CHANGED, {}),
        ...now,
    });
}
