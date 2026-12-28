// A checkout offer is the way a new tenant signs up, an application's own
// sign-up included: priced when it is made and changed, priced again when it
// is concluded. An add-on in it every feature of which the tenant would hold
// anyway — through the plan version the offer binds, through the offer's other
// add-ons, or, when it is concluded, through an add-on the tenant already has
// running — would be paid for twice. It is refused at each of those steps, with
// the code a booking gives, rather than as prices that changed.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriberService } from '../dist/subscriber/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';

import {
    BUNDLE_VERSION,
    CATALOG,
    PLAN_VERSION,
    buildOfferService,
    fakeBundleRepo,
    fakeOfferRepo,
    fakePlanRepo,
} from './helpers/checkout-catalogue.js';
import { fakeContractRepo, fakeSubscriberRepo } from './helpers/conclusion.js';
import { discoveryWhere } from './helpers/features-of-the-code.js';

const OPTIONS = { tenantId: 'tenant-meier', effectiveFrom: new Date('2026-10-01T00:00:00.000Z') };

/** An add-on of `features`, priced like the catalogue's one. */
const addOn = (id, label, features) => ({
    ...BUNDLE_VERSION,
    id,
    bundleId: `b-${id}`,
    bundleKey: id.toUpperCase(),
    label,
    features,
});

/** What the plan version on sale holds: the dashboard. */
const DASHBOARD = addOn('bv-dashboard', 'Dashboard Plus', ['DASHBOARD']);
/** The finance export, and the dashboard again. */
const FINANCE = addOn('bv-finance', 'Finance', ['FINANCE_EXPORT', 'DASHBOARD']);
/** The finance export alone, twice over, under two names. */
const EXPORT_A = addOn('bv-aaa-export', 'Export A', ['FINANCE_EXPORT']);
const EXPORT_Z = addOn('bv-zzz-export', 'Export Z', ['FINANCE_EXPORT']);
/** Reports: nothing else holds them. */
const REPORTS = addOn('bv-reports', 'Reports', ['REPORTS']);
/** The dashboard and reports. */
const DASH_REPORTS = addOn('bv-dash-reports', 'Dashboard Reports', ['DASHBOARD', 'REPORTS']);

const ADD_ONS = [DASHBOARD, FINANCE, EXPORT_A, EXPORT_Z, REPORTS, DASH_REPORTS];

/** The add-on as refused for being covered by `coveredBy`. */
const covered = (bundleName, coveredBy) => ({
    code: 'BUNDLE_ALREADY_COVERED',
    message:
        `Every feature of ${bundleName} is already included in ${coveredBy}. ` +
        'Booking it would mean paying for them twice.',
    params: { bundleName, coveredBy },
});

/** The response of a refusal, or a failure where nothing was refused. */
const refusalOf = (attempt) =>
    attempt.then(
        () => assert.fail('it was not refused'),
        (error) => {
            assert.equal(error.getStatus?.(), 422, String(error));
            return error.getResponse();
        },
    );

/**
 * An offer service over the add-ons above that can conclude for Meier, whose
 * subscription has the add-ons `running` booked (each `{ id, ended }` or an id).
 * `parts` are handed on to `buildOfferService`.
 */
function offers({ running = [], plans = fakePlanRepo(), ...parts } = {}) {
    const bookings = running.map((entry) => (typeof entry === 'string' ? { id: entry } : entry));
    const contractRepo = fakeContractRepo();
    const subscribers = new SubscriberService(fakeSubscriberRepo(['tenant-meier']), CATALOG);
    const built = buildOfferService({
        bundles: fakeBundleRepo(ADD_ONS),
        plans,
        contracts: new SubscriptionContractService(contractRepo, subscribers),
        transactions: { run: (fn) => fn({ id: 'tx-1' }) },
        subscribers,
        subscriptionUsage: {
            findForTenant: async (tenantId) =>
                tenantId === 'tenant-meier' ? { id: 'sub-meier' } : null,
        },
        bookings: {
            listActiveBySubscription: async (subscriptionId, asOf) =>
                subscriptionId === 'sub-meier'
                    ? bookings
                          .filter((booking) => !(booking.ended && asOf))
                          .map((booking, index) => ({
                              id: `sb-${index + 1}`,
                              subscriptionId,
                              bundleVersionId: booking.id,
                          }))
                    : [],
        },
        ...parts,
    });
    const create = (bundleVersionIds) =>
        built.service.create({ planKey: 'STANDARD', billingCycle: 'monthly', bundleVersionIds });
    return { ...built, contractRepo, create };
}

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an offer is not made with an add-on it already holds', () => {
    test('where the plan version it binds holds it, naming the plan, and nothing is stored', async () => {
        const { create, repo } = offers();
        assert.deepEqual(
            await refusalOf(create([DASHBOARD.id])),
            covered('Dashboard Plus', 'Standard'),
        );
        assert.equal(repo.rows.size, 0);
    });

    test('nor priced for a preview', async () => {
        const { pricing } = offers();
        const refusal = await refusalOf(
            pricing.price({
                planKey: 'STANDARD',
                billingCycle: 'monthly',
                bundleVersionIds: [REPORTS.id, DASHBOARD.id],
                promoCode: null,
                locale: 'de',
            }),
        );
        assert.deepEqual(refusal, covered('Dashboard Plus', 'Standard'));
    });

    test('where another add-on of the offer holds it, the one the browser leaves out — in either order', async () => {
        for (const chosen of [
            [EXPORT_A.id, EXPORT_Z.id],
            [EXPORT_Z.id, EXPORT_A.id],
        ]) {
            const { create } = offers();
            assert.deepEqual(
                await refusalOf(create(chosen)),
                covered('Export A', 'Export Z'),
                `chosen as ${chosen}`,
            );
        }
    });

    test('where the plan and another add-on of the offer hold it together, naming both', async () => {
        const { create } = offers();
        assert.deepEqual(
            await refusalOf(create([REPORTS.id, DASH_REPORTS.id])),
            covered('Dashboard Reports', 'Standard, Reports'),
        );
    });

    test('but is made where an add-on overlaps in part', async () => {
        const { create } = offers();
        const offer = await create([FINANCE.id]);
        assert.deepEqual(offer.bundleVersionIds, [FINANCE.id]);
    });

    test('and one without add-ons as before', async () => {
        const { create } = offers();
        const offer = await create([]);
        assert.deepEqual(offer.bundleVersionIds, []);
        assert.equal(offer.priceBreakdown.regularNet, 49);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an offer is not changed to hold an add-on it already holds', () => {
    test('and stays as it was', async () => {
        const { create, service } = offers();
        const offer = await create([REPORTS.id]);

        assert.deepEqual(
            await refusalOf(
                service.update(offer.id, { bundleVersionIds: [REPORTS.id, DASHBOARD.id] }),
            ),
            covered('Dashboard Plus', 'Standard'),
        );
        assert.deepEqual((await service.getById(offer.id)).bundleVersionIds, [REPORTS.id]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an offer is not concluded with an add-on the tenant already holds', () => {
    test('where an add-on the tenant has running holds it, naming that add-on, and the offer stays open', async () => {
        const { create, service, contractRepo } = offers({ running: [EXPORT_Z.id] });
        const offer = await create([EXPORT_A.id]);

        assert.deepEqual(
            await refusalOf(service.conclude(offer.id, OPTIONS)),
            covered('Export A', 'Export Z'),
        );
        assert.equal((await service.getById(offer.id)).status, 'open');
        assert.deepEqual(contractRepo.rows, []);
    });

    test('but is concluded where the add-on running is the one the offer names', async () => {
        // An application that writes the bookings of its own sign-up has them
        // running when it concludes the offer that names them.
        const { create, service } = offers({ running: [EXPORT_A.id, REPORTS.id] });
        const offer = await create([EXPORT_A.id, REPORTS.id]);

        assert.equal((await service.conclude(offer.id, OPTIONS)).offer.status, 'consumed');
    });

    test('and where the add-on running overlaps it in part', async () => {
        const { create, service } = offers({ running: [DASHBOARD.id] });
        const offer = await create([FINANCE.id]);

        assert.equal((await service.conclude(offer.id, OPTIONS)).offer.status, 'consumed');
    });

    test('and where the add-on that held it has ended', async () => {
        const { create, service } = offers({ running: [{ id: EXPORT_Z.id, ended: true }] });
        const offer = await create([EXPORT_A.id]);

        assert.equal((await service.conclude(offer.id, OPTIONS)).offer.status, 'consumed');
    });

    test('where it was priced before such an add-on was refused: with that refusal, not as prices that changed', async () => {
        // The store holds offers priced before the rule. Here the version the
        // offer froze holds the dashboard the add-on brings, and nothing else
        // about the offer moved, so its amounts still match.
        const plans = fakePlanRepo();
        const frozen = { ...PLAN_VERSION, features: ['DASHBOARD', 'REPORTS'] };
        const { create, service } = offers({
            plans: { ...plans, findVersionById: async (id) => (id === frozen.id ? frozen : null) },
        });
        const offer = await create([REPORTS.id]);

        assert.deepEqual(
            await refusalOf(service.conclude(offer.id, OPTIONS)),
            covered('Reports', 'Standard'),
        );
        assert.deepEqual(
            await refusalOf(service.consume(offer.id)),
            covered('Reports', 'Standard'),
        );
        assert.equal((await service.getById(offer.id)).status, 'open');
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('where it was made before the feature it brings was renamed: 64.00 offered, and nothing written', async () => {
        const DMS = { ...addOn('bv-dms', 'DMS', ['NEW']), monthlyNet: '15.00' };
        const repo = fakeOfferRepo();
        const world = {
            repo,
            plans: fakePlanRepo({ versions: [{ ...PLAN_VERSION, features: ['OLD'] }] }),
            bundles: fakeBundleRepo([DMS]),
        };
        const offer = await offers(world).create([DMS.id]);
        assert.equal(offer.priceBreakdown.regularNet, 64);
        const renamed = offers({ ...world, discovery: discoveryWhere({ NEW: 'OLD' }) });

        assert.deepEqual(
            await refusalOf(renamed.service.conclude(offer.id, OPTIONS)),
            covered('DMS', 'Standard'),
        );
        assert.equal((await renamed.service.getById(offer.id)).status, 'open');
        assert.deepEqual(renamed.contractRepo.rows, []);
        const before = offers(world);
        assert.equal(
            (await before.service.conclude(offer.id, OPTIONS)).offer.status,
            'consumed',
            'premise: nothing else refuses it',
        );
    });
});
