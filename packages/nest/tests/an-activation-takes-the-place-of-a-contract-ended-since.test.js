// A tenant on STANDARD at 49 since 1 November activates BUSINESS at 99 on the
// 16th, and the store fails to write its contract. Before it can, the contract
// they left is ended: with the subscription, by the run that records that end,
// or by the application itself. That names what the tenant left and settles
// nothing: the activation's own contract takes its place from the 16th on all
// the same, and the account comes to what it does with one written on time
// (`SC-CHG-057`).

import { Logger } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CHANGE, NOVEMBER, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import {
    MONTHS,
    TWENTY_OFF,
    aTenantWithoutAContract,
    contractsOf,
    refusedWith,
} from './helpers/an-activation-without-its-contract.js';
import { ACTOR, theReturnOf } from './helpers/a-return-beside-a-due-change.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const LATER = new Date('2026-11-19T10:00:00.000Z');
const DECEMBER = new Date('2026-12-01T00:00:00.000Z');
const A_MINUTE = 60_000;
const after = (moment, ms) => new Date(moment.getTime() + ms);
const LEFT_OPEN = 'end of the contract';
const endingOf = (tenant) => endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: new Date() });

/** How the contract the tenant left comes to its end while the activation's own is not written. */
const ENDED_BY = {
    'the end of the subscription at once': (tenant) => endingOf(tenant).endsIt(),
    'the run that records that end': async (tenant) => {
        const ending = endingOf(tenant);
        ending.failAt(LEFT_OPEN, new Error('the store is down'));
        await ending.endsIt();
        tenant.at(after(LATER, 15 * A_MINUTE));
        assert.deepEqual(await ending.recordsTheEnds(), { ended: 1 });
    },
    'the application, which ends the subscription and its contract itself': async (tenant) => {
        const { subscription, contracts } = tenant.account;
        Object.assign(subscription, {
            status: 'CANCELED',
            canceledAt: LATER,
            canceledEffectiveAt: LATER,
        });
        const { id } = await contracts.findActiveByTenantId('t1', LATER);
        await tenant.contracts.terminate(id, {
            tenantId: 't1',
            effectiveUntil: LATER,
            status: 'terminated',
        });
    },
};

/** What the tenant has beside the plan as they activate the other, and what the contract then names. */
const WITH = {
    'nothing beside the plan': {},
    'a code sent with it': { options: { code: TWENTY_OFF }, chosen: { promoCode: 'TWENTY' } },
    'a code that runs since the plan before': { isCodeOfBefore: true },
    'an add-on that runs on': { options: { addOns: [WAREHOUSE] } },
    'an add-on the plan includes, which ends': { options: { addOns: [ADD_ONS.dms] } },
};

/** That tenant, BUSINESS activated on the 16th, its contract written on time or, where `isLate`, not yet. */
async function activatesTheOther(
    t,
    { options, chosen, isCodeOfBefore = false },
    isLate,
    beforeIt = async () => {},
) {
    const tenant = await aTenantWithoutAContract(t, {
        underAContract: !isCodeOfBefore,
        charged: !isCodeOfBefore,
        ...options,
    });
    if (isCodeOfBefore) {
        tenant.at(NOVEMBER);
        await tenant.activates('STANDARD', 'MONTHLY', { promoCode: 'TWENTY' });
    }
    tenant.at(CHANGE);
    tenant.store.isDown = isLate;
    await beforeIt(tenant);
    await tenant.activates('BUSINESS', 'MONTHLY', chosen);
    assert.equal(contractsOf(tenant).length, isLate ? 1 : 2, 'premise: whether it is written');
    tenant.at(LATER);
    return tenant;
}

/** The operator or the application gives the contract the tenant is under `end`, and the subscription none. */
async function endsTheContractAlone(tenant, end) {
    const { id } = await tenant.account.contracts.findActiveByTenantId('t1', new Date());
    await tenant.contracts.terminate(id, { tenantId: 't1', ...end });
}

/**
 * That tenant, for whom `ends` happens a minute after the activation: before the
 * activation writes its contract where `isBetween`, and otherwise after it.
 */
async function endsAMinuteAfter(t, story, { isBetween, ends }) {
    // With the store down for that long: the end would write the one due itself.
    const endsLater = async (tenant) => {
        tenant.at(after(CHANGE, A_MINUTE));
        tenant.store.isDown = true;
        await ends(tenant);
        tenant.store.isDown = false;
    };
    let calls = 0;
    const tenant = await activatesTheOther(t, story, false, async (activating) => {
        const { freeze } = activating;
        const writesItsOwn = freeze.freezeOnPlanChange.bind(freeze);
        t.mock.method(freeze, 'freezeOnPlanChange', async (...given) => {
            calls += 1;
            if (isBetween) await endsLater(activating);
            return writesItsOwn(...given);
        });
    });
    assert.equal(calls, 1, 'premise: the activation writes its contract itself');
    if (!isBetween) await endsLater(tenant);
    return tenant;
}

/** What the account and the contracts come to. */
async function comesTo(tenant) {
    tenant.store.isDown = false;
    return { charged: await tenant.chargedBy(MONTHS), contracts: contractsOf(tenant) };
}

/** What `happens` comes to on time, and with the contract written only then. */
async function onTimeAndLate(t, story, happens) {
    const outcomes = [];
    for (const isLate of [false, true]) {
        t.mock.timers.reset();
        const tenant = await activatesTheOther(t, story, isLate);
        await happens(tenant);
        const [{ status, effectiveUntil }] = tenant.account.contracts.byId.values();
        assert.deepEqual(
            [status, effectiveUntil],
            isLate ? ['terminated', LATER] : ['superseded', CHANGE],
            'premise: how the contract they left ended by then',
        );
        outcomes.push(await comesTo(tenant));
        t.mock.reset();
    }
    return outcomes;
}

/** What `ends` comes to after the activation has written its contract, and right before it does. */
async function afterwardsAndBetween(t, story, ends) {
    const outcomes = [];
    for (const isBetween of [false, true]) {
        t.mock.timers.reset();
        const tenant = await endsAMinuteAfter(t, story, { isBetween, ends });
        outcomes.push(await comesTo(tenant));
        t.mock.reset();
    }
    return outcomes;
}

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('the contract the tenant left is ended before the activation has its own', () => {
    for (const [who, ends] of Object.entries(ENDED_BY)) {
        for (const [what, story] of Object.entries(WITH)) {
            test(`by ${who}, with ${what}: it costs what it does on time`, async (t) => {
                const [onTime, late] = await onTimeAndLate(t, story, ends);

                assert.deepEqual(late, onTime);
                assert.deepEqual(
                    late.contracts.map(([from, until, status]) => [from, until, status]),
                    [
                        ['2026-11-01', '2026-11-16', 'superseded'],
                        ['2026-11-16', '2026-11-19', 'terminated'],
                    ],
                    'and one contract follows the other',
                );
            });
        }
    }

    test('74.50 is charged for the dearer plan and 67.05 of it credited beside the 49 of November', async (t) => {
        const [, late] = await onTimeAndLate(
            t,
            {},
            ENDED_BY['the end of the subscription at once'],
        );

        assert.deepEqual(late.charged, [56.45, 0, 0]);
    });

    test('and the tenant comes back: the return is refused until it is written, and then both are charged', async (t) => {
        const back = new Date('2026-11-20T09:00:00.000Z');
        const target = { plan: 'STANDARD', billingCycle: 'MONTHLY', planVersionId: 'pv-standard' };
        const outcomes = [];
        for (const isLate of [false, true]) {
            t.mock.timers.reset();
            const tenant = await activatesTheOther(t, {}, isLate);
            await endingOf(tenant).endsIt();
            tenant.at(back);
            const { service } = await theReturnOf(tenant);
            const returns = () => service.takeOut('t1', target, ACTOR, new Date());
            if (isLate)
                await assert.rejects(returns, refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN', 503));
            tenant.store.isDown = false;
            await returns();
            outcomes.push(await comesTo(tenant));
            t.mock.reset();
        }

        const [onTime, late] = outcomes;
        assert.deepEqual(late, onTime);
        assert.equal(late.contracts.length, 3, 'premise: the one of the return follows');
    });

    for (const [when, end] of [
        ['at once', { effectiveUntil: LATER, status: 'terminated' }],
        ['by its date, as of that moment', { effectiveUntil: LATER, status: null }],
        ['for a later day, as over already', { effectiveUntil: DECEMBER, status: 'terminated' }],
        ['by its date, for a later day', { effectiveUntil: DECEMBER, status: null }],
    ]) {
        test(`alone ${when}, the subscription running on: it ends there, and costs what it does on time`, async (t) => {
            for (const written of [after(LATER, A_MINUTE), after(DECEMBER, A_MINUTE)]) {
                const outcomes = [];
                for (const isLate of [false, true]) {
                    t.mock.timers.reset();
                    const tenant = await activatesTheOther(t, {}, isLate);
                    await endsTheContractAlone(tenant, end);
                    tenant.at(written);
                    outcomes.push(await comesTo(tenant));
                    t.mock.reset();
                }

                const [onTime, late] = outcomes;
                assert.deepEqual(late, onTime);
                assert.deepEqual(late.charged, [49 + 74.5, 0, 0]);
                assert.equal(
                    late.contracts.at(-1)[1],
                    end.effectiveUntil.toISOString().slice(0, 10),
                );
            }
        });
    }

    for (const [how, end] of [
        ['by its date', { effectiveUntil: DECEMBER, status: null }],
        ['as over already', { effectiveUntil: DECEMBER, status: 'terminated' }],
    ]) {
        test(`before the activation, for a later day, ${how}: the activation left that end behind`, async (t) => {
            for (const written of [after(LATER, A_MINUTE), after(DECEMBER, A_MINUTE)]) {
                const outcomes = [];
                for (const isLate of [false, true]) {
                    t.mock.timers.reset();
                    const tenant = await activatesTheOther(t, {}, isLate, (before) =>
                        endsTheContractAlone(before, end),
                    );
                    tenant.at(written);
                    outcomes.push(await comesTo(tenant));
                    t.mock.reset();
                }

                const [onTime, late] = outcomes;
                assert.deepEqual(late, onTime);
                assert.deepEqual(late.charged, [49 + 74.5, 99, 0]);
                assert.equal(late.contracts.at(-1)[1], null);
            }
        });
    }

    test('and one it had before is brought forward since: it ends there', async (t) => {
        const tenant = await activatesTheOther(t, {}, true, (before) =>
            endsTheContractAlone(before, { effectiveUntil: DECEMBER, status: null }),
        );
        await endsTheContractAlone(tenant, { effectiveUntil: LATER, status: 'terminated' });

        const { charged, contracts } = await comesTo(tenant);

        assert.deepEqual(charged, [49 + 74.5, 0, 0]);
        assert.equal(contracts.at(-1)[1], '2026-11-19');
    });

    test('while a run writes the one due, and another run writes it before its second attempt: neither is refused', async (t) => {
        const tenant = await activatesTheOther(t, {}, true);
        tenant.store.isDown = false;
        const { freeze } = tenant;
        const { contracts } = tenant.account;
        const { id } = await contracts.findActiveByTenantId('t1', LATER);
        const reads = contracts.findActiveByTenantId.bind(contracts);
        const supersedes = contracts.supersede.bind(contracts);
        const happened = [];
        t.mock.method(contracts, 'findActiveByTenantId', async (...asked) => {
            const read = await reads(...asked);
            if (happened.length === 0) {
                happened.push('ended');
                const end = { tenantId: 't1', effectiveUntil: LATER, status: 'terminated' };
                await tenant.contracts.terminate(id, end);
            } else if (happened.at(-1) === 'lost to the end') {
                happened.push('written by the other');
                assert.equal(await freeze.writeContractDue('t1'), true);
            }
            return read;
        });
        t.mock.method(contracts, 'supersede', async (...asked) => {
            const superseded = await supersedes(...asked);
            if (!superseded) happened.push('lost to the end');
            return superseded;
        });

        assert.equal(await freeze.writeContractDue('t1'), false);

        assert.deepEqual(happened, ['ended', 'lost to the end', 'written by the other']);
        const { charged, contracts: written } = await comesTo(tenant);
        assert.deepEqual(charged, [49 + 74.5, 0, 0]);
        assert.equal(written.length, 2);
    });

    for (const [what, story] of Object.entries(WITH)) {
        test(`between the activation and its own contract, with ${what}: that one takes its place all the same`, async (t) => {
            const [afterwards, between] = await afterwardsAndBetween(t, story, (tenant) =>
                endingOf(tenant).endsIt(),
            );

            assert.deepEqual(between, afterwards);
            assert.deepEqual(
                between.contracts.map(([, , status]) => status),
                ['superseded', 'terminated'],
            );
        });
    }

    for (const [when, end] of [
        ['at once', { effectiveUntil: after(CHANGE, A_MINUTE), status: 'terminated' }],
        ['by its date, for a later day', { effectiveUntil: DECEMBER, status: null }],
        ['for a later day, as over already', { effectiveUntil: DECEMBER, status: 'terminated' }],
    ]) {
        test(`alone ${when}, between the activation and its own contract: that one ends there too`, async (t) => {
            const [afterwards, between] = await afterwardsAndBetween(t, {}, (tenant) =>
                endsTheContractAlone(tenant, end),
            );

            assert.deepEqual(between, afterwards);
            assert.deepEqual(between.charged, [49 + 74.5, 0, 0]);
            assert.deepEqual(between.contracts.at(-1).slice(1, 3), [
                end.effectiveUntil.toISOString().slice(0, 10),
                end.status ?? 'active',
            ]);
        });
    }
});
