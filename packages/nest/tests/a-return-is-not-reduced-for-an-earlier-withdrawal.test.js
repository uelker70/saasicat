// A subscription that ended and is started again is concluded anew, with the
// feature that is missing shown to whoever concludes: at the price offered,
// without a reduction. What was reduced before the end stays, and a feature
// withdrawn after the new conclusion reduces as it does for everybody.
//
// Each amount is held in the contract, in what the account books, and in what
// the return was shown.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import {
    STANDARD_YEARLY,
    aChargedTenant,
    comesBack,
    endedAtOnce,
    renewedByTheMonth,
    renewedForAYear,
} from './helpers/a-return-over-its-account.js';
import { reductionsOver } from './helpers/a-contract-written-again.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import {
    RETURN_AT,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    V2,
    aTenantThatEnded,
} from './helpers/subscription-return.js';

const WITHDRAWN_FROM = new Date('2026-09-01T00:00:00.000Z');
const ENDED_ON_THE_10TH = new Date('2026-10-10T08:00:00.000Z');
const YEAR = {
    start: new Date('2026-03-31T22:00:00.000Z'),
    end: new Date('2027-03-31T22:00:00.000Z'),
};

const CYCLES = {
    MONTHLY: {
        choice: STANDARD_MONTHLY,
        before: 49,
        price: 59,
        net: 5,
        givenBack: { toTheEnd: 1.94, toTheLift: 1.94 },
    },
    YEARLY: {
        choice: STANDARD_YEARLY,
        before: 490,
        price: 590,
        net: 60,
        givenBack: { toTheEnd: 26.8, toTheLift: 13.48 },
    },
};

const reductionOf = (id, cycle, net) =>
    line('discount', `feature-withdrawal:${id}:plan:STANDARD:${cycle}`, -net, {
        billingCycle: cycle.toLowerCase(),
        metadata: {
            generated: true,
            source: 'feature-withdrawal',
            reduction: {
                withdrawalId: id,
                line: 'plan',
                key: 'STANDARD',
                subscriptionBundleId: null,
                amountNet: net,
            },
        },
    });

/** A withdrawal of REPORTS and what the subscription was told of it: `net` a period off its plan. */
function withdrawal(id, cycle, net, { subscriptionId = SUBSCRIPTION, featureKey, ...dates } = {}) {
    const reached = {
        line: 'plan',
        key: 'STANDARD',
        label: 'Standard',
        subscriptionBundleId: null,
        billingCycle: cycle,
        reductionNet: net,
    };
    return {
        withdrawn: {
            id,
            featureKey: featureKey ?? 'REPORTS',
            announcedAt: new Date('2026-08-20T08:00:00.000Z'),
            effectiveFrom: WITHDRAWN_FROM,
            liftedFrom: null,
            liftedAt: null,
            ...dates,
        },
        notice: {
            kind: 'feature-withdrawn',
            subject: id,
            subscriptionId,
            delivery: null,
            content: { withdrawalId: id, featureLabel: 'Reports', lines: [reached] },
        },
    };
}

const reductionsIn = (contract) =>
    contract.lineItems
        .filter(({ metadata }) => metadata?.reduction)
        .map(({ priceNet, metadata }) => [metadata.reduction.withdrawalId, priceNet]);

/** What `rows` book as reductions, as `[origin, amount]`. */
const reductionsBooked = (rows) =>
    rows
        .filter(({ sourceRef }) => sourceRef.startsWith('feature-withdrawal:'))
        .map(({ origin, amountNet }) => [origin, amountNet]);

const sumOf = (rows) => rows.reduce((cents, row) => cents + toCents(row.amountNet), 0) / 100;

/** The tenant of `cycle`, reduced since September, that ended on 10 October. */
async function endedWhileReduced(cycle, { recorded, ...dates }) {
    const { before, net } = CYCLES[cycle];
    const { withdrawn, notice } = withdrawal('fw-1', cycle, net, dates);
    const plan = line('plan', 'STANDARD', before, {
        sourceVersionId: V2.id,
        billingCycle: cycle.toLowerCase(),
        featuresSnapshot: ['REPORTS'],
    });
    const world = await aChargedTenant({
        cycle,
        ...(cycle === 'YEARLY' && { period: YEAR }),
        lines: [plan, ...(recorded ? [reductionOf('fw-1', cycle, net)] : [])],
        // Not recorded where the announcement failed to write it, and the end
        // came before the next run.
        reductions: recorded
            ? { withdrawals: [withdrawn], told: [notice] }
            : { withdrawals: [], told: [] },
    });
    if (!recorded) {
        world.withdrawals.push(withdrawn);
        world.told.push(notice);
    }
    await endedAtOnce(world, ENDED_ON_THE_10TH);
    return world;
}

/** Back at `at`: what it was shown, its contract, and what each period after costs. */
async function back(t, world, cycle, at = RETURN_AT) {
    const { choice } = CYCLES[cycle];
    t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
    const shown = await world.tenant.service.preview(TENANT, choice, at);
    t.mock.timers.reset();
    const before = world.ledger.rows.length;
    const { returned } = await comesBack(t, world, at, choice);
    t.mock.timers.reset();
    const booked = world.ledger.rows.slice(before);
    const { currentPeriodEnd } = world.tenant.subscription.row;
    const renewals =
        cycle === 'YEARLY'
            ? [await renewedForAYear(world, currentPeriodEnd)]
            : await renewedByTheMonth(world, 3);
    const paid = renewals.map((one) => sumOf(one.map(([, amountNet]) => ({ amountNet }))));
    return { shown, returned, booked, paid };
}

// @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('a return beside a feature withdrawn before it', () => {
    for (const cycle of ['MONTHLY', 'YEARLY']) {
        const { price, givenBack } = CYCLES[cycle];
        for (const [what, given, settled] of [
            ['reduced in the contract that ended', { recorded: true }, givenBack.toTheEnd],
            ['told of, and written into no contract yet', { recorded: false }, null],
            [
                'whose end is known, and lies ahead',
                {
                    recorded: true,
                    liftedFrom: new Date('2027-01-10T00:00:00.000Z'),
                    liftedAt: new Date('2026-10-01T00:00:00.000Z'),
                },
                givenBack.toTheLift,
            ],
        ]) {
            test(`${cycle}, ${what}: ${price}`, async (t) => {
                const world = await endedWhileReduced(cycle, given);
                const { shown, returned, booked, paid } = await back(t, world, cycle);

                const { subtotalNet, discountNet, totalNet } = returned.priceSnapshot;
                assert.deepEqual([subtotalNet, discountNet, totalNet], [price, 0, price]);
                assert.deepEqual(reductionsIn(returned), []);
                // Of the period the return replaces, the days after it are set off
                // at what they cost, so what was reduced for them goes back.
                assert.deepEqual(
                    reductionsBooked(booked),
                    settled === null ? [] : [['reductionTakenBack', settled]],
                );
                assert.equal(shown.price.totalNet, price, 'what the return was shown');
                assert.deepEqual(paid, Array(paid.length).fill(price), 'what follows costs');
            });
        }
    }
});

// The trial wrote no contract, so only the recorded end says that the return is
// an agreement of its own.
// @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
test('a return after a trial that ended without a contract is not reduced either: 59', async (t) => {
    const { withdrawn, notice } = withdrawal('fw-1', 'MONTHLY', 5);
    const world = await aChargedTenant({
        charged: false,
        reductions: { withdrawals: [withdrawn], told: [notice] },
    });
    await endedAtOnce(world, ENDED_ON_THE_10TH);
    world.tenant.contracts.byId.delete(world.old.id);

    const { shown, returned, booked, paid } = await back(t, world, 'MONTHLY');

    assert.deepEqual(reductionsIn(returned), []);
    assert.equal(shown.price.totalNet, 59);
    assert.deepEqual([returned.priceSnapshot.totalNet, sumOf(booked)], [59, 59]);
    // The journal asks again what the contract lacks before it charges.
    assert.deepEqual(paid, [59, 59, 59]);
});

// @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
test('a tenant told in its trial is reduced by the contract it is converted with, whatever ended before: 54', async () => {
    const { withdrawn, notice } = withdrawal('fw-1', 'MONTHLY', 5);
    const { reductions, ends } = await aTenantThatEnded({
        ended: false,
        withdrawals: [withdrawn],
        told: [notice],
    });
    // Another subscription of the tenant, ended long before this one began.
    ends.ends.push({
        id: 'end-before',
        tenantId: TENANT,
        subscriptionId: 'sub-before',
        endsAt: new Date('2025-06-30T22:00:00.000Z'),
        liftedAt: null,
    });
    const plan = line('plan', 'STANDARD', 59, { sourceVersionId: V2.id });

    const lines = await reductions.linesFor(TENANT, [plan], new Date('2026-09-15T08:00:00.000Z'));

    assert.deepEqual(reductionsIn({ lineItems: lines }), [['fw-1', -5]]);
});

// @requirement SC-PRIC-073 — A line that loses a withdrawn feature is charged less for the time without it
describe('a feature withdrawn once the tenant is back', () => {
    for (const cycle of ['MONTHLY', 'YEARLY']) {
        const { price, net } = CYCLES[cycle];
        test(`${cycle}: reduces its plan, beside one withdrawn before that does not: ${price - net}`, async (t) => {
            const world = await endedWhileReduced(cycle, { recorded: true });
            await comesBack(t, world, RETURN_AT, CYCLES[cycle].choice);
            t.mock.timers.reset();
            const next = world.tenant.subscription.row.currentPeriodEnd;
            const { withdrawn, notice } = withdrawal('fw-2', cycle, net, {
                announcedAt: new Date('2026-10-25T08:00:00.000Z'),
                effectiveFrom: next,
            });
            world.withdrawals.push(withdrawn);
            world.told.push(notice);
            const written = new Date('2026-10-25T08:01:00.000Z');

            assert.equal(
                await world.tenant.reductions.recordReductions(TENANT, written),
                'written',
            );

            const contract = await world.tenant.contracts.findActiveByTenantId(TENANT, written);
            assert.deepEqual(
                reductionsIn(contract).map(([id]) => id),
                ['fw-2'],
            );
            await (cycle === 'YEARLY' ? renewedForAYear(world, next) : renewedByTheMonth(world, 1));
            const charged = world.ledger.rows.filter(({ periodStart }) => periodStart >= next);
            assert.equal(sumOf(charged), price - net);
        });
    }
});

/**
 * An account at 49 a month since January, its plan reduced by 10 for a feature
 * withdrawn on 1 February, `announced` before, and charged until March.
 */
async function reducedByTen({ announced = '2026-01-20' } = {}) {
    const account = anAccount();
    const { withdrawn, notice } = withdrawal('fw-1', 'MONTHLY', 10, {
        subscriptionId: 'sub-1',
        announcedAt: new Date(announced),
        effectiveFrom: utc('2026-02-01'),
    });
    account.withdrawals.push(withdrawn);
    account.told.push(notice);
    const contract = await account.contract({
        lineItems: [PLAN, reductionOf('fw-1', 'MONTHLY', 10)],
    });
    for (const month of ['2026-01-01', '2026-02-01', '2026-03-01']) {
        await account.renew(new Date(`${month}T01:00:00.000Z`));
    }
    const april = () =>
        sumOf(account.ledger.rows.filter(({ periodStart }) => periodStart >= utc('2026-04-01')));
    return {
        account,
        contract,
        april,
        /** What is written into the contract in force on 1 April, and what April costs then. */
        async inApril() {
            const at = new Date('2026-04-01T00:30:00.000Z');
            const reductions = await reductionsOver(account, account.ledger);
            const outcome = await reductions.recordReductions('t1', at);
            await account.renew(new Date('2026-04-01T01:00:00.000Z'));
            const inForce = await account.contracts.findActiveByTenantId('t1', at);
            return { outcome, named: reductionsIn(inForce), costs: april() };
        },
    };
}

const PLAN = line('plan', 'STANDARD', 49, {
    sourceVersionId: 'pv-standard',
    featuresSnapshot: ['REPORTS'],
});

// @requirement SC-PRIC-123 — A discount ends with the agreement it was made in
describe('the agreement a reduction belongs to', () => {
    const APRIL = utc('2026-04-01');

    test('runs on where an end is taken back before its day: April stays reduced', async () => {
        const { account, contract, inApril } = await reducedByTen();
        // Cancelled for the end of March, and taken back on the 10th.
        account.contracts.byId.set(contract.id, { ...contract, effectiveUntil: APRIL });
        await account.charge(utc('2026-03-05'));
        await account.supersede(utc('2026-03-10'));
        await account.contract({ effectiveFrom: utc('2026-03-10'), lineItems: [PLAN] });

        const { outcome, costs } = await inApril();

        assert.equal(outcome, 'nothing', 'recorded once in the agreement');
        assert.equal(costs, 39);
    });

    // @requirement SC-CAT-017 — A withdrawn feature is marked wherever a plan or an add-on is shown with what it includes
    for (const [what, given, expected] of [
        [
            'an offer concluded after the end is not reduced',
            { agreedAt: '2026-03-20' },
            { outcome: 'nothing', named: [], costs: 49 },
        ],
        [
            'nor one concluded a moment after the announcement, for after the end',
            { agreedAt: '2026-01-20T00:00:00.001Z' },
            { outcome: 'nothing', named: [], costs: 49 },
        ],
        [
            'one concluded before the announcement, for after the end, is reduced',
            { agreedAt: '2026-01-19T23:59:59.999Z' },
            { outcome: 'written', named: [['fw-1', -10]], costs: 39 },
        ],
        [
            'so is one concluded from the end on without a gap',
            { agreedAt: '2026-01-19T23:59:59.999Z', endedOn: '2026-04-01' },
            { outcome: 'written', named: [['fw-1', -10]], costs: 39 },
        ],
        [
            'and one concluded after the announcement, from the end on, is not',
            { agreedAt: '2026-03-20', endedOn: '2026-04-01' },
            { outcome: 'nothing', named: [], costs: 49 },
        ],
    ]) {
        test(what, async () => {
            const { agreedAt, endedOn = '2026-03-15' } = given;
            const { account, contract, inApril } = await reducedByTen();
            await account.contracts.terminate(contract.id, {
                tenantId: 't1',
                effectiveUntil: utc(endedOn),
                status: 'terminated',
            });
            await account.contracts.create({
                ...account.contractData({ effectiveFrom: APRIL, lineItems: [PLAN] }),
                agreedAt: new Date(agreedAt),
            });

            assert.deepEqual(await inApril(), expected);
        });
    }
});
