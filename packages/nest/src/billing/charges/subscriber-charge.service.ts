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
} from '@saasicat/core';
import { columnsOfPeriodOpened, installationZoneOf, sumToCents, toCents } from '@saasicat/core';

import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../../subscription-contract/subscription-contract.tokens.js';
import { cancellationHasLanded } from '../../entitlement/landed-cancellation.js';
import { changeWaitedFor } from '../scheduled-change.js';
import { computeNextBundlePeriod, resolvePlanCalendar } from '../bundle-period.js';
import type { ProrationDto } from '../proration.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from '../contract-freeze.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { freezeHealedByTheJournal } from '../freeze-contract-after.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../subscription-bundles.tokens.js';
import { retiredBundleVersionsOf, retiredVersionsOf } from '../retirement-notices.js';
import { computeNextPeriod } from '../version-renewal.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    type PendingPlanQueryPort,
} from '../tenant-billing.tokens.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../../entitlement/entitlement.tokens.js';
import { FeatureWithdrawalContractService } from '../feature-withdrawal-contract.service.js';
import { isOutOfStep } from '../contract-ahead.js';
import { ContractAheadService } from '../contract-ahead.service.js';
import {
    bookingsTheContractMisses,
    contractNamingAnotherPlan,
    deriveDueCharges,
    deriveDueChargesWithSetOff,
    endsNoContractNames,
    type ChargeDerivationInput,
} from './charge-derivation.js';
import { comesOff, entryKeyOf, lineById } from './charge-entries.js';
import { contractsAsPriced } from './contracts-as-priced.js';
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

/** Who ends, and when: the subscription (null) or a booking by its id. */
interface EndingAt {
    readonly ending: readonly (string | null)[];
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
     * while a change is due, up to which a run writes those as well.
     */
    readonly awaitingRenewal: readonly NewSubscriberCharge[];
    /**
     * The date of the change that is due and not made, up to which both are
     * worked out; null where none is, and for a tenant without a contract, which
     * nothing is charged before or after it.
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
    ) {}

    /**
     * Writes every charge the tenant's records give rise to by `now` that is
     * not written yet, and returns those.
     *
     * Nothing is charged without a contract (a charge points at a contract
     * line), in a trial, before the plan's current window when the account is
     * still empty, for a period that starts after `now`, or for one that
     * starts on or after the date a cancellation takes effect. A period that
     * starts on or after the date a retirement moves the subscription waits
     * for the contract the move writes, and is charged at the replacement's
     * price once it exists (`SC-PRIC-062`); so does a booking's period from
     * the date an add-on retirement moves that booking (`SC-BUN-050`).
     *
     * And while a scheduled change is due and not made yet, no period that
     * starts on or after its date is charged, the add-ons' included: from
     * there the subscriber was shown another price, and the run that makes the
     * change charges what waited. So it does not matter whether the renewal or
     * that run comes first, nor how often the run fails in between. Where no
     * run makes changes (`pendingPlanQueryPort`), nothing is waited for.
     *
     * The periods before that date are charged also where no renewal has opened
     * them: they are the old plan's whatever comes, and the change closes those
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
        const rows = await this.rowsOf(tenantId);
        if (!rows) return [];
        const due = this.changeHoldingTheAccount(rows, now);
        if (!due) return this.record(rows, now, now);
        this.logger.log(
            `The account of tenant ${tenantId} waits for the change scheduled for ` +
                `${due.toISOString()}, which is due and not made yet: nothing is charged ` +
                'from that date on until it is.',
        );
        const charged = await this.record(rows, justBefore(due), now);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now))];
    }

    /**
     * Writes what is still to charge of the periods begun before `movesAt`, for
     * a change that opens a window of its own there: as `recordDueCharges`
     * does, but waiting for no scheduled change. The change made is that one,
     * or takes its place, and once the window has moved, a period left out
     * here is not found again.
     */
    async recordChargesBefore(tenantId: string, movesAt: Date): Promise<SubscriberChargeRecord[]> {
        const rows = await this.rowsOf(tenantId);
        return rows ? this.record(rows, justBefore(movesAt), new Date()) : [];
    }

    /**
     * Writes all the tenant's records give rise to by `now`, for whoever erases
     * the subscription next: what `recordDueCharges` writes, and after it the
     * periods it passes over because no renewal has opened them. Left to a
     * renewal, those would never be charged, since no row is left to renew.
     *
     * What a contract misses stays uncharged, since none is written any more once
     * the subscription has ended (`contractsNamingWhatRuns`).
     */
    async recordChargesBeforeErasing(
        tenantId: string,
        now: Date,
    ): Promise<SubscriberChargeRecord[]> {
        const charged = await this.recordDueCharges(tenantId, now);
        return [...charged, ...(await this.recordNotRenewed(tenantId, now))];
    }

    /**
     * Writes the charges by `now` of the periods the rows are behind with, up to
     * the date of a change that is due and not made. After `record`, since the
     * account of rows moved on begins with the window they moved to.
     */
    private async recordNotRenewed(tenantId: string, now: Date): Promise<SubscriberChargeRecord[]> {
        const rows = await this.rowsOf(tenantId);
        if (!rows) return [];
        const due = this.changeHoldingTheAccount(rows, now);
        const upTo = due ? justBefore(due) : now;
        const renewed = rowsOnceRenewed(rows, upTo);
        if (!renewed) return [];
        const contracts = await this.contracts.list({ tenantId });
        return this.write({ ...(await this.inputFrom(renewed, contracts, upTo)), readAt: now });
    }

    /**
     * The charges `recordDueCharges` would write at `now`, worked out by the
     * derivation that writes them and written nowhere: like it, none from the
     * date of a change on that is due and not made. Rejects where that cannot be
     * done, as while a row the account is derived from cannot be read. For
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
        const due = this.changeHoldingTheAccount(rows, now);
        const contracts = await this.contracts.list({ tenantId });
        const upTo = due ? justBefore(due) : now;
        const toCharge = async (asOf: AccountRows) => {
            const input = await this.inputFrom(asOf, contracts, upTo);
            return chargesNotWritten({ ...input, readAt: now });
        };
        const charges = await toCharge(rows);
        const written = [...rows.written, ...recordsOf(charges, upTo)];
        const renewed = rowsOnceRenewed(rows, upTo);
        const notRenewed = renewed ? await toCharge({ ...renewed, written }) : [];
        return {
            charges: due ? [...charges, ...notRenewed] : charges,
            awaitingRenewal: due ? [] : notRenewed,
            changeDueSince: contracts.length > 0 ? due : null,
        };
    }

    /** The date of the change the account of `rows` waits for at `now`, or null where it waits for none. */
    private changeHoldingTheAccount({ subscription }: AccountRows, now: Date): Date | null {
        return changeWaitedFor(
            subscription,
            now,
            installationZoneOf(this.settings),
            this.scheduledChanges !== null,
        );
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
     * Holds the tenant's account on `tx` until it ends, in the turn a run and a
     * cancellation take (`SC-PRIC-136`), for a change that reads what it will
     * cost and charges it (`recordDueChargesOn`) with nothing moved in between.
     * A tenant without a subscriber has no account to hold.
     */
    async holdAccountOf(tenantId: string, tx: TransactionContext): Promise<void> {
        const subscriber = await this.subscribers.findByTenantId(tenantId, tx);
        if (subscriber) await this.ledger.holdAccount(subscriber.id, tx);
    }

    /**
     * Writes on `tx`, whose caller holds the account (`holdAccountOf`), what a
     * run at `now` would charge of the records as `tx` reads them, the caller's
     * own writes included. A contract that misses something is not written
     * first, as `recordDueCharges` does: that is the next run's. Answers what
     * this call wrote.
     */
    async recordDueChargesOn(
        tenantId: string,
        now: Date,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const input = await this.inputAsItStands(tenantId, now, { tx });
        return input ? this.ledger.recordCharges(deriveDueCharges(input), tx) : [];
    }

    /**
     * What ending the subscription — named as null — or the bookings named at
     * `at` would credit, worked out by the derivation that writes it and
     * written nowhere: the unused rest of what was charged, net of the
     * reductions taken back with it, as a positive amount. The same for an end
     * at once and for an end because something now holds a booking whole:
     * where the credit is written changes nothing of how much it is.
     */
    async creditOfEnding(
        tenantId: string,
        ending: readonly (string | null)[],
        at: Date,
    ): Promise<{ creditNet: number; currency: string | null }> {
        const input = await this.inputAsItStands(tenantId, at, { ends: { ending, at } });
        return creditAt(input ? deriveDueCharges(input) : [], at);
    }

    /**
     * What a plan period opened at `at` finds of the account, worked out by the
     * derivation that writes it and written nowhere: what it sets off of the
     * period the subscription is in (`SC-PRIC-116`), that period's unused rest
     * from `at` at what it still costs, and what whoever opens it charges first
     * for the periods begun before `at` (`recordChargesBefore`). Both from one
     * read of the account, so the rest is the rest of what the other names.
     * Null where nothing can be charged.
     */
    async accountBeforeAPeriodOpenedAt(
        tenantId: string,
        at: Date,
    ): Promise<AccountBeforeAnOpening | null> {
        const account = await this.accountAsChargedBefore(tenantId, at);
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
        const account = await this.accountAsChargedBefore(tenantId, at, tx);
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
     * contract's own invoice, and named beside (`earlierContractNet`). What was
     * owed before the opening is in neither: it is an invoice of its own.
     */
    async chargesOfOpening(
        tenantId: string,
        opening: SubscriptionOpening,
        tx?: TransactionContext,
    ): Promise<ChargesOfAnOpening | null> {
        const at = opening.periodStart;
        const account = await this.accountAsChargedBefore(tenantId, at, tx);
        if (!account) return null;
        const { input, entries } = account;
        const contract = contractAsConcluded(opening.contract, at);
        const columns = columnsOfPeriodOpened(at, opening.periodEnd, opening.timeZone);
        const { charges, setOff } = deriveDueChargesWithSetOff({
            ...input,
            now: at,
            contracts: [...input.contracts, contract],
            contractsAsWritten: [...(input.contractsAsWritten ?? input.contracts), contract],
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
        };
    }

    /**
     * The account just before a period opens at `at`: what is written, and
     * what a run would still charge of the periods begun before, which the
     * change charges first (`recordChargesBefore`) — in `entries` with the
     * rest, and on its own in `notWritten`. Null where nothing can be charged.
     */
    private async accountAsChargedBefore(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<{
        input: ChargeDerivationInput;
        entries: (SubscriberChargeRecord | NewSubscriberCharge)[];
        notWritten: NewSubscriberCharge[];
    } | null> {
        const input = await this.inputAsItStands(tenantId, justBefore(at), { tx });
        if (!input) return null;
        const notWritten = chargesNotWritten(input);
        return { input, entries: [...input.written, ...notWritten], notWritten };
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
        const input = await this.inputAsItStands(tenantId, now);
        return input?.subscription.id === subscriptionId ? input : null;
    }

    /**
     * Everything the derivation reads beside `rows`; the contracts a booking, a
     * reduction or a booking's end by a change lacks are written first.
     */
    private async inputOfARun(
        rows: AccountRows,
        now: Date,
        readAt: Date,
    ): Promise<ChargeDerivationInput> {
        await this.recordWithdrawalReductions(rows.tenantId, rows.told, now);
        const contracts = await this.contractsNamingWhatRuns(rows, now, readAt);
        const inStep = await this.contractsInStep(rows, contracts, now);
        return { ...(await this.inputFrom(rows, inStep, now)), readAt };
    }

    /**
     * Everything the derivation reads, as it stands and nothing written; null
     * where nothing can be charged. `ends` reads the account as it would stand
     * had the subscription (null) or the bookings named ended at that moment.
     * Read on `tx` where the caller holds one.
     */
    private async inputAsItStands(
        tenantId: string,
        now: Date,
        { ends, tx }: { ends?: EndingAt; tx?: TransactionContext } = {},
    ): Promise<ChargeDerivationInput | null> {
        const rows = await this.rowsOf(tenantId, tx);
        if (!rows) return null;
        const contracts = await this.contracts.list({ tenantId }, tx);
        return this.inputFrom(rows, contracts, now, { ends, tx });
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
            contracts: contractsAsPriced(contracts),
            contractsAsWritten: contracts,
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

/**
 * `rows` as the job that renews periods leaves them at `now`, the subscription's
 * before its bookings', which join its window; null where it moves none.
 */
function rowsOnceRenewed(rows: AccountRows, now: Date): AccountRows | null {
    const billingCycle = planCycleOf(rows.subscription);
    const window = computeNextPeriod({ ...rows.subscription, billingCycle }, now);
    const subscription = { ...rows.subscription, ...window };
    const plan = {
        ...subscription,
        billingCycle,
        billingAnchorDay: subscription.billingAnchorDay ?? null,
        endsAt: endOf(subscription),
    };
    let hasMoved = window !== null;
    const bookings = rows.bookings.map((booking) => {
        const next = computeNextBundlePeriod(booking, plan, now);
        hasMoved ||= next !== null;
        return { ...booking, ...next };
    });
    return hasMoved ? { ...rows, subscription, bookings } : null;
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
function creditAt(
    charges: readonly NewSubscriberCharge[],
    at: Date,
): { creditNet: number; currency: string | null } {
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
