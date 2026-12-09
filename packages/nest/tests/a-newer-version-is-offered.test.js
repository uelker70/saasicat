// @requirement SC-SUB-040 — A newer version is offered, leaving a retirement's replacement to the early switch

// A subscription keeps the version it is bound to; a version published since
// is an offer. What the service answers: the two versions side by side, the
// kind of offer judged against the version bound, and when a switch taken now
// would take effect — and nothing where the subscription could not take it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { Test } from '@nestjs/testing';

import {
    TenantAdminGuard,
    TenantBillingController,
    VersionOfferService,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { FakeSubscriberRepository } from '../dist/testing/index.js';
import { GUARDS, bootable } from './helpers/operator-routes.js';
import {
    BOUND,
    NOW,
    PERIOD_END,
    V2,
    repositoryWith,
    subscription,
    version,
} from './helpers/version-offers.js';

/**
 * The service over one subscription, a bound row and a live row; `told` are
 * the retirements of the version bound the subscription was told of.
 */
function serviceFor({
    sub = subscription(),
    rows = [BOUND],
    live = V2({ quotas: { users: 5, vehicles: 150 } }),
    plans,
    blocked = null,
    told = [],
    settings,
} = {}) {
    return new VersionOfferService(
        { findForTenant: async (tenantId) => (tenantId === 't1' ? sub : null) },
        plans ?? repositoryWith(rows, live),
        blocked,
        { toldRetirementsOf: async () => told },
        settings,
    );
}

const offerOf = (options) => serviceFor(options).offerFor('t1', NOW);

describe('an offer', () => {
    test('shows both versions side by side, prices as numbers per rhythm', async () => {
        const offer = await offerOf();

        assert.equal(offer.plan, 'STANDARD');
        assert.deepEqual(offer.bound, {
            planVersionId: 'pv-1',
            version: 1,
            features: ['DASHBOARD', 'EXPORT'],
            quotas: { users: 5, vehicles: 100 },
            monthlyNet: 49,
            yearlyNet: 490,
            validUntil: null,
            endsAt: null,
        });
        assert.equal(offer.offered.planVersionId, 'pv-2');
        assert.deepEqual(offer.offered.quotas, { users: 5, vehicles: 150 });
        assert.deepEqual(
            offer.changes.map((change) => change.field),
            ['quotas.vehicles'],
        );
    });

    test('that improves takes effect at once', async () => {
        const offer = await offerOf();
        assert.equal(offer.class, 'improvement');
        assert.equal(offer.takesEffectAt, NOW.toISOString());
    });

    test('that costs more for more takes effect at once', async () => {
        const offer = await offerOf({
            live: V2({ monthlyNet: '59.00', quotas: { users: 8, vehicles: 200 } }),
        });
        assert.equal(offer.class, 'more-for-more');
        assert.equal(offer.takesEffectAt, NOW.toISOString());
    });

    test('that takes something away takes effect at the end of the running term', async () => {
        const offer = await offerOf({ live: V2({ features: ['DASHBOARD'], monthlyNet: '39.00' }) });
        assert.equal(offer.class, 'takes-something-away');
        assert.equal(offer.takesEffectAt, PERIOD_END.toISOString());
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the days around when it takes effect, in the installation’s zone', async () => {
        const takesAway = { live: V2({ features: ['DASHBOARD'], monthlyNet: '39.00' }) };
        // The term ends at midnight UTC before 1 January: still 1 January in
        // Berlin, so nothing ends there on 31 December.
        const inBerlin = await offerOf({ ...takesAway, settings: { timeZone: 'Europe/Berlin' } });
        const named = await offerOf({ ...takesAway, settings: {} });

        assert.deepEqual(inBerlin.takesEffectDays, { until: '2027-01-01', from: '2027-01-01' });
        assert.deepEqual(named.takesEffectDays, { until: '2026-12-31', from: '2027-01-01' });
    });

    test('that takes something away waits for a minimum term that outlasts the period', async () => {
        const committed = new Date('2027-10-01T00:00:00.000Z');
        const offer = await offerOf({
            sub: subscription({ minimumTermUntil: committed }),
            live: V2({ quotas: { users: 4, vehicles: 100 } }),
        });
        assert.equal(offer.takesEffectAt, committed.toISOString());
    });

    test('that takes something away from a trial waits for its end', async () => {
        const trialEnd = new Date('2026-10-29T00:00:00.000Z');
        const offer = await offerOf({
            sub: subscription({ status: 'TRIAL', trialEndsAt: trialEnd }),
            live: V2({ quotas: { users: 4, vehicles: 100 } }),
        });
        assert.equal(offer.takesEffectAt, trialEnd.toISOString());
    });

    test('is made to a subscription whose cancellation has not landed yet', async () => {
        const offer = await offerOf({
            sub: subscription({ canceledAt: NOW, canceledEffectiveAt: PERIOD_END }),
        });
        assert.equal(offer.class, 'improvement');
    });
});

describe('the version offered is the one a booking made now would bind', () => {
    const V3 = version({ id: 'pv-3', version: 3, quotas: { users: 12, vehicles: 100 } });

    /** A repository that reads validity windows: V2 is on sale now, V3 is published for later. */
    function windowed(onSale) {
        const asked = [];
        return {
            asked,
            findVersionById: async (id) => [BOUND, V3].find((row) => row.id === id) ?? null,
            findLatestLivePlanVersion: async () => V3,
            findActivePlanVersion: async (planKey, asOf) => {
                asked.push([planKey, asOf]);
                return onSale;
            },
        };
    }

    // @requirement SC-PLAN-030 — The catalogue, every price and every plan booking name the same version at once
    test('by its validity window, not the newest published', async () => {
        const plans = windowed(V2({ quotas: { users: 5, vehicles: 150 } }));
        const offer = await offerOf({ plans });
        assert.equal(offer.offered.planVersionId, 'pv-2');
        assert.deepEqual(plans.asked, [['STANDARD', NOW]]);
    });

    test('and nothing where the window finds nothing on sale', async () => {
        assert.equal(await offerOf({ plans: windowed(null) }), null);
    });

    test('and nothing where the subscription is bound to a newer one than that', async () => {
        const sub = subscription({ planVersion: { id: 'pv-3', planId: 'STANDARD', version: 3 } });
        const plans = windowed(V2({ quotas: { users: 5, vehicles: 150 } }));
        assert.equal(await offerOf({ sub, plans }), null);
    });
});

describe('no offer', () => {
    test('while the subscription is on the newest version', async () => {
        assert.equal(await offerOf({ live: BOUND }), null);
    });

    test('where the newer version changes nothing compared', async () => {
        assert.equal(await offerOf({ live: V2() }), null);
    });

    test('for a version that does not take bookings yet', async () => {
        const live = V2({
            quotas: { users: 9, vehicles: 100 },
            validFrom: '2026-11-01T00:00:00.000Z',
        });
        assert.equal(await offerOf({ live }), null);
    });

    test('for a version that has ended', async () => {
        const live = V2({ quotas: { users: 9, vehicles: 100 }, endsAt: NOW.toISOString() });
        assert.equal(await offerOf({ live }), null);
    });

    test("for a version not sold in the subscription's rhythm", async () => {
        const live = V2({ quotas: { users: 9, vehicles: 100 }, monthlyNet: null });
        assert.equal(await offerOf({ live }), null);
    });

    test('for a version not marketed', async () => {
        const live = V2({ quotas: { users: 9, vehicles: 100 }, marketed: false });
        assert.equal(await offerOf({ live }), null);
    });

    // What the subscriber will have is not known until an outstanding decision
    // lands, and the offer is judged against that.
    test('while a change to another plan is scheduled', async () => {
        const sub = subscription({ pendingPlan: 'BASIC', pendingEffectiveAt: PERIOD_END });
        assert.equal(await offerOf({ sub }), null);
    });

    test('while a change of rhythm is scheduled', async () => {
        const sub = subscription({
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: PERIOD_END,
        });
        assert.equal(await offerOf({ sub }), null);
    });

    test('once the cancellation has landed', async () => {
        const ended = new Date('2026-10-01T00:00:00.000Z');
        const sub = subscription({
            status: 'CANCELED',
            canceledAt: ended,
            canceledEffectiveAt: ended,
        });
        assert.equal(await offerOf({ sub }), null);
    });

    test('on a plan kept for a special contract, either way round', async () => {
        const locked = { asSource: ['STANDARD'], asTarget: [] };
        const unsold = { asSource: [], asTarget: ['STANDARD'] };
        assert.equal(await offerOf({ blocked: locked }), null);
        assert.equal(await offerOf({ blocked: unsold }), null);
    });

    test('where the version bound cannot be read as a version of the plan', async () => {
        assert.equal(await offerOf({ rows: [] }), null);
        assert.equal(await offerOf({ rows: [version({ planId: 'OTHER' })] }), null);
    });

    test('where the version on sale read is of another plan', async () => {
        const onSale = V2({ planId: 'OTHER', quotas: { users: 9, vehicles: 100 } });
        const plans = {
            findVersionById: async () => BOUND,
            findActivePlanVersion: async () => onSale,
        };
        assert.equal(await offerOf({ plans }), null);
    });

    test('without a repository that reads versions', async () => {
        const service = new VersionOfferService(
            { findForTenant: async () => subscription() },
            null,
            null,
        );
        assert.equal(await service.offerFor('t1', NOW), null);
    });

    test('where the subscription is bound to no version', async () => {
        assert.equal(await offerOf({ sub: subscription({ planVersion: null }) }), null);
    });
});

test('a tenant without a subscription is told so', async () => {
    await assert.rejects(
        () => serviceFor().offerFor('t-unknown', NOW),
        (error) => error.response?.code === 'SUBSCRIPTION_NOT_FOUND',
    );
});

/** `fixture`, answering `reads` itself and every other method as the fixture does. */
const withReads = (fixture, reads) =>
    new Proxy(reads, { get: (target, key) => (key in target ? target[key] : fixture[key]) });

describe('GET billing/version-offer', () => {
    /** The controller as `SaaSiCatModule.forRoot` composes it, over one subscription of tenant t1. */
    async function mountedController() {
        const options = bootable();
        const { catalog } = options.persistence;
        // The reads the offer makes; every other method is the fixture's,
        // which the catalogue's services check for when they are constructed.
        const onSale = V2({ quotas: { users: 9, vehicles: 100 } });
        const reads = {
            ...repositoryWith([BOUND], onSale),
            findActivePlanVersion: async () => onSale,
        };
        const planRepository = new Proxy(reads, {
            get: (target, key) => (key in target ? target[key] : catalog.planRepository[key]),
        });
        // Taking an offer now is weighed against the contract in force and the
        // add-ons running: there is neither.
        const { entitlement } = options.persistence;
        const persistence = {
            ...options.persistence,
            catalog: { ...catalog, planRepository },
            entitlement: {
                ...entitlement,
                subscriptionContractRepository: withReads(
                    entitlement.subscriptionContractRepository,
                    {
                        findActiveByTenantId: async () => null,
                    },
                ),
                subscriptionBundleRepository: withReads(entitlement.subscriptionBundleRepository, {
                    listActiveBySubscription: async () => [],
                }),
            },
        };
        const tenantBilling = {
            ...options.tenantBilling,
            contractFreeze: {
                ...options.tenantBilling.contractFreeze,
                subscriptionContractRepository:
                    persistence.entitlement.subscriptionContractRepository,
                // The offer states the tax of the tenant's subscriber, so the
                // store it is read from answers: here, with none.
                subscriberRepository: new FakeSubscriberRepository(),
            },
            subscriptionUsagePort: {
                findForTenant: async (tenantId) => (tenantId === 't1' ? subscription() : null),
            },
        };
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot({ ...options, persistence, tenantBilling })],
        }).compile();
        return moduleRef.get(TenantBillingController, { strict: false });
    }

    test("reads the offer of the caller's own tenant, whatever the request names", async () => {
        const controller = await mountedController();
        const { offer } = await controller.getVersionOffer({
            user: { tenantId: 't1' },
            query: { tenantId: 't2' },
            params: { tenantId: 't2' },
            headers: { 'x-tenant-id': 't2' },
        });
        assert.equal(offer.offered.planVersionId, 'pv-2');
        assert.equal(offer.class, 'improvement');
    });

    test('refuses a request that carries no tenant', async () => {
        const controller = await mountedController();
        await assert.rejects(
            () => controller.getVersionOffer({ query: { tenantId: 't1' } }),
            (error) => error.response?.code === 'TENANT_CONTEXT_MISSING',
        );
    });

    test('is open to every user of the tenant, not only its administrator', () => {
        const handler = TenantBillingController.prototype.getVersionOffer;
        const guards = Reflect.getMetadata(GUARDS, handler) ?? [];
        assert.ok(!guards.includes(TenantAdminGuard));
    });
});

describe('beside a retirement told for the version bound', () => {
    /** The subscription told of a retirement of v1 onto `planVersionId`, and `live` on sale. */
    const toldOnto = (planVersionId, live, sub = {}) =>
        offerOf({
            sub: subscription({ id: 'sub-t1', ...sub }),
            told: [{ retired: { planVersionId: BOUND.id }, replacement: { planVersionId } }],
            ...(live ? { live } : {}),
        });

    test('the replacement is left to the early switch', async () => {
        assert.equal(await toldOnto('pv-2'), null);
    });

    test('nothing that takes something away is offered', async () => {
        const offer = await toldOnto(
            'pv-replacement',
            V2({ features: ['DASHBOARD'], monthlyNet: '39.00' }),
        );

        assert.equal(offer, null);
    });

    test('a newer version that applies at once stands beside the notice', async () => {
        const offer = await toldOnto('pv-replacement');

        assert.deepEqual([offer?.class, offer?.offered.planVersionId], ['improvement', 'pv-2']);
    });

    test('in a trial, the replacement waits for the trial to end, as the early switch does', async () => {
        const offer = await toldOnto('pv-2', undefined, {
            status: 'TRIAL',
            trialEndsAt: new Date('2026-11-01T00:00:00.000Z'),
        });

        assert.equal(offer, null);
    });

    test('a subscription cancelled to end before the date is left to the early switch too, which stays open to it', async () => {
        const offer = await toldOnto('pv-2', undefined, {
            canceledAt: new Date('2026-10-10T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
        });

        assert.equal(offer, null);
    });
});
