// What a plan period of its own sets off of the whole plan period already
// charged that it opens inside — an upgrade into a longer rhythm, or a return
// while the period ran: the unused rest of that period from the moment the new
// one opens, once, at what the period still costs (`SC-PRIC-116`). Pure, read
// by the derivation that charges the new period and by the preview that
// quotes it, so both name the same figure (`SC-PRIC-117`).

import { neverInForce, type BillingCycle } from '@saasicat/core';

import {
    creditedCentsOf,
    endOfPlanPeriod,
    planPeriods,
    restCreditsOf,
    type AccountContracts,
    type ChargedPeriod,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import { lineById, type AccountEntry, type ContractCharged } from './charge-entries.js';
import { unusedRestOf } from './unused-rest-credits.js';
import { reductionMovesWhereAPeriodOpens } from './withdrawal-charges.js';

const DAY_MS = 86_400_000;

/**
 * The whole plan period a plan period opened at `at` opens inside, and what
 * it sets off of it, in cents: its unused rest from `at` (`restToSetOff`).
 * Null where the new period follows on from the account instead.
 *
 * The rest is read from the account as the opening leaves it: the period's
 * reductions end where the new one opens and take back what they took off the
 * days after, in the run that charges it. Read before they do, the period
 * still costs nothing for days it no longer holds — and nothing of them would
 * be set off while the same days are taken back.
 */
export function setOffOfAPeriodOpenedAt(
    input: ChargeDerivationInput,
    entries: readonly AccountEntry[],
    at: Date,
): { replaced: LinePeriod; restCents: number } | null {
    const replaced = planPeriodRunningAt(input, entries, at)?.period;
    if (!replaced) return null;
    const opened = [...entries, ...reductionMovesWhereAPeriodOpens(input, entries, at)];
    return { replaced, restCents: restToSetOff(replaced, at, opened, input) };
}

/** The whole plan period charged that `at` falls inside, and when it ends; null where none does. */
function planPeriodRunningAt(
    input: ChargeDerivationInput,
    entries: readonly AccountEntry[],
    at: Date,
): { period: LinePeriod; endsAt: Date } | null {
    const periods = planPeriods(input, entries, new Set());
    for (const period of periods) {
        const endsAt = endOfPlanPeriod(period, periods);
        if (period.start < at && at < endsAt) return { period, endsAt };
    }
    return null;
}

/** A plan period charged that still runs, what it was charged for, and when it ends. */
export interface ChargedPeriodRunning {
    readonly plan: string;
    readonly billingCycle: BillingCycle;
    readonly endsAt: Date;
}

/**
 * The plan period charged that `at` falls inside, where a rest of it still
 * costs something; null where none does, because the period was cancelled or
 * credited or cost nothing, or where `at` falls inside none.
 *
 * Whether a rest costs something does not turn on the hour: the rest counts
 * whole days, and in the last half day of a period it counts none
 * although the period still runs. So it is asked no later than a day before
 * the end. The plan is the one the account was last charged by in that period,
 * which an upgrade inside it moved.
 */
export function chargedPeriodRunningAt(
    input: ChargeDerivationInput,
    entries: readonly AccountEntry[],
    at: Date,
): ChargedPeriodRunning | null {
    const running = planPeriodRunningAt(input, entries, at);
    if (!running) return null;
    const { period, endsAt } = running;
    const rhythm = lineById(input.contracts, period.charge.contractLineItemId)?.billingCycle;
    const plan = rhythm && planLastContractedBefore(input.contracts, rhythm, at);
    if (!plan) return null;
    const opened = [...entries, ...reductionMovesWhereAPeriodOpens(input, entries, at)];
    const aDayBeforeItsEnd = new Date(period.end.getTime() - DAY_MS);
    const asked = at < aDayBeforeItsEnd ? at : aDayBeforeItsEnd;
    if (restToSetOff(period, asked, opened, input) === 0) return null;
    return { plan, billingCycle: rhythm === 'yearly' ? 'YEARLY' : 'MONTHLY', endsAt };
}

/** The plan the latest contract to take effect before `at` names in `rhythm`; one in force on no day took none. */
function planLastContractedBefore(
    contracts: readonly ContractCharged[],
    rhythm: 'monthly' | 'yearly',
    at: Date,
): string | null {
    let latest: { from: Date; plan: string } | null = null;
    for (const contract of contracts) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        if (contract.effectiveFrom >= at) continue;
        const line = contract.lineItems.find(
            (item) => item.kind === 'plan' && item.billingCycle === rhythm,
        );
        if (line && (!latest || contract.effectiveFrom >= latest.from)) {
            latest = { from: contract.effectiveFrom, plan: line.sourceKey };
        }
    }
    return latest?.plan ?? null;
}

/**
 * What a period opened inside `period` at `at` sets off of it, in cents: the
 * unused rest an end at `at` would credit, less what was credited of the
 * period already — an end at once while a feature was withdrawn gave back
 * the rest from that end. Never below nothing.
 */
export function restToSetOff(
    period: ChargedPeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: AccountContracts,
): number {
    const credited = creditedCentsOf(restCreditsOf(period, entries), entries);
    return Math.max(0, unusedRestOf(period, at, entries, input) - credited);
}
