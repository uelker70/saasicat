// What a promo code takes off and how often it was used, as a page writes it:
// `20 %`, `15 €`, `1.200`.

import type { PromoCodeValueType } from '@saasicat/core';

import { formatCurrency } from './i18n/currency.js';
import type { SaLocale } from './i18n/locale.js';
import { asSent } from './value-names.js';

/**
 * How a page writes a discount: the interface's language — its code, which amounts are written by,
 * and its `Intl` tag — and the currency an absolute one is of, the installation's.
 */
export interface DiscountWriting {
    locale: SaLocale;
    intlLocale: string;
    currency: string;
}

const WRITERS: Readonly<
    Record<PromoCodeValueType, (value: number, writing: DiscountWriting) => string>
> = {
    PERCENT: (value, { intlLocale }) =>
        new Intl.NumberFormat(intlLocale, {
            style: 'unit',
            unit: 'percent',
            maximumFractionDigits: 2,
        }).format(value),
    ABSOLUTE: (value, { locale, currency }) => formatCurrency(value, locale, currency),
};

/** The number `value` states, as a server sends one (`25` or `"25.00"`), or null. */
export function amountOf(value: unknown): number | null {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : null;
}

/** How many, as the interface's language writes a number; one that is none reads as it was sent. */
export function promoCountText(value: unknown, intlLocale: string): string {
    return amountOf(value)?.toLocaleString(intlLocale) ?? asSent(value);
}

/**
 * The discount in the unit its type gives it. A type the platform does not know
 * gives none, so its value reads as it was sent, as does one that is no number;
 * a dash where there is none.
 */
export function promoDiscountText(
    valueType: unknown,
    value: unknown,
    writing: DiscountWriting,
): string {
    const amount = amountOf(value);
    if (amount !== null && (valueType === 'PERCENT' || valueType === 'ABSOLUTE')) {
        return WRITERS[valueType](amount, writing);
    }
    return asSent(value);
}
