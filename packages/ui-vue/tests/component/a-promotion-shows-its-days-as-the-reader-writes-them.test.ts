// A promotion runs from a day to a day. The list and the timeline above it write
// both as the reader does; the date fields below keep the form a browser reads.

// @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { describe, expect, test } from 'vitest';

import { promotion } from './support/price-page.js';
import { mountPromotionsTab } from './support/promotions-tab.js';

describe('the days of a promotion', () => {
    for (const [locale, period] of [
        ['de', '01.12.2098 → 31.12.2098'],
        ['en', '12/01/2098 → 12/31/2098'],
    ] as const) {
        test(`are written as ${locale} writes them, in its row and on its bar`, () => {
            const tab = mountPromotionsTab(locale, [promotion({})]);

            expect(tab.get('.mc-promo-row-when').text()).toContain(period);
            expect(tab.get('.mc-promo-bar').attributes('title')).toBe(`Winter · ${period}`);
        });
    }

    test('stay the days a date field reads, once the row is open', async () => {
        const tab = mountPromotionsTab('de', [promotion({})]);

        await tab.get('.mc-promo-bar').trigger('click');

        const fields = tab.findAll<HTMLInputElement>('input[type="date"]');
        expect(fields.map((field) => field.element.value)).toEqual(['2098-12-01', '2098-12-31']);
    });

    test('order the list by day, not by how a day is written', () => {
        const tab = mountPromotionsTab('de', [
            promotion({ id: 'pr-late', internalLabel: 'Late', validFrom: '2099-01-02' }),
            promotion({ id: 'pr-early', internalLabel: 'Early', validFrom: '2098-12-15' }),
        ]);

        expect(tab.findAll('.mc-promo-row-title').map((title) => title.text())).toEqual([
            'Early',
            'Late',
        ]);
    });
});
