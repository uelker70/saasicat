// Which of the entries just derived for an account are an add-on's: its own
// charges, and whatever discount or reduction comes off them. A change that
// ends an add-on charges those alone, and leaves the plan and the add-ons that
// run on to the next renewal.

import type { NewSubscriberCharge } from '@saasicat/core';

import type { ChargeDerivationInput } from './charge-derivation.js';
import { comesOff, lineById } from './charge-entries.js';

/** Those of `charges`, derived from `input`, that are of the bookings `ids` names. */
export function chargesOfBookings(
    charges: readonly NewSubscriberCharge[],
    ids: readonly string[],
    input: Pick<ChargeDerivationInput, 'contracts' | 'contractsAsWritten' | 'written'>,
): NewSubscriberCharge[] {
    const contracts = [...input.contracts, ...(input.contractsAsWritten ?? [])];
    const account = [...input.written, ...charges];
    return charges.filter((charge) => {
        if (charge.source === 'bundle') return ids.includes(charge.sourceRef);
        const line = charge.source === 'discount' && lineById(contracts, charge.contractLineItemId);
        if (!line) return false;
        return ids.some((id) =>
            comesOff(charge, line, { source: 'bundle', sourceRef: id }, account),
        );
    });
}
