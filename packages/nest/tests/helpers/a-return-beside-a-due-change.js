// The tenant of `a-change-through-its-routes.js` whose subscription ended, and
// the platform's own return over its stores: its account, its contracts, its
// lock and the run that makes its scheduled changes. Only the reason that holds
// an ended tenant to reading and the record of its end are kept in the fakes
// the platform ships.

import { columnsOfPeriodOpened } from '@saasicat/core';

import { SubscriptionReturnService } from '../../dist/billing/index.js';
import {
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
} from '../../dist/testing/index.js';

const SETTINGS = {
    timeZone: 'UTC',
    tenantBilling: { cancellationNoticeDays: { monthly: 0, yearly: 0 } },
};
const RUN = 'job:platform:subscription-ends';
/** The refusals of a return that carry the terms as they stand now. */
const ASKS_AGAIN = ['TENANT_RETURN_DUE_CHANGED', 'TENANT_RETURN_PLAN_CHANGE_MADE'];
export const ACTOR = {
    userId: 'u1',
    email: 'anna@kundin.example',
    source: 'web',
    context: 'tenant-billing',
};

/** The subscription started again as an adapter writes it, over `account`'s row. */
export const startsAgain = (account) => async (_tenantId, input) => {
    Object.assign(account.subscription, {
        plan: input.planId,
        planVersion: { id: input.planVersionId, planId: input.planId },
        billingCycle: input.cycle,
        ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        pendingChangeVersionId: null,
    });
    return { claimed: true, endedSpecialTerms: [] };
};

/**
 * The return service of `tenant`, whose end is recorded as the run that records
 * ends does, where its cancellation has landed. `audited` is what it wrote to
 * the audit log.
 */
export async function theReturnOf(tenant) {
    const { account, contracts, freeze, transactions, platform, ports } = tenant;
    const { catalogs, entitlements, plans } = platform;
    const holds = new FakeTenantAccessHoldRepository();
    const ends = new FakeSubscriptionEndRepository();
    const since = account.subscription.canceledEffectiveAt;
    const subscriptionId = account.subscription.id;
    const recorded = { tenantId: 't1', recordedBy: RUN };
    if (since && since <= new Date()) {
        await holds.record({
            ...recorded,
            kind: 'ended',
            reference: subscriptionId,
            note: null,
            since,
        });
        await ends.record({
            ...recorded,
            subscriptionId,
            endsAt: since,
            deletesOn: null,
            recordedAt: since,
        });
    }
    const audited = [];
    const service = new SubscriptionReturnService(
        {
            ...ports.usage,
            listByIds: async () => [
                { tenantId: 't1', subscription: { id: subscriptionId, isPilot: false } },
            ],
        },
        { ...ports.writes, startAgain: startsAgain(account) },
        ends,
        transactions,
        catalogs,
        SETTINGS,
        entitlements,
        ports.planPreview,
        holds,
        plans,
        null,
        freeze,
        contracts,
        null,
        null,
        ports.charges,
        { log: async (entry) => audited.push(entry) },
        null,
        null,
        ports.dueChanges,
        ports.dueMoves,
    );
    return { service, audited };
}

/**
 * Looks at the return to `plan` at `at` and takes it out, as its page does: a
 * second time where an amount moved meanwhile. Answers each first invoice the page
 * showed, the amounts it named for the time before the end, and how many entries
 * looking wrote to the account.
 */
export const comesBackTo = (plan, billingCycle, at) => [
    at,
    async (tenant) => {
        const { service } = await theReturnOf(tenant);
        const { rows } = tenant.account.ledger;
        const now = new Date();
        const choice = { plan, billingCycle, planVersionId: tenant.onSale(plan) };
        const shown = [];
        const open = [];
        let wrote = 0;
        const looksAndReturns = async () => {
            const before = rows.length;
            const { dueNet, openPeriods } = await service.preview('t1', choice, now);
            wrote += rows.length - before;
            shown.push(dueNet);
            open.push(openPeriods?.net ?? null);
            await service.takeOut('t1', { ...choice, expectedDueNet: dueNet }, ACTOR, now);
        };
        try {
            await looksAndReturns();
        } catch (error) {
            if (!ASKS_AGAIN.includes(error.response?.code)) throw error;
            await looksAndReturns();
        }
        return { shown, open, wrote };
    },
];
