// The add-on routes and the switch to a newer version write a contract that
// has not begun again only where they are given what does it. As the platform
// composes itself with contracts, both are.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import { BundleVersionSwitchService, ContractAheadService } from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { bootable, withoutInvoicing } from './helpers/operator-routes.js';

/** The platform with contracts, and its add-on routes mounted. */
async function composed() {
    const fixture = withoutInvoicing(bootable());
    return Test.createTestingModule({
        imports: [
            SaaSiCatModule.forRoot({
                ...fixture,
                subscriptionBundles: { extraProviders: fixture.tenantBilling.extraProviders },
            }),
        ],
    }).compile();
}

/** The mounted controller named `name`. */
function routesOf(moduleRef, name) {
    for (const module of moduleRef.container.getModules().values()) {
        for (const { name: mounted, instance } of module.controllers.values()) {
            if (mounted === name) return instance;
        }
    }
    throw new Error(`${name} is not mounted.`);
}

test('with contracts, the add-on routes and the switch to a newer version follow it', async () => {
    const moduleRef = await composed();
    const service = moduleRef.get(ContractAheadService, { strict: false });

    const routes = routesOf(moduleRef, 'GeneratedTenantSubscriptionBundlesController');
    const switches = moduleRef.get(BundleVersionSwitchService, { strict: false });

    assert.ok(service instanceof ContractAheadService);
    assert.equal(routes.contractsAhead, service);
    assert.equal(switches.contractsAhead, service);
});
