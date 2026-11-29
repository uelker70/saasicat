// The rhythms a plan is sold and billed in, and the one reading of a value as
// one of them.

import type { BillingCycle } from './promo-code.types.js';

// Keyed rather than listed, so that a rhythm added to the type fails to compile
// here until it is read as well.
const BY_NAME: { readonly [C in BillingCycle]: C } = { MONTHLY: 'MONTHLY', YEARLY: 'YEARLY' };

/** The rhythms a plan is sold and billed in, as `BillingCycle` spells them. */
export const BILLING_CYCLES: readonly BillingCycle[] = Object.values(BY_NAME);

/**
 * Throws unless `value` is one of `BILLING_CYCLES`, spelled as it is there.
 *
 * The rules that price a rhythm ask whether it is `YEARLY` and answer
 * anything else as a month, so a value outside the two — `yearly` read from a
 * column of an application's own, an empty one, `WEEKLY` — would be priced as
 * a month without a word: a yearly subscription recorded at its monthly price.
 * The platform's routes refuse such a value at their validation; this refuses
 * it where a value is handed to a port or read back from a store, asked before
 * anything is priced. `subject` names what was asked for in it.
 */
export function assertBillingCycle(value: unknown, subject: string): asserts value is BillingCycle {
    if (BILLING_CYCLES.some((cycle) => cycle === value)) return;
    const shown = typeof value === 'string' ? `'${value}'` : String(value);
    throw new RangeError(
        `${subject} names the billing rhythm ${shown}, which is none of ${BILLING_CYCLES.join(', ')}.`,
    );
}
