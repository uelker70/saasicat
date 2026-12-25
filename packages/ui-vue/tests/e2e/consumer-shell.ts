// Reaching the administration's shell in the example app, for the specs that
// look at its chrome.

import { expect, type Page } from '@playwright/test';

/**
 * Waits until what is measured has stopped changing width.
 *
 * The header is a `nowrap` flex row of icon buttons, and an icon button before
 * its font has loaded is a fallback glyph of a different width. Measuring
 * between those two states reports an overflow that is real for one frame and
 * gone by the next — which is exactly what this suite did under full parallel
 * load, on one of the two identity cases, and never on the same one twice.
 *
 * A flaky guard is worse than no guard: it teaches the reader that a red run
 * means nothing.
 */
export async function settled(page: Page): Promise<void> {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // One frame after the fonts resolve, so a relayout they caused is done.
    await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
}

/** Signs in to the example app, every request of it answered without a backend. */
export async function signIn(page: Page): Promise<void> {
    // No backend. Shapes rather than payloads, exactly as the route-wiring
    // sweep does it: these files assert the shell, not its data.
    const OBJECT_VALUED = /\/discovery(\/rescan)?$|\/manifest$|\/setup\/status$/;
    await page.route('**/api/**', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: OBJECT_VALUED.test(new URL(route.request().url()).pathname) ? 'null' : '[]',
        }),
    );

    await page.goto('/login');
    // The consumer's own dev server compiles a real app on demand; the earliest
    // worker would otherwise race that first build.
    await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 90_000 });
    await page.fill('input[type="email"]', 'admin@notesapp.example');
    await page.fill('input[type="password"]', 'demo');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/admin\//, { timeout: 15_000 });
}
