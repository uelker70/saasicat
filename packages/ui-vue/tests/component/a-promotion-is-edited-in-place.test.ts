// An operator edits a promotion in its row: a field saves once they are done with
// it, and a refusal is shown.

import type { PromotionValue, UpdatePromotionData } from '@saasicat/core';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PromotionsApiError } from '../../src/vue/use-promotions.js';
import { promotion } from './support/price-page.js';
import { mountPromotionsTab, notices } from './support/promotions-tab.js';

describe('a field of a promotion', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function openEditor(type: 'percent' | 'intro', value: PromotionValue) {
        const saved: UpdatePromotionData[] = [];
        const tab = mountPromotionsTab('en', [promotion({ type, value })], (_id, data) => {
            saved.push(data);
        });
        await tab.get('.mc-promo-bar').trigger('click');
        const fields = tab.findAll<HTMLInputElement>('.mc-promo-valrow input[type="number"]');
        const typeInto = async (index: number, ...typed: string[]) => {
            for (const text of typed) {
                fields[index].element.value = text;
                await fields[index].trigger('input');
            }
        };
        return { fields, saved, typeInto };
    }

    test('is saved once with what it says when the typing pauses', async () => {
        const { saved, typeInto } = await openEditor('percent', 20);

        await typeInto(0, '', '1', '15');
        expect(saved).toEqual([]);
        await vi.runAllTimersAsync();

        expect(saved).toEqual([{ value: 15 }]);
    });

    test('is saved at once when it is left', async () => {
        const { fields, saved, typeInto } = await openEditor('percent', 20);

        await typeInto(0, '15');
        await fields[0].trigger('blur');

        expect(saved).toEqual([{ value: 15 }]);
    });

    test('saves nothing while it is empty, and shows the saved value once it is left', async () => {
        const { fields, saved, typeInto } = await openEditor('percent', 20);

        await typeInto(0, '');
        await fields[0].trigger('blur');
        await vi.runAllTimersAsync();

        expect(saved).toEqual([]);
        expect(fields[0].element.value).toBe('20');
    });

    test('saves no day while the day is half typed', async () => {
        const saved: UpdatePromotionData[] = [];
        const tab = mountPromotionsTab('en', [promotion({})], (_id, data) => {
            saved.push(data);
        });
        await tab.get('.mc-promo-bar').trigger('click');
        const [from, to] = tab.findAll<HTMLInputElement>('input[type="date"]');

        await from.setValue('');
        await to.setValue('2099-01-31');

        expect(saved).toEqual([{ validTo: '2099-01-31' }]);
    });

    test('keeps the other half of an introductory price', async () => {
        const { saved, typeInto } = await openEditor('intro', { price: 9, months: 3 });

        await typeInto(0, '6');
        await vi.runAllTimersAsync();
        await typeInto(1, '0');
        await vi.runAllTimersAsync();

        expect(saved).toEqual([
            { value: { price: 9, months: 6 } },
            { value: { price: 0, months: 3 } },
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
            const tab = mountPromotionsTab(locale, [promotion({ type: 'intro', value: null })]);

            expect(tab.text()).toContain(chip);
            await tab.get('.mc-promo-bar').trigger('click');

            expect(tab.get('[role="alert"]').text()).toContain(hint);
            expect(tab.findAll('.mc-promo-valrow input[type="number"]')).toEqual([]);
        });
    }

    test('gets a value of its type by choosing the type again', async () => {
        const saved: unknown[] = [];
        const tab = mountPromotionsTab(
            'en',
            [promotion({ type: 'percent', value: null })],
            (id, data) => {
                saved.push([id, data]);
            },
        );
        await tab.get('.mc-promo-bar').trigger('click');

        await tab.get('.mc-promo-typeopt.active').trigger('click');

        expect(saved).toEqual([['pr-winter', { type: 'percent', value: 10 }]]);
    });

    test('shows why another change to it was refused', async () => {
        const tab = mountPromotionsTab('en', [promotion({ type: 'percent', value: null })], () => {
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
