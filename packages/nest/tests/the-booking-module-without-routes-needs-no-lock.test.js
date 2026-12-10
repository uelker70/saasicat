import 'reflect-metadata';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Test } from '@nestjs/testing';

import {
    BookingLock,
    SubscriptionBundleModule,
    SubscriptionBundlesService,
} from '../dist/billing/index.js';

// The lock an add-on booking is written under needs a transaction runner and
// the subscription repository. The routes that book under it need both; an
// application that registers the module for its services alone — to book from
// its own code, or to preview — binds neither, and has to start all the same.

const REPOS = {
    subscriptionBundleRepository: { useValue: {} },
    bundleRepository: { useValue: {} },
};

const providedBy = (options) => SubscriptionBundleModule.forRoot(options).providers ?? [];

describe('SubscriptionBundleModule.forRoot without the tenant routes', () => {
    test('starts with no transaction runner and no subscription repository bound', async () => {
        const app = await Test.createTestingModule({
            imports: [SubscriptionBundleModule.forRoot(REPOS)],
        }).compile();

        assert.ok(app.get(SubscriptionBundlesService));
    });

    test('registers the lock only beside the routes that book under it', () => {
        assert.equal(providedBy(REPOS).includes(BookingLock), false);
        assert.equal(providedBy({ ...REPOS, controller: {} }).includes(BookingLock), true);
    });
});
