// What writes a contract again while the subscription runs reads the account
// for the discounts that are over, the bookings for the prices held, and the
// features withdrawn for what is reduced. Given none, it counts from the
// contract's beginning, and reduces nothing. As the platform composes itself
// with a charge journal, add-ons and withdrawals, each is given all of them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    ContractAheadService,
    ContractRefreshService,
    DiscountsAsCharged,
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    FeatureWithdrawalContractService,
    SUBSCRIBER_LEDGER_REPOSITORY_TOKEN,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
    SubscriptionContractFreezeService,
} from '../dist/billing/index.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../dist/entitlement/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { bootable } from './helpers/operator-routes.js';

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
test('with a charge journal, everything that repeats a discount reads it', async () => {
    const moduleRef = await Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(bootable())],
    }).compile();
    const of = (token) => moduleRef.get(token, { strict: false });

    const discounts = of(DiscountsAsCharged);
    for (const [read, token] of [
        ['ledger', SUBSCRIBER_LEDGER_REPOSITORY_TOKEN],
        ['bookings', SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN],
        ['withdrawals', FEATURE_WITHDRAWAL_REPOSITORY_TOKEN],
        ['entitlements', ENTITLEMENT_SERVICE_TOKEN],
    ]) {
        assert.ok(discounts[read], read);
        assert.equal(discounts[read], of(token), read);
    }
    for (const service of [
        ContractAheadService,
        ContractRefreshService,
        FeatureWithdrawalContractService,
        SubscriptionContractFreezeService,
    ]) {
        assert.equal(of(service).discounts, discounts, service.name);
    }
});
