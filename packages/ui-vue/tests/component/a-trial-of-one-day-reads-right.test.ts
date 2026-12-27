// A trial may last a single day, which has a sentence of its own: “1 Tage
// kostenlos testen” is what the preview of the price page would otherwise say.

import { afterEach, describe, expect, test } from 'vitest';

import { entry, mountPricePage, openEntry, settle } from './support/price-page.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function pricePageWith(trialDays: number, locale: 'de' | 'en') {
    const page = mountPricePage({ locale, entries: [entry({ trialDays })] });
    mounted.push(page.wrapper);
    await settle();
    return page.wrapper;
}

describe('the length of a trial on the price page', () => {
    test.each([
        [1, 'de', 'Jetzt 1 Tag testen', '1 Tag kostenlos testen'],
        [2, 'de', 'Jetzt 2 Tage testen', '2 Tage kostenlos testen'],
        [1, 'en', 'Start your 1-day trial', 'Try 1 day for free'],
        [2, 'en', 'Start your 2-day trial', 'Try 2 days for free'],
    ] as const)('%i, in %s', async (days, locale, button, note) => {
        const wrapper = await pricePageWith(days, locale);

        expect(wrapper.find('.sa-marketing-card-cta').text()).toBe(button);
        expect(wrapper.find('.sa-marketing-card-trialnote').text()).toBe(note);
    });

    test('stands in the hint below the switch as the button says it', async () => {
        await pricePageWith(1, 'en');
        await openEntry();

        expect(document.body.textContent).toContain('(“Start your 1-day trial”)');
    });
});
