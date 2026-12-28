import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    BUNDLE_VERSION,
    PLAN_VERSION,
    buildOfferService,
    fakeBundleRepo,
    fakePlanRepo,
} from './helpers/checkout-catalogue.js';
import { givenPlanCatalogSource } from '../dist/billing/index.js';
import {
    catalogueWhere,
    discoveryWhere,
    planCatalogWhere,
} from './helpers/features-of-the-code.js';

// CheckoutOfferService — package snapshot website → onboarding → billing,
// against an in-memory store and the small catalogue in the helper.

// @requirement SC-MKT-013 — What a customer selected is frozen into an offer before it becomes a contract
// @requirement SC-MKT-014 — An offer that has expired or been used cannot become a contract
// @requirement SC-MKT-017 — One offer yields at most one contract, and only once its prices are frozen
describe('CheckoutOfferService', () => {
    const select = (extra = {}) => ({ planKey: 'STANDARD', billingCycle: 'monthly', ...extra });

    test('create creates an open offer with a frozen plan line', async () => {
        const { service } = buildOfferService();
        const offer = await service.create(select());
        assert.equal(offer.status, 'open');
        assert.equal(offer.consumedAt, null);
        assert.equal(offer.planKey, 'STANDARD');
        assert.equal(offer.planVersionId, PLAN_VERSION.id);
        assert.deepEqual(
            offer.lineItems.map((item) => [item.kind, item.sourceVersionId]),
            [['plan', PLAN_VERSION.id]],
        );
    });

    test('update adds an add-on and prices the offer again', async () => {
        const { service } = buildOfferService();
        const offer = await service.create(select());
        const updated = await service.update(offer.id, { bundleVersionIds: [BUNDLE_VERSION.id] });
        assert.deepEqual(updated.bundles, ['FINANCE_PLUS']);
        assert.deepEqual(updated.bundleVersionIds, [BUNDLE_VERSION.id]);
        assert.equal(updated.priceBreakdown.bundlesNet, 12);
        assert.equal(updated.priceBreakdown.regularNet, 61);
    });

    test('every selected bundle version carries its own frozen line', async () => {
        const { service } = buildOfferService();
        const offer = await service.create(select({ bundleVersionIds: [BUNDLE_VERSION.id] }));
        assert.deepEqual(
            offer.lineItems.map((item) => [item.kind, item.sourceKey, item.sourceVersionId]),
            [
                ['plan', 'STANDARD', PLAN_VERSION.id],
                ['bundle', 'FINANCE_PLUS', BUNDLE_VERSION.id],
            ],
        );
    });

    test('a promo code becomes a negative discount line, and removing it removes the line', async () => {
        const { service } = buildOfferService();
        const offer = await service.create(select({ promoCode: 'start10' }));

        const discount = offer.lineItems.find((item) => item.kind === 'discount');
        assert.ok(discount);
        assert.equal(offer.promoCode, 'START10');
        assert.equal(discount.sourceKey, 'START10');
        assert.equal(
            discount.titleSnapshot,
            'Promo-Code START10: 10 % Rabatt für den ersten Monat / Promo code START10: 10% discount for the first month',
        );
        assert.equal(discount.priceNet, -4.9);
        assert.equal(discount.priceGross, -5.83);
        assert.equal(discount.metadata.source, 'promo_code');

        const withoutCode = await service.update(offer.id, { promoCode: null });
        assert.equal(withoutCode.promoCode, null);
        assert.equal(
            withoutCode.lineItems.some((item) => item.kind === 'discount'),
            false,
        );
    });

    test('consume freezes the offer', async () => {
        const { service } = buildOfferService();
        const offer = await service.create(select());
        const consumed = await service.consume(offer.id);
        assert.equal(consumed.status, 'consumed');
        assert.ok(consumed.consumedAt);
    });

    // @requirement SC-MKT-016 — An offer cannot be turned into a contract if part of it is no longer on sale
    test('consume blocks a bundle version that went off sale after the offer was made', async () => {
        const bundle = { ...BUNDLE_VERSION };
        const { service } = buildOfferService({ bundles: fakeBundleRepo([bundle]) });
        const offer = await service.create(select({ bundleVersionIds: [bundle.id] }));
        bundle.supersededAt = '2026-05-01T00:00:00.000Z';

        await assert.rejects(
            () => service.consume(offer.id),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE');
                assert.equal(err.response?.violations[0].reason, 'superseded');
                return true;
            },
        );
    });

    // @requirement SC-BUN-036 — A deleted add-on cannot be booked, whatever its versions' dates say
    test('consume blocks an add-on deleted after the offer was made', async () => {
        const bundles = fakeBundleRepo([BUNDLE_VERSION]);
        const { service } = buildOfferService({ bundles });
        const offer = await service.create(select({ bundleVersionIds: [BUNDLE_VERSION.id] }));
        await bundles.softDelete(BUNDLE_VERSION.bundleId);

        await assert.rejects(
            () => service.consume(offer.id),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE');
                assert.deepEqual(err.response?.violations, [
                    { bundleVersionId: BUNDLE_VERSION.id, reason: 'bundle_deleted' },
                ]);
                return true;
            },
        );
    });

    // @requirement SC-BUN-027 — The same add-on cannot be booked twice on one subscription
    test('consume refuses an offer naming two versions of one add-on, for that reason', async () => {
        const second = { ...BUNDLE_VERSION, id: 'bv-2', version: 2 };
        const { service, repo } = buildOfferService({
            bundles: fakeBundleRepo([BUNDLE_VERSION, second]),
        });
        // Written as a stored row, since pricing refuses to make such an offer.
        const offer = await repo.create({
            planKey: 'STANDARD',
            billingCycle: 'monthly',
            bundleVersionIds: [BUNDLE_VERSION.id, second.id],
        });

        await assert.rejects(
            () => service.consume(offer.id),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE');
                assert.deepEqual(err.response?.violations, [
                    { bundleVersionId: second.id, reason: 'duplicate' },
                ]);
                return true;
            },
        );
    });

    // The refusal carries what was asked of the offer beside its sentence, which
    // says the same whatever that was.
    const ASKED_OF_AN_OFFER = [
        ['changed', (service, id) => service.update(id, { locale: 'en' })],
        ['held', (service, id) => service.holdPromoCode(id, { until: new Date('2099-01-01') })],
        ['consumed', (service, id) => service.consume(id)],
    ];
    const OVER = '2020-01-01T00:00:00.000Z';
    const NO_LONGER_OPEN = [
        [
            'consumed',
            async (service) => {
                const offer = await service.create(select());
                await service.consume(offer.id);
                return offer.id;
            },
            'CHECKOUT_OFFER_ALREADY_CONSUMED',
            (id) => `Offer '${id}' has already been accepted.`,
            {},
        ],
        [
            'past its last day',
            async (service) => (await service.create(select({ validUntil: OVER }))).id,
            'CHECKOUT_OFFER_EXPIRED',
            (id) => `Offer '${id}' has expired.`,
            { validUntil: OVER },
        ],
        [
            'marked expired',
            async (service, repo) => {
                const offer = await service.create(select());
                await repo.update(offer.id, { status: 'expired' });
                return offer.id;
            },
            'CHECKOUT_OFFER_EXPIRED',
            (id) => `Offer '${id}' has expired.`,
            { validUntil: null },
        ],
    ];
    for (const [state, madeSo, code, sentence, beside] of NO_LONGER_OPEN) {
        for (const [action, ask] of ASKED_OF_AN_OFFER) {
            test(`an offer ${state} is refused, asked to be ${action}`, async () => {
                const { service, repo } = buildOfferService();
                const id = await madeSo(service, repo);

                await assert.rejects(ask(service, id), (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.deepEqual(error.getResponse(), {
                        code,
                        message: sentence(id),
                        params: { offerId: id, action, ...beside },
                    });
                    return true;
                });
            });
        }
    }

    test('getById throws for an unknown offer', async () => {
        const { service } = buildOfferService();
        await assert.rejects(() => service.getById('nope'), /not found/);
    });
});

// What the features of the plan and of the selected add-ons need has to be
// brought by them together, as the curated feature entries say it.
// @requirement SC-MKT-039 — An offer whose selection is not granted what it needs is refused
describe('CheckoutOfferService — requires validation (#35 P6)', () => {
    const TURNIERE_BV = {
        ...BUNDLE_VERSION,
        id: 'bv-turniere',
        bundleId: 'b-turniere',
        bundleKey: 'TURNIERE',
        features: ['TOURNAMENT_MANAGEMENT'],
    };
    const RESSOURCEN_BV = {
        ...BUNDLE_VERSION,
        id: 'bv-ressourcen',
        bundleId: 'b-ressourcen',
        bundleKey: 'RESSOURCEN',
        features: ['RESOURCE_MANAGEMENT'],
    };

    function buildService(requiresByFeature) {
        return buildOfferService({
            bundles: fakeBundleRepo([TURNIERE_BV, RESSOURCEN_BV]),
            plans: fakePlanRepo(),
            catalogEntries: requiresByFeature ? catalogueWhere(requiresByFeature) : null,
        }).service;
    }

    const offerData = (bundleVersions) => ({
        planKey: 'STANDARD',
        billingCycle: 'monthly',
        bundleVersionIds: bundleVersions.map((bv) => bv.id),
    });

    test('create throws 422 CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED for uncovered requires', async () => {
        const service = buildService({ TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'] });
        await assert.rejects(
            () => service.create(offerData([TURNIERE_BV])),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
                assert.deepEqual(err.response?.missingRequires, ['RESOURCE_MANAGEMENT']);
                return true;
            },
        );
    });

    test('create accepts when a second bundle covers the requires', async () => {
        const service = buildService({ TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'] });
        const offer = await service.create(offerData([TURNIERE_BV, RESSOURCEN_BV]));
        assert.equal(offer.status, 'open');
    });

    test('create accepts when the plan covers the requires', async () => {
        const service = buildService({ TOURNAMENT_MANAGEMENT: ['DASHBOARD'] });
        const offer = await service.create(offerData([TURNIERE_BV]));
        assert.equal(offer.status, 'open');
    });

    test('update validates the changed bundle selection against requires', async () => {
        const service = buildService({ TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'] });
        const offer = await service.create(offerData([TURNIERE_BV, RESSOURCEN_BV]));
        await assert.rejects(
            () => service.update(offer.id, { bundleVersionIds: [TURNIERE_BV.id] }),
            (err) => {
                assert.equal(err.response?.code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
                return true;
            },
        );
    });

    test('without a CatalogEntryRepository no validation happens (graceful)', async () => {
        const service = buildService(null);
        const offer = await service.create(offerData([TURNIERE_BV]));
        assert.equal(offer.status, 'open');
    });
});

// NEW replaces OLD in the code, unless a case says otherwise. The plan costs 49
// a month; `NEEDS`, the add-on whose feature needs another one, costs 15.
// @requirement SC-MKT-039 — An offer whose selection is not granted what it needs is refused
describe('an offer counts a feature that was replaced as what it is granted as', () => {
    const addOn = (id, ...features) => ({
        ...BUNDLE_VERSION,
        id,
        bundleId: `b-${id}`,
        bundleKey: id,
        features,
        monthlyNet: '15.00',
    });
    const NEEDS = addOn('NEEDS', 'SIGN');
    const BRINGS_OLD = addOn('BRINGS_OLD', 'OLD');

    /** An offer of the plan holding `plan` with `chosen` beside it. */
    async function offerOf({
        plan = [],
        chosen = [NEEDS],
        needs = { SIGN: ['NEW'] },
        replacing = { NEW: 'OLD' },
        discovery = discoveryWhere(replacing),
        planned = [],
    }) {
        const { service } = buildOfferService({
            plans: fakePlanRepo({ versions: [{ ...PLAN_VERSION, features: plan }] }),
            bundles: fakeBundleRepo(chosen),
            catalogEntries: catalogueWhere(needs, planned),
            discovery,
            planCatalogs: givenPlanCatalogSource(planCatalogWhere(planned)),
        });
        return service.create({
            planKey: 'STANDARD',
            billingCycle: 'monthly',
            bundleVersionIds: chosen.map((version) => version.id),
        });
    }

    for (const [what, monthlyNet, selection] of [
        ['the plan holds it by its old name', 64, { plan: ['OLD'] }],
        ['another add-on holds it by its old name', 79, { chosen: [NEEDS, BRINGS_OLD] }],
        [
            'the plan holds the first of a chain of names',
            64,
            { plan: ['A'], needs: { SIGN: ['C'] }, replacing: { B: 'A', C: 'B' } },
        ],
        [
            'the add-on names what it needs by its old name',
            64,
            { plan: ['NEW'], needs: { SIGN: ['OLD'] } },
        ],
        [
            'only the entry of the replaced feature needs another one',
            49,
            { plan: ['OLD'], chosen: [], needs: { OLD: ['X'] } },
        ],
        [
            'the plan holds the old name, and the new one has no code yet',
            64,
            { plan: ['OLD'], needs: { SIGN: ['OLD'] }, planned: ['NEW'] },
        ],
        [
            'nothing says what was replaced, and the plan holds what is needed',
            64,
            { plan: ['NEW'], discovery: null },
        ],
    ]) {
        test(`${what}: offered at ${monthlyNet} a month`, async () => {
            const offer = await offerOf(selection);
            assert.equal(offer.priceBreakdown.effectiveNet, monthlyNet);
        });
    }

    for (const [what, missing, selection] of [
        ['nothing brings it under either name', ['NEW'], {}],
        [
            'the new feature needs another one, and only the old name is held',
            ['X'],
            { plan: ['OLD'], needs: { SIGN: ['NEW'], NEW: ['X'] } },
        ],
        [
            'an add-on holds the old name, and the new feature needs another one',
            ['X'],
            { chosen: [BRINGS_OLD], needs: { NEW: ['X'] } },
        ],
        [
            'the plan alone holds the old name, and the new feature needs another one',
            ['X'],
            { plan: ['OLD'], chosen: [], needs: { NEW: ['X'] } },
        ],
        [
            'the plan names what is needed, and it has no code yet',
            ['P'],
            { plan: ['P'], needs: { SIGN: ['P'] }, planned: ['P'] },
        ],
        [
            'the plan holds the old name, and the new one has no code yet',
            ['NEW'],
            { plan: ['OLD'], planned: ['NEW'] },
        ],
        [
            'nothing says what was replaced, and the plan holds the old name',
            ['NEW'],
            { plan: ['OLD'], discovery: null },
        ],
    ]) {
        test(`${what}: refused, naming it`, async () => {
            await assert.rejects(offerOf(selection), (error) => {
                assert.equal(error.getStatus(), 422);
                const { code, missingRequires } = error.getResponse();
                assert.equal(code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
                assert.deepEqual(missingRequires, missing);
                return true;
            });
        });
    }
});
