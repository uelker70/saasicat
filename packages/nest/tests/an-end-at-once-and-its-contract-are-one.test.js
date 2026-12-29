// A tenant pays STANDARD at 49 and the add-on DMS at 15. DMS is withdrawn, and
// on 16 November 2026, halfway through a month they paid, they end the add-on
// at once: 7.50 of it is credited. What they pay from then on goes by the
// contract written without it, so the end, the record its credit is reckoned
// from and that contract stand together or not at all, whatever else happens
// beside them.
//
// | DMS at 15 ends on 16 November               | November | December | January |
// | ------------------------------------------- | -------- | -------- | ------- |
// | alone, or beside a billing run              | 56.50    | 49       | 49      |
// | Signing at 12 booked in another tab as well | 62.50    | 61       | 61      |
// | the subscription ends on 1 December         | 56.50    | 0        | 0       |
//
// Where another tab got in between, the end is refused and asked for again.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    SIGNING,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { PLACES, aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { BILLING_RUNS, aMomentLater } from './helpers/billing-runs-beside-a-change.js';
import { ADD_ONS, addOn, credits, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS } = ADD_ONS;
// It writes what the withdrawal reduces into the contract, which the end was decided beside.
const { 'a billing run before it is written': aRunBeforeItIsWritten, ...RUNS_THAT_MOVE_NOTHING } =
    BILLING_RUNS;
const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
const WITHOUT_DMS = [56.5, 49, 49];
const NOT_WRITTEN = { status: 503, code: 'FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN' };
const LOOK_AGAIN = { status: 409, code: 'CANCELLATION_TERMS_CHANGED' };
const TRIAL = { status: 'TRIAL', trialEndsAt: DECEMBER };

/** That tenant on 16 November, about to end DMS at once: `endsIt()` ends it, `showsIt()` asks before. */
async function aTenantEnding(t, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true, ...options });
    tenant.at(CHANGE);
    return endsAtOnceUnder(tenant, { featureKey: 'DMS', endsAddOn: true, from: CHANGE });
}

const once = (work) => (attempt) => (attempt === 1 ? work() : null);

/** What `promise` is refused with: its status and its code. */
async function refusalOf(promise) {
    try {
        await promise;
    } catch (error) {
        return { status: error.getStatus?.(), code: error.getResponse?.().code ?? String(error) };
    }
    throw new assert.AssertionError({ message: 'it was not refused' });
}

/** The lines of the contract in force at `moment`, each as `[key, price]`; null where none is. */
async function linesAt(tenant, moment = new Date()) {
    const contract = await tenant.contractAt(moment);
    return contract && contract.lineItems.map((one) => [one.sourceKey, Number(one.priceNet)]);
}

const endsRecorded = ({ account }) => account.told.filter(({ kind }) => kind === 'ended-at-once');
const creditedNet = ({ account }) => credits(account).map(([, amount]) => Number(amount));

/** The tenant's contracts start at `from`, or are none where it is null. */
function contractsBegin({ account }, from) {
    const { byId } = account.contracts;
    for (const [id, contract] of byId) {
        if (from) byId.set(id, { ...contract, effectiveFrom: from });
        else byId.delete(id);
    }
}

/** DMS ended once at 16 November, recorded, told and credited once, and the months cost what they do without it. */
async function assertEndedOnce(tenant, costs = WITHOUT_DMS) {
    const [dms] = tenant.account.bookings;
    assert.notEqual(dms.canceledEffectiveAt, null, 'DMS runs on');
    assert.deepEqual(
        endsRecorded(tenant).map(({ content }) => content.endedAt),
        [dms.canceledEffectiveAt.toISOString()],
        'one end on record, the one that happened',
    );
    assert.equal(tenant.toldOfEnds.length, 1, 'told once');
    assert.deepEqual(await tenant.chargedBy(MONTHS), costs);
    assert.deepEqual(creditedNet(tenant), [-7.5]);
}

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once: what the months cost', () => {
    for (const [what, runs] of Object.entries(RUNS_THAT_MOVE_NOTHING)) {
        test(what, async (t) => {
            const tenant = await aTenantEnding(t);

            await runs(tenant, () => tenant.endsIt());

            assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
            await assertEndedOnce(tenant);
        });
    }

    test('a billing run between its decision and its write, which writes the contract again: refused with nothing written, and ended when it is asked for again', async (t) => {
        const tenant = await aTenantEnding(t);

        assert.deepEqual(
            await refusalOf(aRunBeforeItIsWritten(tenant, () => tenant.endsIt())),
            LOOK_AGAIN,
        );

        assert.equal(tenant.bookingOn(DMS).canceledEffectiveAt, null);
        assert.deepEqual(endsRecorded(tenant), []);
        assert.deepEqual(creditedNet(tenant), []);
        tenant.beforeTheLock(null);
        aMomentLater(tenant);
        await tenant.endsIt();
        await assertEndedOnce(tenant);
    });

    test('it answers the credit it was shown, and that is the one the account writes', async (t) => {
        const tenant = await aTenantEnding(t);
        const before = await tenant.stands();

        const shown = await tenant.showsIt();

        assert.deepEqual(await tenant.stands(), before, 'the question wrote something');
        const ended = await tenant.endsIt();
        assert.equal(shown.creditNet, 7.5);
        assert.equal(ended.creditNet, 7.5);
        assert.deepEqual(creditedNet(tenant), [-7.5]);
    });

    for (const [another, before, costs] of [
        [SIGNING, 12, [62.5, 61, 61]],
        [WAREHOUSE, 5, [59, 54, 54]],
    ]) {
        test(`${another.label} booked in another tab: refused with nothing written, and ended when it is asked for again`, async (t) => {
            const tenant = await aTenantEnding(t);
            tenant.beforeTheLock(once(() => tenant.book(another)));

            assert.deepEqual(await refusalOf(tenant.endsIt()), LOOK_AGAIN);

            assert.deepEqual(
                tenant.account.bookings.map((one) => one.canceledEffectiveAt),
                [null, null],
            );
            assert.deepEqual(endsRecorded(tenant), []);
            assert.deepEqual(tenant.toldOfEnds, []);
            assert.deepEqual(creditedNet(tenant), []);
            aMomentLater(tenant);
            await tenant.endsIt();
            assert.deepEqual(await linesAt(tenant), [
                ['STANDARD', 49],
                [another.bundleKey, before],
            ]);
            await assertEndedOnce(tenant, costs);
        });

        test(`${another.label} booked while DMS ends: the booking decides again, and no contract names DMS`, async (t) => {
            const tenant = await aTenantEnding(t);
            tenant.beforeABookingLocks(async () => {
                await tenant.endsIt();
                aMomentLater(tenant);
            });

            await tenant.book(another);

            assert.deepEqual(await linesAt(tenant), [
                ['STANDARD', 49],
                [another.bundleKey, before],
            ]);
            await assertEndedOnce(tenant, costs);
        });
    }

    test('asked for twice at once: ended and credited once, the other refused, and again has ended already', async (t) => {
        const tenant = await aTenantEnding(t);

        const answers = await Promise.allSettled([tenant.endsIt(), tenant.endsIt()]);

        assert.deepEqual(answers.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
        const { reason } = answers.find(({ status }) => status === 'rejected');
        assert.deepEqual(await refusalOf(Promise.reject(reason)), LOOK_AGAIN);
        aMomentLater(tenant);
        await assert.rejects(tenant.endsIt(), refusedWith('FEATURE_WITHDRAWAL_ALREADY_ENDED'));
        await assertEndedOnce(tenant);
    });
});

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once: a store that fails', () => {
    for (const place of PLACES.filter((one) => one !== 'change')) {
        test(`twice at the ${place}: refused with its code and nothing written, then ended, credited and told once`, async (t) => {
            const tenant = await aTenantEnding(t);
            const before = await tenant.stands();

            for (let attempt = 0; attempt < 2; attempt += 1) {
                tenant.failAt(place, new Error('the store is down'));
                assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);
                assert.deepEqual(await tenant.stands(), before);
                assert.deepEqual(tenant.toldOfEnds, []);
                aMomentLater(tenant);
            }

            await tenant.endsIt();
            assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
            await assertEndedOnce(tenant);
        });

        test(`at the ${place}, with a billing run before it is asked for again: the run credits nothing`, async (t) => {
            const tenant = await aTenantEnding(t);
            tenant.failAt(place, new Error('the store is down'));
            assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);
            aMomentLater(tenant);

            await tenant.account.charge(new Date());

            assert.deepEqual(creditedNet(tenant), []);
            aMomentLater(tenant);
            await tenant.endsIt();
            await assertEndedOnce(tenant);
        });

        test(`at the ${place}, of an add-on cancelled for 1 December: it ends on that day still`, async (t) => {
            const tenant = await aTenantEnding(t);
            const [dms] = tenant.account.bookings;
            Object.assign(dms, { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER });
            const before = await tenant.stands();
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);

            assert.deepEqual(await tenant.stands(), before);
            aMomentLater(tenant);
            await tenant.endsIt();
            await assertEndedOnce(tenant);
        });
    }

    test('composing the contract: refused with that code, before it as well, and nothing written', async (t) => {
        const tenant = await aTenantEnding(t);
        const before = await tenant.stands();
        const fails = () => {
            throw new Error('the store is down');
        };

        tenant.beforeItComposes(fails);
        assert.deepEqual(await refusalOf(tenant.showsIt()), NOT_WRITTEN);
        tenant.beforeItComposes(fails);
        assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);

        assert.deepEqual(await tenant.stands(), before);
    });
});

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once: what moved between its decision and its write', () => {
    const MEANWHILE = {
        'the subscription cancelled for later': (tenant) =>
            Object.assign(tenant.account.subscription, {
                canceledAt: CHANGE,
                canceledEffectiveAt: JANUARY,
            }),
        'the add-on cancelled for later': (tenant) =>
            Object.assign(tenant.bookingOn(DMS), {
                canceledAt: CHANGE,
                canceledEffectiveAt: DECEMBER,
            }),
        'another contract in force': (tenant) => {
            aMomentLater(tenant);
            return tenant.freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', new Date());
        },
        'a promo code redeemed': (tenant) =>
            tenant.redeems({
                code: 'TENOFF',
                valueType: 'PERCENT',
                value: 10,
                durationType: 'MONTHS',
                durationValue: 3,
                redeemedAt: CHANGE,
            }),
    };
    for (const [what, happens] of Object.entries(MEANWHILE)) {
        test(`${what}: refused as changed, and ended when it is asked for again`, async (t) => {
            const tenant = await aTenantEnding(t);
            tenant.beforeTheLock(once(() => happens(tenant)));

            assert.deepEqual(await refusalOf(tenant.endsIt()), LOOK_AGAIN);

            assert.ok(tenant.bookingOn(DMS).canceledEffectiveAt?.getTime() !== CHANGE.getTime());
            assert.deepEqual(endsRecorded(tenant), []);
            aMomentLater(tenant);
            await tenant.endsIt();
            assert.equal(
                (await linesAt(tenant)).some(([key]) => key === 'DMS'),
                false,
            );
            assert.deepEqual(creditedNet(tenant), [-7.5]);
        });
    }

    test('the subscriber’s country, which decides the rate: refused as changed, then agreed at the new rate', async (t) => {
        const tenant = await aTenantEnding(t, { taxAdapter: true });
        const { subscribers } = tenant.platform;
        tenant.beforeTheLock(
            once(async () => {
                const { id } = await subscribers.findByTenantId('t1');
                await subscribers.updateContact(id, { country: 'DE' }, 'admin@example.com');
            }),
        );

        assert.deepEqual(await refusalOf(tenant.endsIt()), LOOK_AGAIN);
        assert.equal(tenant.bookingOn(DMS).canceledEffectiveAt, null);
        aMomentLater(tenant);
        await tenant.endsIt();

        assert.equal((await tenant.contractAt(new Date())).priceSnapshot.vatRate, 19);
    });

    test('a contract written while it holds the lock, by a request that takes none: refused as changed, and that one stands alone', async (t) => {
        const tenant = await aTenantEnding(t);
        tenant.whileItWrites((beside) => {
            aMomentLater(tenant);
            return beside(() =>
                tenant.freeze.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', new Date()),
            );
        });

        assert.deepEqual(await refusalOf(tenant.endsIt()), LOOK_AGAIN);

        assert.equal(tenant.bookingOn(DMS).canceledEffectiveAt, null);
        assert.deepEqual(endsRecorded(tenant), []);
        const running = [...tenant.account.contracts.byId.values()].filter(
            ({ status }) => status === 'active',
        );
        assert.equal(running.length, 1);
    });

    test('a withdrawal lifted while a change of plan is due: refused, and the change is not made', async (t) => {
        const tenant = await aTenantEnding(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: CHANGE });
        tenant.account.withdrawals[0].liftedFrom = CHANGE;

        await assert.rejects(tenant.endsIt(), refusedWith('FEATURE_WITHDRAWAL_NOT_IN_EFFECT'));

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
    });

    test('the question before it makes no change that is due', async (t) => {
        const tenant = await aTenantEnding(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: CHANGE });
        const before = await tenant.stands();

        await tenant.showsIt();

        assert.deepEqual(await tenant.stands(), before);
    });
});

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once: the contract it ends in', () => {
    for (const [what, options] of Object.entries({
        'DMS alone': {},
        'DMS beside another add-on': { addOns: [DMS, WAREHOUSE] },
        'DMS beside a promo code no contract records yet': {
            redeemed: {
                code: 'TENOFF',
                valueType: 'PERCENT',
                value: 10,
                durationType: 'MONTHS',
                durationValue: 3,
                redeemedAt: NOVEMBER,
            },
        },
        'a subscription cancelled for 1 December': {
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER },
        },
    })) {
        test(`${what}: is, field for field, the one the freeze writes for a booking that ended`, async (t) => {
            const contracts = [];
            for (const ends of [
                (tenant) => tenant.endsIt(),
                async (tenant) => {
                    const { bookings } = tenant.platform;
                    const [{ id }] = tenant.account.bookings;
                    await bookings.cancel(id, { canceledAt: CHANGE, canceledEffectiveAt: CHANGE });
                    await tenant.freeze.freezeOnPlanChange(
                        't1',
                        'STANDARD',
                        'MONTHLY',
                        CHANGE,
                        tenant.account.subscription.canceledEffectiveAt ?? null,
                    );
                },
            ]) {
                const tenant = await aTenantEnding(t, options);
                await ends(tenant);
                const { id: _id, ...contract } = structuredClone(await tenant.contractAt(CHANGE));
                contracts.push(contract);
                t.mock.timers.reset();
            }

            assert.deepEqual(contracts[0], contracts[1]);
        });
    }

    test('ends where the subscription does', async (t) => {
        const tenant = await aTenantEnding(t, {
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER },
        });

        await tenant.endsIt();

        assert.deepEqual((await tenant.contractAt(new Date())).effectiveUntil, DECEMBER);
        await assertEndedOnce(tenant, [56.5, 0, 0]);
    });

    const unpricedBesideStandard = (key) =>
        addOn(`bv-${key.toLowerCase()}`, key, [key.toUpperCase()], 15, {
            monthlyNet: null,
            pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '5.00', yearlyNet: null }],
        });

    test('is written for an add-on that can no longer be priced beside the plan, which ends', async (t) => {
        const LEGACY = unpricedBesideStandard('Legacy');
        const tenant = await aTenantChangingItsPlan(t, { unnamed: [LEGACY], alsoSold: [LEGACY] });
        tenant.at(CHANGE);
        const ending = endsAtOnceUnder(tenant, {
            featureKey: 'LEGACY',
            endsAddOn: true,
            from: CHANGE,
        });

        await ending.endsIt();

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, CHANGE);
        assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
    });

    test('is refused for another add-on without a price beside the plan, before it and as it ends, with nothing written', async (t) => {
        const UNPRICED = unpricedBesideStandard('Unpriced');
        const tenant = await aTenantEnding(t, {
            unnamed: [UNPRICED],
            alsoSold: [UNPRICED],
            heals: false,
        });
        const before = await tenant.stands();

        await assert.rejects(tenant.showsIt(), refusedWith('BUNDLE_NOT_PRICED_FOR_THIS_PLAN'));
        await assert.rejects(tenant.endsIt(), refusedWith('BUNDLE_NOT_PRICED_FOR_THIS_PLAN'));

        assert.deepEqual(await tenant.stands(), before);
    });

    test('is a first one where the subscription is under none', async (t) => {
        const tenant = await aTenantEnding(t, { heals: false, charged: false });
        contractsBegin(tenant, null);

        const { creditNet } = await tenant.endsIt();

        assert.equal(creditNet, 0, 'nothing was charged');
        assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
    });

    test('is none where the installation keeps none: the add-on ends alone', async (t) => {
        const tenant = await aTenantEnding(t, { keepsContracts: false, heals: false });
        const before = await linesAt(tenant, CHANGE);

        await tenant.endsIt();

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, CHANGE);
        assert.deepEqual(await linesAt(tenant), before);
    });

    test('is written without an account too, where nothing is credited', async (t) => {
        const tenant = await aTenantEnding(t, { keepsAnAccount: false, heals: false });

        const { creditNet } = await tenant.endsIt();

        assert.equal(creditNet, 0);
        assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
    });

    test('a store that cannot bring a declared end forward: refused, before it as well, and the add-on ends as declared', async (t) => {
        const tenant = await aTenantEnding(t, { bringsEndsForward: false });
        const [dms] = tenant.account.bookings;
        Object.assign(dms, { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER });
        const before = await tenant.stands();
        const isRefused = refusedWith('FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED');

        await assert.rejects(tenant.showsIt(), isRefused);
        await assert.rejects(tenant.endsIt(), isRefused);

        assert.deepEqual(await tenant.stands(), before);
    });
});

// @requirement SC-BUN-117 — An add-on ended at once and the contract without it are one
describe('an add-on ended at once in a trial', () => {
    const inATrial = (t, options = {}) =>
        aTenantEnding(t, { subscription: TRIAL, charged: false, ...options });

    test('with no contract: none is written, and nothing credited', async (t) => {
        const tenant = await inATrial(t);
        contractsBegin(tenant, null);

        const { creditNet } = await tenant.endsIt();

        assert.equal(creditNet, 0);
        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, CHANGE);
        assert.equal(tenant.account.contracts.byId.size, 0);
    });

    test('with one in force: its successor names the add-on no more, and its rights end at once', async (t) => {
        const tenant = await inATrial(t);
        const { entitlements } = tenant.platform;
        const holdsDms = async () => (await entitlements.computeLimits('t1')).features.has('DMS');
        assert.equal(await holdsDms(), true, 'premise');

        await tenant.endsIt();

        assert.deepEqual(await linesAt(tenant), [['STANDARD', 49]]);
        assert.equal(await holdsDms(), false);
        assert.deepEqual(creditedNet(tenant), []);
    });

    test('with one that begins with December: it names the add-on on no day', async (t) => {
        const tenant = await inATrial(t);
        contractsBegin(tenant, DECEMBER);

        await tenant.endsIt();

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, CHANGE);
        assert.equal(await linesAt(tenant), null, 'none before it');
        assert.deepEqual(await linesAt(tenant, DECEMBER), [['STANDARD', 49]]);
    });

    for (const place of ['record', 'end', 'contract', 'commit']) {
        test(`with one that begins with December, and a store that fails at the ${place}: refused, and nothing written`, async (t) => {
            const tenant = await inATrial(t);
            contractsBegin(tenant, DECEMBER);
            const before = await tenant.stands();
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);

            assert.deepEqual(await tenant.stands(), before);
            aMomentLater(tenant);
            await tenant.endsIt();
            assert.deepEqual(await linesAt(tenant, DECEMBER), [['STANDARD', 49]]);
        });
    }

    for (const [what, from, asks] of [
        ['no contract, asked whether one begins later', null, 'runningFrom'],
        ['no contract, asked whether one is in force', null, 'findActiveByTenantId'],
        ['no contract, asked for the subscriber', null, 'assertPartyFor'],
        ['one that begins with December, asked for it', DECEMBER, 'runningFrom'],
        ['one that begins with December, asked for the subscriber', DECEMBER, 'assertPartyFor'],
    ]) {
        test(`with ${what}, and a store that fails there: refused, before it as well, and nothing written`, async (t) => {
            const tenant = await inATrial(t);
            contractsBegin(tenant, from);
            const before = await tenant.stands();
            const asked = t.mock.method(tenant.contracts, asks, async () => {
                throw new Error('the store is down');
            });

            assert.deepEqual(await refusalOf(tenant.showsIt()), NOT_WRITTEN);
            const askedBefore = asked.mock.callCount();
            assert.deepEqual(await refusalOf(tenant.endsIt()), NOT_WRITTEN);

            assert.ok(askedBefore > 0 && asked.mock.callCount() > askedBefore, 'premise');
            assert.deepEqual(await tenant.stands(), before);
            asked.mock.restore();
            aMomentLater(tenant);
            await tenant.endsIt();
            assert.notEqual(tenant.account.bookings[0].canceledEffectiveAt, null);
        });
    }

    test('with one that begins with December, written again in another tab: refused as changed', async (t) => {
        const tenant = await inATrial(t);
        contractsBegin(tenant, DECEMBER);
        tenant.beforeTheLock(once(() => tenant.book(SIGNING)));

        assert.deepEqual(await refusalOf(tenant.endsIt()), LOOK_AGAIN);

        assert.equal(tenant.account.bookings[0].canceledEffectiveAt, null);
        aMomentLater(tenant);
        await tenant.endsIt();
        assert.deepEqual(await linesAt(tenant, DECEMBER), [
            ['STANDARD', 49],
            [SIGNING.bundleKey, 12],
        ]);
    });
});
