// What a plan change or a return moves at the same moment on the contract it
// follows (`earlierContractNet`): said beside the amount due, in the words of
// its sign, since it is on an invoice of its own and not part of that amount.

import { messageText } from '../message-parts.js';

/** The two sentences, each with `{amount}` as the application writes amounts. */
export interface EarlierContractTexts {
    charged: string;
    credited: string;
}

/**
 * The sentence for `net`, positive where the tenant owes it; `null` where
 * nothing is moved, and where the server does not state it.
 */
export function earlierContractSentence(
    net: number | null | undefined,
    texts: EarlierContractTexts,
    formatCurrency: (amount: number) => string,
): string | null {
    if (!net) return null;
    return messageText(net > 0 ? texts.charged : texts.credited, {
        amount: formatCurrency(Math.abs(net)),
    });
}
