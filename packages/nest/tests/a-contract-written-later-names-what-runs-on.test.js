// A tenant pays less for a while, and books an add-on, changes the plan or is
// moved to another version in the meantime. The contract each of these writes
// is what the tenant and the operator read the price from, so it names every
// discount the account goes on taking off, takes as much off for it, and names
// none that is over or was agreed in another agreement.
//
// Each total is held against the amount written out beside the case and against
// what the account asks for the first period the contract prices.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { followed, namedBy } from './helpers/a-contract-that-follows.js';
import {
    agreed,
    codeFor,
    onDms,
    onPlan,
    planHeld,
    dmsHeld,
    promotion,
    reductionLine,
    sumOf,
} from './helpers/a-contract-written-again.js';
import { discountLine, line, utc } from './helpers/charge-journal.js';

const PLAN_OFF = 'promotion-STANDARD';
const DMS_OFF = 'promotion-DMS';
const HELD = 'retirement-hold:r-1';
const REDUCED = 'feature-withdrawal:fw-1:plan:STANDARD:MONTHLY';
const CODE = 'CODE';

const THREE_MONTHS = [agreed(onPlan(20, 3))];
const onDmsAlone = (net, months) => ({ ...agreed(onDms(net, months)), sourceKey: DMS_OFF });
/** The price `held` keeps on the line of `discount` too, as only an application writes it. */
const onOneLine = (discount, held) => ({
    ...discount,
    priceNet: discount.priceNet + held.priceNet,
    metadata: { ...discount.metadata, priceHold: held.metadata.priceHold },
});
const byTheYear = (net, months) => ({
    ...agreed({ ...onPlan(net, months), billingCycle: 'yearly' }),
    billingCycle: 'yearly',
});
const reduced = (from, until) => ({
    lines: [reductionLine({ net: 10 })],
    withdrawal: { from, until },
});

/** The contract the last of `changes` writes, what the account asks under it, and the tenant. */
async function after(terms, ...changes) {
    const tenant = await followed(terms);
    for (const change of changes) await tenant.change(...change);
    const [day] = changes.at(-1);
    const contract = await tenant.contractAt(day.includes('T') ? new Date(day) : utc(day));
    return { tenant, contract, asked: await tenant.askedUnder(contract) };
}

// The month a change is made in is paid for: its contract prices the next one.
const CASES = {
    'a promotion on the plan for three months': [
        [
            'in the first',
            { lines: THREE_MONTHS },
            [['2026-01-15', 'books', 'calendar']],
            39,
            { [PLAN_OFF]: -20 },
        ],
        [
            'in the second',
            { lines: THREE_MONTHS },
            [['2026-02-15', 'books', 'calendar']],
            39,
            { [PLAN_OFF]: -20 },
        ],
        [
            'in the third, the last',
            { lines: THREE_MONTHS },
            [['2026-03-15', 'books', 'calendar']],
            59,
            {},
        ],
        [
            'as the third begins, which the contract prices',
            { lines: THREE_MONTHS },
            [['2026-03-01', 'books', 'calendar']],
            39,
            { [PLAN_OFF]: -20 },
        ],
        [
            'after the third began, before the account charged it',
            { lines: THREE_MONTHS },
            [['2026-03-01T00:30:00.000Z', 'writtenAgain']],
            49,
            {},
        ],
        [
            'after two contracts, the second written beside the first',
            { lines: THREE_MONTHS },
            [
                ['2026-01-15', 'books', 'calendar'],
                ['2026-02-10', 'books', 'dms'],
            ],
            54,
            { [PLAN_OFF]: -20 },
        ],
        [
            'after a third contract, when it is over',
            { lines: THREE_MONTHS },
            [
                ['2026-01-15', 'books', 'calendar'],
                ['2026-02-10', 'books', 'dms'],
                ['2026-03-10', 'ends', 'calendar'],
            ],
            64,
            {},
        ],
        [
            'on a larger plan',
            { lines: THREE_MONTHS },
            [['2026-02-15', 'movesTo', 'pv-pro']],
            79,
            { [PLAN_OFF]: -20 },
        ],
        [
            'once a cancellation was taken back',
            { lines: THREE_MONTHS },
            [['2026-02-15', 'cancelsAndTakesItBack']],
            29,
            { [PLAN_OFF]: -20 },
        ],
    ],
    'a promo code': [
        [
            'redeemed once',
            { lines: [codeFor(10, 'ONCE', null)] },
            [['2026-01-15', 'books', 'calendar']],
            59,
            {},
        ],
        [
            'for two months, in the first',
            { lines: [codeFor(10, 'MONTHS', 2)] },
            [['2026-01-15', 'books', 'calendar']],
            49,
            { [CODE]: -10 },
        ],
        [
            'for two months, in the second',
            { lines: [codeFor(10, 'MONTHS', 2)] },
            [['2026-02-15', 'books', 'calendar']],
            59,
            {},
        ],
        [
            'for three billing periods, on a larger plan',
            { lines: [codeFor(10, 'BILLING_CYCLES', 3)] },
            [['2026-02-15', 'movesTo', 'pv-pro']],
            89,
            { [CODE]: -10 },
        ],
        [
            'for three billing periods, in the last of them',
            { lines: [codeFor(10, 'BILLING_CYCLES', 3)] },
            [['2026-03-15', 'movesTo', 'pv-pro']],
            99,
            {},
        ],
    ],
    'a promotion on an add-on': [
        [
            'which ends',
            { dms: true, lines: [onDmsAlone(5, 5)] },
            [['2026-02-15', 'ends', 'dms']],
            49,
            {},
        ],
        [
            'which is booked only now',
            { lines: [onDmsAlone(5, 5)] },
            [['2026-02-15', 'books', 'dms']],
            59,
            { [DMS_OFF]: -5 },
        ],
        [
            'which ended and is booked again while it runs',
            { dms: true, lines: [onDmsAlone(5, 5)] },
            [
                ['2026-02-15', 'ends', 'dms'],
                ['2026-03-10', 'books', 'dms'],
            ],
            59,
            { [DMS_OFF]: -5 },
        ],
        [
            'which ended and is booked again once it is over',
            { dms: true, lines: [onDmsAlone(5, 3)] },
            [
                ['2026-02-15', 'ends', 'dms'],
                ['2026-04-10', 'books', 'dms'],
            ],
            64,
            {},
        ],
    ],
    'what is agreed without a duration': [
        [
            'a percentage, over with the first period',
            { lines: [agreed(promotion('STANDARD', 9.8, 20, 'percent'))] },
            [['2026-01-15', 'books', 'calendar']],
            59,
            {},
        ],
        [
            'a line an application wrote itself, over with the first period',
            { lines: [line('discount', 'goodwill', -7)] },
            [['2026-01-15', 'books', 'calendar']],
            59,
            {},
        ],
    ],
    'a price held': [
        [
            'on the plan, until a day after the next period begins',
            { lines: [planHeld(4, '2026-04-02')] },
            [['2026-03-15', 'books', 'calendar']],
            55,
            { [HELD]: -4 },
        ],
        [
            'on the plan, until the next period begins',
            { lines: [planHeld(4, '2026-04-01')] },
            [['2026-03-15', 'books', 'calendar']],
            59,
            {},
        ],
        [
            'on a version the subscription left',
            { lines: [planHeld(4, '2026-12-01')] },
            [['2026-02-15', 'movesTo', 'pv-standard-2']],
            59,
            {},
        ],
        [
            'on a booking beside the one that is made',
            { dms: true, lines: [dmsHeld(3, '2026-12-01')] },
            [['2026-02-15', 'books', 'calendar']],
            71,
            { [HELD]: -3 },
        ],
    ],
    'a reduction for a feature withdrawn': [
        [
            'whose end is not known',
            reduced('2026-02-01', null),
            [['2026-02-15', 'books', 'calendar']],
            49,
            { [REDUCED]: -10 },
        ],
        [
            'for the first fifteen of 31 days',
            reduced('2026-02-01', '2026-03-16'),
            [['2026-02-15', 'books', 'calendar']],
            54.16,
            { [REDUCED]: -4.84 },
        ],
        [
            'which begins with the last fifteen of 31 days',
            reduced('2026-03-17', null),
            [['2026-02-15', 'books', 'calendar']],
            54.16,
            { [REDUCED]: -4.84 },
        ],
        [
            'for one more day',
            reduced('2026-02-01', '2026-03-02'),
            [['2026-02-15', 'books', 'calendar']],
            58.68,
            { [REDUCED]: -0.32 },
        ],
        [
            'which is over as the next period begins',
            reduced('2026-02-01', '2026-03-01'),
            [['2026-02-15', 'books', 'calendar']],
            59,
            {},
        ],
    ],
    'beside a plan by the year': [
        [
            'a promotion on an add-on by the month, which takes something off next month',
            { cycle: 'yearly', dms: true, lines: [onDmsAlone(5, 3)] },
            [['2026-02-15', 'books', 'calendar']],
            790,
            { [DMS_OFF]: 0 },
        ],
        [
            'the same, in its last month',
            { cycle: 'yearly', dms: true, lines: [onDmsAlone(5, 3)] },
            [['2026-03-15', 'books', 'calendar']],
            790,
            {},
        ],
        [
            'one on an add-on booked only now, over by the second year',
            { cycle: 'yearly', lines: [onDmsAlone(5, 6)] },
            [['2026-02-15', 'books', 'dms']],
            670,
            { [DMS_OFF]: 0 },
        ],
        [
            'fourteen months on the plan, which reach into the second year',
            { cycle: 'yearly', lines: [byTheYear(20, 14)] },
            [['2026-02-15', 'books', 'calendar']],
            590,
            { [PLAN_OFF]: -20 },
        ],
        [
            'the same, off the first month of a plan paid by the month from then on',
            { cycle: 'yearly', lines: [byTheYear(20, 14)] },
            [['2027-01-01', 'paysBy', 'MONTHLY']],
            29,
            { [PLAN_OFF]: -20 },
        ],
    ],
    'more than one discount': [
        [
            'more off than the plan costs, and a second one beside it',
            { lines: [agreed(onPlan(60, 4)), codeFor(10, 'BILLING_CYCLES', 6)] },
            [['2026-02-15', 'books', 'calendar']],
            10,
            { [PLAN_OFF]: -49, [CODE]: 0 },
        ],
        [
            'a promotion beside a code that ran before it, both on a line under the code',
            { lines: [codeFor(10, 'BILLING_CYCLES', 12)] },
            [
                [
                    '2026-01-15',
                    'concludes',
                    [
                        discountLine(30, {
                            promotions: [onPlan(20, 12)],
                            promoCode: {
                                code: CODE,
                                durationType: 'BILLING_CYCLES',
                                durationValue: 12,
                                resolvedAmountNet: 10,
                            },
                        }),
                    ],
                ],
                ['2026-02-15', 'books', 'calendar'],
            ],
            29,
            { [CODE]: -10, [PLAN_OFF]: -20 },
        ],
        [
            'a promotion on one line with the price of a version the subscription left',
            { lines: [onOneLine(agreed(onPlan(20, 12)), planHeld(4, '2026-12-01'))] },
            [['2026-02-15', 'movesTo', 'pv-standard-2']],
            59,
            {},
        ],
        [
            'what a new offer adds, after what ran before it',
            { lines: [codeFor(45, 'BILLING_CYCLES', 12)] },
            [
                ['2026-01-15', 'concludes', [agreed(onPlan(20, 12))]],
                ['2026-02-15', 'books', 'calendar'],
            ],
            10,
            { [CODE]: -45, [PLAN_OFF]: -4 },
        ],
    ],
};

for (const [about, cases] of Object.entries(CASES)) {
    // @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
    describe(`the contract written later names ${about}`, () => {
        for (const [name, terms, changes, total, names] of cases) {
            test(`${name}: ${total}`, async () => {
                const { contract, asked } = await after(terms, ...changes);
                assert.equal(asked.total, total, 'the account');
                assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
                assert.deepEqual(namedBy(contract), names);
            });
        }
    });
}

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('the contract written later', () => {
    test('names of one line only the discount that runs on, and records that one', async () => {
        const { contract, asked } = await after(
            { dms: true, lines: [agreed(onPlan(20, 3), onDms(5, 5))] },
            ['2026-03-15', 'books', 'calendar'],
        );
        assert.equal(asked.total, 69);
        assert.equal(contract.priceSnapshot.totalNet, 69);
        const [off] = contract.lineItems.filter(({ kind }) => kind === 'discount');
        assert.deepEqual(off.metadata.promotionSnapshots, [onDms(5, 5)]);
        assert.deepEqual(contract.promotionSnapshots, [onDms(5, 5)]);
    });

    test('records each promotion and code once, however many contracts name them', async () => {
        const code = codeFor(5, 'BILLING_CYCLES', 12);
        const { tenant, contract, asked } = await after(
            { lines: [agreed(onPlan(20, 12)), code] },
            ['2026-01-15', 'books', 'calendar'],
            ['2026-02-15', 'books', 'dms'],
            ['2026-03-15', 'writtenAgain'],
        );
        assert.equal(asked.total, 49);
        assert.equal(contract.priceSnapshot.totalNet, 49);
        assert.deepEqual(contract.promotionSnapshots, [onPlan(20, 12)]);
        assert.deepEqual(contract.promoCodeSnapshots, [code.metadata.promoCodeSnapshot]);
        const april = tenant.account.discounts().filter(([opens]) => opens === '2026-04-01');
        assert.deepEqual(
            april.map(([, key, , amountNet]) => [key, amountNet]),
            [
                [CODE, -5],
                [PLAN_OFF, -20],
            ],
        );
    });

    test('names what is left of fourteen months at once where the plan is paid by the year', async () => {
        const { contract, asked } = await after({ lines: [agreed(onPlan(20, 14))] }, [
            '2026-03-15',
            'paysBy',
            'YEARLY',
        ]);
        assert.equal(asked.off, 220);
        assert.equal(contract.priceSnapshot.totalNet, 270);
        const [off] = contract.lineItems.filter(({ kind }) => kind === 'discount');
        assert.deepEqual(off.metadata.takenOffInContractPeriod, { atOnceNet: 220, monthlyNet: [] });
    });

    test('counts an add-on by the month from its own next month where the plan turns yearly', async () => {
        const { contract, asked } = await after({ dms: true, lines: [onDmsAlone(5, 5)] }, [
            '2026-04-15',
            'paysBy',
            'YEARLY',
        ]);
        // Up to the plan's new day, 1 to 15 May, for 14 of 30 days, and once more from there.
        assert.equal(asked.off, 2.33 + 5);
        // The contract counts both as whole months, as it does the price.
        assert.equal(contract.priceSnapshot.totalNet, 490 + 12 * 15 - 5 - 5);
    });

    test('names the price a move holds after a promotion, for what that leaves of the plan', async () => {
        const { contract, asked } = await after({ lines: [agreed(onPlan(55, 12))] }, [
            '2026-02-15',
            'movesTo',
            'pv-standard-2',
            {
                retirementId: 'r-1',
                kind: 'switch',
                priceHold: { until: utc('2026-06-01'), lastDay: '2026-05-31', amountNet: 10 },
            },
        ]);
        assert.equal(asked.total, 0);
        assert.equal(contract.priceSnapshot.totalNet, 0);
        assert.deepEqual(Object.entries(namedBy(contract)), [
            [PLAN_OFF, -55],
            [HELD, -4],
        ]);
    });

    // @requirement SC-BUN-096 — An early switch to a dearer replacement holds the add-on's price until the date
    describe('a code and the price held of an add-on that share a line', () => {
        const terms = () => ({
            dms: true,
            lines: [onOneLine(codeFor(5, 'BILLING_CYCLES', 12), dmsHeld(3, '2026-04-01'))],
        });

        test('both come off every period they run in', async () => {
            const tenant = await followed(terms());
            await tenant.chargedUntil(utc('2026-04-02'));
            const asked = (month) =>
                sumOf(tenant.account.ledger.rows.filter((row) => +row.periodStart === +utc(month)));
            assert.deepEqual(
                ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01'].map(asked),
                [56, 56, 56, 59],
            );
            const entries = tenant.account.entries();
            await tenant.account.charge(utc('2026-04-02'));
            assert.deepEqual(tenant.account.entries(), entries, 'a second run writes nothing');
        });

        test('a contract written later takes off both', async () => {
            const { contract, asked } = await after(terms(), ['2026-02-15', 'books', 'calendar']);
            assert.equal(asked.total, 49 + 15 + 10 - 5 - 3);
            assert.equal(contract.priceSnapshot.totalNet, 49 + 15 + 10 - 5 - 3);
            assert.deepEqual(namedBy(contract), { [CODE]: -8 });
        });
    });

    test('names nothing of an agreement that ended', async () => {
        const { contract, asked } = await after(
            { lines: [agreed(onPlan(20, 12))] },
            ['2026-02-10', 'endsAndComesBack'],
            ['2026-02-15', 'books', 'calendar'],
        );
        assert.equal(asked.total, 59);
        assert.equal(contract.priceSnapshot.totalNet, 59);
        assert.deepEqual(namedBy(contract), {});
        assert.deepEqual(contract.promotionSnapshots, []);
    });

    test('counts what is agreed again after an end from there', async () => {
        const { contract, asked } = await after(
            { lines: THREE_MONTHS },
            ['2026-03-10', 'endsAndComesBack', THREE_MONTHS],
            ['2026-04-15', 'books', 'calendar'],
        );
        assert.equal(asked.total, 39);
        assert.equal(contract.priceSnapshot.totalNet, 39);
        assert.deepEqual(namedBy(contract), { [PLAN_OFF]: -20 });
    });

    test('names nothing of another tenant', async () => {
        const { contract, asked } = await after({ also: [agreed(onPlan(20, 12))] }, [
            '2026-02-15',
            'books',
            'calendar',
        ]);
        assert.equal(asked.total, 59);
        assert.equal(contract.priceSnapshot.totalNet, 59);
        assert.deepEqual(namedBy(contract), {});
    });

    test('a return is an agreement of its own and names none', async () => {
        const tenant = await followed({ lines: [agreed(onPlan(20, 12))] });
        await tenant.change('2026-02-15', 'books', 'calendar');
        const returned = (startsAgain) =>
            tenant.freeze.composeFor(
                't1',
                { plan: 'STANDARD', planVersionId: 'pv-standard', startsAgain },
                { effectiveFrom: utc('2026-02-20'), cycle: 'MONTHLY', endsAt: null },
            );
        assert.deepEqual(namedBy(await returned(false)), { [PLAN_OFF]: -20 });
        assert.deepEqual(namedBy(await returned(true)), {});
    });

    // Three months from 1 January, whichever contracts are written meanwhile.
    for (const [day, total, names] of [
        ['2026-02-15', 54, { [PLAN_OFF]: -20 }],
        ['2026-03-15', 74, {}],
    ]) {
        test(`without a charge journal it counts from where it was agreed, on ${day}: ${total}`, async () => {
            const { contract, asked } = await after(
                { lines: THREE_MONTHS, keepsAnAccount: false },
                ['2026-01-15', 'books', 'calendar'],
                [day, 'books', 'dms'],
            );
            assert.equal(asked.total, total);
            assert.equal(contract.priceSnapshot.totalNet, total);
            assert.deepEqual(namedBy(contract), names);
        });
    }
});

// An add-on is billed by the year beside a plan by the year alone. Five off a
// month of DMS are agreed for three months, before or after its rhythm changes.
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a discount on an add-on whose rhythm changed', () => {
    const OFF_DMS = [onDmsAlone(5, 3)];
    const turnsMonthly = (day) => [
        [day, 'ends', 'dmsByTheYear'],
        [day, 'books', 'dms'],
    ];
    const turnsYearly = (day) => [
        [day, 'ends', 'dms'],
        [day, 'books', 'dmsByTheYear', 'YEARLY'],
    ];
    const MONTHLY_SINCE_APRIL = [
        { cycle: 'yearly' },
        ['2026-01-10', 'books', 'dmsByTheYear', 'YEARLY'],
        ...turnsMonthly('2026-04-01'),
    ];
    const PLAN_TOO = ['2026-04-01', 'paysBy', 'MONTHLY'];
    const PLAN_AND_CALENDAR = 490 + 12 * 10;
    const CHANGED = [
        [
            'agreed a month later runs on',
            [...MONTHLY_SINCE_APRIL, PLAN_TOO, ['2026-05-01', 'concludes', OFF_DMS]],
            '2026-06-10',
            69,
            { [DMS_OFF]: -5 },
        ],
        [
            'agreed a month later is over after its three months',
            [...MONTHLY_SINCE_APRIL, PLAN_TOO, ['2026-05-01', 'concludes', OFF_DMS]],
            '2026-07-10',
            74,
            {},
        ],
        [
            'agreed as the rhythm changes runs on',
            [...MONTHLY_SINCE_APRIL, PLAN_TOO, ['2026-04-01', 'concludes', OFF_DMS]],
            '2026-05-10',
            69,
            { [DMS_OFF]: -5 },
        ],
        [
            'agreed beside a plan that stays by the year runs on',
            [...MONTHLY_SINCE_APRIL, ['2026-05-01', 'concludes', OFF_DMS]],
            '2026-06-10',
            PLAN_AND_CALENDAR + 12 * 15 - 3 * 5,
            { [DMS_OFF]: -5 },
        ],
        [
            'agreed for the next year of the plan comes off the add-on by the year there',
            [
                { cycle: 'yearly', dms: true },
                ['2026-01-20', 'concludes', OFF_DMS],
                ...turnsYearly('2026-02-01'),
            ],
            '2026-02-12',
            PLAN_AND_CALENDAR + 150 - 3 * 5,
            { [DMS_OFF]: -5 },
        ],
        [
            'agreed before went to the year, and does not come back',
            [
                { cycle: 'yearly', dms: true, lines: OFF_DMS },
                ...turnsYearly('2026-02-01'),
                ...turnsMonthly('2026-02-10'),
            ],
            '2026-02-11',
            PLAN_AND_CALENDAR + 12 * 15,
            {},
        ],
    ];
    for (const keepsAnAccount of [true, false]) {
        const journal = keepsAnAccount ? 'with' : 'without';
        for (const [what, [terms, ...changes], day, total, names] of CHANGED) {
            test(`${what}, ${journal} a charge journal: ${total}`, async () => {
                const { contract } = await after({ ...terms, keepsAnAccount }, ...changes, [
                    day,
                    'books',
                    'calendar',
                ]);
                assert.equal(contract.priceSnapshot.totalNet, total);
                assert.deepEqual(namedBy(contract), names);
            });
        }
    }
});

// Agreed on 1 January, in a trial until 1 February: the first month paid is February.
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a discount agreed in a trial', () => {
    const offFor = (months) => ({
        lines: [agreed(onPlan(20, months))],
        trialUntil: '2026-02-01',
    });
    const PAID = ['2026-02-01', 'isPaid'];
    const IN_A_TRIAL = [
        ['for one month is not begun', offFor(1), [['2026-01-15', 'writtenAgain']], 29, true],
        [
            'for one month is not begun after two contracts',
            offFor(1),
            [
                ['2026-01-10', 'writtenAgain'],
                ['2026-01-20', 'writtenAgain'],
            ],
            29,
            true,
        ],
        [
            'for one month is not begun while the trial is over and not converted',
            offFor(1),
            [['2026-02-15', 'writtenAgain']],
            29,
            true,
        ],
        [
            'for one month is over in the first month paid',
            offFor(1),
            [PAID, ['2026-02-15', 'writtenAgain']],
            49,
            false,
        ],
        [
            'and again after it ended at once is over in the first month paid, before the trial would have ended',
            { trialUntil: '2026-02-01' },
            [
                ['2026-01-10', 'endsAndComesBack', offFor(1).lines],
                ['2026-01-12', 'isPaid'],
                ['2026-01-25', 'writtenAgain'],
            ],
            49,
            false,
        ],
        [
            'for three months runs in the third month paid',
            offFor(3),
            [['2026-01-10', 'writtenAgain'], PAID, ['2026-03-15', 'writtenAgain']],
            29,
            true,
        ],
        [
            'for three months is over after the third month paid',
            offFor(3),
            [['2026-01-10', 'writtenAgain'], PAID, ['2026-04-15', 'writtenAgain']],
            49,
            false,
        ],
    ];
    for (const keepsAnAccount of [true, false]) {
        const journal = keepsAnAccount ? 'with' : 'without';
        for (const [what, terms, changes, total, isNamed] of IN_A_TRIAL) {
            test(`${what}, ${journal} a charge journal: ${total}`, async () => {
                const tenant = await followed({ ...terms, keepsAnAccount });
                for (const change of changes) await tenant.change(...change);
                const contract = await tenant.contractAt(utc(changes.at(-1)[0]));
                assert.equal(contract.priceSnapshot.totalNet, total);
                assert.deepEqual(namedBy(contract), isNamed ? { [PLAN_OFF]: -20 } : {});
            });
        }
    }

    // Three months paid from 10 February end on 10 May; counted from 1 February, on 1 May.
    for (const [on, isNamed] of [
        ['2026-03-25', true],
        ['2026-04-05', false],
    ]) {
        const what = isNamed ? 'still names' : 'leaves out';
        test(`paid from later than the trial ended, without a charge journal: ${on} ${what} it`, async () => {
            const tenant = await followed({ ...offFor(3), keepsAnAccount: false });
            Object.assign(tenant.account.subscription, {
                status: 'ACTIVE',
                billingAnchorDay: 10,
                currentPeriodStart: utc('2026-03-10'),
                currentPeriodEnd: utc('2026-04-10'),
            });
            await tenant.change(on, 'writtenAgain');
            const contract = await tenant.contractAt(utc(on));
            assert.deepEqual(namedBy(contract), isNamed ? { [PLAN_OFF]: -20 } : {});
        });
    }
});

// Redeemed after the contract of 1 January, which was written without it.
// @requirement SC-PROMO-033 — A code redeemed without an offer is in the contracts written after it while it runs
describe('a code redeemed without an offer', () => {
    // 11.90 gross is 10 net.
    const redeemed = {
        code: CODE,
        valueType: 'FIXED',
        value: '11.90',
        durationType: 'MONTHS',
        durationValue: 3,
    };
    const RECORDED = ['2026-01-15', 'writtenAgain'];

    for (const [what, changes, total, names] of [
        ['is recorded by the first contract after it', [RECORDED], 39, { [CODE]: -10 }],
        [
            'is named by the next one, which counts it on',
            [RECORDED, ['2026-03-15', 'books', 'calendar']],
            49,
            { [CODE]: -10 },
        ],
        [
            'is over after its three months, and does not start again',
            [RECORDED, ['2026-03-15', 'books', 'calendar'], ['2026-04-15', 'writtenAgain']],
            59,
            {},
        ],
    ]) {
        test(`${what}: ${total}`, async () => {
            const { contract, asked } = await after({ redeemed }, ...changes);
            assert.equal(asked.total, total, 'the account');
            assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
            assert.deepEqual(namedBy(contract), names);
            assert.deepEqual(
                contract.promoCodeSnapshots.map(({ code }) => code),
                Object.keys(names),
            );
        });
    }
});

// The subscription began on 1 January at midnight, and its first period was not charged yet.
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a contract written before the first period was charged', () => {
    const LATER = '2026-01-01T00:30:00.000Z';
    const ONCE = [
        { ...agreed({ ...onPlan(100, 1), billingCycle: 'yearly' }), billingCycle: 'yearly' },
    ];
    const monthly = (months) => ({ lines: [agreed(onPlan(20, months))] });

    for (const [what, terms, at, total] of [
        ['a year with a discount for once', { cycle: 'yearly', lines: ONCE }, LATER, 490],
        ['the same, begun with the year', { cycle: 'yearly', lines: ONCE }, '2026-01-01', 390],
        ['a month with a promotion for one', monthly(1), LATER, 49],
        ['a month with a promotion for two', monthly(2), LATER, 29],
        ['the same, begun with the month', monthly(1), '2026-01-01', 29],
    ]) {
        test(`${what}: ${total}`, async () => {
            const { contract, asked } = await after(terms, [at, 'writtenAgain']);
            assert.equal(asked.total, total, 'the account');
            assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
        });
    }

    test('also where the tenant books an add-on, whose contract is written before the charges', async () => {
        const { contract, asked } = await after(monthly(1), [LATER, 'books', 'calendar']);
        assert.equal(asked.total, 59);
        assert.equal(contract.priceSnapshot.totalNet, 59);
        assert.deepEqual(namedBy(contract), {});
    });

    // Concluded on 12 January, in the period the agreement before it was charged for.
    for (const [what, discount, total] of [
        ['a promotion for a month', agreed(onPlan(20, 1)), 29],
        ['a price held until the period ends', planHeld(20, '2026-01-31'), 49],
    ]) {
        test(`counts an agreement concluded within a period from the next one: ${what}`, async () => {
            const tenant = await followed({});
            await tenant.change('2026-01-10', 'endsAndComesBack', [discount]);
            await tenant.change('2026-01-15', 'writtenAgain');
            const contract = await tenant.contractAt(utc('2026-01-15'));
            assert.equal((await tenant.askedUnder(contract)).total, total, 'the account');
            assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
        });
    }

    test('counts the period also where the contract began after it', async () => {
        const tenant = await followed(monthly(1));
        const { account } = tenant;
        const [first] = account.contracts.byId.values();
        const begins = new Date('2026-01-01T00:01:00.000Z');
        account.contracts.byId.set(first.id, { ...first, effectiveFrom: begins });
        await tenant.change(LATER, 'writtenAgain');
        const contract = await tenant.contractAt(new Date(LATER));
        assert.equal(contract.priceSnapshot.totalNet, 49);
        assert.equal((await tenant.askedUnder(contract)).total, 49);
    });

    test('counts no period of a trial, though the subscription has a window', async () => {
        const tenant = await followed(monthly(1));
        const trial = { status: 'TRIAL', trialEndsAt: utc('2026-02-01') };
        Object.assign(tenant.account.subscription, trial);
        await tenant.change('2026-01-15T00:00:00.000Z', 'writtenAgain');
        const contract = await tenant.contractAt(utc('2026-01-15'));
        assert.equal(contract.priceSnapshot.totalNet, 29);
    });

    test('counts the period a return opened, of which the account knows only the agreement before', async () => {
        const tenant = await followed({});
        await tenant.change('2026-02-01', 'endsAndComesBack', [agreed(onPlan(20, 1))]);
        const back = utc('2026-02-03');
        const window = { currentPeriodStart: back, currentPeriodEnd: utc('2026-03-03') };
        Object.assign(tenant.account.subscription, window);
        await tenant.freezeAt(new Date(back.getTime() + 1_800_000));
        const contract = await tenant.contractAt(utc('2026-02-04'));
        assert.equal(contract.priceSnapshot.totalNet, 49);
    });
});

// @requirement SC-ENTL-029 — An operator carries a changed vocabulary into running contracts, and sees it first
describe('a contract the operator writes again', () => {
    const FULL = 'full';
    /** The contract in force on `day`, its discounts replaced by `form` of them, as if concluded so. */
    async function concludedWith(tenant, day, form) {
        const contract = await tenant.contractAt(utc(day));
        const lineItems = contract.lineItems.flatMap((one) =>
            one.kind === 'discount' ? form(one) : [one],
        );
        const net = lineItems.reduce((sum, { priceNet }) => sum + priceNet, 0);
        const gross = Math.round(net * 119) / 100;
        const priceSnapshot = { ...contract.priceSnapshot, totalNet: net, totalGross: gross };
        priceSnapshot.discountNet = priceSnapshot.subtotalNet - net;
        // A feature by its old name, so there is something to carry over beside the money.
        const entitlementSnapshot = { ...contract.entitlementSnapshot, features: ['OLD_EXPORT'] };
        const concluded = { ...contract, lineItems, priceSnapshot, entitlementSnapshot };
        tenant.account.contracts.byId.set(contract.id, concluded);
        return contract;
    }
    /** Three months off, over, and still on the contract with nothing: it was written when they were. */
    async function overAndStillNamed(form = (one) => [{ ...one, priceNet: 0, priceGross: 0 }]) {
        const tenant = await followed({ lines: THREE_MONTHS });
        await tenant.change('2026-02-15', 'writtenAgain');
        await tenant.chargedUntil(utc('2026-05-01'));
        await concludedWith(tenant, '2026-04-15', form);
        return tenant;
    }

    for (const mode of ['features', FULL]) {
        test(`${mode}: names a discount no longer that took nothing off it`, async () => {
            const tenant = await overAndStillNamed();
            const outcome = await tenant.change('2026-05-15', 'refreshes', mode);
            assert.deepEqual([outcome.refusal, outcome.money], [null, []]);
            const contract = await tenant.contractAt(utc('2026-05-15'));
            assert.equal(contract.id, outcome.successorId);
            assert.deepEqual(namedBy(contract), {});
            const asked = await tenant.askedUnder(contract);
            assert.equal(asked.total, 49);
            assert.equal(contract.priceSnapshot.totalNet, 49);
        });
    }

    for (const [what, day, form, before, after] of [
        [
            'a discount it names is over',
            '2026-05-15',
            (one) => [one],
            [`line discount:${PLAN_OFF}`, -20],
            null,
        ],
        [
            'a discount it does not name runs on',
            '2026-02-20',
            () => [],
            [`line discount:${PLAN_OFF}`, null],
            -20,
        ],
        [
            'one it names with nothing takes something off again',
            '2026-02-20',
            (one) => [{ ...one, priceNet: 0, priceGross: 0 }],
            [`line discount:${PLAN_OFF} priceNet`, 0],
            -20,
        ],
    ]) {
        test(`in full is refused where ${what}`, async () => {
            const tenant = await followed({ lines: THREE_MONTHS });
            await tenant.change('2026-02-15', 'writtenAgain');
            await tenant.chargedUntil(utc(day));
            const contract = await concludedWith(tenant, day, form);
            const outcome = await tenant.change(day, 'refreshes', FULL);
            assert.deepEqual(outcome.refusal, { code: 'MONEY_WOULD_CHANGE' });
            const [field, was] = before;
            assert.deepEqual(
                outcome.money.find((one) => one.field === field),
                { field, before: was, after },
            );
            assert.equal((await tenant.contractAt(utc(day))).id, contract.id);
        });
    }
});

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
// @requirement SC-ENTL-029 — An operator carries a changed vocabulary into running contracts, and sees it first
describe('a contract copied line for line for the features it grants', () => {
    const COPY = ['refreshes', 'features'];
    for (const [name, terms, changes, total, names] of [
        [
            'a discount that runs',
            { lines: THREE_MONTHS },
            [['2026-02-15', ...COPY]],
            29,
            { [PLAN_OFF]: -20 },
        ],
        ['none that is over', { lines: THREE_MONTHS }, [['2026-03-15', ...COPY]], 49, {}],
        [
            'of one line the discount that runs on',
            { dms: true, lines: [agreed(onPlan(20, 3), onDms(5, 5))] },
            [['2026-03-15', ...COPY]],
            59,
            { [PLAN_OFF]: -5 },
        ],
        [
            'one the contract it copies does not, which the account takes off',
            { lines: [codeFor(10, 'BILLING_CYCLES', 12)] },
            [
                ['2026-01-15', 'concludes', THREE_MONTHS],
                ['2026-02-15', ...COPY],
            ],
            19,
            { [CODE]: -10, [PLAN_OFF]: -20 },
        ],
    ]) {
        test(`names ${name}: ${total}`, async () => {
            const { contract, asked } = await after(terms, ...changes);
            assert.equal(asked.total, total, 'the account');
            assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
            assert.deepEqual(namedBy(contract), names);
        });
    }

    test('without a discount keeps its lines as they are', async () => {
        const tenant = await followed({ dms: true });
        await tenant.change('2026-01-15', 'writtenAgain');
        const day = '2026-02-15';
        const saidOn = async () =>
            (await tenant.contractAt(utc(day))).lineItems.map(
                ({ kind, sourceKey, priceNet, priceGross }) =>
                    [kind, sourceKey, priceNet, priceGross].join(' '),
            );
        const before = await saidOn();
        const { successorId } = await tenant.change(day, ...COPY);
        assert.notEqual(successorId, null);
        assert.deepEqual(await saidOn(), before);
    });
});
