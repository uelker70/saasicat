// A subscription to a plan and to DMS, whose plan moves to another billing day:
// what the renewal job, the change and the announcement of a feature withdrawn
// write into its account, over stores kept in memory.

import assert from 'node:assert/strict';

import { reductionsOver, sumOf, withdrawnFrom } from './a-contract-written-again.js';
import { anAccount, line, utc } from './charge-journal.js';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const MONTHS = { MONTHLY: 1, YEARLY: 12 };
export const PRICE = { MONTHLY: { plan: 49, dms: 15 }, YEARLY: { plan: 490, dms: 150 } };

/** A date, or a moment of a day. */
export const at = (day) => (day.includes('T') ? new Date(`${day}:00.000Z`) : utc(day));
export const iso = (moment) => moment.toISOString().slice(0, 10);
const onClock = (moment) => moment.toISOString().slice(0, 16).replace('T00:00', '');
/** `months` after `from` on its day of the month, or on the last of a shorter one. */
function monthsAfter(from, months) {
    const [year, month] = [from.getUTCFullYear(), from.getUTCMonth() + months];
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const time = [from.getUTCHours(), from.getUTCMinutes()];
    return new Date(Date.UTC(year, month, Math.min(from.getUTCDate(), lastDay), ...time));
}

/**
 * A subscription to a plan and DMS, both paid since `since`; DMS keeps its own
 * rhythm, or follows the plan's where `dmsCycle` is null.
 */
export async function subscribed({ since, cycle = 'MONTHLY', dmsCycle = 'MONTHLY' }) {
    const start = at(since);
    const account = anAccount({
        subscription: {
            billingCycle: cycle,
            startedAt: start,
            currentPeriodStart: start,
            currentPeriodEnd: monthsAfter(start, MONTHS[cycle]),
            billingAnchorDay: start.getUTCDate(),
        },
    });
    const { subscription } = account;
    const booking = account.book({
        bundleVersionId: 'bv-dms',
        billingCycle: dmsCycle,
        startedAt: start,
        createdAt: start,
        currentPeriodStart: start,
        currentPeriodEnd: monthsAfter(start, MONTHS[dmsCycle ?? cycle]),
    });
    const conclude = (from) => {
        const planCycle = subscription.billingCycle;
        const dms = booking.billingCycle ?? planCycle;
        const data = account.contractData({
            effectiveFrom: from,
            lineItems: [
                line('plan', 'STANDARD', PRICE[planCycle].plan, {
                    billingCycle: planCycle.toLowerCase(),
                }),
                line('bundle', 'DMS', PRICE[dms].dms, {
                    billingCycle: dms.toLowerCase(),
                    sourceVersionId: 'bv-dms',
                    featuresSnapshot: ['DMS'],
                }),
            ],
        });
        return account.contracts.create({
            ...data,
            originalPlanVersionId: null,
            entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: [] },
            priceSnapshot: { ...data.priceSnapshot, billingCycle: planCycle.toLowerCase() },
        });
    };
    await conclude(start);
    await account.charge(start);

    let clock = start.getTime() + HOUR;
    return {
        account,
        booking,
        /** The renewal job, once a day up to `until`. */
        async runsTo(until) {
            for (; clock < at(until).getTime(); clock += DAY) await account.renew(new Date(clock));
        },
        /**
         * A change that opens a window of the plan on `day`, for a year unless
         * said otherwise. With `dms`, the application writes that rhythm into
         * the booking as well. Where `jobIsOut`, the renewal job has not run
         * since the last change and runs again from this one on.
         */
        async changes(day, rhythm = 'YEARLY', { dms = null, jobIsOut = false } = {}) {
            if (!jobIsOut) await this.runsTo(day);
            const opens = at(day);
            await account.charge(new Date(opens.getTime() - 1));
            await account.supersede(opens);
            if (dms) booking.billingCycle = dms;
            Object.assign(subscription, {
                billingCycle: rhythm,
                billingAnchorDay: opens.getUTCDate(),
            });
            account.roll(opens, monthsAfter(opens, MONTHS[rhythm]));
            await conclude(opens);
            await account.charge(opens);
            clock = Math.max(clock, opens.getTime() + HOUR);
        },
        /**
         * The operator announces on `day` that DMS is not available from `from`
         * on, which takes `net` off a period of it: the withdrawal, and what
         * comes off DMS in the next period of the plan, by the contract that
         * says so.
         */
        async announces(day, { from, net }) {
            await this.runsTo(day);
            const withdrawal = withdrawnFrom(account, {
                from: at(from),
                net,
                on: 'dms',
                cycle: booking.billingCycle ?? subscription.billingCycle,
            });
            const reductions = await reductionsOver(account, account.ledger);
            assert.equal(await reductions.recordReductions('t1', at(day)), 'written');
            const contract = await account.contracts.findActiveByTenantId('t1', at(day));
            const { priceNet } = contract.lineItems.find(({ kind }) => kind === 'discount');
            return { withdrawal, contractSays: priceNet };
        },
        /** What DMS costs in the period that begins on `day`, everything on it counted. */
        costsFrom(day) {
            const ofDms = account.ledger.rows.filter((row) => row.source !== 'plan');
            const { periodEnd } = ofDms.find((row) => +row.periodStart === +at(day));
            return sumOf(ofDms.filter((row) => +row.periodEnd === +periodEnd));
        },
        /** The periods charged of `source` from `from` on, as `[from, until, amount]`. */
        charged(source, from = since) {
            return account.ledger.rows
                .filter((row) => row.source === source && row.periodStart >= at(from))
                .sort((a, b) => a.periodStart - b.periodStart)
                .map((row) => [onClock(row.periodStart), onClock(row.periodEnd), row.amountNet]);
        },
    };
}
