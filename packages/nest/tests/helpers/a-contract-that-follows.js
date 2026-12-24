// A subscription paid since 1 January 2026 that goes on changing: an add-on is
// booked or ends, the plan, its version or its rhythm changes. The platform's
// freeze writes the contract each change asks for, and the account is charged
// month by month beside it, over stores kept in memory.

import { toCents } from '@saasicat/core';

import { askedToRefresh, reductionsOver, sumOf } from './a-contract-written-again.js';
import { anAccount, line, utc } from './charge-journal.js';
import {
    ADD_ONS,
    LATER_VERSIONS,
    addOnLine,
    bookingStore,
    contractFreezeOver,
    entitlementsOf,
} from './covered-add-ons.js';
import { boundPlanVersion } from './subscription-fixtures.js';

const BOOKABLE = { ...ADD_ONS, ...LATER_VERSIONS };
const HOUR = 3_600_000;
const START = utc('2026-01-01');

const plan = (id, monthlyNet) => ({
    id,
    name: id,
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas: {},
    features: ['EXPORT'],
});
const VERSIONS = {
    'pv-standard': plan('STANDARD', 49),
    'pv-standard-2': plan('STANDARD', 59),
    'pv-pro': plan('PRO', 99),
};
const PLANS = {
    catalog: {
        currency: 'EUR',
        vatRate: 19,
        plans: [VERSIONS['pv-standard'], VERSIONS['pv-pro']],
    },
    boundVersionOf: ({ planVersion: { id } }) => boundPlanVersion(VERSIONS[id], id),
    repository: { findVersionById: async (id) => boundPlanVersion(VERSIONS[id], id) },
};

const firstOfNextMonth = (day) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1));

/**
 * That subscription, concluded with the discounts `lines`: by the month or by
 * the year, with DMS by the month beside it where `dms`. `withdrawal` is a
 * feature withdrawn from the plan. Without `keepsAnAccount` the freeze has no
 * journal to read. `also` are the discounts of another tenant's contract.
 * `redeemed` is a promo code redeemed once that contract stands, without an
 * offer, as the promo module answers it. `trialUntil` is the day a trial ends
 * that the subscription begins with, instead of being paid at once.
 */
export async function followed({
    cycle = 'monthly',
    dms = false,
    lines = [],
    withdrawal = null,
    keepsAnAccount = true,
    also = null,
    redeemed = null,
    trialUntil = null,
}) {
    const paidFrom = (at) => ({
        status: 'ACTIVE',
        currentPeriodStart: at,
        currentPeriodEnd: cycle === 'yearly' ? utc('2027-01-01') : firstOfNextMonth(at),
    });
    const account = anAccount({
        subscription: { billingCycle: cycle.toUpperCase(), ...paidFrom(START) },
    });
    const { subscription } = account;
    if (trialUntil) {
        Object.assign(subscription, {
            status: 'TRIAL',
            trialEndsAt: utc(trialUntil),
            currentPeriodStart: null,
            currentPeriodEnd: null,
        });
    }
    if (withdrawal) {
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'EXPORT',
            effectiveFrom: utc(withdrawal.from),
            liftedFrom: withdrawal.until ? utc(withdrawal.until) : null,
            liftedAt: withdrawal.until ? START : null,
        });
    }
    const book = (at, { id }, billingCycle = 'MONTHLY') =>
        account.book({
            bundleVersionId: id,
            billingCycle,
            startedAt: at,
            currentPeriodStart: at,
            currentPeriodEnd:
                billingCycle === 'YEARLY' ? subscription.currentPeriodEnd : firstOfNextMonth(at),
            createdAt: at,
        });
    const planLine = () => {
        const { id, monthlyNet, yearlyNet, features } = VERSIONS[subscription.planVersion.id];
        const isYearly = subscription.billingCycle === 'YEARLY';
        return line('plan', id, isYearly ? yearlyNet : monthlyNet, {
            billingCycle: isYearly ? 'yearly' : 'monthly',
            sourceVersionId: subscription.planVersion.id,
            featuresSnapshot: features,
        });
    };
    const conclude = async (at, discounts, tenantId = 't1') => {
        await (tenantId === 't1' && account.supersede(at));
        const bookedLines = account.bookings
            .filter(({ canceledEffectiveAt }) => canceledEffectiveAt === null)
            .map(() => addOnLine(ADD_ONS.dms));
        const data = account.contractData({
            effectiveFrom: at,
            lineItems: [planLine(), ...bookedLines, ...discounts],
        });
        const billingCycle = subscription.billingCycle.toLowerCase();
        return account.contracts.create({
            ...data,
            tenantId,
            originalPlanVersionId: subscription.planVersion.id,
            entitlementSnapshot: { plan: subscription.plan, quotas: {}, features: [] },
            priceSnapshot: { ...data.priceSnapshot, billingCycle },
        });
    };
    if (dms) book(START, ADD_ONS.dms);
    if (also) await conclude(START, also, 't2');
    await conclude(START, lines);

    const redeemedAt = new Date();
    const promoCodes = redeemed && { redeemedCodeFor: async () => ({ redeemedAt, ...redeemed }) };
    const ledger = keepsAnAccount ? account.ledger : null;
    const freeze = contractFreezeOver(
        account,
        bookingStore(account),
        entitlementsOf(account, PLANS),
        PLANS,
        { reductions: await reductionsOver(account, ledger), ledger, promoCodes },
    );

    /** The renewal job on the first of each month before `until`, an hour in. */
    let next = START;
    const chargedUntil = async (until) => {
        for (; next < until; next = firstOfNextMonth(next)) {
            if (subscription.status === 'TRIAL') continue;
            await account.renew(new Date(next.getTime() + HOUR));
        }
    };
    const written = async (at, terms) => {
        await freeze.freezeOnPlanChange(
            't1',
            subscription.plan,
            subscription.billingCycle,
            at,
            null,
            terms,
        );
        if (at > START) await account.charge(at);
    };
    const boundTo = (planId, id) =>
        Object.assign(subscription, { plan: planId, planVersion: { id, planId } });

    const CHANGES = {
        async books(at, addOnKey, rhythm) {
            book(at, BOOKABLE[addOnKey], rhythm);
            await written(at);
        },
        async ends(at, addOnKey) {
            const booking = account.bookings.find(
                (one) =>
                    one.bundleVersionId === BOOKABLE[addOnKey].id &&
                    one.canceledEffectiveAt === null,
            );
            Object.assign(booking, { canceledAt: at, canceledEffectiveAt: at });
            await written(at);
        },
        async movesTo(at, versionId, terms) {
            boundTo(VERSIONS[versionId].id, versionId);
            await written(at, terms);
        },
        async paysBy(at, rhythm) {
            subscription.billingCycle = rhythm;
            subscription.billingAnchorDay = at.getUTCDate();
            Object.assign(subscription, {
                currentPeriodStart: at,
                currentPeriodEnd: utc(
                    rhythm === 'YEARLY'
                        ? `${at.getUTCFullYear() + 1}${at.toISOString().slice(4, 10)}`
                        : firstOfNextMonth(at).toISOString().slice(0, 10),
                ),
            });
            await written(at);
        },
        /** An offer accepted while the subscription runs. */
        concludes: (at, discounts) => conclude(at, discounts),
        async cancelsAndTakesItBack(at) {
            const contract = await account.contracts.findActiveByTenantId('t1', at);
            await account.contracts.terminate(contract.id, {
                tenantId: 't1',
                effectiveUntil: subscription.currentPeriodEnd,
                status: null,
            });
            await written(at);
        },
        /** Ends at once, and a new contract is concluded two days on. */
        async endsAndComesBack(at, discounts = []) {
            const contract = await account.contracts.findActiveByTenantId('t1', at);
            await account.contracts.terminate(contract.id, {
                tenantId: 't1',
                effectiveUntil: at,
                status: 'terminated',
            });
            await conclude(new Date(at.getTime() + 48 * HOUR), discounts);
        },
        writtenAgain: (at) => written(at),
        /** The trial is over, and the first period is paid. */
        async isPaid(at) {
            Object.assign(subscription, paidFrom(at));
        },
        /** The operator writes the contract again (`askedToRefresh`). */
        refreshes: (at, mode) => askedToRefresh(account, { at, ledger, mode, freeze }),
    };

    return {
        account,
        freeze,
        chargedUntil,
        /** The contract written again at `at`, with nothing charged before. */
        freezeAt: (at) =>
            freeze.freezeOnPlanChange('t1', subscription.plan, subscription.billingCycle, at),
        contractAt: (at) => account.contracts.findActiveByTenantId('t1', at),
        /**
         * Makes the change on `day`, a date or a moment: before the account
         * charges what begins that day. Answers what the change does.
         */
        async change(day, name, ...given) {
            await chargedUntil(utc(day.slice(0, 10)));
            return CHANGES[name](day.includes('T') ? new Date(day) : utc(day), ...given);
        },
        /** What the account asks for the first plan period `contract` prices, and off what. */
        async askedUnder(contract) {
            const { effectiveFrom, priceSnapshot } = contract;
            const months = priceSnapshot.billingCycle === 'yearly' ? 12 : 1;
            await chargedUntil(
                new Date(Date.UTC(effectiveFrom.getUTCFullYear() + (months === 12 ? 2 : 1), 3)),
            );
            // A larger plan in the same rhythm costs the difference first, inside a period charged.
            const plans = account.ledger.rows.filter(({ source }) => source === 'plan');
            const isWhole = ({ periodStart, periodEnd }) =>
                !plans.some((row) => row.periodStart < periodStart && row.periodEnd >= periodEnd);
            const [opens] = plans
                .filter((row) => isWhole(row) && row.periodStart >= effectiveFrom)
                .map(({ periodStart }) => periodStart)
                .sort((a, b) => a - b);
            const closes = new Date(
                Date.UTC(opens.getUTCFullYear(), opens.getUTCMonth() + months, opens.getUTCDate()),
            );
            const entries = account.ledger.rows.filter(
                ({ periodStart }) => periodStart >= opens && periodStart < closes,
            );
            const off = entries.filter(
                ({ source, amountNet }) => source === 'discount' && toCents(amountNet) < 0,
            );
            return { total: sumOf(entries), off: -sumOf(off) };
        },
    };
}

/** The discounts `contract` names, by key, with what each takes off a period. */
export const namedBy = (contract) =>
    Object.fromEntries(
        contract.lineItems
            .filter(({ kind }) => kind === 'discount')
            .map(({ sourceKey, priceNet }) => [sourceKey, priceNet]),
    );
