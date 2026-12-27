// A promotion runs from a day to a day. The list and the timeline above it write
// both as the reader does; the date fields below keep the form a browser reads.

// @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import type { PromotionRow } from '@saasicat/core';
import { afterEach, describe, expect, test } from 'vitest';
import { ref } from 'vue';

import MarketingPromotionsTab from '../../src/features/marketing/MarketingPromotionsTab.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

function promotion(over: Partial<PromotionRow>): PromotionRow {
    return {
        id: 'pr-1',
        internalLabel: 'Winter',
        type: 'percent',
        value: 10,
        color: '#2563eb',
        validFrom: '2098-12-01',
        validTo: '2098-12-31',
        billingCycle: 'both',
        appliesTo: [],
        priority: 0,
        onlyLocales: null,
        requiresCoupon: false,
        codes: [],
        i18n: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...over,
    };
}

function mountTab(locale: 'de' | 'en', promotions: PromotionRow[]) {
    const never = async () => {
        throw new Error('nothing is written here');
    };
    // SAFETY: the key is the symbol the tab injects under, typed as Vue's
    // injection key rather than as a symbol.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const wrapper = mountWithQuasar(MarketingPromotionsTab, {
        attachTo: document.body,
        props: {
            promotions,
            plans: [],
            activeLocales: ['de'],
            create: never,
            update: never,
            remove: never,
        },
        global: { provide: { [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }) } },
    });
    mounted.push(wrapper);
    return wrapper;
}

describe('the days of a promotion', () => {
    for (const [locale, period] of [
        ['de', '01.12.2098 → 31.12.2098'],
        ['en', '12/01/2098 → 12/31/2098'],
    ] as const) {
        test(`are written as ${locale} writes them, in its row and on its bar`, () => {
            const tab = mountTab(locale, [promotion({})]);

            expect(tab.get('.mc-promo-row-when').text()).toContain(period);
            expect(tab.get('.mc-promo-bar').attributes('title')).toBe(`Winter · ${period}`);
        });
    }

    test('stay the days a date field reads, once the row is open', async () => {
        const tab = mountTab('de', [promotion({})]);

        await tab.get('.mc-promo-bar').trigger('click');

        const fields = tab.findAll<HTMLInputElement>('input[type="date"]');
        expect(fields.map((field) => field.element.value)).toEqual(['2098-12-01', '2098-12-31']);
    });

    test('order the list by day, not by how a day is written', () => {
        const tab = mountTab('de', [
            promotion({ id: 'pr-late', internalLabel: 'Late', validFrom: '2099-01-02' }),
            promotion({ id: 'pr-early', internalLabel: 'Early', validFrom: '2098-12-15' }),
        ]);

        expect(tab.findAll('.mc-promo-row-title').map((title) => title.text())).toEqual([
            'Early',
            'Late',
        ]);
    });
});
