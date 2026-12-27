// A month charged to its end can stop before it: the plan moves to a year, or
// the subscription ends at once with its rest credited. From then on the month
// is over. A reduction for days it no longer reaches goes back whole, an
// upgrade after a return adds nothing to it, and an add-on that ended with it is
// credited once.
//
// The services that do it in production, over one journal
// (`helpers/an-invoiced-account.js`): April 2026, thirty days, at 49.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { anAprilInvoiced, APRIL, archive, on, standard } from './helpers/an-invoiced-account.js';
import { line, planReductionLine } from './helpers/charge-journal.js';

const APRIL_ENDS = on('05-01');
const YEAR_ENDS = new Date('2027-04-10T00:00:00.000+02:00');

/** Runs once on each day of April from `first` to `last`. */
async function daily(world, first, last) {
    for (let day = first; day <= last; day += 1) {
        await world.run(on(`04-${String(day).padStart(2, '0')}`));
    }
}

/** The moment before `at`: what is due until a change is written before it. */
const justBefore = (at) => new Date(at.getTime() - 1);

/** A year at 490 from 10 April; answers what of April it was quoted to set off. */
async function movesToAYear(world) {
    const at = on('04-10');
    const { restNet } = await world.account.service.accountBeforeAPeriodOpenedAt('t1', at);
    await world.run(justBefore(at));
    await world.opensAPeriod(at, YEAR_ENDS, [
        line('plan', 'BUSINESS', 490, { billingCycle: 'yearly', sourceVersionId: 'pv-business' }),
    ]);
    return restNet;
}

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('April charged with a reduction from the 20th, owed at 15, and a year from the 10th', () => {
    // Nine days of April at 15 are 4.50, and the feature is missing on none.
    const NINE_DAYS_AND_THE_YEAR = 494.5;

    for (const reducedBy of [49, 30, 10]) {
        const april = () =>
            anAprilInvoiced({
                withdrawnFrom: on('04-20'),
                lines: [standard(), planReductionLine(reducedBy)],
            });

        test(`reduced by ${reducedBy}; cancelled first: the 10.50 left are quoted and set off at once`, async () => {
            const world = await april();
            await world.cancel(world.april, 15, on('04-05'));
            await daily(world, 6, 9);
            assert.equal(await movesToAYear(world), 10.5);
            assert.equal(world.asks(), NINE_DAYS_AND_THE_YEAR, 'on the 10th');

            await daily(world, 11, 30);
            assert.equal(world.asks(), NINE_DAYS_AND_THE_YEAR, 'and to the end of April');
        });

        test(`reduced by ${reducedBy}; the year first comes to the same`, async () => {
            const world = await april();
            await movesToAYear(world);
            await world.cancel(world.april, 15, on('04-12'));
            await daily(world, 13, 30);
            assert.equal(world.asks(), NINE_DAYS_AND_THE_YEAR);
        });
    }
});

// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
describe('an upgrade from 49 to 99 on 21 April', () => {
    const at = on('04-21');
    async function upgrades(world) {
        await daily(world, 17, 20);
        const { length } = world.ledger.rows;
        await world.account.supersede(at);
        const lineItems = [line('plan', 'PRO', 99, { sourceVersionId: 'pv-pro' })];
        await world.account.contract({ effectiveFrom: at, lineItems });
        await daily(world, 21, 30);
        return world.ledger.rows
            .slice(length)
            .map(({ origin, periodEnd, amountNet }) => [origin, periodEnd, amountNet]);
    }

    test('after an end at once on the 15th and a return on the 16th: 25 of the 30 days that began there', async () => {
        const world = await anAprilInvoiced({ withdrawnFrom: on('04-10') });
        await world.endedAtOnce(on('04-15'));
        await world.opensAPeriod(on('04-16'), on('05-16'), [standard()]);
        assert.deepEqual(await upgrades(world), [['planChange', on('05-16'), 41.67]]);
    });

    test('without a return: the ten days left of April', async () => {
        const world = await anAprilInvoiced({ withdrawnFrom: on('04-10') });
        assert.deepEqual(await upgrades(world), [['planChange', APRIL_ENDS, 16.67]]);
    });
});

// @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
describe('an add-on that ended with the plan on 12 April, and the plan ended once more on the 20th', () => {
    /** Ends the subscription at `at`, and with it every booking still running. */
    async function endsAtOnce(world, at) {
        const { bookings, contracts } = world.account;
        for (const booking of bookings.filter((one) => !one.canceledEffectiveAt)) {
            Object.assign(booking, { canceledAt: at, canceledEffectiveAt: at });
        }
        const { id } = await contracts.findActiveByTenantId('t1', at);
        await contracts.terminate(id, { tenantId: 't1', effectiveUntil: at, status: 'terminated' });
        await world.endedAtOnce(at);
    }

    test('keeps the 3.67 of its eleven days, and the second end credits the plan alone', async () => {
        const world = await anAprilInvoiced({
            withdrawnFrom: on('04-10'),
            lines: [standard(), archive()],
        });
        await endsAtOnce(world, on('04-12'));
        await world.opensAPeriod(on('04-13'), on('05-13'), [standard()]);
        world.account.toldOfWithdrawal({
            id: 'fw-2',
            featureKey: 'IMPORT',
            effectiveFrom: on('04-18'),
            liftedFrom: null,
            liftedAt: null,
        });

        const { creditNet } = await world.account.service.creditOfEnding('t1', [null], on('04-20'));
        assert.equal(creditNet, 37.57, 'as quoted before the end');
        await endsAtOnce(world, on('04-20'));

        const { of } = world;
        assert.deepEqual(
            of('credit').filter(([, from]) => from === '2026-04-20'),
            [['plan', '2026-04-20', -37.57]],
        );
        const addOn = world.ledger.rows.filter(({ source }) => source === 'bundle');
        const inAll = addOn.reduce((sum, { amountNet }) => sum + Math.round(amountNet * 100), 0);
        assert.equal(inAll / 100, 3.67);
    });
});

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('April reduced for two features, one coming back, its invoice cancelled in part on the 8th', () => {
    const missing = (id, featureKey, effectiveFrom) => ({
        id,
        featureKey,
        effectiveFrom,
        liftedFrom: null,
        liftedAt: null,
    });
    const reductionOf = (id, net) => {
        const first = planReductionLine(net);
        const reduction = { ...first.metadata.reduction, withdrawalId: id };
        return {
            ...first,
            sourceKey: `feature-withdrawal:${id}`,
            metadata: { ...first.metadata, reduction },
        };
    };

    for (const { what, returning, owed, order = ['returns', 'stays'] } of [
        { what: 'owed at 29.40', returning: [49, '05', '14'], owed: 29.4 },
        { what: 'owed at 4.90', returning: [49, '05', '14'], owed: 4.9 },
        {
            what: 'owed at 29.40, the one that stays first in the contract',
            returning: [49, '05', '14'],
            owed: 29.4,
            order: ['stays', 'returns'],
        },
        {
            // 8.325 for the one and 21.075 for the other are a cent more than 29.40.
            what: 'each share rounded up',
            returning: [9.99, '06', '22'],
            owed: 29.4,
        },
    ]) {
        test(`${what}: April asks nothing on any day from then on, and never less`, async () => {
            const [net, from, back] = returning;
            const plan = standard(49, { featuresSnapshot: ['EXPORT', 'IMPORT'] });
            const world = await anAprilInvoiced({ withdrawnFrom: null, lines: [plan] });
            const { account } = world;
            const told = new Date(APRIL.getTime() + 9 * 3_600_000);
            account.toldOfWithdrawal(missing('stays', 'IMPORT', told));
            const returns = account.toldOfWithdrawal(
                missing('returns', 'EXPORT', on(`04-${from}`)),
            );
            await account.supersede(told);
            const nets = { returns: net, stays: 49 };
            await account.contract({
                effectiveFrom: told,
                lineItems: [plan, ...order.map((id) => reductionOf(id, nets[id]))],
            });
            await world.run(told);
            await daily(world, 2, 7);
            Object.assign(returns, { liftedFrom: on(`04-${back}`), liftedAt: on('04-07') });

            await world.cancel(world.april, owed, on('04-08'));
            for (let day = 8; day <= 30; day += 1) {
                await daily(world, day, day);
                assert.equal(world.asks(), 0, `on ${day} April`);
            }
        });
    }
});
