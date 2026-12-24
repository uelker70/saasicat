// What a position that takes a discount off is called. The line a discount was
// agreed on names everything agreed there, and not all of it runs equally long;
// a contract written later, a charge and its invoice name what still does. Pure.

import type {
    CheckoutOfferPromoCodeSnapshot,
    ContractLineItemRecord,
    SubscriberChargeRecord,
    SubscriptionContractRecord,
} from '@saasicat/core';

import { discountTitle } from '../../subscription-contract/generated-line-titles.js';
import { isRecord, lineById, numberOr0 } from './charge-entries.js';
import {
    discountInAddOnPeriod,
    discountKeysOf,
    discountLeftAt,
    lineNaming,
    partsByItem,
    withDiscountsKept,
    type DiscountParts,
    type DiscountTerms,
    type PricedLine,
} from './discount-terms.js';
import {
    calendarOf,
    discountOffPlan,
    linesFrom,
    runningDiscounts,
    writtenPlanPeriods,
    type PlanPeriod,
    type RunningDiscount,
} from './running-discounts.js';

/** What of a line says what it is called. */
type Titled = Pick<ContractLineItemRecord, 'titleSnapshot' | 'descriptionSnapshot'>;

/**
 * `line` with those of its discounts alone that `parts` holds, called what they
 * are. One that keeps all of them stays as it was written, and so does the
 * title of one the platform would not call that today: an application's own, or
 * one from an earlier version. `priced` name the add-ons.
 */
export function discountNaming<Line extends DiscountTerms & Titled>(
    line: Line,
    parts: DiscountParts,
    priced: readonly (PricedLine & Pick<Titled, 'titleSnapshot'>)[],
): Line {
    const named = lineNaming(line, parts);
    if (named === line) return line;
    const addOnTitleOf = ({ onPlan, onAddOns: [addOn, ...others] }: DiscountParts) =>
        onPlan || !addOn || others.length > 0
            ? null
            : (priced.find(({ kind, sourceKey }) => kind === 'bundle' && sourceKey === addOn.key)
                  ?.titleSnapshot ?? null);
    if (line.titleSnapshot !== titleOf(line, addOnTitleOf(partsByItem(line, priced)))) return named;
    return {
        ...named,
        titleSnapshot: titleOf(named, addOnTitleOf(parts)) ?? line.titleSnapshot,
        descriptionSnapshot: promoCodeOf(named) ? line.descriptionSnapshot : null,
    };
}

/** What the platform calls a line of these promotions and this code, on `addOn`; null for one it does not write. */
function titleOf(line: DiscountTerms, addOn: string | null): string | null {
    const { metadata, billingCycle } = line;
    if (!isRecord(metadata) || !Array.isArray(metadata.promotionSnapshots)) return null;
    // It writes a price held on a line of its own.
    if (isRecord(metadata.priceHold)) return null;
    const promotions = metadata.promotionSnapshots.filter(isRecord).map((snapshot) => ({
        label: typeof snapshot.label === 'string' ? snapshot.label : '',
        resolvedAmountNet: numberOr0(snapshot.resolvedAmountNet),
    }));
    return discountTitle(promotions, promoCodeOf(line), billingCycle, addOn);
}

function promoCodeOf({ metadata }: DiscountTerms): CheckoutOfferPromoCodeSnapshot | null {
    const snapshot = isRecord(metadata) ? metadata.promoCodeSnapshot : null;
    return isPromoCode(snapshot) ? snapshot : null;
}

/** Whether `value` is a code as an offer records it, as far as `discountTitle` reads it. */
function isPromoCode(value: unknown): value is CheckoutOfferPromoCodeSnapshot {
    return (
        isRecord(value) &&
        typeof value.code === 'string' &&
        typeof value.valueType === 'string' &&
        typeof value.value === 'number' &&
        typeof value.resolvedAmountNet === 'number'
    );
}

/** An account, of one tenant or of several, as far as it says what its charges are called. */
export interface AccountTitled {
    /** Every charge of its subscriptions. */
    readonly charges: readonly SubscriberChargeRecord[];
    /** Every contract of the tenants charged. */
    readonly contracts: readonly SubscriptionContractRecord[];
    /** The installation's time zone. */
    readonly timeZone: string;
}

/**
 * What each charge is called, on the account and on its invoice: as its
 * contract line is, and a discount as what of its line comes off in the period
 * charged. Null where no contract has the line.
 */
export function chargeTitles({
    charges,
    contracts,
    timeZone,
}: AccountTitled): (
    charge: Pick<
        SubscriberChargeRecord,
        'subscriptionId' | 'contractLineItemId' | 'source' | 'periodStart'
    >,
) => string | null {
    const accounts = new Map<string, DiscountsOfAnAccount>();
    const accountOf = (subscriptionId: string): DiscountsOfAnAccount => {
        const known = accounts.get(subscriptionId);
        if (known) return known;
        const own = charges.filter((charge) => charge.subscriptionId === subscriptionId);
        // Two tenants of one subscriber may have agreed to the same discount.
        const agreed = contracts.filter(({ tenantId }) => tenantId === own[0]?.tenantId);
        const account = discountsOfAnAccount(own, agreed, { subscriptionId, timeZone });
        accounts.set(subscriptionId, account);
        return account;
    };
    return ({ subscriptionId, contractLineItemId, source, periodStart }) => {
        const line = lineById(contracts, contractLineItemId);
        if (!line || source !== 'discount') return line?.titleSnapshot ?? null;
        const { periods, running } = accountOf(subscriptionId);
        const agreed = running.find((discount) => discount.line.id === line.id);
        if (!agreed) return line.titleSnapshot;
        const planStart =
            periods.find(
                ({ charge }) => charge.periodStart <= periodStart && periodStart < charge.periodEnd,
            )?.charge.periodStart ?? periodStart;
        const parts = withDiscountsKept(agreed, (key) =>
            takesOff(agreed, key, { planStart, periodStart }),
        );
        if (discountKeysOf(parts).length === 0) return line.titleSnapshot;
        return discountNaming(line, parts, linesFrom(agreed.contract, contracts)).titleSnapshot;
    };
}

/** The plan periods an account charged, and the discounts that ran in them. */
interface DiscountsOfAnAccount {
    readonly periods: readonly PlanPeriod[];
    readonly running: readonly RunningDiscount[];
}

function discountsOfAnAccount(
    charges: readonly SubscriberChargeRecord[],
    contracts: readonly SubscriptionContractRecord[],
    { subscriptionId, timeZone }: { subscriptionId: string; timeZone: string },
): DiscountsOfAnAccount {
    const periods = writtenPlanPeriods(charges, contracts, subscriptionId).sort(
        (a, b) => a.charge.periodStart.getTime() - b.charge.periodStart.getTime(),
    );
    const last = periods.at(-1);
    if (!last) return { periods, running: [] };
    const subscription = {
        billingCycle: last.rhythm === 'yearly' ? 'YEARLY' : 'MONTHLY',
        calendar: calendarOf(last, timeZone),
    } as const;
    return { periods, running: runningDiscounts(subscription, contracts, periods) };
}

/** Whether the discount `key` of `agreed` comes off a period of the plan or, on its own days, of an add-on. */
function takesOff(
    agreed: RunningDiscount,
    key: string,
    { planStart, periodStart }: { planStart: Date; periodStart: Date },
): boolean {
    const { first, cycle, calendar } = agreed;
    const { onPlan, onAddOns } = withDiscountsKept(agreed, (other) => other === key);
    return (
        discountOffPlan({ ...agreed, onPlan }, planStart) > 0 ||
        onAddOns.some(
            ({ part }) =>
                discountInAddOnPeriod(part, first, periodStart, cycle, calendar) > 0 ||
                // Its first charge in another rhythm takes all that is left.
                discountLeftAt(part, first, periodStart, cycle, calendar) > 0,
        )
    );
}
