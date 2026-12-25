// One section of the menu is open: the page's, until the reader chooses
// another, and the page's again when they go to another page.

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { effectScope, nextTick, ref } from 'vue';

import { useOpenNavSection } from '../dist/index.js';

const section = (name, ...addresses) => ({ name, items: addresses.map((to) => ({ to })) });

const CUSTOMERS = section('Tenants', '/admin/tenants', '/admin/subscribers');
const BILLING = section('Billing', '/admin/invoices', '/admin/open-items');
const OWN = section('Reference data', '/admin/makes', '/admin/models');

/** The composable over a path and sections the test moves. */
function menuAt(startPath, startSections = [CUSTOMERS, BILLING, OWN]) {
    const path = ref(startPath);
    const sections = ref(startSections);
    const scope = effectScope();
    const menu = scope.run(() =>
        useOpenNavSection(
            () => sections.value,
            () => path.value,
        ),
    );
    return {
        /** The name of the open section, `null` while all are closed. */
        opened: () => menu.open.value?.name ?? null,
        entry: () => menu.place.value?.entry.to ?? null,
        toggle: (name) => menu.toggle(sections.value.find((s) => s.name === name)),
        async goTo(next) {
            path.value = next;
            await nextTick();
        },
        async show(next) {
            sections.value = next;
            await nextTick();
        },
    };
}

describe('the open section of the menu', () => {
    test('is the page’s, on its records too, and none on a page the menu does not name', async () => {
        const menu = menuAt('/admin/tenants');
        assert.equal(menu.opened(), 'Tenants');
        await menu.goTo('/admin/invoices/2026-1');
        assert.equal(menu.opened(), 'Billing');
        assert.equal(menu.entry(), '/admin/invoices');
        await menu.goTo('/admin/unknown');
        assert.equal(menu.opened(), null);
    });

    test('follows the manifest that arrives after the page', async () => {
        const menu = menuAt('/admin/tenants', []);
        assert.equal(menu.opened(), null);
        await menu.show([CUSTOMERS, BILLING]);
        assert.equal(menu.opened(), 'Tenants');
    });

    test('is the one the reader opened, and none once they close it', () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        assert.equal(menu.opened(), 'Billing');
        menu.toggle('Billing');
        assert.equal(menu.opened(), null);
        menu.toggle('Tenants');
        assert.equal(menu.opened(), 'Tenants');
    });

    test('is the page’s again on every other page, and an earlier choice does not return', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        await menu.goTo('/admin/makes');
        assert.equal(menu.opened(), 'Reference data');
        await menu.goTo('/admin/tenants');
        assert.equal(menu.opened(), 'Tenants');
    });

    test('stays the same one while its name changes with the language', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Reference data');
        await menu.show([
            { ...OWN, name: 'Referenzdaten' },
            { ...CUSTOMERS, name: 'Mandanten' },
            { ...BILLING, name: 'Abrechnung' },
        ]);
        assert.equal(menu.opened(), 'Referenzdaten');
        menu.toggle('Referenzdaten');
        await menu.show([CUSTOMERS, BILLING, OWN]);
        assert.equal(menu.opened(), null, 'a closed menu stays closed');
    });

    test('gives way to the page’s when the reader may no longer see it', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        await menu.show([CUSTOMERS, OWN]);
        assert.equal(menu.opened(), 'Tenants');
    });

    test('stays open while an entry is added to it or taken from it', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        await menu.show([
            CUSTOMERS,
            section('Billing', '/admin/invoices', '/admin/open-items', '/admin/reconciliation'),
            OWN,
        ]);
        assert.equal(menu.opened(), 'Billing');
        await menu.show([CUSTOMERS, section('Billing', '/admin/open-items'), OWN]);
        assert.equal(menu.opened(), 'Billing');
        menu.toggle('Billing');
        assert.equal(menu.opened(), null, 'a click on the open section closes it');
        await menu.show([CUSTOMERS, BILLING, OWN]);
        assert.equal(menu.opened(), null, 'a closed menu stays closed');
    });

    test('is found again where one language splits it and another does not', async () => {
        // An own page names the section it stands in by the platform's German word.
        const english = [CUSTOMERS, section('Abrechnung', '/admin/dunning'), BILLING];
        const german = [
            section('Mandanten', '/admin/tenants', '/admin/subscribers'),
            section('Abrechnung', '/admin/invoices', '/admin/open-items', '/admin/dunning'),
        ];
        const menu = menuAt('/admin/tenants', german);
        menu.toggle('Abrechnung');
        await menu.show(english);
        assert.equal(menu.opened(), 'Billing', 'the one that holds most of its entries');
        await menu.show(german);
        assert.equal(menu.opened(), 'Abrechnung');

        await menu.show(english);
        menu.toggle('Abrechnung');
        await menu.show(german);
        assert.equal(menu.opened(), 'Abrechnung');
        await menu.show(english);
        assert.equal(menu.opened(), 'Abrechnung', 'the choice is still the own section');
    });

    test('is the first of two that hold equally many of its entries', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        await menu.show([
            CUSTOMERS,
            section('Open items', '/admin/open-items'),
            section('Invoices', '/admin/invoices'),
        ]);
        assert.equal(menu.opened(), 'Open items');
    });

    test('stays open when an entry goes and the one left is in another section too', async () => {
        const favourites = section('Favourites', '/admin/invoices', '/admin/exports');
        const menu = menuAt('/admin/tenants', [CUSTOMERS, BILLING, favourites]);
        menu.toggle('Favourites');
        await menu.show([CUSTOMERS, BILLING, section('Favourites', '/admin/invoices')]);
        assert.equal(menu.opened(), 'Favourites');
    });

    test('is the one with the very same entries before one that holds them and more', async () => {
        const everything = section(
            'Everything',
            '/admin/makes',
            '/admin/invoices',
            '/admin/open-items',
        );
        const menu = menuAt('/admin/tenants', [CUSTOMERS, everything, BILLING]);
        menu.toggle('Billing');
        assert.equal(menu.opened(), 'Billing');
    });

    test('is told from another that begins with the same page', () => {
        const favourites = section('Favourites', '/admin/tenants', '/admin/invoices');
        const menu = menuAt('/admin/makes', [CUSTOMERS, BILLING, OWN, favourites]);
        menu.toggle('Favourites');
        assert.equal(menu.opened(), 'Favourites');
    });

    test('stays the reader’s while only the query, the hash or the spelling changes', async () => {
        const menu = menuAt('/admin/tenants');
        menu.toggle('Billing');
        for (const address of [
            '/admin/tenants?q=acme',
            '/admin/tenants#top',
            '/admin/%74enants/',
        ]) {
            await menu.goTo(address);
            assert.equal(menu.opened(), 'Billing', address);
        }
        await menu.goTo('/admin/tenants/acme?q=acme');
        assert.equal(menu.opened(), 'Tenants');
    });

    test('is the one whose entry has the query shown, of two with the same path', async () => {
        const open = section('Open', '/admin/reports?view=open');
        const closed = section('Closed', '/admin/reports?view=closed');
        const menu = menuAt('/admin/reports?view=closed', [open, closed]);
        assert.equal(menu.opened(), 'Closed');
        assert.equal(menu.entry(), '/admin/reports?view=closed');
        await menu.goTo('/admin/reports?view=open');
        assert.equal(menu.opened(), 'Open');
    });
});
