import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';

// The shipped fake narrows a list by `tenantIds` as the persistence contract
// requires of a real store, so a test written against it reads what a
// retirement reads in production.

const contractOf = (tenantId) => ({
    tenantId,
    parties: {
        subscriberId: 'subscriber-1',
        subscriber: { legalName: 'Mandantenliste GmbH' },
        issuer: null,
    },
    cancellationNoticeDays: 30,
    termsVersion: 'v1',
    agreedAt: new Date('2026-01-01T00:00:00.000Z'),
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    priceSnapshot: {},
    lineItems: [],
});

describe('the fake contract store lists the contracts of the tenants named', () => {
    test('and of no other, and none for no tenant', async () => {
        const repository = new FakeSubscriptionContractRepository();
        const first = await repository.create(contractOf('t1'));
        const second = await repository.create(contractOf('t2'));
        await repository.create(contractOf('t3'));
        const ids = (listed) => listed.map((contract) => contract.id).sort();

        assert.deepEqual(
            ids(await repository.list({ tenantIds: ['t1', 't2'] })),
            [first.id, second.id].sort(),
        );
        assert.deepEqual(await repository.list({ tenantIds: [] }), []);
    });
});
