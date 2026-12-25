import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe } from 'node:test';

import { Logger } from '@nestjs/common';

import { STORAGE_2, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import {
    ORDERS,
    books,
    byTheYear,
    costsInEveryOrder,
    endsTheAddOn,
    failingFor,
    movesTheAddOn,
    onBusiness,
    onStandard,
    schedules,
    schedulesBusiness,
    sevenOffForThreeMonths,
    writesTheContractAgain,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month; the change is
// scheduled for 1 December 2026. Storage costs 5 beside either plan, Warehouse
// 3 beside BUSINESS and 5 beside STANDARD. December has 31 days. A price an
// add-on is booked at is kept for its first period, which was shown with it.

const { storage: STORAGE, dms: DMS } = ADD_ONS;
const LATE = {
    ...failingFor(9),
    'the renewal before the run, failing for 35 nights':
        ORDERS['the renewal before the run, failing for 35 nights'],
};
const UP_TO_SIX_NIGHTS_LATE = {
    'the renewal before the run': ORDERS['the renewal before the run'],
    'the run before the renewal': ORDERS['the run before the renewal'],
    ...failingFor(6),
};
const UNTIL_FEBRUARY = '2027-02-05';

/** What each line of `contract` costs, by what it is for; a discount takes off. */
const linesOf = (contract) =>
    Object.fromEntries(
        contract.lineItems.map((item) => [item.sourceKey ?? item.kind, item.priceNet]),
    );

/** The contract the change was made with: the one its plan's first period is charged under. */
const contractOfTheChange = ({ account }) => {
    const { contractId } = account.ledger.rows.find(
        (row) => row.source === 'plan' && row.periodStart.getTime() === utc('2026-12-01').getTime(),
    );
    return account.contracts.byId.get(contractId);
};

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('an add-on booked after the date of a change that is made late', () => {
    for (const [direction, tenant, change] of [
        ['to the cheaper plan', onBusiness, schedules('STANDARD', 'MONTHLY')],
        ['to the dearer plan', onStandard, schedulesBusiness],
    ]) {
        costsInEveryOrder(
            `${direction}, booked ten minutes into the date`,
            () => ({
                tenant: tenant(),
                steps: [change, books(STORAGE, '2026-12-01T00:10')],
                until: '2026-12-30',
            }),
            { plan: 99 + 49, 'bv-storage': 5 },
            { orders: UP_TO_SIX_NIGHTS_LATE },
        );
        costsInEveryOrder(
            `${direction}, booked on the sixth`,
            () => ({
                tenant: tenant(),
                steps: [change, books(STORAGE, '2026-12-06T00:10')],
                until: '2026-12-30',
            }),
            // 26 of 31 days.
            { plan: 99 + 49, 'bv-storage': 4.19 },
            { orders: { ...failingFor(5), ...failingFor(9) } },
        );
    }

    costsInEveryOrder(
        'its first period costs what it was booked for beside the old plan, each later one what the new plan asks',
        () => ({
            tenant: onBusiness(),
            steps: [schedules('STANDARD', 'MONTHLY'), books(WAREHOUSE, '2026-12-05T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        // 27 of 31 days at 3, then two months at 5.
        { plan: 99 + 3 * 49, 'bv-warehouse': 2.61 + 2 * 5 },
        { orders: LATE },
    );

    costsInEveryOrder(
        'one that was running costs what the new plan asks from the date',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY'), books(STORAGE, '2026-12-05T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 3 * 5, 'bv-storage': 4.35 + 2 * 5 },
        { orders: { ...ORDERS, ...LATE } },
    );

    costsInEveryOrder(
        'one the new plan holds whole ends as it began, costs nothing, and is not in the contract of the change',
        () => ({
            tenant: byTheYear('2025-12-01'),
            steps: [schedules('BUSINESS', 'MONTHLY'), books(DMS, '2026-12-05T00:10')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 490 + 3 * 99 },
        {
            orders: LATE,
            also: (tenant) => {
                const contract = contractOfTheChange(tenant);
                assert.equal(contract.priceSnapshot.totalNet, 99);
                const [booking] = tenant.account.bookings;
                assert.deepEqual(booking.canceledEffectiveAt, booking.startedAt);
            },
        },
    );

    costsInEveryOrder(
        'one the new plan holds whole that ran before ends on the date',
        () => ({
            tenant: byTheYear('2025-12-01', { addOns: [DMS] }),
            steps: [schedules('BUSINESS', 'MONTHLY'), writesTheContractAgain('2026-12-05T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 490 + 3 * 99, 'bv-dms': 12 * 15 },
        {
            orders: { ...ORDERS, ...LATE },
            also: ({ account }) =>
                assert.deepEqual(account.bookings[0].canceledEffectiveAt, utc('2026-12-01')),
        },
    );
});

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('a code beside a change that is made late', () => {
    const redeemsWelcome = [
        '2026-11-12T09:00',
        (tenant) =>
            tenant.redeems({
                code: 'WELCOME',
                valueType: 'ABSOLUTE',
                value: 10,
                durationType: 'MONTHS',
                durationValue: 3,
                redeemedAt: new Date(),
            }),
    ];

    costsInEveryOrder(
        'a code for three months, one of them before the date, ends where it ends for a change on time',
        () => ({
            tenant: onBusiness({ lines: [sevenOffForThreeMonths()] }),
            steps: [schedules('STANDARD', 'MONTHLY'), books(STORAGE, '2026-12-05T09:00')],
            until: '2027-04-05',
        }),
        { plan: 99 + 5 * 49, discount: -3 * 7, 'bv-storage': 4.35 + 4 * 5 },
        {
            orders: { ...ORDERS, ...LATE },
            also: (tenant, { fails }) => {
                if (fails < 9) return;
                // Both months left are counted from the date, so the contract
                // names the code, also where the run comes in the second.
                assert.deepEqual(linesOf(contractOfTheChange(tenant)), {
                    STANDARD: 49,
                    STORAGE: 5,
                    CODE: -7,
                });
                assert.equal(contractOfTheChange(tenant).priceSnapshot.totalNet, 47);
            },
        },
    );

    costsInEveryOrder(
        'a code redeemed once the change was scheduled is taken off from the date',
        () => ({
            tenant: onBusiness(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                redeemsWelcome,
                books(STORAGE, '2026-12-05T09:00'),
            ],
            until: '2027-04-05',
        }),
        // 10 with tax is 8.40 without.
        { plan: 99 + 5 * 49, discount: -3 * 8.4, 'bv-storage': 4.35 + 4 * 5 },
        { orders: { ...ORDERS, ...LATE } },
    );

    costsInEveryOrder(
        'a code a contract by the month named after the date is taken off the year for its three months',
        () => ({
            tenant: onStandard(),
            steps: [
                schedules('STANDARD', 'YEARLY'),
                redeemsWelcome,
                books(STORAGE, '2026-12-05T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 49 + 490, discount: -3 * 8.4, 'bv-storage': 4.35 + 2 * 5 },
        { orders: LATE },
    );

    costsInEveryOrder(
        'a code in the contract written again after the date is taken off the year for the months left',
        () => ({
            tenant: onStandard({ lines: [sevenOffForThreeMonths()] }),
            steps: [schedules('STANDARD', 'YEARLY'), writesTheContractAgain('2026-12-05T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 49 + 490, discount: -7 - 2 * 7 },
        { orders: { ...ORDERS, ...LATE } },
    );
});

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('an add-on that ends around the date of a change that is made late', () => {
    costsInEveryOrder(
        'cancelled after the date, it is charged the month it still runs',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY'), endsTheAddOn(WAREHOUSE, '2026-12-05T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 5 },
        { orders: { ...ORDERS, ...LATE } },
    );

    costsInEveryOrder(
        'cancelled to the date, it is charged nothing after it',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [schedules('STANDARD', 'MONTHLY'), endsTheAddOn(WAREHOUSE, '2026-11-20T09:00')],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 },
    );

    costsInEveryOrder(
        'ended before the run comes, its last month is charged and the contract of the change grants it nothing',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                [
                    '2026-11-25T09:00',
                    ({ account }) => {
                        Object.assign(account.bookings[0], {
                            canceledAt: new Date(),
                            canceledEffectiveAt: utc('2027-01-01'),
                        });
                    },
                ],
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 5 },
        {
            also: (tenant, { fails }) => {
                if (fails < 35) return;
                const contract = contractOfTheChange(tenant);
                assert.equal(linesOf(contract).WAREHOUSE, 5);
                assert.equal(contract.entitlementSnapshot.quotas.gb, undefined);
            },
        },
    );

    costsInEveryOrder(
        'one booked and one cancelled after the date are each charged their days',
        () => ({
            tenant: onBusiness({ addOns: [WAREHOUSE] }),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                books(STORAGE, '2026-12-03T00:10'),
                endsTheAddOn(WAREHOUSE, '2026-12-05T09:00'),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // Storage from the third: 29 of 31 days.
        { plan: 99 + 3 * 49, 'bv-warehouse': 3 + 5, 'bv-storage': 4.68 + 2 * 5 },
        { orders: { ...ORDERS, ...LATE } },
    );
});

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('a version that moves around the date of a change', () => {
    const withStorage = () => onBusiness({ addOns: [STORAGE] });
    const toldToMoveOn = (day) => [
        '2026-11-05T00:00',
        ({ account }) => {
            account.toldOfAddOnRetirement(account.bookings[0].id, {
                retired: STORAGE.id,
                replacement: STORAGE_2.id,
                effectiveAt: utc(day),
            });
        },
    ];
    const retired = (booking) => ({
        retirementId: 'bret-1',
        kind: 'move',
        addOn: { bundleVersionId: STORAGE_2.id, subscriptionBundleId: booking.id },
    });

    costsInEveryOrder(
        'an add-on switched to a dearer version on the fifth pays the difference from there',
        () => ({
            tenant: withStorage(),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                movesTheAddOn(STORAGE_2, '2026-12-05T00:00', (booking) => ({
                    addOnSwitch: {
                        subscriptionBundleId: booking.id,
                        fromBundleVersionId: STORAGE.id,
                        bundleVersionId: STORAGE_2.id,
                        effectiveAt: utc('2026-12-05'),
                    },
                })),
            ],
            until: UNTIL_FEBRUARY,
        }),
        // November and December at 5, 27 of 31 days of the 3 between them, two months at 8.
        { plan: 99 + 3 * 49, 'bv-storage-2': 2 * 5 + 2.61 + 2 * 8 },
        { orders: { ...ORDERS, ...failingFor(8) } },
    );

    costsInEveryOrder(
        'an add-on version retired on the date costs its replacement’s price from it',
        () => ({
            tenant: withStorage(),
            steps: [
                toldToMoveOn('2026-12-01'),
                schedules('STANDARD', 'MONTHLY'),
                movesTheAddOn(STORAGE_2, '2026-12-01T00:15', retired),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-storage-2': 5 + 3 * 8 },
    );

    costsInEveryOrder(
        'an add-on version retired a month after the date costs its own price up to there',
        () => ({
            tenant: withStorage(),
            steps: [
                toldToMoveOn('2027-01-01'),
                schedules('STANDARD', 'MONTHLY'),
                movesTheAddOn(STORAGE_2, '2027-01-01T00:15', retired),
            ],
            until: UNTIL_FEBRUARY,
        }),
        { plan: 99 + 3 * 49, 'bv-storage-2': 2 * 5 + 2 * 8 },
    );

    const planRetiredOnTheDate = (tenant) => ({
        tenant,
        steps: [
            [
                '2026-11-05T00:00',
                ({ account }) => account.toldOfRetirement('pv-business', utc('2026-12-01')),
            ],
            schedules('STANDARD', 'MONTHLY'),
            [
                '2026-12-01T00:15',
                async (moving) => {
                    const { account } = moving;
                    account.subscription.planVersion = { id: 'pv-business-2', planId: 'BUSINESS' };
                    await writesTheContractAgain('2026-12-01T00:15', {
                        retirementId: 'ret-1',
                        kind: 'move',
                        onlyAsSuccessor: true,
                    })[1](moving);
                    await account.charge(new Date());
                },
            ],
        ],
        until: UNTIL_FEBRUARY,
    });
    costsInEveryOrder(
        'a plan version retired on the date charges nothing of its replacement',
        () => planRetiredOnTheDate(onBusiness()),
        { plan: 99 + 3 * 49 },
    );
    costsInEveryOrder(
        'nor is the month before the date lost where nothing had charged it by then',
        () => planRetiredOnTheDate(onBusiness({ charged: false })),
        { plan: 99 + 3 * 49 },
    );

    const withdrawsExport = [
        '2026-11-12T00:00',
        ({ account }) => {
            account.toldOfWithdrawal({
                id: 'fw-1',
                featureKey: 'EXPORT',
                effectiveFrom: utc('2026-12-01'),
                liftedFrom: null,
                liftedAt: null,
            });
            account.told.at(-1).content.lines = ['BUSINESS', 'STANDARD'].map((key) => ({
                line: 'plan',
                key,
                label: key,
                subscriptionBundleId: null,
                billingCycle: 'MONTHLY',
                reductionNet: 4,
            }));
        },
    ];
    const withdrawnFromTheDate = () => ({
        tenant: withStorage(),
        steps: [
            schedules('STANDARD', 'MONTHLY'),
            withdrawsExport,
            books(WAREHOUSE, '2026-12-05T00:00'),
        ],
        until: UNTIL_FEBRUARY,
    });
    const {
        'the renewal before the run, failing for 35 nights': aMonthLate,
        ...withinTheFirstDays
    } = ORDERS;
    costsInEveryOrder(
        'a feature withdrawn from the date takes its share off the new plan',
        withdrawnFromTheDate,
        // Warehouse is booked beside STANDARD: 27 of 31 days of 5.
        {
            plan: 99 + 3 * 49,
            discount: -3 * 4,
            'bv-storage': 4 * 5,
            'bv-warehouse': 4.35 + 2 * 5,
        },
        { orders: withinTheFirstDays },
    );
    costsInEveryOrder(
        'a feature withdrawn from the date takes its share off the new plan, made a month late',
        withdrawnFromTheDate,
        // Warehouse was booked beside BUSINESS: 27 of 31 days of 3.
        {
            plan: 99 + 3 * 49,
            discount: -3 * 4,
            'bv-storage': 4 * 5,
            'bv-warehouse': 2.61 + 2 * 5,
        },
        { orders: { 'the renewal before the run, failing for 35 nights': aMonthLate } },
    );
});

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('a price held for an add-on that switched after the date and before the run', () => {
    // Storage goes from 5 to 8 in its second version, and 3 of it are held for
    // the periods up to 1 February.
    const switchedAndHeld = movesTheAddOn(STORAGE_2, '2026-12-05T00:00', (booking) => ({
        retirementId: 'bret-1',
        kind: 'switch',
        addOn: { bundleVersionId: STORAGE_2.id, subscriptionBundleId: booking.id },
        priceHold: { amountNet: 3, until: utc('2027-02-01'), lastDay: '2027-01-31' },
    }));

    costsInEveryOrder(
        'the hold comes off its periods, also where the run comes after the last of them',
        () => ({
            tenant: onBusiness({ addOns: [STORAGE] }),
            steps: [
                [
                    '2026-11-05T00:00',
                    ({ account }) =>
                        account.toldOfAddOnRetirement(account.bookings[0].id, {
                            retired: STORAGE.id,
                            replacement: STORAGE_2.id,
                            effectiveAt: utc('2027-02-01'),
                        }),
                ],
                schedules('STANDARD', 'MONTHLY'),
                switchedAndHeld,
            ],
            until: '2027-02-10',
        }),
        { plan: 99 + 3 * 49, 'bv-storage-2': 2 * 5 + 2 * 8, discount: -3 },
        {
            orders: {
                'the renewal before the run': ORDERS['the renewal before the run'],
                ...failingFor(35),
                ...failingFor(66),
            },
        },
    );
});
