// A tenant pays 49 a month for STANDARD, and what was agreed beside it comes off:
// 10 a month for twelve months, say. From 1 December 2026 they are on BUSINESS
// at 99, because STANDARD is retired or because they scheduled it. A discount
// ends with the agreement it was made in, and none reaches back before its own,
// whenever the step is made: its contract prices from 1 December, and changes
// nothing of who agreed to what.
//
// | their contract             | December | January | February |
// | -------------------------- | -------- | ------- | -------- |
// | runs on                    | 89       | 89      | 99.29    |
// | 10 December to 5 February  | 89       | nothing | 109.29   |
//
// Signing at 12 is booked on 5 February, which writes the next contract.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';

import { SIGNING, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import {
    ON_THE_DATE,
    aTenantWithAGap,
    at,
    books,
    cancels,
    chargedFor,
} from './helpers/a-tenant-with-a-gap.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { reductionLine } from './helpers/a-contract-written-again.js';
import { discountLine } from './helpers/charge-journal.js';

Logger.overrideLogger(false);

const MOVE = 'the move';
const CHANGE = 'a change they scheduled';
const TENTH = '2026-12-10T00:00';
const IN_JANUARY = '2027-01-05T09:00';
const IN_FEBRUARY = '2027-02-05T09:00';
const LATE_IN_JANUARY = '2027-01-05T09:15';
const LATE_IN_FEBRUARY = '2027-02-05T09:15';
const AT_THE_END = '2027-02-27T00:00';

/** A code that takes 10 a month off the plan, for twelve months. */
const TWELVE_MONTHS = discountLine(10, {
    promoCode: {
        code: 'TWELVE',
        valueType: 'ABSOLUTE',
        value: 10,
        durationType: 'MONTHS',
        durationValue: 12,
        resolvedAmountNet: 10,
    },
});
/** Warehouse for nothing, for twelve months. */
const FREE_WAREHOUSE = discountLine(5, {
    promotions: [
        {
            id: 'free',
            type: 'freeMonths',
            value: 12,
            label: 'free',
            targetType: 'BUNDLE',
            appliesTo: ['WAREHOUSE'],
            resolvedAmountNet: 5,
        },
    ],
});

/** A code that takes 20 with the tax in it off each month, 16.81 before tax. */
const NEXT = { code: 'NEXT', valueType: 'ABSOLUTE', value: 20, durationType: 'MONTHS' };
const redeems =
    (durationValue = 12) =>
    (tenant) =>
        tenant.redeems({ ...NEXT, durationValue, redeemedAt: new Date() });

/** The code redeemed an hour before the contract of `next` is written, which records it. */
const withACode = (next, months) => [
    [next.replace('T09', 'T08'), redeems(months)],
    [next, books(SIGNING)],
];

const OF_A_DISCOUNT = ({ source }) => source === 'discount';

/** What they agreed to and when they were under a contract, and what each month then costs. */
const AGREED = {
    'a code whose contract runs on': {
        lines: [TWELVE_MONTHS],
        lost: [],
        steps: [[IN_FEBRUARY, books(SIGNING)]],
        late: LATE_IN_FEBRUARY,
        charged: [39, 89, 89, 99.29],
    },
    'a code that ends on 10 December, the next contract on 5 February': {
        lines: [TWELVE_MONTHS],
        lost: [TENTH],
        steps: [[IN_FEBRUARY, books(SIGNING)]],
        late: LATE_IN_FEBRUARY,
        charged: [39, 89, 0, 109.29],
    },
    'a code that ends on 10 December, the next contract on 5 January': {
        lines: [TWELVE_MONTHS],
        lost: [TENTH],
        steps: [[IN_JANUARY, books(SIGNING)]],
        late: LATE_IN_JANUARY,
        charged: [39, 89, 109.45, 111],
    },
    'a code before two gaps': {
        lines: [TWELVE_MONTHS],
        lost: [TENTH, '2027-01-10T00:00'],
        steps: [
            ['2026-12-20T00:00', books(SIGNING)],
            [IN_FEBRUARY, cancels(SIGNING)],
        ],
        late: LATE_IN_FEBRUARY,
        charged: [39, 89 + 4.65, 111, 111],
    },
    'a code of the next contract, after a gap': {
        lost: [TENTH],
        steps: withACode(IN_FEBRUARY),
        late: LATE_IN_FEBRUARY,
        charged: [49, 99, 0, 92.48],
    },
    'a code of each contract': {
        lines: [TWELVE_MONTHS],
        lost: [TENTH],
        steps: withACode(IN_JANUARY),
        late: LATE_IN_JANUARY,
        charged: [39, 89, 92.64, 94.19],
    },
    'a promotion on an add-on': {
        addOns: [WAREHOUSE],
        lines: [FREE_WAREHOUSE],
        lost: [TENTH],
        steps: [[IN_JANUARY, books(SIGNING)]],
        late: LATE_IN_JANUARY,
        charged: [49, 99, 102 + 10.45, 114],
    },
    'a promotion on an add-on, whose contract runs on': {
        addOns: [WAREHOUSE],
        lines: [FREE_WAREHOUSE],
        lost: [],
        steps: [[IN_JANUARY, books(SIGNING)]],
        late: LATE_IN_JANUARY,
        charged: [49, 99, 99 + 10.45, 111],
    },
};

/** That tenant, without an add-on unless told, whose first contract names `lines`. */
const aTenantAgreedOn = (t, { lines = [], options, ...given }) =>
    aTenantWithAGap(t, { addOns: [], ...given, options: { lines, ...options } });

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a discount beside a step made late', () => {
    for (const due of [MOVE, CHANGE]) {
        for (const [agreed, { late, charged, ...given }] of Object.entries(AGREED)) {
            for (const [made, run] of [
                ['on its date', ON_THE_DATE],
                ['under the next contract', late],
                ['at the end of February', AT_THE_END],
            ]) {
                test(`${agreed}: ${due}, made ${made}`, async (t) => {
                    const tenant = await aTenantAgreedOn(t, { ...given, due, runs: [run] });

                    assert.deepEqual(chargedFor(tenant), charged);
                });
            }
        }
    }

    for (const [made, runs] of [
        ['on its date', [ON_THE_DATE]],
        ['under the next contract', [LATE_IN_JANUARY]],
    ]) {
        test(`a change that took effect after the code had ended is charged whole: made ${made}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                due: CHANGE,
                lines: [TWELVE_MONTHS],
                lost: ['2026-11-20T00:00'],
                steps: [[IN_JANUARY, books(SIGNING)]],
                runs,
            });

            assert.deepEqual(chargedFor(tenant), [39, 99, 109.45, 111]);
        });

        test(`a code the contract of the step is the first to record counts from its date: made ${made}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                due: CHANGE,
                lost: [],
                steps: [['2026-11-28T09:00', redeems()]],
                runs,
            });

            assert.deepEqual(chargedFor(tenant), [49, 82.19, 82.19, 82.19]);
        });
    }

    for (const [made, runs] of [
        ['on its date', [ON_THE_DATE]],
        ['under the last contract', [LATE_IN_FEBRUARY]],
    ]) {
        test(`a change between two gaps is under the contract that followed it, not under the last with its code: made ${made}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                due: CHANGE,
                lost: ['2026-11-20T00:00', TENTH],
                steps: [['2026-12-05T09:00', books(WAREHOUSE)], ...withACode(IN_FEBRUARY)],
                runs,
            });

            assert.deepEqual(chargedFor(tenant, { of: OF_A_DISCOUNT }), [0, 0, 0, -16.81]);
        });
    }

    test('but in no period of the agreement that ended before', async (t) => {
        const tenant = await aTenantAgreedOn(t, {
            lost: [TENTH],
            steps: [
                [IN_FEBRUARY, books(SIGNING)],
                ['2027-02-05T09:05', redeems()],
            ],
            runs: [LATE_IN_FEBRUARY],
        });

        assert.deepEqual(chargedFor(tenant, { of: OF_A_DISCOUNT }), [0, 0, 0, -16.81]);
    });
});

const IN_THE_GAP = '2026-12-13T00:15';

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a code redeemed around the date of a change they scheduled', () => {
    const redeemedOn = {
        'under the contract that ended': '2026-12-08T09:00',
        'under none': '2026-12-12T09:00',
    };
    const runs = [
        ['on its date', ON_THE_DATE],
        ['under none, before the next contract', IN_THE_GAP],
    ];
    const next = {
        '5 January': { next: IN_JANUARY, charged: [49, 99, 92.64, 94.19] },
        '5 February': { next: IN_FEBRUARY, charged: [49, 99, 0, 92.48] },
    };
    for (const [when, redeemedAt] of Object.entries(redeemedOn)) {
        for (const [made, run] of runs) {
            for (const [day, { next: booked, charged }] of Object.entries(next)) {
                test(`redeemed after it, ${when}, it runs with the contract from ${day}: made ${made}`, async (t) => {
                    const tenant = await aTenantAgreedOn(t, {
                        due: CHANGE,
                        lost: [TENTH],
                        steps: [
                            [redeemedAt, redeems()],
                            [booked, books(SIGNING)],
                        ],
                        runs: [run],
                    });

                    assert.deepEqual(chargedFor(tenant), charged);
                    assert.deepEqual(await discountsNamed(tenant), [[], [], ['NEXT']]);
                });
            }
        }
    }

    for (const [made, run] of runs) {
        test(`redeemed after it, beside a code of the contract that ended: made ${made}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                due: CHANGE,
                lines: [TWELVE_MONTHS],
                lost: [TENTH],
                steps: [
                    ['2026-12-12T09:00', redeems()],
                    [IN_JANUARY, books(SIGNING)],
                ],
                runs: [run],
            });

            assert.deepEqual(chargedFor(tenant), [39, 89, 92.64, 94.19]);
        });

        test(`redeemed before the date, it ends with the contract of 10 December: made ${made}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                due: CHANGE,
                lost: [TENTH],
                steps: [
                    ['2026-11-28T09:00', redeems()],
                    [IN_JANUARY, books(SIGNING)],
                ],
                runs: [run],
            });

            assert.deepEqual(chargedFor(tenant), [49, 82.19, 109.45, 111]);
            assert.deepEqual(await discountsNamed(tenant), [[], ['NEXT'], []]);
        });
    }

    test('redeemed after it in the agreement that ended with the subscription, it counts from the date', async (t) => {
        const tenant = await aTenantAgreedOn(t, {
            due: CHANGE,
            lost: [],
            steps: [
                ['2026-11-20T09:00', (cancelling) => cancelling.cancels()],
                ['2026-12-05T09:00', redeems()],
            ],
            runs: [LATE_IN_JANUARY],
        });

        assert.deepEqual(chargedFor(tenant), [49, 82.19, 0, 0]);
    });

    test('redeemed before the date, and first recorded by the next contract, it runs with that one', async (t) => {
        const tenant = await aTenantAgreedOn(t, {
            due: CHANGE,
            lost: [TENTH],
            steps: [
                ['2026-11-28T09:00', redeems()],
                [IN_FEBRUARY, books(SIGNING)],
            ],
            runs: [LATE_IN_FEBRUARY],
        });

        assert.deepEqual(chargedFor(tenant), [49, 99, 0, 92.48]);
    });
});

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('what the contracts after a late step name', () => {
    for (const keepsAnAccount of [true, false]) {
        test(`none of the code that ended, ${keepsAnAccount ? 'by the account' : 'where none is kept'}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                addOns: [WAREHOUSE],
                lines: [TWELVE_MONTHS],
                lost: [TENTH],
                steps: [
                    [IN_FEBRUARY, books(SIGNING)],
                    ['2027-02-20T09:00', cancels(WAREHOUSE)],
                ],
                runs: [LATE_IN_FEBRUARY],
                options: { keepsAnAccount },
            });

            assert.deepEqual(await discountsNamed(tenant), [['TWELVE'], [], [], []]);
        });

        test(`a code for three months for three periods from its own contract, ${keepsAnAccount ? 'by the account' : 'where none is kept'}`, async (t) => {
            const tenant = await aTenantAgreedOn(t, {
                addOns: [WAREHOUSE],
                lost: [TENTH],
                steps: [...withACode(IN_JANUARY, 3), ['2027-02-20T09:00', cancels(WAREHOUSE)]],
                runs: [LATE_IN_JANUARY],
                options: { keepsAnAccount },
            });

            // It counts from January, and the contract of 20 February prices March.
            assert.deepEqual(await discountsNamed(tenant), [[], ['NEXT'], ['NEXT'], ['NEXT']]);
        });
    }
});

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
test('without an account, a code for two years counts from the date a change to the year prices from', async (t) => {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns: [WAREHOUSE],
        keepsAnAccount: false,
    });
    tenant.at(at('2026-11-10T09:00'));
    await tenant.change('STANDARD', 'YEARLY');
    tenant.at(at('2026-12-05T09:00'));
    await tenant.booksPastWhatIsDue(SIGNING);
    tenant.at(at('2026-12-06T09:00'));
    tenant.redeems({
        ...NEXT,
        durationType: 'BILLING_CYCLES',
        durationValue: 2,
        redeemedAt: new Date(),
    });
    tenant.at(at(LATE_IN_JANUARY));
    await tenant.run(new Date());
    tenant.at(at('2027-02-20T09:00'));
    await tenant.endsAddOn(WAREHOUSE);

    // Its second year begins on 1 December 2027, the next period the last contract prices.
    assert.deepEqual(await discountsNamed(tenant), [[], [], ['NEXT'], ['NEXT']]);
});

/** The discounts each contract names, in the order they began. */
async function discountsNamed({ account }) {
    const contracts = await account.contracts.list({ tenantId: 't1' });
    return contracts
        .sort((a, b) => a.effectiveFrom - b.effectiveFrom || a.createdAt - b.createdAt)
        .map(({ lineItems }) =>
            lineItems.filter(({ kind }) => kind === 'discount').map(({ sourceKey }) => sourceKey),
        );
}

/** 2 a month off Warehouse for the feature withdrawn from it on 15 November, which stays away. */
function reducedByTwo() {
    const line = reductionLine({ net: 2, on: 'dms' });
    line.metadata.reduction.key = 'WAREHOUSE';
    return line;
}
const tellsOfTheWithdrawal = (account) =>
    account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey: 'WAREHOUSE',
        effectiveFrom: at('2026-11-15T00:00'),
        liftedFrom: null,
        liftedAt: null,
    });

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a reduction for a feature withdrawn, beside a step made late', () => {
    for (const due of [MOVE, CHANGE]) {
        for (const [when, lost, reduced] of [
            ['ends with the contract of 10 December', [TENTH], [-1.07, -2, 0, 0]],
            ['runs on with their contract', [], [-1.07, -2, -2, -2]],
        ]) {
            for (const [made, run] of [
                ['on its date', ON_THE_DATE],
                ['under the next contract', LATE_IN_JANUARY],
            ]) {
                test(`${when}: ${due}, made ${made}`, async (t) => {
                    const tenant = await aTenantAgreedOn(t, {
                        due,
                        addOns: [WAREHOUSE],
                        lines: [reducedByTwo()],
                        lost,
                        steps: [[IN_JANUARY, books(SIGNING)]],
                        runs: [run],
                        options: { prepare: tellsOfTheWithdrawal },
                    });

                    assert.deepEqual(chargedFor(tenant, { of: OF_A_DISCOUNT }), reduced);
                });
            }
        }
    }
});
