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
    VersionRetirementRepository,
} from '@saasicat/core';
import { columnsOfPeriodOpened, installationZoneOf, sumToCents, toCents } from '@saasicat/core';

import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../../subscription-contract/subscription-contract.tokens.js';
import { cancellationHasLanded } from '../../entitlement/landed-cancellation.js';
import { lastMomentRunning } from '../a-change-a-run-makes.js';
import { planStepWaitedForSince } from '../plan-steps-waited-for.js';
import {
    computeNextBundlePeriod,
    resolvePlanCalendar,
    type BundlePeriodWindow,
} from '../bundle-period.js';
import type { ProrationDto } from '../proration.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from '../contract-freeze.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { freezeHealedByTheJournal } from '../freeze-contract-after.js';
import { compareBookingIds } from '../booking-id-order.js';
import { StandingMoved } from '../booking-lock.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../subscription-bundles.tokens.js';
import {
    dueRetirementMovesOf,
    retiredBundleVersionsOf,
    retiredVersionsOf,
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
import {
    bookingsTheContractMisses,
    contractInForce,
    contractNamingAnotherPlan,
    deriveDueCharges,
    deriveDueChargesWithSetOff,
    endsNoContractNames,
    type ChargeDerivationInput,
} from './charge-derivation.js';
import { PERIOD_ORIGINS, comesOff, entryKeyOf, lineById } from './charge-entries.js';
import { chargesOfBookings } from './charges-of-bookings.js';
import { isAgreedToIn } from './contracts-as-priced.js';
import { openPeriodsOf } from './open-periods.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './subscriber-charge.tokens.js';
import {
    chargedPeriodRunningAt,
    setOffOfAPeriodOpenedAt,
    type ChargedPeriodRunning,
} from './period-set-off.js';
import { contractAsConcluded, recordsOf, type ContractNotYetWritten } from './unwritten-records.js';
import type { EndedAt } from './unused-rest-credits.js';
import { lineGrantsOf, withdrawalDaysOf } from './withdrawal-days.js';
import { coveredAddOnEndsOf, coveredAddOnLineOf } from '../covered-add-on-lines.js';
import { latestAgreementOf } from '../../subscription-contract/contract-agreement.js';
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

/** The rows an account is derived from beside its contracts. */
interface AccountRows {
    readonly tenantId: string;
    readonly subscriberId: string;
    readonly subscriptionId: string;
    readonly subscription: SubscriptionUsageRecord;
    readonly bookings: readonly SubscriptionBundleRecord[];
    readonly written: SubscriberChargeRecord[];
    readonly told: readonly SubscriptionNoticeRecord[];
}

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
     * What the opening moves at the same moment on the contracts before its
     * own, net and signed, positive where the subscriber owes it; null where
     * it moves nothing. It is on their invoices, and with `dueNet` makes
     * everything booked at that moment.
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
 * Which steps of the plan an account that is brought up to date waits for: a
 * scheduled change alone, or the move of a retirement as well. Whoever erases
 * the subscription waits for no move while a contract is in force: none comes
 * once it is gone, and what the account left out for one would never be charged.
 */
type WaitsFor = 'changes' | 'changes-and-moves';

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

/** What a plan period opened at a moment finds of the account before it. */
export interface AccountBeforeAnOpening {
    /** What the period sets off of the one it opens inside, net; 0 where it opens inside none charged. */
    readonly restNet: number;
    /** What is charged for the periods before it once it opens; null where nothing is. */
    readonly openPeriods: OpenPeriodsView<Date> | null;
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
     * contract to succeed after its date (`holdsForAMove`).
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
     * opens a transaction of its own for that, so it is not called inside one
     * that holds the subscriber's row.
     */
    async recordDueCharges(tenantId: string, now = new Date()): Promise<SubscriberChargeRecord[]> {
        return this.recordDue(tenantId, now, 'changes-and-moves');
    }

    /** `recordDueCharges`, waiting for the steps `waitsFor` says. */
    private async recordDue(
        tenantId: string,
        now: Date,
        waitsFor: WaitsFor,
    ): Promise<SubscriberChargeRecord[]> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return [];
        const due = await this.stepHoldingTheAccount(rows, now, { waitsFor });
        if (!due) return this.record(rows, now, now);
        this.logger.log(
            `The account of tenant ${tenantId} waits for the change of its plan of ` +
                `${due.toISOString()}, which is due and not made yet: nothing is charged ` +
                'from that date on until it is.',
        );
        const charged = await this.record(rows, justBefore(due), now);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now, { waitsFor }))];
    }

    /**
     * Writes what is still to charge of the periods begun before `movesAt`, for
     * a change that opens a window of its own there: as `recordDueCharges`
     * does, but waiting for no scheduled change. The change made is that one,
     * or takes its place.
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
    ): Promise<SubscriberChargeRecord[]> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return [];
        const readAt = new Date();
        const before = justBefore(movesAt);
        const charged = await this.record(rows, before, readAt);
        return [
            ...charged,
            ...(await this.recordNotRenewed(tenantId, readAt, { before, onMoved })),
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
     * the change finds it, once the add-on has ended and no move comes.
     */
    async recordChargesOfAddOnsBefore(
        tenantId: string,
        subscriptionBundleIds: readonly string[],
        endsAt: Date,
        onMoved?: BookingMoved,
    ): Promise<SubscriberChargeRecord[]> {
        if (subscriptionBundleIds.length === 0) return [];
        const before = justBefore(endsAt);
        const behindOf = (rows: AccountRows): OnlyBookings =>
            rows.subscription.status === 'TRIAL'
                ? []
                : bookingsBehind(rows, subscriptionBundleIds, before);
        const found = await this.rowsOf(tenantId);
        if (!found || behindOf(found).length === 0) return [];
        const readAt = new Date();
        // What a contract lacks is written before the turn is taken: it is a
        // transaction of its own.
        await this.contractsOfARun(found, before, readAt);
        return this.inTheAccountsTurn(tenantId, async (tx) => {
            const rows = await this.rowsOf(tenantId, tx);
            const only = rows ? behindOf(rows) : [];
            if (!rows || only.length === 0) return [];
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
     * What `recordChargesBefore` writes, on `tx`, a transaction the caller has
     * open and may hold the subscription on. In the account's turn, which `tx`
     * then holds until it ends. What a contract misses is not written first.
     */
    async recordChargesBeforeOn(
        tenantId: string,
        movesAt: Date,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        await this.holdAccountOf(tenantId, tx);
        const before = justBefore(movesAt);
        const rows = await this.rowsOf(tenantId, tx);
        if (!rows) return [];
        const charged = await this.recordAsItStands(rows, { upTo: before, tx });
        const behind = await this.notRenewedOf(tenantId, before, { before, tx });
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
     * does it wait for the move of a retirement under a contract in force
     * (`holdsForAMove`): the add-ons are charged beside the version retired, and
     * the plan from the date is not.
     *
     * What a contract misses stays uncharged, since none is written any more once
     * the subscription has ended (`contractsNamingWhatRuns`).
     */
    async recordChargesBeforeErasing(
        tenantId: string,
        now: Date,
    ): Promise<SubscriberChargeRecord[]> {
        const waitsFor = 'changes';
        const charged = await this.recordDue(tenantId, now, waitsFor);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now, { waitsFor }))];
    }

    /**
     * Writes the charges of the periods the rows, read at `now`, are behind with:
     * those begun by `before`, or, left out, by `now` and up to the date of a
     * step that is due and not made, of those `waitsFor` says. After `record`,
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
            waitsFor,
        }: { before?: Date; onMoved?: BookingMoved; waitsFor?: WaitsFor } = {},
    ): Promise<SubscriberChargeRecord[]> {
        return this.inTheAccountsTurn(tenantId, async (tx) => {
            const behind = await this.notRenewedOf(tenantId, now, { before, waitsFor, tx });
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
        { before, waitsFor, tx }: { before?: Date; waitsFor?: WaitsFor; tx?: TransactionContext },
    ): Promise<NotRenewed | null> {
        const rows = await this.rowsOf(tenantId, tx);
        if (!rows) return null;
        const due = before ? null : await this.stepHoldingTheAccount(rows, now, { waitsFor, tx });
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
        { rows: { subscription, subscriptionId }, opened }: Pick<NotRenewed, 'rows' | 'opened'>,
        { onMoved, tx }: { onMoved?: BookingMoved; tx?: TransactionContext },
    ): Promise<void> {
        if (subscription.status === 'TRIAL') return;
        const inTheirOrder = [...opened].sort((a, b) =>
            compareBookingIds(a.booking.id, b.booking.id),
        );
        for (const { booking, window } of inTheirOrder) {
            const input = {
                subscriptionId,
                whileCancellation: booking,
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
     * date of a scheduled change on that is due and not made. It waits for the
     * move of a retirement as whoever erases the subscription does
     * (`recordChargesBeforeErasing`). Rejects where that cannot be done, as
     * while a row the account is derived from cannot be read. For
     * whoever has to know it without charging anything, such as the preview of a
     * deletion that takes the account along (`SC-PRIV-033`, `SC-ADM-077`).
     *
     * Beside them, what waits for a renewal: but for the time before a change
     * that is due, a period is charged only once a row names it, or a later one,
     * so where the job that renews stopped, a run passes over what the job has
     * left out. The rows are read as the job would leave them, and the same
     * derivation says what a run would then write.
     *
     * The contracts are read as they stand. A contract that misses something is
     * written by the run before it charges, so what waits for that is not here.
     */
    async workOutDueCharges(tenantId: string, now: Date): Promise<DueChargesWorkedOut> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return NOTHING_DUE;
        const due = await this.stepHoldingTheAccount(rows, now, { waitsFor: 'changes' });
        const contracts = await this.contracts.list({ tenantId });
        const upTo = due ? justBefore(due) : now;
        const { ofTheirWindows, notRenewed } = await this.owedBy(rows, contracts, upTo, {
            readAt: now,
        });
        return {
            charges: due ? [...ofTheirWindows, ...notRenewed] : ofTheirWindows,
            awaitingRenewal: due ? [] : notRenewed,
            changeDueSince: contracts.length > 0 ? this.changeWaitedForSince(rows, now) : null,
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
        const written = [...rows.written, ...recordsOf(windows, upTo)];
        const next = await inputOf({ ...renewed.rows, written });
        const notRenewed = meant(chargesNotWritten(next), next);
        return { input, ofTheirWindows, notRenewed, opened: renewed.opened };
    }

    /** Since when the change the subscriber scheduled is due at `now` that a run is still to make, or null. */
    private changeWaitedForSince({ subscription }: AccountRows, now: Date): Date | null {
        return planStepWaitedForSince(subscription, [], now, {
            changesAreMade: this.scheduledChanges !== null,
            movesAreWaitedFor: false,
            timeZone: installationZoneOf(this.settings),
        });
    }

    /**
     * Since when the account of `rows` waits at `now` for a step of the plan
     * that a run is still to make (`planStepWaitedForSince`), or null where it
     * waits for none. Read on `tx` where the caller holds one.
     */
    private async stepHoldingTheAccount(
        { tenantId, subscription, told }: AccountRows,
        now: Date,
        {
            waitsFor = 'changes-and-moves',
            tx,
        }: { readonly waitsFor?: WaitsFor; readonly tx?: TransactionContext } = {},
    ): Promise<Date | null> {
        const moves = this.retirements ? dueRetirementMovesOf(told, subscription, now) : [];
        const since = new Date(
            Math.min(...moves.map(({ effectiveAt }) => Date.parse(effectiveAt))),
        );
        const movesAreWaitedFor =
            moves.length > 0 &&
            (await this.holdsForAMove({ tenantId, subscription }, now, { since, waitsFor, tx }));
        return planStepWaitedForSince(subscription, told, now, {
            changesAreMade: this.scheduledChanges !== null,
            movesAreWaitedFor,
            timeZone: installationZoneOf(this.settings),
        });
    }

    /**
     * Whether the account waits at `now` for the move of a retirement due since
     * `since`: where a contract is in force for a run to make it under, or was
     * as the subscription ended, unless the caller waits for no move
     * (`waitsFor`).
     *
     * And, whoever asks, where the tenant was under a contract since then that
     * ended while the subscription ran on. Nothing prices the plan from the date
     * on until the move is made under the next contract, so no add-on is charged
     * beside the version left either. Where none follows, both stay uncharged.
     *
     * Not where the subscription was ended at once, and its contract with it: no
     * move comes, and the add-ons are charged as they ran.
     */
    private async holdsForAMove(
        { tenantId, subscription }: Pick<AccountRows, 'tenantId' | 'subscription'>,
        now: Date,
        {
            since,
            waitsFor,
            tx,
        }: { readonly since: Date; readonly waitsFor: WaitsFor; readonly tx?: TransactionContext },
    ): Promise<boolean> {
        const at = lastMomentRunning(subscription, now);
        if (await this.contracts.findActiveByTenantId(tenantId, at, tx)) {
            return waitsFor === 'changes-and-moves';
        }
        const contracts = await this.contracts.list({ tenantId }, tx);
        if (cancellationHasLanded(subscription, now) && contractInForce(contracts, at)) {
            return false;
        }
        return isAgreedToIn(contracts, { start: since, end: now });
    }

    /** Writes every charge `rows`, read at `readAt`, give rise to by `now` that is not written yet. */
    private async record(
        rows: AccountRows,
        now: Date,
        readAt: Date,
    ): Promise<SubscriberChargeRecord[]> {
        return this.write(await this.inputOfARun(rows, now, readAt));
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
        const rows = await this.rowsOf(tenantId, tx);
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
        const rows = await this.rowsOf(tenantId, tx);
        if (!rows) return [];
        const due = await this.stepHoldingTheAccount(rows, now, { tx });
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
     * where the credit is written changes nothing of how much it is.
     *
     * `chargesBefore` says that whoever ends them charges first what is owed for
     * the periods begun before `at` (`recordChargesBefore`), those no renewal has
     * opened included: only then is the rest of such a period credited. Left
     * out, a period nobody charges is not, since it would be paid back unpaid.
     * So is none of an add-on from the date of a step of the plan on that a run
     * is still to make: the account waits for that step, and an end that leaves
     * it due is credited nothing of what it has not charged. The end of the
     * subscription calls such a step off.
     */
    async creditOfEnding(
        tenantId: string,
        ending: Ending,
        at: Date,
        { chargesBefore = false }: { chargesBefore?: boolean } = {},
    ): Promise<CreditOfAnEnd> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return creditAt([], at);
        const staysDue =
            chargesBefore || ending.includes(null)
                ? null
                : await this.stepHoldingTheAccount(rows, at);
        const contracts = await this.contracts.list({ tenantId });
        const upTo = staysDue ? justBefore(staysDue) : at;
        const input = await this.inputFrom(rows, contracts, upTo, { ends: { ending, at } });
        const charged = chargesBefore
            ? await this.accountAsChargedBefore(tenantId, at, { ending })
            : null;
        const written = charged ? recordsOf(charged.entries, at) : input.written;
        return creditAt(deriveDueCharges({ ...input, readAt: at, written }), at);
    }

    /**
     * What each of the add-ons `ending` credits as it ends at `at`, and what is
     * charged for them on invoices of its own: before the change by whoever ends
     * them (`recordChargesOfAddOnsBefore`), and right after it what waited for
     * the add-on's own move, which its end calls off. Worked out by the
     * derivation that writes both, and written nowhere. From one read of the
     * account, so the rest credited is the rest of what the other names. Null
     * where nothing can be charged.
     */
    async accountBeforeAddOnsEndAt(
        tenantId: string,
        ending: readonly AddOnThatEnds[],
        at: Date,
    ): Promise<AccountBeforeAddOnsEnd | null> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return null;
        const contracts = await this.contracts.list({ tenantId });
        const ids = ending.map((addOn) => addOn.subscriptionBundleId);
        const behind = bookingsBehind(rows, ids, justBefore(at));
        const only = [...behind, ...bookingsAheadOfThePlan(rows, ids)];
        const charged = await this.asChargedBefore(rows, contracts, at, { only, ending: ids });
        const written = recordsOf(charged.entries, at);
        const credits = new Map<string, CreditOfAnEnd>();
        for (const id of ids) {
            const ends = { ending: [id], at };
            const input = await this.inputFrom({ ...rows, written }, contracts, at, { ends });
            credits.set(id, creditAt(deriveDueCharges(input), at));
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
     * for the periods begun before `at` (`recordChargesBefore`). Both from one
     * read of the account, so the rest is the rest of what the other names.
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
     * nobody has charged yet of the time before the opening is in neither: it
     * is invoiced on its own, and named in `openPeriods`.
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
                moved.length > 0 ? sumToCents(...moved.map((charge) => charge.amountNet)) : null,
            openPeriods: openPeriodsOf(notWritten),
        };
    }

    /**
     * The account just before a period opens at `at`: what is written, and
     * what the change charges first of the periods begun before
     * (`recordChargesBefore`), whether or not a renewal has opened them — in
     * `entries` with the rest, and on its own in `notWritten`. The rows in
     * `input` are as they stand, since the change moves them from there. Null
     * where nothing can be charged.
     */
    private async accountAsChargedBefore(
        tenantId: string,
        at: Date,
        { tx, ending }: ReadBeforeAChange,
    ): Promise<AccountAsCharged | null> {
        const rows = await this.rowsOf(tenantId, tx);
        if (!rows) return null;
        const contracts = await this.contracts.list({ tenantId }, tx);
        return this.asChargedBefore(rows, contracts, at, { tx, ending });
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
            entries: [...rows.written, ...recordsOf(ofTheirWindows, before), ...notRenewed],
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
        const rows = await this.rowsOf(tenantId);
        if (rows?.subscriptionId !== subscriptionId) return null;
        return this.inputFrom(rows, await this.contracts.list({ tenantId }), now);
    }

    /** Everything the derivation reads beside `rows`, the contracts `contractsOfARun` answers. */
    private async inputOfARun(
        rows: AccountRows,
        now: Date,
        readAt: Date,
    ): Promise<ChargeDerivationInput> {
        const contracts = await this.contractsOfARun(rows, now, readAt);
        return { ...(await this.inputFrom(rows, contracts, now)), readAt };
    }

    /**
     * The tenant's contracts; those a booking, a reduction or a booking's end by
     * a change lacks are written first.
     */
    private async contractsOfARun(
        rows: AccountRows,
        now: Date,
        readAt: Date,
    ): Promise<readonly SubscriptionContractRecord[]> {
        await this.recordWithdrawalReductions(rows.tenantId, rows.told, now);
        const contracts = await this.contractsNamingWhatRuns(rows, now, readAt);
        return this.contractsInStep(rows, contracts, now);
    }

    /** What the account is made of beside its contracts; null without a subscription or a subscriber. */
    private async rowsOf(tenantId: string, tx?: TransactionContext): Promise<AccountRows | null> {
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
        }: AccountRows,
        contracts: readonly SubscriptionContractRecord[],
        now: Date,
        { ends: end, tx }: { ends?: EndingAt; tx?: TransactionContext } = {},
    ): Promise<ChargeDerivationInput> {
        const endedHere = (bookingId: string | null) =>
            end !== undefined && end.ending.includes(bookingId);
        const withdrawalInputs = await this.withdrawalInputsOf(told, tx);
        const ended = [
            ...(withdrawalInputs.ended ?? []),
            ...changeEndsOf(told, contracts),
            ...(end?.ending.map((subscriptionBundleId) => ({ subscriptionBundleId, at: end.at })) ??
                []),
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
            retired: retiredVersionsOf(told),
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
     * The tenant's contracts, written once more where the one in force misses
     * a running booking, names another plan version than the one bound or
     * another rhythm than the one billed in, or took effect before a booking a
     * change ended and no contract names that end.
     *
     * A booking writes its contract after it is saved, and a failure there does
     * not undo the booking; an onboarding whose contract the store failed to
     * write stands as well, and so does a change an application wrote itself.
     * The booking would then stay uncharged for good, since a charge points at
     * a contract line, the plan would be charged at the version left or not at
     * all (`SC-PRIC-145`), and an add-on the change ended would never be
     * credited its rest — so the journal writes the contract the way the
     * change would have. A failure here is logged and the rest is charged: the
     * next call tries again.
     *
     * What is bound and billed is compared as of `readAt`, when it was read,
     * though the account may be brought up to an earlier `now`.
     */
    private async contractsNamingWhatRuns(
        { tenantId, subscription, bookings, told }: AccountRows,
        now: Date,
        readAt: Date,
    ): Promise<SubscriptionContractRecord[]> {
        const contracts = await this.contracts.list({ tenantId });
        const missed = bookingsTheContractMisses(contracts, bookings, now);
        const stale = contractNamingAnotherPlan(
            contracts,
            {
                planVersionId: subscription.planVersion?.id ?? null,
                billingCycle: planCycleOf(subscription),
            },
            readAt,
        );
        const uncredited = endsNoContractNames(contracts, bookings, coveredAddOnEndsOf(told), now);
        if (
            (missed.length === 0 && !stale && uncredited.length === 0) ||
            !this.freeze ||
            subscription.status === 'TRIAL' ||
            cancellationHasLanded(subscription, now)
        ) {
            return contracts;
        }
        // The contract records what the subscriber agreed to by the latest of
        // these bookings, as the freeze of that booking would have.
        await freezeHealedByTheJournal(
            this.freeze,
            tenantId,
            {
                plan: subscription.planVersion.planId,
                cycle: planCycleOf(subscription),
                effectiveFrom: stale ? changeMissedFrom(stale, subscription, readAt) : now,
                endsAt: endOf(subscription),
                agreed: latestAgreementOf(missed),
                // Written in nobody's place: it heals the contract in force,
                // and writes none where that ended since it was read.
                onlyAsSuccessor: true,
            },
            `what the contract in force misses (${missed.length} booking(s)` +
                `${stale ? ', the plan version bound or its rhythm' : ''}` +
                `${uncredited.length > 0 ? `, ${uncredited.length} add-on(s) a change ended` : ''})`,
            this.logger,
        );
        return this.contracts.list({ tenantId });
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
        contracts: SubscriptionContractRecord[],
        now: Date,
    ): Promise<SubscriptionContractRecord[]> {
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

/** The last moment before `at`, to the millisecond the stores keep. */
function justBefore(at: Date): Date {
    return new Date(at.getTime() - 1);
}

/**
 * When the change the contract in force misses took effect, as far as the
 * records tell: the window it opened, where that began after the contract —
 * onboarding and a scheduled change open one at the moment they are written —
 * and otherwise now. The contract written for it then prices the window the
 * change opened, at the version it bound, and not the one it left. The row still
 * holds that window at a renewal that comes late, because a renewal charges
 * before it moves the window.
 */
function changeMissedFrom(
    stale: Pick<SubscriptionContractRecord, 'effectiveFrom'>,
    subscription: SubscriptionUsageRecord,
    now: Date,
): Date {
    const opened = subscription.currentPeriodStart;
    return opened !== null && opened > stale.effectiveFrom && opened <= now ? opened : now;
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

/** What the entries of an end at `at` credit, net, as a positive amount, and in which currency. */
function creditAt(charges: readonly NewSubscriberCharge[], at: Date): CreditOfAnEnd {
    // Booked at the end, whatever period each credits: a period charged that
    // starts after the end is credited whole, from its own start.
    const credits = charges.filter(
        (charge) =>
            charge.bookedAt.getTime() === at.getTime() &&
            (charge.origin === 'credit' || charge.origin === 'reductionTakenBack'),
    );
    const cents = credits.reduce((sum, charge) => sum + toCents(charge.amountNet), 0);
    return { creditNet: cents === 0 ? 0 : -cents / 100, currency: credits[0]?.currency ?? null };
}
