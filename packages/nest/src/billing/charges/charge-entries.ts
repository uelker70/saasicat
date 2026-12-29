// The entries of a subscriber's account as the derivations read and write
// them: which charge is a whole period, which line a charge came from, and the
// one place a derived charge is put together and rounded. Shared by the
// derivation of what is due (`charge-derivation.ts`) and of what a feature
// withdrawal changes (`withdrawal-charges.ts`).

import type {
    ContractLineItemRecord,
    NewSubscriberCharge,
    SubscriberChargeOrigin,
    SubscriberChargeRecord,
    SubscriptionContractRecord,
} from '@saasicat/core';
import { toCents } from '@saasicat/core';

import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import type { ChargeDerivationInput, ChargePeriod } from './charge-derivation.js';

const CENTS = 100;

/** Between a key and the number of a further entry under it (`moveRefOf`). */
const MOVE_NUMBER = '#';

/** Between a discount's key and the booking its promotion comes off (`addOnPromotionRefOf`). */
const OFF_BOOKING = '@';

/** What a charge turns on of a contract: its window, its place and its lines, not who it is between. */
export type ContractCharged = Pick<
    SubscriptionContractRecord,
    'id' | 'status' | 'effectiveFrom' | 'effectiveUntil' | 'lineItems' | 'createdAt'
>;

/** A charge as the account holds it, or as it is about to be written. */
export type AccountEntry = Omit<SubscriberChargeRecord, 'id' | 'createdAt'>;

/**
 * Charges written for a whole period rather than a part of one — including the
 * new period an upgrade into a longer rhythm opens, which is charged as a
 * `planChange`. The difference a same-rhythm upgrade adds is a `planChange`
 * too, but for the rest of a period another charge already covers; see
 * `isDifference`.
 */
export const PERIOD_ORIGINS: readonly SubscriberChargeOrigin[] = [
    'activation',
    'renewal',
    'bundleBooking',
    'planChange',
];

/**
 * Whether a written plan charge is a whole period rather than the difference
 * a same-rhythm upgrade added: a difference always lies inside a whole period
 * the journal holds, ending with it.
 */
export function isWholePlanPeriod(
    charge: AccountEntry,
    written: readonly AccountEntry[],
    subscriptionId: string,
): boolean {
    if (charge.source !== 'plan' || charge.sourceRef !== subscriptionId) return false;
    if (!PERIOD_ORIGINS.includes(charge.origin)) return false;
    return charge.origin !== 'planChange' || !isDifference(charge, written);
}

function isDifference(charge: AccountEntry, written: readonly AccountEntry[]): boolean {
    return written.some(
        (other) =>
            other.source === 'plan' &&
            other.sourceRef === charge.sourceRef &&
            other.periodStart < charge.periodStart &&
            sameInstant(other.periodEnd, charge.periodEnd),
    );
}

/**
 * The key of the price a retirement's switch holds: that of the line the
 * platform writes for it alone, and its key too on a line an application
 * composed of it and other discounts.
 *
 * The switch of a plan holds the price of each add-on beside it as well, on a
 * line and under a key of its own: `heldBeside` names the booking and the
 * version it is held on. The account keeps one entry per key and period
 * (`entryKeyOf`), and an add-on that moves to another version is held on that
 * one from then, at another amount.
 */
export function priceHoldKeyOf(
    retirementId: string,
    heldBeside: Pick<AddOnHold, 'subscriptionBundleId' | 'bundleVersionId'> | null = null,
): string {
    const key = `retirement-hold:${retirementId}`;
    return heldBeside
        ? `${key}:${heldBeside.subscriptionBundleId}:${heldBeside.bundleVersionId}`
        : key;
}

/** What the key of a price held reads of a contract line's record, which may hold anything. */
interface RecordedHold {
    readonly besidePlan?: unknown;
    readonly subscriptionBundleId?: unknown;
    readonly bundleVersionId?: unknown;
}

/**
 * The key of the price `hold` records for `retirementId`, as a contract line
 * names it (`metadata.priceHold`): of its own for an add-on held beside the
 * replacement of its plan.
 */
export function keyOfAHold(retirementId: string, hold: RecordedHold): string {
    const { besidePlan, subscriptionBundleId, bundleVersionId } = hold;
    return typeof besidePlan === 'string' &&
        typeof subscriptionBundleId === 'string' &&
        typeof bundleVersionId === 'string'
        ? priceHoldKeyOf(retirementId, { subscriptionBundleId, bundleVersionId })
        : priceHoldKeyOf(retirementId);
}

/** Whether a retirement wrote the plan line: its move, or the switch it offers. */
export function isRetirementLine(line: Pick<ContractLineItemRecord, 'metadata'>): boolean {
    return isRecord(line.metadata) && typeof line.metadata.retirementId === 'string';
}

/** Whether the retirement `retirementId` wrote the line: a plan line, or an add-on's. */
export function isWrittenBy(
    line: Pick<ContractLineItemRecord, 'metadata'>,
    retirementId: string,
): boolean {
    return isRecord(line.metadata) && line.metadata.retirementId === retirementId;
}

/** The add-on price a retirement's switch holds, per period of its line's rhythm. */
export interface AddOnHold {
    /** The retirement whose switch holds it, the add-on's own or that of the plan beside it. */
    readonly retirementId: string;
    /** The booking that switched, or ran beside the plan that did: the only one the price is held for. */
    readonly subscriptionBundleId: string;
    readonly bundleVersionId: string;
    readonly until: Date;
    readonly amountNet: number;
    /**
     * The key of the plan the price is held beside, where the plan switched:
     * beside another one the add-on costs what it costs there. Null where the
     * add-on itself did, whose difference comes off beside any plan.
     */
    readonly besidePlan: string | null;
    /**
     * The key of the plan the subscription left, beside which the add-on costs
     * what is held; null where the add-on itself switched.
     */
    readonly heldAsBeside: string | null;
    /**
     * What its entries are written under beside other discounts of its line,
     * which may come off the plan in the same period; null where it is alone.
     */
    readonly ownKey: string | null;
}

/**
 * The add-on price a retirement's switch holds on a generated discount line,
 * or null for any other line: the booking it is held for, the version it is
 * held on, until when, and how much per period (`SC-BUN-096`, `SC-BUN-116`). A
 * plan's held price names a plan version instead, and is read by `priceHoldOf`.
 */
export function addOnHoldOf(line: {
    kind: string;
    sourceKey: string;
    metadata?: unknown;
}): AddOnHold | null {
    const metadata = line.metadata;
    if (line.kind !== 'discount' || !isRecord(metadata) || metadata.generated !== true) return null;
    const hold = metadata.priceHold;
    if (
        !isRecord(hold) ||
        typeof hold.subscriptionBundleId !== 'string' ||
        typeof hold.bundleVersionId !== 'string'
    ) {
        return null;
    }
    if (typeof hold.until !== 'string') return null;
    const until = new Date(hold.until);
    if (Number.isNaN(until.getTime())) return null;
    const { promoCodeSnapshot, promotionSnapshots } = metadata;
    const isAlone =
        !isRecord(promoCodeSnapshot) &&
        !(Array.isArray(promotionSnapshots) && promotionSnapshots.some(isRecord));
    const { subscriptionBundleId, bundleVersionId } = hold;
    const retirementId = typeof hold.retirementId === 'string' ? hold.retirementId : line.sourceKey;
    return {
        retirementId,
        subscriptionBundleId,
        bundleVersionId,
        until,
        amountNet: numberOr0(hold.resolvedAmountNet),
        besidePlan: typeof hold.besidePlan === 'string' ? hold.besidePlan : null,
        heldAsBeside: typeof hold.heldAsBeside === 'string' ? hold.heldAsBeside : null,
        ownKey: isAlone ? null : keyOfAHold(retirementId, hold),
    };
}

export function chargeOf(
    input: ChargeDerivationInput,
    contract: ContractCharged,
    line: ContractLineItemRecord,
    charge: {
        origin: SubscriberChargeOrigin;
        source: NewSubscriberCharge['source'];
        sourceRef: string;
        period: ChargePeriod;
        amountNet: number;
        bookedAt: Date;
    },
): NewSubscriberCharge {
    return {
        subscriberId: input.subscriberId,
        tenantId: input.subscription.tenantId,
        subscriptionId: input.subscription.id,
        contractId: contract.id,
        contractLineItemId: line.id,
        origin: charge.origin,
        source: charge.source,
        sourceRef: charge.sourceRef,
        periodStart: charge.period.start,
        periodEnd: charge.period.end,
        currency: line.currency,
        // Rounded once, here, where it is derived (`SC-PRIC-018`).
        amountNet: toCents(charge.amountNet) / CENTS,
        bookedAt: charge.bookedAt,
        // A correction is written by the cancellation it belongs to
        // (`counterEntryOf`); the store refuses one without what it corrects.
        correction: null,
    };
}

/**
 * The key the account keeps one entry under — subscription, source, source
 * reference, period start and origin — however often the entry is derived
 * (`SubscriberLedgerRepository.recordCharges`).
 */
export function entryKeyOf(entry: AccountEntry): string {
    return [
        entry.subscriptionId,
        entry.source,
        entry.sourceRef,
        entry.periodStart.getTime(),
        entry.origin,
    ].join('|');
}

/**
 * What a reduction's move from one moment and of one origin is written under,
 * `n` counting the moves the account already keeps there: the reduction's key
 * for the first, `<key>#<n>` for each further one. A withdrawal's reduction
 * moves more than once from its first day where what its period costs changes
 * more than once — an invoice cancelled, then its replacement — and the
 * account keeps one entry per key (`entryKeyOf`). The number is read off the
 * journal, so two derivations from one state number a move alike and the key
 * writes it once. The keys of withdrawal reductions hold no `#`
 * (`reductionSourceKeyOf`).
 */
export function moveRefOf(key: string, n: number): string {
    return n === 0 ? key : `${key}${MOVE_NUMBER}${n}`;
}

/**
 * The first reference of `key` (`moveRefOf`) under which `entries` hold nothing
 * of that origin and source from `start` yet. The unused rest credited at an
 * end is numbered this way too: a change made after the end opens a period
 * inside the one that was credited, and its rest begins at the same moment.
 */
export function freeMoveRefOf(
    key: string,
    { origin, source, start }: Pick<AccountEntry, 'origin' | 'source'> & { readonly start: Date },
    entries: readonly AccountEntry[],
): string {
    const taken = new Set(
        entries
            .filter(
                (entry) =>
                    entry.source === source &&
                    entry.origin === origin &&
                    sameInstant(entry.periodStart, start) &&
                    isMoveOf(entry.sourceRef, key),
            )
            .map((entry) => entry.sourceRef),
    );
    let n = 0;
    while (taken.has(moveRefOf(key, n))) n += 1;
    return moveRefOf(key, n);
}

/** Whether `sourceRef` is `key` or one of its further numbers (`moveRefOf`). */
export function isMoveOf(sourceRef: string, key: string): boolean {
    return sourceRef === key || sourceRef.startsWith(`${key}${MOVE_NUMBER}`);
}

/**
 * What a promotion on an add-on is written under beside the add-on's charge:
 * the key its discount line is booked under (`bookedKeyOf`), and the booking it
 * comes off. One line may hold a promotion on the plan and one on an add-on, and
 * the account keeps one entry per key (`entryKeyOf`).
 */
export function addOnPromotionRefOf(key: string, subscriptionBundleId: string): string {
    return `${key}${OFF_BOOKING}${subscriptionBundleId}`;
}

/** The plan or a booking, as its charges name it. */
export type ItemCharged = Pick<AccountEntry, 'source' | 'sourceRef'>;

/**
 * Whether the discount `entry`, written for the contract line `line`, comes off
 * the charges of `item`: a price held for a booking, a feature withdrawal's
 * reduction of it and a promotion on its add-on off that booking's, every other
 * discount off the plan's. A price held on the line of other discounts is
 * known by its key (`AddOnHold.ownKey`). An entry on an add-on names its booking
 * (`addOnPromotionRefOf`), one of those `account` charges: it stands beside a
 * charge of it. Any other is the plan's, whatever characters the key it is
 * written under holds, an application's among them. An entry that holds a
 * whole line, promotions on add-ons among it, counts with the plan to the end
 * of its period: it says nothing of whose part is how much.
 */
export function comesOff(
    entry: Pick<AccountEntry, 'sourceRef'>,
    line: Pick<ContractLineItemRecord, 'kind' | 'sourceKey' | 'metadata'>,
    item: ItemCharged,
    account: readonly ItemCharged[],
): boolean {
    const namesBooking = ({ source, sourceRef }: ItemCharged) =>
        source === 'bundle' && entry.sourceRef.endsWith(addOnPromotionRefOf('', sourceRef));
    const hold = addOnHoldOf(line);
    const isHeld = hold !== null && (hold.ownKey ?? entry.sourceRef) === entry.sourceRef;
    const booking = (isHeld ? hold : withdrawalReductionOf(line))?.subscriptionBundleId ?? null;
    if (item.source === 'bundle') return booking === item.sourceRef || namesBooking(item);
    return booking === null && !account.some(namesBooking);
}

export function sameInstant(a: Date, b: Date | null): boolean {
    return b !== null && a.getTime() === b.getTime();
}

export function lineById(
    contracts: readonly ContractCharged[],
    id: string,
): ContractLineItemRecord | null {
    for (const contract of contracts) {
        const line = contract.lineItems.find((item) => item.id === id);
        if (line) return line;
    }
    return null;
}

/** The key of the plan `contract` is for, or null where it has no plan line. */
export function planKeyOf({
    lineItems,
}: {
    readonly lineItems: readonly Pick<ContractLineItemRecord, 'kind' | 'sourceKey'>[];
}): string | null {
    return lineItems.find(({ kind }) => kind === 'plan')?.sourceKey ?? null;
}

export function byEffectiveFrom(a: ContractCharged, b: ContractCharged): number {
    return a.effectiveFrom.getTime() - b.effectiveFrom.getTime();
}

export function numberOr0(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
