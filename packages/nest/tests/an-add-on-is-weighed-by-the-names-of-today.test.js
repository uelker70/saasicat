// A plan version and an add-on name a feature by the key it had when they were
// written. Whether the plan already holds what an add-on brings is asked by the
// names features go by today: a plan that names document management `OLD` and
// an add-on that names it `NEW` hold the same feature, whichever of the two is
// the older. The booking and the plan change ask it alike, so what one ends the
// other does not sell.
//
// Every case runs on a tenant paid for November 2026 (thirty days), acting on
// the 16th with 15 days left. An add-on at 15 a month costs, and credits, 7.50.
// No feature needs another one here: the names are not read from the needs.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { CHANGE, DECEMBER, NOVEMBER, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import {
    RENAMING,
    addOnHints,
    credits,
    endingIn,
    ends,
    refusedWith,
} from './helpers/covered-add-ons.js';
import { utc } from './helpers/charge-journal.js';
import { namesWhere } from './helpers/features-of-the-code.js';

const plan = (id, name, monthlyNet, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas: {},
    features,
});
const PLANS = {
    STANDARD: plan('STANDARD', 'Standard', 49, []),
    BUSINESS: plan('BUSINESS', 'Business', 99, ['OLD']),
    BUSINESS_TODAY: plan('BUSINESS_TODAY', 'Business today', 99, ['NEW']),
    // Dearer, and without document management under either name.
    TEAM: plan('TEAM', 'Team', 99, ['Z']),
};
const RENAMED = namesWhere({ NEW: 'OLD' });
const SPLIT_IN_PART = namesWhere({ A: 'OLD', B: 'OLD' }, ['B']);

/** `aTenant` with the plans above, where `NEW` replaced `OLD`. */
const tenantOn = (t, options = {}) =>
    aTenant(t, { plans: PLANS, names: RENAMED, addOns: [], ...options });

const COVERED = 'BUNDLE_ALREADY_COVERED';
const codes = (issues) => issues.map(({ code }) => code);

/** That the add-on `version` is neither quoted nor sold to `tenant`, whose bookings stay as they are. */
async function assertNotSold(tenant, version, coveredBy) {
    const before = tenant.account.bookings.length;

    const quoted = await tenant.previewBooking(version);
    const refusal = quoted.blockers.find(({ code }) => code === COVERED);
    assert.equal(refusal?.params.coveredBy, coveredBy);
    const shown = await tenant.inTheStore(version);
    assert.equal(shown[version.id].standing.state, 'covered');
    await assert.rejects(tenant.book(version), refusedWith(COVERED));

    assert.equal(tenant.account.bookings.length, before, 'it was booked');
}

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('an add-on the plan or another add-on holds under another name is not sold', () => {
    test('the plan names the feature by its old key, the add-on by the new one', async (t) => {
        await assertNotSold(await tenantOn(t, { on: 'BUSINESS' }), RENAMING.new, 'Business');
    });

    test('the plan names it by the new key, the add-on by the old one', async (t) => {
        await assertNotSold(
            await tenantOn(t, { on: 'BUSINESS_TODAY' }),
            RENAMING.old,
            'Business today',
        );
    });

    test('another add-on running names it by the old key, and is named', async (t) => {
        await assertNotSold(
            await tenantOn(t, { addOns: [RENAMING.old] }),
            RENAMING.new,
            'DMS classic',
        );
    });

    test('an add-on that brings more is sold for 7.50, and the hint names what is held twice by its name of today', async (t) => {
        const tenant = await tenantOn(t, { on: 'BUSINESS' });

        const quoted = await tenant.previewBooking(RENAMING.newAndMore);
        assert.deepEqual(quoted.blockers, []);
        assert.equal(quoted.proration.prorataDeltaNet, 7.5);
        assert.deepEqual(codes(quoted.warnings), ['REDUNDANT_FEATURES']);
        assert.deepEqual(
            quoted.redundantFeatures.map(({ featureKey }) => featureKey),
            ['NEW'],
        );
        await tenant.book(RENAMING.newAndMore);

        assert.equal(tenant.account.bookings.length, 1);
    });

    test('of a feature split in two, the part that has code is held, and the one planned only is sold as before', async (t) => {
        const tenant = await tenantOn(t, { on: 'BUSINESS', names: SPLIT_IN_PART });

        await assertNotSold(tenant, RENAMING.partA, 'Business');
        const quoted = await tenant.previewBooking(RENAMING.partB);

        assert.deepEqual(quoted.blockers, []);
        assert.equal(quoted.proration.prorataDeltaNet, 7.5);
    });

    test('a cancellation of it is not undone beside the plan that holds it', async (t) => {
        const tenant = await tenantOn(t, { on: 'BUSINESS', addOns: [RENAMING.new] });
        const [booking] = tenant.account.bookings;
        const cancelled = { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER };
        Object.assign(booking, cancelled);

        await assert.rejects(tenant.undoCancellation(booking), refusedWith(COVERED));

        assert.equal(booking.canceledEffectiveAt, DECEMBER);
    });

    test('where nothing was replaced, two keys are two features: it is sold for 7.50', async (t) => {
        const tenant = await tenantOn(t, { on: 'BUSINESS', names: namesWhere() });

        const quoted = await tenant.previewBooking(RENAMING.new);
        assert.deepEqual([quoted.blockers, quoted.warnings], [[], []]);
        assert.equal(quoted.proration.prorataDeltaNet, 7.5);
        await tenant.book(RENAMING.new);

        assert.equal(tenant.account.bookings.length, 1);
    });
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
// @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
describe('a plan change ends the add-on its plan holds under another name', () => {
    test('made now: 25.00 for the plan, 7.50 credited, 17.50 left to pay, and nothing said to be new', async (t) => {
        const tenant = await tenantOn(t, { addOns: [RENAMING.new] });

        const quoted = await tenant.preview('BUSINESS');

        assert.equal(quoted.proration.prorataDeltaNet, 25);
        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 7.5]]);
        assert.equal(quoted.dueNet, 17.5);
        assert.deepEqual([quoted.featuresGained, quoted.featuresLost], [[], []]);
        assert.ok(!codes(quoted.warnings).includes('FEATURE_LOST'));
    });

    test('once made, the add-on has ended and is credited, the contract keeps the names it was concluded under, and it is not sold again', async (t) => {
        const tenant = await tenantOn(t, { addOns: [RENAMING.new] });
        const { account } = tenant;
        const [dms] = account.bookings;
        const before = await account.contracts.findActiveByTenantId('t1', NOVEMBER);

        await tenant.change('BUSINESS');

        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        assert.deepEqual(credits(account), [[dms.id, -7.5]]);
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        const planLine = contract.lineItems.find(({ kind }) => kind === 'plan');
        assert.deepEqual([planLine.sourceKey, planLine.featuresSnapshot], ['BUSINESS', ['OLD']]);
        assert.deepEqual(before.lineItems.find(({ kind }) => kind === 'bundle').featuresSnapshot, [
            'NEW',
        ]);
        await assertNotSold(tenant, RENAMING.new, 'Business');
    });

    test('scheduled for the end of the term: the add-on is named as ending, nothing is credited, and the run ends it on the day', async (t) => {
        const tenant = await tenantOn(t, { on: 'TEAM', addOns: [RENAMING.new] });
        const [dms] = tenant.account.bookings;

        const quoted = await tenant.preview('BUSINESS');
        assert.equal(quoted.isImmediate, false, 'premise: it waits for the end of the term');
        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);

        tenant.schedule('BUSINESS');
        await tenant.run();

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), DECEMBER.getTime());
    });

    test('an add-on switching to a version that renames the feature keeps it, and the add-on it holds ends: 7.50 credited', async (t) => {
        const tenant = await tenantOn(t, { addOns: [RENAMING.archive1, RENAMING.new] });
        const [archive, dms] = tenant.account.bookings;
        Object.assign(archive, {
            pendingBundleVersionId: RENAMING.archive2.id,
            pendingVersionEffectiveAt: DECEMBER,
        });

        const quoted = await tenant.preview('TEAM');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Archive', 7.5]]);
        assert.equal(quoted.addOnsEnding[0].subscriptionBundleId, dms.id);
        assert.equal(quoted.dueNet, 17.5);
    });

    test('from a plan that names the feature by its old key to one that names it by the new one, nothing is lost and nothing gained', async (t) => {
        const tenant = await tenantOn(t, { on: 'BUSINESS' });

        const quoted = await tenant.preview('BUSINESS_TODAY');

        assert.deepEqual([quoted.featuresLost, quoted.featuresGained], [[], []]);
        assert.ok(!codes(quoted.warnings).includes('FEATURE_LOST'));
    });

    test('where nothing was replaced, the change ends nothing and brings the feature as new: 25.00', async (t) => {
        const tenant = await tenantOn(t, { addOns: [RENAMING.new], names: namesWhere() });

        const quoted = await tenant.preview('BUSINESS');

        assert.deepEqual([endingIn(quoted), addOnHints(quoted)], [[], []]);
        assert.equal(quoted.dueNet, 25);
        assert.deepEqual(quoted.featuresGained, ['OLD']);
    });
});
