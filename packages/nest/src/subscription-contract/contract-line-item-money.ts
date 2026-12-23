// The money a contract's lines carry beyond their net price, and the one place
// it is put on them.
//
// Currency and tax rate belong to the installation, not to the line: they are
// configured once in `config/saas.yaml` and every line concluded under that
// configuration carries the same pair. So a source that describes what is being
// sold does not state them — it would be restating a setting it does not own,
// and two sources restating it is how they come to disagree.
//
// The gross is not the source's either. Tax is computed once on the net of the
// charges that are billed together — every line of one rhythm — because that is
// the figure a charge is written with. Each line then carries its share of it:
// the lines take the running total of their rhythm in order, each the gross of
// the net so far minus the gross of the net before it. A line is so at most a
// cent from its own conversion, and the lines add up to the totals exactly —
// net, gross and tax. Converting every line on its own instead leaves the lines
// a cent short of, or over, the total: 10.02 + 10.02 net at 19 % is
// 11.92 + 11.92 = 23.84 as lines against 23.85 as a total.
//
// The tax a line records is the gap between its own net and gross. Taking it
// from the rate a second time would round a second time, and a line whose tax
// does not close its own gap is a row that disagrees with itself.

import type { ContractLineItemRecord, NewContractLineItemData } from '@saasicat/core';

import { toCents } from '@saasicat/core';
import { grossFromNet } from '../promo/math.js';

type Cycle = 'monthly' | 'yearly';

const MONTHS_PER_YEAR = 12;

/**
 * A line as its source hands it over: priced in net, but not yet carrying the
 * gross, the currency and the tax rate the installation applies.
 */
export type PricedContractLineItem = Omit<
    NewContractLineItemData,
    'priceGross' | 'currency' | 'taxRate' | 'taxAmount'
>;

/** The installation's money facts, as a contract's lines are recorded with them. */
export interface ContractLineMoney {
    /** ISO 4217. */
    currency: string;
    /** A percentage: 19 means 19 %. */
    taxRate: number;
}

/** What a line says of the money it counts with in its contract's totals. */
export type CountedContractLine = Pick<
    NewContractLineItemData,
    'kind' | 'priceNet' | 'priceGross' | 'billingCycle' | 'taxRate' | 'metadata'
>;

/** What a contract's lines add up to over one period of the contract. */
export interface ContractLineTotals {
    /** Every line that is not a discount. */
    subtotalNet: number;
    /** What the discount lines take off, as a positive amount. */
    discountNet: number;
    totalNet: number;
    totalGross: number;
}

/**
 * The lines of one contract with the installation's money recorded on them:
 * each line's gross as its share of the tax its rhythm owes, the currency, the
 * rate, and the tax as the gap between net and gross.
 *
 * The order of the lines is the order the shares are taken in, so the same
 * lines in the same order always come out the same.
 *
 * For lines an application or an offer hands over: a discount among them
 * counts as often as its rhythm falls due, also one taken over from a contract
 * of the platform (`withoutTakenOff`). Lines the platform composed go through
 * `recordComposedLinesMoney`.
 */
export function recordContractLinesMoney(
    lines: readonly PricedContractLineItem[],
    money: ContractLineMoney,
): NewContractLineItemData[] {
    return recordComposedLinesMoney(lines.map(withoutTakenOff), money);
}

/**
 * `recordContractLinesMoney` for the lines of a contract the platform composes,
 * whose discounts keep the record of what they take off one of its periods.
 */
export function recordComposedLinesMoney(
    lines: readonly PricedContractLineItem[],
    money: ContractLineMoney,
): NewContractLineItemData[] {
    const shares = grossSharesOf(lines, money.taxRate);
    return lines.map((line, index) => {
        const priceGross = shares[index] as number;
        return {
            ...line,
            priceGross,
            currency: money.currency,
            taxRate: money.taxRate,
            taxAmount: fromCents(toCents(priceGross) - toCents(line.priceNet)),
        };
    });
}

/**
 * A recorded line as its source handed it over, before the installation's
 * money was put on it: what a successor that keeps the line records again.
 */
export function withoutMoney(line: ContractLineItemRecord): PricedContractLineItem {
    const {
        id: _id,
        contractId: _contractId,
        createdAt: _createdAt,
        priceGross: _gross,
        currency: _currency,
        taxRate: _rate,
        taxAmount: _tax,
        ...rest
    } = line;
    return rest;
}

/**
 * Each line's gross, as its share of the tax computed once on the net of its
 * rhythm. The lines of one rhythm add up to the gross of their net total, to
 * the cent.
 */
export function grossSharesOf(
    lines: readonly { priceNet: number; billingCycle: Cycle }[],
    taxRate: number,
): number[] {
    const netSoFar = new Map<Cycle, number>();
    return lines.map((line) => {
        const before = netSoFar.get(line.billingCycle) ?? 0;
        const after = before + toCents(line.priceNet);
        netSoFar.set(line.billingCycle, after);
        return fromCents(grossCents(after, taxRate) - grossCents(before, taxRate));
    });
}

/**
 * What a discount takes off over one period of its contract, where that is not
 * its price as often as its rhythm falls due (`timesDueInOnePeriod`): a
 * discount that ends within the period, or one that comes off another rhythm's
 * charge. Two months of a discount by the month come off a year's plan at once.
 */
export interface TakenOffInContractPeriod {
    /** Off what the contract charges in its own rhythm. */
    readonly atOnceNet: number;
    /** Off each month beside a contract by the year, the first month first. */
    readonly monthlyNet: readonly number[];
}

/** `metadata` of a discount line with what it takes off in a period; null where its price says it. */
export function withTakenOff(
    metadata: ContractLineItemRecord['metadata'],
    taken: TakenOffInContractPeriod | null,
): ContractLineItemRecord['metadata'] {
    if (taken) return { ...metadata, takenOffInContractPeriod: taken };
    if (!metadata || !('takenOffInContractPeriod' in metadata)) return metadata;
    const { takenOffInContractPeriod: _taken, ...rest } = metadata;
    return rest;
}

/**
 * `line` without what `withTakenOff` recorded on it. The record is worked out
 * for the period of one contract and from the account beside it, so in any
 * other contract it says nothing: there a discount counts as often as its
 * rhythm falls due (`SC-PRIC-134`).
 */
export function withoutTakenOff<Line extends Pick<ContractLineItemRecord, 'metadata'>>(
    line: Line,
): Line {
    const metadata = withTakenOff(line.metadata, null);
    return metadata === line.metadata ? line : { ...line, metadata };
}

/** What `withTakenOff` recorded on a discount line, or null for any other line. */
function takenOffOf({
    kind,
    metadata,
}: Pick<ContractLineItemRecord, 'kind' | 'metadata'>): TakenOffInContractPeriod | null {
    const taken = kind === 'discount' ? metadata?.takenOffInContractPeriod : null;
    if (typeof taken !== 'object' || taken === null) return null;
    if (!('atOnceNet' in taken) || !('monthlyNet' in taken)) return null;
    const { atOnceNet, monthlyNet } = taken;
    if (!isAmount(atOnceNet) || !Array.isArray(monthlyNet)) return null;
    if (monthlyNet.length > MONTHS_PER_YEAR || !monthlyNet.every(isAmount)) return null;
    return { atOnceNet, monthlyNet };
}

function isAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * What the lines add up to over one period of a contract in `contractCycle`.
 *
 * Each line counts as often as it falls due in that period: a monthly add-on in
 * a yearly contract twelve times. A discount that records what it takes off in
 * the period counts as that (`TakenOffInContractPeriod`), and the tax falls with
 * the charge it comes off. The gross of the other lines of its rhythm is then
 * taken from their net: the gross each records is its share beside every line
 * of the rhythm, that discount included. Summed in cents, so a total is exact
 * rather than the float nearest to it.
 */
export function contractTotalsOf(
    lines: readonly CountedContractLine[],
    contractCycle: Cycle,
): ContractLineTotals {
    let subtotalNet = 0;
    let discountNet = 0;
    const oneCharge = new Map<Cycle, { net: number; gross: number }>();
    for (const line of lines) {
        if (takenOffOf(line)) continue;
        const cents = toCents(line.priceNet);
        const times = timesDueInOnePeriod(contractCycle, line.billingCycle);
        if (line.kind === 'discount') discountNet -= times * cents;
        else subtotalNet += times * cents;
        const { net, gross } = oneCharge.get(line.billingCycle) ?? { net: 0, gross: 0 };
        oneCharge.set(line.billingCycle, {
            net: net + cents,
            gross: gross + toCents(line.priceGross),
        });
    }
    for (const line of lines) {
        const beside = takenOffOf(line) && oneCharge.get(line.billingCycle);
        if (beside) beside.gross = grossCents(beside.net, line.taxRate);
    }
    let totalGross = 0;
    for (const [cycle, { gross }] of oneCharge) {
        totalGross += timesDueInOnePeriod(contractCycle, cycle) * gross;
    }
    const leftOf = new Map<string, number>();
    const takeOff = (cycle: Cycle, index: number, net: number, taxRate: number) => {
        const charge = `${cycle} ${index}`;
        const before = leftOf.get(charge) ?? oneCharge.get(cycle)?.net ?? 0;
        const after = before - toCents(net);
        leftOf.set(charge, after);
        discountNet += toCents(net);
        totalGross += grossCents(after, taxRate) - grossCents(before, taxRate);
    };
    for (const line of lines) {
        const taken = takenOffOf(line);
        if (!taken) continue;
        takeOff(contractCycle, 0, taken.atOnceNet, line.taxRate);
        taken.monthlyNet.forEach((net, month) => takeOff('monthly', month, net, line.taxRate));
    }
    return {
        subtotalNet: fromCents(subtotalNet),
        discountNet: fromCents(discountNet),
        totalNet: fromCents(subtotalNet - discountNet),
        totalGross: fromCents(totalGross),
    };
}

/**
 * How often a line falls due in one period of its contract.
 *
 * A monthly line in a yearly contract falls due twelve times. The other
 * direction cannot occur — a bundle may not outlast the plan it hangs on, which
 * is what `bundleCycleFitsPlan` refuses — and if it ever did, dividing would
 * invent a price nobody is charged, so it counts once and the line's own
 * `billingCycle` says what it really is.
 */
export function timesDueInOnePeriod(contractCycle: Cycle, lineCycle: Cycle): number {
    return contractCycle === 'yearly' && lineCycle === 'monthly' ? MONTHS_PER_YEAR : 1;
}

/** Through `grossFromNet`, so a rhythm's total is the one every other place computes. */
function grossCents(netCents: number, taxRate: number): number {
    return toCents(grossFromNet(fromCents(netCents), taxRate));
}

/** Never `-0`: a total of nothing is stored and compared as 0. */
function fromCents(cents: number): number {
    return cents === 0 ? 0 : cents / 100;
}
