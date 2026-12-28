import { expect, test, type Page } from '@playwright/test';

import { reveal, visualReady, WIDEST_OVERFLOW } from './visual/collect.js';
import { VISUAL_CASES } from './visual/pages.js';
import { PARTS_IN_CONFLICT, WIDTHS } from './visual/room.js';

// German joins words where English sets them side by side, and a joined word
// does not break. The baselines are taken in English, so what a German label
// does to a narrow box is measured here, in the browser: only a layout can say
// whether a word has room. What a box has too little room for in either language
// is measured in both.

const PHONES = [360, 375, 390, 414];
/** The last width the rows stack their parts at, and the first they do not. */
const BAND_EDGE = [599, 600];
const WINDOWS = [...PHONES, 768, 900, 1100, 1280, 1366, 1440, 1600, 1920];

async function openInGerman(page: Page, caseId: string): Promise<void> {
    await openIn(page, 'de', caseId);
}

async function openIn(page: Page, locale: 'de' | 'en', caseId: string): Promise<void> {
    const visualCase = VISUAL_CASES.find(({ id }) => id === caseId);
    if (!visualCase) throw new Error(`no visual case ${caseId}`);
    await page.goto(`/?page=${caseId}&locale=${locale}`);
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

/** The words of a row that leave it, or stand where it cuts them off. */
const READ_WORDS_OUTSIDE = (rows: Element[]) =>
    rows.flatMap((row) => {
        const SLACK = 1;
        const room = row.getBoundingClientRect();
        const words = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        const outside: string[] = [];
        while (words.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(words.currentNode);
            const by = Math.max(
                ...[...range.getClientRects()].map((line) => line.right - room.right),
            );
            if (by > SLACK)
                outside.push(`"${range.toString().trim()}" ends ${Math.round(by)}px past its row`);
        }
        return outside;
    });

for (const [caseId, row] of [
    ['plan-renames', '.pd-diff-row'],
    ['plan-draft-renames', '.pve-diff-row'],
]) {
    for (const locale of ['de', 'en'] as const) {
        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        test(`the line of ${caseId} holds both keys, in ${locale}`, async ({ page }) => {
            await openIn(page, locale, caseId);
            const line = page.locator(row);
            await expect(line).toHaveCount(1);
            await expect(line).toContainText('(ACCOUNTING_EXPORT)');
            await expect(line).toContainText('(ACCOUNTING_EXPORT_DATEV)');

            const found = await atEach(page, WIDTHS, () => line.evaluateAll(READ_WORDS_OUTSIDE));

            expect(found).toEqual([]);
        });
    }
}

/** The lists that scroll sideways, each with the column that takes the most room. */
const READ_SCROLLED_LISTS = (frames: Element[]) =>
    frames
        .filter((frame) => frame.scrollWidth > frame.clientWidth)
        .map((frame) => {
            const [widest] = [...frame.querySelectorAll('thead th')]
                .map((el) => ({ says: el.textContent, width: el.getBoundingClientRect().width }))
                .sort((a, b) => b.width - a.width);
            return `the list needs ${frame.scrollWidth}px of ${frame.clientWidth}px, ${widest.says} takes ${Math.round(widest.width)}px`;
        });

// Beside the open menu. In a narrower window the seven columns need more than
// the page has, whatever the reason says, and the list scrolls.
for (const locale of ['de', 'en'] as const) {
    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test(`a reason of any length leaves the other columns in sight from 1440 on, in ${locale}`, async ({
        page,
    }) => {
        await openIn(page, locale, 'feature-withdrawals');
        const list = page.locator('.q-table__middle');
        await expect(list.locator('tbody tr')).toHaveCount(2);
        await write(
            page,
            '.q-table tbody td:nth-child(2)',
            'Der Dienst, in dem die Belege archiviert werden, ist zum Jahresende abgeschaltet ' +
                'worden, und der Nachfolger des Anbieters nimmt nur noch Belege an, die mit ' +
                'einem qualifizierten Zeitstempel versehen sind.',
        );

        const found = await atEach(page, [1440, 1600, 1920], () =>
            list.evaluateAll(READ_SCROLLED_LISTS),
        );

        expect(found).toEqual([]);
    });
}

for (const caseId of ['discovery', 'discovery-quotas', 'bundles', 'subscriber-record']) {
    for (const locale of ['de', 'en'] as const) {
        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        test(`the rows of ${caseId} keep their parts apart, in ${locale}`, async ({ page }) => {
            await openIn(page, locale, caseId);
            const heads = page.locator('.sa-accordion__head');
            await expect(heads.first()).toBeVisible();

            const found = await atEach(page, [...PHONES, ...BAND_EDGE, 768], () =>
                heads.evaluateAll(PARTS_IN_CONFLICT),
            );

            expect(found).toEqual([]);
        });
    }
}

for (const caseId of ['marketing-catalog-admin', 'marketing-promotions']) {
    for (const locale of ['de', 'en'] as const) {
        // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
        test(`${caseId} stays inside the window, in ${locale}`, async ({ page }) => {
            await openIn(page, locale, caseId);

            const found = await atEach(
                page,
                [...PHONES, ...BAND_EDGE, 768, 1023, 1024],
                async () => {
                    const widest = await page.evaluate(WIDEST_OVERFLOW);
                    return widest ? [`${widest.path} reaches ${Math.round(widest.right)}px`] : [];
                },
            );

            expect(found).toEqual([]);
        });
    }
}

// A key is written by whoever builds the application, in one word as long as they
// like, and a function found in the code is called by its key until somebody names
// it.
const LONG_KEY = 'dealership.vehicle_documents_archived_export';
const LONG_NAME = 'MULTIPLE_DOCUMENT_TEMPLATES';
/** One word of a German name, which still has a line of its own on a phone. */
const GERMAN_NAME = 'Ressourcenverwaltung';

/** The widths at which a row has the least room, with its controls below or beside it. */
const NARROW = [...PHONES, ...BAND_EDGE, 640, 700, 768, 1023];

/** Writes `text` in place of what every match of `selector` says. */
async function write(page: Page, selector: string, text: string): Promise<void> {
    const matches = page.locator(selector);
    await expect(matches.first()).toBeVisible();
    await matches.evaluateAll((all, it) => {
        for (const el of all) el.textContent = it;
    }, text);
}

/** The matches whose text takes more than one line. */
const BROKEN_WORDS = (all: Element[]) =>
    all.flatMap((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const lines = new Set([...text.getClientRects()].map(({ top }) => Math.round(top)));
        return lines.size > 1 ? [`"${el.textContent}" stands on ${lines.size} lines`] : [];
    });

for (const [caseId, row] of [
    ['discovery', '.sa-fc'],
    ['discovery-quotas', '.sa-qc'],
]) {
    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test(`words without a break stay in their row of ${caseId}`, async ({ page }) => {
        await openInGerman(page, caseId);
        await write(page, `${row}__key`, LONG_KEY);
        await write(page, `${row}__label`, LONG_NAME);
        await write(page, `${row}__flag`, `ersetzt durch ${LONG_NAME}`);
        await write(page, `${row}__sub`, `Zuständig ${LONG_KEY}`);

        const found = await atEach(page, NARROW, () =>
            page.locator('.sa-accordion__head').evaluateAll(PARTS_IN_CONFLICT),
        );

        expect(found).toEqual([]);
    });

    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test(`a name takes the line it needs before it breaks, in ${caseId}`, async ({ page }) => {
        await openInGerman(page, caseId);
        await write(page, `${row}__label`, GERMAN_NAME);

        const found = await atEach(page, NARROW, async () => [
            ...(await page.locator('.sa-accordion__head').evaluateAll(PARTS_IN_CONFLICT)),
            ...(await page.locator(`${row}__label`).evaluateAll(BROKEN_WORDS)),
        ]);

        expect(found).toEqual([]);
    });
}
