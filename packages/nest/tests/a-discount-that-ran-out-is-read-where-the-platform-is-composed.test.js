// What writes a contract again while the subscription runs reads the account
// for the discounts that are over, and the bookings for the prices held. Given
// neither, it counts them from the contract's beginning. As the platform
// composes itself with a charge journal and add-ons, each is given both.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    ContractAheadService,
    ContractRefreshService,
    DiscountsAsCharged,
    FeatureWithdrawalContractService,
    SUBSCRIBER_LEDGER_REPOSITORY_TOKEN,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { bootable } from './helpers/operator-routes.js';

// @requirement SC-PRIC-134 — A contract counts each discount it names as often as its account takes it off
test('with a charge journal, everything that repeats a discount reads it', async () => {
    const moduleRef = await Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(bootable())],
    }).compile();
    const of = (token) => moduleRef.get(token, { strict: false });

    const discounts = of(DiscountsAsCharged);
    for (const [read, token] of [
        ['ledger', SUBSCRIBER_LEDGER_REPOSITORY_TOKEN],
        ['bookings', SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN],
    ]) {
        assert.ok(discounts[read], read);
        assert.equal(discounts[read], of(token), read);
    }
    for (const service of [
        ContractAheadService,
        ContractRefreshService,
        FeatureWithdrawalContractService,
    ]) {
        assert.equal(of(service).discounts, discounts, service.name);
    }
});
