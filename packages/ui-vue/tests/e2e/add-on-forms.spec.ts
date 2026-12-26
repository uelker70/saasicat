import { expect, test, type Page } from '@playwright/test';

import { visualReady } from './visual/collect.js';

// The operator types an add-on's prices and reads the whole amount while doing
// so, on a phone, a tablet and a desktop. Measured in the browser: only a layout
// can say whether an amount has room in its field.

const WIDTHS = Array.from({ length: 33 }, (_, step) => 320 + step * 40);

const AMOUNTS = { de: '12.345,67', en: '12,345.67' } as const;

/** The target size a finger needs. */
const TOUCH_TARGET = 44;

const PRICE_FIELDS = '.q-field input[inputmode="decimal"]';

const FORMS = [
    { page: 'add-on-draft', what: 'the draft of an add-on' },
    { page: 'add-on-create', what: 'a new add-on' },
];

async function openForm(page: Page, form: string, locale: string): Promise<void> {
    await page.setViewportSize({ width: WIDTHS[0], height: 900 });
    await page.goto(`/?page=${form}&locale=${locale}`);
    await visualReady(page);
    // The fixture loads no icon font, so a glyph is set as the word that names
    // it. Kept inside the icon's own box, which is as wide as the glyph is.
    await page.addStyleTag({ content: '.q-icon { overflow: hidden; }' });
}

const sidewaysAndCutOff = (page: Page) =>
    page.evaluate((fields) => {
        const found: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth)
            found.push(`the page scrolls ${root.scrollWidth - root.clientWidth}px sideways`);
        for (const input of document.querySelectorAll<HTMLInputElement>(fields))
            if (input.scrollWidth > input.clientWidth)
                found.push(
                    `${input.value} is cut off by ${input.scrollWidth - input.clientWidth}px`,
                );
        return found;
    }, PRICE_FIELDS);

for (const { page: form, what } of FORMS) {
    test.describe(what, () => {
        for (const [locale, amount] of Object.entries(AMOUNTS)) {
            // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
            test(`an amount is read whole at every width (${locale})`, async ({ page }) => {
                await openForm(page, form, locale);
                const prices = page.locator(PRICE_FIELDS);
                await expect(prices).toHaveCount(2);
                await prices.first().fill(amount);
                await prices.last().fill(amount);

                const offenders: string[] = [];
                for (const width of WIDTHS) {
                    await page.setViewportSize({ width, height: 900 });
                    offenders.push(
                        ...(await sidewaysAndCutOff(page)).map((it) => `${width}px: ${it}`),
                    );
                }
                expect(offenders).toEqual([]);
            });
        }

        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        test('on a phone every control is as high as a finger needs', async ({ page }) => {
            await openForm(page, form, 'de');
            await page.setViewportSize({ width: 390, height: 900 });
            const low = await page.locator('.q-field__control, .in-the-shell button').evaluateAll(
                (controls, least) =>
                    controls
                        .map((el) => ({ el, height: el.getBoundingClientRect().height }))
                        .filter(({ height }) => height > 0 && height < least)
                        .map(({ el, height }) => `${el.className}: ${height}px`),
                TOUCH_TARGET,
            );
            expect(low).toEqual([]);
        });
    });
}
