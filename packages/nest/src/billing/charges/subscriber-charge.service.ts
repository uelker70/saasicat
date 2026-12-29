import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    EndedAtOnceNotice,
    FeatureWithdrawalRepository,
    NewSubscriberCharge,
    OpenPeriodsView,
    PlanCatalogSettings,
    SubscriberChargeRecord,
    SubscriberLedgerRepository,
    SubscriberRepository,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionContractRepository,
    SubscriptionNoticeRecord,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TransactionContext,
    TransactionRunner,
    VersionRetiredNotice,
    VersionRetirementRepository,
} from '@saasicat/core';
import { columnsOfPeriodOpened, installationZoneOf, sumToCents, toCents } from '@saasicat/core';

import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../../subscription-contract/subscription-contract.tokens.js';
import {
    cancellationHasLanded,
    cancellationLandsAt,
    subscriptionHasEnded,
} from '../../entitlement/landed-cancellation.js';
import { lastMomentRunning, momentAfter } from '../a-change-a-run-makes.js';
import { activationsRecorded, contractAnActivationOwes } from '../activation-contract-due.js';
import { AnnouncedMoveService } from '../announced-move.service.js';
import { planStepWaitedForSince } from '../plan-steps-waited-for.js';
import {
    computeNextBundlePeriod,
    resolvePlanCalendar,
    type BundlePeriodWindow,
} from '../bundle-period.js';
import type { ProrationDto } from '../proration.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from '../contract-freeze.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { compareBookingIds } from '../booking-id-order.js';
import { BookingLock, StandingMoved } from '../booking-lock.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../subscription-bundles.tokens.js';
import {
    dueRetirementMovesOf,
    isMovableBy,
    movesLeftBehindBy,
    retiredBundleVersionsOf,
    retiredVersionsOf,
    toldRetirementNotices,
} from '../retirement-notices.js';
import { computeNextPeriod } from '../version-renewal.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    VERSION_RETIREMENT_REPOSITORY_TOKEN,
    type PendingPlanQueryPort,
} from '../tenant-billing.tokens.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../../entitlement/entitlement.tokens.js';
import { FeatureWithdrawalContractService } from '../feature-withdrawal-contract.service.js';
import { isOutOfStep } from '../contract-ahead.js';
import { ContractAheadService } from '../contract-ahead.service.js';
import { isWrittenIntoAContract, type AnnouncedPrices } from './a-move-that-comes-no-more.js';
import {
    contractInForce,
    deriveDueCharges,
    deriveDueChargesWithSetOff,
    earlierOf,
    type ChargeDerivationInput,
} from './charge-derivation.js';
import { PERIOD_ORIGINS, comesOff, entryKeyOf, lineById } from './charge-entries.js';
import { chargesOfBookings } from './charges-of-bookings.js';
import { contractsAsPriced, isAgreedToIn, wasInForce } from './contracts-as-priced.js';
import { creditBeyondOpenPeriods, openPeriodsOf } from './open-periods.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './subscriber-charge.tokens.js';
import {
    chargedPeriodRunningAt,
    setOffOfAPeriodOpenedAt,
    type ChargedPeriodRunning,
} from './period-set-off.js';
import { contractAsConcluded, recordsOf, type ContractNotYetWritten } from './unwritten-records.js';
import type { EndedAt } from './unused-rest-credits.js';
import { whatTheContractMisses, writeWhatTheContractMisses } from './what-the-contract-misses.js';
import { lineGrantsOf, withdrawalDaysOf } from './withdrawal-days.js';
import { coveredAddOnEndsOf, coveredAddOnLineOf } from '../covered-add-on-lines.js';
import { earliestRunningFrom } from '../../subscription-contract/contract-runs-from.js';

const CENTS = 100;

/**
 * The usage port types it as a string, but the column behind it is the
 * `BillingCycle` enum in the canonical schema, so the database holds it to the
 * two values.
 */
function planCycleOf(subscription: SubscriptionUsageRecord): BillingCycle {
    return subscription.billingCycle as BillingCycle;
}

/** When the subscription ends, or null while it runs on. */
function endOf(subscription: SubscriptionUsageRecord): Date | null {
    return subscription.canceledEffectiveAt ?? subscription.canceledAt ?? null;
}

/** What ends: the subscription (null), or a booking by its id. */
type Ending = readonly (string | null)[];

/** What ends, and when. */
interface EndingAt {
    readonly ending: Ending;
    readonly at: Date;
}

/** The rows an account is derived from beside its contracts, as the store holds them. */
interface StoredRows {
    readonly tenantId: string;
    readonly subscriberId: string;
    readonly subscriptionId: string;
    readonly subscription: SubscriptionUsageRecord;
    readonly bookings: readonly SubscriptionBundleRecord[];
    readonly written: SubscriberChargeRecord[];
    readonly told: readonly SubscriptionNoticeRecord[];
}

/**
 * What became, by a moment, of the retirements the subscription was told of
 * whose date has come.
 */
interface DueMoves {
    /** The date of the first whose move a run may still make; null where none is. */
    readonly toComeFrom: Date | null;
    /** Whether the account waits for it from that date on. */
    readonly isWaitedFor: boolean;
    /** What each whose move comes no more had announced, by its retirement. */
    readonly missed: ReadonlyMap<string, AnnouncedPrices>;
}

/** The same rows, as the account reads them beside the moves of the plan that are due. */
interface AccountRows extends StoredRows {
    readonly moves: DueMoves;
    /**
     * The bookings as the store holds them. In `bookings`, each that a move which
     * comes no more was to end has ended on its date.
     */
    readonly stored: readonly SubscriptionBundleRecord[];
    /** Those ends, which the account credits the rest of a period from. */
    readonly endedByAMove: readonly EndedByAMove[];
}

/** The end of a booking by a move that comes no more. */
interface EndedByAMove extends EndedAt {
    /**
     * Whether the change that leaves the version records it, and credits it on
     * its contract. Where the subscription ends as a whole, or the booking had
     * ended before that change, nobody but the account does.
     */
    readonly isRecordedByTheChange: boolean;
}

const NO_MOVE_DUE: DueMoves = { toComeFrom: null, isWaitedFor: false, missed: new Map() };

/** What is still to charge of a tenant's account, worked out and written nowhere. */
export interface DueChargesWorkedOut {
    /** What a run would write now. */
    readonly charges: readonly NewSubscriberCharge[];
    /**
     * What a run would write beyond that once the periods the rows are behind
     * with are opened; empty where every row names the period it should, and
     * while a step of the plan is waited for, up to which a run writes those as
     * well.
     */
    readonly awaitingRenewal: readonly NewSubscriberCharge[];
    /**
     * The date of the scheduled change that is due and not made, up to which
     * both are worked out; null where none is, and for a tenant without a
     * contract, which nothing is charged before or after it. Never that of a
     * retirement's move, for which nobody waits with an erasure.
     */
    readonly changeDueSince: Date | null;
}

/** Nothing to charge. */
const NOTHING_DUE: DueChargesWorkedOut = {
    charges: [],
    awaitingRenewal: [],
    changeDueSince: null,
};

/** A subscription about to open a period of its own under a contract not written yet. */
export interface SubscriptionOpening {
    readonly billingCycle: BillingCycle;
    readonly planVersionId: string | null;
    readonly periodStart: Date;
    readonly periodEnd: Date;
    /** The zone the window is opened in, which it counts its periods in. */
    readonly timeZone: string;
    readonly contract: ContractNotYetWritten;
}

/** What the first invoice of an opening asks, and what it sets off. */
export interface ChargesOfAnOpening {
    /** The net of the charges the opening books under its contract: its first invoice. */
    readonly dueNet: number;
    /** The plan's part of it: its price, less what is set off and its discounts. */
    readonly planNet: number;
    /** What the period sets off of the one it opens inside; null where nothing. */
    readonly proration: ProrationDto | null;
    /**
     * What the opening moves on the contracts before its own, net and signed,
     * positive where the subscriber owes it; null where it moves nothing: what is
     * booked there at the same moment, and what is credited of the periods before
     * it that nobody has yet, as of an add-on a retirement's move was to end. It
     * is on their invoices, and with `dueNet` and `openPeriods` makes everything
     * the opening books.
     */
    readonly earlierContractNet: number | null;
    /**
     * What is charged first of the periods begun before the opening, on
     * invoices of its own and in neither amount; null where nothing is.
     */
    readonly openPeriods: OpenPeriodsView<Date> | null;
}

/** What `rows` give rise to by a moment that is not written yet, worked out and written nowhere. */
interface OwedByTheRows {
    /** What the derivation read for the rows as they stand. */
    readonly input: ChargeDerivationInput;
    /** What is owed of the periods those rows name. */
    readonly ofTheirWindows: readonly NewSubscriberCharge[];
    /** What is owed beyond that of the periods no renewal has opened. */
    readonly notRenewed: readonly NewSubscriberCharge[];
    /** Each booking a renewal would still open a period for, with the last of those. */
    readonly opened: readonly PeriodOpened[];
}

/**
 * What an account is read for, which says whether the move of a retirement that
 * is due and not made may still come:
 *
 * - `awaiting-moves` — a run makes it, and the account waits;
 * - `before-a-change` — a change is about to take the subscription off the
 *   version, in place of any the subscriber scheduled, and may still be refused.
 *   Each move it would leave behind (`movesLeftBehindBy`) counts as one that may
 *   come, also where a scheduled change stands before it: the time since its
 *   date is charged with the change or not at all;
 * - `leaving` — a change is about to take the subscription off the version
 *   retired, and no move comes afterwards;
 * - `ending` — the subscription ends at once. No move comes afterwards, but a run
 *   still makes a change that was due before the end, from its own date;
 * - `erasing` — the subscription is erased next. No move comes under a contract
 *   in force; where the last one ran out before, nobody agreed to a price for
 *   the time since, so what waited for the move stays uncharged.
 *
 * A move that comes no more leaves the time since its date charged at the lower
 * of the price held and the price announced (`a-move-that-comes-no-more.ts`).
 */
type ReadFor = 'awaiting-moves' | 'before-a-change' | 'leaving' | 'ending' | 'erasing';

/** What the account is read for where `ending` ends at once and nothing else changes. */
const readForTheEndOf = (ending: Ending): ReadFor =>
    ending.includes(null) ? 'ending' : 'awaiting-moves';

/**
 * What is read for a step that comes in place of the change the subscriber
 * scheduled: no run makes that change afterwards, so it holds nothing up.
 */
const COMES_IN_ITS_PLACE: readonly ReadFor[] = ['before-a-change', 'leaving'];

/** How the rows of an account are read. */
interface ReadsTheRows {
    /** Left out, `awaiting-moves`. */
    readonly readFor?: ReadFor;
    /** Where the caller holds a transaction. */
    readonly tx?: TransactionContext;
}

/** How a run brings an account up to date. */
interface RunOfAnAccount {
    readonly readFor: ReadFor;
    /** The moment the rows are read at. */
    readonly rowsAt: Date;
    /** Up to when the account read so is brought up to date, and its contracts name what runs. */
    readonly upTo: (rows: AccountRows) => Date;
    readonly readAt: Date;
}

/** An account a run charges: its rows and the contracts that name what runs in them, read together. */
interface AccountToCharge {
    readonly rows: AccountRows;
    readonly contracts: readonly SubscriptionContractRecord[];
    readonly upTo: Date;
}

/** Told a booking the account moved on to the period it charged, as it then stands. */
export type BookingMoved = (booking: SubscriptionBundleRecord) => void;

/** The period a renewal opens for a booking, read as it stood before. */
interface PeriodOpened {
    readonly booking: SubscriptionBundleRecord;
    readonly window: BundlePeriodWindow;
}

/** The bookings, by id, whose charges alone are meant; left out, those of the whole account. */
type OnlyBookings = readonly string[];

/** How the account just before a change is read. */
interface ReadBeforeAChange {
    readonly tx?: TransactionContext;
    /**
     * What the change ends. A period of such a booking that waits for its own
     * move is charged once the booking has ended, so it is owed here.
     */
    readonly ending?: Ending;
}

/** An account with what a change charges first of the time before it. */
interface AccountAsCharged {
    readonly input: ChargeDerivationInput;
    readonly entries: readonly (SubscriberChargeRecord | NewSubscriberCharge)[];
    readonly notWritten: readonly NewSubscriberCharge[];
}

/** The rows of an account behind with its periods, and what charging those reads and moves. */
interface NotRenewed {
    readonly rows: AccountRows;
    readonly opened: readonly PeriodOpened[];
    readonly input: ChargeDerivationInput;
}

/** An add-on that ends, by its booking and the name a subscriber knows it by. */
export interface AddOnThatEnds {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
}

/** What ending something credits, net, as a positive amount, and in which currency. */
export interface CreditOfAnEnd {
    readonly creditNet: number;
    readonly currency: string | null;
}

/** What add-ons that end at a moment find of the account, where their skipped periods are charged first. */
export interface AccountBeforeAddOnsEnd {
    /** What the end of each credits, by its booking. */
    readonly credits: ReadonlyMap<string, CreditOfAnEnd>;
    /** What is charged for them before they end; null where nothing is. */
    readonly openPeriods: OpenPeriodsView<Date> | null;
}

/** What an end at once writes to the account: what it credits, and what it charges first. */
export interface AccountOfAnEndAtOnce extends CreditOfAnEnd {
    /** What is charged for the time before the end; null where nothing is. */
    readonly openPeriods: OpenPeriodsView<Date> | null;
    /**
     * Since when a step of the plan is due that is made after the end, and the
     * days from then on charged by; null where the end leaves none due. An
     * activation is one until its contract is written.
     */
    readonly stepDueSince: Date | null;
}

/** An account read as it stands once something has ended, and what it waits for by then. */
interface OnceEnded {
    readonly input: ChargeDerivationInput;
    /** Since when the step it waits for is due, that contract included. */
    readonly stepDueSince: Date | null;
    /** Since when an activation owes its contract (`owedByAnActivationSince`). */
    readonly contractOwedSince: Date | null;
}

/** What a plan period opened at a moment finds of the account before it. */
export interface AccountBeforeAnOpening {
    /** What the period sets off of the one it opens inside, net; 0 where it opens inside none charged. */
    readonly restNet: number;
    /** What is charged for the periods before it once it opens; null where nothing is. */
    readonly openPeriods: OpenPeriodsView<Date> | null;
    /** What they come to where that is a credit, net, below zero; null where it is not. */
    readonly creditedNet: number | null;
}

/**
 * Keeps a subscriber's account up to date: the charges its contracts give rise
 * to, one per contract line and period.
 *
 * The platform calls it where it writes a change itself — onboarding, an
 * immediate plan change and an add-on booking. An application calls it where
 * it writes one: when it activates a subscription, and from the job that renews
 * periods. However often it runs, each charge is written once.
 */
@Injectable()
export class SubscriberChargeService {
    private readonly logger = new Logger(SubscriberChargeService.name);

    constructor(
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: SubscriberLedgerRepository,
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository,
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly subscribers: SubscriberRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        // Optional — an installation without add-ons has no bookings to charge.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Always there where the module wires the journal, which requires
        // `contractFreeze`; optional so that the service can be built without.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly freeze: ContractFreezePort | null = null,
        // Optional — without notices no retirement was ever announced, and
        // nothing moves a subscription off its version.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
        // Optional — without it no feature is withdrawn, and nothing reduced.
        @Optional()
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly featureWithdrawals: FeatureWithdrawalRepository | null = null,
        // Whether a line grants a withdrawn feature through a `replaces` chain.
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: {
            withReplacements(features: ReadonlySet<string>): Set<string>;
        } | null = null,
        // Present where features are withdrawn and contracts frozen: writes a
        // reduction the announcement could not into the contract before it is
        // charged, since a charge points at a contract line.
        @Optional()
        @Inject(FeatureWithdrawalContractService)
        private readonly withdrawalReductions: FeatureWithdrawalContractService | null = null,
        // Optional — an invoice is only ever cancelled where a runner is
        // bound, and a cancellation is what a run takes turns with.
        @Optional()
        @Inject(CONTRACT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // Present where there are bookings and contracts are frozen: writes a
        // contract its bookings moved away from. Without it a booking moved in
        // a trial stays out of the contract, and uncharged.
        @Optional()
        @Inject(ContractAheadService)
        private readonly contractsAhead: Pick<ContractAheadService, 'keepInStep'> | null = null,
        // Present where a run makes the changes subscribers schedule
        // (`PendingPlanMaterializationService`, registered with this port), so
        // that a period from the date of one is worth waiting with. Where
        // nothing makes them, waiting would leave the account empty for good.
        @Optional()
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly scheduledChanges: PendingPlanQueryPort | null = null,
        // The zone the window a scheduled change opens is counted in. Optional
        // only so that the service can be built without; the platform always
        // binds it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Present where plan versions are retired, and with it the run that
        // makes the moves (`RetirementMoveService`), so that a period from the
        // date of one is worth waiting with. The store and not that run, which
        // brings the account up to date itself: each asking for the other would
        // be a cycle.
        @Optional()
        @Inject(VERSION_RETIREMENT_REPOSITORY_TOKEN)
        private readonly retirements: VersionRetirementRepository | null = null,
        // What a move that comes no more had announced beside the replacement's
        // own price. Without it an add-on costs what its line says, and none has
        // ended by the move.
        @Optional()
        @Inject(AnnouncedMoveService)
        private readonly announcedMoves: Pick<
            AnnouncedMoveService,
            'pricesOf' | 'endedBy'
        > | null = null,
        // What a contract that is missing is written under. `TenantBillingModule`
        // provides it beside every freeze; optional so that the service can be
        // built without, and then it writes none.
        @Optional()
        @Inject(BookingLock)
        private readonly lock: Pick<BookingLock, 'decideUntilItHolds'> | null = null,
    ) {}

    /**
     * Writes every charge the tenant's records give rise to by `now` that is
     * not written yet, and returns those.
     *
     * Nothing is charged without a contract (a charge points at a contract
     * line), in a trial, before the plan's current window when the account is
     * still empty, for a period that starts after `now`, or for one that
     * starts on or after the date a cancellation takes effect. A booking's
     * period from the date an add-on retirement moves that booking waits for
     * the contract that move writes (`SC-BUN-109`).
     *
     * And while a scheduled change or the move of a retirement is due and not
     * made yet, no period that starts on or after its date is charged, the
     * add-ons' included: from there the subscriber was shown another price, and
     * the run that makes the step charges what waited (`SC-PRIC-155`,
     * `SC-PRIC-154`). So it does not matter whether the renewal or that run
     * comes first, nor how often the run fails in between. A step no run makes
     * (`planStepWaitedForSince`) is not waited for, but a move is that lost its
     * contract to succeed after its date (`dueMovesOf`). One that nobody makes any
     * more, since the subscriber has left the version, is not: the time since its
     * date is charged at the lower of the price held and the one announced.
     *
     * The periods before that date are charged also where no renewal has opened
     * them: they are the old plan's whatever comes, and the step closes those
     * of an add-on it ends and of a rhythm it leaves for good.
     *
     * A window that moved on before anything charged it is not charged
     * afterwards, so a job that renews periods calls this before it moves a
     * window, and moves it only when the call succeeded.
     *
     * The journal it derives from is read again in the turn of the
     * subscriber's account, which a cancellation takes as well
     * (`SC-PRIC-136`): what an end credits is the rest at what the period
     * costs once a cancellation under way has written what it corrects. It
     * opens a transaction of its own for that, and one more under the lock on
     * the subscription where a contract is missing, so it is not called inside
     * one that holds the subscriber's row or the subscription's.
     *
     * The contract an activation still owes is written first (`SC-CHG-057`), and
     * while it cannot be, this throws and charges nothing: passed over, the job
     * would move the window on, and the first period be charged by nobody.
     */
    async recordDueCharges(tenantId: string, now = new Date()): Promise<SubscriberChargeRecord[]> {
        return this.recordDue(tenantId, now, 'awaiting-moves');
    }

    /** `recordDueCharges`, with the account read for `readFor`. */
    private async recordDue(
        tenantId: string,
        now: Date,
        readFor: ReadFor,
    ): Promise<SubscriberChargeRecord[]> {
        const account = await this.underItsContracts(tenantId, {
            readFor,
            rowsAt: now,
            upTo: (rows) => this.upToAStepWaitedFor(rows, now),
            readAt: now,
        });
        if (!account) return [];
        const { rows, contracts, upTo } = account;
        const input = { ...(await this.inputFrom(rows, contracts, upTo)), readAt: now };
        const due = this.stepHoldingTheAccount(rows, now);
        if (!due) return this.write(input);
        this.logger.log(
            `The account of tenant ${tenantId} waits for the change of its plan of ` +
                `${due.toISOString()}, which is due and not made yet: nothing is charged ` +
                'from that date on until it is.',
        );
        const charged = await this.write(input);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now, { readFor }))];
    }

    /** `now`, or the last moment before the step of the plan the account of `rows` waits for by then. */
    private upToAStepWaitedFor(rows: AccountRows, now: Date): Date {
        const due = this.stepHoldingTheAccount(rows, now);
        return due ? justBefore(due) : now;
    }

    /**
     * Writes what is still to charge of the periods begun before `movesAt`, for
     * a change that opens a window of its own there: as `recordDueCharges`
     * does, but waiting for no scheduled change. The change made is that one,
     * or takes its place.
     *
     * Not from the date of a retirement's move on that is due and may still
     * come: the change may yet be refused, and the move then prices that time.
     * The change writes it on its own transaction (`recordWaitedOn`). One that
     * keeps the version (`keepsVersion`) writes none of it and leaves it to the
     * move; where no run makes such moves, it is charged here.
     *
     * The periods no renewal has opened yet are among them. Once the window has
     * moved, a period left out here is not found again, and no renewal comes to
     * open it. A booking moves on to the last of its periods charged so
     * (`moveBookings`), and `onMoved` is told each that did, as it then stands.
     */
    async recordChargesBefore(
        tenantId: string,
        movesAt: Date,
        onMoved?: BookingMoved,
        keepsVersion = false,
    ): Promise<SubscriberChargeRecord[]> {
        const readAt = new Date();
        const untilItMoves = justBefore(movesAt);
        const isLeftToNobody = keepsVersion && !this.retirements;
        const readFor = isLeftToNobody ? 'awaiting-moves' : 'before-a-change';
        // What a contract lacks is written for the whole time before the change,
        // also where the charges stop short of it: what the change charges on its
        // own transaction finds no other moment to have it written.
        const account = await this.underItsContracts(tenantId, {
            readFor,
            rowsAt: untilItMoves,
            upTo: () => untilItMoves,
            readAt,
        });
        if (!account) return [];
        const { rows, contracts } = account;
        const before = beforeAMoveToCome(rows, untilItMoves);
        const charged = await this.write({
            ...(await this.inputFrom(rows, contracts, before)),
            readAt,
        });
        return [
            ...charged,
            ...(await this.recordNotRenewed(tenantId, readAt, { before, onMoved, readFor })),
        ];
    }

    /**
     * What `recordChargesBefore` writes, for the add-ons named alone, before a
     * change that opens no window ends them at `endsAt`: a renewal still comes
     * for the plan and for the add-ons that run on, and charges those, but none
     * for a booking that ended. Nothing for one whose row names the period it
     * is in, which the next run charges whether it ended or not, and nothing in
     * a trial.
     *
     * Both steps a renewal charges in are derived together, as the preview
     * works them out (`accountBeforeAddOnsEndAt`): an add-on joins the periods
     * of the plan, so what the plan owes by then counts, though it is not
     * written here.
     *
     * Nor is a period written that waits for the add-on's own move, which the
     * preview names: the change may still be refused, and the move then prices
     * that period. The booking is moved on to it all the same, so the run after
     * the change finds it, once the add-on has ended and no move comes. Nor one
     * from the date of the plan's move on, as in `recordChargesBefore`.
     */
    async recordChargesOfAddOnsBefore(
        tenantId: string,
        subscriptionBundleIds: readonly string[],
        endsAt: Date,
        onMoved?: BookingMoved,
    ): Promise<SubscriberChargeRecord[]> {
        if (subscriptionBundleIds.length === 0) return [];
        const untilTheyEnd = justBefore(endsAt);
        const behindOf = (rows: AccountRows): OnlyBookings =>
            rows.subscription.status === 'TRIAL'
                ? []
                : bookingsBehind(
                      rows,
                      subscriptionBundleIds,
                      beforeAMoveToCome(rows, untilTheyEnd),
                  );
        const readFor = 'before-a-change';
        const found = await this.rowsUnderAContract(tenantId, untilTheyEnd, readFor);
        if (!found || behindOf(found).length === 0) return [];
        const readAt = new Date();
        // What a contract lacks is written before the turn is taken: it is a
        // transaction of its own.
        await this.contractsOfARun(found, {
            readFor,
            rowsAt: untilTheyEnd,
            upTo: () => untilTheyEnd,
            readAt,
        });
        return this.inTheAccountsTurn(tenantId, async (tx) => {
            const rows = await this.rowsOf(tenantId, untilTheyEnd, { readFor, tx });
            const only = rows ? behindOf(rows) : [];
            if (!rows || only.length === 0) return [];
            const before = beforeAMoveToCome(rows, untilTheyEnd);
            const contracts = await this.contracts.list({ tenantId }, tx);
            const options = { readAt, tx, only };
            const owed = await this.owedBy(rows, contracts, before, options);
            const due = [...owed.ofTheirWindows, ...owed.notRenewed];
            const charged = await this.ledger.recordCharges(due, tx);
            const opened = owed.opened.filter(({ booking }) => only.includes(booking.id));
            await this.moveBookings({ rows, opened }, { onMoved, tx });
            return charged;
        });
    }

    /**
     * Writes what waited for a retirement's move that was due by `at` and not
     * made, for a change that takes the subscription off the version retired
     * at `at`: every period begun before, those from the move's date on at the
     * lower of the price held and the price announced. Nothing where no such
     * move is due, or may still come.
     *
     * On `tx`, on which the caller holds the subscription and writes the change
     * next. Either both stand, or neither: a change refused takes these charges
     * back, and the move, made after all, charges that time at its own price.
     */
    async recordWaitedOn(
        tenantId: string,
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const readFor = 'before-a-change';
        const rows = await this.rowsOf(tenantId, justBefore(at), { readFor, tx });
        if (!rows?.moves.toComeFrom) return [];
        return this.recordChargesBeforeOn(tenantId, at, tx);
    }

    /**
     * What `recordChargesBefore` writes, on `tx`, a transaction the caller has
     * open and may hold the subscription on, and with what waited for a
     * retirement's move (`recordWaitedOn`), since what the caller writes there
     * leaves the version. In the account's turn, which `tx` then holds until it
     * ends. What a contract misses is not written first.
     */
    async recordChargesBeforeOn(
        tenantId: string,
        movesAt: Date,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        await this.holdAccountOf(tenantId, tx);
        const before = justBefore(movesAt);
        const readFor = 'leaving';
        const rows = await this.rowsOf(tenantId, before, { readFor, tx });
        if (!rows) return [];
        const charged = await this.recordAsItStands(rows, { upTo: before, tx });
        const behind = await this.notRenewedOf(tenantId, before, { before, readFor, tx });
        if (!behind) return charged;
        const notRenewed = await this.ledger.recordCharges(deriveDueCharges(behind.input), tx);
        await this.moveBookings(behind, { tx });
        return [...charged, ...notRenewed];
    }

    /**
     * Writes all the tenant's records give rise to by `now`, for whoever erases
     * the subscription next: what `recordDueCharges` writes, and after it the
     * periods it passes over because no renewal has opened them. Left to a
     * renewal, those would never be charged, since no row is left to renew. Nor
     * does it wait for the move of a retirement under a contract in force: none
     * comes any more, and the time since its date is charged as after a change
     * that left the version.
     *
     * What a contract misses stays uncharged, since none is written any more once
     * the subscription has ended (`whatTheContractMisses`), other than the one an
     * activation still owes.
     */
    async recordChargesBeforeErasing(
        tenantId: string,
        now: Date,
    ): Promise<SubscriberChargeRecord[]> {
        const readFor = 'erasing';
        const charged = await this.recordDue(tenantId, now, readFor);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now, { readFor }))];
    }

    /**
     * Writes the charges of the periods the rows, read at `now`, are behind with:
     * those begun by `before`, or, left out, by `now` and up to the date of a
     * step that is due and waited for (`readFor`). After `record`,
     * since the account of rows moved on begins with the window they moved to.
     * With `before` the bookings move with their charges (`moveBookings`);
     * without it a renewal is still to come, and the rows are its to move.
     *
     * The rows are read in the account's turn: a cancellation reads the account
     * in the same turn before it is written, so whichever comes second sees the
     * other, and no period is charged past an end declared meanwhile.
     */
    private async recordNotRenewed(
        tenantId: string,
        now: Date,
        {
            before,
            onMoved,
            readFor,
        }: { before?: Date; onMoved?: BookingMoved; readFor?: ReadFor } = {},
    ): Promise<SubscriberChargeRecord[]> {
        return this.inTheAccountsTurn(tenantId, async (tx) => {
            const behind = await this.notRenewedOf(tenantId, now, { before, readFor, tx });
            if (!behind) return [];
            const charged = await this.ledger.recordCharges(deriveDueCharges(behind.input), tx);
            if (before) await this.moveBookings(behind, { onMoved, tx });
            return charged;
        });
    }

    /** Runs `work` on a transaction that holds the account, or on none where none is kept. */
    private async inTheAccountsTurn<T>(
        tenantId: string,
        work: (tx?: TransactionContext) => Promise<T>,
    ): Promise<T> {
        if (!this.transactions) return work();
        return this.transactions.run(async (tx) => {
            await this.holdAccountOf(tenantId, tx);
            return work(tx);
        });
    }

    /** What `recordNotRenewed` writes from; null where the rows are behind with nothing. */
    private async notRenewedOf(
        tenantId: string,
        now: Date,
        { before, readFor, tx }: ReadsTheRows & { readonly before?: Date },
    ): Promise<NotRenewed | null> {
        const rows = await this.rowsOf(tenantId, before ?? now, { readFor, tx });
        if (!rows) return null;
        const due = before ? null : this.stepHoldingTheAccount(rows, now);
        const upTo = before ?? (due ? justBefore(due) : now);
        const renewed = rowsOnceRenewed(rows, upTo);
        if (!renewed) return null;
        const contracts = await this.contracts.list({ tenantId }, tx);
        const input = await this.inputFrom(renewed.rows, contracts, upTo, { tx });
        return { rows, opened: renewed.opened, input: { ...input, readAt: now } };
    }

    /**
     * Moves each booking on to the period its charges reach, on the
     * transaction they are written on: the window a renewal on time would have
     * opened for it. A change that opens a window moves the plan's day, and a
     * booking left behind would be rolled by the new day through days that are
     * charged already, so it would end on another day than the one it is paid to.
     *
     * One that moved or was cancelled since it was read is a period charged on
     * what no longer holds: `StandingMoved`, which takes the charge back with
     * the transaction. In a trial no period is paid and none is opened.
     *
     * In the order every writer of several bookings takes them in
     * (`compareBookingIds`), or this and a booking that ends two of them could
     * wait for each other.
     */
    private async moveBookings(
        {
            rows: { subscription, subscriptionId, stored },
            opened,
        }: Pick<NotRenewed, 'rows' | 'opened'>,
        { onMoved, tx }: { onMoved?: BookingMoved; tx?: TransactionContext },
    ): Promise<void> {
        if (subscription.status === 'TRIAL') return;
        const inTheirOrder = [...opened].sort((a, b) =>
            compareBookingIds(a.booking.id, b.booking.id),
        );
        for (const { booking, window } of inTheirOrder) {
            const input = {
                subscriptionId,
                whileCancellation: stored.find(({ id }) => id === booking.id) ?? booking,
                periodStart: window.currentPeriodStart,
                periodEnd: window.currentPeriodEnd,
            };
            const { currentPeriodEnd: expectedPeriodEnd } = booking;
            const moved = expectedPeriodEnd
                ? this.bookings?.openNextPeriod(booking.id, { ...input, expectedPeriodEnd }, tx)
                : this.bookings?.openFirstPeriod?.(booking.id, input, tx);
            const standing = await moved;
            // Undefined where the store opens no first period.
            if (standing === null) throw new StandingMoved();
            if (standing) onMoved?.(standing);
        }
    }

    /**
     * The charges `recordDueCharges` would write at `now`, worked out by the
     * derivation that writes them and written nowhere: like it, none from the
     * date of a scheduled change on that is due and not made. It reads a
     * retirement's move as whoever erases the subscription does
     * (`recordChargesBeforeErasing`). Rejects where that cannot be done, as
     * while a row the account is derived from cannot be read. For
     * whoever has to know it without charging anything, such as the preview of a
     * deletion that takes the account along (`SC-PRIV-035`, `SC-ADM-080`).
     *
     * Beside them, what waits for a renewal: but for the time before a change
     * that is due, a period is charged only once a row names it, or a later one,
     * so where the job that renews stopped, a run passes over what the job has
     * left out. The rows are read as the job would leave them, and the same
     * derivation says what a run would then write.
     *
     * The contracts are read as they stand. A contract that misses something is
     * written by the run before it charges, so what waits for that is not here,
     * and nothing of the time since an activation whose contract is still owed.
     */
    async workOutDueCharges(tenantId: string, now: Date): Promise<DueChargesWorkedOut> {
        const rows = await this.rowsOf(tenantId, now, { readFor: 'erasing' });
        if (!rows) return NOTHING_DUE;
        const due = this.stepHoldingTheAccount(rows, now);
        const contracts = await this.contracts.list({ tenantId });
        const contractOwedSince = owedByAnActivationSince(rows, contracts);
        const waitsSince = earlierOf(due, contractOwedSince);
        const upTo = waitsSince ? justBefore(waitsSince) : now;
        const owed = await this.owedBy(rows, contracts, upTo, { readAt: now });
        const ofTheirWindows = ofTheTimeBefore(contractOwedSince, owed.ofTheirWindows);
        const notRenewed = ofTheTimeBefore(contractOwedSince, owed.notRenewed);
        return {
            charges: due ? [...ofTheirWindows, ...notRenewed] : ofTheirWindows,
            awaitingRenewal: due ? [] : notRenewed,
            changeDueSince:
                contracts.length > 0 ? this.changeWaitedForSince(rows.subscription, now) : null,
        };
    }

    /**
     * What `rows`, read at `readAt`, give rise to by `upTo`, in the two steps a
     * renewal charges in: what the windows they name owe, and with that counted
     * as written, what the periods they are behind with do. In one step from the
     * rows moved on, an account that holds nothing yet would begin with the
     * window they moved to, and the one before it would be lost. Of the bookings
     * `only` names alone, where it is given, and with what is in `ending` read as
     * about to end. Read on `tx` where the caller holds one.
     */
    private async owedBy(
        rows: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        upTo: Date,
        {
            readAt = upTo,
            tx,
            only,
            ending,
        }: ReadBeforeAChange & { readonly readAt?: Date; readonly only?: OnlyBookings } = {},
    ): Promise<OwedByTheRows> {
        const inputOf = async (asOf: AccountRows): Promise<ChargeDerivationInput> => ({
            ...(await this.inputFrom(asOf, contracts, upTo, { tx })),
            readAt,
            endingNext: ending,
        });
        const meant = (charges: NewSubscriberCharge[], from: ChargeDerivationInput) =>
            only ? chargesOfBookings(charges, only, from) : charges;
        const input = await inputOf(rows);
        const windows = chargesNotWritten(input);
        const ofTheirWindows = meant(windows, input);
        const renewed = rowsOnceRenewed(rows, upTo);
        if (!renewed) return { input, ofTheirWindows, notRenewed: [], opened: [] };
        const written = recordsOf([...rows.written, ...windows], upTo);
        const next = await inputOf({ ...renewed.rows, written });
        const notRenewed = meant(chargesNotWritten(next), next);
        return { input, ofTheirWindows, notRenewed, opened: renewed.opened };
    }

    /** Since when the change the subscriber scheduled is due at `now` that a run is still to make, or null. */
    private changeWaitedForSince(subscription: SubscriptionUsageRecord, now: Date): Date | null {
        return planStepWaitedForSince(subscription, [], now, {
            changesAreMade: this.scheduledChanges !== null,
            movesAreWaitedFor: false,
            timeZone: installationZoneOf(this.settings),
        });
    }

    /**
     * Since when the account of `rows` waits at `now` for a step of the plan
     * that a run is still to make (`planStepWaitedForSince`), or null where it
     * waits for none.
     */
    private stepHoldingTheAccount(
        { subscription, told, moves }: AccountRows,
        now: Date,
    ): Date | null {
        return planStepWaitedForSince(subscription, told, now, {
            changesAreMade: this.scheduledChanges !== null,
            movesAreWaitedFor: moves.isWaitedFor,
            timeZone: installationZoneOf(this.settings),
        });
    }

    /**
     * What became by `now` of the retirements `rows` were told of: which move may
     * still come, whether the account waits for it, and what those announced
     * whose move comes no more.
     *
     * A move may still come while the subscription is on the version retired and
     * the platform makes such moves (`dueRetirementMovesOf`), or, before a change
     * that leaves the version, where that change leaves it behind; what the
     * account is read for says which (`ReadFor`). One that a change the
     * subscriber scheduled comes before is in neither while a run is still to
     * make that change (`forestalledByAChange`), unless the account is read for
     * what takes its place (`COMES_IN_ITS_PLACE`). One is made under the contract
     * in force, or the one that was as the subscription ended. Where the
     * subscription was ended at once, and its contract with it, none comes.
     *
     * Where the tenant was under a contract since its date that ended while the
     * subscription ran on, the account waits whoever asks: nothing prices the
     * plan from the date on until the move is made under the next contract, so
     * no add-on is charged beside the version left either. Where none follows,
     * both stay uncharged. A store that names no version of the subscription
     * says nothing of whether it has left, and what waits for the move goes on
     * waiting.
     */
    private async dueMovesOf(
        rows: StoredRows,
        contracts: readonly SubscriptionContractRecord[],
        now: Date,
        { readFor = 'awaiting-moves', tx }: ReadsTheRows,
    ): Promise<DueMoves & { readonly notMade: readonly VersionRetiredNotice[] }> {
        const { tenantId, subscription, told } = rows;
        const reached = toldRetirementNotices(told).filter(
            (notice) => new Date(notice.effectiveAt) <= now,
        );
        if (reached.length === 0 || !subscription.planVersion?.id) {
            return { ...NO_MOVE_DUE, notMade: [] };
        }
        const due = this.mayStillCome(told, subscription, now, readFor);
        const forestalled = COMES_IN_ITS_PLACE.includes(readFor)
            ? []
            : this.forestalledByAChange(rows, now);
        const at = lastMomentRunning(subscription, now);
        const isUnderAContract =
            due.length > 0 &&
            (await this.contracts.findActiveByTenantId(tenantId, at, tx)) !== null;
        const mayCome = isUnderAContract
            ? readFor !== 'erasing'
            : !(cancellationHasLanded(subscription, now) && contractInForce(contracts, at));
        const toCome = mayCome ? due : [];
        const notMade = reached.filter(
            (notice) =>
                !toCome.includes(notice) &&
                !forestalled.includes(notice) &&
                !isWrittenIntoAContract(notice.retirementId, contracts),
        );
        const missed = new Map<string, AnnouncedPrices>();
        const addOnVersions = new Set([
            ...rows.bookings.map((booking) => booking.bundleVersionId),
            ...contracts.flatMap(({ lineItems }) =>
                lineItems.flatMap(({ kind, sourceVersionId }) =>
                    kind === 'bundle' && sourceVersionId ? [sourceVersionId] : [],
                ),
            ),
        ]);
        for (const notice of notMade) {
            const announced = await this.announcedMoves?.pricesOf(notice, addOnVersions, tx);
            missed.set(
                notice.retirementId,
                announced ?? { plan: notice.replacement, addOns: new Map() },
            );
        }
        const dates = toCome.map(({ effectiveAt }) => Date.parse(effectiveAt));
        const toComeFrom = dates.length > 0 ? new Date(Math.min(...dates)) : null;
        const isWaitedFor =
            toComeFrom !== null &&
            (isUnderAContract || isAgreedToIn(contracts, { start: toComeFrom, end: now }));
        return { toComeFrom, isWaitedFor, missed, notMade };
    }

    /** The moves of `told` that count at `now` as ones that may still come, by what the account is read for. */
    private mayStillCome(
        told: readonly SubscriptionNoticeRecord[],
        subscription: SubscriptionUsageRecord,
        now: Date,
        readFor: ReadFor,
    ): VersionRetiredNotice[] {
        if (readFor === 'leaving' || readFor === 'ending') return [];
        if (readFor === 'before-a-change') return movesLeftBehindBy(told, subscription, now);
        return this.retirements ? dueRetirementMovesOf(told, subscription, now) : [];
    }

    /**
     * The moves whose date has come that a change the subscriber scheduled comes
     * before, while a run is still to make that change at `now`. Made, however
     * late, it has left the version on its own date: such a move neither comes
     * nor was missed.
     */
    private forestalledByAChange(
        { told, subscription }: StoredRows,
        now: Date,
    ): VersionRetiredNotice[] {
        if (this.changeWaitedForSince(subscription, now) === null) return [];
        return movesLeftBehindBy(told, subscription, now).filter(
            (notice) => !isMovableBy(subscription, notice),
        );
    }

    /**
     * `rows` as the account reads them at `now` beside the moves of retirements
     * that are due (`dueMovesOf`): a booking a move that comes no more was to
     * end has ended on its date. A change that left the version ended it there
     * itself; where the subscription ended instead, this alone says so, also
     * once the tenant has come back. One that ran on past such a change is what
     * the subscriber kept and paid for, and stays so when the subscription ends
     * on the version they took, unless a later move was to end it there.
     *
     * Each move is asked on its own, and the earliest end counts: what holds
     * for a booking does not depend on the order a store lists the notices in.
     */
    private async besideTheMoves(
        rows: StoredRows,
        now: Date,
        reads: ReadsTheRows,
    ): Promise<AccountRows> {
        const asStored = { ...rows, stored: rows.bookings, endedByAMove: [] };
        const isAnyDue = toldRetirementNotices(rows.told).some(
            ({ effectiveAt }) => new Date(effectiveAt) <= now,
        );
        if (!isAnyDue) return { ...asStored, moves: NO_MOVE_DUE };
        const contracts = await this.contracts.list({ tenantId: rows.tenantId }, reads.tx);
        const { notMade, ...moves } = await this.dueMovesOf(rows, contracts, now, reads);
        const hasLanded = cancellationHasLanded(rows.subscription, now);
        const landsAt = new Map(rows.bookings.map((one) => [one.id, cancellationLandsAt(one)]));
        // A change made late has left the version on its own date.
        const priced = contractsAsPriced(contracts);
        const ends = new Map<string, Date>();
        for (const notice of notMade) {
            const { planVersionId } = notice.retired;
            const until = lastOnThePlanVersion(priced, planVersionId, now);
            if (!until || until <= new Date(notice.effectiveAt)) continue;
            const isOnIt = rows.subscription.planVersion?.id === planVersionId;
            const hasLeft = until <= now && !(hasLanded && isOnIt);
            const ended = await this.announcedMoves?.endedBy(notice, rows, until, reads.tx);
            for (const { subscriptionBundleId: id, at } of ended ?? []) {
                const endsAt = landsAt.get(id) ?? null;
                // One that runs on past a change which left the version is the
                // subscriber's still: what they took instead did not end it.
                if (hasLeft && (endsAt === null || endsAt > until)) continue;
                const earliest = ends.get(id);
                if (!earliest || at < earliest) ends.set(id, at);
            }
        }
        const endedByAMove: EndedByAMove[] = [];
        const bookings = rows.bookings.map((booking) => {
            const at = ends.get(booking.id);
            const endsAt = cancellationLandsAt(booking);
            if (!at || (endsAt && endsAt <= at)) return booking;
            endedByAMove.push({
                subscriptionBundleId: booking.id,
                at,
                isRecordedByTheChange: !hasLanded && (endsAt === null || endsAt > now),
            });
            return { ...booking, canceledAt: at, canceledEffectiveAt: at };
        });
        return { ...asStored, bookings, moves, endedByAMove };
    }

    /** Writes the charges `input` gives rise to, its journal read again in the account's turn. */
    private async write(input: ChargeDerivationInput): Promise<SubscriberChargeRecord[]> {
        if (!this.transactions) return this.ledger.recordCharges(deriveDueCharges(input));
        return this.transactions.run(async (tx) => {
            await this.ledger.holdAccount(input.subscriberId, tx);
            const written = await this.ledger.listBySubscription(input.subscription.id, tx);
            return this.ledger.recordCharges(deriveDueCharges({ ...input, written }), tx);
        });
    }

    /**
     * Whether the account holds a period that begins at `at` or later, of the
     * tenant's plan or of an add-on that ran by then. After a change that was
     * refused once it had charged what no renewal has opened
     * (`recordChargesBefore`, `recordChargesOfAddOnsBefore`), it does while the
     * subscription's row still names the period before. An add-on booked since
     * `at` is charged from its booking on, which says nothing of a period the
     * subscription goes on in. Read on `tx` where the caller holds one.
     */
    async holdsAPeriodFrom(tenantId: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        const rows = await this.storedRowsOf(tenantId, tx);
        if (!rows) return false;
        const ranBy = new Set([
            rows.subscriptionId,
            ...rows.bookings.filter((one) => one.startedAt <= at).map((one) => one.id),
        ]);
        return rows.written.some(
            ({ source, sourceRef, origin, periodStart }) =>
                source !== 'discount' &&
                ranBy.has(sourceRef) &&
                PERIOD_ORIGINS.includes(origin) &&
                periodStart >= at,
        );
    }

    /**
     * Holds the tenant's account on `tx` until it ends, in the turn a run and a
     * cancellation take (`SC-PRIC-136`), for a change that reads what it will
     * cost and charges it (`recordDueChargesOn`) with nothing moved in between,
     * or a cancellation that is written only while a period is not charged
     * (`holdsAPeriodFrom`).
     * A tenant without a subscriber has no account to hold.
     */
    async holdAccountOf(tenantId: string, tx: TransactionContext): Promise<void> {
        const subscriber = await this.subscribers.findByTenantId(tenantId, tx);
        if (subscriber) await this.ledger.holdAccount(subscriber.id, tx);
    }

    /**
     * Writes on `tx`, whose caller holds the account (`holdAccountOf`), what a
     * run at `now` would charge of the periods the records name as `tx` reads
     * them, the caller's own writes included: like that run, nothing from the
     * date of a step of the plan on that is due and not made. A trial converted
     * on the date its version is retired is charged once the move is made. A
     * contract that misses something is not written first, as `recordDueCharges`
     * does: that is the next run's. Answers what this call wrote.
     */
    async recordDueChargesOn(
        tenantId: string,
        now: Date,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const rows = await this.rowsOf(tenantId, now, { tx });
        if (!rows) return [];
        const due = this.stepHoldingTheAccount(rows, now);
        return this.recordAsItStands(rows, { upTo: due ? justBefore(due) : now, readAt: now, tx });
    }

    /**
     * Writes on `tx` every charge `rows`, read at `readAt`, give rise to by
     * `upTo` that is not written yet, under the contracts as they stand.
     */
    private async recordAsItStands(
        rows: AccountRows,
        {
            upTo,
            readAt = upTo,
            tx,
        }: { readonly upTo: Date; readonly readAt?: Date; readonly tx: TransactionContext },
    ): Promise<SubscriberChargeRecord[]> {
        const contracts = await this.contracts.list({ tenantId: rows.tenantId }, tx);
        const input = await this.inputFrom(rows, contracts, upTo, { tx });
        return this.ledger.recordCharges(deriveDueCharges({ ...input, readAt }), tx);
    }

    /**
     * What ending the subscription — named as null — or the bookings named at
     * `at` would credit, worked out by the derivation that writes it and
     * written nowhere: the unused rest of what was charged, net of the
     * reductions taken back with it, as a positive amount. The same for an end
     * at once and for an end because something now holds a booking whole:
     * where the credit is written changes nothing of how much it is. A booking
     * that a move nobody makes any more was to end before is credited from the
     * date of that move, as the run that finds it ended does.
     *
     * `chargesBefore` says that whoever ends them charges first what is owed for
     * the periods begun before `at` (`recordChargesBefore`), those no renewal has
     * opened included: only then is the rest of such a period credited. Left
     * out, a period nobody charges is not, since it would be paid back unpaid.
     * So is none of an add-on from the date of a step of the plan on that a run
     * is still to make: the account waits for that step, and an end that leaves
     * it due is credited nothing of what it has not charged. The end of the
     * subscription leaves a change that was due before it, and a change that
     * charges what came before it calls such a step off.
     */
    async creditOfEnding(
        tenantId: string,
        ending: Ending,
        at: Date,
        { chargesBefore = false }: { chargesBefore?: boolean } = {},
    ): Promise<CreditOfAnEnd> {
        const readFor = chargesBefore ? 'leaving' : readForTheEndOf(ending);
        const account = await this.inputOnceEnded(tenantId, { ending, at }, readFor);
        if (!account) return creditOf([]);
        const { input } = account;
        const charged = chargesBefore
            ? await this.accountAsChargedBefore(tenantId, at, { ending })
            : null;
        const written = charged ? recordsOf(charged.entries, at) : input.written;
        return creditOfTheEnds({ ...input, written }, ending, at);
    }

    /**
     * What an end at once at `at` writes to the account (`recordDueCharges`),
     * worked out by the derivation that writes it and written nowhere: what it
     * credits, as `creditOfEnding` does, and what it charges first of the time
     * before, which nobody has yet. Of the subscription, where `addOn` is null, or
     * of that add-on alone, whose other charges are the next run's. With what an
     * add-on is credited that a move nobody makes any more was to end before,
     * since the same run writes it.
     *
     * Of the time since an activation whose contract is still owed it says
     * nothing, no credit either: that contract says what the time costs and what
     * is left of it, whatever the one before names (`contractOwedSince`).
     */
    async accountOfAnEndAtOnce(
        tenantId: string,
        addOn: AddOnThatEnds | null,
        at: Date,
    ): Promise<AccountOfAnEndAtOnce> {
        const id = addOn?.subscriptionBundleId ?? null;
        const ends = { ending: [id], at };
        const account = await this.inputOnceEnded(tenantId, ends, readForTheEndOf(ends.ending));
        if (!account) return { ...creditOf([]), openPeriods: null, stepDueSince: null };
        const { input, stepDueSince, contractOwedSince } = account;
        const charges = ofTheTimeBefore(contractOwedSince, chargesNotWritten(input));
        const credited = charges.filter((charge) => isCreditedAt(charge, at));
        const others = charges.filter((charge) => !isCreditedAt(charge, at));
        const before = addOn
            ? chargesOfBookings(others, [addOn.subscriptionBundleId], input)
            : others;
        // One amount says what the end credits: what is left of the time before
        // it as well, where that comes to a credit.
        const isCredit = creditBeyondOpenPeriods(before) !== null;
        return {
            ...creditOf(isCredit ? [...before, ...credited] : credited),
            openPeriods: openPeriodsOf(before, addOn && [addOn.bundleName]),
            stepDueSince,
        };
    }

    /**
     * What the derivation reads once what `ends` names has ended; null where
     * nothing can be charged. But for `leaving`, the account goes on waiting for
     * a step of the plan that is due and still made, or for the contract an
     * activation still owes (`contractOwedSince`), since the earlier of the two
     * (`stepDueSince`), and is read up to just before it. An end of the subscription
     * is read with the end on its row, which says whether it settles the change that
     * was due.
     */
    private async inputOnceEnded(
        tenantId: string,
        ends: EndingAt,
        readFor: ReadFor,
    ): Promise<OnceEnded | null> {
        const { ending, at } = ends;
        const stored = await this.storedRowsOf(tenantId);
        if (!stored) return null;
        const subscription = ending.includes(null)
            ? { ...stored.subscription, canceledAt: at, canceledEffectiveAt: at }
            : stored.subscription;
        const rows = await this.besideTheMoves({ ...stored, subscription }, at, { readFor });
        const step = readFor === 'leaving' ? null : this.stepHoldingTheAccount(rows, at);
        const contracts = await this.contracts.list({ tenantId });
        const contractOwedSince =
            readFor === 'leaving' ? null : owedByAnActivationSince(rows, contracts);
        const stepDueSince = earlierOf(step, contractOwedSince);
        const upTo = stepDueSince ? justBefore(stepDueSince) : at;
        const input = await this.inputFrom(rows, contracts, upTo, { ends });
        return { input: { ...input, readAt: at }, stepDueSince, contractOwedSince };
    }

    /**
     * What each of the add-ons `ending` credits as it ends at `at`, and what is
     * charged for them on invoices of its own: before the change by whoever ends
     * them (`recordChargesOfAddOnsBefore`), and right after it what waited for
     * the add-on's own move, which its end calls off. Worked out by the
     * derivation that writes both, and written nowhere. From one read of the
     * account, so the rest credited is the rest of what the other names. Null
     * where nothing can be charged.
     *
     * `takesAMovesPlace` says that they end with a change that leaves the plan
     * version and leaves a retirement's move behind (`movesLeftBehindBy`), and
     * may name none: that change charges all that waited for the move
     * (`recordWaitedOn`), the plan's periods and those of every add-on, and
     * they are named as the whole subscription's. `sinceAMove` are the bookings
     * the change ends on the date of that move, whose skipped periods before it
     * are charged first as those of `ending` are.
     */
    async accountBeforeAddOnsEndAt(
        tenantId: string,
        ending: readonly AddOnThatEnds[],
        at: Date,
        {
            takesAMovesPlace = false,
            sinceAMove = [],
        }: { readonly takesAMovesPlace?: boolean; readonly sinceAMove?: OnlyBookings } = {},
    ): Promise<AccountBeforeAddOnsEnd | null> {
        const awaiting = await this.rowsOf(tenantId, at, { readFor: 'before-a-change' });
        if (!awaiting) return null;
        const contracts = await this.contracts.list({ tenantId });
        const ids = ending.map((addOn) => addOn.subscriptionBundleId);
        const { rows, charged: first } = takesAMovesPlace
            ? await this.onceLeaving(awaiting, contracts, at, { only: [...ids, ...sinceAMove] })
            : { rows: awaiting, charged: [] };
        const behind = bookingsBehind(rows, ids, justBefore(at));
        const only = takesAMovesPlace
            ? undefined
            : [...behind, ...bookingsAheadOfThePlan(rows, ids)];
        const charged = await this.asChargedBefore(rows, contracts, at, { only, ending: ids });
        const written = recordsOf(charged.entries, at);
        const credits = new Map<string, CreditOfAnEnd>();
        for (const id of ids) {
            const ends = { ending: [id], at };
            const input = await this.inputFrom({ ...rows, written }, contracts, at, { ends });
            credits.set(id, creditOfTheEnds(input, [id], at));
        }
        if (takesAMovesPlace) {
            return { credits, openPeriods: openPeriodsOf([...first, ...charged.notWritten]) };
        }
        const isStillToPay = ({ subscriptionBundleId: id }: AddOnThatEnds) =>
            openPeriodsOf(chargesOfBookings(charged.notWritten, [id], charged.input)) !== null;
        const names = ending.filter(isStillToPay).map((addOn) => addOn.bundleName);
        return { credits, openPeriods: openPeriodsOf(charged.notWritten, names) };
    }

    /**
     * What a plan period opened at `at` finds of the account, worked out by the
     * derivation that writes it and written nowhere: what it sets off of the
     * period the subscription is in (`SC-PRIC-116`), that period's unused rest
     * from `at` at what it still costs, and what whoever opens it charges first
     * for the periods begun before `at` (`recordChargesBefore`), or credits of
     * them where they come to a credit. All from one read of the account, so the rest is the
     * rest of what the others name.
     * `endingAddOns` are the bookings that end with the opening: what waited
     * for the move of one is charged right after it, and named with the rest.
     * Null where nothing can be charged.
     */
    async accountBeforeAPeriodOpenedAt(
        tenantId: string,
        at: Date,
        endingAddOns: readonly string[] = [],
    ): Promise<AccountBeforeAnOpening | null> {
        const account = await this.accountAsChargedBefore(tenantId, at, { ending: endingAddOns });
        if (!account) return null;
        const { input, entries, notWritten } = account;
        return {
            restNet: (setOffOfAPeriodOpenedAt(input, entries, at)?.restCents ?? 0) / CENTS,
            openPeriods: openPeriodsOf(notWritten),
            creditedNet: creditBeyondOpenPeriods(notWritten),
        };
    }

    /**
     * The plan period the tenant was charged for that still runs at `at` and of
     * which a rest still costs something, read as `accountBeforeAPeriodOpenedAt`
     * reads it; null where there is none. Read on `tx` where the caller holds one.
     */
    async chargedPeriodAt(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<ChargedPeriodRunning | null> {
        const account = await this.accountAsChargedBefore(tenantId, at, { tx });
        return account && chargedPeriodRunningAt(account.input, account.entries, at);
    }

    /**
     * What the subscription's first invoice asks once `opening` starts it
     * again, worked out by the derivation that writes it and written nowhere:
     * the charges booked at the start of its period under its contract, after
     * what is still to charge of the periods before it
     * (`recordChargesBefore`). Null where nothing can be charged. Read on `tx`
     * where the caller holds one.
     *
     * What the opening moves on an earlier contract — what a feature
     * withdrawal took off the days it no longer holds, or what is left of a
     * code where the rhythm of a running agreement changes — is on that
     * contract's own invoice, and named beside (`earlierContractNet`). What
     * nobody has charged yet of the time before the opening is invoiced on its
     * own, and named in `openPeriods`; where it comes to a credit, it is named
     * with `earlierContractNet`.
     */
    async chargesOfOpening(
        tenantId: string,
        opening: SubscriptionOpening,
        tx?: TransactionContext,
    ): Promise<ChargesOfAnOpening | null> {
        const at = opening.periodStart;
        const account = await this.accountAsChargedBefore(tenantId, at, { tx });
        if (!account) return null;
        const { input, entries, notWritten } = account;
        const contract = contractAsConcluded(opening.contract, at);
        const columns = columnsOfPeriodOpened(at, opening.periodEnd, opening.timeZone);
        const { charges, setOff } = deriveDueChargesWithSetOff({
            ...input,
            now: at,
            readAt: at,
            contracts: [...input.contracts, contract],
            written: recordsOf(entries, at),
            subscription: {
                ...input.subscription,
                status: 'ACTIVE',
                billingCycle: opening.billingCycle,
                currentPeriodStart: at,
                currentPeriodEnd: opening.periodEnd,
                calendar: {
                    timeZone: opening.timeZone,
                    anchorDay: columns?.billingAnchorDay ?? null,
                },
                endsAt: null,
                planVersionId: opening.planVersionId,
            },
        });
        const booked = charges.filter((charge) => charge.bookedAt.getTime() === at.getTime());
        const invoiced = booked.filter((charge) => charge.contractId === contract.id);
        const moved = booked.filter((charge) => charge.contractId !== contract.id);
        const credited = creditBeyondOpenPeriods(notWritten);
        const plan = { source: 'plan', sourceRef: input.subscription.id } as const;
        const isThePlans = (charge: NewSubscriberCharge) => {
            const line = lineById([contract], charge.contractLineItemId);
            if (charge.source !== 'discount' || !line) return charge.source === 'plan';
            return comesOff(charge, line, plan, charges);
        };
        return {
            dueNet: sumToCents(...invoiced.map((charge) => charge.amountNet)),
            planNet: sumToCents(...invoiced.filter(isThePlans).map((charge) => charge.amountNet)),
            proration: setOff,
            earlierContractNet:
                moved.length === 0 && credited === null
                    ? null
                    : sumToCents(credited ?? 0, ...moved.map((charge) => charge.amountNet)),
            openPeriods: openPeriodsOf(notWritten),
        };
    }

    /**
     * The account just before a period opens at `at`: what is written, and
     * what the change charges first of the periods begun before
     * (`recordChargesBefore`, and with it `recordWaitedOn`), whether or not a
     * renewal has opened them — in `entries` with the rest, and on its own in
     * `notWritten`. The bookings in `input` name the periods they are in once
     * that is charged up to the date of a move that was waited for, and are
     * otherwise as they stand. Null where nothing can be charged.
     */
    private async accountAsChargedBefore(
        tenantId: string,
        at: Date,
        { tx, ending }: ReadBeforeAChange,
    ): Promise<AccountAsCharged | null> {
        const readFor = 'before-a-change';
        const awaiting = await this.rowsOf(tenantId, justBefore(at), { readFor, tx });
        if (!awaiting) return null;
        const contracts = await this.contracts.list({ tenantId }, tx);
        const { rows, charged } = await this.onceLeaving(awaiting, contracts, justBefore(at), {
            tx,
        });
        const account = await this.asChargedBefore(rows, contracts, at, { tx, ending });
        return { ...account, notWritten: [...charged, ...account.notWritten] };
    }

    /**
     * `awaiting`, the account read at `before` for a run, as a change that leaves
     * the plan version finds it once it has charged first, while a move that was
     * due might still have come, what came before the date of that move
     * (`recordChargesBefore`, or for the add-ons `only` names
     * `recordChargesOfAddOnsBefore`): that counted as written, and the bookings
     * moved on to the periods it is for (`moveBookings`). An add-on the
     * replacement includes is charged up to there as one that runs on, and only
     * then ends on that date. The rows of a change that finds no such move are
     * read for leaving, with nothing charged before.
     */
    private async onceLeaving(
        awaiting: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        before: Date,
        { tx, only }: { readonly tx?: TransactionContext; readonly only?: OnlyBookings } = {},
    ): Promise<{ readonly rows: AccountRows; readonly charged: readonly NewSubscriberCharge[] }> {
        const read = { readFor: 'leaving', tx } as const;
        if (!awaiting.moves.toComeFrom || awaiting.subscription.status === 'TRIAL') {
            const stands = { ...awaiting, bookings: awaiting.stored };
            return { rows: await this.besideTheMoves(stands, before, read), charged: [] };
        }
        const upTo = beforeAMoveToCome(awaiting, before);
        const owed = await this.owedBy(awaiting, contracts, upTo, { tx, only });
        const charged = [...owed.ofTheirWindows, ...owed.notRenewed];
        const windowOf = new Map(
            owed.opened
                .filter(({ booking }) => !only || only.includes(booking.id))
                .map(({ booking, window }) => [booking.id, window]),
        );
        const moved = {
            ...awaiting,
            bookings: awaiting.stored.map((one) => ({ ...one, ...windowOf.get(one.id) })),
            written: recordsOf([...awaiting.written, ...charged], upTo),
        };
        return { rows: await this.besideTheMoves(moved, before, read), charged };
    }

    /**
     * `accountAsChargedBefore` of `rows` as read; with `only`, the account just
     * before those bookings end, which charges first what they owe alone.
     */
    private async asChargedBefore(
        rows: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        at: Date,
        { tx, only, ending }: ReadBeforeAChange & { readonly only?: OnlyBookings },
    ): Promise<AccountAsCharged> {
        const before = justBefore(at);
        const { input, ofTheirWindows, notRenewed } = await this.owedBy(rows, contracts, before, {
            tx,
            only,
            ending,
        });
        return {
            input,
            // The first of them as the second step read them: an entry names
            // what it moves by its id.
            entries: [...recordsOf([...rows.written, ...ofTheirWindows], before), ...notRenewed],
            notWritten: [...ofTheirWindows, ...notRenewed],
        };
    }

    /**
     * Everything a run at `now` would read of the account of
     * `subscriptionId`, nothing written: what a cancellation moves the
     * reductions of a period by (`SC-PRIC-136`). Null where no run reaches that
     * subscription any more — its tenant is deleted, or on another one.
     */
    async readAccount(
        tenantId: string,
        subscriptionId: string,
        now: Date,
    ): Promise<ChargeDerivationInput | null> {
        const rows = await this.rowsOf(tenantId, now);
        if (rows?.subscriptionId !== subscriptionId) return null;
        return this.inputFrom(rows, await this.contracts.list({ tenantId }), now);
    }

    /**
     * The account of `tenantId` as `run` charges it, null without a subscription
     * or a subscriber: its contracts naming what runs, and its rows read again
     * where one of them had to be written, or was found written meanwhile. A
     * change that is committed while the account is read leaves rows of before
     * it beside contracts of after it: charged from those, the plan left would
     * be charged once more, or the plan taken not until the next run.
     */
    private async underItsContracts(
        tenantId: string,
        run: RunOfAnAccount,
    ): Promise<AccountToCharge | null> {
        const rows = await this.rowsUnderAContract(tenantId, run.rowsAt, run.readFor);
        return rows && this.contractsOfARun(rows, run);
    }

    /**
     * What the account is made of (`rowsOf`), once the contract an activation
     * still owes is written; read again where one was. Asked of the subscription
     * whether it runs or has ended, before anything is worked out beside a
     * contract. Only for a run that opens its own transactions: the write takes
     * the lock on the subscription.
     */
    private async rowsUnderAContract(
        tenantId: string,
        now: Date,
        readFor: ReadFor,
    ): Promise<AccountRows | null> {
        const rows = await this.rowsOf(tenantId, now, { readFor });
        if (!rows || activationsRecorded(rows.told).length === 0) return rows;
        const isBehind = await this.freeze?.writeContractDue(tenantId);
        return isBehind ? this.rowsOf(tenantId, now, { readFor }) : rows;
    }

    /**
     * Writes the contract an activation of `tenantId` still owes, for whoever has
     * to know every contract of the tenant before the account is brought up to
     * date (`recordDueCharges`); throws where it cannot be written.
     */
    async writeTheContractDue(tenantId: string): Promise<void> {
        await this.freeze?.writeContractDue(tenantId);
    }

    /**
     * `rows` with the tenant's contracts; those a booking, a reduction or a
     * booking's end by a change lacks are written first, and the rows are then
     * those `whatRunsIsNamed` answers. Null where these are gone.
     */
    private async contractsOfARun(
        rows: AccountRows,
        run: RunOfAnAccount,
    ): Promise<AccountToCharge | null> {
        await this.recordWithdrawalReductions(rows.tenantId, rows.told, run.upTo(rows));
        const account = await this.whatRunsIsNamed(rows, run);
        if (!account) return null;
        const contracts = await this.contractsInStep(account.rows, account.contracts, account.upTo);
        return { ...account, contracts };
    }

    /**
     * What the account is made of beside its contracts at `now`, as `reads` says
     * it is read (`besideTheMoves`); null without a subscription or a subscriber.
     */
    private async rowsOf(
        tenantId: string,
        now: Date,
        reads: ReadsTheRows = {},
    ): Promise<AccountRows | null> {
        const rows = await this.storedRowsOf(tenantId, reads.tx);
        return rows && this.besideTheMoves(rows, now, reads);
    }

    /** The same rows as the store holds them. */
    private async storedRowsOf(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<StoredRows | null> {
        const subscription = await this.subscriptions.findForTenant(tenantId, tx);
        const subscriptionId = subscription?.id;
        if (!subscriptionId) return null;
        const subscriber = await this.subscribers.findByTenantId(tenantId, tx);
        if (!subscriber) return null;
        const [bookings, written, told] = await Promise.all([
            this.bookings?.listBySubscription(subscriptionId, tx) ?? [],
            this.ledger.listBySubscription(subscriptionId, tx),
            this.notices?.listForSubscription(subscriptionId, tx) ?? [],
        ]);
        return {
            tenantId,
            subscriberId: subscriber.id,
            subscriptionId,
            subscription,
            bookings,
            written,
            told,
        };
    }

    /**
     * Everything the derivation reads, nothing written. `ends` reads the account
     * as it would stand had the subscription (null) or the bookings named ended
     * at that moment. Read on `tx` where the caller holds one.
     */
    private async inputFrom(
        {
            tenantId,
            subscriberId,
            subscriptionId,
            subscription,
            bookings,
            written,
            told,
            moves,
            endedByAMove,
        }: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        now: Date,
        { ends: end, tx }: { ends?: EndingAt; tx?: TransactionContext } = {},
    ): Promise<ChargeDerivationInput> {
        // One that a move nobody makes any more ended before stays ended there,
        // whatever ends it now.
        const endedBefore = new Set(
            endedByAMove
                .filter(({ at }) => end !== undefined && at < end.at)
                .map((one) => one.subscriptionBundleId),
        );
        const named = end?.ending.filter((id) => id === null || !endedBefore.has(id)) ?? [];
        const endedHere = (bookingId: string | null) => named.includes(bookingId);
        const isCreditedHere = ({
            subscriptionBundleId: id,
            isRecordedByTheChange,
        }: EndedByAMove) => endedHere(null) || end?.ending.includes(id) || !isRecordedByTheChange;
        const withdrawalInputs = await this.withdrawalInputsOf(told, tx);
        const ended = [
            ...(withdrawalInputs.ended ?? []),
            ...changeEndsOf(told, contracts),
            ...endedByAMove.filter(isCreditedHere),
            ...named.map((subscriptionBundleId) => ({ subscriptionBundleId, at: end!.at })),
        ];
        return {
            now,
            subscriberId,
            subscription: {
                id: subscriptionId,
                tenantId,
                status: subscription.status,
                billingCycle: planCycleOf(subscription),
                currentPeriodStart: subscription.currentPeriodStart,
                currentPeriodEnd: subscription.currentPeriodEnd,
                calendar: resolvePlanCalendar(subscription),
                startedAt: subscription.startedAt,
                endsAt: endedHere(null) ? end!.at : endOf(subscription),
                planVersionId: subscription.planVersion?.id ?? null,
            },
            contracts,
            bookings: bookings.map((booking) =>
                endedHere(booking.id)
                    ? { ...booking, canceledAt: end!.at, canceledEffectiveAt: end!.at }
                    : booking,
            ),
            written,
            retired: retiredVersionsOf(told).map((one) => ({
                ...one,
                announced: moves.missed.get(one.retirementId) ?? null,
            })),
            retiredAddOns: retiredBundleVersionsOf(told),
            ...withdrawalInputs,
            ended,
        };
    }

    /**
     * Writes the reductions of the withdrawals the subscription was told of
     * that no contract records yet. Logged, not thrown, like the contract for a
     * missed booking: the rest is charged, and the next call tries again.
     */
    private async recordWithdrawalReductions(
        tenantId: string,
        told: readonly SubscriptionNoticeRecord[],
        now: Date,
    ): Promise<void> {
        if (!this.withdrawalReductions) return;
        if (!told.some((record) => record.kind === 'feature-withdrawn')) return;
        try {
            await this.withdrawalReductions.recordReductions(tenantId, now);
        } catch (err) {
            this.logger.error(
                `Writing the reductions of a feature withdrawal into the contract failed ` +
                    `(tenant ${tenantId}): ${String(err)}`,
            );
        }
    }

    /**
     * What the feature withdrawals that reached the subscription change in its
     * account: their days, read from the withdrawals themselves — a lift is
     * recorded there, after the contracts that carry the reductions — and what
     * ended at once under them. A withdrawal counts whether or not its notice
     * reached anybody: the feature is gone either way.
     */
    private async withdrawalInputsOf(
        told: readonly SubscriptionNoticeRecord[],
        tx?: TransactionContext,
    ): Promise<Pick<ChargeDerivationInput, 'withdrawals' | 'ended' | 'lineGrants'>> {
        const reachedBy = new Set(
            told
                .filter((record) => record.kind === 'feature-withdrawn')
                .map((record) => record.subject),
        );
        if (reachedBy.size === 0 || !this.featureWithdrawals) return {};
        const withdrawals = (await this.featureWithdrawals.list(tx))
            .filter((withdrawal) => reachedBy.has(withdrawal.id))
            .map(withdrawalDaysOf);
        const endedAtOnce = told
            .filter((record) => record.kind === 'ended-at-once')
            .map((record) => record.content as EndedAtOnceNotice)
            .map((notice) => ({
                subscriptionBundleId: notice.subscriptionBundleId,
                at: new Date(notice.endedAt),
            }));
        return {
            withdrawals,
            ended: endedAtOnce,
            lineGrants: lineGrantsOf(this.entitlements),
        };
    }

    /**
     * `found` with the tenant's contracts, written once more where the one in
     * force misses a running booking, names another plan version than the one
     * bound or another rhythm than the one billed in, or took effect before a
     * booking a change ended and no contract names that end.
     *
     * A booking writes its contract after it is saved, and a failure there does
     * not undo the booking; an onboarding whose contract the store failed to
     * write stands as well, and so does a change an application wrote itself.
     * The booking would then stay uncharged for good, since a charge points at
     * a contract line, the plan would be charged at the version left or not at
     * all (`SC-PRIC-145`), and an add-on the change ended would never be
     * credited its rest — so the journal writes the contract the way the
     * change would have, under the lock on the subscription and only for what is
     * missing there (`writeWhatTheContractMisses`). A failure there is logged
     * and the rest is charged: the next call tries again.
     *
     * The account is read again after it, whether the contract was written or
     * nothing was missing any more: what runs may have moved beside `found`.
     * Null where the subscription or its subscriber is gone by then.
     */
    private async whatRunsIsNamed(
        found: AccountRows,
        { readFor, rowsAt, upTo, readAt }: RunOfAnAccount,
    ): Promise<AccountToCharge | null> {
        const { tenantId } = found;
        const withItsContracts = async (rows: AccountRows): Promise<AccountToCharge> => ({
            rows,
            contracts: await this.contracts.list({ tenantId }),
            upTo: upTo(rows),
        });
        const readAgain = async () => {
            const rows = await this.rowsOf(tenantId, rowsAt, { readFor });
            return rows && withItsContracts(rows);
        };
        const account = await withItsContracts(found);
        const { freeze, lock, logger } = this;
        const moments = { at: account.upTo, readAt };
        if (!freeze || !lock || !whatTheContractMisses(found, account.contracts, moments)) {
            return account;
        }
        await writeWhatTheContractMisses({ freeze, lock, logger }, tenantId, moments, async () => {
            const again = await readAgain();
            return again && { runs: again.rows, contracts: again.contracts };
        });
        return readAgain();
    }

    /**
     * `contracts`, with the one running from `now` continued where a booking
     * moved away from it without a contract (`isOutOfStep`): line for line, not
     * from the catalogue, since what it agrees to otherwise is unchanged. One
     * that has begun is left alone in a trial, which charges nothing and in
     * which a booking writes none either; one that begins later is not, for it
     * is what the subscriber is charged under from its first day. A failure
     * is logged and the rest is charged: the next call tries again.
     */
    private async contractsInStep(
        { tenantId, subscriptionId, subscription, bookings, told }: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        now: Date,
    ): Promise<readonly SubscriptionContractRecord[]> {
        const contract = earliestRunningFrom(contracts, now);
        const retired = retiredBundleVersionsOf(told);
        if (
            !this.contractsAhead ||
            !contract ||
            (subscription.status === 'TRIAL' && contract.effectiveFrom <= now) ||
            cancellationHasLanded(subscription, now) ||
            !isOutOfStep(contract, bookings, now, retired)
        ) {
            return contracts;
        }
        try {
            await this.contractsAhead.keepInStep(tenantId, subscriptionId, now, retired);
        } catch (err) {
            this.logger.error(
                `Writing the add-ons that run into contract '${contract.id}' failed ` +
                    `(tenant ${tenantId}): ${String(err)}`,
            );
            return contracts;
        }
        return this.contracts.list({ tenantId });
    }
}

/** The charges `input` gives rise to that its journal does not hold yet. */
function chargesNotWritten(input: ChargeDerivationInput): NewSubscriberCharge[] {
    const written = new Set(input.written.map(entryKeyOf));
    return deriveDueCharges(input).filter((charge) => !written.has(entryKeyOf(charge)));
}

/**
 * Since when an activation still owes its contract, or null: a run writes it
 * before anything else (`rowsUnderAContract`), so until then nothing is known of
 * what that time costs. For whoever says what is open and writes nothing.
 */
function owedByAnActivationSince(
    { told, subscription }: Pick<StoredRows, 'told' | 'subscription'>,
    contracts: readonly SubscriptionContractRecord[],
): Date | null {
    const owed = contractAnActivationOwes(told, contracts);
    return owed && !subscriptionHasEnded(subscription, owed.at) ? owed.at : null;
}

/** Those of `charges` for the time before `at`; all of them where it is null. */
function ofTheTimeBefore(
    at: Date | null,
    charges: readonly NewSubscriberCharge[],
): NewSubscriberCharge[] {
    return charges.filter(({ periodStart }) => at === null || periodStart < at);
}

/** Those of `ids` that a renewal at `now` would still open a period for. */
function bookingsBehind(rows: AccountRows, ids: readonly string[], now: Date): OnlyBookings {
    const opened = rowsOnceRenewed(rows, now)?.opened ?? [];
    return opened.map(({ booking }) => booking.id).filter((id) => ids.includes(id));
}

/**
 * Those of `ids` whose row names a period that begins after the plan's: a change
 * opened it, and was refused, for a renewal moves the plan first. Where it waits
 * for the booking's own move, nobody has charged it yet.
 */
function bookingsAheadOfThePlan(
    { subscription, bookings }: AccountRows,
    ids: readonly string[],
): OnlyBookings {
    const { currentPeriodEnd: planEnds } = subscription;
    if (!planEnds) return [];
    return bookings
        .filter(({ currentPeriodStart: begins }) => begins !== null && begins >= planEnds)
        .map((booking) => booking.id)
        .filter((id) => ids.includes(id));
}

/**
 * `rows` as the job that renews periods leaves them at `now`, the subscription's
 * before its bookings', which join its window, and each booking it moves; null
 * where it moves none of the rows.
 */
function rowsOnceRenewed(
    rows: AccountRows,
    now: Date,
): { readonly rows: AccountRows; readonly opened: readonly PeriodOpened[] } | null {
    const billingCycle = planCycleOf(rows.subscription);
    const window = computeNextPeriod({ ...rows.subscription, billingCycle }, now);
    const subscription = { ...rows.subscription, ...window };
    const plan = {
        ...subscription,
        billingCycle,
        billingAnchorDay: subscription.billingAnchorDay ?? null,
        endsAt: endOf(subscription),
    };
    const opened: PeriodOpened[] = [];
    const bookings = rows.bookings.map((booking) => {
        const next = computeNextBundlePeriod(booking, plan, now);
        if (next) opened.push({ booking, window: next });
        return { ...booking, ...next };
    });
    if (!window && opened.length === 0) return null;
    return { rows: { ...rows, subscription, bookings }, opened };
}

/**
 * `before`, or the last moment before the date of a move that is due by then and
 * may still come.
 */
function beforeAMoveToCome({ moves: { toComeFrom } }: AccountRows, before: Date): Date {
    return toComeFrom && toComeFrom <= before ? justBefore(toComeFrom) : before;
}

/**
 * Until when the tenant was under a contract that names the plan version, up to
 * and including `now`; null where none in force ever did.
 */
function lastOnThePlanVersion(
    contracts: readonly SubscriptionContractRecord[],
    planVersionId: string,
    now: Date,
): Date | null {
    const ends = contracts
        .filter(
            (contract) =>
                wasInForce(contract) &&
                contract.lineItems.some(
                    ({ kind, sourceVersionId }) =>
                        kind === 'plan' && sourceVersionId === planVersionId,
                ),
        )
        .map(({ effectiveUntil }) => effectiveUntil ?? momentAfter(now));
    const last = ends.reduce<Date | null>((one, end) => (one && one >= end ? one : end), null);
    return last && last > momentAfter(now) ? momentAfter(now) : last;
}

/** The last moment before `at`, to the millisecond the stores keep. */
function justBefore(at: Date): Date {
    return new Date(at.getTime() - 1);
}

/**
 * The ends of bookings a change recorded, each with the earliest contract line
 * that names it — where the account credits it. An end no contract names yet
 * is left out: it is credited once one does (`endsNoContractNames`).
 */
function changeEndsOf(
    told: readonly SubscriptionNoticeRecord[],
    contracts: readonly SubscriptionContractRecord[],
): EndedAt[] {
    return coveredAddOnEndsOf(told).flatMap((end) => {
        const under = coveredAddOnLineOf(contracts, end.subscriptionBundleId, end.endedAt);
        return under
            ? [
                  {
                      subscriptionBundleId: end.subscriptionBundleId,
                      at: end.endedAt,
                      creditedUnder: { contractId: under.contract.id, lineId: under.line.id },
                  },
              ]
            : [];
    });
}

/**
 * Whether `charge` is an entry an end at `at` credits by: booked at the end,
 * whatever period it is for, since a period charged that starts after the end is
 * credited whole, from its own start.
 */
function isCreditedAt(charge: NewSubscriberCharge, at: Date): boolean {
    return (
        charge.bookedAt.getTime() === at.getTime() &&
        (charge.origin === 'credit' || charge.origin === 'reductionTakenBack')
    );
}

/**
 * What `input`, read as once `ending` has ended at `at`, credits for that and its
 * journal does not hold yet: what is booked at `at`, and what a booking among them
 * is credited from an earlier end of its own, which `input` names (`EndedByAMove`).
 */
function creditOfTheEnds(input: ChargeDerivationInput, ending: Ending, at: Date): CreditOfAnEnd {
    const charges = chargesNotWritten(input);
    const credits = new Set(charges.filter((charge) => isCreditedAt(charge, at)));
    for (const { subscriptionBundleId: id, at: endedAt } of input.ended ?? []) {
        if (id === null || !ending.includes(id) || endedAt >= at) continue;
        const from = charges.filter((charge) => isCreditedAt(charge, endedAt));
        for (const credit of chargesOfBookings(from, [id], input)) credits.add(credit);
    }
    return creditOf([...credits]);
}

/** What `credits` give back, net, as a positive amount, and in which currency. */
function creditOf(credits: readonly NewSubscriberCharge[]): CreditOfAnEnd {
    const cents = credits.reduce((sum, charge) => sum + toCents(charge.amountNet), 0);
    return { creditNet: cents === 0 ? 0 : -cents / 100, currency: credits[0]?.currency ?? null };
}
