// A tenant pays 49 a month for STANDARD and 5 for Warehouse. From 1 December
// 2026 they are on BUSINESS at 99, where Warehouse costs 3: because STANDARD is
// retired, or because they scheduled it. Their contract runs out after that date
// while the subscription runs on, and the next is written as they book Signing
// at 12. Whenever the step is made, they pay what they do where it was made on
// its date and that contract ran out on the same day.
//
// | contract                   | December | January | February |
// | -------------------------- | -------- | ------- | -------- |
// | 10 December to 5 January   | 102      | 112.45  | 114      |
// | 10 December to 5 February  | 102      | nothing | 112.29   |
// | from 10 December on none   | 102      | nothing | nothing  |
//
// The last row is that of a change they scheduled. The move of a retirement needs
// a contract to follow: made on its date it had one, and later it has none, so
// December stays uncharged, the plan as well as Warehouse.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';

import { SIGNING, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import {
    OF_THE_ADD_ONS,
    ON_THE_DATE,
    aTenantWithAGap,
    at,
    books,
    chargedFor,
    losesTheContract,
    pricedFrom,
} from './helpers/a-tenant-with-a-gap.js';
import { addOn } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const MOVE = 'the move';
const CHANGE = 'a change they scheduled';
const IN_THE_GAP = '2026-12-13T00:15';
const NEXT_IN_JANUARY = '2027-01-05T09:00';
const NEXT_IN_FEBRUARY = '2027-02-05T09:00';
const AFTER = { [NEXT_IN_JANUARY]: '2027-01-05T09:15', [NEXT_IN_FEBRUARY]: '2027-02-05T09:15' };
const AT_THE_END = '2027-02-27T00:00';

const OF_THE_PLAN = (row) => !OF_THE_ADD_ONS(row);

/** An add-on at 5 a month beside STANDARD, and at `beside` beside BUSINESS. */
const costing = (beside, features = ['WAREHOUSE']) =>
    addOn('bv-other', 'Other', features, 5, {
        pricingOverrides:
            beside === null ? [] : [{ planId: 'BUSINESS', monthlyNet: beside, yearlyNet: '0.00' }],
    });

/** When the runs come that make the step, where the next contract is written at `next`. */
const RUNS = {
    'on its date': () => [ON_THE_DATE],
    'in the gap, and again under the next contract': (next) => [IN_THE_GAP, AFTER[next]],
    'under the next contract': (next) => [AFTER[next]],
    'at the end of February': () => [AT_THE_END],
};

/** The subscription is cancelled now for 1 February; no contract of theirs is left to end. */
function cancelsForFebruary({ account }) {
    const canceledEffectiveAt = at('2027-02-01T00:00');
    Object.assign(account.subscription, { canceledAt: new Date(), canceledEffectiveAt });
}

/** The operator ends the subscription at once, and its contract with it. */
async function isEndedAtOnce(tenant) {
    const now = new Date();
    Object.assign(tenant.account.subscription, { canceledAt: now, canceledEffectiveAt: now });
    await losesTheContract(tenant);
}

/** The contract that ran out, the next one, and what is charged then: in all, and for add-ons. */
const GAPS = {
    'runs out on 10 December, the next begins on 5 January': {
        lost: '2026-12-10T00:00',
        next: NEXT_IN_JANUARY,
        charged: [54, 102, 112.45, 114],
        addOns: [5, 3, 13.45, 15],
    },
    'runs out on 10 December, the next begins on 5 February': {
        lost: '2026-12-10T00:00',
        next: NEXT_IN_FEBRUARY,
        charged: [54, 102, 0, 112.29],
        addOns: [5, 3, 0, 13.29],
    },
    'runs out within the last day of December, the next begins on 5 February': {
        lost: '2026-12-31T23:59',
        next: NEXT_IN_FEBRUARY,
        charged: [54, 102, 0, 112.29],
        addOns: [5, 3, 0, 13.29],
    },
    'runs out as January begins, the next begins on 5 February': {
        lost: '2027-01-01T00:00',
        next: NEXT_IN_FEBRUARY,
        charged: [54, 102, 0, 112.29],
        addOns: [5, 3, 0, 13.29],
    },
    'runs out a minute into January, the next begins on 5 February': {
        lost: '2027-01-01T00:01',
        next: NEXT_IN_FEBRUARY,
        charged: [54, 102, 102, 112.29],
        addOns: [5, 3, 3, 13.29],
    },
};

// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a step made late, whose tenant lost their contract after its date', () => {
    for (const due of [MOVE, CHANGE]) {
        for (const [gap, { lost, next, charged, addOns }] of Object.entries(GAPS)) {
            for (const [made, runsFor] of Object.entries(RUNS)) {
                // Nothing is late yet where the contract still ran on 13 December.
                if (made.startsWith('in the gap') && lost > IN_THE_GAP) continue;
                test(`${due}, whose contract ${gap}: made ${made}`, async (t) => {
                    const tenant = await aTenantWithAGap(t, {
                        due,
                        lost: [lost],
                        steps: [[next, books(SIGNING)]],
                        runs: runsFor(next),
                    });

                    assert.equal(tenant.account.subscription.planVersion.id, 'pv-business');
                    assert.deepEqual(chargedFor(tenant), charged);
                    assert.deepEqual(chargedFor(tenant, { of: OF_THE_ADD_ONS }), addOns);
                });
            }
        }
    }

    for (const [what, version, december] of [
        ['dearer beside BUSINESS', costing('8.00'), 8],
        ['at the same price', costing(null), 5],
        ['that BUSINESS includes', costing(null, ['CALENDAR']), 0],
    ]) {
        for (const due of [MOVE, CHANGE]) {
            test(`an add-on ${what} costs ${december} for December: ${due}`, async (t) => {
                const tenant = await aTenantWithAGap(t, {
                    due,
                    addOns: [version],
                    lost: ['2026-12-10T00:00'],
                    steps: [[NEXT_IN_FEBRUARY, books(SIGNING)]],
                    runs: [AFTER[NEXT_IN_FEBRUARY]],
                });

                const [november, inDecember, january] = chargedFor(tenant, { of: OF_THE_ADD_ONS });
                assert.deepEqual([november, inDecember, january], [5, december, 0]);
            });
        }
    }

    for (const due of [MOVE, CHANGE]) {
        test(`two gaps after the date, the month between the contracts alone is free: ${due}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due,
                addOns: [],
                lost: ['2026-12-10T00:00', '2026-12-28T00:00'],
                steps: [
                    ['2026-12-20T09:00', books(WAREHOUSE)],
                    [NEXT_IN_FEBRUARY, books(SIGNING)],
                ],
                runs: [AFTER[NEXT_IN_FEBRUARY]],
            });

            assert.deepEqual(chargedFor(tenant, { of: OF_THE_PLAN }), [49, 99, 0, 99]);
        });

        test(`its confirmation names 1 December, the day the price holds from: ${due}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due,
                lost: ['2026-12-10T00:00'],
                steps: [[NEXT_IN_FEBRUARY, books(SIGNING)]],
                runs: [AFTER[NEXT_IN_FEBRUARY]],
            });

            assert.equal(await pricedFrom(tenant), '2026-12-01T00:00');
        });
    }

    for (const [made, runs] of [
        ['on its date', [ON_THE_DATE]],
        ['under the last of them', [AFTER[NEXT_IN_FEBRUARY]]],
    ]) {
        test(`a change that took effect in a gap charges that one, and none after the next contract: made ${made}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due: CHANGE,
                addOns: [],
                lost: ['2026-11-20T00:00', '2026-12-10T00:00'],
                steps: [
                    ['2026-12-05T09:00', books(WAREHOUSE)],
                    [NEXT_IN_FEBRUARY, books(SIGNING)],
                ],
                runs,
            });

            assert.deepEqual(chargedFor(tenant, { of: OF_THE_PLAN }), [49, 99, 0, 99]);
        });
    }
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('in Berlin, where January begins an hour before it does in UTC', () => {
    const BERLIN = { timeZone: 'Europe/Berlin' };
    for (const [ends, lost, january] of [
        ['at midnight there', '2026-12-31T23:00', 0],
        ['a minute past it', '2026-12-31T23:01', 102],
    ]) {
        for (const due of [MOVE, CHANGE]) {
            for (const [made, runs] of [
                ['on its date', ['2026-11-30T23:15']],
                ['under the next contract', [AFTER[NEXT_IN_FEBRUARY]]],
            ]) {
                test(`a contract that ends ${ends} leaves January at ${january}: ${due}, made ${made}`, async (t) => {
                    const tenant = await aTenantWithAGap(t, {
                        due,
                        dueOn: at('2026-11-30T23:00'),
                        lost: [lost],
                        steps: [[NEXT_IN_FEBRUARY, books(SIGNING)]],
                        runs,
                        options: { ...BERLIN, startedAt: at('2026-10-31T23:00') },
                    });

                    assert.deepEqual(chargedFor(tenant, BERLIN), [54, 102, january, 112.29]);
                });
            }
        }
    }
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a change they scheduled, made while no contract follows', () => {
    test('writes one that ends where theirs did, and charges December alone', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            due: CHANGE,
            lost: ['2026-12-10T00:00'],
            runs: [IN_THE_GAP],
        });

        const now = new Date();
        assert.deepEqual(chargedFor(tenant), [54, 102, 0, 0]);
        assert.equal(await tenant.account.contracts.findActiveByTenantId('t1', now), null);
        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        assert.deepEqual(
            contracts.map(({ effectiveUntil }) => effectiveUntil),
            [at('2026-12-10T00:00'), at('2026-12-10T00:00')],
        );
    });

    for (const lost of ['2026-11-20T00:00', '2026-12-01T00:00']) {
        test(`writes one that runs on where theirs had ended by the date: ${lost}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due: CHANGE,
                lost: [lost],
                runs: [IN_THE_GAP],
            });

            assert.deepEqual(chargedFor(tenant), [54, 102, 102, 102]);
        });
    }

    test('beside a contract begun after the date, it begins after that one and ends with it', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            due: CHANGE,
            addOns: [],
            lost: ['2026-12-10T00:00', '2027-01-10T00:00'],
            steps: [['2026-12-20T09:00', books(WAREHOUSE)]],
            runs: ['2027-01-20T00:15'],
        });

        assert.deepEqual(chargedFor(tenant, { of: OF_THE_PLAN }), [49, 99, 99, 0]);
        assert.equal(await pricedFrom(tenant), '2026-12-01T00:00');
    });

    test('and so once the subscription has ended, at whose end it does not begin again', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            due: CHANGE,
            lost: ['2026-12-10T00:00'],
            steps: [['2027-01-15T00:00', cancelsForFebruary]],
            runs: ['2027-02-10T00:15'],
        });

        assert.deepEqual(chargedFor(tenant), [54, 102, 0, 0]);
    });
});

// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('a move that is due once the contract has ended', () => {
    test('leaves December uncharged, Warehouse as well, while no contract follows', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            lost: ['2026-12-10T00:00'],
            runs: [IN_THE_GAP, AT_THE_END],
        });

        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');
        assert.deepEqual(chargedFor(tenant), [54, 0, 0, 0]);
    });

    test('charges each month once where the next contract does come, months later', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            lost: ['2026-12-10T00:00'],
            steps: [['2027-02-20T09:00', books(SIGNING)]],
            runs: [IN_THE_GAP, '2027-01-20T00:15', '2027-02-20T09:15', AT_THE_END],
        });

        // Signing from 20 February on, for 9 of its 28 days.
        assert.deepEqual(chargedFor(tenant), [54, 102, 0, 102 + 3.86]);
    });

    for (const [when, runs, charged] of [
        ['under it', ['2027-02-10T00:15'], [54, 102 + 4.65, 114, 114]],
        ['not before it has ended', ['2027-02-12T00:15', AT_THE_END], [54, 0, 0, 0]],
    ]) {
        test(`a contract from 20 December to 11 February in between, and the move made ${when}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                lost: ['2026-12-10T00:00', '2027-02-11T00:00'],
                steps: [['2026-12-20T00:00', books(SIGNING)]],
                runs,
            });

            assert.deepEqual(chargedFor(tenant), charged);
        });
    }

    test('nor is it charged before the tenant is erased then, and the preview names nothing', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            lost: ['2026-12-10T00:00'],
            runs: [IN_THE_GAP],
        });
        const { service } = tenant.account;
        const now = new Date();

        const named = await service.workOutDueCharges('t1', now);

        assert.deepEqual([named.charges, named.awaitingRenewal], [[], []]);
        assert.equal(named.changeDueSince, null);
        await service.recordChargesBeforeErasing('t1', now);
        assert.deepEqual(chargedFor(tenant), [54, 0, 0, 0]);
    });

    test('ended at once with the subscription, before any run came: December costs the lower price, 49 of 99 and 3 of 5', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            lost: [],
            steps: [['2026-12-10T00:00', isEndedAtOnce]],
            runs: [IN_THE_GAP],
        });

        assert.deepEqual(chargedFor(tenant, { of: OF_THE_PLAN }), [49, 49, 0, 0]);
        assert.deepEqual(chargedFor(tenant, { of: OF_THE_ADD_ONS }), [5, 3, 0, 0]);
    });

    for (const [lost, waits] of [
        ['2026-11-20T00:00', false],
        ['2026-12-10T00:00', true],
    ]) {
        test(`the server log says that the account waits where the contract ended on ${lost.slice(0, 10)}: ${waits}`, async (t) => {
            const said = [];
            t.mock.method(Logger.prototype, 'log', (message) => said.push(message));

            await aTenantWithAGap(t, { lost: [lost], runs: [IN_THE_GAP] });

            const day = '2026-12-01T00:00:00.000Z';
            assert.equal(
                said.some((message) =>
                    message.includes(`waits for the change of its plan of ${day}`),
                ),
                waits,
            );
        });
    }
});
