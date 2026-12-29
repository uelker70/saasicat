// A checkout offer concluded for a tenant whose subscription ended, while a
// change that fell due before the end is not made yet. The account waited for
// that change, and the application's new subscription takes the place of the
// window that waited: so the conclusion has the change made first and what
// waited charged, at the price the tenant was shown for it. Where the change
// cannot be made, the conclusion is refused, and the offer stays open.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    byTheYear,
    chargedFor,
    onBusiness,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';
import { subscribersFor } from './helpers/subscribers.js';

Logger.overrideLogger(false);

/** The renewal comes each night, and the run that makes the change fails until the case ends. */
const HANGING = { first: 'renewal', fails: 99 };
/** STANDARD by the month from the day of the conclusion, which the charge of that day adds. */
const TAKEN_OUT = 49;

/** Cancels to `end`, a day no route names while the change is due. */
const cancelledTo = (at, end) => [
    at,
    ({ account: { subscription }, freeze }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: end });
        return freeze.endOnCancellation('t1');
    },
];
/** From BUSINESS to STANDARD on 1 December, cancelled in December to 1 January. */
const FROM_BUSINESS = [
    schedules('STANDARD', 'MONTHLY'),
    cancelledTo('2026-12-10T09:00', utc('2027-01-01')),
];
/** From the year of STANDARD to its month on 1 January, cancelled to 1 February. */
const fromTheYear = () => ({
    tenant: byTheYear('2026-01-01'),
    before: [schedules('STANDARD', 'MONTHLY'), cancelledTo('2027-01-10T09:00', utc('2027-02-01'))],
    at: '2027-02-05T10:00',
    until: '2027-02-06',
});

const refusedWith = (code) => (error) => error.response?.code === code;
const failures = ({ audited }) =>
    audited.filter(({ action }) => action === 'SCHEDULED_PLAN_CHANGE_FAILED').length;

/**
 * The tenant through its nights, `act(tenant, asked)` done at `at`: `asked()`
 * is how often the run was asked which changes are due.
 */
function beside(
    t,
    act,
    {
        tenant = onBusiness(),
        before = FROM_BUSINESS,
        at = '2027-01-02T10:00',
        until = '2027-01-03',
        order = HANGING,
    } = {},
) {
    let asked = 0;
    const names = (found) => {
        asked += 1;
        return found;
    };
    return throughTheNights(t, {
        tenant: { names, ...tenant },
        steps: [...before, [at, (reached) => act(reached, () => asked)]],
        until,
        order,
    });
}

/** Concludes an offer as the application does, and answers it once the account is up to date. */
async function concludes(tenant, given = {}, options = {}) {
    const offered = await anOfferBesideADueChange(tenant, given);
    await offered.concludes(options);
    await tenant.account.charge(new Date());
    return offered;
}

/** What is logged as an error of an account a conclusion leaves waiting, once asked. */
function errorsAboutTheAccount(t) {
    const logged = t.mock.method(Logger.prototype, 'error', () => {});
    return () =>
        logged.mock.calls
            .map(({ arguments: [line] }) => String(line))
            .filter((line) => line.includes('caller'));
}

/** Concludes on a transaction the application has open, and what the log says of it. */
async function onTheCallersTransaction(t, given) {
    const said = errorsAboutTheAccount(t);
    const tenant = await beside(
        t,
        async (reached) => {
            const offered = await anOfferBesideADueChange(reached);
            await offered.concludes({ tx: { over: 'the account' } });
            return offered;
        },
        given,
    );
    return { tenant, said: said() };
}

const NOT_MADE = 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN';
const cannotBeMade = (tenant) => tenant.failAt('change', new Error('the store is down'));

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an offer concluded for an ended tenant beside a change that is due', () => {
    for (const [what, given, owed] of [
        ['from one month to another: December costs what was shown', () => ({}), 99 + 49],
        [
            'as the end comes, to the moment',
            () => ({ at: '2027-01-01T00:00', until: '2027-01-02' }),
            99 + 49,
        ],
        ['from the year to the month: the last month is no second year', fromTheYear, 490 + 49],
    ]) {
        test(`${what}`, async (t) => {
            const tenant = await beside(t, (reached) => concludes(reached), given());

            assert.deepEqual(tenant.answers.at(-1).owed, [{ plan: owed }]);
            assert.deepEqual(chargedFor(tenant.account), { plan: owed + TAKEN_OUT });
            assert.equal(tenant.changesWritten.length, 1);
            assert.equal(tenant.account.subscription.canceledEffectiveAt, null);
        });
    }

    test('a change that cannot be made refuses it, and concluded again December costs what was shown', async (t) => {
        const tenant = await beside(t, async (reached) => {
            cannotBeMade(reached);
            await assert.rejects(concludes(reached), refusedWith(NOT_MADE));
            assert.deepEqual(chargedFor(reached.account), { plan: 99 });
            assert.equal(failures(reached), 1, 'the failure is on record once');
            return concludes(reached);
        });

        assert.deepEqual(tenant.answers.at(-1).owed, [{ plan: 99 + 49 }]);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 + TAKEN_OUT });
    });

    test('concluded again, it answers the same and makes and charges nothing', async (t) => {
        const tenant = await beside(t, async (reached, asked) => {
            const offered = await concludes(reached);
            const before = [asked(), reached.account.ledger.rows.length];
            const { contract } = await offered.concludes();
            assert.equal(contract.originalOfferId, offered.offer.id);
            assert.deepEqual([asked(), reached.account.ledger.rows.length], before);
            return offered;
        });

        assert.equal(tenant.answers.at(-1).owed.length, 1);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 + TAKEN_OUT });
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an offer refused beside a change that is due', () => {
    const withoutAParty = async () => ({ subscribers: (await subscribersFor([])).service });
    for (const [what, given, code] of [
        ['expired', async () => ({ validUntil: '2027-01-01' }), 'CHECKOUT_OFFER_EXPIRED'],
        ['without a party to conclude it with', withoutAParty, 'SUBSCRIBER_REQUIRED'],
    ]) {
        const refused = async (tenant, { beforeIt = () => {}, as = code } = {}) => {
            const offered = await anOfferBesideADueChange(tenant, await given());
            beforeIt(tenant);
            await assert.rejects(offered.concludes(), refusedWith(as));
            assert.equal(offered.statusOf(), 'open');
        };

        test(`${what}: the change it made stands as the run would have made it`, async (t) => {
            const tenant = await beside(t, async (reached) => {
                await refused(reached);
                assert.deepEqual(chargedFor(reached.account), { plan: 99 + 49 });
                return concludes(reached);
            });

            assert.deepEqual(tenant.answers.at(-1).owed, [{ plan: 99 + 49 }]);
            assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 + TAKEN_OUT });
        });

        test(`${what}, and the change cannot be made: refused for the change, and nothing is charged at the old price`, async (t) => {
            const tenant = await beside(t, async (reached) => {
                await refused(reached, { beforeIt: cannotBeMade, as: NOT_MADE });
                assert.deepEqual(chargedFor(reached.account), { plan: 99 });
                await reached.run(new Date());
            });

            assert.deepEqual(chargedFor(tenant.account), { plan: 99 + 49 });
        });
    }

    test('beside a year that only the failed change would end: refused, and the year is not charged', async (t) => {
        const tenant = await beside(
            t,
            async (reached) => {
                cannotBeMade(reached);
                const { concludes: again } = await anOfferBesideADueChange(reached);
                await assert.rejects(again(), refusedWith(NOT_MADE));
                assert.deepEqual(chargedFor(reached.account), { plan: 490 });
                await reached.run(new Date());
            },
            fromTheYear(),
        );

        assert.deepEqual(chargedFor(tenant.account), { plan: 490 + 49 });
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an offer concluded where no change is to be made first', () => {
    test('with nothing due: the run is not asked, and nothing more is written', async (t) => {
        const tenant = await beside(
            t,
            async (reached, asked) => {
                const { transactions, account } = reached;
                const offered = await anOfferBesideADueChange(reached);
                const before = [transactions.runs, account.ledger.rows.length];
                await offered.concludes();
                assert.equal(asked(), 0);
                assert.deepEqual(
                    [transactions.runs, account.ledger.rows.length],
                    [before[0] + 1, before[1]],
                    'the conclusion itself, and no charge',
                );
                await account.charge(new Date());
            },
            {
                before: [cancelledTo('2026-11-10T09:00', utc('2026-12-01'))],
                at: '2026-12-05T10:00',
                until: '2026-12-06',
            },
        );

        assert.deepEqual(chargedFor(tenant.account), { plan: 99 + TAKEN_OUT });
    });

    test('a millisecond before the end: a subscription that runs is left as it is', async (t) => {
        // It has no contract, so the offer concludes its first: one the change
        // wrote would refuse the offer.
        const tenant = await beside(
            t,
            async (reached) => {
                reached.account.contracts.byId.clear();
                const before = reached.account.ledger.rows.length;
                const offered = await anOfferBesideADueChange(reached);
                await offered.concludes();
                assert.equal(reached.account.ledger.rows.length, before);
                return offered;
            },
            {
                before: [
                    schedules('STANDARD', 'MONTHLY'),
                    cancelledTo('2026-12-10T09:00', new Date('2027-01-02T10:00:00.001Z')),
                ],
            },
        );

        assert.deepEqual(tenant.changesWritten, []);
    });

    test('on the caller’s transaction, which may hold the subscription the change waits for', async (t) => {
        const { tenant, said } = await onTheCallersTransaction(t);

        assert.deepEqual(tenant.changesWritten, []);
        assert.deepEqual(tenant.answers.at(-1).owed, [{ plan: 99 }]);
        // Nothing charges December at its price any more, and only the log can say so.
        assert.equal(said.length, 1);
        assert.match(said[0], /Tenant t1 .*2026-12-01T00:00:00\.000Z.*without `tx`.*`within`/);
    });

    for (const [what, given] of [
        ['no change is due', { before: FROM_BUSINESS.slice(1) }],
        ['no run makes changes', { tenant: onBusiness({ scheduledChangesAreMade: false }) }],
        ['the installation keeps no account', { tenant: onBusiness({ keepsAnAccount: false }) }],
    ]) {
        test(`on the caller’s transaction, nothing is said where ${what}`, async (t) => {
            assert.deepEqual((await onTheCallersTransaction(t, given)).said, []);
        });
    }

    test('without one, nothing is said: the change is made', async (t) => {
        const said = errorsAboutTheAccount(t);
        await beside(t, (reached) => concludes(reached));
        assert.deepEqual(said(), []);
    });

    for (const [what, options, services, owed] of [
        ['the return service', {}, { returns: null }, 99],
        ['the run that makes changes', { scheduledChangesAreMade: false }, {}, 2 * 99],
        ['an account', { keepsAnAccount: false }, {}, 99],
    ]) {
        test(`without ${what}, it is concluded as before`, async (t) => {
            const tenant = await beside(
                t,
                async (reached) => {
                    const offered = await anOfferBesideADueChange(reached, services);
                    await offered.concludes();
                    return offered;
                },
                { tenant: onBusiness(options) },
            );

            assert.deepEqual(tenant.changesWritten, []);
            assert.deepEqual(tenant.answers.at(-1).owed, [{ plan: owed }]);
        });
    }
});
