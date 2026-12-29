// What the time since a retirement's date costs where its move never came: the
// subscriber left the version before a run could make it. Pure, beside
// `charge-derivation.ts`.
//
// The subscriber was told that from the date they are on the replacement, at its
// price. Nobody made that so, and they ran on with what they had. So each period
// that begins on the date or later costs, line by line, the lower of what the
// line says and what was announced for it: they neither pay the old price where
// a lower one was promised, nor a higher one for a version they never got. A
// period begun before the date keeps its price.
//
// Read from the contract in force as the period begins, since no contract of the
// move prices it. Where one does, or the switch the retirement offers was taken,
// that contract says what everything costs, and nothing here applies.

import type { ContractLineItemRecord } from '@saasicat/core';

import { isWrittenBy, type ContractCharged } from './charge-entries.js';
import { wasInForce } from './contracts-as-priced.js';

/** A price per period in each rhythm, net; null where it is not sold in it. */
export interface NetPerRhythm {
    readonly monthlyNet: number | null;
    readonly yearlyNet: number | null;
}

/** What the subscriber was told, or would have been charged, from a retirement's date on. */
export interface AnnouncedPrices {
    /** The replacement itself. */
    readonly plan: NetPerRhythm;
    /** Each add-on version beside the replacement, by its id; one missing here costs what its line says. */
    readonly addOns: ReadonlyMap<string, NetPerRhythm>;
}

/** A plan version a retirement moves the subscription off, from the date it was told. */
export interface RetiredPlanVersion {
    planVersionId: string;
    from: Date;
    /** The retirement, whose mark the contract its move or switch writes carries. */
    retirementId: string;
    /**
     * Set where its move comes no more: what was announced from `from` on. Left
     * out, the move may still come, and the periods from `from` wait for the
     * contract it writes.
     */
    announced?: AnnouncedPrices | null;
}

/** A retirement whose move never came, and what was announced instead. */
export type MissedMove = RetiredPlanVersion & { readonly announced: AnnouncedPrices };

/** Those of `retired` whose move comes no more, and that no contract was ever written for. */
export function missedMovesOf(
    retired: readonly RetiredPlanVersion[],
    contracts: readonly ContractCharged[],
): MissedMove[] {
    return retired.filter(
        (one): one is MissedMove =>
            Boolean(one.announced) && !isWrittenIntoAContract(one.retirementId, contracts),
    );
}

/** Whether the move of `retirementId`, or the switch it offers, wrote one of `contracts` that was in force. */
export function isWrittenIntoAContract(
    retirementId: string,
    contracts: readonly ContractCharged[],
): boolean {
    return contracts.some(
        (contract) =>
            wasInForce(contract) &&
            contract.lineItems.some(
                (line) => line.kind === 'plan' && isWrittenBy(line, retirementId),
            ),
    );
}

/** A line that prices a period, with its contract and the moment the period begins. */
export interface LineOfAPeriod {
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
    readonly start: Date;
}

/**
 * What a whole period of `line` costs that begins at `start`: the lower of its
 * price and the announced one from the date of a move that never came, while
 * the contract still names the version retired; its price otherwise.
 */
export function netSinceTheDate(
    missed: readonly MissedMove[],
    { contract, line, start }: LineOfAPeriod,
): number {
    const move = missed.find(
        ({ from, planVersionId }) => from <= start && namesPlan(contract, planVersionId),
    );
    return Math.min(line.priceNet, (move && announcedFor(line, move)) ?? line.priceNet);
}

/**
 * What the plan line `line` counts for as `next` takes its place at `at`, in a
 * period that began at `start`. A change that leaves the retired version after
 * the date counts from the price announced, as after a move made on time: in a
 * period begun since at what that period costs (`netSinceTheDate`), and in one
 * begun before at the announced price itself. A contract written anew on the
 * same version is no change of price.
 */
export function netLeftBehind(
    missed: readonly MissedMove[],
    left: LineOfAPeriod,
    {
        line: next,
        at,
    }: { readonly line: Pick<ContractLineItemRecord, 'sourceVersionId'>; readonly at: Date },
): number {
    const { line, start } = left;
    if (next.sourceVersionId === line.sourceVersionId) return line.priceNet;
    const move = missed.find(
        ({ from, planVersionId }) => from < at && planVersionId === line.sourceVersionId,
    );
    if (!move) return line.priceNet;
    if (move.from <= start) return netSinceTheDate(missed, left);
    return announcedFor(line, move) ?? line.priceNet;
}

/** What was announced for `line` in its rhythm; null where nothing was. */
function announcedFor(line: ContractLineItemRecord, { announced }: MissedMove): number | null {
    const net =
        line.kind === 'plan'
            ? announced.plan
            : line.sourceVersionId === null
              ? undefined
              : announced.addOns.get(line.sourceVersionId);
    if (!net) return null;
    return line.billingCycle === 'yearly' ? net.yearlyNet : net.monthlyNet;
}

function namesPlan({ lineItems }: ContractCharged, planVersionId: string): boolean {
    return lineItems.some(
        ({ kind, sourceVersionId }) => kind === 'plan' && sourceVersionId === planVersionId,
    );
}
