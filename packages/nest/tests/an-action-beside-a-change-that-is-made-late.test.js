import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe } from 'node:test';

import { Logger } from '@nestjs/common';

import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    ORDERS,
    books,
    byTheYear,
    cancels,
    costsInEveryOrder,
    failingFor,
    looksAndCancels,
    looksAndChanges,
    onBusiness,
    onStandard,
    refused,
    schedules,
    schedulesBusiness,
    writesTheContractAgain,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

// STANDARD costs 49 a month and 490 a year, BUSINESS 99 and 990, ECO 29 and 290.
// Storage costs 5 beside every plan, Warehouse 3 beside BUSINESS and else 5.

const { storage: STORAGE, dms: DMS } = ADD_ONS;
const UNTIL_FEBRUARY = '2027-02-05';
const { 'the renewal before the run, failing for 35 nights': A_MONTH_LATE, ...WITHIN_A_DAY } =
    ORDERS;
const ONLY_A_MONTH_LATE = {
    orders: { 'the renewal before the run, failing for 35 nights': A_MONTH_LATE },
};
/** Made on time, and on the ninth of the month with either job first. */
const ON_TIME_OR_ON_THE_NINTH = {
    'the renewal before the run': ORDERS['the renewal before the run'],
    ...failingFor(8),
};
/** Made then, or by what the tenant does while the run fails. */
const ON_TIME_LATE_OR_BY_THE_TENANT = {
    ...ON_TIME_OR_ON_THE_NINTH,
    ...ONLY_A_MONTH_LATE.orders,
};
/** Made on time, or a fortnight after the date with either job first. */
const ON_TIME_OR_FOR_A_FORTNIGHT = {
    'the renewal before the run': ORDERS['the renewal before the run'],
    ...failingFor(14),
};
/** The last step's answer is `expected`. */
const answers = (expected) => (tenant) => assert.deepEqual(tenant.answers.at(-1), expected);

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('a change of plan once a late change was made', () => {
    const bookedOnTheFifth = books(STORAGE, '2026-12-05T09:00');

    costsInEveryOrder(
        'to the dearer plan by the month, on the fifteenth',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                bookedOnTheFifth,
                looksAndChanges('BUSINESS', 'MONTHLY', '2026-12-15T00:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // 17 of 31 days of the 50 between the plans.
        { plan: 99 + 49 + 27.42 + 2 * 99, 'bv-storage': 4.35 + 2 * 5 },
        {
            orders: ON_TIME_LATE_OR_BY_THE_TENANT,
            also: answers({ dueNet: 27.42, immediate: true }),
        },
    );

    costsInEveryOrder(
        'to the dearer plan by the year, on the fifteenth',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                bookedOnTheFifth,
                looksAndChanges('BUSINESS', 'YEARLY', '2026-12-15T00:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // The year less 17 of 31 days of 49; Storage's months follow the new window,
        // to 15 January and to 15 February: 2.26 is 14 of 31 days.
        { plan: 99 + 49 + 990 - 26.87, 'bv-storage': 4.35 + 2.26 + 5 },
        {
            orders: ON_TIME_LATE_OR_BY_THE_TENANT,
            also: answers({ dueNet: 963.13, immediate: true }),
        },
    );

    costsInEveryOrder(
        'from a month begun late to the year of the same plan, which waits for the end of the month',
        () => ({
            tenant: onStandard(),
            steps: [
                schedulesBusiness,
                bookedOnTheFifth,
                looksAndChanges('BUSINESS', 'YEARLY', '2026-12-15T00:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 49 + 99 + 990, 'bv-storage': 4.35 + 2 * 5 },
        { orders: ON_TIME_LATE_OR_BY_THE_TENANT, also: answers({ dueNet: 0, immediate: false }) },
    );

    costsInEveryOrder(
        'from a year begun late to the dearer plan by the year',
        () => ({
            tenant: onStandard(),
            steps: [
                schedules('STANDARD', 'YEARLY'),
                bookedOnTheFifth,
                looksAndChanges('BUSINESS', 'YEARLY', '2026-12-15T00:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // 351 of 365 days of the 500 between the plans.
        { plan: 49 + 490 + 480.82, 'bv-storage': 4.35 + 2 * 5 },
        {
            orders: ON_TIME_LATE_OR_BY_THE_TENANT,
            also: answers({ dueNet: 480.82, immediate: true }),
        },
    );

    costsInEveryOrder(
        'to a third plan at the end of the month',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                bookedOnTheFifth,
                schedules('ECO', 'MONTHLY', '2026-12-12T09:00'),
            ],
            until: '2027-04-05',
        }),
        { plan: 99 + 49 + 4 * 29, 'bv-storage': 4.35 + 4 * 5 },
        { orders: ON_TIME_LATE_OR_BY_THE_TENANT },
    );

    costsInEveryOrder(
        'an add-on booked instead costs its days beside the new plan',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                bookedOnTheFifth,
                books(WAREHOUSE, '2026-12-20T00:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // 12 of 31 days.
        {
            plan: 99 + 3 * 49,
            'bv-storage': 4.35 + 2 * 5,
            'bv-warehouse': 1.94 + 2 * 5,
        },
        { orders: ON_TIME_OR_ON_THE_NINTH },
    );

    const upgradeInTheMiddleOfAMonthFromThe28th = () => ({
        tenant: onBusiness({ startedAt: utc('2027-01-31') }),
        steps: [
            schedules('STANDARD', 'MONTHLY', '2027-02-10T09:00'),
            looksAndChanges('BUSINESS', 'MONTHLY', '2027-03-14T00:00'),
        ],
        until: '2027-05-05',
    });
    costsInEveryOrder(
        'begun on the 31st and changed on 28 February, half of the next month is half of the difference',
        upgradeInTheMiddleOfAMonthFromThe28th,
        // The month runs from the 28th: 14 of 28 days of 50.
        { plan: 99 + 49 + 25 + 2 * 99 },
        {
            orders: { ...ORDERS, ...failingFor(5) },
            also: answers({ dueNet: 25, immediate: true }),
        },
    );

    costsInEveryOrder(
        'from the year to the month, another plan scheduled in its first month',
        () => ({
            tenant: byTheYear('2026-01-01'),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                schedules('ECO', 'MONTHLY', '2027-01-10T09:00'),
            ],
            until: '2027-04-05',
        }),
        { plan: 490 + 49 + 3 * 29 },
    );

    costsInEveryOrder(
        'from the year to the month, the dearer plan taken in its first month',
        () => ({
            tenant: byTheYear('2026-01-01'),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                looksAndChanges('BUSINESS', 'MONTHLY', '2027-01-10T09:00'),
            ],
            until: '2027-04-05',
        }),
        // 22 of 31 days of 50.
        { plan: 490 + 49 + 35.48 + 3 * 99 },
        { also: answers({ dueNet: 35.48, immediate: true }) },
    );
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a change scheduled in the first days of a year another change opened', () => {
    costsInEveryOrder(
        'waits for the end of that year',
        () => ({
            tenant: onStandard(),
            steps: [
                schedules('STANDARD', 'YEARLY'),
                schedules('ECO', 'MONTHLY', '2026-12-10T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 49 + 490 },
        {
            orders: { ...ORDERS, ...failingFor(9) },
            also: ({ account: { subscription } }) =>
                assert.deepEqual(subscription.pendingEffectiveAt, utc('2027-12-01')),
        },
    );
});

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('the months of an add-on beside a plan that changes on 28 February', () => {
    /** Each period of `source` begins where the one before it ended. */
    const noDayTwiceOrFree = (account, source) => {
        const periods = account.ledger.rows
            .filter((row) => row.source === source)
            .sort((a, b) => a.periodStart - b.periodStart);
        assert.deepEqual(
            periods.slice(1).map((period) => period.periodStart),
            periods.slice(0, -1).map((period) => period.periodEnd),
        );
    };
    const given = () => ({
        tenant: onBusiness({ startedAt: utc('2027-01-31'), addOns: [STORAGE] }),
        steps: [schedules('STANDARD', 'MONTHLY', '2027-02-10T09:00')],
        until: '2027-06-05',
    });
    // The month a renewal opened for the add-on before the change was made ends
    // on the 31st; the one after it is shortened to the plan's 28th. Which month
    // is shortened, and rounded, is what the orders differ in.
    for (const [name, storage] of [
        ['the renewal before the run', 24.52],
        ['the run before the renewal', 25],
        ['the run before the renewal, failing once', 24.52],
        ['the renewal before the run, failing for 35 nights', 25.15],
    ]) {
        costsInEveryOrder(
            'each day is charged once',
            given,
            { plan: 99 + 4 * 49, 'bv-storage': storage },
            {
                orders: { [name]: ORDERS[name] },
                also: ({ account }) => {
                    noDayTwiceOrFree(account, 'plan');
                    noDayTwiceOrFree(account, 'bundle');
                },
            },
        );
    }
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a cancellation beside a scheduled change', () => {
    costsInEveryOrder(
        'declared after the date, it lands at the end of the month the change opened',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), cancels('2026-12-10T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 49 },
        { orders: { ...ORDERS, ...failingFor(14) }, also: answers('2027-01-01') },
    );

    costsInEveryOrder(
        'declared too late for the date, it lands a month after it, and the change is made',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), cancels('2026-11-20T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 49 },
        { also: answers('2027-01-01') },
    );

    // @requirement SC-CANC-040 — A cancellation lands by the subscription it finds when it is written
    costsInEveryOrder(
        'from the year to the month, it lands by the month',
        () => ({
            tenant: byTheYear('2026-11-01', {
                subscription: { minimumTermUntil: utc('2027-11-01') },
            }),
            steps: [
                schedules('STANDARD', 'MONTHLY', '2027-10-10T09:00'),
                cancels('2027-11-10T09:00'),
            ],
            until: '2028-02-05',
        }),
        { plan: 490 + 49 },
        { also: answers('2027-12-01') },
    );

    // @requirement SC-CANC-040 — A cancellation lands by the subscription it finds when it is written
    costsInEveryOrder(
        'from the month to the year, it lands at the end of the year',
        () => ({
            tenant: onStandard(),
            steps: [schedules('STANDARD', 'YEARLY'), cancels('2026-12-10T09:00')],
            until: '2028-02-05',
        }),
        { plan: 49 + 490 },
        { also: answers('2027-12-01') },
    );
});

// @requirement SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to
describe('a cancellation while the change is due, for the day the account shows', () => {
    for (const [what, tenant, to, charged, endsOn] of [
        [
            'from the year to the month',
            () => byTheYear('2025-12-01'),
            ['STANDARD', 'MONTHLY'],
            { plan: 490 + 49 },
            '2027-01-01',
        ],
        [
            'from the month to the year',
            () => onStandard(),
            ['STANDARD', 'YEARLY'],
            { plan: 49 + 490 },
            '2027-12-01',
        ],
        [
            'in the same rhythm',
            () => onBusiness(),
            ['STANDARD', 'MONTHLY'],
            { plan: 99 + 49 },
            '2027-01-01',
        ],
    ]) {
        for (const [whether, fails] of [
            ['made as they cancel', false],
            ['that cannot be made then', true],
        ]) {
            for (const [renewed, leavesDueChangesOut] of [
                ['its row renewed', false],
                ['its row left with the window that is over', true],
            ]) {
                costsInEveryOrder(
                    `${what}, ${whether}, ${renewed}: it ends where it would after a run on time`,
                    () => ({
                        tenant: tenant(),
                        steps: [schedules(...to), looksAndCancels('2026-12-10T09:00', { fails })],
                        until: '2028-02-05',
                        leavesDueChangesOut,
                    }),
                    charged,
                    { orders: ON_TIME_OR_FOR_A_FORTNIGHT, also: answers(endsOn) },
                );
            }
        }
    }
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a cancellation in the first month of a yearly plan that became a monthly one', () => {
    const cancelledOnTheTenth = (steps = []) => ({
        tenant: byTheYear('2026-01-01'),
        steps: [schedules('STANDARD', 'MONTHLY'), ...steps, cancels('2027-01-10T09:00')],
        until: '2027-04-05',
    });
    const orders = { ...ORDERS, ...failingFor(14) };

    costsInEveryOrder(
        'it lands at the end of that month',
        () => cancelledOnTheTenth(),
        { plan: 490 + 49 },
        { orders, also: answers('2027-02-01') },
    );

    costsInEveryOrder(
        'it lands at the end of that month beside an add-on booked in it',
        () => cancelledOnTheTenth([books(STORAGE, '2027-01-05T09:00')]),
        // 27 of 31 days of 5.
        { plan: 490 + 49, 'bv-storage': 4.35 },
        { orders, also: answers('2027-02-01') },
    );
});

// @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('an end at once under a withdrawal, beside a scheduled change', () => {
    /** Ends the subscription, or its first add-on, and answers the credit named before it. */
    const endsAtOnce = (what) => [
        '2026-12-10T09:00',
        async (tenant) => {
            const { account } = tenant;
            const at = new Date();
            account.toldOfWithdrawal({
                id: 'fw-1',
                featureKey: 'EXPORT',
                effectiveFrom: utc('2026-12-08'),
                liftedFrom: null,
                liftedAt: null,
            });
            const booking = what === 'the add-on' ? account.bookings[0].id : null;
            const { creditNet } = await account.service.creditOfEnding('t1', [booking], at);
            account.endAtOnce(at, booking);
            if (booking) await writesTheContractAgain(null)[1](tenant);
            else await account.supersede(at);
            await account.charge(at);
            return creditNet;
        },
    ];
    const withWarehouse = (steps) => () => ({
        tenant: onBusiness({ addOns: [WAREHOUSE] }),
        steps: [schedules('STANDARD', 'MONTHLY'), ...steps],
        until: UNTIL_FEBRUARY,
    });

    costsInEveryOrder(
        'the subscription ends: the rest of the month is credited at the new plan’s price',
        withWarehouse([endsAtOnce('the subscription')]),
        // 22 of 31 days of 49 and of 5.
        { plan: 99 + 49 - 34.77, 'bv-warehouse': 3 + 5 - 3.55 },
        { orders: WITHIN_A_DAY, also: answers(38.32) },
    );
    costsInEveryOrder(
        'the subscription ends once a late change was made, beside an add-on booked before it',
        withWarehouse([books(STORAGE, '2026-12-05T09:00'), endsAtOnce('the subscription')]),
        // 22 of Storage's 27 days, too.
        {
            plan: 99 + 49 - 34.77,
            'bv-warehouse': 3 + 5 - 3.55,
            'bv-storage': 4.35 - 3.54,
        },
        { orders: failingFor(8), also: answers(41.86) },
    );
    costsInEveryOrder(
        'the add-on ends: its rest is credited at its price beside the new plan',
        withWarehouse([endsAtOnce('the add-on')]),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 5 - 3.55 },
        { orders: WITHIN_A_DAY, also: answers(3.55) },
    );
    costsInEveryOrder(
        'the add-on ends once a late change was made, beside one booked before it',
        withWarehouse([books(STORAGE, '2026-12-05T09:00'), endsAtOnce('the add-on')]),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 5 - 3.55, 'bv-storage': 4.35 + 2 * 5 },
        { orders: failingFor(8), also: answers(3.55) },
    );
});

// @requirement SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to
describe('an action taken while the change is still due has it made first', () => {
    /** The page was refused once, and what holds then is what its second question answers. */
    const askedTwice = (expected) => (tenant) => {
        assert.deepEqual(refused(tenant), ['SUBSCRIPTION_CHANGED']);
        answers(expected)(tenant);
    };

    costsInEveryOrder(
        'the dearer plan by the month waits for the end of the year the change began',
        () => ({
            tenant: onStandard({ addOns: [WAREHOUSE, DMS] }),
            steps: [
                schedules('STANDARD', 'YEARLY'),
                looksAndChanges('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 49 + 490, 'bv-warehouse': 4 * 5, 'bv-dms': 4 * 15 },
        { ...ONLY_A_MONTH_LATE, also: askedTwice({ dueNet: 0, immediate: false }) },
    );

    costsInEveryOrder(
        'the dearer plan by the year takes off the rest of the month the change began',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                looksAndChanges('BUSINESS', 'YEARLY', '2026-12-10T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // The year less 22 of 31 days of 49.
        { plan: 99 + 49 + 990 - 34.77 },
        { ...ONLY_A_MONTH_LATE, also: askedTwice({ dueNet: 955.23, immediate: true }) },
    );

    costsInEveryOrder(
        'the dearer plan by the year, which includes an add-on',
        () => ({
            tenant: onStandard({ addOns: [WAREHOUSE, DMS] }),
            steps: [
                schedules('ECO', 'MONTHLY'),
                looksAndChanges('BUSINESS', 'YEARLY', '2026-12-10T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // The year less 22 of 31 days of 29, and of DMS's 15, which BUSINESS
        // includes. Warehouse's months follow the new window: 9 of 31 days of 3
        // up to 10 January, then a month.
        {
            plan: 49 + 29 + 990 - 20.58,
            'bv-warehouse': 5 + 5 + 0.87 + 3,
            'bv-dms': 15 + 15 - 10.65,
        },
        { ...ONLY_A_MONTH_LATE, also: askedTwice({ dueNet: 958.77, immediate: true }) },
    );

    const passedOver =
        (steps, tenant = onStandard()) =>
        () => ({
            tenant,
            steps,
            until: UNTIL_FEBRUARY,
            leavesDueChangesOut: true,
        });
    costsInEveryOrder(
        'passed over by the renewal, the change itself costs what it costs elsewhere',
        passedOver([schedules('STANDARD', 'MONTHLY')], onBusiness({ addOns: [WAREHOUSE] })),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 3 * 5 },
    );
    costsInEveryOrder(
        'passed over by the renewal, the dearer plan by the month',
        passedOver([
            schedules('STANDARD', 'YEARLY'),
            looksAndChanges('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
        ]),
        { plan: 49 + 490 },
        { ...ONLY_A_MONTH_LATE, also: askedTwice({ dueNet: 0, immediate: false }) },
    );
    costsInEveryOrder(
        'passed over by the renewal, the dearer plan by the year',
        passedOver([
            schedules('STANDARD', 'YEARLY'),
            looksAndChanges('BUSINESS', 'YEARLY', '2026-12-10T09:00'),
        ]),
        // 356 of 365 days of the 500 between the plans.
        { plan: 49 + 490 + 487.67 },
        { ...ONLY_A_MONTH_LATE, also: askedTwice({ dueNet: 487.67, immediate: true }) },
    );
    costsInEveryOrder(
        'passed over by the renewal, a cheaper plan waits for the end of the year',
        passedOver([
            schedules('STANDARD', 'YEARLY'),
            schedules('ECO', 'MONTHLY', '2026-12-10T09:00'),
        ]),
        { plan: 49 + 490 },
        {
            ...ONLY_A_MONTH_LATE,
            also: ({ account: { subscription } }) =>
                assert.deepEqual(subscription.pendingEffectiveAt, utc('2027-12-01')),
        },
    );
    costsInEveryOrder(
        'passed over by the renewal, a cancellation lands at the end of the month the change began',
        passedOver([schedules('STANDARD', 'MONTHLY'), cancels('2026-12-10T09:00')], onBusiness()),
        { plan: 99 + 49 },
        { orders: { ...ONLY_A_MONTH_LATE.orders, ...failingFor(14) }, also: answers('2027-01-01') },
    );
});
