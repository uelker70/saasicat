// A tenant pays by the month and moves its plan to yearly billing on 16
// November, while a discount agreed for some months still runs. The contract of
// the change names the discount as often as the account then takes it off: the
// month that runs has had its share under the contract before.
//
// From 16 November the plan is billed on the 16th, so the add-on's period after
// 1 December is short, to 16 December (`SC-BUN-097`). The account takes half a
// month's share off it. The contract counts it whole, as it does its price.
//
// STANDARD costs 49 a month, BUSINESS 990 a year; the warehouse 5 a month
// beside STANDARD, 3 a month or 30 a year beside BUSINESS. The discounts are 2 a
// month off the warehouse, 10 off the plan, and a code for 7.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { CHANGE, DECEMBER, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { agreed, codeFor, onPlan, promotion } from './helpers/a-contract-written-again.js';

Logger.overrideLogger(false);

const YEAR = 990;
const WITH_THE_WAREHOUSE = YEAR + 12 * 3;
const offTheWarehouse = (months) => [
    { ...agreed(promotion('WAREHOUSE', 2, { price: 0, months })), sourceKey: 'WAREHOUSE_OFF' },
];
const offThePlan = (months) => [agreed(onPlan(10, months))];

/**
 * `[the discount, its lines, the contract's total, what the account takes off
 * from the change on, by the day each period begins]`.
 */
const CASES = [
    [
        'on an add-on, for four months',
        offTheWarehouse(4),
        WITH_THE_WAREHOUSE - 4 * 2,
        { '2026-12-01': -1, '2026-12-16': -2, '2027-01-16': -2, '2027-02-16': -2 },
    ],
    [
        'on an add-on, with a month left',
        offTheWarehouse(2),
        WITH_THE_WAREHOUSE - 2 * 2,
        { '2026-12-01': -1, '2026-12-16': -2 },
    ],
    ['on an add-on, for the month that runs', offTheWarehouse(1), WITH_THE_WAREHOUSE, {}],
    [
        'on the plan, for four months: what is left at once',
        offThePlan(4),
        WITH_THE_WAREHOUSE - 3 * 10,
        { '2026-11-16': -30 },
    ],
    [
        'on the plan, with a month left',
        offThePlan(2),
        WITH_THE_WAREHOUSE - 10,
        { '2026-11-16': -10 },
    ],
    ['on the plan, for the month that runs', offThePlan(1), WITH_THE_WAREHOUSE, {}],
    [
        'from a code for two periods',
        [codeFor(7, 'BILLING_CYCLES', 2)],
        WITH_THE_WAREHOUSE - 7,
        { '2026-11-16': -7 },
    ],
];

/** What the account takes off in the periods begun from `from` on, over the first year. */
async function takenOffFrom(tenant, from) {
    const { account } = tenant;
    const yearEnds = account.subscription.currentPeriodEnd;
    for (let month = 0; month < 12; month++) {
        const at = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + month, 20));
        if (at < from) continue;
        tenant.at(at);
        await account.renew(at);
    }
    return Object.fromEntries(
        account.ledger.rows
            .filter(({ source }) => source === 'discount')
            .filter(({ periodStart }) => periodStart >= from && periodStart < yearEnds)
            .map(({ periodStart, amountNet }) => [
                periodStart.toISOString().slice(0, 10),
                amountNet,
            ]),
    );
}

/** The total of the contract a change into a year at `at` ends in, and what the account takes off after it. */
async function intoAYear(t, at, world) {
    const tenant = await aTenantChangingItsPlan(t, { addOns: [WAREHOUSE], ...world });
    tenant.at(at);
    await tenant.change('BUSINESS', 'YEARLY');
    const contract = await tenant.contractAt(new Date());
    return {
        total: contract.priceSnapshot.totalNet,
        takenOff: await takenOffFrom(tenant, at),
    };
}

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a change into a year while a discount runs', () => {
    for (const [discount, lines, total, takenOff] of CASES) {
        test(discount, async (t) => {
            assert.deepEqual(await intoAYear(t, CHANGE, { lines }), { total, takenOff });
        });
    }

    test('on an add-on that follows the plan into the year: what is left, off its first charge', async (t) => {
        const world = {
            lines: offTheWarehouse(4),
            prepare: ({ bookings }) => Object.assign(bookings[0], { billingCycle: null }),
        };

        assert.deepEqual(await intoAYear(t, CHANGE, world), {
            total: YEAR + 30 - 3 * 2,
            takenOff: { '2026-12-01': -6 },
        });
    });

    test('on the day a month begins that was not charged yet: counted from that day', async (t) => {
        assert.deepEqual(await intoAYear(t, DECEMBER, { lines: offTheWarehouse(4) }), {
            total: WITH_THE_WAREHOUSE - 3 * 2,
            takenOff: { '2026-12-01': -2, '2027-01-01': -2, '2027-02-01': -2 },
        });
    });
});
