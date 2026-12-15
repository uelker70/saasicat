// What a plan period of its own sets off of the whole plan period already
// charged that it opens inside — an upgrade into a longer rhythm, or a return
// while the period ran: the unused rest of that period from the moment the new
// one opens, once, at what the period still costs (`SC-PRIC-116`). Pure, read
// by the derivation that charges the new period and by the preview that
// quotes it, so both name the same figure (`SC-PRIC-117`).

import {
    belongsTo,
    cents,
    endOfPlanPeriod,
    planPeriods,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import type { AccountEntry } from './charge-entries.js';
import { unusedRestOf } from './unused-rest-credits.js';
import { reductionMovesWhereAPeriodOpens } from './withdrawal-charges.js';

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
    const periods = planPeriods(input, entries, new Set());
    const replaced = periods.find(
        (period) => period.start < at && at < endOfPlanPeriod(period, periods),
    );
    if (!replaced) return null;
    const opened = [...entries, ...reductionMovesWhereAPeriodOpens(input, entries, at)];
    return { replaced, restCents: restToSetOff(replaced, at, opened, input) };
}

/**
 * What a period opened inside `period` at `at` sets off of it, in cents: the
 * unused rest an end at `at` would credit, less what was credited of the
 * period already — an end at once while a feature was withdrawn gave back
 * the rest from that end. Never below nothing.
 */
function restToSetOff(
    period: LinePeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: ChargeDerivationInput,
): number {
    const { source, sourceRef } = period.charge;
    const credited = entries
        .filter(
            (entry) =>
                entry.origin === 'credit' &&
                entry.source === source &&
                entry.sourceRef === sourceRef &&
                belongsTo(entry, period),
        )
        .reduce((sum, entry) => sum - cents(entry.amountNet), 0);
    return Math.max(0, unusedRestOf(period, at, entries, input) - credited);
}
