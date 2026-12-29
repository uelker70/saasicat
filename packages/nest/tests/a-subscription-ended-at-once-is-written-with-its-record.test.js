// A tenant pays STANDARD at 49 a month. A feature of it is withdrawn, and on
// 16 November 2026, halfway through a month they paid, they end the
// subscription at once: 24.50 is credited, and nothing is charged from then on.
// The end and the record its credit is reckoned from are decided on what the
// page showed and stand together or not at all.
//
// | on 16 November                                   | credited | November costs |
// | ------------------------------------------------ | -------- | -------------- |
// | STANDARD at 49                                   | 24.50    | 24.50          |
// | with DMS at 15                                   | 32       | 32             |
// | Signing at 12 booked in another tab just before  | 30.50    | 24.50          |
// | Business at 99 taken up in another tab before it | 49.50    | 24.50          |
//
// Where another tab got in between, the end is refused and asked for again.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { CHANGE, DECEMBER, JANUARY, NOVEMBER, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { BILLING_RUNS, aMomentLater } from './helpers/billing-runs-beside-a-change.js';
import { ADD_ONS, credits, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS } = ADD_ONS;
const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
const DOWN = () => new Error('the store is down');
const isLookAgain = refusedWith('CANCELLATION_TERMS_CHANGED');
// A trial has no period of its own.
const TRIAL = {
    status: 'TRIAL',
    trialEndsAt: DECEMBER,
    currentPeriodStart: null,
    currentPeriodEnd: null,
};
const CANCELLED_FOR_DECEMBER = { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER };

/** That tenant on 16 November, about to end the subscription: `endsIt()` ends it, `showsIt()` asks before. */
async function aTenantEnding(t, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
    tenant.at(CHANGE);
    return endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE });
}

const once = (work) => (attempt) => (attempt === 1 ? work() : null);
const endOf = ({ account }) => account.subscription.canceledEffectiveAt ?? null;
const endsRecorded = ({ account }) => account.told.filter(({ kind }) => kind === 'ended-at-once');
const creditedNet = ({ account }) =>
    credits(account).reduce((total, [, amount]) => total - Number(amount), 0);

/** Every contract, as its status and when it ends. */
const contractsOf = ({ account }) =>
    [...account.contracts.byId.values()].map(({ status, effectiveUntil }) => [
        status,
        effectiveUntil?.getTime() ?? null,
    ]);

/** The subscription ended now, recorded and told once, `net` credited, and November costs its half. */
async function assertEndedOnce(tenant, net = 24.5) {
    const end = endOf(tenant);
    assert.equal(end.getTime(), Date.now());
    assert.equal(tenant.account.subscription.status, 'CANCELED');
    assert.deepEqual(
        endsRecorded(tenant).map(({ content }) => content.endedAt),
        [end.toISOString()],
        'one end on record, the one that happened',
    );
    assert.equal(tenant.toldOfEnds.length, 1, 'told once');
    assert.deepEqual(contractsOf(tenant).at(-1), ['terminated', end.getTime()]);
    assert.deepEqual(await tenant.chargedBy(MONTHS), [24.5, 0, 0]);
    assert.equal(creditedNet(tenant), net);
}

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('a subscription ended at once: what the months cost', () => {
    for (const [what, runs] of Object.entries(BILLING_RUNS)) {
        test(`with DMS, ${what}: 32 is credited`, async (t) => {
            const tenant = await aTenantEnding(t, { addOns: [DMS] });

            await runs(tenant, () => tenant.endsIt());

            assert.equal(creditedNet(tenant), 32);
            assert.equal(endsRecorded(tenant).length, 1);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [32, 0, 0]);
        });
    }

    test('it answers the credit it was shown, and that is the one the account writes', async (t) => {
        const tenant = await aTenantEnding(t);
        const before = await tenant.stands();

        const shown = await tenant.showsIt();

        assert.deepEqual(await tenant.stands(), before, 'the question wrote something');
        const ended = await tenant.endsIt();
        assert.deepEqual([shown.creditNet, ended.creditNet], [24.5, 24.5]);
        await assertEndedOnce(tenant);
    });

    test('one cancelled for 1 December already: it is brought forward', async (t) => {
        const tenant = await aTenantEnding(t, { subscription: CANCELLED_FOR_DECEMBER });

        await tenant.endsIt();

        await assertEndedOnce(tenant);
    });

    test('asked for twice at once: ended and credited once, the other refused, and again has ended already', async (t) => {
        const tenant = await aTenantEnding(t);

        const answers = await Promise.allSettled([tenant.endsIt(), tenant.endsIt()]);

        assert.deepEqual(
            answers.map(({ status }) => status),
            ['fulfilled', 'rejected'],
        );
        assert.ok(isLookAgain(answers[1].reason));
        await assert.rejects(tenant.endsIt(), refusedWith('FEATURE_WITHDRAWAL_ALREADY_ENDED'));
        await assertEndedOnce(tenant);
    });
});

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a subscription ended at once: what moved between its decision and its write', () => {
    for (const [what, happens, net] of [
        ['Signing booked at 12', (tenant) => tenant.book(SIGNING), 30.5],
        ['Business taken up at 99', (tenant) => tenant.change('BUSINESS'), 49.5],
        ['cancelled for later', (tenant) => tenant.cancels(), 24.5],
        [
            'a change to ECO scheduled',
            (tenant) => tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: DECEMBER }),
            24.5,
        ],
        [
            'another contract in force',
            (tenant) => {
                aMomentLater(tenant);
                return tenant.freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', new Date());
            },
            24.5,
        ],
    ]) {
        test(`${what}: refused as changed with nothing written, and ended when it is asked for again`, async (t) => {
            const tenant = await aTenantEnding(t);
            let meanwhile = null;
            tenant.beforeTheLock(
                once(async () => {
                    await happens(tenant);
                    meanwhile = await tenant.stands();
                }),
            );

            await assert.rejects(tenant.endsIt(), isLookAgain);

            assert.deepEqual(await tenant.stands(), meanwhile, 'it wrote something');
            assert.deepEqual(endsRecorded(tenant), []);
            assert.deepEqual(tenant.toldOfEnds, []);
            aMomentLater(tenant);
            await tenant.endsIt();
            await assertEndedOnce(tenant, net);
        });
    }

    test('Signing booked while it ends: the booking is refused, and nothing is booked', async (t) => {
        const tenant = await aTenantEnding(t);
        tenant.beforeABookingLocks(async () => {
            await tenant.endsIt();
            aMomentLater(tenant);
        });

        await assert.rejects(tenant.book(SIGNING));

        assert.deepEqual(tenant.account.bookings, []);
        assert.equal(creditedNet(tenant), 24.5);
    });

    test('a change of plan due on the day before: made first, refused, and ended as Business when it is asked for again', async (t) => {
        const tenant = await aTenantEnding(t);
        const dayBefore = new Date(CHANGE.getTime() - 86_400_000);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: dayBefore });

        await assert.rejects(tenant.endsIt(), isLookAgain);

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(endOf(tenant), null);
        assert.deepEqual(endsRecorded(tenant), []);
        aMomentLater(tenant);
        await tenant.endsIt();
        assert.equal(endOf(tenant).getTime(), Date.now());
    });
});

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a subscription ended at once: a store that fails', () => {
    for (const place of ['record', 'end', 'commit']) {
        for (const [when, subscription] of [
            ['', {}],
            [', cancelled for 1 December', CANCELLED_FOR_DECEMBER],
        ]) {
            test(`at the ${place}${when}: nothing written, a billing run credits nothing, then ended, credited and told once`, async (t) => {
                const tenant = await aTenantEnding(t, { subscription });
                const before = await tenant.stands();
                tenant.failAt(place, DOWN());

                await assert.rejects(tenant.endsIt(), /the store is down/);

                assert.deepEqual(await tenant.stands(), before);
                assert.deepEqual(tenant.toldOfEnds, []);
                aMomentLater(tenant);
                await tenant.account.charge(new Date());
                assert.equal(creditedNet(tenant), 0);
                await tenant.endsIt();
                await assertEndedOnce(tenant);
            });
        }
    }

    test('one that cannot bring a declared end forward: refused, before it as well, and it ends as declared', async (t) => {
        const tenant = await aTenantEnding(t, {
            bringsEndsForward: false,
            subscription: CANCELLED_FOR_DECEMBER,
        });
        const before = await tenant.stands();
        const isRefused = refusedWith('FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED');

        await assert.rejects(tenant.showsIt(), isRefused);
        await assert.rejects(tenant.endsIt(), isRefused);

        assert.deepEqual(await tenant.stands(), before);
    });
});

// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('a subscription ended at once: what the installation keeps', () => {
    const inATrial = { subscription: TRIAL, charged: false };
    for (const [what, options, contracts] of [
        ['in a trial with a contract in force', inATrial, [['terminated', CHANGE.getTime()]]],
        ['in a trial without one', { ...inATrial, hasNone: true }, []],
        ['paid, under no contract', { charged: false, heals: false, hasNone: true }, []],
        [
            'in an installation that keeps no contracts',
            { keepsContracts: false, heals: false, charged: false, hasNone: true },
            [],
        ],
    ]) {
        test(`${what}: it ends, nothing is credited, and no contract is written`, async (t) => {
            const { hasNone = false, ...rest } = options;
            const tenant = await aTenantEnding(t, rest);
            if (hasNone) tenant.account.contracts.byId.clear();

            const { creditNet } = await tenant.endsIt();

            assert.equal(creditNet, 0);
            assert.deepEqual(endOf(tenant), CHANGE);
            assert.equal(endsRecorded(tenant).length, 1);
            assert.deepEqual(contractsOf(tenant), contracts);
        });
    }

    test('in one that keeps no account: it ends with its contract, and nothing is credited', async (t) => {
        const tenant = await aTenantEnding(t, { keepsAnAccount: false, heals: false });

        const { creditNet } = await tenant.endsIt();

        assert.equal(creditNet, 0);
        assert.deepEqual(contractsOf(tenant), [['terminated', CHANGE.getTime()]]);
    });
});
