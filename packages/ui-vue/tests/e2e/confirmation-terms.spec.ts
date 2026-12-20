import { expect, test, type Locator, type Page } from '@playwright/test';

import { reveal, visualReady } from './visual/collect.js';
import { VISUAL_CASES, type RevealStep } from './visual/pages.js';

declare global {
    interface Window {
        __saasicatSetTheme?: (scheme: 'light' | 'dark' | 'system') => Promise<void>;
    }
}

// What a tenant agrees to by pressing a button stands above it, and the button
// is never in view without it. A window with room shows both at once, beside
// what there is to choose; a narrow or a low one scrolls the dialog as one
// text, whose reader comes past everything above the button, the warning that
// a feature would be paid for twice included, before the button. Measured in
// the browser against the real cascade, since only a layout can answer it.

/** A dialog that commits the tenant to something, its terms and its confirmation. */
interface Confirmation {
    name: string;
    /** The visual case that renders it. */
    caseId: string;
    /** How many of the case's own clicks open it, the rest choosing in it; all where absent. */
    openedBy?: number;
    /** What opens it, or leads to its confirmation, beyond the case's own clicks. */
    open?: (page: Page) => Promise<void>;
    /** The heading its text begins with, which the reader is taken to first. */
    beginsWith: string;
    /** What it says above the terms, which the reader comes past on the way to the button. */
    before: readonly string[];
    /** Each thing the reader agrees to. */
    terms: readonly string[];
}

const panel = (page: Page) => page.locator('.sp-dialog__panel');
/** The one filled button of a dialog is the one that commits. */
const confirmation = (page: Page) => panel(page).locator('.sp-btn--solid');

const CONFIRMATIONS: readonly Confirmation[] = [
    {
        name: 'subscribing again',
        caseId: 'tenant-return',
        openedBy: 1,
        beginsWith: 'Subscribe again',
        before: ['Starter'],
        terms: [
            'Pro',
            '€ 49.00',
            '€ 58.31',
            '€ 15.00',
            '€ 34.00',
            '€ 40.46',
            '€ 2.50',
            '2026-12-05',
            '2027-01-04',
            '30 days',
            '2026-12-31',
        ],
    },
    {
        name: 'booking an add-on',
        caseId: 'tenant-booking-preview',
        beginsWith: 'Book bundle',
        before: ['Features already included (would be paid for twice)', 'COMPLIANCE'],
        terms: ['€ 10.42', '€ 19.00', '2026-01-31', '2026-04-14', '2026-06-30', '19 % VAT'],
    },
    {
        name: 'changing the plan',
        caseId: 'tenant-plan-change-add-ons',
        open: (page) => panel(page).locator('.sp-wizard__nav .sp-btn--solid').click(),
        beginsWith: 'Confirm',
        before: ['The change takes effect immediately.'],
        terms: ['€ 82.26', '€ 74.76', '€ 199.00'],
    },
    {
        name: 'cancelling the subscription',
        caseId: 'tenant-plan',
        open: (page) => page.getByRole('button', { name: 'Cancel subscription' }).click(),
        beginsWith: 'Cancel subscription?',
        before: [],
        terms: ['2026'],
    },
];

// `bodyAlone`: the window has room, so the dialog itself does not scroll.
const WINDOWS = [
    { width: 1440, height: 900, bodyAlone: true },
    // The smallest with room, and one a little too low for it.
    { width: 600, height: 720, bodyAlone: true },
    { width: 1280, height: 640, bodyAlone: false },
    { width: 360, height: 640, bodyAlone: false },
    { width: 360, height: 480, bodyAlone: false },
] as const;

/** How much of `locator` the window and every box that clips it leave in view. */
async function inView(locator: Locator): Promise<'whole' | 'part' | 'none'> {
    return locator.evaluate((element) => {
        const box = element.getBoundingClientRect();
        let top = 0;
        let bottom = window.innerHeight;
        for (
            let node = element.parentElement;
            node && node !== document.body;
            node = node.parentElement
        ) {
            if (getComputedStyle(node).overflowY === 'visible') continue;
            const clip = node.getBoundingClientRect();
            top = Math.max(top, clip.top);
            bottom = Math.min(bottom, clip.bottom);
        }
        // A fraction of a pixel is rounding, not a scroll.
        if (box.height > 0 && box.top >= top - 1 && box.bottom <= bottom + 1) return 'whole';
        return box.bottom > top + 1 && box.top < bottom - 1 ? 'part' : 'none';
    });
}

/** What the visual case clicks: opens the dialog, and chooses in it. */
function clicksOf(caseId: string): readonly RevealStep[] {
    const visualCase = VISUAL_CASES.find((entry) => entry.id === caseId);
    if (!visualCase) throw new Error(`no visual case ${caseId}`);
    return visualCase.revealBy ?? [];
}

async function opened(page: Page, { caseId, openedBy, open }: Confirmation): Promise<void> {
    await page.goto(`/?page=${caseId}`);
    await visualReady(page);
    await reveal(page, clicksOf(caseId).slice(0, openedBy), caseId);
    await open?.(page);
    await expect(panel(page)).toBeVisible();
}

/** Which of `texts` the dialog shows whole, and how much of its confirmation. */
async function shown(page: Page, texts: readonly string[]) {
    const button = await inView(confirmation(page));
    const standings = await Promise.all(
        texts.map((text) => inView(panel(page).getByText(text).last())),
    );
    return { button, texts: texts.filter((_, index) => standings[index] === 'whole') };
}

/**
 * Turns the wheel over the dialog from its top until its confirmation is in
 * view whole, and answers which of `texts` a reader came past by then.
 */
async function wayToTheButton(page: Page, texts: readonly string[]): Promise<Set<string>> {
    const passed = new Set<string>();
    await panel(page).hover();
    await page.mouse.wheel(0, -5000);
    await expect.poll(() => scrolledBy(page)).toBe(0);
    await expect
        .poll(
            async () => {
                const now = await shown(page, texts);
                for (const text of now.texts) passed.add(text);
                // Less than the lowest window shows, so no line is jumped over.
                if (now.button !== 'whole') await page.mouse.wheel(0, 80);
                return now.button;
            },
            { intervals: [50], timeout: 20_000 },
        )
        .toBe('whole');
    return passed;
}

const scrolledBy = (page: Page) => panel(page).evaluate((element) => element.scrollTop);

for (const { bodyAlone, ...viewport } of WINDOWS) {
    test.describe(`at ${viewport.width} × ${viewport.height}`, () => {
        test.use({ viewport });

        for (const each of CONFIRMATIONS) {
            // @requirement SC-UI-031 — What a tenant agrees to is in view beside the button that agrees to it
            test(`${each.name}: the button is in view only together with its terms`, async ({
                page,
            }, testInfo) => {
                await opened(page, each);
                const beginning = panel(page).getByRole('heading', {
                    name: each.beginsWith,
                    exact: true,
                });
                await expect.poll(() => inView(beginning)).toBe('whole');
                if (each.openedBy !== undefined) {
                    await reveal(page, clicksOf(each.caseId).slice(each.openedBy), each.caseId);
                }
                await expect(confirmation(page)).toHaveCount(1);
                await expect(confirmation(page)).toBeEnabled();

                const passed = await wayToTheButton(page, each.before);

                expect((await shown(page, each.terms)).texts).toEqual(each.terms);
                expect([...passed].sort()).toEqual([...each.before].sort());
                if (bodyAlone) expect(await scrolledBy(page)).toBe(0);

                for (const scheme of ['light', 'dark'] as const) {
                    await page.evaluate((to) => window.__saasicatSetTheme?.(to), scheme);
                    await page.waitForFunction(() => document.getAnimations().length === 0);
                    const name = `${each.caseId}-${viewport.width}x${viewport.height}-${scheme}.png`;
                    const path = testInfo.outputPath(name);
                    await page.screenshot({ path });
                    await testInfo.attach(name, { path });
                }
            });
        }
    });
}
