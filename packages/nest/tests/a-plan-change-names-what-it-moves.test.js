// A plan change into a longer rhythm opens a period of its own, and at the same
// moment moves entries on the contract it leaves: what is left of a discount
// is taken off the new period there, and what a feature withdrawal took off
// the days it no longer reduces is owed again. Those are on that contract's own
// invoice, so the amount the change is quoted at is not all it asks: the
// preview names them beside it. Held against every charge the change itself
// writes, over the platform's own route and journal.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { sumToCents } from '@saasicat/core';

import { CHANGE, DECEMBER, NOVEMBER, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { bookedInAllAt } from './helpers/a-return-over-its-account.js';
import { discountLine, line, planReductionLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOnLine } from './helpers/covered-add-ons.js';

/** 9.80 off each of twelve months. */
const WELCOME = () =>
    discountLine(9.8, {
        promoCode: {
            code: 'WELCOME20',
            durationType: 'MONTHS',
            durationValue: 12,
            resolvedAmountNet: 9.8,
        },
    });

/** November on STANDARD at 49 granting EXPORT, with `lines` beside it, the clock on the 16th. */
async function aNovember(t, { lines = [], addOns = [], withdrawnFrom = null } = {}) {
    const tenant = await aTenant(t, { addOns, charged: false });
    const { account } = tenant;
    if (withdrawnFrom) {
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'EXPORT',
            effectiveFrom: withdrawnFrom,
            liftedFrom: null,
        });
    }
    await account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: [
            line('plan', 'STANDARD', 49, {
                sourceVersionId: 'pv-standard',
                featuresSnapshot: ['EXPORT'],
            }),
            ...addOns.map(addOnLine),
            ...lines,
        ],
    });
    await account.charge(NOVEMBER);
    t.mock.timers.setTime(CHANGE.getTime());
    return tenant;
}

/** What the change to BUSINESS by the year is shown, and the net of all it books. */
async function shownAndBooked(tenant) {
    const shown = await tenant.preview('BUSINESS', 'YEARLY');
    const before = tenant.account.ledger.rows.length;
    await tenant.change('BUSINESS', 'YEARLY');
    const booked = tenant.account.ledger.rows.slice(before);
    return {
        shown,
        asked: sumToCents(shown.dueNet, -shown.creditToAccountNet, shown.earlierContractNet ?? 0),
        booked: sumToCents(...booked.map((row) => row.amountNet)),
        bookedThen: bookedInAllAt(tenant.account, booked[0].bookedAt),
    };
}

// @requirement SC-PRIC-124 — A plan change names what it moves on the contract it leaves
describe('what a change into a longer rhythm moves on the contract it leaves', () => {
    for (const [what, world, due, earlier] of [
        // Fifteen of thirty days of 49, and eleven months of the code off the year.
        ['nothing, where nothing was taken off', {}, 965.5, null],
        ['what is left of a code', { lines: [WELCOME()] }, 970.4, -107.8],
        [
            'what a withdrawal took off the days left',
            { lines: [planReductionLine(49)], withdrawnFrom: NOVEMBER },
            965.5,
            24.5,
        ],
        [
            'both, as one amount',
            { lines: [WELCOME(), planReductionLine(49)], withdrawnFrom: NOVEMBER },
            970.4,
            -88.2,
        ],
        [
            'the code alone beside an add-on whose rest is credited in the amount due',
            { lines: [WELCOME()], addOns: [ADD_ONS.dms] },
            null,
            -107.8,
        ],
    ]) {
        test(`${what}: named beside the amount due, and with it all the change asks`, async (t) => {
            const { shown, asked, booked, bookedThen } = await shownAndBooked(
                await aNovember(t, world),
            );

            assert.deepEqual(shown.blockers, []);
            if (due !== null) assert.equal(shown.dueNet, due);
            assert.equal(shown.earlierContractNet, earlier);
            assert.equal(asked, booked);
            assert.equal(bookedThen, booked, 'all of it at one moment');
        });
    }

    for (const [what, plan, cycle] of [
        ['in the same rhythm, the code runs on', 'BUSINESS', 'MONTHLY'],
        ['a change that waits for the term to end', 'STANDARD', 'YEARLY'],
    ]) {
        test(`null for ${what}`, async (t) => {
            const tenant = await aNovember(t, { lines: [WELCOME()] });

            assert.equal((await tenant.preview(plan, cycle)).earlierContractNet, null);
        });
    }

    test('in the same rhythm nothing is moved there, as the change writes it', async (t) => {
        const tenant = await aNovember(t, {
            lines: [WELCOME(), planReductionLine(10)],
            withdrawnFrom: NOVEMBER,
        });
        const before = tenant.account.ledger.rows.length;

        const shown = await tenant.preview('BUSINESS');
        await tenant.change('BUSINESS');

        assert.equal(shown.earlierContractNet, null);
        assert.deepEqual(
            tenant.account.ledger.rows.slice(before).map((row) => [row.source, row.amountNet]),
            [['plan', shown.dueNet]],
        );
    });

    test('null where the change stands refused, and where no journal keeps the account', async (t) => {
        const refused = await aNovember(t, { lines: [WELCOME()] });
        refused.account.subscription.canceledAt = CHANGE;
        refused.account.subscription.canceledEffectiveAt = DECEMBER;
        const shown = await refused.preview('BUSINESS', 'YEARLY');
        assert.notDeepEqual(shown.blockers, []);
        assert.equal(shown.earlierContractNet, null);
        t.mock.timers.reset();

        const unkept = await aTenant(t, { addOns: [], journal: false });
        assert.equal((await unkept.preview('BUSINESS', 'YEARLY')).earlierContractNet, null);
    });

    test('a month not charged yet is an invoice of its own, and not part of it', async (t) => {
        const tenant = await aTenant(t, { addOns: [], charged: false });
        await tenant.account.contract({
            effectiveFrom: NOVEMBER,
            lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
        });
        t.mock.timers.setTime(CHANGE.getTime());

        const shown = await tenant.preview('BUSINESS', 'YEARLY');

        assert.deepEqual([shown.dueNet, shown.earlierContractNet], [965.5, null]);
        await tenant.change('BUSINESS', 'YEARLY');
        assert.deepEqual(
            tenant.account.ledger.rows.map((row) => [row.bookedAt.getTime(), row.amountNet]),
            [
                [utc('2026-11-01').getTime(), 49],
                [tenant.account.ledger.rows[1].bookedAt.getTime(), 965.5],
            ],
        );
    });
});
