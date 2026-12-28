// A tenant who comes back while a change that fell due before the end is not
// made yet. The account waited for that change, so what waited is owed at the
// price the tenant was shown for it, as after a run that came on time. Coming
// back makes the change first; looking at the page writes nothing.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { ACTOR, comesBackTo, theReturnOf } from './helpers/a-return-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    ORDERS,
    byTheYear,
    cancels,
    chargedFor,
    costsInEveryOrder,
    failingFor,
    onBusiness,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const ON_TIME = { 'the renewal before the run': ORDERS['the renewal before the run'] };
/** STANDARD by the month from the day of the return, which the charge of that day adds. */
const COMES_BACK = 49;

/** Cancels to `end`, a day no route names while the change is due. */
const cancelledTo = (at, end) => [
    at,
    ({ account: { subscription }, freeze }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: utc(end) });
        return freeze.endOnCancellation('t1');
    },
];
/** From BUSINESS to STANDARD on 1 December, cancelled in December to 1 January. */
const cancelledInDecember = (at = '2027-01-02T10:00') => ({
    steps: [
        schedules('STANDARD', 'MONTHLY'),
        cancelledTo('2026-12-10T09:00', '2027-01-01'),
        comesBackTo('STANDARD', 'MONTHLY', at),
    ],
    until: '2027-01-03',
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a return beside a change that is due', () => {
    costsInEveryOrder(
        'from one month to another: December costs what was shown',
        () => ({ tenant: onBusiness(), ...cancelledInDecember() }),
        { plan: 99 + 49 + COMES_BACK },
        {
            orders: { ...ON_TIME, ...failingFor(99) },
            // Until the change is made, December stands on the page at 99. It is
            // charged with the change, so the page asked again names it no more.
            also: (tenant, { fails }) =>
                assert.deepEqual(
                    tenant.answers.at(-1),
                    fails
                        ? { shown: [COMES_BACK, COMES_BACK], open: [99, null], wrote: 0 }
                        : { shown: [COMES_BACK], open: [null], wrote: 0 },
                ),
        },
    );

    costsInEveryOrder(
        'from the year to the month: the last month is no second year',
        () => ({
            tenant: byTheYear('2026-01-01'),
            steps: [
                schedules('STANDARD', 'MONTHLY'),
                cancelledTo('2027-01-10T09:00', '2027-02-01'),
                comesBackTo('STANDARD', 'MONTHLY', '2027-02-05T10:00'),
            ],
            until: '2027-02-06',
        }),
        { plan: 490 + 49 + COMES_BACK },
        {
            orders: failingFor(99),
            // The page counts the account without the change: a year that runs,
            // beside which no month is offered. Asked again, it reads the month.
            also: (tenant) =>
                assert.deepEqual(tenant.answers.at(-1), {
                    shown: [null, COMES_BACK],
                    open: [null, null],
                    wrote: 0,
                }),
        },
    );

    const LATE = { first: 'renewal', fails: 99 };
    const failingOnTheWayBack = () => {
        const { steps, until } = cancelledInDecember();
        const [at, comesBack] = steps.at(-1);
        const failing = async (tenant) => {
            tenant.failAt('change', new Error('the store is down'));
            const before = await tenant.stands();
            await assert.rejects(
                comesBack(tenant),
                ({ response }) => response?.code === 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN',
            );
            assert.deepEqual(await tenant.stands(), before);
        };
        return { steps: [...steps.slice(0, -1), [at, failing], [at, comesBack]], until };
    };

    test('a change that cannot be made refuses the return, and tried again December costs what was shown', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness(),
            ...failingOnTheWayBack(),
            order: LATE,
        });
        assert.equal(tenant.account.subscription.canceledEffectiveAt, null);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 + COMES_BACK });
        assert.ok(
            tenant.audited.some(({ action }) => action === 'SCHEDULED_PLAN_CHANGE_FAILED'),
            'the failure is on record',
        );
    });

    /** Looks at the return, its change still due, and confirms it with what `sent` makes of the look. */
    const looksAndConfirms = (sent) => async (tenant) => {
        const { service } = await theReturnOf(tenant);
        const choice = {
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
            planVersionId: tenant.onSale('STANDARD'),
        };
        const { dueNet, openPeriods } = await service.preview('t1', choice, new Date());
        const refusal = await service
            .takeOut('t1', { ...choice, ...sent(dueNet) }, ACTOR, new Date())
            .then(() => null)
            .catch((error) => error);
        return { openPeriods, refusal, ended: tenant.account.subscription.canceledEffectiveAt };
    };
    const inJanuary = async (t, ...steps) => {
        const { steps: before, until } = cancelledInDecember();
        const at = '2027-01-02T10:00';
        return throughTheNights(t, {
            tenant: onBusiness(),
            steps: [...before.slice(0, -1), ...steps.map((step) => [at, step])],
            until,
            order: LATE,
        });
    };
    const DECEMBER_AT_THE_PRICE_BEFORE = {
        net: 99,
        from: utc('2026-12-01'),
        until: utc('2027-01-01'),
        addOns: null,
    };

    // @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
    test('looked at while December still cost 99: refused with nothing of the return written, and the page is asked again', async (t) => {
        const tenant = await inJanuary(
            t,
            looksAndConfirms((dueNet) => ({ expectedDueNet: dueNet })),
        );

        const { openPeriods, refusal, ended } = tenant.answers.at(-1);
        assert.deepEqual(openPeriods, DECEMBER_AT_THE_PRICE_BEFORE);
        const { code, preview } = refusal.getResponse();
        assert.deepEqual([refusal.getStatus(), code], [409, 'TENANT_RETURN_PLAN_CHANGE_MADE']);
        // The same first invoice, and nothing left to charge of December.
        assert.deepEqual([preview.dueNet, preview.openPeriods], [COMES_BACK, null]);
        assert.deepEqual(ended, utc('2027-01-01'));
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 });
    });

    // @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
    test('a page that does not say what it showed is not compared, and December costs the price of the change', async (t) => {
        const tenant = await inJanuary(
            t,
            looksAndConfirms(() => ({})),
        );

        const { openPeriods, refusal, ended } = tenant.answers.at(-1);
        assert.deepEqual(openPeriods, DECEMBER_AT_THE_PRICE_BEFORE);
        assert.deepEqual([refusal, ended], [null, null]);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 + COMES_BACK });
    });

    test('without the run that makes changes, a return makes none', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onBusiness({ scheduledChangesAreMade: false }),
            ...cancelledInDecember(),
            order: LATE,
        });
        assert.deepEqual(chargedFor(tenant.account), { plan: 2 * 99 + COMES_BACK });
        assert.deepEqual(tenant.changesWritten, []);
    });

    test('with nothing due, the run is not asked', async (t) => {
        let asked = 0;
        const tenant = await throughTheNights(t, {
            tenant: onBusiness({
                names: (found) => {
                    asked += 1;
                    return found;
                },
            }),
            steps: [
                cancels('2026-11-10T09:00'),
                comesBackTo('STANDARD', 'MONTHLY', '2026-12-05T10:00'),
            ],
            until: '2026-12-06',
            order: LATE,
        });
        assert.equal(asked, 0);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + COMES_BACK });
    });
});
