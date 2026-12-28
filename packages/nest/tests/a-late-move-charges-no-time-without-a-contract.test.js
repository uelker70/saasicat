// A tenant pays 49 a month for STANDARD and 5 for Warehouse. BUSINESS at 99,
// where Warehouse costs 3, replaces STANDARD from 1 December 2026. Their
// contract runs out while the subscription runs on, and a new one is written
// later, as they book Signing at 12: the first run after that makes the move.
// Nobody agreed to a price for the time in between, so none is charged for it.
//
// | under no contract         | December | January | February |
// | ------------------------- | -------- | ------- | -------- |
// | at no time                | 102      | 112.45  | 114      |
// | 20 November to 5 January  | nothing  | 112.45  | 114      |
// | 20 November to 5 February | nothing  | nothing | 112.29   |
//
// A month the new contract begins in is charged whole, as every month is that a
// contract begins in. The routes, the runs and the account are the platform's
// own; the stores are kept in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';
import { planPricedFrom } from '@saasicat/core';

import { DECEMBER, SIGNING, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { addOn } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

/** What Warehouse is retired for: 8 a month beside STANDARD. */
const WAREHOUSE_2 = addOn('bv-warehouse-2', 'Warehouse', ['WAREHOUSE', 'OCR'], 8, {
    bundleId: 'b-bv-warehouse',
    version: 2,
});
const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02'];
const ON_THE_DATE = '2026-12-01T00:15';
const IN_JANUARY = '2027-01-05T09:00';
const IN_FEBRUARY = '2027-02-05T09:00';

const at = (moment) => new Date(`${moment}:00.000Z`);
const books = (version) => (tenant) => tenant.book(version);
const cancels = (version) => (tenant) => tenant.endsAddOn(version);

/** How each kind of step comes due, and the run that makes it. */
const DUE = {
    'the move': {
        announce: (tenant, on) => tenant.tellsOfTheRetirement('pv-standard', 'pv-business', on),
        run: (tenant) => tenant.runsTheMoves(new Date()),
    },
    'a change they scheduled': {
        announce: (tenant, on) =>
            tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: on }),
        run: (tenant) => tenant.run(new Date()),
    },
    'the move of Warehouse': {
        announce: (tenant, on) => tenant.tellsOfTheAddOns(WAREHOUSE, WAREHOUSE_2, on),
        run: (tenant) => tenant.runsTheMovesOfAddOns(new Date()),
    },
};

/** The contract in force runs out now, and the subscription runs on. */
async function losesTheContract({ account }) {
    const now = new Date();
    const running = await account.contracts.findActiveByTenantId('t1', new Date(now.getTime() - 1));
    await account.contracts.terminate(running.id, {
        tenantId: 't1',
        effectiveUntil: now,
        status: 'terminated',
    });
}

/** The subscription is cancelled now for 10 January, and its contract ends then. */
async function endsOnTheTenth(tenant) {
    const canceledEffectiveAt = at('2027-01-10T00:00');
    Object.assign(tenant.account.subscription, { canceledAt: new Date(), canceledEffectiveAt });
    await tenant.freeze.endOnCancellation('t1', canceledEffectiveAt);
}

/**
 * That tenant, with `due` on `on`, made by the runs at `runs`, whose contract
 * runs out at each moment of `lost`; `steps` are taken beside it, and each
 * month is renewed on its first.
 */
async function aTenantWithAGap(
    t,
    { due = 'the move', on = DECEMBER, addOns = [WAREHOUSE], lost, steps = [], runs },
) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: [WAREHOUSE_2],
    });
    await DUE[due].announce(tenant, on);
    const timeline = [
        ...lost.map((moment) => [moment, losesTheContract]),
        ...steps,
        ...runs.map((moment) => [moment, DUE[due].run]),
        ...MONTHS.slice(1).map((month) => [
            `${month}-01T03:00`,
            ({ account }) => account.renew(new Date()),
        ]),
        ['2027-02-28T00:00', ({ account }) => account.charge(new Date())],
    ].sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(at(moment));
        await step(tenant);
    }
    return tenant;
}

/** What the account holds for each month, by when a period begins. */
const chargedFor = ({ account }) =>
    MONTHS.map(
        (month) =>
            account.ledger.rows
                .filter(({ periodStart }) => periodStart.toISOString().startsWith(month))
                .reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0) / 100,
    );

/** The day the last contract says its plan is priced from, as its confirmation names it. */
async function pricedFrom({ account }) {
    const contracts = await account.contracts.list({ tenantId: 't1' });
    const last = contracts.reduce((a, b) => (b.effectiveFrom > a.effectiveFrom ? b : a));
    return (planPricedFrom(last) ?? last.effectiveFrom).toISOString().slice(0, 16);
}

/** By when the tenant was under no contract, and what a move made late then charges. */
const GAPS = {
    'at no time': {
        lost: [],
        steps: [[IN_JANUARY, books(SIGNING)]],
        runs: ['2027-01-05T09:15'],
        charged: [54, 102, 112.45, 114],
        from: '2026-12-01T00:00',
    },
    'from 20 November to 5 January': {
        lost: ['2026-11-20T00:00'],
        steps: [[IN_JANUARY, books(SIGNING)]],
        runs: [ON_THE_DATE, '2027-01-05T09:15'],
        charged: [54, 0, 112.45, 114],
        from: IN_JANUARY,
    },
    'from 20 November to 5 January, moved in February': {
        lost: ['2026-11-20T00:00'],
        steps: [[IN_JANUARY, books(SIGNING)]],
        runs: [ON_THE_DATE, '2027-02-10T00:15'],
        charged: [54, 0, 112.45, 114],
        from: IN_JANUARY,
    },
    'from 20 November to 5 February': {
        lost: ['2026-11-20T00:00'],
        steps: [[IN_FEBRUARY, books(SIGNING)]],
        runs: [ON_THE_DATE, '2027-02-05T09:15'],
        charged: [54, 0, 0, 112.29],
        from: IN_FEBRUARY,
    },
    'from 20 November to 5 January, when they cancelled Warehouse': {
        lost: ['2026-11-20T00:00'],
        steps: [[IN_JANUARY, cancels(WAREHOUSE)]],
        runs: [ON_THE_DATE, '2027-01-05T09:15'],
        charged: [54, 0, 102, 99],
        from: IN_JANUARY,
    },
    'from the very date to 5 January': {
        lost: ['2026-12-01T00:00'],
        steps: [[IN_JANUARY, books(SIGNING)]],
        runs: [ON_THE_DATE, '2027-01-05T09:15'],
        charged: [54, 0, 112.45, 114],
        from: IN_JANUARY,
    },
    'from a minute after the date to 5 January': {
        addOns: [],
        lost: ['2026-12-01T00:01'],
        steps: [[IN_JANUARY, books(SIGNING)]],
        runs: ['2027-01-05T09:15'],
        charged: [49, 99, 109.45, 111],
        from: '2026-12-01T00:00',
    },
    'from 20 to 25 November': {
        lost: ['2026-11-20T00:00'],
        steps: [['2026-11-25T00:00', books(SIGNING)]],
        runs: ['2027-02-10T00:15'],
        charged: [56.4, 114, 114, 114],
        from: '2026-12-01T00:00',
    },
};

// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
describe('a move made late charges what the tenant was under a contract for', () => {
    for (const [when, { charged, from, ...gap }] of Object.entries(GAPS)) {
        test(`under none ${when}: ${charged.join(' / ')}`, async (t) => {
            const tenant = await aTenantWithAGap(t, gap);

            assert.equal(tenant.account.subscription.planVersion.id, 'pv-business');
            assert.deepEqual(chargedFor(tenant), charged);
            assert.equal(await pricedFrom(tenant), from);
        });
    }

    test('nor January, wholly in a gap after the date, though the contract prices from December', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            addOns: [],
            lost: ['2026-12-10T00:00'],
            steps: [[IN_FEBRUARY, books(SIGNING)]],
            runs: ['2027-02-05T09:15'],
        });

        assert.deepEqual(chargedFor(tenant), [49, 99, 0, 109.29]);
        assert.equal(await pricedFrom(tenant), '2026-12-01T00:00');
    });

    test('with two gaps, it prices from the contract between them, and charges no month in the second', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            addOns: [],
            lost: ['2026-11-20T00:00', '2026-12-10T00:00'],
            steps: [
                ['2026-12-05T00:00', books(WAREHOUSE)],
                [IN_FEBRUARY, books(SIGNING)],
            ],
            runs: ['2027-02-05T09:15'],
        });

        // Warehouse from its booking to the end of December, at the 5 it showed.
        assert.deepEqual(chargedFor(tenant), [49, 99 + 4.35, 0, 112.29]);
        assert.equal(await pricedFrom(tenant), '2026-12-05T00:00');
    });

    for (const [when, movedAt] of [
        ['with the first run after', '2026-12-22T09:15'],
        ['in January', '2027-01-10T00:15'],
    ]) {
        test(`a month that began before the date stays at the version retired, though the new contract is written after it: moved ${when}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                on: at('2026-12-16T00:00'),
                lost: ['2026-11-20T00:00'],
                steps: [['2026-12-22T09:00', cancels(WAREHOUSE)]],
                runs: [movedAt],
            });

            assert.equal(tenant.account.subscription.planVersion.id, 'pv-business');
            assert.deepEqual(chargedFor(tenant), [54, 54, 99, 99]);
            assert.equal(await pricedFrom(tenant), '2026-12-22T09:00');
        });
    }

    test('made once the subscription has ended, it charges the month it ended in alone', async (t) => {
        const tenant = await aTenantWithAGap(t, {
            lost: ['2026-11-20T00:00'],
            steps: [
                [IN_JANUARY, books(SIGNING)],
                ['2027-01-05T09:05', endsOnTheTenth],
            ],
            runs: [ON_THE_DATE, '2027-01-20T00:15'],
        });

        assert.equal(tenant.account.subscription.planVersion.id, 'pv-business');
        assert.deepEqual(chargedFor(tenant), [54, 0, 112.45, 0]);
        assert.equal(await pricedFrom(tenant), IN_JANUARY);
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a change they scheduled themselves was agreed to, and counts from its date', () => {
    for (const [when, runs] of [
        ['on the date', [ON_THE_DATE]],
        ['once a new contract was written', ['2027-01-05T09:15']],
    ]) {
        test(`December costs 102 without a contract too: made ${when}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due: 'a change they scheduled',
                lost: ['2026-11-20T00:00'],
                steps: [[IN_JANUARY, books(SIGNING)]],
                runs,
            });

            assert.deepEqual(chargedFor(tenant), [54, 102, 112.45, 114]);
        });
    }
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
// @requirement SC-BUN-092 — A run on an add-on's date writes no first contract
describe('the move of an add-on alone, with none from 20 November to 5 January', () => {
    for (const [when, movedAt] of [
        ['with the first run after', '2027-01-05T09:15'],
        ['in February', '2027-02-10T00:15'],
    ]) {
        test(`charges nothing of December, and January at the 8 of its replacement: moved ${when}`, async (t) => {
            const tenant = await aTenantWithAGap(t, {
                due: 'the move of Warehouse',
                lost: ['2026-11-20T00:00'],
                steps: [[IN_JANUARY, books(SIGNING)]],
                runs: [ON_THE_DATE, movedAt],
            });

            assert.deepEqual(chargedFor(tenant), [54, 0, 49 + 8 + 10.45, 69]);
        });
    }
});
