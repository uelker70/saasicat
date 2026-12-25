// The menu names a page and sends to it; the page answers there and shows that
// name as its title. Both halves are read off the sources, page by page, from
// the one list of what the menu can hold (`DEFAULT_STANDARD_PAGE_ROUTES`), so a
// page added to the platform is asked the same two questions.
//
// What is asked is the title of a standard page as the menu opens it. A record
// below a list, and the plans page while it shows a comparison or a single plan,
// name what they show; an application may hand a page its own title
// (`UsersPage`, `PlatformEmailPage`, `EmailHistoryPage`), and the menu's name is
// what the page falls back to.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_STANDARD_PAGE_ROUTES } from '../dist/index.js';
import { PAGES_DIR, standardAdminRoutes } from './support/standard-admin-routes.mjs';

/** The expression the page's hero takes its title from. */
function titleExpression(source) {
    const hero = source.indexOf('<AdminHero');
    assert.notEqual(hero, -1, 'the page has no AdminHero');
    const attribute = ':title="';
    const start = source.indexOf(attribute, hero) + attribute.length;
    return source.slice(start, source.indexOf('"', start));
}

/** Whether `expression` reads the menu's name of `key`, itself or through a computed. */
function readsMenuName(source, expression, key) {
    if (expression === `nav.pages.${key}`) return true;
    const definition = source.indexOf(`const ${expression} = computed(`);
    if (definition === -1) return false;
    const body = source.slice(definition, source.indexOf('\n\n', definition));
    return /nav\.value\.pages\.(\w+)/.exec(body)?.[1] === key;
}

const routes = standardAdminRoutes();
const pages = Object.entries(DEFAULT_STANDARD_PAGE_ROUTES);

describe('every page the menu can hold', () => {
    test('the menu’s pages are found', () => {
        assert.ok(pages.length > 20, `only ${pages.length} standard pages`);
    });

    for (const [key, address] of pages) {
        // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
        test(`${key} answers where the menu sends, under the menu’s name`, () => {
            const page = routes.get(address);
            assert.ok(page, `the menu sends to ${address}, which STANDARD_ADMIN_ROUTES lacks`);

            const source = readFileSync(join(PAGES_DIR, `${page}.vue`), 'utf8');
            const expression = titleExpression(source);
            assert.ok(
                readsMenuName(source, expression, key),
                `${page} takes its title from \`${expression}\`; the menu’s name is ` +
                    `\`nav.pages.${key}\``,
            );
        });
    }

    test('the e-mail history answers at its short address too', () => {
        assert.equal(routes.get('/admin/email-history'), 'EmailHistoryPage');
    });
});
