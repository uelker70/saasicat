// What a tenant whose subscription ended reads of a checkout offer before it
// concludes it, beside the first invoice of that conclusion, to the cent: the
// offer's price, less the unused rest of the period charged before that still
// runs. And the conclusion waits for that period to end where a return on the
// same plan would (`a-return-waits-for-a-charged-period.test.js`).
//
// Fahrschule Weber is on STANDARD at 49 a month, charged for October 2026 and
// ended at once; the offer sells STANDARD at 59 a month and 590 a year, or
// STARTER at 19. The application concludes it as the platform takes a return
// out: the subscription started again in `within`, in the window the offer's
// page counts with, and the account brought up to date after the commit.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';

import { initialPeriodWindow } from '../dist/billing/index.js';
import {
    HOUR,
    NOV_1,
    OCT_1,
    STANDARD_AT_49,
    WELCOME,
    aChargedTenant,
    bookedInAllAt,
    cancelledInPart,
    endedAtOnce,
    leftWhileTheJobStoodStill,
    renewedByTheMonth,
    withdrawnAndTold,
} from './helpers/a-return-over-its-account.js';
import {
    BUNDLE_VERSION,
    PLAN,
    PLAN_VERSION,
    START10,
    fakeBundleRepo,
    fakePlanRepo,
    fakePromotionRepo,
    promotion,
} from './helpers/checkout-catalogue.js';
import { invoiceAt, line, planReductionLine } from './helpers/charge-journal.js';
import { anInvoicedSubscriber } from './helpers/invoice-run.js';
import { anOfferFor, concludedFor } from './helpers/offer-for-a-tenant-that-ended.js';
import {
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    contractsOf,
    endsOf,
    requestOf,
    routeOf,
} from './helpers/subscription-return.js';

const BERLIN = 'Europe/Berlin';
const ENDED_ON_THE_5TH = new Date('2026-10-05T08:00:00.000Z');
const ON_THE_15TH = new Date('2026-10-15T08:00:00.000Z');
const IN_NOVEMBER = new Date('2026-11-03T08:00:00.000Z');

const versionOf = (planId, id, monthlyNet, yearlyNet) => ({
    ...PLAN_VERSION,
    id,
    planId,
    monthlyNet,
    yearlyNet,
});
const PLANS = fakePlanRepo({
    plans: [PLAN, { id: 'plan-starter', planKey: 'STARTER', label: 'Starter' }],
    versions: [
        versionOf('STANDARD', 'pv-standard-3', '59.00', '590.00'),
        versionOf('STARTER', 'pv-starter-1', '19.00', '190.00'),
    ],
});

/**
 * The tenant of `world` ended on the 5th or as `ends` says, the clock at `at`,
 * and an open offer of `offered`; `meanwhile` is what happens before it ends.
 */
async function anOfferRead(
    t,
    {
        world = {},
        meanwhile = null,
        ends = (charged) => endedAtOnce(charged, ENDED_ON_THE_5TH),
        at = ON_THE_15TH,
        offered = {},
    } = {},
) {
    const charged = await aChargedTenant(world);
    await meanwhile?.(charged);
    await ends(charged);
    t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
    const { tenant } = charged;
    const { offers, offer, statusOf } = await anOfferFor(tenant, {
        plans: PLANS,
        bundles: fakeBundleRepo([BUNDLE_VERSION]),
        subscriptionUsage: tenant.subscription,
        bookings: tenant.bookings,
        ...offered,
    });
    /** Starts the subscription the offer sells from `from`, its add-ons with it. */
    const starting =
        (from, end = initialPeriodWindow(from, cycleOf(offer), BERLIN).end) =>
        async (tx) => {
            await tenant.subscription.startAgain(
                TENANT,
                {
                    planId: offer.planKey,
                    cycle: cycleOf(offer),
                    periodStart: from,
                    periodEnd: end,
                    timeZone: BERLIN,
                    planVersionId: offer.planVersionId,
                    expectedCanceledEffectiveAt: tenant.subscription.row.canceledEffectiveAt,
                },
                tx,
            );
            for (const bundleVersionId of offer.bundleVersionIds) {
                await tenant.bookings.add({
                    subscriptionId: SUBSCRIPTION,
                    bundleVersionId,
                    startedAt: from,
                    billingCycle: cycleOf(offer),
                    currentPeriodStart: from,
                    currentPeriodEnd: end,
                });
            }
        };
    return {
        charged,
        tenant,
        statusOf,
        read: (options) => offers.addOnsBesideFor(offer.id, TENANT, options),
        /** Concludes the offer at `from`, and answers the net of its first invoice. */
        async conclude({ from = at, end, tx } = {}) {
            const { contract } = await offers.conclude(
                offer.id,
                { ...concludedFor(from), ...(tx && { tx }) },
                starting(from, end),
            );
            await charged.journal.recordDueCharges(TENANT, from);
            return invoiceAt(charged, contract, from)?.totalNet ?? null;
        },
    };
}

/** What the account holds from `from` on, as `[source, amount]`. */
const bookedFrom = ({ charged }, from) =>
    charged.ledger.rows
        .filter((row) => row.bookedAt >= from)
        .map((row) => [row.source, row.amountNet]);

const cycleOf = (offer) => (offer.billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY');

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('an offer read by a tenant that ended inside a period charged', () => {
    for (const [what, options, due, rest] of [
        ['the same plan: 59 less the 17 days left of 49', {}, 32.13, 26.87],
        ['by the year', { offered: { billingCycle: 'yearly' } }, 563.13, 26.87],
        ['with an add-on of its own', { offered: { bundleVersionIds: ['bv-1'] } }, 44.13, 26.87],
        ['with a code worth a tenth', { offered: { promoCode: START10.code } }, 26.23, 26.87],
        ['after the period', { at: IN_NOVEMBER }, 59, 0],
        [
            'after the period, with an add-on',
            { at: IN_NOVEMBER, offered: { bundleVersionIds: ['bv-1'] } },
            71,
            0,
        ],
    ]) {
        test(`${what}: due ${due}, as its first invoice asks`, async (t) => {
            const offer = await anOfferRead(t, options);

            const read = await offer.read();
            const invoiced = await offer.conclude();

            assert.equal(invoiced, due, 'the first invoice');
            assert.equal(read.dueNet, invoiced, 'what the page says is due');
            assert.equal(read.proration?.remainderNet ?? 0, rest);
        });
    }

    test('names beside it what a withdrawal took off the days left, owed again on the old contract', async (t) => {
        const world = { lines: [{ ...STANDARD_AT_49(), featuresSnapshot: ['EXPORT'] }] };
        world.lines.push(planReductionLine(49));
        const offer = await anOfferRead(t, {
            world: { ...world, charged: false },
            meanwhile: async (charged) => {
                withdrawnAndTold(charged, new Date('2026-09-01T00:00:00.000Z'));
                await charged.journal.recordDueCharges(TENANT, new Date(OCT_1.getTime() + HOUR));
            },
        });

        const read = await offer.read();
        const invoiced = await offer.conclude();

        assert.deepEqual([read.dueNet, read.earlierContractNet], [32.13, 26.87]);
        assert.equal(invoiced, read.dueNet);
        assert.equal(bookedInAllAt(offer.charged, ON_THE_15TH), 59);
    });

    test('moves nothing on the old contract where nothing was reduced', async (t) => {
        assert.equal((await (await anOfferRead(t)).read()).earlierContractNet, null);
    });

    test('names the period the rest is of, with its days', async (t) => {
        const { proration } = await (await anOfferRead(t)).read();

        assert.equal(proration.periodEnd.getTime(), NOV_1.getTime());
        assert.equal(proration.periodEndDays.until, '2026-10-31');
        assert.deepEqual([proration.daysRemainingInPeriod, proration.daysInPeriod], [17, 31]);
    });

    test('a rest that leaves less than a code takes off: nothing is due, and never less', async (t) => {
        const offer = await anOfferRead(t, {
            world: { lines: [line('plan', 'STANDARD', 100, { sourceVersionId: 'pv-standard-2' })] },
            offered: { promoCode: START10.code },
        });

        // 59 less 54.84 leaves 4.16, and the code is worth 5.90.
        const read = await offer.read();

        assert.deepEqual([read.dueNet, read.proration.remainderNet], [0, 54.84]);
        assert.equal(await offer.conclude(), 0);
    });

    test('an add-on’s own promotion comes off the add-on all the same', async (t) => {
        const offer = await anOfferRead(t, {
            world: { lines: [line('plan', 'STANDARD', 100, { sourceVersionId: 'pv-standard-2' })] },
            offered: {
                promoCode: START10.code,
                bundleVersionIds: ['bv-1'],
                promotions: fakePromotionRepo([
                    promotion({ appliesTo: ['FINANCE_PLUS'], targetType: 'BUNDLE', value: 25 }),
                ]),
            },
        });

        // Of the plan nothing is left to ask, and 3 of the add-on's 12 go.
        const read = await offer.read();

        assert.equal(read.dueNet, 9);
        assert.equal(await offer.conclude(), 9);
    });

    test('a contract that begins when the period has ended sets nothing off', async (t) => {
        const read = await (await anOfferRead(t)).read({ effectiveFrom: NOV_1 });

        assert.deepEqual([read.dueNet, read.proration], [59, null]);
    });

    test('a window the application ends sooner changes nothing: the price is the period’s, whatever its length', async (t) => {
        const offer = await anOfferRead(t);
        const { dueNet } = await offer.read();

        assert.equal(await offer.conclude({ end: NOV_1 }), dueNet);
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
describe('an offer read by a tenant whose last month no renewal opened', () => {
    const CANCELLED = new Date('2026-10-10T08:00:00.000Z');
    const BOTH_MONTHS = [
        [OCT_1, 49],
        [NOV_1, 49],
    ];
    const AFTER_NOVEMBER = {
        ends: new Date('2026-11-30T23:00:00.000Z'),
        back: new Date('2026-12-05T08:00:00.000Z'),
    };
    const DURING_NOVEMBER = {
        ends: new Date('2026-11-20T08:00:00.000Z'),
        back: new Date('2026-11-22T08:00:00.000Z'),
    };

    for (const [what, { ends, back }, offered, due] of [
        ['back after it', AFTER_NOVEMBER, {}, 59],
        ['back after it, by the year', AFTER_NOVEMBER, { billingCycle: 'yearly' }, 590],
        // 9 of 30 days of the 49 are left from 22 November.
        ['back while it runs', DURING_NOVEMBER, {}, 44.3],
    ]) {
        for (const [on, conclude] of [
            ['a transaction of its own', (offer) => offer.conclude()],
            [
                'one the application has open',
                (offer) => offer.tenant.transactions.run((tx) => offer.conclude({ tx })),
            ],
        ]) {
            // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
            test(`${what}, concluded on ${on}: due ${due}, as its first invoice asks, and the month is charged`, async (t) => {
                const errors = t.mock.method(Logger.prototype, 'error', () => {}).mock;
                const offer = await anOfferRead(t, {
                    ends: (world) =>
                        leftWhileTheJobStoodStill(world, { declared: CANCELLED, ends }),
                    at: back,
                    offered,
                });

                const { dueNet, openPeriods } = await offer.read();
                const itsOwnPage = await routeOf(offer.tenant).preview(
                    requestOf(),
                    STANDARD_MONTHLY,
                );
                const invoiced = await conclude(offer);

                assert.deepEqual([dueNet, invoiced], [due, due]);
                assert.deepEqual(
                    [openPeriods.net, openPeriods.fromDays.from, openPeriods.untilDays.until],
                    [49, '2026-11-01', '2026-11-30'],
                );
                assert.deepEqual(openPeriods, itsOwnPage.openPeriods, 'as a return names it');
                assert.deepEqual(
                    offer.charged.ledger.rows
                        .filter(({ periodStart }) => periodStart < back)
                        .map(({ periodStart, amountNet }) => [periodStart, amountNet]),
                    BOTH_MONTHS,
                );
                assert.equal(errors.callCount(), 0);
            });
        }
    }
});

// @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
describe('the gross of an offer read inside a period charged', () => {
    /** The offer read by a subscriber whose tax the test adapter decides, at 19 %. */
    async function read(t, { running = [], ...options } = {}, asked) {
        const { invoicing } = await anInvoicedSubscriber(undefined, {}, TENANT);
        const { subscribers, taxes } = invoicing;
        const offer = await anOfferRead(t, {
            ...options,
            world: { subscribers, taxes },
            offered: { subscribers },
        });
        for (const bundleVersionId of running) {
            await offer.tenant.bookings.add({
                subscriptionId: SUBSCRIPTION,
                bundleVersionId,
                startedAt: ENDED_ON_THE_5TH,
            });
        }
        return offer.read(asked);
    }

    test('is that of the one invoice it makes: 32.13 at 19 % is 38.23', async (t) => {
        const { dueNet, dueGross, tax } = await read(t);

        assert.deepEqual([dueNet, dueGross], [32.13, 38.23]);
        assert.deepEqual(tax, { basis: 'decided', kind: 'standard', rate: 19 });
    });

    test('is not stated beside an add-on charged for periods of its own', async (t) => {
        const { dueNet, dueGross, tax } = await read(t, { running: ['bv-1'] });

        assert.deepEqual([dueNet, dueGross, tax.rate], [44.13, null, 19]);
    });

    test('is not stated for a contract that begins later', async (t) => {
        const { dueGross, tax } = await read(
            t,
            {},
            { effectiveFrom: new Date('2026-10-20T08:00:00.000Z') },
        );

        assert.deepEqual([dueGross, tax.rate], [null, 19]);
    });

    test('is the offer’s own where no period charged runs', async (t) => {
        const unreduced = await read(t, { at: IN_NOVEMBER });

        assert.deepEqual(
            [unreduced.dueNet, 'dueGross' in unreduced, 'tax' in unreduced],
            [59, false, false],
        );
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
test('a first conclusion, with no period charged before it, is due as the offer says', async (t) => {
    const offer = await anOfferRead(t, { world: { charged: false, lines: [STANDARD_AT_49()] } });
    offer.tenant.charges.chargedPeriodAt = async () => null;
    offer.tenant.charges.chargesOfOpening = async () => assert.fail('nothing to work out');

    const read = await offer.read();

    assert.deepEqual([read.dueNet, read.proration], [59, null]);
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
test('an offer names nothing of the time before where all of it is charged', async (t) => {
    for (const options of [{}, { at: IN_NOVEMBER }]) {
        assert.equal((await (await anOfferRead(t, options)).read()).openPeriods, null);
        t.mock.timers.reset();
    }
});

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
test('an offer names what is credited of the time before it, where no run has written that yet', async (t) => {
    const ON_THE_10TH = new Date('2026-10-10T22:00:00.000Z');
    const offer = await anOfferRead(t, {
        world: { addOn: true },
        // The month runs out with the subscription; its add-on, a feature of
        // which is withdrawn, ended on the 10th, with 21 of 31 days paid for.
        ends: async (world) => {
            await leftWhileTheJobStoodStill(world, { declared: ON_THE_10TH, ends: NOV_1 });
            Object.assign(await world.tenant.bookings.findById(world.booking.id), {
                canceledAt: ON_THE_10TH,
                canceledEffectiveAt: ON_THE_10TH,
            });
            withdrawnAndTold(world, OCT_1);
            world.told.push({
                kind: 'ended-at-once',
                subject: world.booking.id,
                subscriptionId: SUBSCRIPTION,
                delivery: null,
                content: {
                    withdrawalId: 'fw-1',
                    subscriptionBundleId: world.booking.id,
                    endedAt: ON_THE_10TH.toISOString(),
                },
            });
        },
        at: IN_NOVEMBER,
    });
    const before = offer.charged.ledger.rows.length;

    const { dueNet, earlierContractNet, openPeriods } = await offer.read();
    const invoiced = await offer.conclude();

    assert.deepEqual([dueNet, earlierContractNet, openPeriods], [59, -6.77, null]);
    assert.equal(invoiced, 59);
    assert.deepEqual(
        offer.charged.ledger.rows.slice(before).map((row) => [row.source, row.amountNet]),
        [
            ['bundle', -6.77],
            ['plan', 59],
        ],
    );
});

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('an offer of a tenant whose contract ended with months of its code left', () => {
    const UNDER_A_CODE = { world: { lines: [STANDARD_AT_49(), WELCOME()] }, at: NOV_1 };

    for (const [what, at, from] of [
        ['concluded the moment the period ends', NOV_1, NOV_1],
        ['concluded before, for the day the period ends', ON_THE_15TH, NOV_1],
    ]) {
        test(`${what}: 59, and 59 at each renewal, none of the old code`, async (t) => {
            const offer = await anOfferRead(t, { ...UNDER_A_CODE, at });

            assert.equal((await offer.read({ effectiveFrom: from })).dueNet, 59);
            assert.equal(await offer.conclude({ from }), 59);

            assert.deepEqual(bookedFrom(offer, from), [['plan', 59]]);
            assert.deepEqual(await renewedByTheMonth(offer.charged, 2), [
                [['plan', 59]],
                [['plan', 59]],
            ]);
        });
    }

    test('with a code of its own: that one, from its first period', async (t) => {
        const offer = await anOfferRead(t, {
            ...UNDER_A_CODE,
            offered: { promoCode: START10.code },
        });

        assert.equal((await offer.read()).dueNet, 53.1);
        assert.equal(await offer.conclude(), 53.1);

        assert.deepEqual(bookedFrom(offer, NOV_1), [
            ['plan', 59],
            ['discount', -5.9],
        ]);
    });
});

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('an offer of a lower plan or a shorter rhythm inside a period charged', () => {
    const refused = (error) => {
        assert.equal(error.response.code, 'TENANT_RETURN_CHARGED_PERIOD_RUNS');
        assert.deepEqual(error.response.params, { availableFrom: '2026-11-01' });
        return true;
    };
    const STARTER = { offered: { planKey: 'STARTER' } };
    const nothingWritten = async ({ tenant, statusOf }) => {
        assert.equal(statusOf(), 'open');
        assert.equal((await contractsOf(tenant)).length, 1);
        assert.equal(endsOf(tenant)[0].liftedAt, null);
    };

    /** On which side of the transaction each question about the period charged is asked. */
    const asksOf = ({ tenant: { charges } }, answer) => {
        const asked = charges.chargedPeriodAt;
        const sides = [];
        charges.chargedPeriodAt = async (tenantId, at, tx) => {
            sides.push(tx === undefined ? 'before' : 'under the lock');
            return answer(() => asked(tenantId, at, tx), tx);
        };
        return sides;
    };

    test('is refused where it is read and where it is concluded, nothing written', async (t) => {
        const offer = await anOfferRead(t, STARTER);

        await assert.rejects(offer.read(), refused);
        const sides = asksOf(offer, (read) => read());
        await assert.rejects(offer.conclude(), refused);

        assert.deepEqual(sides, ['before'], 'no transaction is opened for it');
        await nothingWritten(offer);
    });

    test('in the last moment of the period still; in the first after it, it is concluded', async (t) => {
        const last = new Date(NOV_1.getTime() - 1);
        const offer = await anOfferRead(t, { ...STARTER, at: last });

        await assert.rejects(offer.conclude(), refused);

        t.mock.timers.setTime(NOV_1.getTime());
        assert.equal((await offer.read()).dueNet, 19);
        assert.equal(await offer.conclude({ from: NOV_1 }), 19);
    });

    test('concluded now for the day the period ends: nothing is begun inside it', async (t) => {
        const offer = await anOfferRead(t, STARTER);

        assert.equal((await offer.read({ effectiveFrom: NOV_1 })).dueNet, 19);
        await offer.conclude({ from: NOV_1 });

        assert.equal(offer.statusOf(), 'consumed');
    });

    test('goes through once the month’s invoice was cancelled in full', async (t) => {
        const offer = await anOfferRead(t, STARTER);
        await cancelledInPart(offer.charged, 49);

        assert.equal((await offer.read()).dueNet, 19);
        assert.equal(await offer.conclude(), 19);
    });

    test('goes through where the plan it left is off sale: nothing due, the rest beyond its price lapses', async (t) => {
        const offer = await anOfferRead(t, { ...STARTER, world: { sale: { gone: ['STANDARD'] } } });

        const { dueNet, proration } = await offer.read();
        assert.deepEqual([dueNet, proration.rawDeltaNet], [0, -7.87]);
        await offer.conclude();
        assert.equal(bookedInAllAt(offer.charged, ON_THE_15TH), 0);
        assert.deepEqual(await renewedByTheMonth(offer.charged, 1), [[['plan', 19]]]);
    });

    test('is refused again once the plan it left is back on sale before it is concluded', async (t) => {
        const offer = await anOfferRead(t, { ...STARTER, world: { sale: { gone: ['STANDARD'] } } });
        await offer.read();

        offer.tenant.sale.gone = [];

        await assert.rejects(offer.conclude(), refused);
        await nothingWritten(offer);
    });

    test('is refused under the lock where the period shows only there, and undone', async (t) => {
        const offer = await anOfferRead(t, STARTER);
        const sides = asksOf(offer, (read, tx) => (tx === undefined ? null : read()));

        await assert.rejects(offer.conclude(), refused);

        assert.deepEqual(sides, ['before', 'under the lock']);
        await nothingWritten(offer);
    });
});
