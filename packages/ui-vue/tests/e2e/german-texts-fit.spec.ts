import { expect, test, type Page } from '@playwright/test';

import { reveal, visualReady } from './visual/collect.js';
import { VISUAL_CASES } from './visual/pages.js';

// German joins words where English sets them side by side, and a joined word
// does not break. The baselines are taken in English, so what a German label
// does to a narrow box is measured here, in the browser: only a layout can say
// whether a word has room.

const PHONES = [360, 375, 390, 414];
const WINDOWS = [...PHONES, 768, 900, 1100, 1280, 1366, 1440, 1600, 1920];

async function openInGerman(page: Page, caseId: string): Promise<void> {
    const visualCase = VISUAL_CASES.find(({ id }) => id === caseId);
    if (!visualCase) throw new Error(`no visual case ${caseId}`);
    await page.goto(`/?page=${caseId}&locale=de`);
    await visualReady(page);
    // The fixture loads no icon font, so a glyph is set as the word that names
    // it. Kept inside the icon's own box, which is as wide as the glyph is.
    await page.addStyleTag({ content: '.q-icon { width: 1em; overflow: hidden; }' });
    await reveal(page, visualCase.revealBy ?? [], caseId);
}

/** What `measure` finds at each of the widths, each finding with its width. */
async function atEach(
    page: Page,
    widths: readonly number[],
    measure: () => Promise<string[]>,
): Promise<string[]> {
    const found: string[] = [];
    for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        found.push(...(await measure()).map((it) => `${width}px: ${it}`));
    }
    return found;
}

// @requirement SC-UI-012 — The interface works on desktop, tablet and phone
test('the form of a promo code keeps its controls inside the dialog', async ({ page }) => {
    await openInGerman(page, 'promo-code-create');
    const controls = page.locator('.sa-dialog :is(button, .q-field)');
    expect(await controls.count()).toBeGreaterThan(10);

    const outside = await atEach(page, PHONES, () =>
        controls.evaluateAll((all) =>
            all
                .map((el) => ({
                    says: el.textContent?.trim().slice(0, 40) || el.className,
                    by:
                        el.getBoundingClientRect().right -
                        (el.closest('.sa-dialog')?.getBoundingClientRect().right ?? 0),
                }))
                .filter(({ by }) => by >= 1)
                .map(({ says, by }) => `${says} ends ${Math.round(by)}px past the dialog`),
        ),
    );

    expect(outside).toEqual([]);
});

for (const caseId of ['promo-code-detail', 'subscriber-record']) {
    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test(`the tiles of ${caseId} hold their labels`, async ({ page }) => {
        await openInGerman(page, caseId);
        const labels = page.locator('.kv__label');
        await expect(labels.first()).toBeVisible();

        const cutOff = await atEach(page, WINDOWS, () =>
            labels.evaluateAll((all) =>
                all
                    .filter((el) => el.scrollWidth > el.clientWidth)
                    .map(
                        (el) =>
                            `${el.textContent} needs ${el.scrollWidth}px of ${el.clientWidth}px`,
                    ),
            ),
        );

        expect(cutOff).toEqual([]);
    });
}
