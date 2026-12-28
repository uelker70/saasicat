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

import {
    SubscriptionBundleModule,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
} from '../dist/billing/index.js';
import { CATALOG_ENTRY_REPOSITORY_TOKEN } from '../dist/catalog/index.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../dist/entitlement/index.js';
import { CHANGE, DECEMBER, NOVEMBER, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { ADD_ONS, cancellationOf } from './helpers/covered-add-ons.js';
import {
    NAMES_AS_WRITTEN,
    catalogueWhere,
    discoveryWhere,
    namesWhere,
} from './helpers/features-of-the-code.js';

Logger.overrideLogger(false);

const SIGNING_NEEDS_DMS = { SIGN: ['DMS'] };

/** DMS withdrawn by the operator from the start of November on, and not lifted. */
const DMS_WITHDRAWN = {
    id: 'w-1',
    featureKey: 'DMS',
    reason: 'The archive provider stopped its service.',
    effectiveFrom: NOVEMBER,
    liftedFrom: null,
    reductions: [],
    announcedAt: NOVEMBER,
    announcedBy: 'operator:1',
    liftedAt: null,
    liftedBy: null,
    toldAt: NOVEMBER,
};

/** What a booking of an add-on that needs `features`, held by nothing, is refused with. */
const lacking = (features) => ({
    code: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
    message: `This add-on needs features that neither your plan nor your other add-ons include: ${features}.`,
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

// @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
describe('booking an add-on that needs a feature it does not bring', () => {
    for (const [when, { addOn = SIGNING, features, ...of }] of [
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
        [
            'another feature was agreed for the tenant',
            { subscription: { customLimits: { features: ['CALENDAR'] } }, features: 'DMS' },
        ],
        [
            'only the plan granted for its trial brings it',
            {
                subscription: {
                    status: 'TRIAL',
                    trialEndsAt: DECEMBER,
                    trialEntitlementPlan: 'BUSINESS',
                },
                features: 'DMS',
            },
        ],
        [
            'what replaced its own feature needs it',
            {
                needs: { ESIGN: ['DMS'] },
                discovery: discoveryWhere({ ESIGN: 'SIGN' }),
                features: 'DMS',
            },
        ],
        [
            'the plan names it, and it has no code yet',
            { needs: { SIGN: ['EXPORT'] }, plannedOnly: ['EXPORT'], features: 'EXPORT' },
        ],
        [
            'it was agreed for the tenant, and has no code yet',
            {
                subscription: { customLimits: { features: ['DMS'] } },
                plannedOnly: ['DMS'],
                features: 'DMS',
            },
        ],
        [
            'it names it itself, and it has no code yet',
            {
                addOn: ADD_ONS.archive,
                needs: { ARCHIVE_EXPORT: ['DMS'] },
                plannedOnly: ['DMS'],
                features: 'DMS',
            },
        ],
        [
            'it needs one by its old name, nothing brings what replaced it, and that is named',
            { discovery: discoveryWhere({ SCAN: 'DMS' }), features: 'SCAN' },
        ],
        [
            'its own feature needs it, and what is to replace that has no code yet',
            {
                discovery: discoveryWhere({ ESIGN: 'SIGN' }),
                plannedOnly: ['ESIGN'],
                features: 'DMS',
            },
        ],
        [
            'one of the two that are to replace the one it needs has no code yet, and the plan brings the other',
            {
                discovery: discoveryWhere({ EXPORT: 'DMS', SCAN: 'DMS' }),
                plannedOnly: ['SCAN'],
                features: 'DMS',
            },
        ],
        [
            'its own feature needs it, and one of the two that are to replace that has no code yet',
            {
                discovery: discoveryWhere({ ESIGN: 'SIGN', SEAL: 'SIGN' }),
                plannedOnly: ['SEAL'],
                features: 'DMS',
            },
        ],
        [
            'two replaced the one it needs, and only the other is in the plan',
            { discovery: discoveryWhere({ EXPORT: 'DMS', SCAN: 'DMS' }), features: 'SCAN' },
        ],
    ]) {
        test(`${when}: refused as its preview says, and nothing charged`, async (t) => {
            const tenant = await aTenant(t, of);

            const charged = chargedForAddOns(tenant);

            const { blockers } = await tenant.previewOfBooking(addOn);
            assert.deepEqual(blockers, [lacking(features)]);
            await assert.rejects(tenant.book(addOn), refusedFor(features));

            assert.equal(bookingOf(tenant, addOn), undefined);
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
        [
            'the plan brings the feature it replaced',
            { needs: { SIGN: ['SCAN'] }, discovery: discoveryWhere({ SCAN: 'EXPORT' }) },
        ],
        [
            'an add-on running brings the feature it replaced',
            {
                addOns: [ADD_ONS.dms],
                needs: { SIGN: ['SCAN'] },
                discovery: discoveryWhere({ SCAN: 'DMS' }),
            },
        ],
        [
            'it was agreed for the tenant alone',
            { subscription: { customLimits: { features: ['DMS'] } } },
        ],
        [
            'only a feature whose code is gone needed it',
            { discovery: discoveryWhere({ ESIGN: 'SIGN' }) },
        ],
        [
            'the plan brings what replaced the feature it needs',
            { discovery: discoveryWhere({ EXPORT: 'DMS' }) },
        ],
        [
            'the plan brings it, and what is to replace it has no code yet',
            {
                needs: { SIGN: ['EXPORT'] },
                discovery: discoveryWhere({ SCAN: 'EXPORT' }),
                plannedOnly: ['SCAN'],
            },
        ],
        [
            'the plan brings it, and one of the two that replace it has no code yet',
            {
                needs: { SIGN: ['EXPORT'] },
                discovery: discoveryWhere({ ARCHIVE: 'EXPORT', SCAN: 'EXPORT' }),
                plannedOnly: ['SCAN'],
            },
        ],
        [
            'the plan brings what replaced it by way of a name that never had code',
            {
                discovery: discoveryWhere({ SCAN: 'DMS', EXPORT: 'SCAN' }),
                plannedOnly: ['SCAN'],
            },
        ],
        [
            'the plan holds the feature it needs by the same old name',
            { needs: { SIGN: ['EXPORT'] }, discovery: discoveryWhere({ SCAN: 'EXPORT' }) },
        ],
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

    test('booked where the operator has withdrawn it from an add-on that runs, as it comes back', async (t) => {
        const tenant = await aTenant(t, {
            addOns: [ADD_ONS.dms],
            withdrawals: [DMS_WITHDRAWN],
        });
        const { features } = await tenant.platform.entitlements.computeLimits('t1');
        assert.equal(features.has('DMS'), false, 'premise: it is granted to nobody now');

        const { blockers } = await tenant.previewOfBooking(SIGNING);
        await tenant.book(SIGNING);

        assert.deepEqual(blockers, []);
        assert.deepEqual(chargedFor(tenant, SIGNING), [6]);
    });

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

// @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
describe('undoing the cancellation of an add-on that needs a feature it does not bring', () => {
    /** Signing and DMS booked, Signing cancelled for the end of the month. */
    async function aTenantLeavingSigning(t, dmsEnds = null, of = {}) {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.dms, SIGNING], ...of });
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

    test('what brought it has ended, and it was agreed for the tenant alone: undone', async (t) => {
        const tenant = await aTenantLeavingSigning(t, CHANGE, {
            subscription: { customLimits: { features: ['DMS'] } },
        });

        await tenant.undoesTheEndOf(SIGNING);

        assert.deepEqual(cancellationOf(bookingOf(tenant, SIGNING)), [null, null]);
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

// @requirement SC-BUN-101 — An add-on needing a feature the tenant is not granted is refused as previewed
describe('the booking and its preview, as their module composes them', () => {
    const CATALOGUE = {
        provide: CATALOG_ENTRY_REPOSITORY_TOKEN,
        useValue: catalogueWhere(SIGNING_NEEDS_DMS),
    };
    /** The tenant t1 alone was agreed DMS. */
    const GRANTS = {
        provide: ENTITLEMENT_SERVICE_TOKEN,
        useValue: {
            ...NAMES_AS_WRITTEN,
            grantsBesideThePlanOf: async (tenantId) => ({
                agreed: tenantId === 't1' ? ['DMS'] : [],
                asGranted: (features) => features,
                namesOfToday: (key) => [key],
            }),
        },
    };

    /** The codes the preview for `tenantId` and the booking refuse Signing with, beside a plan of `planFeatures`. */
    async function refusals(extraProviders, tenantId = 't1', planFeatures = []) {
        const app = await Test.createTestingModule({
            imports: [
                SubscriptionBundleModule.forRoot({
                    subscriptionBundleRepository: {
                        listBySubscription: async () => [],
                        listActiveBySubscription: async () => [],
                        add: async (booked) => booked,
                    },
                    bundleRepository: {
                        findVersionById: async () => SIGNING,
                        findById: async () => ({ deletedAt: null }),
                    },
                    extraProviders,
                }),
            ],
        }).compile();
        const beside = {
            subscriptionId: 'sub-1',
            currentPlanKey: 'STANDARD',
            planFeatures,
            parentEndsAt: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        };
        const { blockers } = await app.get(SubscriptionBundlePreviewService).previewAdd(
            {
                ...beside,
                tenantId,
                billingCycle: 'MONTHLY',
                status: 'ACTIVE',
                startedAt: CHANGE,
                currentPeriodStart: CHANGE,
                currentPeriodEnd: DECEMBER,
            },
            { bundleVersionId: SIGNING.id },
            CHANGE,
        );
        const service = app.get(SubscriptionBundlesService);
        const booking = service.addBundleToSubscription({
            ...beside,
            bundleVersionId: SIGNING.id,
            planCycle: 'MONTHLY',
            planPeriodStart: CHANGE,
            planPeriodEnd: DECEMBER,
            startedAt: CHANGE,
            featureNeeds: await service.featureNeedsOf(tenantId),
        });
        const refused = await booking.then(
            () => [],
            (error) => [error.getResponse?.().code ?? error],
        );
        return { preview: blockers.map(({ code }) => code), booking: refused };
    }

    const REFUSED = ['BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED'];

    test('ask the catalogue bound what each feature needs', async () => {
        assert.deepEqual(await refusals([CATALOGUE]), { preview: REFUSED, booking: REFUSED });
    });

    test('ask what was agreed for the tenant that books, and for no other', async () => {
        const providers = [CATALOGUE, GRANTS];

        assert.deepEqual(await refusals(providers), { preview: [], booking: [] });
        assert.deepEqual(await refusals(providers, 't2'), { preview: REFUSED, booking: REFUSED });
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('ask the entitlements what the features go by today', async () => {
        const [signing] = SIGNING.features;
        const names = {
            provide: ENTITLEMENT_SERVICE_TOKEN,
            useValue: { ...GRANTS.useValue, ...namesWhere({ [signing]: 'OLD_SIGNING' }) },
        };
        const covered = ['BUNDLE_ALREADY_COVERED'];

        assert.deepEqual(await refusals([names], 't1', ['OLD_SIGNING']), {
            preview: covered,
            booking: covered,
        });
        assert.deepEqual(await refusals([GRANTS], 't1', ['OLD_SIGNING']), {
            preview: [],
            booking: [],
        });
    });

    test('hold no feature to need another where no catalogue is bound', async () => {
        assert.deepEqual(await refusals([]), { preview: [], booking: [] });
    });
});
