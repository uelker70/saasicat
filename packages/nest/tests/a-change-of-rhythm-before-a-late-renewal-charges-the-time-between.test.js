// The period of a subscription is over and the application's renewal job has
// not come yet. Whoever moves into a longer rhythm then opens a window of
// their own, and no renewal comes any more for the time between. So the change
// charges it first, the preview says what it comes to, and the rest of the
// period that runs is set off, as where the renewal had come on time.
//
// STANDARD at 49 a month, paid to 1 December, to BUSINESS at 990 a year, at
// nine in the morning. Every amount is worked out by hand, and every case is
// lived twice, with the renewal before the change and after it: the account
// holds the same entries. The routes, the previews and the account are the
// platform's own (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { sumToCents } from '@saasicat/core';

import {
    CHANGE_FIRST,
    EITHER_ORDER,
    RENEWAL_FIRST,
    actingAt,
    owedOf,
} from './helpers/a-change-beside-a-late-renewal.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { discountLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { SOLD, chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const FEBRUARY = utc('2027-02-01');
const at9 = (day) => new Date(`${day}T09:00:00.000Z`);
const THE_TENTH = at9('2026-12-10');

/** 9.80 off each of twelve months. */
const WELCOME = discountLine(9.8, {
    promoCode: {
        code: 'WELCOME20',
        durationType: 'MONTHS',
        durationValue: 12,
        resolvedAmountNet: 9.8,
    },
});

const toBusinessByTheYear = async (tenant) => {
    const shown = await tenant.preview('BUSINESS', 'YEARLY');
    const { immediate } = await tenant.change('BUSINESS', 'YEARLY');
    assert.equal(immediate, true, 'premise: the upgrade is made at once');
    return shown;
};

/** What nobody has charged for the whole subscription from `from` to `until`. */
const open = (net, from, until) => ({ net, from, until, addOns: null });

/**
 * Each case: what the change costs (`due`), what the preview names beside it
 * where the change comes first (`before`), and all the account holds after it.
 */
const CASES = [
    {
        when: 'nine days after the month ended, 22 of 31 days of the 49 set off',
        now: THE_TENTH,
        due: 955.23,
        before: open(49, DECEMBER, JANUARY),
        owed: 1053.23,
    },
    {
        when: 'a month later, both months charged',
        now: at9('2027-01-10'),
        due: 955.23,
        before: open(98, DECEMBER, FEBRUARY),
        owed: 1102.23,
    },
    {
        when: 'two whole months after that, 18 of the 28 days of February',
        now: at9('2027-02-11'),
        due: 958.5,
        before: open(147, DECEMBER, utc('2027-03-01')),
        owed: 1154.5,
    },
    {
        when: 'a millisecond before the month ends, nothing is open',
        now: new Date(DECEMBER.getTime() - 1),
        due: 990,
        before: null,
        owed: 1039,
    },
    {
        // The other order is left out: a renewal takes time, so no change after
        // one is made in the very millisecond the period began.
        when: 'as the month ends, nothing is open: the change opens the next period itself',
        now: DECEMBER,
        orders: [CHANGE_FIRST],
        due: 990,
        before: null,
        owed: 1039,
    },
    {
        when: 'a millisecond after the month ended, the whole of the next is charged and set off',
        now: new Date(DECEMBER.getTime() + 1),
        due: 941,
        before: open(49, DECEMBER, JANUARY),
        owed: 1039,
    },
    {
        when: 'billed on the 31st, 21 of the 31 days from 28 February to 31 March',
        startedAt: utc('2027-01-31'),
        now: at9('2027-03-10'),
        due: 956.81,
        before: open(49, utc('2027-02-28'), utc('2027-03-31')),
        owed: 1054.81,
    },
    {
        // Ten of twelve months are left of the code: 98.00 off the new period,
        // on the contract it was agreed in.
        when: 'under a code, what it takes off the time between counts too',
        now: THE_TENTH,
        options: { lines: [WELCOME] },
        due: 962.18,
        before: open(39.2, DECEMBER, JANUARY),
        earlier: -98,
        owed: 942.58,
    },
    {
        when: 'with an add-on that BUSINESS includes, charged too and credited its rest',
        now: THE_TENTH,
        options: { addOns: [ADD_ONS.dms] },
        due: 944.58,
        before: open(64, DECEMBER, JANUARY),
        owed: 1072.58,
    },
    {
        when: 'an account that holds nothing yet: the month of its row and the one that runs',
        now: THE_TENTH,
        options: { charged: false },
        due: 955.23,
        before: open(98, NOVEMBER, JANUARY),
        owed: 1053.23,
    },
];

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
// @requirement SC-CHG-047 — A change made before a late renewal is quoted for the period that runs by then
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a change into a longer rhythm once the period is over', () => {
    for (const { when, orders = EITHER_ORDER, due, before, earlier, owed, ...lived } of CASES) {
        test(`${when}: ${due}`, async (t) => {
            const entries = [];
            for (const order of orders) {
                const { shown, account } = await actingAt(
                    t,
                    { cycle: 'MONTHLY', ...lived },
                    order,
                    toBusinessByTheYear,
                );
                t.mock.timers.reset();

                assert.deepEqual(shown.blockers, []);
                assert.equal(shown.dueNet, due, order);
                assert.deepEqual(shown.openPeriods, order === CHANGE_FIRST ? before : null);
                assert.equal(shown.earlierContractNet, earlier ?? null);
                assert.equal(owedOf(account), owed, order);
                // The preview names all the change writes, whatever came before it.
                assert.equal(
                    sumToCents(due, shown.openPeriods?.net ?? 0, earlier ?? 0),
                    owedOf(account, ({ createdAt }) => createdAt >= new Date(+lived.now - 1)) -
                        (order === CHANGE_FIRST ? 0 : (before?.net ?? 0)),
                );
                entries.push(account.entries());
            }
            assert.deepEqual(entries.at(-1), entries[0]);
        });
    }

    // Storage costs 5 a month beside either plan. The change moved the billing
    // day to the 10th, so its days from 1 to 9 January are a share of their own.
    test('with an add-on that runs on: its month is charged too, and it goes on in either order', async (t) => {
        const entries = [];
        for (const order of EITHER_ORDER) {
            const { shown, account, tenant } = await actingAt(
                t,
                { cycle: 'MONTHLY', now: THE_TENTH, options: { addOns: [ADD_ONS.storage] } },
                order,
                toBusinessByTheYear,
            );
            assert.deepEqual(
                [shown.dueNet, shown.openPeriods?.net ?? null],
                [955.23, order === CHANGE_FIRST ? 54 : null],
            );
            for (const day of ['2027-01-10', '2027-02-10']) {
                tenant.at(at9(day));
                await account.renew(at9(day));
            }
            assert.deepEqual(chargedFor(account), {
                plan: 1053.23,
                'bv-storage': sumToCents(5, 5, 1.45, 5, 5),
            });
            entries.push(account.entries());
            t.mock.timers.reset();
        }
        assert.deepEqual(entries[1], entries[0]);
    });

    // The rhythm the plan left was billed on the 1st, and Storage is paid to
    // that day: it ends there, or, once the renewal has opened its days up to
    // the plan's new day, on the 10th.
    for (const renewed of ['2026-12-11', '2026-12-20']) {
        for (const [cancelled, ends, storage] of [
            ['2026-12-20', JANUARY, 10],
            ['2027-01-05', at9('2027-01-10'), 11.45],
        ]) {
            const lived = `the renewal on ${renewed}, cancelled on ${cancelled}`;
            const endsOn = ends.toISOString().slice(0, 10);
            test(`an add-on that runs on, ${lived}: it ends on ${endsOn}, paid to that day`, async (t) => {
                const entries = [];
                for (const order of EITHER_ORDER) {
                    const { account, tenant } = await actingAt(
                        t,
                        {
                            cycle: 'MONTHLY',
                            now: THE_TENTH,
                            options: { addOns: [ADD_ONS.storage] },
                        },
                        order,
                        toBusinessByTheYear,
                    );
                    const nights = new Set([renewed, cancelled, '2027-01-10', '2027-02-10']);
                    for (const day of nights) {
                        tenant.at(at9(day));
                        await account.renew(at9(day));
                        if (day === cancelled) await tenant.endsAddOn(ADD_ONS.storage);
                    }

                    const [booking] = account.bookings;
                    assert.deepEqual(booking.canceledEffectiveAt, ends, order);
                    assert.deepEqual(chargedFor(account), {
                        plan: 1053.23,
                        'bv-storage': storage,
                    });
                    entries.push(account.entries());
                    t.mock.timers.reset();
                }
                assert.deepEqual(entries[1], entries[0]);
            });
        }
    }

    test('a renewal that comes the day after, twice, writes nothing more', async (t) => {
        const { account, tenant } = await actingAt(
            t,
            { cycle: 'MONTHLY', now: THE_TENTH },
            CHANGE_FIRST,
            toBusinessByTheYear,
        );
        const before = account.entries();

        for (const hour of ['09', '10']) {
            const now = new Date(`2026-12-11T${hour}:00:00.000Z`);
            tenant.at(now);
            assert.deepEqual(await account.renew(now), []);
        }

        assert.deepEqual(account.entries(), before);
    });

    for (const [what, options, code] of [
        [
            'that ended in between',
            { canceledAt: utc('2026-11-10'), canceledEffectiveAt: utc('2026-12-05') },
            'SUBSCRIPTION_ENDED',
        ],
        [
            'cancelled for later',
            { canceledAt: utc('2026-11-10'), canceledEffectiveAt: JANUARY },
            'CANCELLATION_LOCKS_THE_CYCLE',
        ],
    ]) {
        test(`a subscription ${what} is refused, and nothing is named or charged`, async (t) => {
            const tenant = await pastTheMonth(t, { subscription: options });

            const shown = await tenant.preview('BUSINESS', 'YEARLY');
            await assert.rejects(tenant.change('BUSINESS', 'YEARLY'));

            assert.deepEqual(
                shown.blockers.map((blocker) => blocker.code),
                [code],
            );
            assert.equal(shown.openPeriods, null);
            assert.deepEqual(chargedFor(tenant.account), { plan: 49 });
        });
    }

    test('in the same rhythm nothing is named for the month: the renewal charges it as before', async (t) => {
        const tenant = await pastTheMonth(t);

        const shown = await tenant.preview('BUSINESS', 'MONTHLY');
        await tenant.change('BUSINESS', 'MONTHLY');
        await tenant.account.renew(THE_TENTH);

        assert.deepEqual([shown.dueNet, shown.openPeriods], [35.48, null]);
        assert.deepEqual(decemberOf(tenant), [['2026-12-01', 'plan', 'renewal', 49]]);
        assert.deepEqual(chargedFor(tenant.account), { plan: sumToCents(49, 49, 35.48) });
    });

    test('an installation that keeps no account charges nobody for the month, and sets nothing off', async (t) => {
        const tenant = await pastTheMonth(t, { keepsAnAccount: false });

        const shown = await tenant.preview('BUSINESS', 'YEARLY');

        assert.deepEqual([shown.dueNet, shown.openPeriods], [990, null]);
        assert.deepEqual(
            [shown.proration.periodStart, shown.proration.periodEnd],
            [NOVEMBER, DECEMBER],
        );
    });

    test('the preview says which period the rest is of: the one that runs, 22 of its 31 days', async (t) => {
        const { proration } = await (await pastTheMonth(t)).preview('BUSINESS', 'YEARLY');

        assert.deepEqual(
            [
                proration.periodStart,
                proration.periodEnd,
                proration.daysRemainingInPeriod,
                proration.daysInPeriod,
                proration.remainderNet,
            ],
            [DECEMBER, JANUARY, 22, 31, 34.77],
        );
    });
});

/** The tenant on 10 December, its month over and no renewal come. */
async function pastTheMonth(t, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
    tenant.at(THE_TENTH);
    return tenant;
}

const decemberOf = ({ account }) =>
    account.entries().filter(([start, source]) => start === '2026-12-01' && source === 'plan');

const refusedAs = (code) => (error) => {
    assert.equal(error.getResponse?.().code, code, String(error));
    return true;
};

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a change that is not made leaves the month charged once, or not at all', () => {
    test('refused by the store after the month was charged: it stands, and no renewal charges it again', async (t) => {
        const tenant = await pastTheMonth(t);
        tenant.failAt('change', new Error('the store is down'));

        await assert.rejects(tenant.change('BUSINESS', 'YEARLY'));
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        await tenant.account.renew(THE_TENTH);

        assert.deepEqual(decemberOf(tenant), [['2026-12-01', 'plan', 'renewal', 49]]);
        assert.equal(owedOf(tenant.account), 98);
    });

    // The period ended at 14:00. A cancellation declared later that day leaves
    // at that end (`SC-CANC-045`), unless the period after it is charged.
    for (const [what, charges, ends] of [
        ['nothing asked for before: it leaves at the end that day', false, '2026-12-01'],
        [
            'a change refused before, its month charged: it leaves with that month',
            true,
            '2027-01-01',
        ],
    ]) {
        const AT_TWO = { startedAt: new Date('2026-11-01T14:00:00.000Z') };
        const lived = async (t) => {
            const tenant = await aTenantChangingItsPlan(t, {
                heals: true,
                addOns: [ADD_ONS.storage],
                noticeDays: 0,
                ...AT_TWO,
            });
            tenant.at(new Date('2026-12-01T14:30:00.000Z'));
            if (charges) {
                tenant.failAt('change', new Error('the store is down'));
                await assert.rejects(tenant.change('BUSINESS', 'YEARLY'));
            }
            tenant.at(new Date('2026-12-01T15:00:00.000Z'));
            return tenant;
        };
        const END = new Date(`${ends}T14:00:00.000Z`);
        const paid = charges ? 2 : 1;

        test(`cancelled the day a period ended, ${what}`, async (t) => {
            const tenant = await lived(t);

            const shown = await tenant.wouldCancelTo();
            const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

            assert.deepEqual([shown, canceledEffectiveAt], [END, END]);
            await tenant.account.renew(new Date('2026-12-02T09:00:00.000Z'));
            assert.deepEqual(chargedFor(tenant.account), {
                plan: paid * 49,
                'bv-storage': paid * 5,
            });
        });

        test(`its add-on cancelled that day, ${what}`, async (t) => {
            const tenant = await lived(t);

            await tenant.endsAddOn(ADD_ONS.storage);

            assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, END);
        });
    }

    test('a renewal that comes while it is decided: refused as changed, the month charged once, and made then', async (t) => {
        const tenant = await pastTheMonth(t);
        tenant.beforeTheLock(async (attempt) => {
            if (attempt === 1) await tenant.account.renew(THE_TENTH);
        });

        await assert.rejects(
            tenant.change('BUSINESS', 'YEARLY'),
            refusedAs('SUBSCRIPTION_CHANGED'),
        );
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(decemberOf(tenant), [['2026-12-01', 'plan', 'renewal', 49]]);

        const shown = await toBusinessByTheYear(tenant);

        assert.deepEqual([shown.dueNet, shown.openPeriods], [955.23, null]);
        assert.equal(owedOf(tenant.account), 1053.23);
    });

    test('where the month cannot be charged, it is refused with nothing written', async (t) => {
        const tenant = await pastTheMonth(t);
        const { ledger } = tenant.account;
        const write = ledger.recordCharges.bind(ledger);
        t.mock.method(ledger, 'recordCharges', async (charges, tx) => {
            if (charges.some(({ periodStart }) => periodStart >= DECEMBER)) {
                throw new Error('the ledger is down');
            }
            return write(charges, tx);
        });
        const before = await tenant.stands();

        await assert.rejects(tenant.change('BUSINESS', 'YEARLY'), /the ledger is down/);

        assert.deepEqual(await tenant.stands(), before);
    });

    // The period from November was opened at version 2 of the plan, at 47, by a
    // write that froze no contract, and nobody has charged it.
    test('a contract the account lacks is written first, once, and both months are charged by it', async (t) => {
        const tenant = await pastTheMonth(t, { startedAt: utc('2026-10-01') });
        Object.assign(tenant.account.subscription, {
            planVersion: { id: 'pv-standard-2', planId: 'STANDARD' },
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
        });

        await assert.rejects(
            tenant.change('BUSINESS', 'YEARLY'),
            refusedAs('SUBSCRIPTION_CHANGED'),
        );
        const shown = await toBusinessByTheYear(tenant);

        // 990 less 22 of 31 days of the 47 for December.
        assert.deepEqual([shown.dueNet, shown.openPeriods], [956.65, null]);
        assert.deepEqual(chargedFor(tenant.account), {
            plan: sumToCents(49, 47, 47, 956.65),
        });
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('a scheduled change is due as the tenant asks for another', () => {
    const toEco = (tenant) => tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: DECEMBER });

    test('it is made first: December costs its 29, and the rest of that is set off', async (t) => {
        const tenant = await pastTheMonth(t);
        toEco(tenant);

        await assert.rejects(
            tenant.change('BUSINESS', 'YEARLY'),
            refusedAs('SUBSCRIPTION_CHANGED'),
        );
        const shown = await toBusinessByTheYear(tenant);

        assert.deepEqual([shown.dueNet, shown.openPeriods], [969.42, null]);
        assert.deepEqual(chargedFor(tenant.account), { plan: sumToCents(49, 29, 969.42) });
    });

    test('where no run makes scheduled changes, December costs what it cost', async (t) => {
        const tenant = await pastTheMonth(t, { scheduledChangesAreMade: false });
        toEco(tenant);

        const shown = await toBusinessByTheYear(tenant);

        assert.deepEqual([shown.dueNet, shown.openPeriods?.net], [955.23, 49]);
        assert.deepEqual(chargedFor(tenant.account), { plan: 1053.23 });
    });
});

// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('whatever else opens a window charges the time between as well', () => {
    test('an activation on a plan by the year, with an add-on it ends', async (t) => {
        const entries = [];
        for (const order of EITHER_ORDER) {
            const tenant = await aTenant(t, { addOns: [ADD_ONS.dms] });
            t.mock.timers.setTime(THE_TENTH.getTime());
            if (order === RENEWAL_FIRST) await tenant.account.renew(THE_TENTH);

            const shown = await tenant.previewOfAnActivation('BUSINESS', 'YEARLY');
            await tenant.onboard('BUSINESS', 'YEARLY');

            // 22 of 31 days of the 15 for December.
            assert.deepEqual(
                shown.addOnsEnding.map(({ creditNet }) => creditNet),
                [10.65],
            );
            assert.equal(owedOf(tenant.account), 1072.58, order);
            entries.push(tenant.account.entries());
            t.mock.timers.reset();
        }
        assert.deepEqual(entries[1], entries[0]);
    });

    // Committed to 1 February, so the year waits for that day. The run comes a
    // day late, before any renewal or after one.
    test('a scheduled change into the year: every month up to its date', async (t) => {
        const run = at9('2027-02-02');
        const entries = [];
        for (const order of EITHER_ORDER) {
            const tenant = await aTenantChangingItsPlan(t, {
                heals: true,
                onSale: SOLD,
                subscription: { minimumTermUntil: FEBRUARY },
            });
            tenant.at(THE_TENTH);
            const { pendingEffectiveAt } = await tenant.change('STANDARD', 'YEARLY');
            assert.deepEqual(pendingEffectiveAt, FEBRUARY, 'premise: the commitment runs longer');
            tenant.at(run);
            if (order === RENEWAL_FIRST) await tenant.account.renew(run);
            const { applied } = await tenant.run(run);
            assert.equal(applied, 1, 'premise: the run makes the change');

            assert.deepEqual(chargedFor(tenant.account), { plan: 637 }, order);
            entries.push(tenant.account.entries());
            t.mock.timers.reset();
        }
        assert.deepEqual(entries[1], entries[0]);
    });
});
