// The manifest lists the platform's pages in the order the menu shows them, the
// two whose data the application may not have included: those keep their place
// switched off, and whoever serves one switches it on there.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AdminManifestService, PLATFORM_CORE_MANIFEST_CONTRIBUTION } from '../dist/admin/index.js';

const CONFIG = {
    project: { key: 'test-app', displayName: 'Test' },
    build: { platformPackageVersion: '0.0.0', appVersion: '0.0.0' },
};
const CATALOGUE = { currency: 'EUR', vatRate: 19, plans: [], features: [] };

/** The standard pages of the manifest that comes of the platform's and these contributions. */
async function pagesOf(...contributions) {
    const service = new AdminManifestService(
        CONFIG,
        { current: async () => CATALOGUE, origin: 'test' },
        PLATFORM_CORE_MANIFEST_CONTRIBUTION,
    );
    for (const standardPages of contributions) service.register({ navigation: { standardPages } });
    return (await service.getManifest()).navigation.standardPages;
}

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
describe('the order of the platform’s pages', () => {
    test('is the menu’s, section by section', async () => {
        const sections = [
            ['dashboard'],
            ['tenants', 'subscribers', 'contracts', 'subscriptions', 'users', 'pilots'],
            ['invoices', 'openItems', 'reconciliation'],
            [
                'plans',
                'bundles',
                'promoCodes',
                'marketingCatalog',
                'discovery',
                'featureWithdrawals',
            ],
            ['settings', 'maintenance', 'platformEmail', 'platformEmailHistory', 'audit'],
        ];
        assert.deepEqual(Object.keys(await pagesOf()), sections.flat());
    });

    test('holds subscriptions and promo codes switched off until somebody serves them', async () => {
        const bare = await pagesOf();
        assert.equal(bare.subscriptions.enabled, false);
        assert.equal(bare.promoCodes.enabled, false);

        const served = await pagesOf(
            { promoCodes: { enabled: true, requiredCapability: 'coupons.read' } },
            { subscriptions: { enabled: true, requiredCapability: 'subscriptions.read' } },
        );
        assert.deepEqual(served.promoCodes, {
            enabled: true,
            requiredCapability: 'coupons.read',
        });
        assert.equal(served.subscriptions.enabled, true);
        assert.deepEqual(Object.keys(served), Object.keys(bare), 'the place in the menu moved');
    });
});
