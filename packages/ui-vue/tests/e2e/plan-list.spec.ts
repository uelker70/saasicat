import { expect, test, type Page } from '@playwright/test';

import { visualReady } from './visual/collect.js';

// The operator reads the list of plans and acts from it without scrolling
// sideways, on a phone, a tablet and a desktop. Measured in the browser with
// the texts that are hardest to fit (`visual/plan-list-case.ts`), since only a
// layout can say whether a word, an amount or a button has room.

declare global {
    interface Window {
        __saasicatSetTheme?: (scheme: 'light' | 'dark' | 'system') => Promise<void>;
    }
}

const WIDTHS = Array.from({ length: 33 }, (_, step) => 320 + step * 40);
const LOCALES = ['de', 'en'] as const;

/** The target size a finger needs. */
const TOUCH_TARGET = 44;

async function openList(page: Page, locale: string, width: number): Promise<void> {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?page=plans-list&locale=${locale}`);
    await visualReady(page);
    // The fixture loads no icon font, so a glyph is set as the word that names
    // it. Kept inside the icon's own box, which is as wide as the glyph is.
    await page.addStyleTag({ content: '.q-icon { overflow: hidden; }' });
}

/** Every text, control and frame of the list that has no room where it stands. */
const WITHOUT_ROOM = () => {
    const SLACK = 1;
    const list = document.querySelector('.sa-plan-list');
    if (!list) return ['the list did not render'];
    const found: string[] = [];
    const frame = list.getBoundingClientRect();
    const within = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left - SLACK && inner.right <= outer.right + SLACK;

    for (const el of [list, ...list.querySelectorAll<HTMLElement>('*')]) {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        // Not laid out, or there for assistive technology alone.
        if (box.width === 0 || style.clipPath !== 'none' || el.closest('.q-icon')) continue;
        const name = `${el.tagName.toLowerCase()}.${el.classList.item(0) ?? ''}`;

        if (!within(box, frame)) found.push(`${name} leaves the list`);
        if (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + SLACK)
            found.push(`${name} hides or scrolls ${el.scrollWidth - el.clientWidth}px sideways`);
        const shortened = style.webkitLineClamp !== 'none';
        if (style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + SLACK) {
            const whole = shortened && el.getAttribute('title') === el.textContent?.trim();
            if (!whole) found.push(`${name} is cut off below, its text named nowhere`);
        }

        const cell = el.closest('.sa-plan-list-cell, .sa-plan-list-list-head div:not([class])');
        if (!cell) continue;
        const room = cell.getBoundingClientRect();
        for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if ([...range.getClientRects()].some((line) => !within(line, room)))
                found.push(`${name} runs out of its cell: ${node.textContent.trim()}`);
        }
    }
    return [...new Set(found)];
};

test.describe('the list of plans fits the room it has', () => {
    for (const locale of LOCALES) {
        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        // @requirement SC-A11Y-010 — Wide content scrolls rather than being cut off
        test(`nothing scrolls sideways or is cut off, from 320 to 1600 (${locale})`, async ({
            page,
        }) => {
            const offenders: string[] = [];
            await openList(page, locale, WIDTHS[0]);
            for (const width of WIDTHS) {
                await page.setViewportSize({ width, height: 900 });
                const found = await page.evaluate(WITHOUT_ROOM);
                offenders.push(...found.map((what) => `${width}px: ${what}`));
            }
            expect(offenders).toEqual([]);
        });
    }
});

/** What stands in the list, as assistive technology is told it, but for the actions. */
const spoken = async (page: Page) =>
    (await page.locator('.sa-plan-list').ariaSnapshot())
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('- button'))
        .join('\n');

test.describe('every value of the list is named, whatever its form', () => {
    for (const locale of LOCALES) {
        test(`a reader hears the same list at every width (${locale})`, async ({ page }) => {
            await openList(page, locale, WIDTHS[0]);
            const narrowest = await spoken(page);
            for (const width of WIDTHS) {
                await page.setViewportSize({ width, height: 900 });
                expect(await spoken(page), `${width}px`).toBe(narrowest);
            }
        });
    }

    test('each version is read with its status, its version and its price', async ({ page }) => {
        await openList(page, 'en', 1440);
        const rows = await page.locator('.sa-plan-list-row').count();
        expect(rows, 'the fixture renders plans with further versions').toBeGreaterThan(4);
        const text = await spoken(page);
        for (const name of ['Status', 'Version', 'Price'])
            expect(text.split(name).length - 1, name).toBe(rows);
    });

    for (const [locale, name, count] of [
        ['de', 'Mandanten', '1.284'],
        ['en', 'Tenants', '1,284'],
    ]) {
        test(`the tenants are counted for the plan, in the notation of ${locale}`, async ({
            page,
        }) => {
            await openList(page, locale, 1440);
            const text = await spoken(page);
            // They are on the plan, whichever of its versions they hold.
            const plans = await page.locator('.sa-plan-list-plan').count();
            expect(text.split(name).length - 1).toBe(plans);
            expect(text.split(count).length - 1).toBe(1);
            expect(text).not.toContain('1284');
        });
    }

    test('a column names a value, or the value carries its name in sight', async ({ page }) => {
        await openList(page, 'en', WIDTHS[0]);
        const forms = new Set<string>();
        for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 900 });
            const headed = await page.locator('.sa-plan-list-list-head').isVisible();
            const labels = page.locator('.sa-plan-list-label');
            const inSight = await labels.evaluateAll(
                (all) => all.filter((el) => getComputedStyle(el).clipPath === 'none').length,
            );
            expect(inSight, `${width}px`).toBe(headed ? 0 : await labels.count());
            forms.add(headed ? 'table' : 'cards');
        }
        expect([...forms].sort()).toEqual(['cards', 'table']);
    });
});

test.describe('a card reads as one plan', () => {
    test('the note of a version stands on it in full', async ({ page }) => {
        await openList(page, 'de', 390);
        const shortened = await page
            .locator('.sa-plan-list-sub-desc')
            .evaluateAll((notes) =>
                notes
                    .filter((note) => note.scrollHeight > note.clientHeight + 1)
                    .map((note) => note.textContent?.trim()),
            );
        expect(shortened).toEqual([]);
    });

    test('a line parts two versions of a plan, in both themes', async ({ page }) => {
        await openList(page, 'de', 390);
        // A colour read while the row still fades is neither theme's.
        await page.addStyleTag({ content: '* { transition: none !important; }' });
        for (const theme of ['light', 'dark'] as const) {
            await page.evaluate((scheme) => window.__saasicatSetTheme?.(scheme), theme);
            const lines = await page.locator('.sa-plan-list-row--sub').evaluateAll((rows) =>
                rows.map((row) => {
                    const { borderTopColor, backgroundColor } = getComputedStyle(row);
                    return borderTopColor === backgroundColor ? 'unseen' : 'seen';
                }),
            );
            expect(new Set(lines), theme).toEqual(new Set(['seen']));
        }
    });

    test('the mark stands above the name where the two have no room side by side', async ({
        page,
    }) => {
        await openList(page, 'de', 240);
        const list = await page.locator('.sa-plan-list').boundingBox();
        expect(list?.width).toBeLessThan(200);
        const beside = await page.locator('.sa-plan-list-cell--name').evaluateAll(
            (cells) =>
                cells.filter((cell) => {
                    const [mark, name] = [...cell.children].map((el) => el.getBoundingClientRect());
                    return name.top < mark.bottom || name.left !== mark.left;
                }).length,
        );
        expect(beside).toBe(0);
    });
});

test.describe('the actions of a plan are within reach', () => {
    test('beside its actions a card opens the plan like anywhere else on it', async ({ page }) => {
        for (const width of [768, 390]) {
            await openList(page, 'de', width);
            const deaf = await page.locator('.sa-plan-list-row').evaluateAll(
                (rows) =>
                    rows.filter((row) => {
                        row.scrollIntoView({ block: 'center' });
                        const buttons = [...row.querySelectorAll('button')]
                            .map((button) => button.getBoundingClientRect())
                            .filter((box) => box.width > 0);
                        const left = row.getBoundingClientRect().left;
                        const first = Math.min(...buttons.map((box) => box.left));
                        const beside = document.elementFromPoint(
                            (left + first) / 2,
                            (buttons[0].top + buttons[0].bottom) / 2,
                        );
                        return !row.contains(beside) || beside?.closest('.sa-plan-list-actions');
                    }).length,
            );
            expect(deaf, `${width}px`).toBe(0);
        }
    });

    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test('a card offers every action that can be taken, each as large as a finger', async ({
        page,
    }) => {
        await openList(page, 'en', 1440);
        const enabled = page.locator('.sa-plan-list-row button:enabled');
        const offered = async () => {
            const shown = [];
            for (const action of await enabled.all())
                if (await action.isVisible()) shown.push(await action.getAttribute('title'));
            return shown;
        };
        const inTheTable = await offered();
        expect(inTheTable.length).toBeGreaterThan(0);

        for (const width of [768, 390, 360, 320]) {
            await page.setViewportSize({ width, height: 900 });
            expect(await offered(), `${width}px`).toEqual(inTheTable);
            const small = await enabled.evaluateAll(
                (all, size) =>
                    all
                        .map((button) => button.getBoundingClientRect())
                        .filter((box) => box.width < size || box.height < size)
                        .map((box) => `${Math.round(box.width)}×${Math.round(box.height)}`),
                TOUCH_TARGET,
            );
            expect(small, `${width}px`).toEqual([]);
        }
    });

    test('the actions of one version stand in one line, down to the narrowest phone', async ({
        page,
    }) => {
        await openList(page, 'de', 320);
        const lines = await page.locator('.sa-plan-list-actions').evaluateAll((all) =>
            all.map((actions) => {
                const shown = [...actions.children]
                    .map((button) => button.getBoundingClientRect())
                    .filter((box) => box.width > 0);
                return new Set(shown.map((box) => Math.round(box.top))).size;
            }),
        );
        expect(lines.length).toBeGreaterThan(4);
        expect(new Set(lines)).toEqual(new Set([1]));
    });
});
