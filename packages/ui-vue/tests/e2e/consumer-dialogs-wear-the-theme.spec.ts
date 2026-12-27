import { expect, test, type Locator, type Page } from '@playwright/test';

import { settled, signIn } from './consumer-shell.js';

// Do a page's dialogs and menus wear the theme in an assembled application?
//
// Quasar teleports both out of the page into a node under `<body>`, and the
// theme reaches that node by the class `createSuperAdminApp` names in Quasar's
// configuration. The platform's pages come built with a Quasar of their own, so
// the class has to arrive in a second copy of the framework. Only the example
// has both copies: the visual fixture compiles the pages against the one Quasar
// it installs, and shows a dialog in the theme whether or not the pages get it.

const SCHEMES = ['light', 'dark'] as const;

/** What a theme token comes to as `property`, in the scheme now on screen. */
async function tokenAs(page: Page, property: string, token: string): Promise<string> {
    return page.evaluate(
        ([name, value]) => {
            const probe = document.createElement('div');
            probe.style.setProperty(name, `var(${value})`);
            document.body.append(probe);
            const computed = getComputedStyle(probe).getPropertyValue(name);
            probe.remove();
            return computed;
        },
        [property, token],
    );
}

const computedStyle = (locator: Locator, property: string) =>
    locator.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);

/** The form that creates a promo code, opened from its page. */
async function openPromoCodeForm(page: Page): Promise<Locator> {
    await signIn(page);
    await page.goto('/admin/promo-codes');
    await page.locator('.sa-page-head__actions .q-btn').click();
    const dialog = page.locator('.q-dialog .sa-dialog');
    await expect(dialog).toBeVisible();
    await settled(page);
    return dialog;
}

for (const scheme of SCHEMES) {
    test.describe(`in the ${scheme} scheme`, () => {
        test.use({ colorScheme: scheme });

        // @requirement SC-UI-016 — Light and dark are both shipped, and a person can pick
        test("a page's dialog and its fields wear the theme", async ({ page }) => {
            const dialog = await openPromoCodeForm(page);

            await expect(page.locator('.sa-portal .q-dialog .sa-dialog')).toHaveCount(1);
            const control = dialog.locator('.q-field--outlined .q-field__control').first();
            expect(await computedStyle(control, 'background-color')).toBe(
                await tokenAs(page, 'background-color', '--sa-color-bg-surface'),
            );
            expect(await computedStyle(control, 'border-top-left-radius')).toBe(
                await tokenAs(page, 'border-top-left-radius', '--sa-radius-field'),
            );
            // The calendar button of a date field is the browser's, drawn for
            // the surface the field says it stands on.
            expect(
                await computedStyle(dialog.locator('input[type="date"]').first(), 'color-scheme'),
            ).toBe(scheme === 'dark' ? 'dark' : 'normal');
        });

        // @requirement SC-UI-016 — Light and dark are both shipped, and a person can pick
        test("the list of a dialog's select wears the theme", async ({ page }) => {
            const dialog = await openPromoCodeForm(page);
            await dialog.locator('.sa-accordion__trigger').click();
            await dialog.locator('.q-select').first().click();
            const menu = page.locator('.q-menu');
            await expect(menu).toBeVisible();

            await expect(page.locator('.sa-portal .q-menu')).toHaveCount(1);
            expect(await computedStyle(menu, 'background-color')).toBe(
                await tokenAs(page, 'background-color', '--sa-color-bg-surface'),
            );
        });
    });
}

// @requirement SC-UI-001 — Every standard screen is built the same way
test('a page, its dialog and the list of a select are set in one font', async ({ page }) => {
    const dialog = await openPromoCodeForm(page);
    await dialog.locator('.sa-accordion__trigger').click();
    await dialog.locator('.q-select').first().click();
    const menu = page.locator('.q-menu');
    await expect(menu).toBeVisible();

    const fonts = await Promise.all(
        [page.locator('.sa-page'), dialog, menu].map((part) => computedStyle(part, 'font-family')),
    );

    const font = await tokenAs(page, 'font-family', '--sa-font-body');
    expect(fonts).toEqual([font, font, font]);
});
