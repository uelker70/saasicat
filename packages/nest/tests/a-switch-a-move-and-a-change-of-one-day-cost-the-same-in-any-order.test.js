// Three things come due for one tenant on 1 December: the add-on they switched
// goes from 12 to 14 beside STANDARD, a retirement moves their plan onto
// BUSINESS, where the add-on costs 20 and then 24, and their year ends for the
// month. Three runs make them, each in its own time. Whichever comes first, and
// however late, the months cost the same: 123, which is 99 and 24.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { DECEMBER } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { addOn, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const MONTHS = ['2025-12', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const ON_TIME = [490 + 12, 12, 123, 123, 123, 123];

const scan = (version, net, besideBusiness, features) =>
    addOn(`bv-scan-${version}`, 'Scan', features, net, {
        bundleId: 'b-scan',
        version,
        pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: `${besideBusiness}.00` }],
    });
const SCAN = scan(1, 12, 20, ['SCAN']);
const SCAN_2 = scan(2, 14, 24, ['SCAN', 'OCR']);

/** What each run makes, as an installation calls it. */
const RUNS = {
    'the change': (tenant) => tenant.run(new Date()),
    'the move': (tenant) => tenant.runsTheMoves(new Date()),
    'the switch': (tenant) => tenant.runsTheSwitchesOfAddOns(new Date()),
};
const [CHANGE, MOVE, SWITCH] = Object.keys(RUNS);
const ORDERS = [
    [CHANGE, MOVE, SWITCH],
    [CHANGE, SWITCH, MOVE],
    [MOVE, CHANGE, SWITCH],
    [MOVE, SWITCH, CHANGE],
    [SWITCH, CHANGE, MOVE],
    [SWITCH, MOVE, CHANGE],
];

/** That tenant until March, its runs coming in `order` from `day` on, and `steps` taken beside them. */
async function throughMarch(t, { order, day, steps = [] }) {
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        cycle: 'YEARLY',
        startedAt: utc('2025-12-01'),
        addOns: [SCAN],
        alsoSold: [SCAN, SCAN_2],
    });
    tenant.at(at('2026-11-20T00:00'));
    await tenant.tellsOfTheRetirement('pv-standard', 'pv-business', DECEMBER);
    tenant.schedule({ plan: 'STANDARD', names: null, cycle: 'MONTHLY', at: DECEMBER });
    Object.assign(tenant.bookingOn(SCAN), {
        pendingBundleVersionId: SCAN_2.id,
        pendingVersionEffectiveAt: DECEMBER,
        pendingAgreement: null,
    });
    const timeline = [
        // Twice, for one that waited for another: the runs come again a quarter
        // of an hour later.
        ...['1', '2'].flatMap((round) =>
            order.map((name, index) => [`${day}T00:${round}${index}`, RUNS[name]]),
        ),
        ...['2026-12', '2027-01', '2027-02', '2027-03'].map((month) => [
            `${month}-01T03:00`,
            ({ account }) => account.renew(new Date()),
        ]),
        ...steps,
    ].sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(at(moment));
        await step(tenant);
    }
    return tenant;
}

const byMonth = ({ account }) =>
    MONTHS.map((month) => {
        const cents = account.ledger.rows
            .filter(({ periodStart }) => periodStart.toISOString().startsWith(month))
            .reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0);
        return cents / 100;
    });

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('a switch, a move and a change of rhythm due on one day', () => {
    for (const day of ['2026-12-01', '2026-12-16', '2027-01-10']) {
        for (const order of ORDERS) {
            test(`made on ${day}, ${order.join(', then ')}`, async (t) => {
                const tenant = await throughMarch(t, { order, day });

                assert.deepEqual(byMonth(tenant), ON_TIME);
                const { plan, billingCycle, pendingPlan } = tenant.account.subscription;
                assert.deepEqual([plan, billingCycle, pendingPlan], ['BUSINESS', 'MONTHLY', null]);
                assert.equal(tenant.account.bookings[0].bundleVersionId, SCAN_2.id);
            });
        }
    }

    test('chosen while the change fails: the move is made, the choice refused, and the months cost the same', async (t) => {
        const tenant = await throughMarch(t, {
            order: ORDERS[0],
            day: '2026-12-16',
            steps: [
                [
                    '2026-12-10T09:00',
                    async (reached) => {
                        reached.beforeTheLock(() => {
                            throw new Error('the store is down');
                        });
                        for (const code of [
                            'SUBSCRIPTION_CHANGED',
                            'PLAN_CHANGE_CONTRACT_NOT_WRITTEN',
                        ]) {
                            await assert.rejects(reached.change('ECO'), refusedWith(code));
                        }
                        reached.beforeTheLock(null);
                    },
                ],
            ],
        });

        assert.deepEqual(byMonth(tenant), ON_TIME);
    });
});
