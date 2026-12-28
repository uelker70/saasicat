// A tenant whose subscription ended on 1 February with a scheduled change and
// the move of a retirement both due and neither made. Whichever comes first by
// its date is made first, and the other after it, also where an add-on was
// booked since and its contract stands between them: every contract written
// after the end begins after the one it replaces and before the end, and leaves
// room for the next. So the months cost what they cost where every run came on
// time.
//
// STANDARD costs 490 a year and 49 a month, its replacement 52 a month;
// BUSINESS 99, its replacement 94, and ECO 29. Warehouse costs 5 a month beside
// STANDARD and ECO, and 3 beside BUSINESS.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    DECEMBER,
    JANUARY,
    NOVEMBER,
    SIGNING,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { discountLine, utc } from './helpers/charge-journal.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const FEBRUARY = utc('2027-02-01');
const MOVED = ['PLAN_VERSION_RETIREMENT_MOVE', null];
const NONE = { moves: { moved: 0, failed: 0 }, changes: { applied: 0 } };

const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);
const contractsOf = ({ account }) => [...account.contracts.byId.values()];

/** From the year into the month on 1 December, and replaced a month later. */
const CHANGE_THEN_MOVE = {
    months: [utc('2025-12-01'), DECEMBER, JANUARY, FEBRUARY],
    ends: 'pv-standard-3',
    async tenant(t) {
        const tenant = await aTenantChangingItsPlan(t, {
            cycle: 'YEARLY',
            startedAt: utc('2025-12-01'),
            heals: true,
        });
        tenant.schedule({ plan: 'STANDARD', names: null, at: DECEMBER });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
        return tenant;
    },
};
/** Replaced on 1 December, and changed to ECO the day after. */
const MOVE_THEN_CHANGE = {
    months: [NOVEMBER, DECEMBER, JANUARY, FEBRUARY],
    ends: 'pv-eco',
    async tenant(t) {
        const tenant = await aTenantChangingItsPlan(t, {
            planVersionId: 'pv-business',
            heals: true,
        });
        await tenant.tellsOfTheRetirement('pv-business', 'pv-business-2', DECEMBER);
        tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2026-12-02') });
        return tenant;
    },
};
/** Replaced by BUSINESS on 1 December, and no change scheduled. */
const MOVE_ALONE = {
    months: [NOVEMBER, DECEMBER, JANUARY, FEBRUARY],
    ends: 'pv-business',
    async tenant(t) {
        const tenant = await aTenantChangingItsPlan(t, { heals: true });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-business', DECEMBER);
        return tenant;
    },
};

/** `tenant`, that booked `[day, version]` of `booked`, and whose subscription ended on 1 February. */
async function ended(tenant, booked, { endsItsContract = true } = {}) {
    for (const [day, version] of booked) {
        tenant.at(at(`${day}T09:00`));
        await tenant.book(version);
    }
    tenant.at(at('2027-01-15T09:00'));
    Object.assign(tenant.account.subscription, {
        canceledAt: new Date(),
        canceledEffectiveAt: FEBRUARY,
    });
    if (endsItsContract) await tenant.freeze.endOnCancellation('t1');
    return tenant;
}

/** Both runs at `moment`, the one of the moves first. */
async function runs(tenant, moment) {
    tenant.at(at(moment));
    const moves = await tenant.runsTheMoves(new Date());
    return { moves, changes: await tenant.run(at(moment)) };
}

/**
 * What each of `months` was charged, the account brought up to now first. The
 * clock is not turned back to the months: a contract would be written in them.
 */
async function chargedUpToNow(tenant, months) {
    await tenant.account.renew(new Date());
    const amounts = [];
    for (const month of months) amounts.push(...(await tenant.chargedBy([month])));
    return amounts;
}

/** That each contract begins as the one before it ends, and the last ends with the subscription. */
function assertOneAfterTheOther(contracts) {
    for (const [index, contract] of contracts.entries()) {
        const { effectiveFrom, effectiveUntil } = contract;
        assert.ok(effectiveFrom < effectiveUntil, 'it was in force');
        assert.deepEqual(effectiveUntil, contracts[index + 1]?.effectiveFrom ?? FEBRUARY);
    }
}

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-PRIC-062 — A period from a retirement's date is charged at the replacement's price
describe('both runs come only after the subscription ended', () => {
    for (const { what, kind, booked = [], charged } of [
        { what: 'the change, then the move', kind: CHANGE_THEN_MOVE, charged: [490, 49, 52, 0] },
        {
            what: 'the change, then the move, beside an add-on booked in between',
            kind: CHANGE_THEN_MOVE,
            booked: [['2026-12-05', SIGNING]],
            charged: [490, 49 + 10.45, 52 + 12, 0],
        },
        {
            what: 'the change, then the move, beside an add-on booked after both',
            kind: CHANGE_THEN_MOVE,
            booked: [['2027-01-10', WAREHOUSE]],
            charged: [490, 49, 52 + 3.55, 0],
        },
        {
            what: 'the change, then the move, beside an add-on booked before either',
            kind: CHANGE_THEN_MOVE,
            booked: [['2026-11-20', WAREHOUSE]],
            charged: [490, 49 + 5, 52 + 5, 0],
        },
        { what: 'the move, then the change', kind: MOVE_THEN_CHANGE, charged: [99, 94, 29, 0] },
        {
            what: 'the move, then the change, beside two add-ons booked in between',
            kind: MOVE_THEN_CHANGE,
            booked: [
                ['2026-12-05', SIGNING],
                ['2026-12-10', WAREHOUSE],
            ],
            charged: [99, 94 + 10.45 + 2.13, 29 + 12 + 5, 0],
        },
        { what: 'the move alone', kind: MOVE_ALONE, charged: [49, 99, 99, 0] },
        // 5 for December, as booked, and 3 beside the replacement from January.
        {
            what: 'the move alone, beside an add-on that costs less from the period after it',
            kind: MOVE_ALONE,
            booked: [['2026-11-20', WAREHOUSE]],
            charged: [49 + 1.83, 99 + 5, 99 + 3, 0],
        },
    ]) {
        test(`${what}: both are made, each month at its price, and once`, async (t) => {
            const tenant = await ended(await kind.tenant(t), booked);

            await runs(tenant, '2027-02-05T00:15');
            await runs(tenant, '2027-02-05T00:30');

            assert.deepEqual(recorded(tenant), [MOVED]);
            const contracts = contractsOf(tenant);
            assertOneAfterTheOther(contracts);
            assert.equal(contracts.at(-1).lineItems[0].sourceVersionId, kind.ends);
            assert.deepEqual(await runs(tenant, '2027-02-05T00:45'), NONE);
            assert.equal(contractsOf(tenant).length, contracts.length);
            assert.deepEqual(await chargedUpToNow(tenant, kind.months), charged);
        });
    }
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('the tenant comes back after the end before any run came', () => {
    for (const [what, kind, charged] of [
        ['the change, then the move', CHANGE_THEN_MOVE, [490, 59.45, 64, 29]],
        ['the move, then the change', MOVE_THEN_CHANGE, [99, 104.45, 41, 29]],
    ]) {
        test(`${what}: both are made first, beside an add-on booked in between`, async (t) => {
            const tenant = await ended(await kind.tenant(t), [['2026-12-05', SIGNING]]);
            const [, comesBack] = comesBackTo('ECO', 'MONTHLY');
            tenant.at(at('2027-02-05T10:00'));

            await comesBack(tenant);

            assert.deepEqual(recorded(tenant), [MOVED]);
            assert.deepEqual(await chargedUpToNow(tenant, kind.months), charged);
        });
    }
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('the tenant sends the cancellation again after the end, before any run came', () => {
    for (const [what, kind, charged] of [
        ['the change, then the move', CHANGE_THEN_MOVE, [490, 49, 52, 0]],
        ['the move, then the change', MOVE_THEN_CHANGE, [99, 94, 29, 0]],
    ]) {
        for (const endsItsContract of [true, false]) {
            const contract = endsItsContract
                ? 'ended with it: the runs make both'
                : 'was left open: the tenant makes both before it ends';
            test(`${what}, where the contract ${contract}, by their dates`, async (t) => {
                const tenant = await ended(await kind.tenant(t), [], { endsItsContract });
                tenant.at(at('2027-02-05T00:10'));

                await tenant.cancels();
                assert.deepEqual(recorded(tenant), endsItsContract ? [] : [MOVED]);
                await runs(tenant, '2027-02-05T00:15');
                await runs(tenant, '2027-02-05T00:30');

                assert.deepEqual(recorded(tenant), [MOVED]);
                assert.equal(contractsOf(tenant).at(-1).lineItems[0].sourceVersionId, kind.ends);
                assert.deepEqual(contractsOf(tenant).at(-1).effectiveUntil, FEBRUARY);
                assert.deepEqual(await chargedUpToNow(tenant, kind.months), charged);
            });
        }
    }

    test('and the contract cannot be read: they are answered, and the runs make both', async (t) => {
        const tenant = await ended(await CHANGE_THEN_MOVE.tenant(t), []);
        tenant.at(at('2027-02-05T00:10'));
        const read = t.mock.method(tenant.freeze, 'hasContractInForce', async () => {
            throw new Error('the store is down');
        });

        const { canceledEffectiveAt } = await tenant.cancels();
        assert.ok(read.mock.callCount() > 0, 'premise: the contract was asked for');
        read.mock.restore();
        assert.deepEqual([canceledEffectiveAt, recorded(tenant)], [FEBRUARY, []]);
        await runs(tenant, '2027-02-05T00:15');
        await runs(tenant, '2027-02-05T00:30');

        assert.deepEqual(await chargedUpToNow(tenant, CHANGE_THEN_MOVE.months), [490, 49, 52, 0]);
    });
});

/** A promotion on Warehouse, `months` months free, as the contract it was agreed in names it. */
const freeFor = (months) => ({
    ...discountLine(5, {
        promotions: [
            {
                id: 'free',
                type: 'freeMonths',
                value: months,
                appliesTo: ['WAREHOUSE'],
                resolvedAmountNet: 5,
                label: 'Free to start',
            },
        ],
    }),
    billingCycle: 'monthly',
});

// Warehouse costs 5 in December, whenever the move comes: that month began
// before the contract with BUSINESS did.
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('the move comes after months of an add-on were charged at its price beside the plan retired', () => {
    for (const { what, lines = [], onTime, inJanuary, afterTheEnd } of [
        {
            what: 'those months stay at 5, and 3 counts from the next one',
            onTime: [54, 99 + 5, 99 + 3, 0],
            inJanuary: [54, 99 + 5, 99 + 5, 0],
            afterTheEnd: [54, 99 + 5, 99 + 5, 0],
        },
        {
            what: 'free for two months, it is free for the same two',
            lines: [freeFor(2)],
            onTime: [49, 99, 99 + 3, 0],
            inJanuary: [49, 99, 99 + 5, 0],
            afterTheEnd: [49, 99, 99 + 5, 0],
        },
        {
            what: 'free for three months, it is free for the same three',
            lines: [freeFor(3)],
            onTime: [49, 99, 99, 0],
            inJanuary: [49, 99, 99, 0],
            afterTheEnd: [49, 99, 99, 0],
        },
    ]) {
        for (const [when, moment, charged] of [
            ['on time', '2026-12-01T00:15', onTime],
            ['on 10 January', '2027-01-10T00:15', inJanuary],
            ['after the end', '2027-02-05T00:15', afterTheEnd],
        ]) {
            test(`${what} (the move ${when})`, async (t) => {
                const tenant = await aTenantChangingItsPlan(t, {
                    addOns: [WAREHOUSE],
                    lines,
                    heals: true,
                });
                await tenant.tellsOfTheRetirement('pv-standard', 'pv-business', DECEMBER);
                const steps = [
                    [moment, () => runs(tenant, moment)],
                    ['2026-12-01T03:00', () => tenant.account.renew(new Date())],
                    ['2027-01-01T03:00', () => tenant.account.renew(new Date())],
                    ['2027-01-15T09:00', () => ended(tenant, [])],
                ].sort(([one], [other]) => one.localeCompare(other));

                for (const [step, take] of steps) {
                    tenant.at(at(step));
                    await take();
                }

                assert.deepEqual(recorded(tenant), [MOVED]);
                const last = contractsOf(tenant).at(-1);
                assert.deepEqual(
                    last.lineItems
                        .filter(({ kind }) => kind !== 'discount')
                        .map(({ sourceKey, priceNet }) => [sourceKey, Number(priceNet)]),
                    [
                        ['BUSINESS', 99],
                        ['WAREHOUSE', 3],
                    ],
                );
                assert.deepEqual(await chargedUpToNow(tenant, MOVE_ALONE.months), charged);
            });
        }
    }
});
