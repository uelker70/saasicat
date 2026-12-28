// What switching to a retirement's replacement before its date costs
// (`SC-SUB-059`). One answer for the page that offers the switch and the
// contract that records it.

import type { AddOnsOfAChangeView } from './add-ons-a-change-ends.js';
import { sumToCents } from './money.js';
import type { OpenPeriodsWithDays } from './open-periods.js';
import type { QuotedTaxBlockersView } from './quoted-tax.js';
import type { RetirementSide } from './version-retirement.types.js';

/** What the switch costs, per period of the subscriber's rhythm. */
export interface RetirementSwitchTerms {
    /** The replacement's net price. */
    readonly priceNet: number;
    /**
     * Where the replacement costs more: the price the subscriber goes on paying,
     * the difference that is held, and the last day it is held — the day before
     * the date they were told. Null where it costs the same or less: its price
     * then applies from the subscriber's next period.
     */
    readonly held: {
        readonly priceNet: number;
        readonly amountNet: number;
        readonly lastDay: string;
    } | null;
}

/**
 * Switching to a plan version's replacement now: what it costs, and what it
 * does to the add-ons beside the plan — each one the replacement includes
 * whole ends with the switch, and its unused rest is credited. The plan itself
 * costs nothing more until the date (`SC-PRIC-062`), so all that is credited
 * is left over for the account.
 */
export interface PlanRetirementSwitchTerms
    extends RetirementSwitchTerms, AddOnsOfAChangeView, QuotedTaxBlockersView {
    /**
     * What the switch charges first: the periods of the add-ons it ends that no
     * renewal has opened, on invoices of their own and not in `dueNet`
     * (`SC-CHG-053`). Null where there are none. A period a renewal has opened
     * and nobody has charged yet is not named: the next run charges it, like
     * everything the plan and the other add-ons owe.
     */
    readonly openPeriods: OpenPeriodsWithDays | null;
}

/**
 * A side of a retirement as its prices are compared: what it costs in each
 * rhythm, for a plan version or for an add-on version beside a plan.
 */
export type RetirementPricedSide = Pick<RetirementSide, 'monthlyNet' | 'yearlyNet'>;

/**
 * What switching to the replacement now costs in `billingCycle`, or null where
 * the replacement has no price in it. A plan version's retirement and an add-on
 * version's are priced alike: each side by what it costs in each rhythm.
 */
export function retirementSwitchTerms(
    notice: {
        readonly retired: RetirementPricedSide;
        readonly replacement: RetirementPricedSide;
        readonly lastDayToCancel: string;
    },
    billingCycle: string,
): RetirementSwitchTerms | null {
    const priceIn = (side: RetirementPricedSide) =>
        billingCycle === 'YEARLY' ? side.yearlyNet : side.monthlyNet;
    const replacement = priceIn(notice.replacement);
    if (replacement === null) return null;
    const retired = priceIn(notice.retired);
    if (retired === null || replacement <= retired) return { priceNet: replacement, held: null };
    return {
        priceNet: replacement,
        held: {
            priceNet: retired,
            amountNet: sumToCents(replacement, -retired),
            // The last day to cancel without notice is the same day: the last
            // whole one before the date the replacement takes over.
            lastDay: notice.lastDayToCancel,
        },
    };
}
