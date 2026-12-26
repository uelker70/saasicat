// What a promo code takes off, as a page writes it: `20 %` or `15 €`.

import type { PromoCodeValueType } from '@saasicat/core';

import { formatCurrency } from './i18n/currency.js';
import type { SaLocale } from './i18n/locale.js';
import { asSent } from './value-names.js';

/** The interface's language: its code, which amounts are written by, and its `Intl` tag. */
export interface DiscountLanguage {
    locale: SaLocale;
    intlLocale: string;
}

const WRITERS: Readonly<
    Record<PromoCodeValueType, (value: number, language: DiscountLanguage) => string>
> = {
    PERCENT: (value, { intlLocale }) =>
        new Intl.NumberFormat(intlLocale, {
            style: 'unit',
            unit: 'percent',
            maximumFractionDigits: 2,
        }).format(value),
    ABSOLUTE: (value, { locale }) => formatCurrency(value, locale),
};

/** The number `value` states, as a server sends one (`25` or `"25.00"`), or null. */
export function amountOf(value: unknown): number | null {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : null;
}

/**
 * The discount in the unit its type gives it. A type the platform does not know
 * gives none, so its value reads as it was sent, as does one that is no number;
 * a dash where there is none.
 */
export function promoDiscountText(
    valueType: unknown,
    value: unknown,
    language: DiscountLanguage,
): string {
    const amount = amountOf(value);
    if (amount !== null && (valueType === 'PERCENT' || valueType === 'ABSOLUTE')) {
        return WRITERS[valueType](amount, language);
    }
    return asSent(value);
}
