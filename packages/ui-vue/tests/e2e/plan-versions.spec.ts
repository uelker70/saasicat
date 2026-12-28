import { expect, test, type Page } from '@playwright/test';

import { openAt, PARTS_IN_CONFLICT, WIDTHS, WITHOUT_ROOM } from './visual/room.js';

// The operator reads the versions of a plan in one table and edits a draft in
// the editor behind it. Measured in the browser with every state a version can
// be in (`visual/plan-versions-case.ts`): only a layout can say whether an
// amount, a day or a button has room, and only a page that paints what a click
// moves can say that there is one switch.

const LOCALES = ['de', 'en'] as const;

const TABLE = { frame: '.pd-versions', cells: '.pd-vrow > div, .pd-versions-head > div' };
const TIMELINE = { frame: '.pd-timeline', cells: '.pd-timeline-seg, .pd-timeline-ticks' };

/**
 * Where the versions change their form, twice: up to 1023 they have the width of
 * the page alone, from 1024 on they share it with the comparison beside them and
 * the open menu. Each pair is the last window with blocks and the first with a
 * table.
 */
const FORM_EDGES = { alone: [905, 906], besideTheComparison: [1748, 1749] };

/** What each row offers, so that a state the fixture loses is noticed. */
const BUTTONS_PER_ROW = [2, 1, 0, 0, 1, 1, 1, 0];

/**
 * The days and amounts that take more than one line. Two lines of a text have
 * their tops apart; a sign in a smaller size beside a day has not a whole line
 * between its top and that of the day.
 */
const BROKEN = (texts: Element[]) => {
    const SLACK = 1;
    return texts
        .filter((el) => {
            const text = document.createRange();
            text.selectNodeContents(el);
            const boxes = [...text.getClientRects()].filter(({ width }) => width > 0);
            const lastTop = Math.max(...boxes.map(({ top }) => top));
            return lastTop >= Math.min(...boxes.map(({ bottom }) => bottom)) - SLACK;
        })
        .map((el) => `"${el.textContent?.trim()}" takes more than one line`);
};

/**
 * The words of a note that are torn apart although they are no longer than most:
 * a joined word may take two lines, `besprochen` may not.
 */
const TORN = (notes: Element[]) => {
    const LONGEST = 12;
    return notes.flatMap((note) => {
        const texts = document.createTreeWalker(note, NodeFilter.SHOW_TEXT);
        const torn: string[] = [];
        while (texts.nextNode()) {
            const node = texts.currentNode;
            for (const { 0: word, index } of (node.textContent ?? '').matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + word.length);
                const boxes = [...range.getClientRects()].filter(({ width }) => width > 0);
                const lines = new Set(boxes.map(({ top }) => top));
                if (word.length <= LONGEST && lines.size > 1) torn.push(`"${word}" is torn apart`);
            }
        }
        return torn;
    });
};

const openVersions = (page: Page, locale: string, width: number) =>
    openAt(page, 'plan-versions', locale, width);

test.describe('the versions of a plan fit the room they have', () => {
    for (const locale of LOCALES) {
        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        // @requirement SC-A11Y-010 — Wide content scrolls rather than being cut off
        test(`nothing leaves its cell or breaks apart, from 320 to 1920 (${locale})`, async ({
            page,
        }) => {
            await openVersions(page, locale, WIDTHS[0]);
            const buttons = await page
                .locator('.pd-vrow')
                .evaluateAll((rows) => rows.map((row) => row.querySelectorAll('.q-btn').length));
            expect(buttons).toEqual(BUTTONS_PER_ROW);
            const onOneLine = page.locator('.pd-validity-line, .pd-pricing-m, .pd-pricing-y');
            await expect(onOneLine).toHaveCount(3 * BUTTONS_PER_ROW.length);
            // Whether a browser hyphenates depends on the dictionaries it has.
            await page.addStyleTag({ content: '.pd-change-note { hyphens: manual !important; }' });

            const offenders: string[] = [];
            for (const width of [...WIDTHS, ...Object.values(FORM_EDGES).flat(), 1920]) {
                await page.setViewportSize({ width, height: 900 });
                const found = [
                    ...(await page.evaluate(WITHOUT_ROOM, TABLE)),
                    ...(await page.evaluate(WITHOUT_ROOM, TIMELINE)),
                    ...(await page.locator('.pd-timeline-ticks').evaluateAll(PARTS_IN_CONFLICT)),
                    ...(await onOneLine.evaluateAll(BROKEN)),
                    ...(await page.locator('.pd-change-note').evaluateAll(TORN)),
                    ...(await page.locator('.pd-row-actions').evaluateAll(PARTS_IN_CONFLICT)),
                ];
                offenders.push(...found.map((what) => `${width}px: ${what}`));
            }
            expect(offenders).toEqual([]);
        });
    }
});

test('the versions are a table as soon as its columns have room, and blocks before', async ({
    page,
}) => {
    await openVersions(page, 'de', WIDTHS[0]);
    const formAt = async (width: number) => {
        await page.setViewportSize({ width, height: 900 });
        return (await page.locator('.pd-versions-head').isVisible()) ? 'table' : 'blocks';
    };
    for (const [last, first] of Object.values(FORM_EDGES)) {
        expect(await formAt(last), `at ${last}px`).toBe('blocks');
        expect(await formAt(first), `at ${first}px`).toBe('table');
    }
});

test('how a version stands is said beside its days, and its last column holds buttons alone', async ({
    page,
}) => {
    await openVersions(page, 'en', 1440);
    const said = await page
        .locator('.pd-vrow')
        .evaluateAll((rows) =>
            rows.map((row) =>
                [...row.querySelectorAll('.pd-validity > :not(.pd-validity-line, .pd-retirement)')]
                    .concat([...row.querySelectorAll('.pd-retirement > *')].slice(0, 3))
                    .map((el) => el.textContent?.trim()),
            ),
        );
    expect(said).toEqual([
        ['planned'],
        ['planned · can still be edited'],
        ['active'],
        ['historic'],
        ['active'],
        ['active', 'Ends 10/31/2026'],
        ['historic'],
        ['historic', 'Retired → ENTERPRISE v14', '3 overdue', '112 not told'],
    ]);
    await expect(page.getByText('can still be edited')).toHaveAttribute(
        'title',
        /^Published but not on sale yet/,
    );

    const besideTheButtons = await page
        .locator('.pd-row-actions > :not(.q-btn)')
        .evaluateAll((all) => all.map((el) => el.textContent?.trim()));
    expect(besideTheButtons).toEqual([]);
});

test.describe('the switch of a draft for the public catalogue', () => {
    for (const locale of LOCALES) {
        test(`is one, and moves once for a click on it and on its words (${locale})`, async ({
            page,
        }) => {
            await openAt(page, 'plan-draft', locale, 1440);
            const settings = page.locator('.pve-basket-settings');
            const toggle = settings.getByRole('switch');
            await expect(toggle).toHaveCount(1);
            await expect(toggle).toBeChecked();

            // What lies on top where the switch is painted is the switch itself.
            const track = toggle.locator('.q-toggle__inner');
            await track.click();
            await expect(toggle).not.toBeChecked();
            await toggle.locator('.q-toggle__label').click();
            await expect(toggle).toBeChecked();
        });
    }
});
