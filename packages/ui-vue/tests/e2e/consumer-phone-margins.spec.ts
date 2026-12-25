import { expect, test, type Page } from '@playwright/test';

import { STANDARD_ADMIN_ROUTES } from '../../src/pages/index.js';
import { settled, signIn } from './consumer-shell.js';

// How much of a phone is left for what the operator came to read?
//
// Four frames stand around the content of a page — the shell, the page, its
// body and the section — and on a phone their margins add up faster than the
// screen has room for. There one margin is left for the page and one for the
// section. Measured in the assembled example, because the outermost of the four
// is the shell's own, and no other harness mounts it.

const PHONES = [390, 360];

/** The page's margin, the section's border and its padding, on both sides. */
const FRAME = 2 * (12 + 1 + 12);

/** Every standard page an address leads to without naming a record. */
const PAGES = STANDARD_ADMIN_ROUTES.map(({ path }) => path).filter((path) => !path.includes(':'));

async function show(page: Page, path: string): Promise<void> {
    await page.goto(path);
    await expect(page.locator('.sa-admin-content > *').first()).toBeAttached();
    await page.waitForLoadState('networkidle');
    await settled(page);
}

/** The router of the application under test, which Vue keeps on its root element. */
const ROUTER = () => {
    window.__consumerRouter = () => {
        const app = document.querySelector<MountedOn>('#app')?.__vue_app__;
        if (!app) throw new Error('the application is not mounted on #app');
        return app.config.globalProperties.$router;
    };
};

interface MountedOn extends Element {
    __vue_app__?: { config: { globalProperties: { $router: import('vue-router').Router } } };
}

declare global {
    interface Window {
        __consumerRouter: () => import('vue-router').Router;
    }
}

/** The frames of the page on screen, and what stands outside of them. */
const READ_FRAMES = () => {
    const SLACK = 1;
    const main = document.querySelector<HTMLElement>('.sa-admin-content');
    if (!main) throw new Error('the shell did not render');
    const sections = [...main.querySelectorAll<HTMLElement>('.sa-page-body > .sa-section')];
    const edges = (el: Element) => {
        const { left, right } = el.getBoundingClientRect();
        return `${Math.round(left)}…${Math.round(right)}`;
    };
    const contentWidth = (el: HTMLElement) => {
        const { paddingLeft, paddingRight } = getComputedStyle(el);
        return el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    };
    /** Reached by scrolling a part of the page, which is that part's own business. */
    const scrolls = (el: Element) => {
        for (let up = el.parentElement; up && up !== main; up = up.parentElement)
            if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) return true;
        return false;
    };
    /** A section, or the screen where the element stands in none. */
    const frameOf = (el: Element) =>
        (el.closest('.sa-section') ?? document.documentElement).getBoundingClientRect();
    return {
        hero: [...main.querySelectorAll('.sa-page > .sa-page-head')].map(edges),
        sections: sections.map(edges),
        content: sections.flatMap((section) =>
            [...section.querySelectorAll<HTMLElement>(':scope > .sa-section__body')].map(
                contentWidth,
            ),
        ),
        outside: [...main.querySelectorAll('*')]
            .filter((el) => {
                const box = el.getBoundingClientRect();
                if (box.width === 0 || box.height === 0) return false;
                const frame = frameOf(el);
                const leaves = box.left < frame.left - SLACK || box.right > frame.right + SLACK;
                return leaves && !scrolls(el);
            })
            .map((el) => `${el.tagName.toLowerCase()}.${el.classList.item(0)} ${edges(el)}`),
    };
};

test.beforeEach(async ({ page }) => {
    await page.addInitScript(ROUTER);
});

test.describe('a page on a phone', () => {
    // @requirement SC-UI-012 — The interface works on desktop, tablet and phone
    test('leaves the screen to its content, and nothing leaves the screen', async ({ page }) => {
        // Every standard page, each compiled by the example's dev server.
        test.slow();
        await page.setViewportSize({ width: PHONES[0], height: 900 });
        await signIn(page);

        const offenders: string[] = [];
        let framed = 0;
        for (const path of PAGES) {
            await show(page, `/admin/${path}`);
            for (const width of PHONES) {
                await page.setViewportSize({ width, height: 900 });
                const { hero, sections, content, outside } = await page.evaluate(READ_FRAMES);
                const found = outside.map((what) => `${what} stands outside its frame`);
                for (const room of content)
                    if (room < width - FRAME) found.push(`a section leaves ${room}px`);
                for (const section of sections)
                    if (hero.length && !hero.includes(section))
                        found.push(`hero at ${hero[0]}, section at ${section}`);
                offenders.push(...found.map((what) => `${path} at ${width}: ${what}`));
                if (sections.length && hero.length) framed += 1;
            }
        }
        expect(offenders).toEqual([]);
        expect(framed, 'hardly any page rendered a hero and a section').toBeGreaterThan(20);
    });

    test('keeps one margin where the shell gives it the full width', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 900 });
        await signIn(page);
        await show(page, '/admin/plans');
        await page.evaluate(async () => {
            const router = window.__consumerRouter();
            router.resolve('/admin/plans').matched[1].meta.fullbleed = true;
            await router.push('/admin/plans?again');
        });

        const main = await page.locator('.sa-admin-content--fullbleed').boundingBox();
        expect(main).toMatchObject({ x: 0, width: 390 });
        const { hero } = await page.evaluate(READ_FRAMES);
        expect(hero).toEqual(['12…378']);
    });

    test('has the same margin where an application draws it without a frame', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 900 });
        await signIn(page);
        await show(page, '/admin/plans');
        const left = await page.evaluate(async () => {
            const router = window.__consumerRouter();
            router.addRoute({
                path: '/bare',
                component: router.resolve('/admin/plans').matched[0].components!.default,
                children: [{ path: '', component: { render: () => 'Nothing around it' } }],
            });
            await router.push('/bare');
            const main = document.querySelector('.sa-admin-content');
            if (!main) return null;
            const text = document.createRange();
            text.selectNodeContents(main);
            return text.getBoundingClientRect().left;
        });
        expect(left).toBe(12);
    });
});

test.describe('what is not a page on a phone keeps its frame', () => {
    test('a page from 600 pixels on', async ({ page }) => {
        await signIn(page);
        const frames = [
            '.sa-admin-content',
            '.sa-page',
            '.sa-page-head',
            '.sa-page-body',
            '.sa-section__body',
        ];
        const paddings = () =>
            page.evaluate(
                (selectors) =>
                    selectors.map((selector) => {
                        const frame = document.querySelector(selector);
                        return `${selector} ${frame && getComputedStyle(frame).padding}`;
                    }),
                frames,
            );
        await show(page, '/admin/plans');
        const desktop = await paddings();
        await page.setViewportSize({ width: 600, height: 900 });
        expect(await paddings()).toEqual(desktop);
        await page.setViewportSize({ width: 599, height: 900 });
        expect(await paddings()).not.toEqual(desktop);
    });

    test('the login', async ({ page }) => {
        await page.goto('/login');
        const padding = () =>
            page.locator('.sa-login-wrap').evaluate((el) => getComputedStyle(el).padding);
        const desktop = await padding();
        await page.setViewportSize({ width: 390, height: 900 });
        expect(await padding()).toBe(desktop);
    });
});
