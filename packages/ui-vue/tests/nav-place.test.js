// Which entry of the menu a path belongs to. The menu lights that entry and
// opens its section, so a wrong answer here is a menu that stands open at
// another page's section.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildRoutes, buildSidebar, navPlaceOf } from '../dist/index.js';

const section = (name, ...addresses) => ({
    name,
    items: addresses.map((to) => (typeof to === 'string' ? { to } : to)),
});

/** The section and entry a path is placed at, as one readable line. */
function placed(sections, path) {
    const place = navPlaceOf(sections, path);
    return place && `${place.section.name} ${place.entry.to}${place.below ? ' below' : ''}`;
}

const MENU = [
    section('overview', '/admin/dashboard'),
    section('customers', '/admin/tenants', '/admin/subscribers'),
    section('catalog', '/admin/plans'),
    section('system', '/admin/platform-email', '/admin/platform-email-history'),
];

describe('the menu entry a path belongs to', () => {
    for (const [what, path, expected] of [
        ['the entry’s own address', '/admin/tenants', 'customers /admin/tenants'],
        ['the same with a slash at the end', '/admin/tenants/', 'customers /admin/tenants'],
        ['a record below a list', '/admin/tenants/acme', 'customers /admin/tenants below'],
        ['a step further below', '/admin/plans/version/edit', 'catalog /admin/plans below'],
        ['an address that only begins alike', '/admin/plans-x', null],
        [
            'an entry whose address begins with another’s',
            '/admin/platform-email-history',
            'system /admin/platform-email-history',
        ],
        ['a page the menu does not name', '/admin/unknown', null],
        ['the root', '/', null],
    ]) {
        test(`${what}: ${path}`, () => {
            assert.equal(placed(MENU, path), expected);
        });
    }

    test('of two entries that cover a path, the longer address wins, in either order', () => {
        const nested = [section('a', '/admin/x'), section('b', '/admin/x/y')];
        assert.equal(placed(nested, '/admin/x/y/z'), 'b /admin/x/y below');
        assert.equal(placed([...nested].reverse(), '/admin/x/y/z'), 'b /admin/x/y below');
        assert.equal(placed(nested, '/admin/x/w'), 'a /admin/x below');
    });

    test('an exact entry covers its own address only', () => {
        const root = [section('overview', { to: '/admin/', exact: true })];
        assert.equal(placed(root, '/admin'), 'overview /admin/');
        assert.equal(placed(root, '/admin/tenants'), null);
    });

    test('no section, and a section without entries, hold nothing', () => {
        assert.equal(placed([], '/admin/tenants'), null);
        assert.equal(placed([section('empty')], '/admin/tenants'), null);
    });

    test('a page the application moved is found where it moved to', () => {
        const routes = buildRoutes(
            { capabilities: {}, navigation: { standardPages: { tenants: { enabled: true } } } },
            { standardPageRoutes: { tenants: '/admin/clubs' } },
        );
        const menu = buildSidebar(routes).map((s) =>
            section(s.section, ...s.items.map((item) => item.path)),
        );
        assert.equal(placed(menu, '/admin/clubs/acme'), 'Tenants /admin/clubs below');
        assert.equal(placed(menu, '/admin/tenants/acme'), null);
    });
});
