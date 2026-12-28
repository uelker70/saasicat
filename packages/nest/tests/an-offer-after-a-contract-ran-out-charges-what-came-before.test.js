// A contract that ends by its date leaves its subscription running, with no
// contract to charge under. An offer concluded for the tenant then opens the
// account's next count, so whatever the time before it still owes is charged
// first: the application's renewal job may not have opened it, and no later
// run finds it once the new contract begins.
//
// STANDARD at 49 a month, charged for November 2026, under a contract up to
// 15 January. The offer, the return service and the account are the platform's
// own (`helpers/an-offer-beside-a-due-change.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { SOLD } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const { dms: DMS } = ADD_ONS;
const THE_FIFTH = utc('2027-02-05');
const ON_THE_CALLERS = { tx: { over: 'the account' } };

/** The tenant on 1 February or `now`, its contract over since 15 January and no renewal come. */
async function withoutAContract(t, { now = utc('2027-02-01'), ...options } = {}) {
    const tenant = await aTenantChangingItsPlan(t, { onSale: SOLD, heals: true, ...options });
    const { byId } = tenant.account.contracts;
    for (const [id, contract] of byId) {
        byId.set(id, { ...contract, effectiveUntil: utc('2027-01-15') });
    }
    tenant.at(now);
    return tenant;
}

/** Each month `source` was charged for, by the day it begins, net. */
const monthsOf = ({ ledger }, source = 'plan') =>
    ledger.rows
        .filter((row) => row.source === source)
        .map((row) => [row.periodStart.toISOString().slice(0, 10), row.amountNet]);

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('an offer concluded once the contract of a running subscription ran out', () => {
    for (const [where, options] of [
        ['on a transaction of its own', {}],
        ['on the caller’s', ON_THE_CALLERS],
    ]) {
        test(`${where}: December and January are charged before February`, async (t) => {
            const tenant = await withoutAContract(t);
            const { concludes } = await anOfferBesideADueChange(tenant);

            await concludes(options);
            tenant.at(THE_FIFTH);
            await tenant.account.renew(THE_FIFTH);

            assert.deepEqual(monthsOf(tenant.account), [
                ['2026-11-01', 49],
                ['2026-12-01', 49],
                ['2027-01-01', 49],
                ['2027-02-01', 49],
            ]);
        });
    }

    test('an add-on that ran under that contract is charged for it as well', async (t) => {
        const tenant = await withoutAContract(t, { addOns: [DMS] });
        const { concludes } = await anOfferBesideADueChange(tenant);

        await concludes();

        assert.deepEqual(monthsOf(tenant.account, 'bundle').slice(0, 3), [
            ['2026-11-01', 15],
            ['2026-12-01', 15],
            ['2027-01-01', 15],
        ]);
    });

    test('a change due since 1 January and not made: nothing is charged at the old price from there on', async (t) => {
        const tenant = await withoutAContract(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: utc('2027-01-01') });
        const { concludes, owed } = await anOfferBesideADueChange(tenant);

        await concludes();

        assert.deepEqual(owed, [{ plan: 98 }]);
        assert.deepEqual(tenant.changesWritten, []);
    });

    test('a tenant without an earlier contract owes nothing', async (t) => {
        const tenant = await withoutAContract(t, { charged: false });
        tenant.account.contracts.byId.clear();
        const { concludes, owed } = await anOfferBesideADueChange(tenant);

        await concludes();

        assert.deepEqual(owed, [{}]);
    });
});
