// The price page names the day its latest entry was written on, beside the
// language and the currency it is edited in.

// @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { afterEach, describe, expect, test } from 'vitest';

import { entry, mountPricePage, settle } from './support/price-page.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

describe('the day of the latest entry on the price page', () => {
    for (const [locale, day] of [
        ['en', '02/03/2026'],
        ['de', '03.02.2026'],
    ] as const) {
        test(`reads as ${locale} writes it, whichever entry comes first`, async () => {
            const page = mountPricePage({
                locale,
                entries: [
                    entry({ id: 'e-1', updatedAt: '2026-02-03T12:00:00.000Z' }),
                    entry({ id: 'e-2', updatedAt: '2025-12-31T12:00:00.000Z' }),
                ],
            });
            mounted.push(page.wrapper);
            await settle();

            expect(page.wrapper.find('.sa-marketing-meta code').text()).toBe(day);
        });
    }
});

describe('what the price page says it shows', () => {
    const toolbar = (page: ReturnType<typeof mountPricePage>) =>
        page.wrapper.findAll('.sa-marketing-meta > span').map((part) => part.text());
    const stored = [entry({ updatedAt: '2026-02-03T12:00:00.000Z' })];

    test.each([
        ['en', ['As of 02/03/2026', 'Language en', 'Currency EUR']],
        ['de', ['Stand 03.02.2026', 'Sprache en', 'Währung EUR']],
    ] as const)('is named in words of %s', async (locale, parts) => {
        const page = mountPricePage({ locale, entries: stored, currency: 'EUR' });
        mounted.push(page.wrapper);
        await settle();

        expect(toolbar(page).filter((part) => part !== '·')).toEqual(parts);
    });

    test('is in the currency the installation names, its prices too', async () => {
        const page = mountPricePage({ entries: stored, currency: 'CHF' });
        mounted.push(page.wrapper);
        await settle();

        expect(toolbar(page)).toContain('Currency CHF');
        expect(page.wrapper.find('.sa-marketing-card-price-big').text()).toContain('CHF');
    });

    test('is in euros where the page is mounted without a manifest', async () => {
        const page = mountPricePage({ entries: stored });
        mounted.push(page.wrapper);
        await settle();

        expect(toolbar(page)).toContain('Currency EUR');
        expect(page.wrapper.find('.sa-marketing-card-price-big').text()).toContain('€');
    });
});
