/**
 * Whether what stands on a page has room there, at every width a window has.
 *
 * Shared by the specs that measure a layout: they differ in what they measure,
 * not in when a text, an amount or a button has no room.
 */
import type { Page } from '@playwright/test';

import { visualReady } from './collect.js';

/** Every width from the narrowest phone to a desktop, 40 pixels apart. */
export const WIDTHS: readonly number[] = Array.from({ length: 33 }, (_, step) => 320 + step * 40);

/** Opens a case in one language, in a window of `width`. */
export async function openAt(
    page: Page,
    caseId: string,
    locale: string,
    width: number,
): Promise<void> {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?page=${caseId}&locale=${locale}`);
    await visualReady(page);
    // The fixture loads no icon font, so a glyph is set as the word that names
    // it. Kept inside the icon's own box, which is as wide as the glyph is.
    await page.addStyleTag({ content: '.q-icon { overflow: hidden; }' });
}

/**
 * Every text, control and frame inside `frame` that has no room where it
 * stands: it leaves the frame, is cut off, scrolls sideways, or runs out of the
 * one of `cells` it is written in.
 */
export const WITHOUT_ROOM = ({ frame, cells }: { frame: string; cells: string }) => {
    const SLACK = 1;
    const root = document.querySelector(frame);
    if (!root) return [`${frame} did not render`];
    const found: string[] = [];
    const bounds = root.getBoundingClientRect();
    const within = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left - SLACK && inner.right <= outer.right + SLACK;

    for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        // Not laid out, or there for assistive technology alone.
        if (box.width === 0 || style.clipPath !== 'none' || el.closest('.q-icon')) continue;
        const name = `${el.tagName.toLowerCase()}.${el.classList.item(0) ?? ''}`;

        if (!within(box, bounds)) found.push(`${name} leaves ${frame}`);
        if (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + SLACK)
            found.push(`${name} hides or scrolls ${el.scrollWidth - el.clientWidth}px sideways`);
        const shortened = style.webkitLineClamp !== 'none';
        if (style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + SLACK) {
            const whole = shortened && el.getAttribute('title') === el.textContent?.trim();
            if (!whole) found.push(`${name} is cut off below, its text named nowhere`);
        }

        const cell = el.closest(cells);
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

/**
 * What a row gets wrong: two of its parts lying on each other, or a part that
 * leaves the row. A part is a button, the row's mark, or the outermost element
 * that holds text; what stands inside a part is laid out with its text.
 */
export const PARTS_IN_CONFLICT = (rows: Element[]) => {
    const SLACK = 1;
    const holdsText = (el: Element) =>
        [...el.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        );
    const isPart = (el: Element) =>
        el.matches('.q-btn, .sa-accordion__mark') || (holdsText(el) && !el.closest('.q-icon'));
    const name = (el: Element) => (el.textContent?.trim() || String(el.classList)).slice(0, 40);

    return rows.flatMap((element) => {
        const row = element.getBoundingClientRect();
        const candidates = [...element.querySelectorAll('*')].filter(isPart);
        const parts = candidates
            .filter((el) => !candidates.some((other) => other !== el && other.contains(el)))
            .map((el) => ({ says: name(el), box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0 && box.height > 0);
        const outside = parts
            .filter(({ box }) => box.right > row.right + SLACK || box.left < row.left - SLACK)
            .map(({ says }) => `"${says}" leaves its row`);
        const onEachOther = parts.flatMap((a, index) =>
            parts
                .slice(index + 1)
                .filter(
                    (b) =>
                        Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) >
                            SLACK &&
                        Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) >
                            SLACK,
                )
                .map((b) => `"${a.says}" lies on "${b.says}"`),
        );
        return [...outside, ...onEachOther];
    });
};
