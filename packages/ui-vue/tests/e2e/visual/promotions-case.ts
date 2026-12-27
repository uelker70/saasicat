import { defineComponent, h } from 'vue';
import type { PromotionRow } from '@saasicat/core';

import MarketingPromotionsTab from '../../../src/features/marketing/MarketingPromotionsTab.vue';
import AdminBody from '../../../src/ui/page/AdminBody.vue';
import AdminPage from '../../../src/ui/page/AdminPage.vue';
import AdminSection from '../../../src/ui/page/AdminSection.vue';

// The promotions of the price page, in the frame that page puts them in. Not on
// the page itself: a promotion that runs changes a price of its preview, so the
// page's own cases would come to depend on it.

/** One promotion that runs and one to come, around the day the fixture stands on. */
const PROMOTIONS: PromotionRow[] = [
    {
        id: 'promotion-launch',
        internalLabel: 'Launch in January',
        // The type whose value takes the widest row: a number of months at a price.
        type: 'intro',
        value: { price: 9.9, months: 3 },
        appliesTo: ['STARTER', 'PRO'],
        billingCycle: 'monthly',
        validFrom: '2026-01-01',
        validTo: '2026-01-31',
        priority: 5,
        onlyLocales: ['de'],
        requiresCoupon: false,
        codes: [],
        color: '#2563eb',
        i18n: { de: { badge: 'Aktion' }, en: { badge: 'Promotion' } },
        createdAt: '2026-01-01T09:00:00.000Z',
        updatedAt: '2026-01-01T09:00:00.000Z',
    },
    {
        id: 'promotion-spring',
        internalLabel: 'Spring',
        type: 'amount',
        value: 5,
        appliesTo: [],
        billingCycle: 'both',
        validFrom: '2026-03-01',
        validTo: '2026-03-31',
        priority: 1,
        onlyLocales: null,
        requiresCoupon: false,
        codes: [],
        color: '#059669',
        i18n: {},
        createdAt: '2026-01-02T09:00:00.000Z',
        updatedAt: '2026-01-02T09:00:00.000Z',
    },
];

export default defineComponent({
    setup: () => () =>
        h(AdminPage, () =>
            h(AdminBody, () =>
                h(AdminSection, () =>
                    h(MarketingPromotionsTab, {
                        promotions: PROMOTIONS,
                        plans: [
                            { key: 'STARTER', label: 'Starter' },
                            { key: 'PRO', label: 'Pro' },
                        ],
                        activeLocales: ['en', 'de'],
                        availableLocales: ['en', 'de'],
                        currency: 'EUR',
                        create: async () => PROMOTIONS[0],
                        update: async () => PROMOTIONS[0],
                        remove: async () => {},
                        deletingIds: [],
                    }),
                ),
            ),
        ),
});
