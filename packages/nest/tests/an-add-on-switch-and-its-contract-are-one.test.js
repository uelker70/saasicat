// A tenant paying STANDARD at 49 and the add-on DMS at 15 moves DMS to its next
// version on 16 November 2026, halfway through a month they paid: early, onto
// the replacement of a version retired from 1 February 2027, or because they
// took a newer version offered. What they pay goes by the contract the switch
// writes, so the booking's move and that contract stand together or not at all,
// whatever else happens beside them.
//
// | DMS from 15 to 20                                | November to February |
// | ------------------------------------------------ | -------------------- |
// | early, 5 held until 1 February; a billing run    | 64 / 64 / 64 / 69    |
// | the same, Signing at 12 booked in another tab    | 70 / 76 / 76 / 81    |
// | the same, Warehouse at 5 booked in another tab   | 66.50 / 69 / 69 / 74 |
// | a newer version taken; a billing run beside it   | 66.50 / 69 / 69 / 69 |
// | the same, Signing booked in another tab          | 72.50 / 81 / 81 / 81 |
// | the same, Warehouse booked in another tab        | 69 / 74 / 74 / 74    |
//
// Where another tab got in between, the switch is refused and made again.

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
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { BILLING_RUNS, aMomentLater } from './helpers/billing-runs-beside-a-change.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS, addOn, credits, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS, archive: ARCHIVE } = ADD_ONS;
const { archive2: ARCHIVE_WITHOUT_EXPORT } = LATER_VERSIONS;
const FEBRUARY = utc('2027-02-01');
const MARCH = utc('2027-03-01');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY];

/** Version `version` of DMS, at `price`, with `features` beside its own. */
const laterDms = (price, { version = 2, features = ['OCR'], ...extra } = {}) =>
    addOn(`bv-dms-${version}-at-${price}`, 'DMS', ['DMS', ...features], price, {
        bundleId: DMS.bundleId,
        version,
        ...extra,
    });
const DMS_AT_20 = laterDms(20);

/** How each way moves DMS, and what the months then cost. */
const WAYS = {
    'the early switch to a replacement': {
        prepare: (tenant, onto) => tenant.tellsOfTheAddOns(DMS, onto, FEBRUARY),
        take: (tenant, onto = DMS_AT_20) => tenant.movesEarly(DMS, onto),
        costs: [64, 64, 64, 69],
        withSigning: [70, 76, 76, 81],
        withWarehouse: [66.5, 69, 69, 74],
        costsAtTheSamePrice: [64, 64, 64, 64],
        untilMarch: [64, 64, 64, 69, 0],
    },
    'a newer version taken now': {
        prepare: () => {},
        take: (tenant, onto = DMS_AT_20, shown) => tenant.takes(DMS, onto, shown),
        costs: [66.5, 69, 69, 69],
        withSigning: [72.5, 81, 81, 81],
        withWarehouse: [69, 74, 74, 74],
        costsAtTheSamePrice: [64, 64, 64, 64],
        untilMarch: [66.5, 69, 69, 69, 0],
    },
};
const NOT_WRITTEN = { status: 503, code: 'BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN' };

/** That tenant on 16 November, about to move DMS by `way` onto `onto`. */
async function aTenantSwitching(t, way, { onto = DMS_AT_20, ...options } = {}) {
    const { alsoSold = [], ...rest } = options;
    const tenant = await aTenantChangingItsPlan(t, {
        addOns: [DMS],
        heals: true,
        ...rest,
        alsoSold: [onto, ...alsoSold],
    });
    WAYS[way].prepare(tenant, onto);
    tenant.at(CHANGE);
    return tenant;
}

const versionsBooked = ({ account }) => account.bookings.map((one) => one.bundleVersionId);
const once = (work) => (attempt) => (attempt === 1 ? work() : null);

/** What `promise` is refused with: its status, its code, and the offer it carries where it names one. */
async function refusalOf(promise) {
    try {
        await promise;
    } catch (error) {
        const { code, offer } = error.getResponse?.() ?? { code: String(error) };
        return {
            status: error.getStatus?.(),
            code,
            ...(offer !== undefined && { offer: offer?.class ?? null }),
        };
    }
    throw new assert.AssertionError({ message: 'it was not refused' });
}

/** The lines of the contract in force now, each as `[key, version, price]`. */
async function linesNow(tenant) {
    const { lineItems } = await tenant.contractAt(new Date());
    return lineItems.map((line) => [line.sourceKey, line.sourceVersionId, Number(line.priceNet)]);
}

for (const [way, { take, ...expected }] of Object.entries(WAYS)) {
    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}: what the months cost`, () => {
        for (const [what, runs] of Object.entries(BILLING_RUNS)) {
            test(what, async (t) => {
                const tenant = await aTenantSwitching(t, way);

                await runs(tenant, () => take(tenant));

                assert.deepEqual(versionsBooked(tenant), [DMS_AT_20.id]);
                assert.deepEqual(await tenant.chargedBy(MONTHS), expected.costs);
            });
        }

        for (const [another, costs] of [
            [SIGNING, expected.withSigning],
            [WAREHOUSE, expected.withWarehouse],
        ]) {
            test(`${another.label} booked in another tab: refused, and made when it is asked for again`, async (t) => {
                const tenant = await aTenantSwitching(t, way);
                tenant.beforeTheLock(once(() => tenant.book(another)));

                await assert.rejects(take(tenant), refusedWith('SUBSCRIPTION_CHANGED'));
                assert.deepEqual(versionsBooked(tenant), [DMS.id, another.id]);
                aMomentLater(tenant);
                await take(tenant);

                assert.deepEqual(versionsBooked(tenant), [DMS_AT_20.id, another.id]);
                assert.deepEqual(await tenant.chargedBy(MONTHS), costs);
            });
        }

        test('at the same price: no entry in the account but the months', async (t) => {
            const onto = laterDms(15);
            const tenant = await aTenantSwitching(t, way, { onto });
            const before = tenant.account.entries();

            await take(tenant, onto);

            assert.deepEqual(tenant.account.entries(), before);
            assert.deepEqual(await tenant.chargedBy(MONTHS), expected.costsAtTheSamePrice);
        });

        test('taken twice at once: made and charged once, the other refused', async (t) => {
            const tenant = await aTenantSwitching(t, way);
            const { id } = tenant.bookingOn(DMS);

            const answers = await Promise.allSettled([take(tenant), take(tenant)]);

            assert.deepEqual(answers.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
            const { reason } = answers.find(({ status }) => status === 'rejected');
            assert.equal(reason.getStatus(), 409);
            assert.equal(
                tenant.account.bookings.find((one) => one.id === id).bundleVersionId,
                DMS_AT_20.id,
            );
            assert.deepEqual(await tenant.chargedBy(MONTHS), expected.costs);
        });
    });

    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}: a store that fails`, () => {
        for (const place of ['change', 'contract', 'commit']) {
            test(`at the ${place}: refused with its code, nothing written, and made whole when it is asked for again`, async (t) => {
                const tenant = await aTenantSwitching(t, way);
                const before = await tenant.stands();
                tenant.failAt(place, new Error('the store is down'));

                assert.deepEqual(await refusalOf(take(tenant)), NOT_WRITTEN);

                assert.deepEqual(await tenant.stands(), before);
                aMomentLater(tenant);
                await take(tenant);
                assert.deepEqual(await tenant.chargedBy(MONTHS), expected.costs);
            });
        }
    });

    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}: what moved between its decision and its write`, () => {
        const MEANWHILE = {
            'the subscription cancelled for later': (tenant) =>
                Object.assign(tenant.account.subscription, {
                    canceledAt: CHANGE,
                    canceledEffectiveAt: MARCH,
                }),
            'the add-on cancelled for later': (tenant) =>
                Object.assign(tenant.bookingOn(DMS), {
                    canceledAt: CHANGE,
                    canceledEffectiveAt: MARCH,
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
            test(`${what}: refused as changed, and made when it is asked for again`, async (t) => {
                const tenant = await aTenantSwitching(t, way);
                tenant.beforeTheLock(once(() => happens(tenant)));

                await assert.rejects(take(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

                assert.deepEqual(versionsBooked(tenant), [DMS.id]);
                aMomentLater(tenant);
                await take(tenant);
                assert.deepEqual(versionsBooked(tenant), [DMS_AT_20.id]);
                const dms = (await linesNow(tenant)).find(([key]) => key === 'DMS');
                assert.deepEqual(dms, ['DMS', DMS_AT_20.id, 20]);
            });
        }

        test('the subscriber’s country, which decides the rate: refused as changed, then agreed at the new rate', async (t) => {
            const tenant = await aTenantSwitching(t, way, { taxAdapter: true });
            const { subscribers } = tenant.platform;
            tenant.beforeTheLock(
                once(async () => {
                    const { id } = await subscribers.findByTenantId('t1');
                    await subscribers.updateContact(id, { country: 'DE' }, 'admin@example.com');
                }),
            );

            await assert.rejects(take(tenant), refusedWith('SUBSCRIPTION_CHANGED'));
            assert.deepEqual(versionsBooked(tenant), [DMS.id]);
            aMomentLater(tenant);
            await take(tenant);

            assert.equal((await tenant.contractAt(new Date())).priceSnapshot.vatRate, 19);
        });
    });

    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}: the contract it writes`, () => {
        test('ends with a subscription cancelled for later', async (t) => {
            const tenant = await aTenantSwitching(t, way, {
                subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: MARCH },
            });

            await take(tenant);

            const { effectiveUntil } = await tenant.contractAt(new Date());
            assert.deepEqual(effectiveUntil, MARCH);
            assert.deepEqual(await tenant.chargedBy([...MONTHS, MARCH]), expected.untilMarch);
        });

        test('names each add-on at the price its version has beside the plan, whatever the installation’s own source says', async (t) => {
            const TRAIL = addOn('bv-trail', 'Trail', ['TRAIL'], 15, {
                pricingOverrides: [{ planId: 'STANDARD', monthlyNet: '12.00', yearlyNet: null }],
            });
            const tenant = await aTenantSwitching(t, way, {
                addOns: [DMS, TRAIL],
                alsoSold: [TRAIL],
                sourcePriceOf: ({ monthlyNet }) => Number(monthlyNet),
            });

            await take(tenant);

            const trail = (await linesNow(tenant)).find(([key]) => key === 'TRAIL');
            assert.deepEqual(trail, ['TRAIL', TRAIL.id, 12]);
            assert.deepEqual(
                await tenant.chargedBy(MONTHS),
                expected.costs.map((month) => month + 12),
            );
        });

        test('is refused for another add-on without a price beside the plan, with nothing written', async (t) => {
            const UNPRICED = addOn('bv-unpriced', 'Unpriced', ['UNPRICED'], 5, {
                monthlyNet: null,
                pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '5.00', yearlyNet: null }],
            });
            const tenant = await aTenantSwitching(t, way, {
                unnamed: [UNPRICED],
                heals: false,
                alsoSold: [UNPRICED],
            });
            const before = await tenant.stands();

            await assert.rejects(take(tenant), refusedWith('BUNDLE_NOT_PRICED_FOR_THIS_PLAN'));

            assert.deepEqual(await tenant.stands(), before);
        });

        test('is written without an account too', async (t) => {
            const tenant = await aTenantSwitching(t, way, { keepsAnAccount: false, heals: false });

            await take(tenant);

            const dms = (await linesNow(tenant)).find(([key]) => key === 'DMS');
            assert.deepEqual(dms, ['DMS', DMS_AT_20.id, 20]);
        });

        test('is none where the installation keeps none: the booking moves alone', async (t) => {
            const tenant = await aTenantSwitching(t, way, { keepsContracts: false });
            const before = await tenant.contractAt(CHANGE);

            await take(tenant);

            assert.deepEqual(versionsBooked(tenant), [DMS_AT_20.id]);
            assert.deepEqual(await tenant.contractAt(new Date()), before);
        });
    });
}

// @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
describe('the early switch to a replacement, on the date the version is retired', () => {
    test('leaves the run nothing to move, and February costs the replacement', async (t) => {
        const EARLY = 'the early switch to a replacement';
        const tenant = await aTenantSwitching(t, EARLY);
        await WAYS[EARLY].take(tenant);
        const { contracts } = await tenant.stands();
        tenant.at(FEBRUARY);

        const { moved, failed } = await tenant.runsTheMovesOfAddOns(FEBRUARY);

        assert.deepEqual([moved, failed], [0, 0]);
        assert.deepEqual((await tenant.stands()).contracts, contracts);
        assert.deepEqual(await tenant.chargedBy(MONTHS), WAYS[EARLY].costs);
    });
});

// @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
describe('the early switch to a replacement, once the plan changed or the add-on ended meanwhile', () => {
    const EARLY = 'the early switch to a replacement';
    const { take } = WAYS[EARLY];

    test('the plan changed in another tab: refused as changed, the contract of that plan standing', async (t) => {
        const tenant = await aTenantSwitching(t, EARLY);
        tenant.beforeTheLock(once(() => tenant.change('BUSINESS')));

        await assert.rejects(take(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(versionsBooked(tenant), [DMS.id]);
        assert.equal((await linesNow(tenant))[0][0], 'BUSINESS');
    });

    test('the add-on ended: refused as changed, then as having nothing to switch', async (t) => {
        const tenant = await aTenantSwitching(t, EARLY);
        const ended = { canceledAt: CHANGE, canceledEffectiveAt: CHANGE };
        tenant.beforeTheLock(once(() => Object.assign(tenant.bookingOn(DMS), ended)));

        await assert.rejects(take(tenant), refusedWith('SUBSCRIPTION_CHANGED'));
        await assert.rejects(take(tenant), refusedWith('RETIREMENT_SWITCH_NOT_PENDING'));

        assert.deepEqual(versionsBooked(tenant), [DMS.id]);
    });

    test('in a trial: refused, with nothing written', async (t) => {
        const tenant = await aTenantSwitching(t, EARLY, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });
        const before = await tenant.stands();

        await assert.rejects(take(tenant), refusedWith('RETIREMENT_SWITCH_IN_TRIAL'));

        assert.deepEqual(await tenant.stands(), before);
    });
});

// @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a newer version taken, where the offer is another by the time it is written', () => {
    const NEWER = 'a newer version taken now';
    const { take } = WAYS[NEWER];
    /** Version 3, offered; and the version between, which holds a feature version 3 does not. */
    const THIRD = laterDms(20, { version: 3 });
    const BETWEEN = laterDms(17, { version: 2, features: ['ARCHIVE'] });
    const ended = { canceledAt: CHANGE, canceledEffectiveAt: CHANGE };

    /** The booking on the version between by the time the switch takes the lock. */
    async function aBookingMovedMeanwhile(t) {
        const tenant = await aTenantSwitching(t, NEWER, { onto: THIRD, alsoSold: [BETWEEN] });
        tenant.beforeTheLock(
            once(() => Object.assign(tenant.bookingOn(DMS), { bundleVersionId: BETWEEN.id })),
        );
        return tenant;
    }

    test('the plan changed in another tab to one that includes the add-on: refused with no offer', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER);
        tenant.beforeTheLock(once(() => tenant.change('BUSINESS')));

        assert.deepEqual(await refusalOf(take(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });

        assert.deepEqual(versionsBooked(tenant), [DMS.id]);
    });

    test('ended by another add-on that includes it, booked in another tab: refused with no offer, the end, its credit and that contract standing', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER, { alsoSold: [ADD_ONS.premium] });
        tenant.beforeTheLock(once(() => tenant.book(ADD_ONS.premium)));

        assert.deepEqual(await refusalOf(take(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });

        assert.equal(tenant.account.bookings[0].bundleVersionId, DMS.id);
        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, CHANGE);
        assert.deepEqual(credits(tenant.account), [['booking-1', -7.5]], 'half of November');
        assert.deepEqual(
            // The third line of that contract is the credit of the end.
            (await linesNow(tenant)).slice(0, 2).map(([key]) => key),
            ['STANDARD', 'PREMIUM_ALLROUND'],
        );
    });

    test('the add-on ended: refused with no offer', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER);
        tenant.beforeTheLock(once(() => Object.assign(tenant.bookingOn(DMS), ended)));

        assert.deepEqual(await refusalOf(take(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });

        assert.deepEqual(versionsBooked(tenant), [DMS.id]);
    });

    test('the add-on ended a moment after the switch was asked for: refused with no offer too', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER);
        tenant.beforeTheLock(
            once(() => {
                aMomentLater(tenant);
                const at = new Date();
                Object.assign(tenant.bookingOn(DMS), { canceledAt: at, canceledEffectiveAt: at });
            }),
        );

        assert.equal((await refusalOf(take(tenant))).offer, null);
    });

    test('the add-on moved to the version shown: refused with what is offered now, which is nothing', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER);
        tenant.beforeTheLock(
            once(() => Object.assign(tenant.bookingOn(DMS), { bundleVersionId: DMS_AT_20.id })),
        );

        assert.deepEqual(await refusalOf(take(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
    });

    test('a version published meanwhile: refused with that one', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER);
        tenant.beforeTheLock(
            once(async () => {
                tenant.sells(THIRD);
                await tenant.book(SIGNING);
            }),
        );

        assert.deepEqual(await refusalOf(take(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: 'more-for-more',
        });
    });

    test('the kind shown, now one that takes something away: refused with the offer as it stands', async (t) => {
        const tenant = await aBookingMovedMeanwhile(t);

        assert.deepEqual(await refusalOf(take(tenant, THIRD, 'more-for-more')), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: 'takes-something-away',
        });

        assert.deepEqual(versionsBooked(tenant), [BETWEEN.id]);
    });

    test('no kind named: refused as changed, and asked again scheduled for the end of the period, never made at once', async (t) => {
        const tenant = await aBookingMovedMeanwhile(t);
        const { id } = tenant.bookingOn(DMS);
        const contract = await tenant.contractAt(CHANGE);

        assert.deepEqual(await refusalOf(take(tenant, THIRD)), {
            status: 409,
            code: 'SUBSCRIPTION_CHANGED',
        });
        const { immediate, takesEffectAt } = await tenant.takes(BETWEEN, THIRD);

        assert.deepEqual([immediate, takesEffectAt], [false, DECEMBER.toISOString()]);
        const booking = tenant.account.bookings.find((one) => one.id === id);
        assert.deepEqual(
            [booking.bundleVersionId, booking.pendingBundleVersionId],
            [BETWEEN.id, THIRD.id],
        );
        assert.deepEqual(await tenant.contractAt(new Date()), contract);
    });

    test('in a trial: the booking moves alone, with no contract and nothing charged', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
            heals: false,
        });
        const { contracts, account } = await tenant.stands();

        const { immediate } = await take(tenant);

        assert.equal(immediate, true);
        assert.deepEqual(versionsBooked(tenant), [DMS_AT_20.id]);
        const after = await tenant.stands();
        assert.deepEqual([after.contracts, after.account], [contracts, account]);
    });

    test('in a trial, with a store that fails: refused with its code, and the booking stays', async (t) => {
        const tenant = await aTenantSwitching(t, NEWER, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
            heals: false,
        });
        tenant.failAt('commit', new Error('the store is down'));

        assert.deepEqual(await refusalOf(take(tenant)), NOT_WRITTEN);

        assert.deepEqual(versionsBooked(tenant), [DMS.id]);
    });

    for (const [what, asks] of [
        ['whether a contract begins later', 'runningFrom'],
        ['for the subscriber', 'assertPartyFor'],
    ]) {
        test(`in a trial, with a store that fails when it is asked ${what}: refused with its code, and the booking stays`, async (t) => {
            const tenant = await aTenantSwitching(t, NEWER, {
                subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
                charged: false,
                heals: false,
            });
            const asked = t.mock.method(tenant.contracts, asks, async () => {
                throw new Error('the store is down');
            });

            assert.deepEqual(await refusalOf(take(tenant)), NOT_WRITTEN);

            assert.ok(asked.mock.callCount() > 0, 'premise');
            assert.deepEqual(versionsBooked(tenant), [DMS.id]);
        });
    }
});

// @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
describe('a newer version that takes something away, scheduled for the end of the period', () => {
    const scheduledFor = ({ account }) =>
        account.bookings.map((one) => [
            one.bundleVersionId,
            one.pendingBundleVersionId ?? null,
            one.pendingVersionEffectiveAt ?? null,
        ])[0];
    const NOTHING_SCHEDULED = [ARCHIVE.id, null, null];

    /** The tenant with Archive booked, whose next version does without the export. */
    async function aTenantScheduling(t, options = {}) {
        const tenant = await aTenantChangingItsPlan(t, {
            addOns: [ARCHIVE],
            heals: true,
            alsoSold: [ARCHIVE_WITHOUT_EXPORT],
            ...options,
        });
        tenant.at(CHANGE);
        return tenant;
    }
    const schedule = (tenant) => tenant.takes(ARCHIVE, ARCHIVE_WITHOUT_EXPORT);

    test('schedules it, and writes no contract and no charge', async (t) => {
        const tenant = await aTenantScheduling(t);
        const { contracts, account } = await tenant.stands();

        const { immediate } = await schedule(tenant);

        assert.equal(immediate, false);
        assert.deepEqual(scheduledFor(tenant), [ARCHIVE.id, ARCHIVE_WITHOUT_EXPORT.id, DECEMBER]);
        const after = await tenant.stands();
        assert.deepEqual([after.contracts, after.account], [contracts, account]);
    });

    test('is made by the run on that day, with its contract', async (t) => {
        const tenant = await aTenantScheduling(t);
        await schedule(tenant);
        tenant.at(DECEMBER);

        await tenant.runsTheSwitchesOfAddOns(DECEMBER);

        assert.deepEqual(scheduledFor(tenant), [ARCHIVE_WITHOUT_EXPORT.id, null, null]);
        assert.equal((await linesNow(tenant))[1][1], ARCHIVE_WITHOUT_EXPORT.id);
    });

    test('the add-on cancelled in another tab for that day: refused with no offer, nothing scheduled', async (t) => {
        const tenant = await aTenantScheduling(t);
        tenant.beforeTheLock(
            once(() =>
                Object.assign(tenant.bookingOn(ARCHIVE), {
                    canceledAt: CHANGE,
                    canceledEffectiveAt: DECEMBER,
                }),
            ),
        );

        assert.deepEqual(await refusalOf(schedule(tenant)), {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });

        assert.deepEqual(scheduledFor(tenant), NOTHING_SCHEDULED);
    });

    test('another add-on booked in another tab: refused as changed, and scheduled when it is asked for again', async (t) => {
        const tenant = await aTenantScheduling(t);
        tenant.beforeTheLock(once(() => tenant.book(SIGNING)));

        await assert.rejects(schedule(tenant), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.deepEqual(scheduledFor(tenant), NOTHING_SCHEDULED);
        aMomentLater(tenant);
        await schedule(tenant);

        assert.deepEqual(scheduledFor(tenant)[1], ARCHIVE_WITHOUT_EXPORT.id);
    });

    for (const place of ['change', 'commit']) {
        test(`a store that fails at the ${place}: refused with its code, nothing scheduled`, async (t) => {
            const tenant = await aTenantScheduling(t);
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await refusalOf(schedule(tenant)), NOT_WRITTEN);

            assert.deepEqual(scheduledFor(tenant), NOTHING_SCHEDULED);
        });
    }

    test('a store that fails when it is asked for the subscriber: refused with its code, nothing scheduled', async (t) => {
        const tenant = await aTenantScheduling(t);
        t.mock.method(tenant.contracts, 'assertPartyFor', async () => {
            throw new Error('the store is down');
        });

        assert.deepEqual(await refusalOf(schedule(tenant)), NOT_WRITTEN);

        assert.deepEqual(scheduledFor(tenant), NOTHING_SCHEDULED);
    });
});
