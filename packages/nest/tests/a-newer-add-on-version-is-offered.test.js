// A newer version of a booked add-on, offered beside the booking: what kind of
// offer it is, when a switch would take effect, and where none is made.
//
// Every case is t1's monthly booking of Reports v1 (9.90 a month, 99 a year,
// 10 reports) beside a yearly Standard plan, its period ending on 1 November;
// v2 is on sale from 1 October. It is 15 October.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    PlansAheadService,
    buildTenantSubscriptionBundlesController,
} from '../dist/billing/index.js';
import {
    ARCHIVE_VERSIONS,
    archiveSwitching,
    subscriptionOf,
} from './helpers/add-on-retirement-fixtures.js';
import {
    BOOKED,
    EXPORT,
    IMPROVEMENT,
    MORE_FOR_MORE,
    NOW,
    TAKES_AWAY,
    WITH_EXPORT,
    bookedOf,
    bookingIn,
    bookingStore,
    exportBookedOf,
    offerOf,
    offeredVersion,
    offering,
    onAPlanHolding,
    toldOnto,
} from './helpers/add-on-offer-fixtures.js';

const PERIOD_END = '2026-11-01T00:00:00.000Z';

// @requirement SC-BUN-057 — A newer version of a booked add-on is offered beside the booking
describe('an offer beside a booking', () => {
    test('shows both versions side by side, priced beside the plan in each rhythm', async () => {
        const offer = await offerOf(offering());

        assert.deepEqual(
            {
                subscriptionBundleId: offer.subscriptionBundleId,
                planKey: offer.planKey,
                billingCycle: offer.billingCycle,
                bound: [offer.bound.bundleVersionId, offer.bound.version],
                offered: [offer.offered.bundleVersionId, offer.offered.version],
                prices: [offer.offered.monthlyNet, offer.offered.yearlyNet],
                quotas: [offer.bound.quotas, offer.offered.quotas],
            },
            {
                subscriptionBundleId: 'sb-t1',
                planKey: 'STANDARD',
                billingCycle: 'MONTHLY',
                bound: [BOOKED.id, 1],
                offered: [IMPROVEMENT.id, 2],
                prices: [9.9, 99],
                quotas: [{ reports: 10 }, { reports: 20 }],
            },
        );
    });

    test('that improves takes effect at once', async () => {
        const offer = await offerOf(offering());

        assert.equal(offer.class, 'improvement');
        assert.equal(offer.takesEffectAt, NOW.toISOString());
    });

    test('that costs more for more takes effect at once', async () => {
        const offer = await offerOf(offering({ versions: [BOOKED, MORE_FOR_MORE] }));

        assert.equal(offer.class, 'more-for-more');
        assert.equal(offer.takesEffectAt, NOW.toISOString());
    });

    test('that takes something away takes effect at the end of the booking’s period', async () => {
        const offer = await offerOf(offering({ versions: [BOOKED, TAKES_AWAY] }));

        assert.equal(offer.class, 'takes-something-away');
        assert.equal(offer.takesEffectAt, PERIOD_END);
    });

    // The renewal job of the application has not come yet.
    test('that takes something away, asked for once the period is over, waits for the end of the one that runs', async () => {
        const takesEffectAt = async (now) =>
            (await offerOf(offering({ versions: [BOOKED, TAKES_AWAY] }), 't1', new Date(now)))
                .takesEffectAt;

        assert.equal(await takesEffectAt('2026-10-31T23:59:59.999Z'), PERIOD_END);
        assert.equal(await takesEffectAt(PERIOD_END), '2026-12-01T00:00:00.000Z');
        assert.equal(await takesEffectAt('2026-11-10T09:00:00.000Z'), '2026-12-01T00:00:00.000Z');
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('names the days around when it takes effect, in the installation’s zone', async () => {
        const takesAway = { versions: [BOOKED, TAKES_AWAY] };
        // The period ends at midnight UTC before 1 November: already 1 November
        // in Berlin, so nothing ends there on 31 October.
        const inBerlin = await offerOf(
            offering({ ...takesAway, settings: { timeZone: 'Europe/Berlin' } }),
        );
        const named = await offerOf(offering(takesAway));

        assert.deepEqual(inBerlin.takesEffectDays, { until: '2026-11-01', from: '2026-11-01' });
        assert.deepEqual(named.takesEffectDays, { until: '2026-10-31', from: '2026-11-01' });
    });

    test('that takes something away waits for a minimum term that outlasts the period', async () => {
        const offer = await offerOf(
            offering({
                versions: [BOOKED, TAKES_AWAY],
                bookings: [
                    bookedOf('t1', { minimumTermEndsAt: new Date('2026-12-15T00:00:00.000Z') }),
                ],
            }),
        );

        assert.equal(offer.takesEffectAt, '2026-12-15T00:00:00.000Z');
    });

    test('that takes something away from a booking billed with the plan waits for the plan’s term', async () => {
        const offer = await offerOf(
            offering({
                versions: [BOOKED, TAKES_AWAY],
                bookings: [
                    bookedOf('t1', {
                        billingCycle: null,
                        currentPeriodStart: null,
                        currentPeriodEnd: null,
                    }),
                ],
            }),
        );

        assert.equal(offer.takesEffectAt, '2027-01-01T00:00:00.000Z');
    });

    test('that takes something away in a trial waits for the trial to end', async () => {
        const offer = await offerOf(
            offering({
                versions: [BOOKED, TAKES_AWAY],
                subscriptions: [
                    subscriptionOf('t1', {
                        status: 'TRIAL',
                        trialEndsAt: new Date('2026-11-20T00:00:00.000Z'),
                        currentPeriodEnd: null,
                    }),
                ],
                bookings: [bookedOf('t1', { currentPeriodStart: null, currentPeriodEnd: null })],
            }),
        );

        assert.equal(offer.takesEffectAt, '2026-11-20T00:00:00.000Z');
    });

    test('is made to a booking whose cancellation has not landed', async () => {
        const offer = await offerOf(
            offering({
                bookings: [
                    bookedOf('t1', {
                        canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                        canceledEffectiveAt: new Date(PERIOD_END),
                    }),
                ],
            }),
        );

        assert.equal(offer?.class, 'improvement');
    });

    test('is made beside a retirement of the version booked, onto a newer version of the same plan', async () => {
        const offer = await offerOf(
            offering({
                ahead: [
                    {
                        planKey: 'STANDARD',
                        billingCycle: 'YEARLY',
                        from: new Date('2027-01-01T00:00:00.000Z'),
                        by: 'retirement',
                    },
                ],
            }),
        );

        assert.equal(offer?.class, 'improvement');
    });
});

// @requirement SC-BUN-057 — A newer version of a booked add-on is offered beside the booking
describe('the kind of offer is judged in the rhythm the booking is billed in', () => {
    const dearerByTheYear = offeredVersion({ yearlyNet: '129.00', quotas: { reports: 20 } });

    test('a monthly booking is offered an improvement where only the yearly price rose', async () => {
        const offer = await offerOf(offering({ versions: [BOOKED, dearerByTheYear] }));

        assert.equal(offer.class, 'improvement');
    });

    test('a yearly booking is offered more for more by the same version', async () => {
        const offer = await offerOf(
            offering({
                versions: [BOOKED, dearerByTheYear],
                bookings: [bookedOf('t1', { billingCycle: 'YEARLY' })],
            }),
        );

        assert.equal(offer.class, 'more-for-more');
        assert.equal(offer.billingCycle, 'YEARLY');
    });

    test('a booking without a rhythm of its own is judged in the plan’s', async () => {
        const offer = await offerOf(
            offering({
                versions: [BOOKED, dearerByTheYear],
                bookings: [bookedOf('t1', { billingCycle: null })],
            }),
        );

        assert.equal(offer.class, 'more-for-more');
        assert.equal(offer.billingCycle, 'YEARLY');
    });

    test('the price is the one for the subscription’s plan, an override included', async () => {
        const dearerExceptBesidePro = offeredVersion({
            monthlyNet: '12.90',
            quotas: { reports: 20 },
            pricingOverrides: [{ planId: 'PRO', monthlyNet: '9.90', yearlyNet: '99.00' }],
        });
        const world = offering({
            versions: [BOOKED, dearerExceptBesidePro],
            subscriptions: [subscriptionOf('t1', { plan: 'PRO' })],
        });

        const offer = await offerOf(world);

        assert.equal(offer.class, 'improvement');
        assert.equal(offer.offered.monthlyNet, 9.9);
    });

    test('a version the same in the booking’s rhythm and in what it grants is no offer', async () => {
        const sameButYearly = offeredVersion({ yearlyNet: '129.00' });

        assert.equal(await offerOf(offering({ versions: [BOOKED, sameButYearly] })), null);
    });
});

// @requirement SC-BUN-057 — A newer version of a booked add-on is offered beside the booking
describe('no offer', () => {
    test('while the booking is on the version on sale', async () => {
        const world = offering({ bookings: [bookedOf('t1', { bundleVersionId: IMPROVEMENT.id })] });

        assert.equal(await offerOf(world), null);
    });

    test('for a version whose window has not opened', async () => {
        const later = offeredVersion({
            validFrom: '2026-11-01T00:00:00.000Z',
            quotas: { reports: 20 },
        });
        const stillOnSale = { ...BOOKED, validUntil: '2026-10-31T00:00:00.000Z' };

        assert.equal(await offerOf(offering({ versions: [stillOnSale, later] })), null);
    });

    test('for an add-on that has been deleted', async () => {
        assert.equal(await offerOf(offering({ deleted: ['b-reports'] })), null);
    });

    test('for a version that cannot run beside the plan', async () => {
        const proOnly = offeredVersion({
            quotas: { reports: 20 },
            compatibility: { planIds: ['PRO'] },
        });

        assert.equal(await offerOf(offering({ versions: [BOOKED, proOnly] })), null);
    });

    test('for a version without a price in the booking’s rhythm beside the plan', async () => {
        const yearlyOnly = offeredVersion({ monthlyNet: null, quotas: { reports: 20 } });

        assert.equal(await offerOf(offering({ versions: [BOOKED, yearlyOnly] })), null);
    });

    test('once the subscription’s cancellation has landed', async () => {
        const world = offering({
            subscriptions: [
                subscriptionOf('t1', {
                    canceledAt: new Date('2026-09-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-10-01T00:00:00.000Z'),
                }),
            ],
        });

        assert.equal(await offerOf(world), null);
    });

    test('once the booking’s cancellation has landed', async () => {
        const world = offering({
            bookings: [
                bookedOf('t1', {
                    canceledAt: new Date('2026-09-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-10-01T00:00:00.000Z'),
                }),
            ],
        });

        assert.equal(await offerOf(world), null);
    });

    test('while a switch is scheduled for the booking', async () => {
        const world = offering({
            bookings: [
                bookedOf('t1', {
                    pendingBundleVersionId: IMPROVEMENT.id,
                    pendingVersionEffectiveAt: new Date(PERIOD_END),
                }),
            ],
        });

        assert.equal(await offerOf(world), null);
    });

    test('while a change to another plan is scheduled', async () => {
        const ahead = [
            { planKey: 'PRO', billingCycle: 'YEARLY', from: new Date(PERIOD_END), by: 'change' },
        ];

        assert.equal(await offerOf(offering({ ahead })), null);
    });

    test('while a change of rhythm is scheduled', async () => {
        const ahead = [
            {
                planKey: 'STANDARD',
                billingCycle: 'MONTHLY',
                from: new Date('2027-01-01T00:00:00.000Z'),
                by: 'change',
            },
        ];

        assert.equal(await offerOf(offering({ ahead })), null);
    });

    test('while a retirement told moves the subscription to another plan', async () => {
        const ahead = [
            {
                planKey: 'PRO',
                billingCycle: 'YEARLY',
                from: new Date('2027-01-01T00:00:00.000Z'),
                by: 'retirement',
            },
        ];

        assert.equal(await offerOf(offering({ ahead })), null);
    });

    test('for an add-on kept for special contracts', async () => {
        assert.equal(await offerOf(offering({ blocked: { bundleKeys: ['REPORTS'] } })), null);
    });

    test('where the store cannot move a booking', async () => {
        const { moveToVersion: _move, ...store } = bookingStore([bookedOf('t1')]);

        assert.equal(await offerOf(offering({ store })), null);
    });

    test('to a booking of another subscription', async () => {
        const world = offering();
        const sub = await world.usage.findForTenant('t1');

        const offer = await world.offers.offerFor(
            't1',
            { ...sub, id: 'sub-someone-else' },
            world.store.rows[0],
            NOW,
        );

        assert.equal(offer, null);
    });

    test('where the version booked cannot be read', async () => {
        const world = offering({ bookings: [bookedOf('t1', { bundleVersionId: 'bv-gone' })] });

        assert.equal(await offerOf(world), null);
    });
});

// @requirement SC-BUN-057 — A newer version of a booked add-on is offered beside the booking
describe('a switch that takes something away is offered only where it would happen', () => {
    const takesAway = (options = {}) => offering({ versions: [BOOKED, TAKES_AWAY], ...options });

    test('not to a booking whose cancellation lands by then', async () => {
        const world = takesAway({
            bookings: [
                bookedOf('t1', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date(PERIOD_END),
                }),
            ],
        });

        assert.equal(await offerOf(world), null);
    });

    test('nor where the subscription ends by then', async () => {
        const world = takesAway({
            subscriptions: [
                subscriptionOf('t1', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-10-31T00:00:00.000Z'),
                }),
            ],
        });

        assert.equal(await offerOf(world), null);
    });

    test('but where the subscription ends after it', async () => {
        const world = takesAway({
            subscriptions: [
                subscriptionOf('t1', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2027-01-01T00:00:00.000Z'),
                }),
            ],
        });

        assert.equal((await offerOf(world))?.takesEffectAt, PERIOD_END);
    });

    test('nor where the version’s last day of sale is the day before', async () => {
        const closing = { ...TAKES_AWAY, validUntil: '2026-10-31T00:00:00.000Z' };

        assert.equal(await offerOf(takesAway({ versions: [BOOKED, closing] })), null);
    });

    test('but where it is sold on the day it would take effect', async () => {
        const closing = { ...TAKES_AWAY, validUntil: '2026-11-01T00:00:00.000Z' };

        assert.equal(
            (await offerOf(takesAway({ versions: [BOOKED, closing] })))?.class,
            'takes-something-away',
        );
    });

    test('nor where nothing runs the quarter-hourly steps that make it', async () => {
        assert.equal(await offerOf(takesAway({ withRun: false })), null);
    });

    test('nor where the store cannot schedule it', async () => {
        const { scheduleVersion: _schedule, ...store } = bookingStore([bookedOf('t1')]);

        assert.equal(await offerOf(takesAway({ store })), null);
    });

    test('while an improvement is offered all the same', async () => {
        assert.equal((await offerOf(offering({ withRun: false })))?.class, 'improvement');
    });
});

// @requirement SC-BUN-057 — A newer version of a booked add-on is offered beside the booking
describe('beside a retirement told for the version booked', () => {
    test('the replacement is left to the early switch', async () => {
        const offer = await offerOf(offering({ told: [toldOnto(IMPROVEMENT.id)] }));

        assert.equal(offer, null);
    });

    test('nothing that takes something away is offered', async () => {
        const offer = await offerOf(
            offering({ versions: [BOOKED, TAKES_AWAY], told: [toldOnto('bv-replacement')] }),
        );

        assert.equal(offer, null);
    });

    test('a newer version that applies at once stands beside the notice', async () => {
        const offer = await offerOf(offering({ told: [toldOnto('bv-replacement')] }));

        assert.deepEqual(
            [offer?.class, offer?.offered.bundleVersionId],
            ['improvement', IMPROVEMENT.id],
        );
    });

    test('a booking that ends by the date is offered the replacement as any other, one ending a moment after it is not', async () => {
        const endingAt = (canceledEffectiveAt) =>
            offerOf(
                offering({
                    bookings: [
                        bookedOf('t1', {
                            canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                            canceledEffectiveAt: new Date(canceledEffectiveAt),
                        }),
                    ],
                    told: [toldOnto(IMPROVEMENT.id)],
                }),
            );

        const byTheDate = await endingAt('2026-12-01T00:00:00.000Z');
        const aMomentAfter = await endingAt('2026-12-01T00:00:00.001Z');

        assert.deepEqual(
            [byTheDate?.offered.bundleVersionId, aMomentAfter],
            [IMPROVEMENT.id, null],
        );
    });

    test('in a trial, the replacement waits for the trial to end, as the early switch does', async () => {
        const offer = await offerOf(
            offering({
                subscriptions: [
                    subscriptionOf('t1', {
                        status: 'TRIAL',
                        trialEndsAt: new Date('2026-11-01T00:00:00.000Z'),
                    }),
                ],
                told: [toldOnto(IMPROVEMENT.id)],
            }),
        );

        assert.equal(offer, null);
    });

    test('a retirement of another booking, or of a version the booking has left, holds nothing back', async () => {
        const offer = await offerOf(
            offering({
                told: [
                    toldOnto(IMPROVEMENT.id, 't2'),
                    toldOnto(IMPROVEMENT.id, 't1', 'bv-reports-0'),
                ],
            }),
        );

        assert.deepEqual(
            [offer?.class, offer?.offered.bundleVersionId],
            ['improvement', IMPROVEMENT.id],
        );
    });
});

describe('the tenant’s list of its add-ons, beside a change to a plan nothing reads any more', () => {
    // t1 is set to move to a plan the catalogue has since dropped, with no
    // version named and no plan version to read; whether its plan changes
    // ahead is its key and rhythm, never what the plan holds.
    test('answers, offering nothing while the plan changes', async () => {
        const moving = subscriptionOf('t1', {
            pendingPlan: 'GONE',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: new Date('2027-01-01T00:00:00.000Z'),
            pendingChangeVersionId: null,
        });
        const world = offering({
            subscriptions: [moving],
            plansAhead: new PlansAheadService(null, null, null),
        });
        const Ctrl = buildTenantSubscriptionBundlesController();
        const route = new Ctrl(
            {
                listForSubscription: async () => [
                    { ...bookingIn(world, 'sb-t1'), bundleKey: 'REPORTS', label: 'Reports' },
                ],
            },
            {},
            world.usage,
            () => 't1',
            null,
            null,
            { of: async () => [], inRhythmOf: async () => [] },
            null,
            null,
            world.offers,
        );

        const views = await route.list({ user: { tenantId: 't1', sub: 'user-1' } });

        assert.deepEqual(
            views.map((view) => [view.id, view.offer]),
            [['sb-t1', null]],
        );
    });
});

// @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
describe('a newer version the plan and the other add-ons already hold whole', () => {
    // Reports v2 brings nothing the subscription does not have already: taking
    // it would only mean paying for the same features twice.
    test('is not offered beside a plan that holds every feature of it', async () => {
        const world = offering({
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
        });

        assert.equal(await offerOf(world), null);
    });

    test('is not offered where the plan and another add-on running hold it together', async () => {
        const world = offering({
            versions: [BOOKED, WITH_EXPORT, EXPORT],
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
            bookings: [bookedOf('t1'), exportBookedOf('t1')],
        });

        assert.equal(await offerOf(world), null);
    });

    test('is offered where they hold only part of it', async () => {
        const world = offering({
            versions: [BOOKED, WITH_EXPORT, EXPORT],
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
        });

        assert.equal((await offerOf(world))?.offered.bundleVersionId, WITH_EXPORT.id);
    });

    test('is offered where the add-on that holds the rest is cancelled for later', async () => {
        const world = offering({
            versions: [BOOKED, WITH_EXPORT, EXPORT],
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
            bookings: [
                bookedOf('t1'),
                exportBookedOf('t1', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date(PERIOD_END),
                }),
            ],
        });

        assert.equal((await offerOf(world))?.offered.bundleVersionId, WITH_EXPORT.id);
    });

    test('the booking itself, on the version it would leave, holds nothing of it', async () => {
        // v1 holds REPORTS as v2 does; the plan does not.
        const offer = await offerOf(offering());

        assert.equal(offer?.offered.bundleVersionId, IMPROVEMENT.id);
    });

    test('a version without features is never held whole, whatever the plan holds', async () => {
        const quotaOnly = offeredVersion({ features: [], quotas: { reports: 20 } });
        const world = offering({
            versions: [BOOKED, quotaOnly],
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
        });

        assert.equal((await offerOf(world))?.offered.bundleVersionId, quotaOnly.id);
    });

    test('in a trial, is judged against the plan booked', async () => {
        const world = offering({
            subscriptions: [
                onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'], {
                    status: 'TRIAL',
                    trialEndsAt: new Date('2026-11-20T00:00:00.000Z'),
                    currentPeriodEnd: null,
                }),
            ],
            bookings: [bookedOf('t1', { currentPeriodStart: null, currentPeriodEnd: null })],
        });

        assert.equal(await offerOf(world), null);
    });
});

// @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
describe('a newer version held whole by the plan on the day it would take effect', () => {
    /** A newer version of the Standard plan holding REPORTS, reached by `by` from `from`. */
    const holdingFrom = (from, by) => [
        {
            planKey: 'STANDARD',
            billingCycle: 'YEARLY',
            features: ['STANDARD_FEATURE', 'REPORTS'],
            from: new Date(from),
            by,
        },
    ];

    for (const by of ['change', 'retirement']) {
        test(`is not offered where a ${by} brings it by the end of the booking’s period`, async () => {
            const world = offering({
                versions: [BOOKED, TAKES_AWAY],
                ahead: holdingFrom(PERIOD_END, by),
            });

            assert.equal(await offerOf(world), null);
        });
    }

    test('is offered where that version comes only after the switch', async () => {
        const world = offering({
            versions: [BOOKED, TAKES_AWAY],
            ahead: holdingFrom('2027-01-01T00:00:00.000Z', 'change'),
        });

        assert.equal((await offerOf(world))?.takesEffectAt, PERIOD_END);
    });

    test('a version that applies at once is judged against the plan of today', async () => {
        const world = offering({ ahead: holdingFrom(PERIOD_END, 'change') });

        assert.equal((await offerOf(world))?.offered.bundleVersionId, IMPROVEMENT.id);
    });

    test('where the version a change binds by then cannot be read, none is offered, and nothing throws', async () => {
        const world = offering({
            versions: [BOOKED, TAKES_AWAY],
            subscriptions: [
                subscriptionOf('t1', {
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'YEARLY',
                    pendingEffectiveAt: new Date(PERIOD_END),
                    pendingChangeVersionId: 'pv-nobody-reads',
                }),
            ],
            plansAhead: new PlansAheadService(null, null, null),
        });

        assert.equal(await offerOf(world), null);
    });
});

// @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
describe('a newer version beside a change of the plan that is due', () => {
    /** What becomes of it, and how often that was asked. */
    const dueSteps = (areStillToCome) => {
        const planSteps = {
            asked: 0,
            async dueStepsOf() {
                planSteps.asked += 1;
                return { waitedForSince: null, areStillToCome };
            },
        };
        return planSteps;
    };
    /** t1, whose change to a version nothing can read lands on `at`. */
    const changingOn = (at, planSteps, { status = 'ACTIVE', told = [], ...more } = {}) =>
        offering({
            subscriptions: [
                subscriptionOf('t1', {
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'YEARLY',
                    pendingEffectiveAt: at,
                    status,
                    pendingChangeVersionId: 'pv-nobody-reads',
                }),
            ],
            plansAhead: new PlansAheadService({ toldRetirementsOf: async () => told }, null, null),
            planSteps,
            ...more,
        });

    for (const [what, status, areStillToCome, offered] of [
        ['is offered beside the plan that stays where nobody makes it', 'ACTIVE', false, 'bv-2'],
        ['is not offered where it is still to come and cannot be read', 'ACTIVE', true, undefined],
        ['is not offered in a trial, whose conversion makes it', 'TRIAL', false, undefined],
    ]) {
        test(what, async () => {
            const offer = await offerOf(changingOn(NOW, dueSteps(areStillToCome), { status }));

            assert.equal(offer?.offered.bundleVersionId, offered);
        });
    }

    test('is judged by the plan of its day without the change nobody makes', async () => {
        const retiredOnto = (features) => [
            { effectiveAt: PERIOD_END, replacement: { planKey: 'STANDARD', features } },
        ];
        const offeredBeside = (features) =>
            offerOf(
                changingOn(NOW, dueSteps(false), {
                    told: retiredOnto(features),
                    versions: [BOOKED, TAKES_AWAY],
                }),
            );

        assert.equal((await offeredBeside(['STANDARD_FEATURE']))?.takesEffectAt, PERIOD_END);
        assert.equal(await offeredBeside(['STANDARD_FEATURE', 'REPORTS']), null);
    });

    test('asks what becomes of it only once it is due', async () => {
        const planSteps = dueSteps(false);

        await offerOf(changingOn(new Date(NOW.getTime() + 1), planSteps));
        await offerOf(offering({ planSteps }));
        assert.equal(planSteps.asked, 0);

        await offerOf(changingOn(NOW, planSteps));
        assert.equal(planSteps.asked, 1);
    });
});

// @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
describe('a newer version held whole by the other add-ons on the day it would take effect', () => {
    // Reports v2 with the export and five reports takes something away, so it
    // would take effect on 1 November. The plan holds reports; Archive, beside
    // it, switches on 25 October, or on 1 December.
    const WITH_EXPORT_FEWER = offeredVersion({
        features: ['REPORTS', 'EXPORT'],
        quotas: { reports: 5 },
    });
    const [ARCHIVE_EXPORTING, ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN] = ARCHIVE_VERSIONS;
    const besideArchive = (from, to, at) =>
        offering({
            versions: [BOOKED, WITH_EXPORT_FEWER, ...ARCHIVE_VERSIONS],
            subscriptions: [onAPlanHolding('t1', ['STANDARD_FEATURE', 'REPORTS'])],
            bookings: [bookedOf('t1'), archiveSwitching('t1', from, to, at)],
        });

    test('is offered where the add-on holding the export today switches to a version without it before then', async () => {
        const offer = await offerOf(besideArchive(ARCHIVE_EXPORTING, ARCHIVE_ALONE));

        assert.equal(offer?.offered.bundleVersionId, WITH_EXPORT_FEWER.id);
        assert.equal(offer?.takesEffectAt, PERIOD_END);
    });

    test('is not offered where the add-on beside it switches to a version with the export before then', async () => {
        assert.equal(await offerOf(besideArchive(ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN)), null);
    });

    // On 1 December, a month after the version would take effect.
    const AFTERWARDS = new Date('2026-12-01T00:00:00.000Z');

    test('is offered where the add-on holding the export then switches to a version without it afterwards', async () => {
        const world = besideArchive(ARCHIVE_EXPORTING, ARCHIVE_ALONE, AFTERWARDS);

        assert.equal((await offerOf(world))?.offered.bundleVersionId, WITH_EXPORT_FEWER.id);
    });

    test('is not offered where the add-on holding the export then keeps it on the version it switches to afterwards', async () => {
        const world = besideArchive(ARCHIVE_EXPORTING, ARCHIVE_EXPORTING_AGAIN, AFTERWARDS);

        assert.equal(await offerOf(world), null);
    });
});
