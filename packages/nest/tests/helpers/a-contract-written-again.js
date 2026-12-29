// A subscription paid for a while whose contract is written again: by the
// operator who carries a renamed feature into it, by the announcement that a
// feature is withdrawn, or by the freeze a change of its bookings asks for. The
// contract, and what the account asks for the first period it prices, over the
// platform's own services and stores kept in memory.

import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import {
    ContractRefreshService,
    FeatureWithdrawalContractService,
} from '../../dist/billing/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';

import { anAccount, cancelledOwing, discountLine, line, utc } from './charge-journal.js';
import { bookingStore, contractFreezeOver, entitlementsOf } from './covered-add-ons.js';
import { discountsOverAccount } from './discounts-as-charged.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';
import { boundPlanVersion } from './subscription-fixtures.js';
import { subscribersFor } from './subscribers.js';

const OPERATOR = { userId: 'user-ops', email: 'ops@example.com', source: 'cli', context: 'host' };
const HOUR = 3_600_000;

export const sumOf = (charges) =>
    charges.reduce((cents, charge) => cents + toCents(charge.amountNet), 0) / 100;
/** `months` after `day`, on the last day of a month that has no such day. */
const monthsAfter = (day, months) => {
    const [year, month] = [day.getUTCFullYear(), day.getUTCMonth() + months];
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day.getUTCDate(), lastDay)));
};

export const promotion = (on, net, value, type = 'intro') => ({
    id: `promotion-${on}`,
    type,
    value,
    label: 'Promotion',
    resolvedAmountNet: net,
    appliesTo: [on],
    billingCycle: 'monthly',
});
const forMonths = (on, net, months) => promotion(on, net, { price: 0, months });
export const onPlan = (net, months) => forMonths('STANDARD', net, months);
export const onDms = (net, months) => forMonths('DMS', net, months);
export const agreed = (...promotions) =>
    discountLine(sumOf(promotions.map((one) => ({ amountNet: one.resolvedAmountNet }))), {
        promotions,
    });
export const codeFor = (net, durationType, durationValue) =>
    discountLine(net, {
        promoCode: { code: 'CODE', durationType, durationValue, resolvedAmountNet: net },
    });
const held = (on, net, until) =>
    line('discount', 'retirement-hold:r-1', -net, {
        metadata: {
            generated: true,
            source: 'retirement',
            priceHold: {
                retirementId: 'r-1',
                ...on,
                until: utc(until).toISOString(),
                resolvedAmountNet: net,
            },
        },
    });
export const dmsHeld = (net, until, subscriptionBundleId = 'booking-1') =>
    held({ subscriptionBundleId, bundleVersionId: 'bv-dms' }, net, until);
export const planHeld = (net, until, planVersionId = 'pv-standard') =>
    held({ planVersionId }, net, until);

export const contractsOver = async (account) => {
    const { service: subscribers } = await subscribersFor(['t1']);
    return new SubscriptionContractService(account.contracts, subscribers);
};

/** The plan of the subscription, as the freeze reads it from the catalogue. */
const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: {},
    features: ['EXPORT'],
};
const PLANS = {
    catalog: { currency: 'EUR', vatRate: 19, plans: [STANDARD] },
    boundVersionOf: () => boundPlanVersion(STANDARD),
};

/** What a withdrawal reduces, by the item it is on: the line told of, and the feature it lost. */
const REDUCED = {
    plan: { featureKey: 'EXPORT', reached: { line: 'plan', key: 'STANDARD' } },
    dms: {
        featureKey: 'DMS',
        reached: { line: 'bundle', key: 'DMS', subscriptionBundleId: 'booking-1' },
    },
};

/** The line a contract records for `fw-1`, which takes `net` a period off the plan or DMS. */
export function reductionLine({ net, on = 'plan', cycle = 'monthly' }) {
    const { subscriptionBundleId = null, ...reached } = REDUCED[on].reached;
    const reduces = subscriptionBundleId ?? `plan:STANDARD:${cycle.toUpperCase()}`;
    return line('discount', `feature-withdrawal:fw-1:${reduces}`, -net, {
        billingCycle: cycle,
        metadata: {
            generated: true,
            source: 'feature-withdrawal',
            reduction: { withdrawalId: 'fw-1', ...reached, subscriptionBundleId, amountNet: net },
        },
    });
}

/** The feature of the plan or of DMS withdrawn from `from`, which takes `net` a period off it. */
export function withdrawnFrom(account, { from, net, on, cycle }) {
    const { featureKey, reached } = REDUCED[on];
    const withdrawal = account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey,
        effectiveFrom: from,
        liftedFrom: null,
        liftedAt: null,
    });
    account.told.at(-1).content = {
        kind: 'feature-withdrawn',
        withdrawalId: 'fw-1',
        featureKey,
        featureLabel: 'Export',
        lines: [
            {
                label: reached.key,
                subscriptionBundleId: null,
                ...reached,
                billingCycle: cycle.toUpperCase(),
                reductionNet: net,
            },
        ],
    };
    return withdrawal;
}

/** What writes a contract of `account` again at `at`. */
const WRITERS = {
    async announcement(account, { at, ledger }) {
        const written = await (await reductionsOver(account, ledger)).recordReductions('t1', at);
        assert.equal(written, 'written');
    },
    refresh: refreshed,
    async freeze(account, { at, ledger }) {
        const freeze = contractFreezeOver(
            account,
            bookingStore(account),
            entitlementsOf(account, PLANS),
            PLANS,
            { reductions: await reductionsOver(account, ledger), ledger },
        );
        await freeze.freezeOnPlanChange('t1', 'STANDARD', account.subscription.billingCycle, at);
    },
};

export async function reductionsOver(account, ledger) {
    const contracts = await contractsOver(account);
    return new FeatureWithdrawalContractService(
        { list: async () => account.withdrawals },
        account.notices,
        { findForTenant: async () => account.subscription },
        contracts,
        NOTHING_CACHED,
        discountsOverAccount(contracts, account, ledger),
        { listBySubscription: async () => account.bookings },
    );
}

/** The freeze of a tenant whose activations have their contracts. */
const OWES_NONE = { writeContractDue: async () => false };

/**
 * The operator writes the contract in force at `at` again, in `mode`: with a
 * renamed feature carried into it, or composed in full by `freeze`.
 */
export async function askedToRefresh(
    account,
    { at, ledger, renamed = 'EXPORT_ALL', mode = 'features', freeze = OWES_NONE },
) {
    const contracts = await contractsOver(account);
    const { subscription } = account;
    const [outcome] = await new ContractRefreshService(
        contracts,
        {
            ...NOTHING_CACHED,
            contractFeaturesFor: async () => ({
                planVersionId: subscription.planVersion.id,
                features: new Set([renamed]),
            }),
            withReplacements: (features) => features,
        },
        { findForTenant: async () => subscription },
        { current: async () => ({ plans: [] }) },
        freeze,
        discountsOverAccount(contracts, account, ledger),
    ).apply({}, mode, OPERATOR, at);
    return outcome;
}

/** The operator carries a renamed feature into the contract in force at `at`. */
export async function refreshed(account, asked) {
    const outcome = await askedToRefresh(account, asked);
    assert.equal(outcome.refusal, null);
    return outcome;
}

/**
 * A subscription paid since `starts`, its contract concluded with `lines`,
 * charged month by month until `at`, when `by` writes the contract again: that
 * contract, and what the account asks for the first period it prices. With
 * `again`, an offer with those discounts was concluded a fortnight in, and with
 * `andAgain` another one the day after. With
 * `owing`, the invoice of the period that runs was cancelled on its first day,
 * and the plan is owed at that much of its price. With `rebookedOn`, DMS ended
 * then, and was booked again.
 *
 * `reduction` is a feature withdrawn that takes `net` a period off the plan, or
 * off DMS with `on`, from the day the contract prices or `from`, and until
 * `until`, which is known just before the contract is written. It is announced
 * then; one already `recorded` was announced before the contract was concluded.
 * `features` are what the plan's version grants.
 */
export async function writtenAgain({
    at,
    starts = utc('2026-01-01'),
    paidFrom = starts,
    cycle = 'monthly',
    plan = cycle === 'yearly' ? 490 : 49,
    features = ['EXPORT'],
    dms = null,
    lines = [],
    again = null,
    andAgain = null,
    owing = null,
    rebookedOn = null,
    reduction = null,
    by = reduction && !reduction.recorded ? 'announcement' : 'refresh',
    keepsAnAccount = true,
}) {
    const months = cycle === 'yearly' ? 12 : 1;
    const account = anAccount({
        subscription: {
            startedAt: starts,
            billingCycle: cycle.toUpperCase(),
            billingAnchorDay: paidFrom.getUTCDate(),
            currentPeriodStart: paidFrom,
            currentPeriodEnd: monthsAfter(paidFrom, months),
        },
    });
    if (dms) {
        account.book({
            bundleVersionId: 'bv-dms',
            billingCycle: dms.billingCycle.toUpperCase(),
            startedAt: starts,
            currentPeriodStart: paidFrom,
            currentPeriodEnd: monthsAfter(paidFrom, dms.billingCycle === 'yearly' ? 12 : 1),
            createdAt: starts,
        });
    }
    const concluded = async (effectiveFrom, discounts) => {
        const data = account.contractData({
            effectiveFrom,
            lineItems: [
                line('plan', 'STANDARD', plan, {
                    billingCycle: cycle,
                    sourceVersionId: 'pv-standard',
                    featuresSnapshot: features,
                }),
                ...(dms ? [dms] : []),
                ...discounts,
            ],
        });
        await account.contracts.create({
            ...data,
            originalPlanVersionId: 'pv-standard',
            entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: ['EXPORT'] },
            priceSnapshot: { ...data.priceSnapshot, billingCycle: cycle },
        });
    };
    const withdraws = ({ net, on = 'plan', from }, otherwise) =>
        withdrawnFrom(account, {
            from: from ? utc(from) : otherwise,
            net,
            on,
            cycle: on === 'dms' ? dms.billingCycle : cycle,
        });
    if (reduction?.recorded) withdraws(reduction, starts);
    await concluded(starts, lines);
    account.subscription.planVersion = { id: 'pv-standard', planId: 'STANDARD' };

    const chargedUntil = async (until) => {
        for (let month = 0; monthsAfter(paidFrom, month) < until; month++) {
            await account.renew(new Date(monthsAfter(paidFrom, month).getTime() + HOUR));
        }
    };
    for (const [day, discounts] of [again, andAgain].entries()) {
        if (!discounts) continue;
        const at = new Date(starts.getTime() + (14 + day) * 24 * HOUR);
        await chargedUntil(at);
        await account.supersede(at);
        await concluded(at, discounts);
    }
    if (rebookedOn) {
        const [ended] = account.bookings;
        await chargedUntil(rebookedOn);
        Object.assign(ended, { canceledAt: rebookedOn, canceledEffectiveAt: rebookedOn });
        account.book({
            bundleVersionId: 'bv-dms',
            billingCycle: ended.billingCycle,
            startedAt: rebookedOn,
            currentPeriodStart: rebookedOn,
            currentPeriodEnd: monthsAfter(rebookedOn, 1),
            createdAt: rebookedOn,
        });
    }
    let opens = paidFrom;
    for (let period = 1; opens < at; period++) opens = monthsAfter(paidFrom, period * months);
    const closes = monthsAfter(opens, months);
    await chargedUntil(at);
    if (owing !== null) {
        const [runs] = account.ledger.rows
            .filter(({ source }) => source === 'plan')
            .map(({ periodStart }) => periodStart)
            .sort((a, b) => b - a);
        await cancelledOwing(account.ledger, runs, owing);
    }

    if (reduction && !reduction.recorded) withdraws(reduction, opens);
    if (reduction?.until) {
        const [withdrawal] = account.withdrawals;
        Object.assign(withdrawal, { liftedFrom: utc(reduction.until), liftedAt: at });
    }
    const ledger = keepsAnAccount ? account.ledger : null;
    const outcome = await WRITERS[by](account, { at, ledger });
    await chargedUntil(closes);
    return {
        account,
        outcome,
        contract: await account.contracts.findActiveByTenantId('t1', opens),
        asked: sumOf(
            account.ledger.rows.filter(
                ({ periodStart }) => periodStart >= opens && periodStart < closes,
            ),
        ),
    };
}

export const DMS = line('bundle', 'DMS', 15, {
    sourceVersionId: 'bv-dms',
    featuresSnapshot: ['DMS'],
});
export const DMS_BY_THE_YEAR = { ...DMS, priceNet: 150, billingCycle: 'yearly' };
