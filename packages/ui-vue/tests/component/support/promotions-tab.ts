// The promotions of the pricing page, mounted alone: what an edit sends and what
// the operator is told are read off the two lists handed back.

import type { PromotionRow, UpdatePromotionData } from '@saasicat/core';
import { afterEach } from 'vitest';
import { ref } from 'vue';

import MarketingPromotionsTab from '../../../src/features/marketing/MarketingPromotionsTab.vue';
import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
} from '../../../src/vue/use-super-admin-i18n.js';

const mounted: { unmount: () => void }[] = [];

/** What the operator was told since the case began: kind and sentence. */
export const notices: [string, string][] = [];

afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    notices.length = 0;
    document.body.innerHTML = '';
});

export function mountPromotionsTab(
    locale: 'de' | 'en',
    promotions: PromotionRow[],
    onUpdate?: (id: string, data: UpdatePromotionData) => void,
) {
    const never = async () => {
        throw new Error('nothing is written here');
    };
    // SAFETY: the key is the symbol the tab injects under, typed as Vue's
    // injection key rather than as a symbol.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    // SAFETY: as above, for the notify port.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    const wrapper = mountWithQuasar(MarketingPromotionsTab, {
        attachTo: document.body,
        props: {
            promotions,
            plans: [],
            activeLocales: ['de'],
            availableLocales: ['de'],
            currency: 'EUR',
            deletingIds: [],
            create: never,
            update: onUpdate ?? never,
            remove: never,
        },
        global: {
            provide: {
                [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
                [notifyKey]: (kind: string, message: string) => notices.push([kind, message]),
            },
        },
    });
    mounted.push(wrapper);
    return wrapper;
}
