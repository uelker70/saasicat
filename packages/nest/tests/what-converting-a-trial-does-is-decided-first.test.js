// Converting a trial is decided before anything is written: refused with a
// code, converted before, or the whole of it — from when it is paid, on which
// plan, under which contract, and what becomes of each add-on. The decision is
// a function of what was read; what the subscriber is charged for it is read
// off the platform's own journal, with the decision carried out in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BILLING_ERROR_CODES } from '@saasicat/core';

import { computeNextBundlePeriod, decideTrialConversion } from '../dist/billing/index.js';

import {
    NEXT_MONTH,
    NEXT_YEAR,
    PLANS,
    TRIAL_ENDED,
    agreedAt,
    booked,
    carriedOut,
    chargedFor,
    contractOn,
    decided,
    firstInvoiceOf,
    hoursAfter,
    planLine,
    scheduled,
    secondsAfter,
    trialOn,
    trialRead,
} from './helpers/a-trial-to-convert.js';
import { discountLine, line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn } from './helpers/covered-add-ons.js';

const { basic, standard, business } = PLANS;
const { calendar, dms } = ADD_ONS;
const IN_THE_TRIAL = utc('2026-11-01');
const TWO_WEEKS_LATE = utc('2026-11-30');
const SIX_WEEKS_LATE = utc('2026-12-28');

/** A refusal as its code and the moments it names. */
const refusalOf = ({ outcome, as, body }) => {
    assert.equal(outcome, 'refused');
    return [as, body.code, body.params];
};

const window = ({ write }) => [write.periodStart, write.periodEnd];

/** Each first period opened, as the booking's add-on and its days. */
const periodsOf = ({ firstPeriods }) =>
    firstPeriods.map(({ subscriptionBundleId, input }) => [
        subscriptionBundleId,
        input.periodStart,
        input.periodEnd,
    ]);

describe('which trials are converted', () => {
    const cancelled = { canceledAt: utc('2026-11-05'), canceledEffectiveAt: TRIAL_ENDED };
    const landed = { canceledAt: utc('2026-12-01'), canceledEffectiveAt: utc('2026-12-16') };
    const now = utc('2027-01-04');
    const refusals = [
        ['no subscription', null, 'not-found', 'SUBSCRIPTION_NOT_FOUND', { tenantId: 't1' }],
        [
            'a trial its tenant cancelled',
            trialOn(standard, cancelled),
            'conflict',
            'TRIAL_CANCELLED',
            { canceledEffectiveAt: TRIAL_ENDED.toISOString() },
        ],
        [
            'an active subscription that never was a trial',
            trialOn(standard, { status: 'ACTIVE', trialEndsAt: null }),
            'conflict',
            'SUBSCRIPTION_IS_NO_TRIAL',
            undefined,
        ],
        [
            'a subscription that waits for sales',
            trialOn(standard, { status: 'PENDING_SALES' }),
            'conflict',
            'SUBSCRIPTION_IS_NO_TRIAL',
            undefined,
        ],
        [
            'a subscription that converted and has ended',
            trialOn(standard, { status: 'ACTIVE', ...landed }),
            'conflict',
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: '2026-12-16T00:00:00.000Z' },
        ],
        [
            'a trial the application ended unbought',
            trialOn(standard, { status: 'CANCELED', ...cancelled }),
            'conflict',
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: TRIAL_ENDED.toISOString() },
        ],
        [
            'a subscription marked as ended, with no day recorded',
            trialOn(standard, { status: 'CANCELED' }),
            'conflict',
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: null },
        ],
        [
            'a trial that records no end',
            trialOn(standard, { trialEndsAt: null }),
            'conflict',
            'TRIAL_STILL_RUNNING',
            { trialEndsAt: null },
        ],
    ];
    for (const [what, subscription, as, code, params] of refusals) {
        test(`${what} is refused with ${code}`, () => {
            assert.equal(BILLING_ERROR_CODES[code], code);
            assert.deepEqual(refusalOf(decided({ subscription }, { now })), [as, code, params]);
        });
    }

    test('a trial cancelled while it runs is refused as cancelled, since no later call converts it', () => {
        const subscription = trialOn(standard, cancelled);
        const [, code] = refusalOf(decided({ subscription }, { now: utc('2026-11-10') }));
        assert.equal(code, 'TRIAL_CANCELLED');
    });

    const around = [
        ['a second before it ends', -1, 'refused'],
        ['at the moment it ends', 0, 'converts'],
        ['a second after it ended', 1, 'converts'],
    ];
    for (const [when, seconds, outcome] of around) {
        test(`${when}, a trial ${outcome === 'refused' ? 'is refused' : 'converts'}`, () => {
            const answer = decided({}, { now: secondsAfter(TRIAL_ENDED, seconds) });
            assert.equal(answer.outcome, outcome);
            if (outcome === 'converts') return assert.deepEqual(answer.start, TRIAL_ENDED);
            const trialEndsAt = TRIAL_ENDED.toISOString();
            assert.deepEqual(refusalOf(answer), [
                'conflict',
                'TRIAL_STILL_RUNNING',
                { trialEndsAt },
            ]);
        });
    }

    const converted = [
        ['active', {}],
        ['with a payment overdue', { status: 'PAST_DUE' }],
        ['cancelled for a later day', { canceledAt: now, canceledEffectiveAt: utc('2027-01-16') }],
    ];
    for (const [what, columns] of converted) {
        test(`a trial converted before, ${what}, is answered with what stands`, () => {
            const contract = contractOn(standard);
            const subscription = trialOn(standard, { status: 'ACTIVE', ...columns });
            // Named out of range on purpose: a repeated call is harmless whatever it names.
            const asked = { now, from: utc('2026-10-01') };
            assert.deepEqual(decided({ subscription, contracts: [contract] }, asked), {
                outcome: 'converted-before',
                contract,
            });
            assert.deepEqual(decided({ subscription, contracts: null }, asked).contract, null);
        });
    }
});

describe('from when a converted trial is paid', () => {
    const now = TWO_WEEKS_LATE;
    const range = { earliest: TRIAL_ENDED.toISOString(), latest: now.toISOString() };
    const named = [
        ['a second before the trial’s end', secondsAfter(TRIAL_ENDED, -1), false],
        ['the trial’s end', TRIAL_ENDED, true],
        ['a second after it', secondsAfter(TRIAL_ENDED, 1), true],
        ['a second before the call', secondsAfter(now, -1), true],
        ['the moment of the call', now, true],
        ['a second after the call', secondsAfter(now, 1), false],
    ];
    for (const [what, from, holds] of named) {
        test(`${what}, named by the application, ${holds ? 'holds' : 'is refused'}`, () => {
            const answer = decided({}, { from, now });
            if (holds) return assert.deepEqual(answer.start, from);
            const params = { from: from.toISOString(), ...range };
            assert.deepEqual(refusalOf(answer), [
                'conflict',
                'TRIAL_CONVERSION_START_OUT_OF_RANGE',
                params,
            ]);
        });
    }

    test('two weeks late, it is paid from the trial’s end, and from the run where the application names it', async () => {
        const late = await firstInvoiceOf({}, { now });
        assert.deepEqual(late, [['STANDARD', '2026-11-16', '2026-12-16', 49]]);
        const fromTheRun = await firstInvoiceOf({}, { now, from: now });
        assert.deepEqual(fromTheRun, [['STANDARD', '2026-11-30', '2026-12-30', 49]]);
    });

    const begins = utc('2026-11-20');
    const later = { contracts: [contractOn(standard, { effectiveFrom: begins })] };
    test('a contract that begins later holds the conversion back until its first moment', () => {
        assert.deepEqual(refusalOf(decided(later, { now: secondsAfter(begins, -1) })), [
            'conflict',
            'TRIAL_CONTRACT_NOT_BEGUN',
            { effectiveFrom: begins.toISOString() },
        ]);
        for (const seconds of [0, 1]) {
            const answer = decided(later, { now: secondsAfter(begins, seconds) });
            assert.deepEqual(answer.start, begins);
            assert.equal(answer.contract.kind, 'stays');
        }
    });

    test('a moment named before the contract begins gives way to it, and one after it holds', () => {
        const asked = (from) => decided(later, { now, from }).start;
        assert.deepEqual(asked(utc('2026-11-18')), begins);
        assert.deepEqual(asked(utc('2026-11-25')), utc('2026-11-25'));
    });

    test('a contract that replaced one for the same plan since the trial ended defers nothing', async () => {
        const replacedOn = utc('2026-11-25');
        const contracts = [
            contractOn(standard, { status: 'superseded', effectiveUntil: replacedOn }),
            contractOn(standard, { id: 'contract-2', effectiveFrom: replacedOn }),
        ];
        const answer = decided({ contracts }, { now });
        assert.deepEqual(answer.start, TRIAL_ENDED);
        assert.equal(answer.contract.kind, 'stays');
        assert.deepEqual(await firstInvoiceOf({ contracts }, { now }), [
            ['STANDARD', '2026-11-16', '2026-12-16', 49],
        ]);
    });

    test('a contract replaced since that was for another plan prices nothing before its successor', async () => {
        const replacedOn = utc('2026-11-25');
        const contracts = [
            contractOn(business, { status: 'superseded', effectiveUntil: replacedOn }),
            contractOn(standard, { id: 'contract-2', effectiveFrom: replacedOn }),
        ];
        assert.deepEqual(await firstInvoiceOf({ contracts }, { now }), [
            ['STANDARD', '2026-11-25', '2026-12-25', 49],
        ]);
    });

    test('a contract replaced before it began agreed to nothing', () => {
        const contracts = [
            contractOn(standard, { status: 'superseded', effectiveUntil: TRIAL_ENDED }),
            contractOn(standard, { id: 'contract-2', effectiveFrom: begins }),
        ];
        assert.deepEqual(decided({ contracts }, { now }).start, begins);
    });
});

describe('the first paid period of a converted trial', () => {
    test('without a contract, the first is written and one month is charged', async () => {
        const answer = decided({});
        assert.deepEqual(answer.write, {
            trialEndsAt: TRIAL_ENDED,
            expectedPlanVersionId: 'pv-standard',
            planId: 'STANDARD',
            cycle: 'MONTHLY',
            planVersionId: 'pv-standard',
            periodStart: TRIAL_ENDED,
            periodEnd: NEXT_MONTH,
            timeZone: 'UTC',
        });
        assert.deepEqual(answer.contract, {
            kind: 'first',
            from: TRIAL_ENDED,
            namesBookings: [],
            agreement: undefined,
        });
        assert.deepEqual(await firstInvoiceOf({}), [['STANDARD', '2026-11-16', '2026-12-16', 49]]);
    });

    const monthEnds = [
        ['UTC', '2027-01-31T00:00:00.000Z', '2027-02-28T00:00:00.000Z'],
        // Half past midnight on the 31st in Berlin, the 30th in UTC.
        ['Europe/Berlin', '2027-01-30T23:30:00.000Z', '2027-02-27T23:30:00.000Z'],
    ];
    for (const [timeZone, endedAt, until] of monthEnds) {
        test(`a trial that ends on 31 January in ${timeZone} is billed to 28 February, its add-on with it`, () => {
            const trialEndsAt = new Date(endedAt);
            const read = {
                subscription: trialOn(standard, { trialEndsAt }),
                bookings: [booked(calendar)],
                timeZone,
            };
            const answer = decided(read, { now: trialEndsAt });
            assert.deepEqual(window(answer), [trialEndsAt, new Date(until)]);
            assert.equal(answer.write.timeZone, timeZone);
            assert.deepEqual(periodsOf(answer), [
                ['booking-bv-calendar', trialEndsAt, new Date(until)],
            ]);
        });
    }

    test('an installation that binds no version names none, and compares a contract by plan and rhythm', () => {
        const contracts = [
            contractOn(standard, { lineItems: [planLine({ ...standard, id: 'v0' })] }),
        ];
        const answer = decided({ bindsPlanVersion: false, contracts });
        assert.equal(answer.write.expectedPlanVersionId, null);
        assert.equal(answer.write.planVersionId, null);
        assert.equal(answer.contract.kind, 'stays');
    });

    test('an installation that keeps no contracts converts without one', () => {
        const answer = decided({ contracts: null, bookings: [booked(calendar)] });
        assert.deepEqual(answer.contract, { kind: 'none' });
        assert.equal(answer.firstPeriods.length, 1);
    });
});

describe('the plan a converted trial is paid on', () => {
    test('changed in the trial, it is the only one charged, under a successor of the contract', async () => {
        const read = { subscription: trialOn(business), contracts: [contractOn(standard)] };
        const { contract } = decided(read);
        assert.deepEqual(
            [contract.kind, contract.contract.id, contract.from, contract.agreement],
            ['succeeded', 'contract-1', TRIAL_ENDED, 'kept'],
        );
        assert.deepEqual(await firstInvoiceOf(read), [
            ['BUSINESS', '2026-11-16', '2026-12-16', 89],
        ]);
    });

    for (const [when, from] of [
        ['from the trial’s end', TRIAL_ENDED],
        ['from the run an hour later', hoursAfter(TRIAL_ENDED, 1)],
    ]) {
        test(`changed in the trial, it keeps the promotion the offer agreed, paid ${when}`, async () => {
            const promotions = [{ id: 'p', type: 'intro', value: 2, resolvedAmountNet: 20 }];
            const discount = discountLine(20, { promotions });
            const read = {
                subscription: trialOn(business),
                contracts: [contractOn(standard, { lines: [discount] })],
            };
            const { contract } = decided(read, { from });
            // Once in force, a contract has agreed to its discount for good.
            assert.deepEqual(contract.discountsCarried, from === TRIAL_ENDED ? [discount] : []);
            const nets = (await firstInvoiceOf(read, { from })).map((charge) => charge.at(-1));
            assert.deepEqual(
                nets.sort((a, b) => a - b),
                [-20, 89],
            );
        });
    }

    test('a contract in force since the sign-up is succeeded at the start of paid time', () => {
        const contracts = [contractOn(standard, { effectiveFrom: IN_THE_TRIAL })];
        const asked = { now: TWO_WEEKS_LATE, from: TWO_WEEKS_LATE };
        const { contract } = decided({ subscription: trialOn(business), contracts }, asked);
        assert.deepEqual([contract.kind, contract.from], ['succeeded', TWO_WEEKS_LATE]);
    });

    test('a contract for another version of the plan is succeeded too', () => {
        const contracts = [contractOn({ ...standard, id: 'pv-standard-0' })];
        assert.equal(decided({ contracts }).contract.kind, 'succeeded');
    });

    test('a contract whose plan line names no version stays', () => {
        const lineItems = [line('plan', 'STANDARD', 49)];
        const contracts = [contractOn(standard, { lineItems })];
        assert.equal(decided({ contracts }).contract.kind, 'stays');
    });

    const landsOn = [
        ['the trial’s end', TRIAL_ENDED],
        ['a day the trial was shortened from', utc('2026-11-20')],
    ];
    for (const [what, pendingEffectiveAt] of landsOn) {
        test(`a smaller plan scheduled in the trial for ${what} is the only one charged`, async () => {
            const read = {
                subscription: trialOn(standard, scheduled(basic, { pendingEffectiveAt })),
                contracts: [contractOn(standard)],
            };
            const { write, contract } = decided(read);
            assert.deepEqual(
                [write.planId, write.planVersionId, write.expectedPlanVersionId],
                ['BASIC', 'pv-basic', 'pv-standard'],
            );
            assert.equal(contract.kind, 'succeeded');
            assert.deepEqual(contract.agreement, agreedAt(utc('2026-11-05')));
            assert.deepEqual(await firstInvoiceOf(read), [
                ['BASIC', '2026-11-16', '2026-12-16', 19],
            ]);
        });
    }

    test('a scheduled change of rhythm keeps the version bound, and the new rhythm keeps no days of notice', async () => {
        const yearly = {
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: TRIAL_ENDED,
        };
        const read = {
            subscription: trialOn(standard, yearly),
            contracts: [contractOn(standard)],
        };
        const { write, contract } = decided(read);
        assert.deepEqual([write.planVersionId, write.cycle], ['pv-standard', 'YEARLY']);
        assert.deepEqual([contract.kind, contract.agreement], ['succeeded', undefined]);
        assert.deepEqual(await firstInvoiceOf(read), [
            ['STANDARD', '2026-11-16', '2027-11-16', 490],
        ]);
    });

    test('a scheduled change whose version was not read is an error, not a plan with nothing in it', () => {
        const subscription = trialOn(standard, scheduled(basic));
        assert.throws(() => decided({ subscription, changeBinds: null }), /was not read/);
    });
});

describe('the add-ons of a converted trial', () => {
    test('one booked in the trial is in the first contract, and on the invoice of the plan', async () => {
        const read = { bookings: [booked(calendar)] };
        const { contract, firstPeriods } = decided(read);
        assert.deepEqual(contract.namesBookings, ['booking-bv-calendar']);
        assert.deepEqual(contract.agreement, agreedAt(utc('2026-11-12')));
        assert.deepEqual(firstPeriods, [
            {
                subscriptionBundleId: 'booking-bv-calendar',
                input: {
                    subscriptionId: 'sub-1',
                    whileCancellation: { canceledAt: null, canceledEffectiveAt: null },
                    periodStart: TRIAL_ENDED,
                    periodEnd: NEXT_MONTH,
                },
            },
        ]);
        assert.deepEqual(await firstInvoiceOf(read), [
            ['STANDARD', '2026-11-16', '2026-12-16', 49],
            ['Calendar', '2026-11-16', '2026-12-16', 10],
        ]);
    });

    test('a contract that misses one is continued line for line, its discount with it', async () => {
        const promotions = [{ id: 'p', type: 'intro', value: 6, resolvedAmountNet: 20 }];
        const contracts = [contractOn(standard, { lines: [discountLine(20, { promotions })] })];
        const read = { contracts, bookings: [booked(calendar)] };
        const { contract } = decided(read);
        assert.equal(contract.kind, 'continued');
        assert.deepEqual(contract.from, TRIAL_ENDED);
        assert.deepEqual(
            contract.lineItems.map((one) => [one.kind, one.priceNet]),
            [
                ['plan', 49],
                ['discount', -20],
                ['bundle', 10],
            ],
        );
        const net = (await firstInvoiceOf(read)).map((charge) => charge.at(-1));
        assert.deepEqual(
            net.sort((a, b) => a - b),
            [-20, 10, 49],
        );
    });

    test('a contract that names each of them stays, at the price it agreed whatever the catalogue asks', async () => {
        const contracts = [contractOn(standard, { addOns: [calendar] })];
        const noLongerPriced = { ...calendar, monthlyNet: null };
        const read = { contracts, bookings: [booked(noLongerPriced)] };
        assert.deepEqual(decided(read).contract, { kind: 'stays', contract: contracts[0] });
        const [, addOnCharge] = await firstInvoiceOf(read);
        assert.equal(addOnCharge.at(-1), 10);
    });

    test('a contract whose add-on line names no version stays, rather than naming the add-on twice', () => {
        const contracts = [contractOn(standard, { lines: [line('bundle', 'CALENDAR', 10)] })];
        const read = { contracts, bookings: [booked(calendar)] };
        assert.equal(decided(read).contract.kind, 'stays');
    });

    test('a monthly one beside a yearly plan is billed by the month', async () => {
        const read = {
            subscription: trialOn(standard, { billingCycle: 'YEARLY' }),
            bookings: [booked(calendar)],
        };
        const answer = decided(read);
        assert.deepEqual(window(answer), [TRIAL_ENDED, NEXT_YEAR]);
        assert.deepEqual(periodsOf(answer), [['booking-bv-calendar', TRIAL_ENDED, NEXT_MONTH]]);
        assert.deepEqual(await firstInvoiceOf(read), [
            ['STANDARD', '2026-11-16', '2027-11-16', 490],
            ['Calendar', '2026-11-16', '2026-12-16', 10],
        ]);
    });

    test('six weeks late, each first period is one month, as a renewal on time would have found it', async () => {
        const read = { bookings: [booked(calendar)] };
        const answer = decided(read, { now: SIX_WEEKS_LATE });
        assert.deepEqual(window(answer), [TRIAL_ENDED, NEXT_MONTH]);
        const plan = {
            billingCycle: 'MONTHLY',
            billingAnchorDay: 16,
            billingTimeZone: 'UTC',
            endsAt: null,
            currentPeriodStart: TRIAL_ENDED,
            currentPeriodEnd: NEXT_MONTH,
        };
        const joined = computeNextBundlePeriod(read.bookings[0].booking, plan, TRIAL_ENDED);
        assert.deepEqual(periodsOf(answer), [
            ['booking-bv-calendar', joined.currentPeriodStart, joined.currentPeriodEnd],
        ]);
        assert.deepEqual(await firstInvoiceOf(read, { now: SIX_WEEKS_LATE }), [
            ['STANDARD', '2026-11-16', '2026-12-16', 49],
            ['Calendar', '2026-11-16', '2026-12-16', 10],
        ]);
    });

    test('one booked after the trial ended is paid from its booking, not from before it', async () => {
        const startedAt = utc('2026-12-01');
        const read = { bookings: [booked(calendar, { startedAt })] };
        const asked = { now: SIX_WEEKS_LATE };
        assert.deepEqual(periodsOf(decided(read, asked)), [
            ['booking-bv-calendar', startedAt, NEXT_MONTH],
        ]);
        // Fifteen of the thirty days to the plan's next day.
        assert.deepEqual((await firstInvoiceOf(read, asked))[1], [
            'Calendar',
            '2026-12-01',
            '2026-12-16',
            5,
        ]);
    });

    test('one booked after the plan’s first period ended runs to the plan’s next day', () => {
        const startedAt = utc('2026-12-20');
        const read = { bookings: [booked(calendar, { startedAt })] };
        assert.deepEqual(periodsOf(decided(read, { now: SIX_WEEKS_LATE })), [
            ['booking-bv-calendar', startedAt, utc('2027-01-16')],
        ]);
    });

    test('one with a period already, or billed with its plan, is given none', () => {
        const period = { currentPeriodStart: TRIAL_ENDED, currentPeriodEnd: NEXT_MONTH };
        for (const columns of [period, { billingCycle: null }]) {
            const bookings = [booked(calendar, columns)];
            assert.deepEqual(decided({ bookings }).firstPeriods, []);
        }
    });

    test('the first periods come in the order of the bookings, however they were read', () => {
        const bookings = [booked(dms, { id: 'b2' }), booked(calendar, { id: 'b1' })];
        assert.deepEqual(
            decided({ bookings }).firstPeriods.map((one) => one.subscriptionBundleId),
            ['b1', 'b2'],
        );
    });
});

describe('an add-on cancelled in the trial', () => {
    const cancelledFor = (canceledEffectiveAt) =>
        booked(calendar, { canceledAt: utc('2026-11-13'), canceledEffectiveAt });

    const ends = [
        ['a second before paid time begins', secondsAfter(TRIAL_ENDED, -1), false],
        ['as paid time begins', TRIAL_ENDED, false],
        ['a second after paid time began', secondsAfter(TRIAL_ENDED, 1), true],
    ];
    for (const [when, end, runs] of ends) {
        test(`ending ${when}, it is ${runs ? 'charged until then' : 'neither charged nor named'}`, () => {
            const { contract, firstPeriods, addOnsEnding } = decided({
                bookings: [cancelledFor(end)],
            });
            assert.deepEqual(contract.namesBookings, runs ? ['booking-bv-calendar'] : []);
            assert.deepEqual(
                firstPeriods.map(({ input }) => [input.periodEnd, input.whileCancellation]),
                runs ? [[end, { canceledAt: utc('2026-11-13'), canceledEffectiveAt: end }]] : [],
            );
            assert.deepEqual(addOnsEnding, []);
        });
    }

    test('a contract that named it leaves it out once it ends as paid time begins', () => {
        const contracts = [contractOn(standard, { addOns: [calendar] })];
        const { contract } = decided({ contracts, bookings: [cancelledFor(TRIAL_ENDED)] });
        assert.equal(contract.kind, 'continued');
        assert.deepEqual(
            contract.lineItems.map((one) => one.kind),
            ['plan'],
        );
    });

    const tenDaysOn = utc('2026-11-26');
    for (const [when, now] of [
        ['on time', hoursAfter(TRIAL_ENDED, 1)],
        ['after it had ended', TWO_WEEKS_LATE],
    ]) {
        test(`for ten days into paid time, converted ${when}, it is charged for those ten days`, async () => {
            const read = { bookings: [cancelledFor(tenDaysOn)] };
            assert.deepEqual(decided(read, { now }).contract.namesBookings, [
                'booking-bv-calendar',
            ]);
            const [plan, addOnCharge] = await firstInvoiceOf(read, { now });
            assert.deepEqual(plan, ['STANDARD', '2026-11-16', '2026-12-16', 49]);
            const [addOnName, from, until, net] = addOnCharge;
            assert.deepEqual([addOnName, from, until], ['Calendar', '2026-11-16', '2026-11-26']);
            assert.ok(net > 0 && net < 10, `a share of the month, not ${net}`);
        });
    }
});

describe('an add-on the plan paid for includes whole', () => {
    const intoBusiness = {
        subscription: trialOn(standard, scheduled(business)),
        bookings: [booked(dms)],
    };

    test('ends as paid time begins, without a refusal and without a charge', async () => {
        const { addOnsEnding, firstPeriods, contract } = decided(intoBusiness);
        assert.deepEqual(addOnsEnding, [
            {
                subscriptionBundleId: 'booking-bv-dms',
                bundleName: 'DMS',
                coveredBy: 'Business',
                readOn: {
                    bundleVersionId: 'bv-dms',
                    pendingBundleVersionId: null,
                    pendingVersionEffectiveAt: null,
                },
            },
        ]);
        assert.deepEqual([firstPeriods, contract.namesBookings], [[], []]);
        assert.deepEqual(await firstInvoiceOf(intoBusiness), [
            ['BUSINESS', '2026-11-16', '2026-12-16', 89],
        ]);
    });

    test('its line leaves a contract that stays for the plan', async () => {
        const read = {
            subscription: trialOn(business),
            contracts: [contractOn(business, { addOns: [dms] })],
            bookings: [booked(dms)],
        };
        const { contract, addOnsEnding } = decided(read);
        assert.equal(addOnsEnding.length, 1);
        assert.deepEqual([contract.kind, contract.lineItems.length], ['continued', 1]);
        assert.deepEqual(await firstInvoiceOf(read), [
            ['BUSINESS', '2026-11-16', '2026-12-16', 89],
        ]);
    });

    test('held by the plan and another add-on together, it ends, and the other stays', () => {
        const { addOnsEnding, firstPeriods } = decided({
            subscription: trialOn(business),
            bookings: [
                booked(ADD_ONS.premium),
                booked(addOn('bv-audit', 'Audit', ['CALENDAR', 'AUDIT'], 5)),
            ],
        });
        assert.deepEqual(
            addOnsEnding.map((one) => [one.bundleName, one.coveredBy]),
            [['Premium Allround', 'Business, Audit']],
        );
        assert.deepEqual(
            firstPeriods.map((one) => one.subscriptionBundleId),
            ['booking-bv-audit'],
        );
    });

    test('one that adds to a quota stays, and is charged', () => {
        const { addOnsEnding, firstPeriods } = decided({
            subscription: trialOn(business),
            bookings: [booked(ADD_ONS.dmsPlus)],
        });
        assert.deepEqual([addOnsEnding.length, firstPeriods.length], [0, 1]);
    });

    test('what another is about to give up holds nothing', () => {
        const premium = { ...ADD_ONS.premium, monthlyNet: '5.00' };
        const read = (keeps) => ({
            bookings: [booked(dms), booked(premium, { keeps })],
        });
        const endingWith = (keeps) =>
            decided(read(keeps)).addOnsEnding.map((one) => one.bundleName);
        assert.deepEqual(endingWith(['DMS', 'CALENDAR', 'AUDIT']), ['DMS']);
        assert.deepEqual(endingWith(['CALENDAR', 'AUDIT']), []);
    });

    const switchedOn = utc('2026-11-20');
    const endedThen = { canceledAt: switchedOn, canceledEffectiveAt: switchedOn };
    const followers = [
        ['booked again', booked(calendar, { id: 'after', startedAt: switchedOn })],
        ['included by an add-on', booked(ADD_ONS.premium, { id: 'after', startedAt: switchedOn })],
    ];
    for (const [what, follower] of followers) {
        test(`one ${what} on the day it ended is paid for until then, by a trial converted late`, () => {
            const bookings = [booked(calendar, { id: 'before', ...endedThen }), follower];
            const answer = decided({ bookings }, { now: TWO_WEEKS_LATE });
            assert.deepEqual(answer.addOnsEnding, []);
            assert.deepEqual(answer.contract.namesBookings, ['before', 'after']);
            assert.deepEqual(periodsOf(answer), [
                ['after', switchedOn, NEXT_MONTH],
                ['before', TRIAL_ENDED, switchedOn],
            ]);
        });
    }

    test('booked after the trial ended, one the scheduled plan includes is never charged', () => {
        const late = { subscription: trialOn(standard, scheduled(business)) };
        for (const [end, ending] of [
            [null, 1],
            [utc('2026-11-26'), 0],
        ]) {
            const columns = { startedAt: switchedOn, canceledAt: end, canceledEffectiveAt: end };
            const read = { ...late, bookings: [booked(dms, columns)] };
            const { addOnsEnding, firstPeriods } = decided(read, { now: TWO_WEEKS_LATE });
            assert.deepEqual([addOnsEnding.length, firstPeriods], [ending, []]);
        }
    });

    test('one that ended by itself since has no end left to write, and is not charged either', () => {
        const over = { canceledAt: utc('2026-11-13'), canceledEffectiveAt: utc('2026-11-20') };
        const { addOnsEnding, firstPeriods, contract } = decided(
            { subscription: trialOn(business), bookings: [booked(dms, over)] },
            { now: TWO_WEEKS_LATE },
        );
        assert.deepEqual([addOnsEnding, firstPeriods, contract.namesBookings], [[], [], []]);
    });
});

describe('an add-on that cannot run beside the plan paid for', () => {
    const monthlyOnly = addOn('bv-yearly', 'Yearly', ['X'], 10, { yearlyNet: '100.00' });
    const cases = [
        [
            'one sold beside another plan',
            { subscription: trialOn(basic), bookings: [booked(ADD_ONS.dmsStandardOnly)] },
            'BUNDLE_INCOMPATIBLE_WITH_PLAN',
        ],
        [
            'one with no price in its rhythm',
            { bookings: [booked({ ...calendar, monthlyNet: null })] },
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
        ],
        [
            'a yearly one beside a monthly plan',
            { bookings: [booked(monthlyOnly, { billingCycle: 'YEARLY' })] },
            'BUNDLE_CYCLE_EXCEEDS_PLAN',
        ],
    ];
    for (const [what, read, code] of cases) {
        test(`${what} refuses the conversion with ${code}`, () => {
            const [as, refused] = refusalOf(decided(read));
            assert.deepEqual([as, refused], ['unprocessable', code]);
        });
    }
});

test('carried out once, the trial is converted, and asked again nothing is decided anew', async () => {
    const now = hoursAfter(TRIAL_ENDED, 1);
    const read = trialRead({ bookings: [booked(calendar)] });
    const after = carriedOut(decideTrialConversion(read, { now }), read, { now });
    const again = decideTrialConversion(after, { now });
    assert.deepEqual(again, { outcome: 'converted-before', contract: after.contracts[0] });
    assert.equal((await chargedFor(after, now)).length, 2);
});
