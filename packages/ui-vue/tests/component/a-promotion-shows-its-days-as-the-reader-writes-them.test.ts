// A promotion runs from a day to a day. The list and the timeline above it write
// both as the reader does; the date fields below keep the form a browser reads.

// @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import type { PromotionRow, UpdatePromotionData } from '@saasicat/core';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import { ref } from 'vue';

import MarketingPromotionsTab from '../../src/features/marketing/MarketingPromotionsTab.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { PromotionsApiError } from '../../src/vue/use-promotions.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { promotion } from './support/price-page.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    notices.length = 0;
    document.body.innerHTML = '';
});

type Saved = (id: string, data: UpdatePromotionData) => void;

/** What the operator was told of the tabs a case mounted: kind and sentence. */
const notices: [string, string][] = [];

function mountTab(locale: 'de' | 'en', promotions: PromotionRow[], onUpdate?: Saved) {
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

// @requirement SC-MKT-041 — A promotion whose stored value is damaged applies to nothing and stops nothing else
describe('a promotion whose stored value is damaged', () => {
    for (const [locale, chip, hint] of [
        ['de', 'Wert beschädigt', 'gilt deshalb nicht'],
        ['en', 'Damaged value', 'does not apply'],
    ] as const) {
        test(`says so in ${locale} and offers no field that would save a part of a value`, async () => {
            const tab = mountTab(locale, [promotion({ type: 'intro', value: null })]);

            expect(tab.text()).toContain(chip);
            await tab.get('.mc-promo-bar').trigger('click');

            expect(tab.get('[role="alert"]').text()).toContain(hint);
            expect(tab.findAll('.mc-promo-valrow input[type="number"]')).toEqual([]);
        });
    }

    test('gets a value of its type by choosing the type again', async () => {
        const saved: unknown[] = [];
        const tab = mountTab('en', [promotion({ type: 'percent', value: null })], (id, data) => {
            saved.push([id, data]);
        });
        await tab.get('.mc-promo-bar').trigger('click');

        await tab.get('.mc-promo-typeopt.active').trigger('click');

        expect(saved).toEqual([['pr-winter', { type: 'percent', value: 10 }]]);
    });

    test('shows why another change to it was refused', async () => {
        const tab = mountTab('en', [promotion({ type: 'percent', value: null })], () => {
            throw new PromotionsApiError(
                422,
                { code: 'PROMOTION_VALUE_INVALID', params: { type: 'percent' } },
                'Promotions API responded with HTTP 422',
            );
        });
        await tab.get('.mc-promo-bar').trigger('click');

        await tab.get('.mc-promo-editor-col input').setValue('Spring');
        await flushPromises();

        expect(notices).toEqual([['negative', expect.stringContaining('percentage')]]);
    });
});
