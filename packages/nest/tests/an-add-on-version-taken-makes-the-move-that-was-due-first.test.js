// A tenant who takes a newer version of an add-on after a retirement's date and
// before the run that moves the booking. The period from that date is priced by
// the contract the move writes, and nobody moves a booking that has left the
// version retired. So taking the version makes the move first, and the tenant
// is asked again beside the replacement.
//
// DMS costs 15 a month, version 2 that replaces it 18, version 3 on offer 17.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import {
    DECEMBER,
    FEBRUARY,
    JANUARY,
    aTenantWithAContractAhead,
} from './helpers/a-contract-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms2AtEighteen: REPLACEMENT, dms3AtSeventeen: OFFERED } = LATER_VERSIONS;
const BEFORE_IT = utc('2026-12-17');
const THE_18TH = utc('2026-12-18');

/** DMS from 16 November, retired for version 2 on 16 December; that month is renewed and waits. */
async function whoseMoveIsDue(t, { on = DECEMBER } = {}) {
    const tenant = await aTenantWithAContractAhead(t, {
        versions: [ADD_ONS.dms, REPLACEMENT, OFFERED],
    });
    const { id } = await tenant.book(ADD_ONS.dms);
    await tenant.startsPaying();
    const booking = () => tenant.account.bookings.find((one) => one.id === id);
    tenant.tellsOfTheRetirement(booking(), REPLACEMENT, on);
    await tenant.pays(DECEMBER, JANUARY);
    return { tenant, booking };
}
const refusedAs = (code) => (error) => error.response?.code === code;
const chargedForDms = ({ account }) =>
    account.ledger.rows.filter((row) => row.source === 'bundle').map((row) => row.amountNet);

// @requirement SC-CHG-042 — While a change is due, acting and cancelling go by the plan it changes to
describe('a version of an add-on taken between the date of its retirement and the run', () => {
    test('December costs the replacement, and the version taken counts from January', async (t) => {
        const { tenant, booking } = await whoseMoveIsDue(t);
        assert.deepEqual(chargedForDms(tenant), [15], 'premise: December waits for the move');

        tenant.at(THE_18TH);
        await assert.rejects(
            tenant.switchTo(booking(), OFFERED),
            refusedAs('SUBSCRIPTION_CHANGED'),
        );
        assert.equal(booking().bundleVersionId, REPLACEMENT.id);
        await tenant.switchTo(booking(), OFFERED);
        await tenant.runsTheMoves();
        await tenant.pays(JANUARY, FEBRUARY);

        assert.equal(booking().bundleVersionId, OFFERED.id);
        assert.deepEqual(chargedForDms(tenant), [15, 18, 17]);
    });

    test('with the run on time, the same is charged and nothing is asked twice', async (t) => {
        const { tenant, booking } = await whoseMoveIsDue(t);
        tenant.at(BEFORE_IT);
        await tenant.runsTheMoves();

        tenant.at(THE_18TH);
        await tenant.switchTo(booking(), OFFERED);
        await tenant.pays(JANUARY, FEBRUARY);

        assert.deepEqual(chargedForDms(tenant), [15, 18, 17]);
    });

    test('a retirement that is not due yet moves nothing: it is taken as asked', async (t) => {
        const { tenant, booking } = await whoseMoveIsDue(t, { on: JANUARY });
        tenant.at(THE_18TH);
        await tenant.switchTo(booking(), OFFERED);
        assert.equal(booking().bundleVersionId, OFFERED.id);
        // 2 more for 29 of the 31 days from 16 December.
        assert.deepEqual(chargedForDms(tenant), [15, 15, 1.87]);
    });

    test('a move that cannot be made keeps nobody from taking it', async (t) => {
        const { tenant, booking } = await whoseMoveIsDue(t);
        tenant.at(THE_18TH);
        const { moveToVersion } = tenant.store;
        t.mock.method(tenant.store, 'moveToVersion', (id, from, to, ...more) => {
            if (to === REPLACEMENT.id) throw new Error('the store is down');
            return moveToVersion(id, from, to, ...more);
        });
        await tenant.switchTo(booking(), OFFERED);
        assert.equal(booking().bundleVersionId, OFFERED.id);
    });
});
