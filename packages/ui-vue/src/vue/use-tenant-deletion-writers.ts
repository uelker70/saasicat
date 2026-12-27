// How the tenant's page and the subscriber's record write the days, moments,
// sizes, counts and amounts of a deletion: in the operator's language, a moment with
// its year and its zone named, since the record is read long after the
// deletion, without the system. One place, so the two pages write the same
// deletion alike.

import { computed, type ComputedRef } from 'vue';

import { formatCurrency } from '../client/i18n/currency.js';
import { formatDay, formatFileSize, formatMomentOnRecord } from '../client/i18n/format.js';
import type { TenantDeletionPageWriters } from '../client/tenant-deletion-lines.js';
import { useSuperAdminI18n } from './use-super-admin-i18n.js';

export type { TenantDeletionPageWriters } from '../client/tenant-deletion-lines.js';

export function useTenantDeletionWriters(): ComputedRef<TenantDeletionPageWriters> {
    const { intlLocale, locale: language } = useSuperAdminI18n();
    return computed(() => {
        const locale = intlLocale.value;
        const counts = new Intl.NumberFormat(locale);
        return {
            day: (day) => formatDay(day, locale),
            moment: (iso) => formatMomentOnRecord(iso, locale),
            size: (bytes) => formatFileSize(bytes, locale),
            count: (value) => counts.format(value),
            money: (amount, currency) => formatCurrency(amount, language.value, currency),
        };
    });
}
