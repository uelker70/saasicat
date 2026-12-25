// An add-on can need a feature it does not bring. Where neither the plan nor
// another add-on running brings it, the add-on would not work, so its booking
// is refused with what its preview says, nothing is written and nothing is
// charged; the same for undoing a cancellation. The booking is judged by the
// add-ons running as it is written, under the lock on the subscription.
//
// Signing costs 12 a month and is booked on 16 November beside STANDARD, for
// the 15 of 30 days left of the month: 6. The routes, the preview, the lock and
// the account are the platform's own (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { SubscriptionBundleModule, SubscriptionBundlesService } from '../dist/billing/index.js';
import { CATALOG_ENTRY_REPOSITORY_TOKEN } from '../dist/catalog/index.js';
import { CHANGE, DECEMBER, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { ADD_ONS, cancellationOf } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

/** The catalogue in which each feature needs those `needs` names for it. */
const catalogueWhere = (needs) => ({
    listFeatures: async () =>
        Object.entries(needs).map(([featureKey, requires]) => ({ featureKey, requires })),
});

const SIGNING_NEEDS_DMS = { SIGN: ['DMS'] };

/** What a booking of an add-on that needs `features`, held by nothing, is refused with. */
const lacking = (features) => ({
    code: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
    message: `The bundle requires [${features}] — present neither in the plan nor in the active bundles.`,
    params: { features },
});
const refusedFor = (features) => (error) => {
    assert.equal(error.getStatus?.(), 422);
    assert.deepEqual(error.getResponse(), lacking(features));
    return true;
};

/** The tenant on 16 November with `addOns` booked, `needs` in the catalogue, or no catalogue. */
async function aTenant(t, { needs = SIGNING_NEEDS_DMS, catalogue = catalogueWhere(needs), ...of }) {
    const tenant = await aTenantChangingItsPlan(t, { ...of, catalogEntries: catalogue });
    tenant.at(CHANGE);
    return tenant;
}

const bookingOf = ({ account }, { id }) =>
    account.bookings.find((one) => one.bundleVersionId === id);
const chargedFor = (tenant, version) =>
    tenant.account.ledger.rows
        .filter((row) => row.sourceRef === bookingOf(tenant, version)?.id)
        .map((row) => Number(row.amountNet));
/** What the account has charged for the add-ons in all. */
const chargedForAddOns = ({ account }) =>
    account.ledger.rows
        .filter((row) => row.source === 'bundle')
        .map((row) => Number(row.amountNet));

// @requirement SC-BUN-099 — An add-on that needs a feature nothing brings is refused as its preview says
describe('booking an add-on that needs a feature it does not bring', () => {
    for (const [when, { features, ...of }] of [
        ['nothing brings it', { features: 'DMS' }],
        [
            'one of the two it needs is in the plan, only the other is named',
            { needs: { SIGN: ['EXPORT', 'DMS'] }, features: 'DMS' },
        ],
        [
            'nothing brings either of two, both are named',
            { needs: { SIGN: ['DMS', 'CALENDAR'] }, features: 'CALENDAR, DMS' },
        ],
        [
            'only an add-on that has ended brought it',
            {
                addOns: [ADD_ONS.dms],
                features: 'DMS',
                prepare: ({ bookings }) =>
                    Object.assign(bookings[0], { canceledAt: CHANGE, canceledEffectiveAt: CHANGE }),
            },
        ],
    ]) {
        test(`${when}: refused as its preview says, and nothing charged`, async (t) => {
            const tenant = await aTenant(t, of);

            const charged = chargedForAddOns(tenant);

            const { blockers } = await tenant.previewOfBooking(SIGNING);
            assert.deepEqual(blockers, [lacking(features)]);
            await assert.rejects(tenant.book(SIGNING), refusedFor(features));

            assert.equal(bookingOf(tenant, SIGNING), undefined);
            assert.deepEqual(chargedForAddOns(tenant), charged);
        });
    }

    for (const [where, { addOn = SIGNING, ...of }] of [
        ['the plan brings it', { needs: { SIGN: ['EXPORT'] } }],
        ['an add-on running brings it', { addOns: [ADD_ONS.dms] }],
        [
            'an add-on cancelled for later still brings it',
            {
                addOns: [ADD_ONS.dms],
                prepare: ({ bookings }) =>
                    Object.assign(bookings[0], {
                        canceledAt: CHANGE,
                        canceledEffectiveAt: DECEMBER,
                    }),
            },
        ],
        ['it brings it itself', { addOn: ADD_ONS.archive, needs: { ARCHIVE_EXPORT: ['DMS'] } }],
        ['it needs none', { needs: { DMS: ['CALENDAR'] } }],
        ['the installation keeps no catalogue of features', { catalogue: null }],
    ]) {
        test(`booked where ${where}, and charged 6 for half the month`, async (t) => {
            const tenant = await aTenant(t, of);

            const { blockers, dueNet } = await tenant.previewOfBooking(addOn);
            await tenant.book(addOn);

            assert.deepEqual(blockers, []);
            assert.equal(dueNet, 6);
            assert.deepEqual(chargedFor(tenant, addOn), [6]);
        });
    }

    test('what brought it ends between the decision and the lock: refused, nothing written', async (t) => {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.dms] });
        const charged = chargedForAddOns(tenant);
        tenant.beforeABookingLocks(() =>
            Object.assign(bookingOf(tenant, ADD_ONS.dms), {
                canceledAt: CHANGE,
                canceledEffectiveAt: CHANGE,
            }),
        );

        await assert.rejects(tenant.book(SIGNING), refusedFor('DMS'));

        assert.equal(bookingOf(tenant, SIGNING), undefined);
        assert.deepEqual(chargedForAddOns(tenant), charged);
    });

    test('what each feature needs is read before the lock, on no transaction', async (t) => {
        const read = [];
        const catalogue = catalogueWhere(SIGNING_NEEDS_DMS);
        const tenant = await aTenant(t, {
            addOns: [ADD_ONS.dms],
            catalogue: {
                async listFeatures() {
                    read.push(tenant.locks.events.length);
                    return catalogue.listFeatures();
                },
            },
        });

        await tenant.book(SIGNING);

        assert.deepEqual(read, [0]);
        assert.ok(tenant.locks.events.length > 0, 'premise: the booking took the lock');
    });
});

// @requirement SC-BUN-099 — An add-on that needs a feature nothing brings is refused as its preview says
describe('undoing the cancellation of an add-on that needs a feature it does not bring', () => {
    /** Signing and DMS booked, Signing cancelled for the end of the month. */
    async function aTenantLeavingSigning(t, dmsEnds = null) {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.dms, SIGNING] });
        await tenant.endsAddOn(SIGNING);
        assert.deepEqual(cancellationOf(bookingOf(tenant, SIGNING)), [CHANGE, DECEMBER]);
        if (dmsEnds) {
            Object.assign(bookingOf(tenant, ADD_ONS.dms), {
                canceledAt: CHANGE,
                canceledEffectiveAt: dmsEnds,
            });
        }
        return tenant;
    }

    test('what brought it has ended: refused, and the cancellation stands', async (t) => {
        const tenant = await aTenantLeavingSigning(t, CHANGE);

        await assert.rejects(tenant.undoesTheEndOf(SIGNING), refusedFor('DMS'));

        assert.deepEqual(cancellationOf(bookingOf(tenant, SIGNING)), [CHANGE, DECEMBER]);
    });

    test('what brought it ends between the decision and the lock: refused, and the cancellation stands', async (t) => {
        const tenant = await aTenantLeavingSigning(t);
        tenant.beforeABookingLocks(() =>
            Object.assign(bookingOf(tenant, ADD_ONS.dms), {
                canceledAt: CHANGE,
                canceledEffectiveAt: CHANGE,
            }),
        );

        await assert.rejects(tenant.undoesTheEndOf(SIGNING), refusedFor('DMS'));

        assert.deepEqual(cancellationOf(bookingOf(tenant, SIGNING)), [CHANGE, DECEMBER]);
    });

    for (const [where, dmsEnds] of [
        ['runs on', null],
        ['is cancelled for later', DECEMBER],
    ]) {
        test(`what brings it ${where}: undone`, async (t) => {
            const tenant = await aTenantLeavingSigning(t, dmsEnds);

            await tenant.undoesTheEndOf(SIGNING);

            assert.deepEqual(cancellationOf(bookingOf(tenant, SIGNING)), [null, null]);
        });
    }
});

// @requirement SC-BUN-099 — An add-on that needs a feature nothing brings is refused as its preview says
describe('the booking service, as its module composes it', () => {
    const composed = async (extraProviders) => {
        const app = await Test.createTestingModule({
            imports: [
                SubscriptionBundleModule.forRoot({
                    subscriptionBundleRepository: { useValue: {} },
                    bundleRepository: { useValue: {} },
                    extraProviders,
                }),
            ],
        }).compile();
        return [...(await app.get(SubscriptionBundlesService).featureRequires())];
    };

    test('reads what each feature needs from the catalogue bound', async () => {
        const catalogue = {
            provide: CATALOG_ENTRY_REPOSITORY_TOKEN,
            useValue: catalogueWhere(SIGNING_NEEDS_DMS),
        };

        assert.deepEqual(await composed([catalogue]), [['SIGN', ['DMS']]]);
    });

    test('holds no feature to need another where none is bound', async () => {
        assert.deepEqual(await composed([]), []);
    });
});
