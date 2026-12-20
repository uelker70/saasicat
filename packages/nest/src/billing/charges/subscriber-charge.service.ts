import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
    BillingCycle,
    EndedAtOnceNotice,
    FeatureWithdrawalRepository,
    NewSubscriberCharge,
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
    TransactionRunner,
} from '@saasicat/core';
import { toCents } from '@saasicat/core';

import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../../subscription-contract/subscription-contract.tokens.js';
import { cancellationHasLanded } from '../../entitlement/landed-cancellation.js';
import { resolvePlanCalendar } from '../bundle-period.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from '../contract-freeze.tokens.js';
import { freezeHealedByTheJournal } from '../freeze-contract-after.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../subscription-bundles.tokens.js';
import { retiredBundleVersionsOf, retiredVersionsOf } from '../retirement-notices.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from '../tenant-billing.tokens.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../../entitlement/entitlement.tokens.js';
import { FeatureWithdrawalContractService } from '../feature-withdrawal-contract.service.js';
import {
    bookingsTheContractMisses,
    contractMissingTheBoundVersion,
    deriveDueCharges,
    endsNoContractNames,
    type ChargeDerivationInput,
} from './charge-derivation.js';
import { entryKeyOf } from './charge-entries.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './subscriber-charge.tokens.js';
import { setOffOfAPeriodOpenedAt } from './period-set-off.js';
import type { EndedAt } from './unused-rest-credits.js';
import {
    coveredAddOnEndOf,
    coveredAddOnLineOf,
    type CoveredAddOnEnd,
} from '../covered-add-on-lines.js';
import { latestAgreementOf } from '../../subscription-contract/contract-agreement.js';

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
     * A window that moved on before anything charged it is not charged
     * afterwards, so a job that renews periods calls this before it moves a
     * window, and moves it only when the call succeeded.
     *
     * The journal it derives from is read again in the turn of the
     * subscriber's account, which a cancellation takes as well
     * (`SC-PRIC-119`): what an end credits is the rest at what the period
     * costs once a cancellation under way has written what it corrects. It
     * opens a transaction of its own for that, so it is not called inside one
     * that holds the subscriber's row.
     */
    async recordDueCharges(tenantId: string, now = new Date()): Promise<SubscriberChargeRecord[]> {
        const input = await this.inputOf(tenantId, now, { writesContracts: true });
        if (!input) return [];
        if (!this.transactions) return this.ledger.recordCharges(deriveDueCharges(input));
        return this.transactions.run(async (tx) => {
            await this.ledger.holdAccount(input.subscriberId, tx);
            const written = await this.ledger.listBySubscription(input.subscription.id, tx);
            return this.ledger.recordCharges(deriveDueCharges({ ...input, written }), tx);
        });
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
        const input = await this.inputOf(tenantId, at, {
            writesContracts: false,
            ends: { ending, at },
        });
        return creditAt(input ? deriveDueCharges(input) : [], at);
    }

    /**
     * What a plan period opened at `at` would set off of the one the
     * subscription is in, worked out by the derivation that writes it and
     * written nowhere (`SC-PRIC-116`): that period's unused rest from `at`, at
     * what it still costs, net. A period begun before `at` and not charged
     * yet counts as the change charges it first (`recordChargesBefore`). 0
     * where `at` falls inside no period charged; null where nothing can be
     * charged.
     */
    async restSetOffAt(tenantId: string, at: Date): Promise<number | null> {
        const before = new Date(at.getTime() - 1);
        const input = await this.inputOf(tenantId, before, { writesContracts: false });
        if (!input) return null;
        const written = new Set(input.written.map(entryKeyOf));
        const due = deriveDueCharges(input).filter((charge) => !written.has(entryKeyOf(charge)));
        const setOff = setOffOfAPeriodOpenedAt(input, [...input.written, ...due], at);
        return (setOff?.restCents ?? 0) / CENTS;
    }

    /**
     * Everything a run at `now` would read of the account of
     * `subscriptionId`, nothing written: what a cancellation moves the
     * reductions of a period by (`SC-PRIC-119`). Null where no run reaches that
     * subscription any more — its tenant is deleted, or on another one.
     */
    async readAccount(
        tenantId: string,
        subscriptionId: string,
        now: Date,
    ): Promise<ChargeDerivationInput | null> {
        const input = await this.inputOf(tenantId, now, { writesContracts: false });
        return input?.subscription.id === subscriptionId ? input : null;
    }

    /**
     * Everything the derivation reads, or null where nothing can be charged.
     * Contracts a booking, a reduction or a booking's end by a change lacks are
     * written first where `writesContracts` says so; a preview writes nothing.
     * `ends` reads the account as it would stand had the subscription (null)
     * or the bookings named ended at that moment.
     */
    private async inputOf(
        tenantId: string,
        now: Date,
        options: {
            writesContracts: boolean;
            ends?: { ending: readonly (string | null)[]; at: Date };
        },
    ): Promise<ChargeDerivationInput | null> {
        const subscription = await this.subscriptions.findForTenant(tenantId);
        if (!subscription?.id) return null;
        const subscriber = await this.subscribers.findByTenantId(tenantId);
        if (!subscriber) return null;
        const [bookings, written, told] = await Promise.all([
            this.bookings?.listBySubscription(subscription.id) ?? [],
            this.ledger.listBySubscription(subscription.id),
            this.notices?.listForSubscription(subscription.id) ?? [],
        ]);
        let contracts: SubscriptionContractRecord[];
        if (options.writesContracts) {
            await this.recordWithdrawalReductions(tenantId, told, now);
            contracts = await this.contractsNamingWhatRuns(
                tenantId,
                subscription,
                bookings,
                told,
                now,
            );
        } else {
            contracts = await this.contracts.list({ tenantId });
        }
        const end = options.ends;
        const endedHere = (bookingId: string | null) =>
            end !== undefined && end.ending.includes(bookingId);
        const withdrawalInputs = await this.withdrawalInputsOf(told);
        const ended = [
            ...(withdrawalInputs.ended ?? []),
            ...changeEndsOf(told, contracts),
            ...(end?.ending.map((subscriptionBundleId) => ({ subscriptionBundleId, at: end.at })) ??
                []),
        ];
        return {
            now,
            subscriberId: subscriber.id,
            subscription: {
                id: subscription.id,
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
    ): Promise<Pick<ChargeDerivationInput, 'withdrawals' | 'ended' | 'lineGrants'>> {
        const reachedBy = new Set(
            told
                .filter((record) => record.kind === 'feature-withdrawn')
                .map((record) => record.subject),
        );
        if (reachedBy.size === 0 || !this.featureWithdrawals) return {};
        const withdrawals = (await this.featureWithdrawals.list())
            .filter((withdrawal) => reachedBy.has(withdrawal.id))
            .map(({ id, featureKey, effectiveFrom, liftedFrom, liftedAt }) => ({
                id,
                featureKey,
                effectiveFrom,
                liftedFrom,
                liftedAt,
            }));
        const endedAtOnce = told
            .filter((record) => record.kind === 'ended-at-once')
            .map((record) => record.content as EndedAtOnceNotice)
            .map((notice) => ({
                subscriptionBundleId: notice.subscriptionBundleId,
                at: new Date(notice.endedAt),
            }));
        const entitlements = this.entitlements;
        return {
            withdrawals,
            ended: endedAtOnce,
            ...(entitlements
                ? {
                      lineGrants: (line, featureKey) =>
                          entitlements
                              .withReplacements(new Set(line.featuresSnapshot))
                              .has(featureKey),
                  }
                : {}),
        };
    }

    /**
     * The tenant's contracts, written once more where the one in force misses
     * a running booking, names another plan version than the one bound, or
     * took effect before a booking a change ended and no contract names that
     * end.
     *
     * A booking writes its contract after it is saved, and a failure there does
     * not undo the booking; an onboarding whose contract the store failed to
     * write stands as well, and so does a plan change that could not be put
     * back. The booking would then stay uncharged for good, since a charge
     * points at a contract line, the plan would be charged at the version
     * left (`SC-PRIC-105`), and an add-on the change ended would never be
     * credited its rest — so the journal writes the contract the way the
     * change would have. A failure here is logged and the rest is charged: the
     * next call tries again.
     */
    private async contractsNamingWhatRuns(
        tenantId: string,
        subscription: SubscriptionUsageRecord,
        bookings: readonly SubscriptionBundleRecord[],
        told: readonly SubscriptionNoticeRecord[],
        now: Date,
    ): Promise<SubscriptionContractRecord[]> {
        const contracts = await this.contracts.list({ tenantId });
        const missed = bookingsTheContractMisses(contracts, bookings, now);
        const stale = contractMissingTheBoundVersion(
            contracts,
            subscription.planVersion?.id ?? null,
            now,
        );
        const uncredited = endsNoContractNames(contracts, bookings, endsByChangeOf(told), now);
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
                effectiveFrom: stale ? changeMissedFrom(stale, subscription, now) : now,
                endsAt: endOf(subscription),
                agreed: latestAgreementOf(missed),
            },
            `what the contract in force misses (${missed.length} booking(s)` +
                `${stale ? ', the plan version bound' : ''}` +
                `${uncredited.length > 0 ? `, ${uncredited.length} add-on(s) a change ended` : ''})`,
            this.logger,
        );
        return this.contracts.list({ tenantId });
    }
}

/**
 * When the change the contract in force misses took effect, as far as the
 * records tell: the window it opened, where that began after the contract —
 * onboarding and a scheduled change open one at the moment they are written —
 * and otherwise now. The contract written for it then prices the window the
 * change opened, at the version it bound, and not the one it left.
 */
function changeMissedFrom(
    stale: SubscriptionContractRecord,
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
    return endsByChangeOf(told).flatMap((end) => {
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

/** The ends of bookings a change recorded, as their records can be read. */
function endsByChangeOf(told: readonly SubscriptionNoticeRecord[]): CoveredAddOnEnd[] {
    return told
        .filter((record) => record.kind === 'add-on-ended-by-change')
        .flatMap((record) => {
            const end = coveredAddOnEndOf(record.content);
            return end ? [end] : [];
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
