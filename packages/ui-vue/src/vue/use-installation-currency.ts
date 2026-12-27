// The currency of the installation's own prices — its plans, its add-ons, its promotions and its promo
// codes —, as the shell's manifest names it from `config/saas.yaml`: one composable for every page and
// form that writes such a price. What was concluded or billed names its currency beside the amount
// and is written in that one, since it stays what it was when the configured currency changes.

import { DEFAULT_CURRENCY, currencySign, formatCurrency } from '../client/i18n/currency.js';
import { formatMessage } from '../client/i18n/format.js';
import { useSuperAdminI18n } from './use-super-admin-i18n.js';
import { useSuperAdminManifest } from './use-super-admin-context.js';

export interface InstallationCurrency {
    /** ISO 4217; `DEFAULT_CURRENCY` where the manifest names none. */
    code: string;
    /** `amount` in it, in the interface's language (`formatCurrency`). */
    money(amount: number | string | null | undefined): string;
    /** How it is written beside a field: `€`, or the code where it has no sign. */
    sign(): string;
    /** `text` with its `{currency}` filled in, for the words beside a field that takes an amount. */
    named(text: string): string;
}

export function useInstallationCurrency(): InstallationCurrency {
    const { locale } = useSuperAdminI18n();
    const code = useSuperAdminManifest()?.planCatalogSnapshot?.currency ?? DEFAULT_CURRENCY;
    const sign = () => currencySign(locale.value, code);
    return {
        code,
        money: (amount) => formatCurrency(amount, locale.value, code),
        sign,
        named: (text) => formatMessage(text, { currency: sign() }),
    };
}
