// Where the account goes on counting the periods of the plan, once a window was
// opened off the days the periods before it began on: by a return after a
// pause, or by a scheduled change whose date falls inside a period already
// charged. The contract that prices from a boundary says that periods begin
// there, not how near that boundary comes to the last period charged. So no
// month is charged that the tenant had no subscription in, and none that they
// had is left out.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    ORDERS,
    SOLD,
    byTheYear,
    cancels,
    chargedFor,
    costsInEveryOrder,
    failingFor,
    onBusiness,
    onStandard,
    schedules,
    schedulesBusiness,
    throughTheNights,
    writesTheContractAgain,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const ON_TIME = { first: 'renewal', fails: 0 };
const CANCELS = cancels('2026-11-10T09:00');

/** The whole periods of the plan the account holds, as `[from, to]` by the day. */
const periodsOf = ({ account }) =>
    account.ledger.rows
        .filter(({ source }) => source === 'plan')
        .map(({ periodStart, periodEnd }) =>
            [periodStart, periodEnd].map((at) => at.toISOString().slice(0, 10)),
        );

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a return after a pause charges nothing for the pause', () => {
    const NOVEMBER = ['2026-11-01', '2026-12-01'];
    const A_YEAR = ['2025-12-01', '2026-12-01'];

    for (const [days, on, renewsOn, endsOn] of [
        [28, '2026-12-29', '2027-01-29', '2027-02-28'],
        [29, '2026-12-30', '2027-01-30', '2027-02-28'],
        [30, '2026-12-31', '2027-01-31', '2027-02-28'],
        [31, '2027-01-01', '2027-02-01', '2027-03-01'],
        [61, '2027-01-31', '2027-02-28', '2027-03-31'],
    ]) {
        for (const [from, tenant, before] of [
            ['the same plan', onStandard, 49],
            ['a dearer one', onBusiness, 99],
        ]) {
            test(`by the month from ${from}, ${days} days after the end`, async (t) => {
                const back = await throughTheNights(t, {
                    tenant: tenant(),
                    steps: [CANCELS, comesBackTo('STANDARD', 'MONTHLY', `${on}T10:00`)],
                    until: renewsOn,
                    order: ON_TIME,
                });
                assert.deepEqual(back.answers.at(-1), { shown: [49], open: [null], wrote: 0 });
                assert.deepEqual(periodsOf(back), [NOVEMBER, [on, renewsOn]]);
                assert.deepEqual(chargedFor(back.account), { plan: before + 49 });

                const renewed = new Date(utc(renewsOn).getTime() + 86_400_000);
                back.at(renewed);
                await back.account.renew(renewed);
                assert.deepEqual(periodsOf(back), [NOVEMBER, [on, renewsOn], [renewsOn, endsOn]]);
                assert.deepEqual(chargedFor(back.account), { plan: before + 2 * 49 });
            });
        }
    }

    for (const [what, tenant, cycle, on, charged, periods] of [
        [
            'by the year, almost a year after the end',
            byTheYear('2025-12-01'),
            'YEARLY',
            '2027-11-30',
            2 * 490,
            [A_YEAR, ['2027-11-30', '2028-11-30']],
        ],
        [
            'from the month to the year',
            onStandard(),
            'YEARLY',
            '2026-12-30',
            49 + 490,
            [NOVEMBER, ['2026-12-30', '2027-12-30']],
        ],
        [
            'from the year to the month',
            byTheYear('2025-12-01'),
            'MONTHLY',
            '2026-12-30',
            490 + 49,
            [A_YEAR, ['2026-12-30', '2027-01-30']],
        ],
    ]) {
        test(what, async (t) => {
            const back = await throughTheNights(t, {
                tenant,
                steps: [CANCELS, comesBackTo('STANDARD', cycle, `${on}T10:00`)],
                until: new Date(utc(on).getTime() + 86_400_000).toISOString().slice(0, 10),
                order: ON_TIME,
            });
            assert.deepEqual(chargedFor(back.account), { plan: charged });
            assert.deepEqual(periodsOf(back), periods);
        });
    }

    /** Back through an offer concluded on the day `on`, not charged yet. */
    async function concludesAnOffer(t, { tenant, billingCycle, on }) {
        const back = await throughTheNights(t, {
            tenant,
            steps: [CANCELS],
            until: on,
            order: ON_TIME,
        });
        const now = new Date(`${on}T10:00:00.000Z`);
        back.at(now);
        const { concludes } = await anOfferBesideADueChange(back, { billingCycle });
        await concludes();
        return { back, now };
    }

    for (const [billingCycle, tenant, on, charged] of [
        ['monthly', onStandard(), '2026-12-30', 2 * 49],
        ['yearly', byTheYear('2025-12-01'), '2027-11-30', 2 * 490],
    ]) {
        test(`through an offer, ${billingCycle}`, async (t) => {
            const { back, now } = await concludesAnOffer(t, { tenant, billingCycle, on });
            await back.account.charge(now);
            assert.deepEqual(chargedFor(back.account), { plan: charged });
        });
    }

    // A contract written anew inside the last period charged begins, to the
    // millisecond, whole cycles before the return.
    describe('where a contract from before it began at the hour of the return', () => {
        for (const [billingCycle, tenant, writtenOn, on, charged] of [
            ['monthly', onStandard, '2026-11-15', '2027-01-15', 2 * 49],
            ['yearly', () => byTheYear('2025-12-01'), '2026-02-10', '2027-02-10', 2 * 490],
        ]) {
            const comesBack = (steps, until) => (t) =>
                throughTheNights(t, {
                    tenant: tenant(),
                    steps: [writesTheContractAgain(`${writtenOn}T10:00`), CANCELS, ...steps],
                    until,
                    order: ON_TIME,
                });
            const nextDay = new Date(utc(on).getTime() + 86_400_000).toISOString().slice(0, 10);
            const begins = ({ account }) => periodsOf({ account }).map(([start]) => start);
            const FIRST = billingCycle === 'monthly' ? '2026-11-01' : '2025-12-01';

            test(`${billingCycle}, through the return`, async (t) => {
                const cycle = billingCycle.toUpperCase();
                const steps = [comesBackTo('STANDARD', cycle, `${on}T10:00`)];
                const back = await comesBack(steps, nextDay)(t);
                assert.deepEqual(chargedFor(back.account), { plan: charged });
                assert.deepEqual(begins(back), [FIRST, on]);
            });

            test(`${billingCycle}, through an offer, first charged after its renewal`, async (t) => {
                const back = await comesBack([], on)(t);
                back.at(new Date(`${on}T10:00:00.000Z`));
                const { concludes } = await anOfferBesideADueChange(back, { billingCycle });
                await concludes();
                const { currentPeriodEnd } = back.account.subscription;
                const renewed = new Date(currentPeriodEnd.getTime() + 86_400_000);
                back.at(renewed);
                await back.account.renew(renewed);
                assert.deepEqual(chargedFor(back.account), { plan: charged * 1.5 });
                assert.deepEqual(begins(back), [
                    FIRST,
                    on,
                    currentPeriodEnd.toISOString().slice(0, 10),
                ]);
            });
        }
    });

    test('where the renewal was missed before the end, December is charged from its first day', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            ...onStandard(),
            heals: true,
            onSale: SOLD,
        });
        const take = async ([moment, step]) => {
            tenant.at(new Date(`${moment}:00.000Z`));
            return step(tenant);
        };
        await take(writesTheContractAgain('2026-11-05T10:00'));
        // The window is over, so the cancellation lands at once.
        await take(cancels('2026-12-17T10:00'));
        await take(comesBackTo('STANDARD', 'MONTHLY', '2027-01-05T10:00'));
        await tenant.account.charge(new Date());

        assert.deepEqual(
            periodsOf(tenant).map(([start]) => start),
            ['2026-11-01', '2026-12-01', '2027-01-05'],
        );
        assert.deepEqual(chargedFor(tenant.account), { plan: 3 * 49 });
    });

    test('first charged after its first renewal, from the day of the return on', async (t) => {
        const { back } = await concludesAnOffer(t, {
            tenant: onStandard(),
            billingCycle: 'monthly',
            on: '2026-12-30',
        });
        assert.deepEqual(periodsOf(back), [NOVEMBER], 'premise: the return is not charged yet');
        const renewed = utc('2027-01-31');
        back.at(renewed);
        await back.account.renew(renewed);
        assert.deepEqual(periodsOf(back), [
            NOVEMBER,
            ['2026-12-30', '2027-01-30'],
            ['2027-01-30', '2027-02-28'],
        ]);
        assert.deepEqual(chargedFor(back.account), { plan: 3 * 49 });
    });
});

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('a change dated inside a period already charged', () => {
    /** On time, and with the run failing until 5 nights, one and two periods after the date. */
    const LATE = {
        'the renewal before the run': ORDERS['the renewal before the run'],
        ...failingFor(5),
        ...failingFor(35),
        ...failingFor(66),
    };
    const until = '2027-03-20';
    const committedTo = (day) => ({ subscription: { minimumTermUntil: utc(day) } });
    /** Every period since the date begins where the one before it ends. */
    const beginOn = (days) => ({
        orders: LATE,
        also: (tenant) =>
            assert.deepEqual(
                periodsOf(tenant).map(([start]) => start),
                days,
            ),
    });

    // The renewal of 1 December charged December at 99, and the first period
    // from the date sets off what is left of it.
    for (const [day, charged, renewals] of [
        // 4 of 31 days of 99 are 12.77.
        ['2026-12-28', 99 + 99 + 36.23 + 2 * 49, ['2027-01-28', '2027-02-28']],
        // 17 of 31 days are 54.29, and 29 are 92.61: more than the 49 they come off.
        ['2026-12-15', 99 + 99 + 0 + 3 * 49, ['2027-01-15', '2027-02-15', '2027-03-15']],
        ['2026-12-03', 99 + 99 + 0 + 3 * 49, ['2027-01-03', '2027-02-03', '2027-03-03']],
    ]) {
        costsInEveryOrder(
            `from one month to another on ${day}`,
            () => ({
                tenant: onBusiness(committedTo(day)),
                steps: [schedules('STANDARD', 'MONTHLY')],
                until,
            }),
            { plan: charged },
            beginOn(['2026-11-01', '2026-12-01', day, ...renewals]),
        );
    }

    costsInEveryOrder(
        'to a dearer month',
        () => ({
            tenant: onStandard(),
            steps: [
                [
                    schedulesBusiness[0],
                    (tenant) =>
                        tenant.schedule({
                            plan: 'BUSINESS',
                            names: 'pv-business',
                            at: utc('2026-12-28'),
                        }),
                ],
            ],
            until,
        }),
        // 4 of 31 days of 49 are 6.32.
        { plan: 49 + 49 + 92.68 + 2 * 99 },
        beginOn(['2026-11-01', '2026-12-01', '2026-12-28', '2027-01-28', '2027-02-28']),
    );

    costsInEveryOrder(
        'from the year to the month',
        () => ({
            tenant: byTheYear('2025-12-01', committedTo('2026-12-28')),
            steps: [schedules('STANDARD', 'MONTHLY')],
            until,
        }),
        // 338 of 365 days of the second year are 453.75, more than the 49.
        { plan: 2 * 490 + 0 + 2 * 49 },
        beginOn(['2025-12-01', '2026-12-01', '2026-12-28', '2027-01-28', '2027-02-28']),
    );

    costsInEveryOrder(
        'from the month to the year',
        () => ({
            tenant: onStandard(committedTo('2026-12-28')),
            steps: [schedules('STANDARD', 'YEARLY')],
            until,
        }),
        { plan: 49 + 49 + 483.68 },
        beginOn(['2026-11-01', '2026-12-01', '2026-12-28']),
    );

    for (const [at, first, days] of [
        // 2 of 30 days of 99 are 6.60, and 1 is 3.30.
        ['2026-11-29T10:00', 42.4, ['2026-11-29', '2026-12-29', '2027-01-29']],
        ['2026-11-30T10:00', 45.7, ['2026-11-30', '2026-12-30', '2027-01-30']],
    ]) {
        costsInEveryOrder(
            `within the days before the renewal, on ${at}`,
            () => ({
                tenant: onBusiness(),
                steps: [
                    [
                        '2026-11-10T09:00',
                        (tenant) =>
                            tenant.schedule({
                                plan: 'STANDARD',
                                names: 'pv-standard',
                                at: new Date(`${at}:00.000Z`),
                            }),
                    ],
                ],
                until: '2027-02-10',
            }),
            { plan: 99 + first + 2 * 49 },
            beginOn(['2026-11-01', ...days]),
        );
    }

    // Billed at half past two in Berlin, which 28 March 2027 has not: the
    // second period begins at three, and a cycle back from there is another
    // moment than the date.
    costsInEveryOrder(
        'a month before the clocks skip its hour',
        () => ({
            tenant: onBusiness({
                timeZone: 'Europe/Berlin',
                startedAt: new Date('2027-01-01T01:30:00.000Z'),
                subscription: { billingTimeZone: 'Europe/Berlin' },
            }),
            steps: [
                [
                    '2027-01-10T09:00',
                    (tenant) =>
                        tenant.schedule({
                            plan: 'STANDARD',
                            names: 'pv-standard',
                            at: new Date('2027-02-28T01:30:00.000Z'),
                        }),
                ],
            ],
            until: '2027-05-10',
        }),
        // 1 of 28 days of 99 is 3.54.
        { plan: 99 + 99 + 45.46 + 2 * 49 },
        beginOn(['2027-01-01', '2027-02-01', '2027-02-28', '2027-03-28', '2027-04-28']),
    );
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a contract written within a period, at the hour the period began', () => {
    // It begins no period: December is charged once, whatever is written in it.
    for (const [what, day] of [
        ['in its middle', '2026-12-15'],
        ['a day after it began', '2026-12-02'],
        ['a day before it ends', '2026-12-31'],
    ]) {
        test(`${what}, by the month`, async (t) => {
            const tenant = await throughTheNights(t, {
                tenant: onStandard(),
                steps: [writesTheContractAgain(day)],
                until: '2027-02-10',
                order: ON_TIME,
            });
            assert.deepEqual(chargedFor(tenant.account), { plan: 4 * 49 });
            assert.deepEqual(
                periodsOf(tenant).map(([start]) => start),
                ['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'],
            );
        });
    }

    test('by the year', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: byTheYear('2025-12-01'),
            steps: [writesTheContractAgain('2026-06-15')],
            until: '2026-12-10',
            order: ON_TIME,
        });
        assert.deepEqual(chargedFor(tenant.account), { plan: 2 * 490 });
    });
});
