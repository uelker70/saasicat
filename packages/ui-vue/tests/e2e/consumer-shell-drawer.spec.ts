import { expect, test, type Page } from '@playwright/test';

import type { AdminManifest } from '@saasicat/core';

import { settled, signIn } from './consumer-shell.js';
import { FIXTURE_MANIFEST } from './visual/fixture-data.js';

// The menu in the drawer, in the example app as its own bundler assembles it:
// whether it is one surface from top to bottom, and whether it can be worked
// with a keyboard and on a phone. Layout, painting and the keyboard's own click
// exist only in a browser; which section is open when is asked in
// `tests/component/the-menu-opens-one-section-at-a-time.test.ts`.

const DESKTOP = { width: 1440, height: 700 };
const PHONE = { width: 390, height: 700 };

/** An own section of `count` pages; a section with one page is that page. */
function manifestWith(count: number): AdminManifest {
    return {
        ...FIXTURE_MANIFEST,
        navigation: {
            standardPages: {
                dashboard: { enabled: true },
                tenants: { enabled: true },
                users: { enabled: true },
                invoices: { enabled: true },
                openItems: { enabled: true },
            },
            projectPages: Array.from({ length: count }, (_, index) => ({
                id: `own-${index + 1}`,
                label: `Own page ${index + 1}`,
                route: `/admin/own-${index + 1}`,
                componentKey: `own-${index + 1}`,
                navSection: 'Own section',
            })),
        },
    };
}

/** Opens `path` in the shell with `manifest`, signed in; on a phone with the drawer out. */
async function openMenu(
    page: Page,
    path: string,
    manifest: AdminManifest,
    viewport: typeof DESKTOP,
): Promise<void> {
    await page.setViewportSize(viewport);
    await signIn(page);
    // After `signIn`, whose own answer to the manifest is `null`: the later
    // route is the one asked, and a menu without entries would prove nothing.
    await page.route('**/admin/manifest', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(manifest),
        }),
    );
    await page.goto(path);
    if (viewport === PHONE) await page.locator('header button').first().click();
    // On a phone it slides in, and what is measured has to have arrived.
    await expect
        .poll(async () => (await page.locator('.sa-admin-drawer').boundingBox())?.x)
        .toBe(0);
    await settled(page);
}

/**
 * What the drawer shows at its lower edge once it is scrolled to its end.
 * `footer` puts one into the stack, as an app that passes `docUrl` has it: the
 * example passes none.
 */
const readEnd = (page: Page, footer: boolean) =>
    page.evaluate((withFooter) => {
        const drawer = document.querySelector('.sa-admin-drawer');
        const stack = drawer?.querySelector<HTMLElement>('.sa-admin-drawer__stack');
        const brand = stack?.querySelector('.sa-admin-drawer__brand');
        if (!drawer || !stack || !brand) throw new Error('the drawer did not render');

        if (withFooter) {
            const node = document.createElement('div');
            node.className = 'sa-admin-drawer__footer';
            node.textContent = 'Documentation';
            // The scope attribute the layout's own footer would carry.
            for (const { name } of brand.attributes)
                if (name.startsWith('data-v-')) node.setAttribute(name, '');
            stack.append(node);
        }
        const box = drawer.getBoundingClientRect();
        /**
         * The colour seen at the drawer's left edge at height `y`: painted by
         * the element there or the first of its ancestors that has one and
         * reaches there — content can run out of the box that paints behind it.
         */
        const surfaceAt = (y: number): string => {
            let el = document.elementFromPoint(box.left + 4, y);
            for (; el; el = el.parentElement) {
                const { top, bottom } = el.getBoundingClientRect();
                const colour = getComputedStyle(el).backgroundColor;
                if (top <= y && y <= bottom && colour !== 'rgba(0, 0, 0, 0)') return colour;
            }
            return 'none';
        };
        drawer.scrollTop = 0;
        // The token as this document resolves it, in the theme it shows.
        const probe = document.createElement('div');
        probe.style.background = 'var(--sa-color-inverse-bg)';
        document.body.append(probe);
        const menuColour = getComputedStyle(probe).backgroundColor;
        probe.remove();

        const topSurface = surfaceAt(brand.getBoundingClientRect().bottom - 4);
        drawer.scrollTop = drawer.scrollHeight;

        const bottomOf = (selector: string) => {
            const all = [...stack.querySelectorAll(selector)].filter(
                (el) => el.getBoundingClientRect().height > 0,
            );
            return all.at(-1)?.getBoundingClientRect().bottom ?? 0;
        };
        return {
            scrolls: drawer.scrollHeight > drawer.clientHeight,
            drawerBottom: box.bottom,
            stackBottom: stack.getBoundingClientRect().bottom,
            lastEntryBottom: bottomOf('.q-item'),
            footerTop: withFooter
                ? stack.querySelector('.sa-admin-drawer__footer')!.getBoundingClientRect().top
                : null,
            menuColour,
            topSurface,
            endSurface: surfaceAt(box.bottom - 2),
        };
    }, footer);

test.describe('the menu is one surface from top to bottom', () => {
    for (const colorScheme of ['light', 'dark'] as const) {
        for (const [size, viewport] of [
            ['desktop', DESKTOP],
            ['phone', PHONE],
        ] as const) {
            // @requirement SC-UI-034 — The administration's menu is one surface from top to bottom, however long it is
            test(`longer than the window, scrolled to its end — ${colorScheme}, ${size}`, async ({
                page,
            }) => {
                await page.emulateMedia({ colorScheme });
                await openMenu(page, '/admin/own-1', manifestWith(30), viewport);
                await expect(page.locator('html')).toHaveAttribute('data-sa-theme', colorScheme);

                const bare = await readEnd(page, false);
                expect(bare.scrolls, 'the menu is no longer than the window').toBe(true);
                expect(bare.topSurface).toBe(bare.menuColour);
                expect(bare.endSurface).toBe(bare.menuColour);
                expect(bare.stackBottom).toBeGreaterThanOrEqual(bare.lastEntryBottom);

                const footed = await readEnd(page, true);
                expect(footed.footerTop).toBeGreaterThanOrEqual(footed.lastEntryBottom);
                expect(footed.endSurface).toBe(footed.menuColour);
            });

            // @requirement SC-UI-034 — The administration's menu is one surface from top to bottom, however long it is
            test(`shorter than the window — ${colorScheme}, ${size}`, async ({ page }) => {
                await page.emulateMedia({ colorScheme });
                await openMenu(page, '/admin/own-1', manifestWith(1), viewport);
                await expect(page.locator('html')).toHaveAttribute('data-sa-theme', colorScheme);

                const short = await readEnd(page, true);
                expect(short.scrolls).toBe(false);
                expect(Math.abs(short.stackBottom - short.drawerBottom)).toBeLessThanOrEqual(1);
                expect(short.footerTop).toBeGreaterThan(short.lastEntryBottom);
                expect(short.topSurface).toBe(short.menuColour);
                expect(short.endSurface).toBe(short.menuColour);
            });
        }
    }
});

test.describe('the menu’s sections', () => {
    const head = (page: Page, name: string) =>
        page.locator('.sa-admin-drawer__list').getByRole('button', { name });

    // @requirement SC-UI-019 — A row that opens is a control
    // @requirement SC-A11Y-004 — Every control can be reached and operated from the keyboard
    test('open and close by keyboard, with the focus in sight', async ({ page }) => {
        await openMenu(page, '/admin/tenants', manifestWith(3), DESKTOP);
        const own = head(page, 'Own section');
        const tenants = page.locator('.sa-admin-drawer__section').first();
        await expect(tenants).toHaveAttribute('aria-expanded', 'true');

        // From the open section's last entry, so the focus arrives by keyboard.
        await page.locator('a[href="/admin/users"]').focus();
        const billing = page.locator('.sa-admin-drawer__section').nth(1);
        await page.keyboard.press('Tab');
        await expect(billing).toBeFocused();
        expect(await billing.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');

        await page.keyboard.press('Tab');
        await expect(own, 'an entry of a closed section took the focus').toBeFocused();
        await page.keyboard.press('Enter');
        await expect(own).toHaveAttribute('aria-expanded', 'true');
        await expect(tenants).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('a[href="/admin/own-3"]')).toBeVisible();

        await page.keyboard.press('Space');
        await expect(own).toHaveAttribute('aria-expanded', 'false');
        await expect(page).toHaveURL(/\/admin\/tenants$/);
    });

    // @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
    test('are told from an entry of no section by where their own entries stand', async ({
        page,
    }) => {
        await openMenu(page, '/admin/tenants', manifestWith(1), DESKTOP);
        const leftOf = async (selector: string) =>
            (await page.locator(selector).first().boundingBox())!.x;
        const title = await leftOf('.sa-admin-drawer__section-title');
        const alone = await leftOf('a[href="/admin/own-1"] .q-icon');
        const inSection = await leftOf('a[href="/admin/users"] .q-icon');
        expect(Math.abs(alone - title)).toBeLessThan(0.5);
        expect(inSection).toBeGreaterThan(alone);
    });

    // @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
    test('keep the mark of the page to one head where the system picks the colours', async ({
        page,
    }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        await openMenu(page, '/admin/tenants', manifestWith(3), DESKTOP);
        const current = page.locator('.sa-admin-drawer__section').first();
        const other = page.locator('.sa-admin-drawer__section').nth(1);
        await current.click();
        await expect(current).toHaveAttribute('aria-current', 'true');

        // Forced colours paint a transparent border too, so only its width says
        // whether there is one.
        const edgeOf = (section: typeof current) =>
            section.evaluate((el) => parseFloat(getComputedStyle(el).borderLeftWidth));
        expect(await edgeOf(current)).toBeGreaterThan(0);
        expect(await edgeOf(other)).toBe(0);

        const titleOf = async (section: typeof current) =>
            (await section.locator('.sa-admin-drawer__section-title').boundingBox())!.x;
        expect(await titleOf(other)).toBe(await titleOf(current));
    });

    test('are no smaller a target than an entry', async ({ page }) => {
        await openMenu(page, '/admin/tenants', manifestWith(3), DESKTOP);
        const heightOf = async (selector: string) =>
            (await page.locator(selector).first().boundingBox())!.height;
        expect(await heightOf('.sa-admin-drawer__section')).toBeGreaterThanOrEqual(
            await heightOf('.sa-admin-drawer__list .q-item'),
        );
    });

    // @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
    test('on a phone, a click on one leaves the menu open, and one on an entry closes it', async ({
        page,
    }) => {
        await openMenu(page, '/admin/tenants', manifestWith(3), PHONE);
        const own = head(page, 'Own section');
        await own.click();
        await expect(own).toHaveAttribute('aria-expanded', 'true');
        await expect(own).toBeInViewport();

        await page.locator('a[href="/admin/own-2"]').click();
        await expect(page).toHaveURL(/\/admin\/own-2$/);
        await expect(own).not.toBeInViewport();
    });
});
