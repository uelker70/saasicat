// A tenant on STANDARD at 49 a month with an add-on activates STANDARD again on
// 20 December, at nine o'clock: an activation binds the version on sale, which
// is another one by then. The add-ons are weighed beside that version, as a
// change to another plan weighs them, and one it includes ends with it.
//
// The route, the preview, the account and the end of a booking are the
// platform's own; the stores are kept in memory. December has 31 days, and 12
// of them are left on the 20th: of DMS at 15 a month, 5.81.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, ON_SALE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { ADD_ONS, addOn, credits, ends, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const THE_FIRST_NIGHT = at('2026-12-01T03:00');
const THE_TWENTIETH = at('2026-12-20T09:00');
const THE_TWENTY_FIRST = at('2026-12-21T09:00');
const FEBRUARY = at('2027-02-01T00:00');

const { dms: DMS, dmsPlus: DMS_WITH_STORAGE } = ADD_ONS;
/** Each holds the other's SIGN; the plan holds DMS. The first is the dearer. */
const DMS_AND_SIGN = addOn('bv-dms-sign', 'DMS and Sign', ['DMS', 'SIGN'], 20);
const SIGN = addOn('bv-sign', 'Sign', ['SIGN'], 10);

/** 49 a month, without DMS: what the tenant is on unless named. */
const AT_49 = 'pv-standard';
/** 52 a month, with DMS. */
const AT_52_WITH_DMS = 'pv-standard-5';
/** 52 a month, without DMS. */
const AT_52_WITHOUT_DMS = 'pv-standard-3';

/**
 * That tenant on 20 December, `addOns` booked and December charged, with
 * STANDARD on sale at the version `sells`.
 */
async function aTenant(t, { addOns = [DMS], sells = AT_52_WITH_DMS, ...options } = {}) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        alsoSold: addOns,
        heals: true,
        onSale: { ...ON_SALE, STANDARD: sells },
        ...options,
    });
    tenant.at(THE_FIRST_NIGHT);
    await tenant.account.renew(new Date());
    tenant.at(THE_TWENTIETH);
    return tenant;
}

const bookingOf = (tenant, version) => tenant.bookingOn(version);
const endOf = (tenant, version) => bookingOf(tenant, version).canceledEffectiveAt;
const boundTo = (tenant) => tenant.account.subscription.planVersion.id;
const linesOf = async (tenant) =>
    (await tenant.contractAt(new Date())).lineItems.map(({ sourceKey, priceNet }) => [
        sourceKey,
        priceNet,
    ]);
/** What a month of `tenant` costs by the contract in force. */
const costsAMonth = async (tenant) =>
    (await linesOf(tenant)).reduce((sum, [, priceNet]) => sum + Number(priceNet), 0);

/** That nothing but the plan moved: every add-on runs, and nothing is credited or recorded. */
function assertNothingEnded(tenant) {
    assert.deepEqual(
        tenant.account.bookings.map((booking) => booking.canceledAt),
        tenant.account.bookings.map(() => null),
    );
    assert.deepEqual(ends(tenant.account), []);
    assert.deepEqual(credits(tenant.account), []);
}

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
describe('an activation of the plan a tenant is on, at a newer version', () => {
    test('that includes DMS ends it, credits 5.81, and a month costs 52 instead of 67', async (t) => {
        const tenant = await aTenant(t);
        const { id } = bookingOf(tenant, DMS);

        await tenant.activates('STANDARD');

        assert.equal(boundTo(tenant), AT_52_WITH_DMS);
        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
        assert.deepEqual(ends(tenant.account), [[id, THE_TWENTIETH.toISOString()]]);
        assert.deepEqual(credits(tenant.account), [[id, -5.81]]);
        assert.deepEqual(await linesOf(tenant), [
            ['STANDARD', 52],
            [`covered-add-on:${id}:${THE_TWENTIETH.toISOString()}`, 0],
        ]);
        // December: 49 and 15 charged before, 33.03 for the window the
        // activation opens less what is left of the 49, and 5.81 credited.
        const [december, january] = await tenant.chargedBy([DECEMBER, JANUARY, FEBRUARY]);
        assert.deepEqual([december, january], [91.22, 52]);
    });

    test('that does not include DMS leaves it running, and a month costs 67', async (t) => {
        const tenant = await aTenant(t, { sells: AT_52_WITHOUT_DMS });

        await tenant.activates('STANDARD');

        assert.equal(boundTo(tenant), AT_52_WITHOUT_DMS);
        assertNothingEnded(tenant);
        assert.equal(await costsAMonth(tenant), 67);
    });

    test('asks for it by the price, the quotas and the ends of the version it binds', async (t) => {
        const tenant = await aTenant(t);

        const { target, addOnsEnding, creditToAccountNet } = await tenant.ports.planPreview.preview(
            't1',
            'STANDARD',
            'MONTHLY',
            THE_TWENTIETH,
            { appliedAt: THE_TWENTIETH },
        );

        assert.equal(target.planVersionId, AT_52_WITH_DMS);
        assert.deepEqual(
            [target.plan.monthlyNet, target.plan.yearlyNet, target.plan.quotas],
            [52, 520, { users: 7 }],
        );
        assert.deepEqual(addOnsEnding, [
            {
                subscriptionBundleId: bookingOf(tenant, DMS).id,
                bundleName: 'DMS',
                coveredBy: 'Standard',
                endsAt: THE_TWENTIETH,
                creditNet: 5.81,
            },
        ]);
        assert.equal(creditToAccountNet, 5.81);
    });

    test('ends the dearer of two it includes only with each other, and the other stays', async (t) => {
        const tenant = await aTenant(t, { addOns: [DMS_AND_SIGN, SIGN] });

        await tenant.activates('STANDARD');

        assert.deepEqual(endOf(tenant, DMS_AND_SIGN), THE_TWENTIETH);
        assert.equal(endOf(tenant, SIGN), null);
        // 20 × 12/31.
        assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, DMS_AND_SIGN).id, -7.74]]);
        assert.equal(await costsAMonth(tenant), 62);
    });

    test('leaves an add-on with a quota running, though it includes its features', async (t) => {
        const tenant = await aTenant(t, { addOns: [DMS_WITH_STORAGE] });

        await tenant.activates('STANDARD');

        assert.equal(boundTo(tenant), AT_52_WITH_DMS);
        assertNothingEnded(tenant);
    });

    for (const [what, bringsForward, endsOn, credited] of [
        ['now where the store brings its end forward', true, THE_TWENTIETH, [-5.81]],
        ['on its own day where the store does not', false, JANUARY, []],
    ]) {
        test(`ends DMS, cancelled for 1 January, ${what}`, async (t) => {
            const tenant = await aTenant(t);
            await tenant.endsAddOn(DMS);
            if (!bringsForward) delete tenant.platform.bookings.endNow;

            await tenant.activates('STANDARD');

            const dms = bookingOf(tenant, DMS);
            assert.deepEqual(dms.canceledEffectiveAt, endsOn);
            assert.deepEqual(
                credits(tenant.account),
                credited.map((net) => [dms.id, net]),
            );
        });
    }

    for (const [from, to, months] of [
        ['MONTHLY', 'YEARLY', 520],
        ['YEARLY', 'YEARLY', 520],
        ['YEARLY', 'MONTHLY', 52],
    ]) {
        test(`credits the month of DMS alike from ${from} to ${to}`, async (t) => {
            const tenant = await aTenant(t, { cycle: from });

            await tenant.activates('STANDARD', to);

            assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
            assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, DMS).id, -5.81]]);
            assert.equal(await costsAMonth(tenant), months);
        });
    }

    test('ends DMS in a trial, where nothing was charged and nothing is credited or recorded', async (t) => {
        const tenant = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
            charged: false,
        });

        await tenant.activates('STANDARD');

        assert.equal(tenant.account.subscription.status, 'TRIAL');
        assert.equal(boundTo(tenant), AT_52_WITH_DMS);
        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(tenant.account.ledger.rows, []);
    });

    test('ends DMS and credits nothing where the installation keeps no account', async (t) => {
        const tenant = await aTenant(t, { keepsAnAccount: false });

        await tenant.activates('STANDARD');

        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
        assert.deepEqual(await linesOf(tenant).then(([plan]) => plan), ['STANDARD', 52]);
    });

    test('ends DMS once where it is asked for again a day later', async (t) => {
        const tenant = await aTenant(t);

        await tenant.activates('STANDARD');
        tenant.at(THE_TWENTY_FIRST);
        await tenant.activates('STANDARD');

        const { id } = bookingOf(tenant, DMS);
        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
        assert.deepEqual(ends(tenant.account), [[id, THE_TWENTIETH.toISOString()]]);
        assert.deepEqual(credits(tenant.account), [[id, -5.81]]);
        assert.equal(await costsAMonth(tenant), 52);
    });
});

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
describe('an activation at the version the tenant is on already, which includes DMS', () => {
    const onIt = { planVersionId: AT_52_WITH_DMS };

    test('ends nothing, and a month goes on costing 67', async (t) => {
        const tenant = await aTenant(t, onIt);

        await tenant.activates('STANDARD');

        assert.equal(boundTo(tenant), AT_52_WITH_DMS);
        assertNothingEnded(tenant);
        assert.equal(await costsAMonth(tenant), 67);
    });

    for (const [what, change, endsDms] of [
        ['to ECO', { plan: 'ECO', names: 'pv-eco' }, true],
        ['to another version of the plan', { plan: 'STANDARD', names: AT_52_WITHOUT_DMS }, true],
        ['of the rhythm alone', { plan: 'STANDARD', names: null, cycle: 'YEARLY' }, false],
    ]) {
        test(`${endsDms ? 'ends DMS' : 'ends nothing'} where it takes a change ${what} off`, async (t) => {
            const tenant = await aTenant(t, onIt);
            tenant.schedule({ ...change, at: JANUARY });

            await tenant.activates('STANDARD');

            assert.equal(tenant.account.subscription.pendingPlan, null);
            assert.equal(boundTo(tenant), AT_52_WITH_DMS);
            if (!endsDms) return assertNothingEnded(tenant);
            assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
            assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, DMS).id, -5.81]]);
        });
    }
});

// The store binds what is on sale as it writes, which may be another version
// than the one the add-ons were weighed beside.
// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
describe('a version put on sale while an activation is decided', () => {
    const TRIAL = {
        subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
        charged: false,
    };
    for (const [what, sells, sellsThen, months] of [
        ['without DMS, in place of one with it', AT_52_WITH_DMS, AT_52_WITHOUT_DMS, 67],
        ['with DMS, in place of one without it', AT_52_WITHOUT_DMS, AT_52_WITH_DMS, 52],
    ]) {
        for (const [when, options] of [
            ['', {}],
            [', in a trial', TRIAL],
        ]) {
            test(`${what}${when}: refused as changed, nothing written, and made at the next click`, async (t) => {
                const onSale = { ...ON_SALE, STANDARD: sells };
                const tenant = await aTenant(t, { onSale, ...options });
                const before = await tenant.stands();
                tenant.beforeTheLock(() => (onSale.STANDARD = sellsThen));

                await assert.rejects(
                    tenant.activates('STANDARD'),
                    refusedWith('SUBSCRIPTION_CHANGED'),
                );
                assert.deepEqual(await tenant.stands(), before);
                assert.equal(boundTo(tenant), AT_49);

                tenant.at(THE_TWENTY_FIRST);
                await tenant.activates('STANDARD');
                assert.equal(boundTo(tenant), sellsThen);
                assert.deepEqual(endOf(tenant, DMS), months === 52 ? THE_TWENTY_FIRST : null);
                if (!options.subscription) assert.equal(await costsAMonth(tenant), months);
            });
        }
    }

    test('is no matter to a store that binds no version', async (t) => {
        const onSale = { ...ON_SALE, STANDARD: AT_52_WITH_DMS };
        const tenant = await aTenant(t, { onSale, binds: () => AT_49 });
        tenant.ports.writes.bindsPlanVersion = false;

        await tenant.activates('STANDARD');

        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
    });
});

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
// @requirement SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails
describe('the contract of an activation that ends DMS', () => {
    test('refused before anything is written: DMS runs on beside the old version', async (t) => {
        const tenant = await aTenant(t);
        tenant.platform.subscribers.findByTenantId = async () => null;
        const before = await tenant.stands();

        await assert.rejects(tenant.activates('STANDARD'), refusedWith('SUBSCRIBER_REQUIRED'));

        assert.deepEqual(await tenant.stands(), before);
        assert.equal(boundTo(tenant), AT_49);
    });

    test('not written by the store: the activation stands, DMS has ended, and the account credits it with the contract it writes', async (t) => {
        const tenant = await aTenant(t);
        const { contracts } = tenant.account;
        const create = contracts.create;
        const fails = t.mock.fn(async () => {
            contracts.create = create;
            throw new Error('the store is down');
        });
        contracts.create = fails;

        await tenant.activates('STANDARD');

        assert.equal(fails.mock.callCount(), 1);
        assert.equal(boundTo(tenant), AT_52_WITH_DMS);
        assert.deepEqual(endOf(tenant, DMS), THE_TWENTIETH);
        assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, DMS).id, -5.81]]);
        assert.equal(await costsAMonth(tenant), 52);
    });
});
