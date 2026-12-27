// The services that weigh an add-on, or put two versions side by side, ask the
// entitlements what features go by today, and compare the keys as written where
// they have none to ask. In an installation there always are some: a service
// that was composed without them would sell twice what a feature was renamed in,
// and nothing would say so.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import * as billing from '../dist/billing/index.js';
import { ENTITLEMENT_SERVICE_TOKEN, EntitlementService } from '../dist/entitlement/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { bootable, everythingOnOptions } from './helpers/operator-routes.js';

/**
 * Beside these, the booking and its preview are composed by a module of their
 * own (`an-add-on-is-booked-only-beside-what-it-needs.test.js`), and the
 * conversion of a trial is run through its module with a feature renamed
 * (`a-trial-that-ran-out-is-converted-by-the-application.test.js`).
 */
const ASKS_FOR_THE_NAMES = [
    'AddOnsBesideAChangeService',
    'BundleRetirementMoveService',
    'BundleRetirementReminderService',
    'BundleRetirementSwitchService',
    'BundleVersionOfferService',
    'BundleVersionRetirementService',
    'BundleVersionSwitchRunService',
    'ContractAheadService',
    'RetirementReminderService',
    'VersionOfferService',
    'VersionRetirementService',
];

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('an installation with every feature on', () => {
    let app;
    before(async () => {
        const options = bootable(everythingOnOptions());
        const tenantBilling = {
            ...options.planCatalog.tenantBilling,
            orderlyRetirement: { termsConfirmed: true },
        };
        app = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    ...options,
                    planCatalog: { ...options.planCatalog, tenantBilling },
                }),
            ],
        }).compile();
    });
    after(() => app.close());

    for (const name of ASKS_FOR_THE_NAMES) {
        test(`gives ${name} the entitlements to ask`, () => {
            const entitlements = app.get(ENTITLEMENT_SERVICE_TOKEN, { strict: false });
            assert.ok(entitlements instanceof EntitlementService);

            assert.equal(app.get(billing[name], { strict: false }).entitlements, entitlements);
        });
    }
});
