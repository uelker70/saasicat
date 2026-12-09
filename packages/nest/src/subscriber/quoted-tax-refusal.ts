import { SUBSCRIBER_ERROR_CODES, TAX_ERROR_CODES } from '@saasicat/core';
import type { QuotedTax, QuotedTaxRefusal } from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';

/**
 * The refusal a contract for the subscriber meets where `tax` says why no
 * treatment is decided for it, worded as the write refuses it — the code and
 * the values of `identityIncomplete` and of `TaxTreatments.decide` — so a
 * preview names it before the tenant confirms; `null` for any other tax.
 * `adapter` is the name of the tax adapter bound, `null` where none is, and
 * nothing is refused then: without an adapter no contract asks for either.
 *
 * A tenant without a subscriber (`undecided` with neither) is not refused
 * here: the write refuses it with `SUBSCRIBER_REQUIRED`, which is not a matter
 * of its tax.
 */
export function refusalOfQuotedTax(
    tax: QuotedTax,
    adapter: string | null,
): QuotedTaxRefusal | null {
    if (tax.basis !== 'undecided' || adapter === null) return null;
    if (tax.missing.length > 0) {
        const missing = [...tax.missing];
        return {
            code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
            message: codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE, { missing })
                .message,
            params: { missing },
        };
    }
    if (tax.refusal === null) return null;
    const reason = tax.refusal;
    return {
        code: TAX_ERROR_CODES.TAX_TREATMENT_NOT_SUPPORTED,
        message: codedError(TAX_ERROR_CODES.TAX_TREATMENT_NOT_SUPPORTED, { adapter, reason })
            .message,
        params: { adapter, reason },
    };
}
