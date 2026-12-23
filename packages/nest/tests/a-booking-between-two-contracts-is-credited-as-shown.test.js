// A paying subscription whose contract the application ended and that
// concluded the next one for a later day: on the days between, no contract is
// in force. A booking made then follows the contract that begins later, and
// what its preview says is due is what the account writes.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    BOOKED,
    DECEMBER,
    START,
    TRIAL,
    aTenantWithAContractAhead,
    linesOf,
} from './helpers/a-contract-ahead.js';
import { line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOnLine } from './helpers/covered-add-ons.js';

const ENDED = utc('2026-11-10');
const STANDARD_LINE = line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-1' });

/**
 * Standard and the calendar, paid from 1 November to `until` under a contract
 * that ended on the 10th; the next contract begins on the 16th.
 */
async function betweenTwoContracts(t, until) {
    const paid = { currentPeriodStart: TRIAL, currentPeriodEnd: until };
    const tenant = await aTenantWithAContractAhead(t, {
        trial: {
            status: 'ACTIVE',
            trialEndsAt: null,
            billingAnchorDay: until.getUTCDate(),
            ...paid,
        },
        async beforeTheOffer({ account }) {
            account.book({ bundleVersionId: ADD_ONS.calendar.id, startedAt: TRIAL, ...paid });
            const contract = await account.contract({
                effectiveFrom: TRIAL,
                lineItems: [STANDARD_LINE, addOnLine(ADD_ONS.calendar)],
            });
            await account.charge(TRIAL);
            await account.contracts.terminate(contract.id, {
                tenantId: 't1',
                effectiveUntil: ENDED,
                status: 'terminated',
            });
        },
    });
    return tenant;
}

/** What the account holds as booked at the booking. */
const bookedThen = ({ account }) =>
    account.ledger.rows
        .filter((row) => row.bookedAt.getTime() === BOOKED.getTime())
        .map((row) => [row.source, row.origin, Number(row.amountNet)]);

const sum = (rows) => Math.round(rows.reduce((total, [, , net]) => total + net * 100, 0)) / 100;

// @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
test('a period that reaches into the next contract is charged, and the add-on it ends is credited, as the preview says', async (t) => {
    const tenant = await betweenTwoContracts(t, utc('2026-12-01'));

    const shown = await tenant.preview(ADD_ONS.premium);
    await tenant.book(ADD_ONS.premium);

    assert.deepEqual(shown.blockers, []);
    assert.deepEqual(bookedThen(tenant), [
        ['bundle', 'bundleBooking', 15.83],
        ['bundle', 'credit', -6.33],
    ]);
    assert.equal(shown.dueNet, sum(bookedThen(tenant)));
    const contract = (await tenant.running()).find((one) => one.effectiveFrom >= START);
    assert.deepEqual(
        linesOf(contract).filter(([kind]) => kind !== 'discount'),
        [
            ['plan', 'STANDARD', 49],
            ['bundle', 'PREMIUM_ALLROUND', 25],
        ],
    );
    assert.equal(contract.priceSnapshot.totalNet, 74);
});

// @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
test('a period that ends as the next contract begins is under no contract: nothing is charged for it, and the preview says so', async (t) => {
    const tenant = await betweenTwoContracts(t, START);

    const shown = await tenant.preview(ADD_ONS.premium);
    await tenant.book(ADD_ONS.premium);

    assert.deepEqual(bookedThen(tenant), [['bundle', 'credit', -1.29]]);
    assert.equal(shown.proration, null);
    assert.deepEqual(
        [shown.addOnsEnding.map((ending) => ending.creditNet), shown.dueNet],
        [[1.29], 0],
    );
});

// @requirement SC-BUN-094 — An add-on booked before a contract begins is in that contract from its first day
test('a second booking before the contract begins credits nothing again', async (t) => {
    const tenant = await betweenTwoContracts(t, utc('2026-12-01'));
    await tenant.book(ADD_ONS.premium);
    const credited = bookedThen(tenant);

    await tenant.book(ADD_ONS.storage);
    tenant.at(START);
    await tenant.account.charge(START);
    await tenant.pays(utc('2026-12-01'), DECEMBER);

    const credits = tenant.account.ledger.rows.filter((row) => row.origin === 'credit');
    assert.equal(credits.length, 1);
    assert.equal(Number(credits[0].amountNet), credited.at(-1)[2]);
});
