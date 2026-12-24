// A tenant pays for DMS by the month beside the plan, and changes the plan in the
// middle of one: from then on the plan is billed on another day. DMS runs to the
// day it is paid for, then once for the days up to the plan's new day, at their
// share of the price, and in whole months after that. No day is paid for twice,
// and none goes unpaid.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    bundleNextPeriodEnd,
    bundleRetirementReach,
    resolvePlanCalendar,
} from '../dist/billing/index.js';

import { followed, namedBy } from './helpers/a-contract-that-follows.js';
import {
    DMS,
    agreed,
    dmsHeld,
    onDms,
    reductionLine,
    refreshed,
    sumOf,
    withdrawnFrom,
} from './helpers/a-contract-written-again.js';
import {
    DAY,
    HOUR,
    PRICE,
    at,
    iso,
    subscribed,
} from './helpers/an-add-on-beside-a-plan-that-moves.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';

/** Each period begins where the one before it ends, from `since` on. */
function assertNoDayTwiceOrMissing(periods, since) {
    let from = since;
    for (const [start, end] of periods) {
        assert.equal(start, from);
        from = end;
    }
}

// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
// @requirement SC-BUN-002 — An add-on's periods end on the day the plan's do
describe('an add-on by the month whose plan moves to another day', () => {
    // [what, paid since, the day of the change, the periods of DMS after the one it falls in]
    const CASES = [
        [
            'later in the month',
            ['2026-11-01', '2026-11-16'],
            [
                ['2026-12-01', '2026-12-16', 7.5],
                ['2026-12-16', '2027-01-16', 15],
                ['2027-01-16', '2027-02-16', 15],
            ],
        ],
        [
            'by one day',
            ['2026-11-01', '2026-11-02'],
            [
                ['2026-12-01', '2026-12-02', 0.5],
                ['2026-12-02', '2027-01-02', 15],
            ],
        ],
        [
            'not at all, since the change is made on the day itself',
            ['2026-11-01', '2026-12-01'],
            [
                ['2026-12-01', '2027-01-01', 15],
                ['2027-01-01', '2027-02-01', 15],
            ],
        ],
        [
            'earlier in the month',
            ['2026-11-16', '2026-12-01'],
            [
                ['2026-12-16', '2027-01-01', 7.74],
                ['2027-01-01', '2027-02-01', 15],
            ],
        ],
        [
            'across the turn of the year',
            ['2026-11-20', '2026-11-25'],
            [
                ['2026-12-20', '2026-12-25', 2.5],
                ['2026-12-25', '2027-01-25', 15],
            ],
        ],
        [
            'to the 29th',
            ['2026-11-01', '2026-11-29'],
            [
                ['2026-12-01', '2026-12-29', 14],
                ['2026-12-29', '2027-01-29', 15],
                ['2027-01-29', '2027-02-28', 15],
                ['2027-02-28', '2027-03-29', 15],
            ],
        ],
        [
            'to the 30th',
            ['2026-11-01', '2026-11-30'],
            [
                ['2026-12-01', '2026-12-30', 14.5],
                ['2026-12-30', '2027-01-30', 15],
            ],
        ],
        [
            'to the 31st',
            ['2026-12-01', '2026-12-31'],
            [
                ['2027-01-01', '2027-01-31', 14.52],
                ['2027-01-31', '2027-02-28', 15],
                ['2027-02-28', '2027-03-31', 15],
            ],
        ],
        [
            'to the 31st, which February ends before',
            ['2027-01-01', '2027-01-31'],
            [
                ['2027-02-01', '2027-02-28', 14.46],
                ['2027-02-28', '2027-03-31', 15],
            ],
        ],
        [
            'to the 29th, in a leap year',
            ['2028-01-01', '2028-01-29'],
            [
                ['2028-02-01', '2028-02-29', 13.55],
                ['2028-02-29', '2028-03-29', 15],
            ],
        ],
        [
            'to a time of day after midnight',
            ['2026-11-01', '2026-11-16T22:00'],
            [
                ['2026-12-01', '2026-12-16T22:00', 8],
                ['2026-12-16T22:00', '2027-01-16T22:00', 15],
            ],
        ],
    ];

    for (const [what, [since, change], expected] of CASES) {
        const [[, , next]] = expected;
        test(`${what}: ${next}, then whole months`, async () => {
            const tenant = await subscribed({ since });
            await tenant.changes(change);
            await tenant.runsTo(iso(new Date(at(expected.at(-1)[0]).getTime() + 2 * DAY)));

            const periods = tenant.charged('bundle');
            assertNoDayTwiceOrMissing(periods, since);
            assert.deepEqual(periods.slice(1), expected);

            const { length } = tenant.account.ledger.rows;
            await tenant.account.renew(new Date(at(expected.at(-1)[0]).getTime() + 3 * DAY));
            assert.equal(tenant.account.ledger.rows.length, length, 'nothing is charged twice');
        });
    }
});

// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
describe('an add-on whose plan moves to another day, the rest of its course', () => {
    test('the renewal job three months late charges what a punctual one does', async () => {
        const punctual = await subscribed({ since: '2026-11-01' });
        await punctual.changes('2026-11-16');
        await punctual.runsTo('2027-02-20');
        for (const day of ['2026-12-20', '2027-02-20']) {
            const late = await subscribed({ since: '2026-11-01' });
            await late.changes('2026-11-16');
            await late.account.renew(at(day));
            assert.deepEqual(
                late.charged('bundle'),
                punctual.charged('bundle').filter(([start]) => start <= day),
            );
        }
    });

    test('the plan’s day moved while the job was out, after the month it missed began: to that day, each day once', async () => {
        const after = async (jobIsOut) => {
            const tenant = await subscribed({ since: '2026-11-01' });
            await tenant.changes('2026-12-03', 'YEARLY', { jobIsOut });
            await tenant.runsTo('2027-01-05');
            const periods = tenant.charged('bundle');
            assertNoDayTwiceOrMissing(periods, '2026-11-01');
            return periods.slice(1);
        };
        assert.deepEqual(await after(false), [
            ['2026-12-01', '2027-01-01', 15],
            ['2027-01-01', '2027-01-03', 0.97],
            ['2027-01-03', '2027-02-03', 15],
        ]);
        assert.deepEqual(await after(true), [
            ['2026-12-01', '2026-12-03', 1],
            ['2026-12-03', '2027-01-03', 15],
            ['2027-01-03', '2027-02-03', 15],
        ]);
    });

    test('first charged after the plan moved: every day from its account’s first is charged once', async () => {
        const tenant = await subscribed({ since: '2026-11-01' });
        await tenant.changes('2026-11-16');
        const { account } = tenant;
        account.ledger.rows.splice(0);
        await account.renew(at('2026-12-20'));

        // The account begins with the plan's window, 15 days into the period DMS is in.
        assert.deepEqual(tenant.charged('bundle'), [
            ['2026-11-16', '2026-12-01', 7.5],
            ['2026-12-01', '2026-12-16', 7.5],
            ['2026-12-16', '2027-01-16', 15],
        ]);
    });

    test('moved twice before the period is over, only the last day counts', async () => {
        const tenant = await subscribed({ since: '2026-11-01' });
        await tenant.changes('2026-11-16');
        await tenant.changes('2026-11-25');
        await tenant.runsTo('2026-12-27');
        assert.deepEqual(tenant.charged('bundle', '2026-12-01'), [
            ['2026-12-01', '2026-12-25', 12],
            ['2026-12-25', '2027-01-25', 15],
        ]);
    });

    test('moved again after a short period, there is a second one', async () => {
        const tenant = await subscribed({ since: '2026-11-01' });
        await tenant.changes('2026-11-16');
        await tenant.changes('2026-12-25');
        await tenant.runsTo('2027-01-27');
        assert.deepEqual(tenant.charged('bundle', '2026-12-01'), [
            ['2026-12-01', '2026-12-16', 7.5],
            ['2026-12-16', '2027-01-16', 15],
            ['2027-01-16', '2027-01-25', 4.35],
            ['2027-01-25', '2027-02-25', 15],
        ]);
    });

    // [what, when it ends, what DMS is charged from 1 December on]
    for (const [what, ends, expected] of [
        ['with the short period', '2026-12-16', [['2026-12-01', '2026-12-16', 7.5]]],
        ['with the period before it', '2026-12-01', []],
        ['inside it, with its minimum term', '2026-12-10', [['2026-12-01', '2026-12-10', 4.5]]],
    ]) {
        test(`cancelled ${what}: it is charged up to the day it ends`, async () => {
            const tenant = await subscribed({ since: '2026-11-01' });
            await tenant.changes('2026-11-16');
            Object.assign(tenant.booking, {
                canceledAt: at('2026-11-20'),
                canceledEffectiveAt: at(ends),
            });
            await tenant.runsTo('2027-01-20');
            assert.deepEqual(tenant.charged('bundle', '2026-12-01'), expected);
        });
    }

    test('billed with the plan, it follows into the year up to where the plan’s ends', async () => {
        const tenant = await subscribed({ since: '2026-11-01', dmsCycle: null });
        await tenant.changes('2026-11-16');
        await tenant.runsTo('2026-12-03');
        assert.deepEqual(tenant.charged('bundle', '2026-12-01'), [
            // 350 of the 365 days of the year, at 150.
            ['2026-12-01', '2027-11-16', 143.84],
        ]);
    });

    // DMS's period ends at 10:37, and the renewal job runs at 11:37 each day.
    for (const [what, options, change, expected] of [
        [
            'billed with the plan: a year for the price of a year',
            { since: '2026-11-01T10:37', dmsCycle: null },
            ['2026-12-01T10:50'],
            [['2026-12-01T10:37', '2027-12-01T10:50', 150]],
        ],
        [
            'in a rhythm the application rewrites with the plan’s: the same',
            { since: '2026-11-01T10:37' },
            ['2026-12-01T10:50', 'YEARLY', { dms: 'YEARLY' }],
            [['2026-12-01T10:37', '2027-12-01T10:50', 150]],
        ],
        [
            'in a rhythm of its own: a month for the price of a month',
            { since: '2026-11-01T10:37' },
            ['2026-12-01T10:50'],
            [['2026-12-01T10:37', '2027-01-01T10:50', 15]],
        ],
        [
            'billed with a plan that goes over to months: a month for the price of a month',
            { since: '2025-12-01T10:37', cycle: 'YEARLY', dmsCycle: null },
            ['2026-12-01T10:50', 'MONTHLY'],
            [['2026-12-01T10:37', '2027-01-01T10:50', 15]],
        ],
        [
            'once the job has opened the month: the month, then the rest of the year',
            { since: '2026-11-01T10:37', dmsCycle: null },
            ['2026-12-01T12:00'],
            [
                ['2026-12-01T10:37', '2027-01-01T10:37', 15],
                // 334 of the 365 days, at 150.
                ['2027-01-01T10:37', '2027-12-01T12:00', 137.26],
            ],
        ],
    ]) {
        test(`the plan changed later on the day the period ended, ${what}`, async () => {
            const tenant = await subscribed(options);
            await tenant.changes(...change);
            const last = expected.at(-1)[0].slice(0, 10);
            await tenant.runsTo(iso(new Date(at(last).getTime() + 3 * DAY)));
            assert.deepEqual(tenant.charged('bundle', '2026-12-01'), expected);
        });
    }

    test('the year it follows into on that day, cut short by the end of the subscription, costs its share', async () => {
        const tenant = await subscribed({ since: '2026-11-01T10:37', dmsCycle: null });
        const endsAt = at('2027-06-01T10:50');
        await tenant.changes('2026-12-01T10:50');
        Object.assign(tenant.account.subscription, {
            canceledAt: at('2026-12-01T10:50'),
            canceledEffectiveAt: endsAt,
        });
        await tenant.runsTo('2026-12-04');
        assert.deepEqual(tenant.charged('bundle', '2026-12-01'), [
            // 182 of the 365 days, at 150.
            ['2026-12-01T10:37', '2027-06-01T10:50', 74.79],
        ]);
    });
});

// A change that falls due while a contract begun after it is in force is made by
// the run that finds it, and the plan's window opens then: two days late here.
// The days between are the add-on's, which goes on running, and not the plan's.
// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
describe('a plan whose window opens two days after the one before it ended', () => {
    for (const [cycle, dmsCycle, plan, dms] of [
        [
            'MONTHLY',
            'MONTHLY',
            [
                ['2026-12-03', '2027-01-03', 49],
                ['2027-01-03', '2027-02-03', 49],
            ],
            [
                ['2026-12-01', '2026-12-03', 1],
                ['2026-12-03', '2027-01-03', 15],
                ['2027-01-03', '2027-02-03', 15],
            ],
        ],
        [
            'YEARLY',
            'YEARLY',
            [['2027-11-03', '2028-11-03', 490]],
            [
                ['2027-11-01', '2027-11-03', 0.82],
                ['2027-11-03', '2028-11-03', 150],
            ],
        ],
    ]) {
        test(`both ${cycle.toLowerCase()}: the plan pays nothing for them, the add-on their share`, async () => {
            const tenant = await subscribed({ since: '2026-11-01', cycle, dmsCycle });
            const { account } = tenant;
            const [opens] = plan[0];
            const ended = dms[0][0];
            // Nobody rolls the plan's window at its end: the change is due then.
            await account.charge(new Date(at(ended).getTime() + HOUR));
            await account.supersede(at(opens));
            account.subscription.billingAnchorDay = 3;
            account.roll(at(opens), at(plan[0][1]));
            const monthly = cycle.toLowerCase();
            await account.contract({
                effectiveFrom: at(opens),
                lineItems: [
                    line('plan', 'STANDARD', PRICE[cycle].plan, { billingCycle: monthly }),
                    line('bundle', 'DMS', PRICE[cycle].dms, {
                        billingCycle: monthly,
                        sourceVersionId: 'bv-dms',
                    }),
                ],
            });
            await account.renew(new Date(at(opens).getTime() + HOUR));
            await account.renew(new Date(at(plan.at(-1)[0]).getTime() + 2 * HOUR));

            assert.deepEqual(tenant.charged('plan', ended), plan);
            assert.deepEqual(tenant.charged('bundle', ended), dms);
        });
    }
});

// The subscription is paid from 1 January 2026 and turns yearly on 16 April: DMS
// is paid to 1 May, and runs from there to the 16th, 15 of the 30 days since 16 April.
// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('what comes off the short period of an add-on', () => {
    const turnedYearly = async (lines, { withdrawn = false, on = '2026-04-16' } = {}) => {
        const tenant = await followed({ dms: true, lines });
        if (withdrawn) {
            tenant.account.toldOfWithdrawal({
                id: 'fw-1',
                featureKey: 'DMS',
                effectiveFrom: utc('2026-05-06'),
                liftedFrom: utc('2026-05-26'),
                liftedAt: START_OF_THE_YEAR,
            });
        }
        await tenant.change(on, 'paysBy', 'YEARLY');
        const contract = await tenant.contractAt(utc(on));
        const { off } = await tenant.askedUnder(contract);
        const of = (start) =>
            sumOf(tenant.account.ledger.rows.filter((row) => +row.periodStart === +utc(start)));
        return { contract, off, inMay: [of('2026-05-01'), of('2026-05-16')] };
    };
    const START_OF_THE_YEAR = utc('2026-01-01');

    // The contract counts DMS for twelve whole months, and a discount for as many of them.
    // [what, the discounts, what DMS costs in both periods, what the account takes off, what the
    // contract does, by its line]
    for (const [what, lines, inMay, takenOff, named] of [
        [
            'a promotion that runs to the end of May takes its half, and then all of itself',
            [{ ...agreed(onDms(6, 5)), sourceKey: 'promotion-DMS' }],
            [4.5, 9],
            9,
            { 'promotion-DMS': 12 },
        ],
        [
            'a price held until June holds half the difference, and then all of it',
            [dmsHeld(4, '2026-06-01')],
            [5.5, 11],
            6,
            { 'retirement-hold:r-1': 8 },
        ],
        [
            'both together',
            [{ ...agreed(onDms(6, 5)), sourceKey: 'promotion-DMS' }, dmsHeld(4, '2026-06-01')],
            [2.5, 5],
            15,
            { 'promotion-DMS': 12, 'retirement-hold:r-1': 8 },
        ],
        [
            'a promotion worth more than DMS takes what the period costs, and no more',
            [{ ...agreed(onDms(20, 5)), sourceKey: 'promotion-DMS' }],
            [0, 0],
            22.5,
            { 'promotion-DMS': 30 },
        ],
        [
            'a promotion that makes DMS free all year leaves nothing of it',
            [{ ...agreed(onDms(15, 24)), sourceKey: 'promotion-DMS' }],
            [0, 0],
            172.5,
            { 'promotion-DMS': 180 },
        ],
        [
            'a promotion that runs all year leaves 9 of each month',
            [{ ...agreed(onDms(6, 24)), sourceKey: 'promotion-DMS' }],
            [4.5, 9],
            69,
            { 'promotion-DMS': 72 },
        ],
    ]) {
        test(`${what}, in the account and in the contract`, async () => {
            const { contract, off, inMay: asked } = await turnedYearly(lines);
            assert.deepEqual(asked, inMay);
            assert.equal(off, takenOff);
            const stated = Object.values(named).reduce((sum, one) => sum + one, 0);
            assert.equal(contract.priceSnapshot.totalNet, 490 + 12 * 15 - stated);
            assert.deepEqual(Object.keys(namedBy(contract)), Object.keys(named));
        });
    }

    for (const on of ['2026-04-02', '2026-04-30']) {
        test(`DMS free all year is stated at nothing, the plan turned yearly on ${on}`, async () => {
            const { contract } = await turnedYearly([agreed(onDms(15, 24))], { on });
            assert.equal(contract.priceSnapshot.totalNet, 490);
        });
    }

    test('a feature withdrawn takes off the days it is missing in, at their share', async () => {
        const { contract, off, inMay } = await turnedYearly(
            [reductionLine({ net: 6, on: 'dms' })],
            {
                withdrawn: true,
            },
        );
        // From the 6th: 10 of 30 days in the short period; to the 26th: 10 of 31 in the next.
        assert.deepEqual(inMay, [7.5 - 2, 15 - 1.94]);
        assert.equal(off, 3.94);
        // The contract: 10 of the 15 days of the short period, of the 6 for a whole one.
        assert.equal(contract.priceSnapshot.totalNet, 490 + 12 * 15 - 4 - 1.94);
    });

    test('DMS free and billed with a plan that turned yearly is stated at nothing, in a year of its price', async () => {
        const tenant = await followed({ dms: true, lines: [agreed(onDms(15, 24))] });
        await tenant.chargedUntil(utc('2026-04-16'));
        const [booking] = tenant.account.bookings;
        Object.assign(booking, { bundleVersionId: 'bv-dms-by-the-year', billingCycle: 'YEARLY' });
        await tenant.change('2026-04-16', 'paysBy', 'YEARLY');
        const contract = await tenant.contractAt(utc('2026-04-16'));
        const { priceNet } = contract.lineItems.find(({ kind }) => kind === 'bundle');
        assert.equal(priceNet, 150);
        assert.equal(contract.priceSnapshot.totalNet, 490);
    });

    // Plan and DMS are paid from 31 January. DMS is rolled on to 31 March before the
    // plan moves down on 28 February and is billed on the 28th from then on. So the
    // month of the plan a contract of 15 March prices, from the 28th, has DMS from
    // the 31st on alone.
    for (const [what, discount, by, total] of [
        ['a promotion that makes DMS free', agreed(onDms(15, 14)), 0, 29],
        ['a feature withdrawn', reductionLine({ net: 10, on: 'dms' }), 10, 34],
    ]) {
        test(`a contract by the month counts it as a whole month, ${what}: ${total}`, async () => {
            const [since, moved] = [utc('2026-01-31'), utc('2026-02-28')];
            const month = { startedAt: since, currentPeriodStart: since, currentPeriodEnd: moved };
            const account = anAccount({ subscription: { ...month, billingAnchorDay: 31 } });
            const { subscription } = account;
            const booking = account.book({ bundleVersionId: 'bv-dms', createdAt: since, ...month });
            if (by > 0) {
                withdrawnFrom(account, { from: since, net: by, on: 'dms', cycle: 'monthly' });
            }
            const conclude = (effectiveFrom, plan, priceNet) => {
                Object.assign(subscription, { plan, planVersion: { id: plan, planId: plan } });
                const planLine = line('plan', plan, priceNet, {
                    sourceVersionId: plan,
                    featuresSnapshot: ['EXPORT'],
                });
                return account.contracts.create({
                    ...account.contractData({
                        effectiveFrom,
                        lineItems: [planLine, DMS, discount],
                    }),
                    originalPlanVersionId: plan,
                    entitlementSnapshot: { plan, quotas: {}, features: ['EXPORT'] },
                });
            };
            await conclude(since, 'STANDARD', 49);
            await account.charge(since);
            booking.currentPeriodStart = moved;
            booking.currentPeriodEnd = utc('2026-03-31');
            await account.supersede(moved);
            subscription.billingAnchorDay = 28;
            account.roll(moved, utc('2026-03-28'));
            await conclude(moved, 'LITE', 29);
            await account.charge(moved);

            await refreshed(account, { at: utc('2026-03-15'), ledger: account.ledger });
            const contract = await account.contracts.findActiveByTenantId('t1', utc('2026-03-15'));
            assert.equal(contract.priceSnapshot.totalNet, total);
        });
    }

    test('a contract written before the renewal ran counts from where the short period ends', async () => {
        const lines = [{ ...agreed(onDms(6, 5)), sourceKey: 'promotion-DMS' }];
        const tenant = await followed({ dms: true, lines });
        await tenant.change('2026-04-16', 'paysBy', 'YEARLY');
        await tenant.freezeAt(utc('2026-05-10'));
        // The period from 16 May is still promoted; one from 16 June would not be.
        const contract = await tenant.contractAt(utc('2026-05-10'));
        assert.deepEqual(Object.keys(namedBy(contract)), ['promotion-DMS']);
    });
});

// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
// @requirement SC-BUN-050 — A booking's move and its contract are one, and its periods from the date wait for both
describe('the day an add-on retirement is told for, the plan moved to another day', () => {
    const subscription = {
        plan: 'STANDARD',
        status: 'ACTIVE',
        billingCycle: 'YEARLY',
        trialEndsAt: null,
        startedAt: at('2026-11-01'),
        currentPeriodStart: at('2026-11-16'),
        currentPeriodEnd: at('2027-11-16'),
        billingAnchorDay: 16,
        billingTimeZone: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
    };
    const booking = {
        billingCycle: 'MONTHLY',
        currentPeriodEnd: at('2026-12-01'),
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingVersionEffectiveAt: null,
    };
    const toldOn = (day, sub, overrides = {}) =>
        iso(
            bundleRetirementReach(
                { ...booking, ...overrides },
                { ...subscription, ...sub },
                at(day),
                'UTC',
                [],
            ).effectiveAt,
        );

    test('by the month, it is the plan’s day', () => {
        assert.equal(toldOn('2026-11-20'), '2027-03-16');
    });

    test('by the year, it is the end of the plan’s year and not of a year of its own', () => {
        assert.equal(toldOn('2026-11-20', {}, { billingCycle: 'YEARLY' }), '2027-11-16');
    });

    test('a change still to come moves it from the period after the one it lands in', () => {
        const monthly = {
            billingCycle: 'MONTHLY',
            billingAnchorDay: 1,
            currentPeriodStart: at('2026-11-01'),
            currentPeriodEnd: at('2026-12-01'),
            pendingPlan: 'PRO',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: at('2027-02-10'),
        };
        // In the period it lands in, to 1 March; then up to the plan's new day.
        assert.equal(toldOn('2026-11-30', monthly), '2027-03-01');
        assert.equal(toldOn('2026-12-05', monthly), '2027-03-10');
    });

    test('a year that opens in the hour the clocks skip later: the moment its months end, to the minute', () => {
        const timeZone = 'Europe/Berlin';
        // 02:30 on 28 February; on 28 March there is no 02:30.
        const opens = at('2027-02-28T01:30');
        const ends = at('2028-02-28T01:30');
        const scheduled = {
            ...subscription,
            billingCycle: 'MONTHLY',
            billingAnchorDay: 28,
            billingTimeZone: timeZone,
            currentPeriodStart: at('2027-01-28T01:30'),
            currentPeriodEnd: opens,
            pendingPlan: 'PRO',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: opens,
        };
        const { effectiveAt } = bundleRetirementReach(
            { ...booking, currentPeriodEnd: opens },
            scheduled,
            at('2027-02-01'),
            timeZone,
            [],
        );

        const once = { calendar: { timeZone, anchorDay: 28 }, currentPeriodEnd: ends };
        let renewed = opens;
        while (renewed < at('2027-05-01')) renewed = bundleNextPeriodEnd(renewed, 'MONTHLY', once);
        assert.equal(renewed.toISOString(), '2027-05-28T00:30:00.000Z');
        assert.equal(effectiveAt.toISOString(), renewed.toISOString());
    });
});

// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
// @requirement SC-BUN-002 — An add-on's periods end on the day the plan's do
describe('the next end of an add-on’s period, whatever day the one before it ended on', () => {
    const ZONES = ['UTC', 'Europe/Berlin'];
    const dayIn = (timeZone) => {
        const format = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' });
        return (moment) => format.format(moment);
    };
    const DAYS_OF_A_LEAP_YEAR = Array.from(
        { length: 366 },
        (_, index) => new Date(utc('2028-01-01').getTime() + index * DAY),
    );
    const lengthIn = (days) => (a, b) => Math.round((utc(days(b)) - utc(days(a))) / DAY);

    for (const timeZone of ZONES) {
        for (const [cycle, longest] of [
            ['MONTHLY', 31],
            ['YEARLY', 366],
        ]) {
            test(`${cycle.toLowerCase()} in ${timeZone}: the plan’s next day, never later than a whole cycle`, () => {
                const days = dayIn(timeZone);
                const between = lengthIn(days);
                for (let anchorDay = 1; anchorDay <= 31; anchorDay += 1) {
                    // Half past two in Berlin in winter, an hour the clocks skip in March.
                    const lastDay = Math.min(anchorDay, 30);
                    const currentPeriodEnd = new Date(Date.UTC(2028, 10, lastDay, 1, 30));
                    const calendar = resolvePlanCalendar({
                        billingAnchorDay: anchorDay,
                        billingTimeZone: timeZone,
                    });
                    const plan = { calendar, currentPeriodEnd };
                    for (const boundary of DAYS_OF_A_LEAP_YEAR) {
                        const end = bundleNextPeriodEnd(boundary, cycle, plan);
                        const what = `from ${days(boundary)} to the ${anchorDay}`;
                        const length = between(boundary, end);
                        assert.ok(length >= 1 && length <= longest, `${what}: ${length} days`);
                        const [year, month, day] = days(end).split('-').map(Number);
                        const lastOfItsMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
                        assert.equal(day, Math.min(anchorDay, lastOfItsMonth), what);
                        if (cycle === 'YEARLY') assert.equal(month, 11, what);
                        // The one after it is a whole cycle, and the plan's day before it is passed.
                        const next = bundleNextPeriodEnd(end, cycle, plan);
                        assert.ok(between(end, next) >= (cycle === 'YEARLY' ? 365 : 28), what);
                    }
                }
            });
        }
    }
});
