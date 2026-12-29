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
//
// The record the account credits from and the end are decided before the lock
// on the subscription and written under it, on one transaction, or not at all:
// a change of plan or a booking in between would have the account credit
// another amount than the one confirmed.
//
// An add-on ends with its contract as well (`SC-BUN-117`): left ended under a
// contract that names it, it would go on granting its features, since the
// entitlements read that contract first. A subscription that ended grants
// nothing whatever its contract says, so its end does not wait for the
// contract (`SC-CANC-019`): one the store fails to end is ended by the run that
// records the end (`SC-CANC-046`).

import { isDeepStrictEqual } from 'node:util';

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    Optional,
    ServiceUnavailableException,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    CONTRACT_ERROR_CODES,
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
    type TransactionContext,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { codedError } from '../errors/coded-error.js';
import { refusesWith } from '../errors/refuses-with.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { BookingLock, StandingMoved, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { openPeriodsWithDays } from './charges/open-periods.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { ContractAheadService, type ContractAhead } from './contract-ahead.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type ContractFreezePort,
    type ContractOfAChange,
} from './contract-freeze.tokens.js';
import {
    askedOfItsContract,
    composeTheContract,
    ContractNotWritten,
    RefusedByItsContract,
    writeTheContract,
    writeWithItsContract,
} from './contract-of-a-change.js';
import { canBringForward, declaredEndOf, endBookingAt } from './end-a-booking.js';
import { FeatureWithdrawalService } from './feature-withdrawal.service.js';
import { addOnsEndInAContract, intendedContractOf } from './freeze-contract-after.js';
import { lastMomentRunning } from './a-change-a-run-makes.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { dueChangeOf, rhythmTheChangeLandsIn } from './scheduled-change.js';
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

/** What ending something at once credits and still charges, as it is shown and answered. */
type AccountOfTheEnd = Pick<
    EndAtOncePreview,
    'creditNet' | 'currency' | 'openPeriods' | 'stepStillDue'
>;

/** What was asked to end at once: under which withdrawal, and the subscription or one of its bookings. */
interface EndAsked {
    readonly withdrawalId: string;
    /** Null for the subscription. */
    readonly subscriptionBundleId: string | null;
    /**
     * The account as it stood before a step of the plan that was due was tried;
     * null where none was. One tried in vain leaves the subscription as it is, but
     * may have charged what came before its date.
     */
    readonly shown?: AccountOfTheEnd | null;
}

/** The record of an end: what the subscriber is told, and the subject it is kept under. */
interface EndRecorded {
    readonly notice: EndedAtOnceNotice;
    readonly subject: string;
}

/** An end that was written: what the subscriber is told and answered. */
interface EndWritten extends EndRecorded {
    readonly account: AccountOfTheEnd;
}

/** What any end at once is decided on before the lock. */
interface EndDecided {
    readonly told: ToldWithdrawal;
    readonly subscription: Situation['subscription'];
    /** The end a cancellation declared for later names, which this one brings forward. */
    readonly declared: Date | null;
    readonly account: AccountOfTheEnd;
}

/** The end of the subscription decided before the lock, and what its tenant is told of its deletion. */
interface SubscriptionEndDecided extends EndDecided {
    /** Null where no end of a subscription is recorded. */
    readonly deletion: DeletionOnConfirming | null;
}

/**
 * The end of a booking decided before the lock, and what it ends in: a contract
 * of its own without the booking, one concluded that has not begun and follows
 * it, or neither — in a trial with no contract, and where the installation
 * keeps none.
 */
interface BookingEndDecided extends EndDecided {
    readonly booking: SubscriptionBundleRecord;
    readonly ahead: ContractAhead | null;
    readonly contract: ContractOfAChange | null;
}

/**
 * What an end is refused with where something it was decided from moved: as the
 * lock compares it, or, for a contract that has not begun, as it is written
 * again without a booking.
 */
const MOVED_MEANWHILE = [
    SUBSCRIPTION_CHANGED.code,
    CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED,
];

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
        // Present where contracts are frozen: a contract concluded ahead of its
        // start is written again without the booking.
        @Optional()
        @Inject(ContractAheadService)
        private readonly contractsAhead: Pick<
            ContractAheadService,
            'ahead' | 'follow'
        > | null = null,
        // The lock an end is written under; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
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
     * subscription ends, the day its tenant's data is deleted on. A booking
     * whose end its contract would refuse is refused here with the same answer.
     */
    async preview(
        tenantId: string,
        withdrawalId: string,
        subscriptionBundleId: string | null,
        now: Date,
    ): Promise<EndAtOncePreview> {
        const asked = { withdrawalId, subscriptionBundleId };
        const { account, deletion } =
            subscriptionBundleId === null
                ? await this.previewOfTheSubscription(tenantId, asked, now)
                : { ...(await this.previewOfABooking(tenantId, asked, now)), deletion: null };
        return {
            endsAt: now.toISOString(),
            endsDays: daysAround(now, this.zone()),
            ...account,
            deletion,
        };
    }

    /**
     * Ends the subscription — or the booking named — at once, at `now`: a
     * booking with its contract (`endTheBooking`), the subscription before its
     * contract (`endTheSubscription`). Then the account is brought up to date
     * and the subscriber told. The end stands by then and cannot be repeated, so
     * either of these that fails is logged instead: the journal and the run find
     * it again.
     *
     * Refused with nothing ended where a change of plan, the move of a
     * retirement or a step of an add-on was due and is made first, or where one of
     * them, tried in vain, charged what came before its date: what was shown was
     * reckoned before it.
     */
    async end(
        tenantId: string,
        withdrawalId: string,
        subscriptionBundleId: string | null,
        now: Date,
        confirmation: EndAtOnceConfirmation,
    ): Promise<EndedAtOnce> {
        // Asked before anything due is made, and again once it was: a request
        // nothing opens makes no change.
        const { told, booking, subscription } = this.assertMayEnd(
            await this.situationOf(tenantId, now),
            withdrawalId,
            subscriptionBundleId,
            now,
        );
        const shown = (await this.isAStepOfThePlanDueOn(subscription, now))
            ? await this.accountOf(tenantId, told, booking, now)
            : null;
        if (await this.madeWhatWasDue(tenantId, subscription, booking, now)) {
            throw changedMeanwhile();
        }
        const asked = { withdrawalId, subscriptionBundleId, shown };
        const { account, notice, subject, deletion } = booking
            ? { ...(await this.endTheBooking(tenantId, asked, now)), deletion: null }
            : await this.endTheSubscription(tenantId, asked, now, confirmation);
        await this.recordCharges(tenantId, now);
        await this.tell(notice, subject);
        return {
            withdrawalId,
            subscriptionBundleId,
            endsAt: now.toISOString(),
            endsDays: daysAround(now, this.zone()),
            ...account,
            deletion,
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
    ): {
        told: ToldWithdrawal;
        subscription: Situation['subscription'];
        booking: SubscriptionBundleRecord | null;
    } {
        const told = situation?.told.find(({ withdrawal }) => withdrawal.id === withdrawalId);
        if (!situation || !told) throw doesNotReach();
        if (!isFeatureWithdrawnAt(told.withdrawal, now)) {
            throw new UnprocessableEntityException({
                code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_NOT_IN_EFFECT,
                message: `${told.withdrawal.featureKey} is not withdrawn now, so nothing can be ended at once because of it.`,
                params: { featureKey: told.withdrawal.featureKey },
            });
        }
        const { subscription } = situation;
        if (cancellationHasLanded(subscription, now)) throw alreadyEnded();
        if (subscriptionBundleId === null) {
            if (!subscriptionEndable(told, situation)) throw doesNotReach();
            return { told, subscription, booking: null };
        }
        const reached = told.notice.lines.some(
            (line) => line.subscriptionBundleId === subscriptionBundleId,
        );
        const booking = situation.bookings.find((one) => one.id === subscriptionBundleId);
        if (!reached || !booking) throw doesNotReach();
        if (bookingEnded(booking, now)) throw alreadyEnded();
        if (!situation.bookingGrants(booking, told.withdrawal.featureKey)) throw doesNotReach();
        return { told, subscription, booking };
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

    // ── the end of a booking ─────────────────────────────────────────────

    /**
     * Ends a booking at `now` with its contract, decided before the lock on the
     * subscription and written under it while the subscription, the add-ons
     * running and the contracts are as the decision read them; otherwise
     * refused with nothing written. A contract that refuses the end is answered
     * with its own reason, and a store that failed as
     * `FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN` (`writeWithItsContract`).
     */
    private async endTheBooking(tenantId: string, asked: EndAsked, now: Date): Promise<EndWritten> {
        const { decided, written } = await askingAgainWhereItMoved(
            writeWithItsContract(
                {
                    lock: this.lock,
                    logger: this.logger,
                    what: 'the end at once of an add-on',
                    notWritten: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN,
                },
                tenantId,
                now,
                () => this.decideTheEndOfABooking(tenantId, asked, now),
                (decision, tx) => this.writeTheEndOfABooking(decision, now, tx),
            ),
        );
        return { account: decided.account, ...written };
    }

    /**
     * Decides the end of the booking `asked` names, at `now` and before the
     * lock, or throws its refusal. Everything is read here again: what was due
     * has been made since the request came in.
     */
    private async decideTheEndOfABooking(
        tenantId: string,
        { withdrawalId, subscriptionBundleId, shown }: EndAsked,
        now: Date,
    ): Promise<BookingEndDecided> {
        const { told, subscription, booking } = this.assertMayEnd(
            await this.situationOf(tenantId, now),
            withdrawalId,
            subscriptionBundleId,
            now,
        );
        if (!booking) throw doesNotReach();
        const declared = this.declaredEndToBringForward(subscription, booking);
        const account = await this.accountOf(tenantId, told, booking, now);
        if (shown && !isDeepStrictEqual(shown, account)) throw changedMeanwhile();
        const without = await askedOfItsContract(() =>
            this.contractWithout(booking, tenantId, subscription, now),
        );
        return { told, subscription, booking, declared, account, ...without };
    }

    /**
     * The contract without `booking`, composed and not written: one that has not
     * begun, with everything that could refuse its successor asked, or the
     * successor of the one in force at `now`.
     */
    private async contractWithout(
        booking: SubscriptionBundleRecord,
        tenantId: string,
        subscription: Situation['subscription'],
        now: Date,
    ): Promise<Pick<BookingEndDecided, 'ahead' | 'contract'>> {
        // One that has not begun is written again without the booking and asks
        // for its party as it is read; none is in force beside it to succeed.
        const ahead = (await this.contractsAhead?.ahead(tenantId, now)) ?? null;
        if (ahead) return { ahead, contract: null };
        const isInAContract = await addOnsEndInAContract(
            this.contractFreeze,
            tenantId,
            subscription,
            now,
        );
        const contract = await composeTheContract(
            this.contractFreeze,
            tenantId,
            {
                plan: subscription.planVersion.planId,
                // The version bound stays: only the add-on ends.
                planVersionId: null,
                boundAt: now,
                addOnsEnding: [],
                addOnsEndAt: now,
                addOnsLeftOut: [booking.id],
                addOnMoved: null,
                terms: null,
                onlyAsSuccessor: false,
            },
            isInAContract ? intendedContractOf(subscription, now) : null,
        );
        return { ahead, contract };
    }

    /**
     * Writes on the lock's transaction that the booking ended at once, its end,
     * and the contract without it. An end that claims nothing is refused as
     * changed, and rolls back with the rest.
     */
    private async writeTheEndOfABooking(
        { told, subscription, booking, declared, ahead, contract }: BookingEndDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<EndRecorded> {
        const recorded = await this.recordEnd(told, subscription, booking, null, now, tx);
        // Without a booking store there is no booking to decide for.
        if (!(await endBookingAt(this.bookings!, booking, declared, now, { tx }))) {
            throw new StandingMoved();
        }
        if (ahead) await this.contractsAhead?.follow(ahead, subscription.id, tx);
        else await writeTheContract(this.contractFreeze, contract, tx);
        return recorded;
    }

    /** What ending the booking `asked` names would do to the account, decided as the end decides it. */
    private async previewOfABooking(
        tenantId: string,
        asked: EndAsked,
        now: Date,
    ): Promise<Pick<BookingEndDecided, 'account'>> {
        try {
            return await this.decideTheEndOfABooking(tenantId, asked, now);
        } catch (error) {
            if (error instanceof RefusedByItsContract) throw error.refusal;
            if (!(error instanceof ContractNotWritten)) throw error;
            this.logger.error(
                `The contract without an add-on of tenant ${tenantId}, shown before it ends at ` +
                    `once, could not be composed: ${String(error.error)}`,
            );
            throw new ServiceUnavailableException(
                codedError(BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN, {}),
            );
        }
    }

    // ── the end of the subscription ──────────────────────────────────────

    /** What ending the subscription would do to the account, and the days its tenant's data is deleted on. */
    private async previewOfTheSubscription(
        tenantId: string,
        asked: EndAsked,
        now: Date,
    ): Promise<{ account: AccountOfTheEnd; deletion: AnnouncedDeletion | null }> {
        const { account, deletion } = await this.decideTheEndOfTheSubscription(
            tenantId,
            asked,
            now,
        );
        return { account, deletion: deletion?.days ?? null };
    }

    /**
     * Ends the subscription at `now` with the record its rest is credited from,
     * decided before the lock on it and written under it while the subscription,
     * its add-ons and its contracts are as the decision read them; otherwise
     * refused with nothing written. A store that fails there is thrown as it
     * failed, with nothing written either. Then the contract is ended and the
     * deletion day its tenant was shown recorded. The end cannot be repeated, so
     * one of these that fails is logged: the run that records the end ends the
     * contract, and gives the end its day.
     */
    private async endTheSubscription(
        tenantId: string,
        asked: EndAsked,
        now: Date,
        confirmation: EndAtOnceConfirmation,
    ): Promise<EndWritten & { readonly deletion: AnnouncedDeletion | null }> {
        const { decided, written } = await askingAgainWhereItMoved(
            this.lock.writeAsDecided(
                tenantId,
                now,
                () =>
                    this.decideTheEndOfTheSubscription(
                        tenantId,
                        asked,
                        now,
                        confirmation.expectedDeletesOn,
                    ),
                (decision, tx) => this.writeTheEndOfTheSubscription(tenantId, decision, now, tx),
            ),
        );
        await this.endContract(tenantId, now);
        const deletion = await this.recordDeletion(
            decided.deletion,
            tenantId,
            decided.subscription.id,
            now,
            confirmation,
        );
        return { account: decided.account, ...written, deletion };
    }

    /**
     * Decides the end of the subscription at `now`, before the lock, or throws
     * its refusal: the withdrawal does not open it, or its deletion day is not
     * the one the page showed, `shownDeletesOn`.
     */
    private async decideTheEndOfTheSubscription(
        tenantId: string,
        { withdrawalId, shown }: EndAsked,
        now: Date,
        shownDeletesOn?: CalendarDay | null,
    ): Promise<SubscriptionEndDecided> {
        const { told, subscription } = this.assertMayEnd(
            await this.situationOf(tenantId, now),
            withdrawalId,
            null,
            now,
        );
        const declared = this.declaredEndToBringForward(subscription, null);
        const deletion = await this.deletionOf(subscription, now);
        const days = deletion?.days ?? null;
        if (deletionDayDiffersFromShown(shownDeletesOn, days)) {
            throw changedMeanwhile({ deletion: days });
        }
        const account = await this.accountOf(tenantId, told, null, now);
        if (shown && !isDeepStrictEqual(shown, account)) throw changedMeanwhile();
        return { told, subscription, declared, account, deletion };
    }

    /**
     * Writes on the lock's transaction that the subscription ended at once, and
     * its end. One that claims nothing is refused as changed, and takes the
     * record back with it.
     */
    private async writeTheEndOfTheSubscription(
        tenantId: string,
        { told, subscription, declared, deletion }: SubscriptionEndDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<EndRecorded> {
        const days = deletion?.days ?? null;
        const recorded = await this.recordEnd(told, subscription, null, days, now, tx);
        if (!(await this.endsTheSubscription(tenantId, declared, now, tx))) {
            throw new StandingMoved();
        }
        return recorded;
    }

    /** Whether a change of plan or the move of a retirement is due on `subscription` at `now`. */
    private async isAStepOfThePlanDueOn(
        subscription: Situation['subscription'],
        now: Date,
    ): Promise<boolean> {
        if (this.dueChanges && dueChangeOf(subscription, now, this.zone()) !== null) return true;
        return (await this.dueMoves?.hasDueMoveOn(subscription, now)) ?? false;
    }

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
            dueContracts: this.contractFreeze,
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
     * never move, or else the ones counted from `now`. Null where no end of a
     * subscription is recorded.
     */
    private async deletionOf(
        subscription: Situation['subscription'],
        now: Date,
    ): Promise<DeletionOnConfirming | null> {
        if (!this.subscriptionEnds) return null;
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
     * Records on `tx`, the transaction its end is written on, that it ends at
     * `now`: the account credits from this record, so neither stands without
     * the other. It names the days of `deletion`, so the subscriber's message
     * can say them.
     */
    private async recordEnd(
        { notice, withdrawal }: ToldWithdrawal,
        subscription: Situation['subscription'],
        booking: SubscriptionBundleRecord | null,
        deletion: AnnouncedDeletion | null,
        now: Date,
        tx: TransactionContext,
    ): Promise<EndRecorded> {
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
            tx,
        );
        return { notice: content, subject };
    }

    /**
     * Writes on `tx` that the subscription ends at `at`, bringing forward the end
     * `declared` where a cancellation names one. False where the store found its
     * cancellation another than that.
     */
    private async endsTheSubscription(
        tenantId: string,
        declared: Date | null,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        if (declared) {
            // `declaredEndToBringForward` refuses a store without it.
            const { ended } = await this.writes.endNow!(
                tenantId,
                { at, expectedCanceledEffectiveAt: declared },
                tx,
            );
            return ended;
        }
        const { alreadyCanceled } = await this.writes.cancelSubscription(
            tenantId,
            { canceledAt: at, effectiveAt: at, terminateNow: true },
            tx,
        );
        return !alreadyCanceled;
    }

    /**
     * The contract ends when the subscription does. Logged, not thrown: the end
     * stands, and the run that records it ends the contract (`SC-CANC-046`).
     */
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
    ): Promise<AccountOfTheEnd> {
        if (!this.charges) {
            return { creditNet: 0, currency: null, openPeriods: null, stepStillDue: null };
        }
        const line = notice.lines.find(
            (one) => booking !== null && one.subscriptionBundleId === booking.id,
        );
        const addOn = booking && {
            subscriptionBundleId: booking.id,
            bundleName: line?.label ?? booking.bundleVersionId,
        };
        const { openPeriods, stepDueSince, ...credit } = await this.charges.accountOfAnEndAtOnce(
            tenantId,
            addOn,
            at,
        );
        return {
            ...credit,
            openPeriods: openPeriodsWithDays(openPeriods, this.zone()),
            stepStillDue: stepDueSince && {
                since: stepDueSince.toISOString(),
                sinceDays: daysAround(stepDueSince, this.zone()),
            },
        };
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

function alreadyEnded(): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.FEATURE_WITHDRAWAL_ALREADY_ENDED,
        message: 'This has ended already.',
        params: {},
    });
}

/**
 * What `ending` answers. Where something the end was decided from moved, nothing
 * of it is written and the page is to ask again (`changedMeanwhile`).
 */
async function askingAgainWhereItMoved<T>(ending: Promise<T>): Promise<T> {
    try {
        return await ending;
    } catch (error) {
        if (!MOVED_MEANWHILE.some((code) => refusesWith(error, code))) throw error;
        throw changedMeanwhile();
    }
}

/**
 * What the end was decided from moved between the read and the write, or the
 * deletion day the page showed is not the one ending at once would tell;
 * nothing was ended. Ask again — with `deletion`, the days that apply now,
 * where they are what moved.
 */
function changedMeanwhile(now: { deletion?: AnnouncedDeletion | null } = {}): ConflictException {
    return new ConflictException({
        ...codedError(BILLING_ERROR_CODES.CANCELLATION_TERMS_CHANGED, {}),
        ...now,
    });
}
