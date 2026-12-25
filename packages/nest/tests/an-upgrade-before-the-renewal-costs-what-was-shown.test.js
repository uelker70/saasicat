// The period of a subscription is over and the application's renewal job has
// not come yet. Whoever moves to a dearer plan or a dearer version of theirs
// then, in the rhythm they are billed in, is shown the difference for what is
// left of the period that runs by now, and the account charges that, whether
// the renewal comes before the change or after it. The same for an add-on
// booked then.
//
// STANDARD at 49 a month or 490 a year, to BUSINESS at 99 or 990, or to its
// version 3 at 52 or 520. Every amount is worked out by hand; `periods` is
// what the tenant owes without the change, its plan and add-ons, for every
// period begun by then. The routes, the previews and the account are the
// platform's own (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { columnsOfPeriodOpened, toCents } from '@saasicat/core';
import { initialPeriodWindow } from '../dist/billing/index.js';
import { SIGNING, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);

const RENEWAL_FIRST = 'the renewal first';
const CHANGE_FIRST = 'the change first';
const EITHER_ORDER = [RENEWAL_FIRST, CHANGE_FIRST];

/** A subscription opened at `start` in Berlin, whose zone its row records. */
const openedInBerlin = (start) => {
    const window = initialPeriodWindow(start, 'MONTHLY', BERLIN);
    return {
        timeZone: BERLIN,
        subscription: columnsOfPeriodOpened(window.start, window.end, BERLIN),
    };
};

const owedOf = (account, counts = () => true) =>
    account.ledger.rows.filter(counts).reduce((cents, row) => cents + toCents(row.amountNet), 0) /
    100;

/**
 * The tenant on STANDARD since `startedAt`, acting at `now` through `act`,
 * with the renewal job at that moment before or after it.
 */
async function actingAt(t, { startedAt = utc('2026-11-01'), cycle, now, options }, order, act) {
    const tenant = await aTenantChangingItsPlan(t, {
        startedAt,
        cycle,
        heals: true,
        ...options,
    });
    tenant.at(now);
    if (order === RENEWAL_FIRST) await tenant.account.renew(now);
    const shown = await act(tenant);
    await tenant.account.renew(now);
    return { shown, account: tenant.account };
}

const toBusiness = (cycle) => async (tenant) => {
    const shown = await tenant.preview('BUSINESS', cycle);
    const { immediate } = await tenant.change('BUSINESS', cycle);
    assert.equal(immediate, true, 'premise: the upgrade is made at once');
    return shown;
};
const toTheNewerVersion = async (tenant) => {
    const shown = await tenant.offer();
    await tenant.takeTheOffer();
    return shown;
};

const CASES = [
    {
        when: 'a millisecond before the month ends, no day is left to charge',
        cycle: 'MONTHLY',
        now: at('2026-11-30T23:59:59.999Z'),
        periods: 49,
        upgrade: 0,
        version: 0,
    },
    {
        // The month from here on is charged whole at the new price, the old one
        // and the difference in one charge. The other order is left out: a
        // renewal takes time, so no change after one is made in the very
        // millisecond the period began.
        when: 'as the month ends, the whole difference',
        cycle: 'MONTHLY',
        now: utc('2026-12-01'),
        orders: [CHANGE_FIRST],
        periods: 98,
        upgrade: 50,
        version: 3,
    },
    {
        when: 'an hour after the month ended, the whole difference',
        cycle: 'MONTHLY',
        now: at('2026-12-01T01:00:00.000Z'),
        periods: 98,
        upgrade: 50,
        version: 3,
    },
    {
        when: 'twenty days after the month ended, 11 of 31 days',
        cycle: 'MONTHLY',
        now: utc('2026-12-21'),
        periods: 98,
        upgrade: 17.74,
        version: 1.06,
    },
    {
        when: 'two whole months after that, 18 of the 28 days of February',
        cycle: 'MONTHLY',
        now: utc('2027-02-11'),
        periods: 196,
        upgrade: 32.14,
        version: 1.93,
    },
    {
        when: 'as the year ends, the whole difference',
        cycle: 'YEARLY',
        now: utc('2027-11-01'),
        orders: [CHANGE_FIRST],
        periods: 980,
        upgrade: 500,
        version: 30,
    },
    {
        when: 'an hour after the year ended, the whole difference',
        cycle: 'YEARLY',
        now: at('2027-11-01T01:00:00.000Z'),
        periods: 980,
        upgrade: 500,
        version: 30,
    },
    {
        when: 'twenty days after the year ended, 346 of the 366 days to 1 November 2028',
        cycle: 'YEARLY',
        now: utc('2027-11-21'),
        periods: 980,
        upgrade: 472.68,
        version: 28.36,
    },
    {
        when: 'two whole years after that, 345 of 365 days',
        cycle: 'YEARLY',
        now: utc('2029-11-21'),
        periods: 1960,
        upgrade: 472.6,
        version: 28.36,
    },
    {
        when: 'billed on the 31st, 21 of the 31 days from 28 February to 31 March',
        startedAt: utc('2027-01-31'),
        cycle: 'MONTHLY',
        now: utc('2027-03-10'),
        periods: 98,
        upgrade: 33.87,
        version: 2.03,
    },
    {
        // Midnight in Berlin is 23:00 UTC in winter and 22:00 in summer: read in
        // UTC, the month from 28 February would end on 1 March.
        when: 'billed on the 1st in Berlin, 21 of the 31 days of a March the clocks change in',
        startedAt: at('2027-01-31T23:00:00.000Z'),
        cycle: 'MONTHLY',
        now: at('2027-03-10T23:00:00.000Z'),
        options: openedInBerlin(at('2027-01-31T23:00:00.000Z')),
        periods: 98,
        upgrade: 33.87,
        version: 2.03,
    },
    {
        // Two months of the plan, of Signing at 12 and of Warehouse at 5.
        when: 'with add-ons that run on beside it, the difference of the plan alone',
        cycle: 'MONTHLY',
        now: utc('2026-12-21'),
        options: { addOns: [SIGNING, WAREHOUSE] },
        periods: 132,
        upgrade: 17.74,
        version: 1.06,
    },
    {
        when: 'cancelled for the end of the month that runs by now, the rest of that month',
        cycle: 'MONTHLY',
        now: utc('2026-12-21'),
        options: {
            subscription: {
                canceledAt: utc('2026-11-25'),
                canceledEffectiveAt: utc('2027-01-01'),
            },
        },
        periods: 98,
        upgrade: 17.74,
        version: 1.06,
    },
];

const inEachOrder = CASES.flatMap(({ orders = EITHER_ORDER, ...one }) =>
    orders.map((order) => ({ ...one, order })),
);

// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
// @requirement SC-CHG-044 — An upgrade made before a late renewal is quoted for the period that runs by then
describe('an upgrade in the same rhythm once the period is over', () => {
    for (const { when, order, periods, upgrade, ...tenant } of inEachOrder) {
        test(`${when}: ${order}`, async (t) => {
            const { shown, account } = await actingAt(t, tenant, order, toBusiness(tenant.cycle));

            assert.equal(shown.proration.prorataDeltaNet, upgrade);
            assert.equal(shown.dueNet, upgrade);
            assert.equal(owedOf(account), toCents(periods + upgrade) / 100);
        });
    }

    test('an add-on the plan includes and nobody charged for the new month is credited nothing', async (t) => {
        const { shown, account } = await actingAt(
            t,
            {
                cycle: 'MONTHLY',
                now: utc('2026-12-21'),
                options: { addOns: [ADD_ONS.dms] },
            },
            CHANGE_FIRST,
            toBusiness('MONTHLY'),
        );

        assert.equal(shown.addOnsEnding.length, 1, 'premise: BUSINESS includes DMS');
        assert.equal(shown.dueNet, 17.74);
        assert.equal(shown.creditToAccountNet, 0);
        assert.equal(
            owedOf(account, ({ periodStart }) => periodStart >= utc('2026-12-21')),
            17.74,
        );
    });
});

// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
// @requirement SC-CHG-044 — An upgrade made before a late renewal is quoted for the period that runs by then
describe('a newer version of the plan taken once the period is over', () => {
    for (const { when, order, periods, version, ...tenant } of inEachOrder) {
        test(`${when}: ${order}`, async (t) => {
            const { shown, account } = await actingAt(t, tenant, order, toTheNewerVersion);

            assert.equal(shown.dueNet, version);
            assert.equal(owedOf(account), toCents(periods + version) / 100);
        });
    }
});

// @requirement SC-CHG-044 — An upgrade made before a late renewal is quoted for the period that runs by then
// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the tax of a change made once the period is over', () => {
    const NOW = utc('2026-12-21');
    for (const [change, act] of [
        ['an upgrade', (tenant) => tenant.preview('BUSINESS')],
        ['a newer version of the plan', (tenant) => tenant.offer()],
    ]) {
        test(`${change} is asked for the rest of the period that runs by now`, async (t) => {
            const asked = [];
            const subscribers = {
                async quotedTaxFor(_subject, period) {
                    asked.push(period);
                    return { basis: 'decided', kind: 'standard', rate: 19 };
                },
                refusalOfQuoted: () => null,
                grossOfOneInvoice: () => null,
            };

            await actingAt(
                t,
                { cycle: 'MONTHLY', now: NOW, options: { subscribers } },
                CHANGE_FIRST,
                act,
            );

            assert.deepEqual(asked, [{ from: NOW, until: utc('2027-01-01') }]);
        });
    }
});

// @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
describe('the gross of a change made once the period is over', () => {
    const subscribers = {
        quotedTaxFor: async () => ({ basis: 'decided', kind: 'standard', rate: 19 }),
        refusalOfQuoted: () => null,
        grossOfOneInvoice: (tax, net) => toCents((net * (100 + tax.rate)) / 100) / 100,
    };
    // Before its renewal the difference is booked together with the month the
    // renewal opens, and one invoice charges both. A year opens at once.
    for (const [change, act, order, due] of [
        ['an upgrade', toBusiness('MONTHLY'), CHANGE_FIRST, [17.74, null]],
        ['an upgrade', toBusiness('MONTHLY'), RENEWAL_FIRST, [17.74, 21.11]],
        ['a newer version of the plan', toTheNewerVersion, CHANGE_FIRST, [1.06, null]],
        ['a newer version of the plan', toTheNewerVersion, RENEWAL_FIRST, [1.06, 1.26]],
        ['an upgrade into the year', toBusiness('YEARLY'), CHANGE_FIRST, [990, 1178.1]],
    ]) {
        test(`${change}, ${order}: ${due[1] ?? 'none'} beside ${due[0]}`, async (t) => {
            const { shown } = await actingAt(
                t,
                { cycle: 'MONTHLY', now: utc('2026-12-21'), options: { subscribers } },
                order,
                act,
            );

            assert.deepEqual([shown.dueNet, shown.dueGross], due);
        });
    }
});

// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
describe('what is charged nothing now stays so once the period is over', () => {
    const TRIAL_ENDS = utc('2027-01-01');

    test('in a trial, whatever window its row names', async (t) => {
        const { shown, account } = await actingAt(
            t,
            {
                cycle: 'MONTHLY',
                now: utc('2026-12-21'),
                options: {
                    charged: false,
                    subscription: { status: 'TRIAL', trialEndsAt: TRIAL_ENDS },
                },
            },
            CHANGE_FIRST,
            async (tenant) => ({
                upgrade: await tenant.preview('BUSINESS'),
                version: await tenant.offer(),
            }),
        );

        assert.equal(shown.upgrade.proration, null);
        assert.equal(shown.upgrade.dueNet, 0);
        assert.equal(shown.version.dueNet, 0);
        assert.equal(owedOf(account), 0);
    });

    test('a newer version taken before a first period', async (t) => {
        const { shown } = await actingAt(
            t,
            {
                cycle: 'MONTHLY',
                now: utc('2026-12-21'),
                options: {
                    charged: false,
                    subscription: { currentPeriodStart: null, currentPeriodEnd: null },
                },
            },
            CHANGE_FIRST,
            (tenant) => tenant.offer(),
        );

        assert.equal(shown.dueNet, 0);
    });

    test('a cheaper plan, which is made later', async (t) => {
        const { shown } = await actingAt(
            t,
            { cycle: 'MONTHLY', now: utc('2026-12-21') },
            CHANGE_FIRST,
            (tenant) => tenant.preview('ECO'),
        );

        assert.equal(shown.isImmediate, false);
        assert.equal(shown.proration, null);
        assert.equal(shown.dueNet, 0);
    });

    test('the plan it is on already, in the rhythm it is billed in', async (t) => {
        const { shown } = await actingAt(
            t,
            { cycle: 'MONTHLY', now: utc('2026-12-21') },
            CHANGE_FIRST,
            (tenant) => tenant.preview('STANDARD'),
        );

        assert.equal(shown.changeType, 'NOOP');
        assert.equal(shown.dueNet, 0);
    });
});

// @requirement SC-BUN-003 — The first period of a booking is short, and charged for exactly that stretch
describe('an add-on booked once the period of its plan is over', () => {
    const booking = (cycle) => async (tenant) => {
        const shown = await tenant.previewOfBooking(WAREHOUSE, cycle);
        await tenant.book(WAREHOUSE, cycle);
        return { ...shown, booked: { ...tenant.account.bookings[0] } };
    };
    const BOOKED = [
        {
            when: 'by the month, twenty days after: 11 of 31 days',
            cycle: 'MONTHLY',
            now: utc('2026-12-21'),
            costs: 1.77,
            until: utc('2027-01-01'),
        },
        {
            when: 'by the year, twenty days after: 346 of 366 days',
            cycle: 'YEARLY',
            now: utc('2027-11-21'),
            costs: 47.27,
            until: utc('2028-11-01'),
        },
        {
            when: 'by the year, two whole years after that: 345 of 365 days',
            cycle: 'YEARLY',
            now: utc('2029-11-21'),
            costs: 47.26,
            until: utc('2030-11-01'),
        },
        {
            // The plan's year ends on 28 February but in a leap year, and the
            // add-on's with it: 356 of 366 days.
            when: 'by the year beside a plan billed on 29 February, into a leap year',
            startedAt: utc('2028-02-29'),
            cycle: 'YEARLY',
            now: utc('2031-03-10'),
            costs: 48.63,
            until: utc('2032-02-29'),
        },
    ];

    for (const { when, costs, until, ...tenant } of BOOKED) {
        for (const order of EITHER_ORDER) {
            test(`${when}: ${order}`, async (t) => {
                const { shown, account } = await actingAt(t, tenant, order, booking(tenant.cycle));

                assert.equal(shown.dueNet, costs);
                assert.deepEqual(shown.firstPeriodEnd, until);
                assert.deepEqual(shown.booked.currentPeriodEnd, until);
                assert.equal(
                    owedOf(account, ({ source }) => source === 'bundle'),
                    costs,
                );
            });
        }
    }
});
