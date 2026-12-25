// Which entry of the menu a path belongs to. The menu lights that entry and
// opens its section, so a wrong answer here is a menu that stands open at
// another page's section.

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown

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

    describe('where an address holds more than a path', () => {
        const REPORTS = [
            section('customers', '/admin/tenants', '/admin/händler', '/admin/h%C3%A4user'),
            section('reports', '/admin/reports?view=open', '/admin/reports?view=closed&q=a%20b'),
            section('help', '/admin/help#start', '/admin/help/faq?all'),
        ];
        const OPEN = 'reports /admin/reports?view=open';
        const CLOSED = 'reports /admin/reports?view=closed&q=a%20b';

        for (const [what, address, expected] of [
            ['the entry with the query shown', '/admin/reports?view=open', OPEN],
            ['the second with the same path', '/admin/reports?view=closed&q=a%20b', CLOSED],
            ['its query written another way', '/admin/reports?view=closed&q=a+b', CLOSED],
            ['the first where no query matches', '/admin/reports?view=all', OPEN],
            ['the first where only part of it does', '/admin/reports?view=closed', OPEN],
            ['the first where there is none', '/admin/reports', OPEN],
            ['a page below the first', '/admin/reports/7?view=closed&q=a%20b', `${OPEN} below`],
            ['an entry with a hash', '/admin/help#start', 'help /admin/help#start'],
            ['the same at another hash', '/admin/help#end', 'help /admin/help#start'],
            ['the longer path, whatever its query', '/admin/help/faq', 'help /admin/help/faq?all'],
            ['a filter on an entry without one', '/admin/tenants?q=x', 'customers /admin/tenants'],
            ['an umlaut the browser escaped', '/admin/h%C3%A4ndler', 'customers /admin/händler'],
            ['an umlaut nobody escaped', '/admin/händler/7', 'customers /admin/händler below'],
            ['an entry that is escaped itself', '/admin/häuser', 'customers /admin/h%C3%A4user'],
            ['more in the query than it asks', '/admin/reports?q=a%20b&view=closed&page=2', CLOSED],
            ['a hash it does not ask for', '/admin/reports?view=closed&q=a%20b#row', CLOSED],
            ['a slash that is part of a name', '/admin/tenants%2Facme', null],
            ['an escape that is none', '/admin/100%', null],
        ]) {
            test(`${what}: ${address}`, () => assert.equal(placed(REPORTS, address), expected));
        }
    });

    describe('where one entry is the page and others are views of it', () => {
        const VIEWS = [
            section(
                'shortcuts',
                '/admin/invoices?status=overdue',
                '/admin/invoices?status=overdue&own=1',
                '/admin/invoices#totals',
            ),
            section('billing', '/admin/invoices'),
        ];
        const OVERDUE = 'shortcuts /admin/invoices?status=overdue';

        for (const [what, address, expected] of [
            ['the page', '/admin/invoices', 'billing /admin/invoices'],
            ['a filter no entry has', '/admin/invoices?page=2', 'billing /admin/invoices'],
            ['a hash no entry has', '/admin/invoices#row', 'billing /admin/invoices'],
            ['one record', '/admin/invoices/7', 'billing /admin/invoices below'],
            [
                'one record of a view',
                '/admin/invoices/7?status=overdue',
                'billing /admin/invoices below',
            ],
            ['a view', '/admin/invoices?status=overdue', OVERDUE],
            ['a view, paged', '/admin/invoices?status=overdue&page=2', OVERDUE],
            ['the narrower view', '/admin/invoices?own=1&status=overdue', `${OVERDUE}&own=1`],
            ['a place on the page', '/admin/invoices#totals', 'shortcuts /admin/invoices#totals'],
        ]) {
            test(`${what}: ${address}`, () => {
                assert.equal(placed(VIEWS, address), expected);
                assert.equal(placed([...VIEWS].reverse(), address), expected);
            });
        }
    });

    test('a view of one record that is not shown leaves the record to its list', () => {
        const menu = [
            section('shortcuts', '/admin/tenants/acme?tab=invoices'),
            section('customers', '/admin/tenants'),
        ];
        for (const order of [menu, [...menu].reverse()]) {
            assert.equal(placed(order, '/admin/tenants/acme'), 'customers /admin/tenants below');
            assert.equal(
                placed(order, '/admin/tenants/acme?tab=invoices'),
                'shortcuts /admin/tenants/acme?tab=invoices',
            );
        }
        assert.equal(
            placed(menu.slice(0, 1), '/admin/tenants/acme'),
            'shortcuts /admin/tenants/acme?tab=invoices',
        );
    });

    test('the root is an entry of its own and covers no page below it', () => {
        const site = [section('links', '/')];
        assert.equal(placed(site, '/'), 'links /');
        assert.equal(placed(site, '/admin/unknown'), null);
    });
});
