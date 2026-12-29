// Refuses a promotion's value its type cannot take. `promotionValueOf` holds the
// rule, which a stored value is read by as well; a percentage above 100 is
// refused here alone, since one already stored takes the whole price.

import { UnprocessableEntityException } from '@nestjs/common';
import { CATALOG_ERROR_CODES, promotionValueOf } from '@saasicat/core';
import type { PromotionType } from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';

/** Throws unless `value` is one a promotion of `type` takes. */
export function assertPromotionValue(type: PromotionType, value: unknown): void {
    const held = promotionValueOf(type, value);
    const moreThanThePrice = type === 'percent' && typeof held === 'number' && held > 100;
    if (held !== null && !moreThanThePrice) return;
    throw new UnprocessableEntityException(
        codedError(CATALOG_ERROR_CODES.PROMOTION_VALUE_INVALID, { type }),
    );
}
