// @requirement SC-PRIC-107 — A preview quotes a price only in `MONTHLY` or `YEARLY`, spelled exactly so

// A preview shows the price a change would charge, so it is asked in the rhythm
// the change would be made in. A rhythm outside `MONTHLY` and `YEARLY` — the
// one asked for, or the one the subscription holds — is refused before
// anything is priced, rather than quoted as a month. Previews in the two
// rhythms there are run through `plan-change-preview.test.js` and
// `subscription-bundle-preview.test.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    PlanChangePreviewService,
    SubscriptionBundlePreviewService,
} from '../dist/billing/index.js';

const NOW = new Date('2026-05-15T00:00:00.000Z');

function refusalNaming(subject, shown) {
    return (error) => {
        assert.ok(error instanceof RangeError, String(error));
        assert.equal(
            error.message,
            `${subject} names the billing rhythm ${shown}, which is none of MONTHLY, YEARLY.`,
        );
        return true;
    };
}

describe('a plan change is previewed only in a rhythm BillingCycle names', () => {
    /**
     * The service over tenant t1's subscription in `billingCycle`, counting
     * what it reads. Nothing past the reads is reached by a case below.
     */
    function previewing(billingCycle = 'MONTHLY') {
        const reads = { subscription: 0, catalog: 0, usage: 0 };
        const service = new PlanChangePreviewService(
            {
                origin: 'given',
                current: async () => {
                    reads.catalog += 1;
                    throw new Error('the catalogue was read');
                },
            },
            {},
            {
                findForTenant: async () => {
                    reads.subscription += 1;
                    return { plan: 'STANDARD', billingCycle, status: 'ACTIVE' };
                },
            },
            {
                snapshot: async () => {
                    reads.usage += 1;
                    return {};
                },
            },
            null,
        );
        return { reads, service };
    }

    test('a change asked for in a lower-case rhythm is not quoted as a month', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () => service.preview('t1', 'STANDARD', 'yearly', NOW),
            refusalNaming('A change of tenant t1 to STANDARD', "'yearly'"),
        );

        assert.deepEqual(reads, { subscription: 0, catalog: 0, usage: 0 });
    });

    test('the check before a change refuses an empty rhythm as the preview does', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () => service.assertChangeAllowed('t1', 'STANDARD', '', NOW),
            refusalNaming('A change of tenant t1 to STANDARD', "''"),
        );

        assert.deepEqual(reads, { subscription: 0, catalog: 0, usage: 0 });
    });

    test('a subscription that holds a misspelt rhythm is quoted no change', async () => {
        const { reads, service } = previewing('Yearly');

        await assert.rejects(
            () => service.preview('t1', 'STANDARD', 'YEARLY', NOW),
            refusalNaming('The subscription of tenant t1', "'Yearly'"),
        );

        assert.deepEqual(reads, { subscription: 1, catalog: 0, usage: 0 });
    });

    test('starting again is told no blockers in an unknown rhythm', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () => service.blockersOfStartingAgain('t1', 'STANDARD', 'WEEKLY', NOW),
            refusalNaming('A return of tenant t1 to STANDARD', "'WEEKLY'"),
        );

        assert.deepEqual(reads, { subscription: 0, catalog: 0, usage: 0 });
    });
});

describe('an add-on is previewed only in a rhythm BillingCycle names', () => {
    /** The context a route reads from the subscription, its plan billed in `billingCycle`. */
    function contextIn(billingCycle) {
        return {
            subscriptionId: 'sub-a',
            currentPlanKey: 'PRO',
            billingCycle,
            status: 'ACTIVE',
            startedAt: new Date('2026-01-01T00:00:00.000Z'),
            currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
            currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z'),
            parentEndsAt: null,
            plansAhead: [],
        };
    }

    /** The service, counting the reads a preview starts with. */
    function previewing() {
        const reads = { booking: 0, bundleVersion: 0 };
        const service = new SubscriptionBundlePreviewService(
            {
                findById: async () => {
                    reads.booking += 1;
                    return null;
                },
            },
            {
                findVersionById: async () => {
                    reads.bundleVersion += 1;
                    return null;
                },
            },
            null,
            null,
            null,
            {},
        );
        return { reads, service };
    }

    test('a booking beside a plan in a lower-case rhythm is not quoted', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () => service.previewAdd(contextIn('yearly'), { bundleVersionId: 'bv-1' }, NOW),
            refusalNaming('The subscription sub-a', "'yearly'"),
        );

        assert.deepEqual(reads, { booking: 0, bundleVersion: 0 });
    });

    test('a booking asked for in an empty rhythm is not quoted', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () =>
                service.previewAdd(
                    contextIn('MONTHLY'),
                    { bundleVersionId: 'bv-1', billingCycle: '' },
                    NOW,
                ),
            refusalNaming('An add-on booking for subscription sub-a', "''"),
        );

        assert.deepEqual(reads, { booking: 0, bundleVersion: 0 });
    });

    test('a cancellation beside a plan in an unknown rhythm is not quoted', async () => {
        const { reads, service } = previewing();

        await assert.rejects(
            () => service.previewCancel(contextIn('WEEKLY'), { subscriptionBundleId: 'sb-1' }, NOW),
            refusalNaming('The subscription sub-a', "'WEEKLY'"),
        );

        assert.deepEqual(reads, { booking: 0, bundleVersion: 0 });
    });
});
