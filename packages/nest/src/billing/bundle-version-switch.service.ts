// Taking an add-on offer: the switch of a booking to a newer version of its
// add-on (`SC-BUN-107`).
//
// The offer decides and this carries it out. The offer is read again here
// rather than taken from the page: the caller names the version it was shown,
// and the switch goes ahead only while that is still the version offered — a
// version published, ended or taken in between, or a booking that moved, is
// refused with the offer as it now stands. All of it is decided before the lock
// on the subscription and written under it (`BookingLock.writeAsDecided`), so
// another add-on booked, a cancellation or a change of plan landing in between
// is refused rather than written over.
//
// What kind of offer it is decides how it is taken. An improvement and one that
// costs more for more apply at once and keep the booking — its period, its
// terms, its rhythm and its minimum term. What that costs is the charge
// journal's to say: the contract the switch writes marks the booking's new
// line, and where it is dearer than the line before, the journal charges the
// difference for the rest of the booking's period, and nothing where it is not
// (`SC-PRIC-109`). The switch and that contract are written on one transaction
// or not at all. A trial commits to no period: there the booking moves, and its
// contract is frozen when the trial converts — unless a contract is concluded
// that has not begun, which is then written again with the version moved to, on
// the same transaction.
//
// One that takes something away is scheduled for the end of the booking's
// running term, and the quarter-hourly run makes it then
// (`BundleVersionSwitchRunService`). Nothing is checked against today's usage:
// cancelling the add-on is not either, and a switch takes away less than that.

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
    CONTRACT_ERROR_CODES,
    type BundleVersionOfferView,
    type BundleVersionSwitchResult,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionUsagePort,
    type SubscriptionUsageRecord,
    type TransactionContext,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import { refusesWith } from '../errors/refuses-with.js';
import { BookingLock, StandingMoved, SUBSCRIPTION_CHANGED } from './booking-lock.js';
import { BundleVersionOfferService } from './bundle-version-offer.service.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { ContractAheadService, type ContractAhead } from './contract-ahead.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    type AddOnSwitchContractTerms,
    type ContractFreezePort,
    type ContractOfAChange,
} from './contract-freeze.tokens.js';
import {
    askedOfItsContract,
    composeTheContract,
    writeTheContract,
    writeWithItsContract,
} from './contract-of-a-change.js';
import { contractUnlessTrialOf, intendedContractOf } from './freeze-contract-after.js';
import { makesWhatWasDue } from './make-what-was-due.js';
import type { OfferedClass } from './offer-class-shown.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { subscriptionNotFound } from './subscription-not-found.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    agreementNamed,
    type AgreementSettings,
} from '../subscription-contract/contract-agreement.js';

/**
 * What a switch is refused with where something it was decided from moved: as
 * the lock compares it, or, for a contract that has not begun, as it is written
 * again — it may begin, or another request may end it, in that moment.
 */
const MOVED_MEANWHILE = [
    SUBSCRIPTION_CHANGED.code,
    CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED,
];

/** The offer a request takes, as its page showed it: the kind only where the page names it. */
interface OfferShown {
    readonly subscriptionBundleId: string;
    readonly bundleVersionId: string;
    readonly classShown?: OfferedClass;
}

/**
 * A switch decided before the lock: the subscription, the booking and the
 * offer as read, and what it ends in — a contract of its own, one concluded
 * that has not begun and follows it, or neither: in a trial, for a switch at
 * the end of the term, and where the installation keeps no contracts.
 */
interface SwitchDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly booking: SubscriptionBundleRecord;
    readonly offer: BundleVersionOfferView;
    readonly atTermEnd: boolean;
    readonly ahead: ContractAhead | null;
    readonly contract: ContractOfAChange | null;
}

@Injectable()
export class BundleVersionSwitchService {
    private readonly logger = new Logger(BundleVersionSwitchService.name);

    constructor(
        @Inject(BundleVersionOfferService) private readonly offers: BundleVersionOfferService,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository,
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: SubscriberChargeService | null = null,
        // What a switch scheduled now records as agreed. Optional only so a
        // test can build the service directly; the platform always binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: AgreementSettings | null = null,
        // Present where contracts are frozen: a contract concluded ahead of
        // its start names the version the booking moves to.
        @Optional()
        @Inject(ContractAheadService)
        private readonly contractsAhead: ContractAheadService | null = null,
        // Present where notices are kept: a step that is due on an add-on is made
        // before a switch is decided.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly dueAddOnSteps: Pick<
            BundleVersionSwitchRunService,
            'makeDueStepsOf'
        > | null = null,
        // The lock a switch is written under; the module always provides it.
        @Inject(BookingLock)
        private readonly lock: BookingLock,
        // Present where a run makes the changes subscribers schedule, and where
        // plan versions are retired: what is due on the plan comes first too.
        @Optional()
        @Inject(PendingPlanMaterializationService)
        private readonly dueChanges: Pick<
            PendingPlanMaterializationService,
            'makeDueChangeOf'
        > | null = null,
        @Optional()
        @Inject(RetirementMoveService)
        private readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null = null,
    ) {}

    /**
     * Takes the offer of `bundleVersionId` beside the booking
     * `subscriptionBundleId`, provided it is still the one offered — and, where
     * the page names the kind of offer it showed (`classShown`), still that
     * kind, which says when the switch applies and what is charged at once.
     *
     * Decided before the lock on the subscription and written under it with the
     * contract it ends in, while the subscription, the add-ons running and the
     * contracts are as the decision read them (`BookingLock.writeAsDecided`);
     * otherwise refused, nothing written, with the offer as it stands by then
     * where that is no longer the one shown.
     */
    async take(
        tenantId: string,
        subscriptionBundleId: string,
        bundleVersionId: string,
        now = new Date(),
        classShown?: OfferedClass,
    ): Promise<BundleVersionSwitchResult> {
        const shown = { subscriptionBundleId, bundleVersionId, classShown };
        await this.makeWhatWasDue(tenantId, shown, now);
        const { sub, offer, atTermEnd, ahead } = await this.decidedAndWritten(tenantId, shown, now);
        if (atTermEnd) return resultOf(offer, false, new Date(offer.takesEffectAt));
        // A trial is charged nothing; a contract that has not begun is charged
        // for once it does.
        if (sub.status !== 'TRIAL' || ahead) {
            await recordChargesAfter(
                this.charges,
                tenantId,
                'an add-on version switch',
                this.logger,
            );
        }
        return resultOf(offer, true, now);
    }

    /**
     * Makes what is due on the plan and the add-ons and not made yet
     * (`SC-CHG-055`). A retirement's move of the booking holds from its date, and
     * nothing makes it once the booking is on the version offered; the new
     * contract of a switch would price the time since a step of the plan beside
     * that version. What was shown compares it with the one booked before, so
     * the switch is then asked again, once for all of it.
     *
     * Before the switch is decided: each step takes the lock itself, and what it
     * wrote would read as another request's.
     */
    private async makeWhatWasDue(tenantId: string, shown: OfferShown, now: Date): Promise<void> {
        const { sub } = await this.read(tenantId, shown.subscriptionBundleId);
        const { contractFreeze: dueContracts, dueChanges, dueMoves, dueAddOnSteps } = this;
        const makers = { dueContracts, dueChanges, dueMoves, dueAddOnSteps };
        // One that could not be made keeps nobody from taking the version.
        if (await makesWhatWasDue(makers, tenantId, sub, now, { aheadOfItsChange: false })) {
            throw await this.refusedAfterTheRead(tenantId, shown, now);
        }
    }

    /** The switch as decided, once it is written; or its refusal, assembled when the lock is let go. */
    private async decidedAndWritten(
        tenantId: string,
        shown: OfferShown,
        now: Date,
    ): Promise<SwitchDecided> {
        try {
            const { decided } = await writeWithItsContract(
                {
                    lock: this.lock,
                    logger: this.logger,
                    what: 'an add-on version switch',
                    notWritten: BILLING_ERROR_CODES.BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN,
                },
                tenantId,
                now,
                () => this.decide(tenantId, shown, now),
                (decision, tx) =>
                    decision.atTermEnd
                        ? this.scheduleAtTermEnd(decision, now, tx)
                        : this.switchNow(decision, now, tx),
            );
            return decided;
        } catch (error) {
            if (!MOVED_MEANWHILE.some((code) => refusesWith(error, code))) throw error;
            // Asked of the clock: what moved may have moved after `now`.
            throw await this.refusedAfterTheRead(tenantId, shown, new Date());
        }
    }

    /** The switch `shown` decided at `now`, before the lock, or its refusal, thrown. */
    private async decide(tenantId: string, shown: OfferShown, now: Date): Promise<SwitchDecided> {
        const { sub, booking } = await this.read(tenantId, shown.subscriptionBundleId);
        const offer = await this.offers.offerFor(tenantId, sub, booking, now);
        if (!isTheOneShown(offer, shown)) throw offerChanged(shown.bundleVersionId, offer);
        if (offer.class === 'takes-something-away') {
            // The switch ends in a contract from its moment: its party is asked
            // now, while nothing is scheduled, rather than by the run at the date.
            await askedOfItsContract(async () =>
                this.contractFreeze?.assertPartyFor(
                    tenantId,
                    intendedContractOf(sub, new Date(offer.takesEffectAt)),
                ),
            );
            return { sub, booking, offer, atTermEnd: true, ahead: null, contract: null };
        }
        const decided = { sub, booking, offer, atTermEnd: false };
        // A contract that has not begun is continued with the version moved
        // to, and asks for its party as it is read; there is none in force
        // beside it to succeed.
        const ahead = await askedOfItsContract(
            async () => (await this.contractsAhead?.ahead(tenantId, now)) ?? null,
        );
        if (ahead) return { ...decided, ahead, contract: null };
        const contract = await composeTheContract(
            this.contractFreeze,
            tenantId,
            {
                plan: sub.planVersion.planId,
                // The version bound stays: only the add-on moves.
                planVersionId: null,
                boundAt: now,
                addOnsEnding: [],
                addOnsEndAt: now,
                addOnsLeftOut: [],
                addOnMoved: {
                    subscriptionBundleId: booking.id,
                    to: offer.offered.bundleVersionId,
                },
                terms: { addOnSwitch: switchRecorded(booking, offer, now) },
                onlyAsSuccessor: false,
            },
            contractUnlessTrialOf(sub, now),
        );
        return { ...decided, ahead, contract };
    }

    /**
     * Moves the booking on the lock's transaction and writes there the contract
     * the switch ends in, or the one ahead of its start again. A write that
     * claims nothing is refused as changed, and the switch rolls back.
     */
    private async switchNow(
        { booking, offer, ahead, contract }: SwitchDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<void> {
        // `offerFor` offers nothing where the store cannot move a booking.
        const moved = await this.bookings.moveToVersion!(
            booking.id,
            offer.bound.bundleVersionId,
            offer.offered.bundleVersionId,
            { whileCancellation: booking },
            tx,
        );
        if (!moved) throw new StandingMoved();
        if (ahead) {
            await this.contractsAhead?.follow(ahead, booking.subscriptionId, tx, {
                addOnSwitch: switchRecorded(booking, offer, now),
            });
            return;
        }
        await writeTheContract(this.contractFreeze, contract, tx);
    }

    /**
     * Schedules the switch for the end of the term on the lock's transaction;
     * nothing more is written. A write that claims nothing is refused as
     * changed.
     */
    private async scheduleAtTermEnd(
        { sub, booking, offer }: SwitchDecided,
        now: Date,
        tx: TransactionContext,
    ): Promise<void> {
        // `offerFor` offers no switch for the end of the term where the store
        // cannot schedule one.
        const scheduled = await this.bookings.scheduleVersion!(
            booking.id,
            {
                from: offer.bound.bundleVersionId,
                to: offer.offered.bundleVersionId,
                effectiveAt: new Date(offer.takesEffectAt),
                agreement: agreementNamed(this.settings, sub.billingCycle, now),
                whileCancellation: booking,
            },
            tx,
        );
        if (!scheduled) throw new StandingMoved();
    }

    /** The subscription of `tenantId` and its booking `subscriptionBundleId`, or the refusal of what is missing. */
    private async read(
        tenantId: string,
        subscriptionBundleId: string,
    ): Promise<{ sub: SubscriptionUsageRecord; booking: SubscriptionBundleRecord }> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        if (!sub?.id) throw subscriptionNotFound(tenantId);
        return { sub, booking: await this.ownBooking(sub, subscriptionBundleId) };
    }

    /**
     * The booking `subscriptionBundleId` of the subscription. A booking of
     * another subscription reads as not found, as a missing one does, so a
     * request learns nothing about bookings not its own.
     */
    private async ownBooking(
        sub: SubscriptionUsageRecord,
        subscriptionBundleId: string,
    ): Promise<SubscriptionBundleRecord> {
        const booking = await this.bookings.findById(subscriptionBundleId);
        if (!booking || booking.subscriptionId !== sub.id) {
            throw new NotFoundException(
                codedError(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, {
                    subscriptionBundleId,
                }),
            );
        }
        return booking;
    }

    /**
     * Why a switch did not stand, as far as can be told afterwards: where what
     * was shown is no longer what is offered at `at`, that is the answer, with
     * the offer as it stands then — none for a booking that ended; otherwise
     * the subscription moved.
     */
    private async refusedAfterTheRead(
        tenantId: string,
        shown: OfferShown,
        at: Date,
    ): Promise<ConflictException> {
        const sub = await this.subscriptions.findForTenant(tenantId);
        const booking = sub ? await this.bookings.findById(shown.subscriptionBundleId) : null;
        const offer =
            sub && booking ? await this.offers.offerFor(tenantId, sub, booking, at) : null;
        return isTheOneShown(offer, shown)
            ? new ConflictException(SUBSCRIPTION_CHANGED)
            : offerChanged(shown.bundleVersionId, offer);
    }
}

/** Whether `offer` names the version, and the kind of offer, the page showed. */
function isTheOneShown(
    offer: BundleVersionOfferView | null,
    { bundleVersionId, classShown }: OfferShown,
): offer is BundleVersionOfferView {
    return (
        offer?.offered.bundleVersionId === bundleVersionId &&
        (!classShown || offer.class === classShown)
    );
}

/** The switch of `booking` as the contract marks its new line with it. */
function switchRecorded(
    booking: SubscriptionBundleRecord,
    { bound, offered }: BundleVersionOfferView,
    effectiveAt: Date,
): AddOnSwitchContractTerms['addOnSwitch'] {
    return {
        subscriptionBundleId: booking.id,
        fromBundleVersionId: bound.bundleVersionId,
        bundleVersionId: offered.bundleVersionId,
        effectiveAt,
    };
}

function resultOf(
    offer: BundleVersionOfferView,
    immediate: boolean,
    takesEffectAt: Date,
): BundleVersionSwitchResult {
    return {
        class: offer.class,
        subscriptionBundleId: offer.subscriptionBundleId,
        fromBundleVersionId: offer.bound.bundleVersionId,
        bundleVersionId: offer.offered.bundleVersionId,
        immediate,
        takesEffectAt: takesEffectAt.toISOString(),
    };
}

function offerChanged(
    bundleVersionId: string,
    offer: BundleVersionOfferView | null,
): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.BUNDLE_VERSION_OFFER_CHANGED,
        message: 'The offer changed since it was shown. Look at the current one before switching.',
        params: { bundleVersionId },
        offer,
    });
}
