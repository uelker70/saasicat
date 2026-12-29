// What a promotion's value may be, for the type it has.
//
// Only the bounds no price could make sense of are refused here: a percentage
// above 100 or at 0, a negative amount, a negative intro price, a part of a
// month. Whether an intro price or an amount fits a line depends on the price
// it meets, which differs per plan and rhythm and moves when a new version is
// published, so that bound is held where a promotion is resolved (`applyPromo`).

import { UnprocessableEntityException } from '@nestjs/common';
import { CATALOG_ERROR_CODES, promotionValueOf } from '@saasicat/core';
import type { PromotionType } from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';

/** Throws unless `value` is one a promotion of `type` takes. */
export function assertPromotionValue(type: PromotionType, value: unknown): void {
    if (takesValue(type, value)) return;
    throw new UnprocessableEntityException(
        codedError(CATALOG_ERROR_CODES.PROMOTION_VALUE_INVALID, { type }),
    );
}

function takesValue(type: PromotionType, value: unknown): boolean {
    const held = promotionValueOf(type, value);
    if (held === null) return false;
    if (typeof held === 'object') return held.price >= 0 && isMonths(held.months);
    switch (type) {
        case 'percent':
            return held > 0 && held <= 100;
        case 'amount':
            return held > 0;
        case 'freeMonths':
            return isMonths(held);
        default:
            return false;
    }
}

function isMonths(value: number): boolean {
    return Number.isInteger(value) && value >= 1;
}
