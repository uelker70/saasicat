// The move and the early switch of a retirement, the switch of an add-on to a
// newer version, and the end of an add-on that something else holds by then:
// each ends in a contract. Composed before anything of it is written, and
// written on its transaction, it is the contract the freeze writes once the
// change is made — the marks the account waits for, the price held, what the
// discounts take off and what was agreed, field for field.
//
// Each case names the lines, the total and the marks besides, written out, so
// that both being wrong in the same way is seen as well. A month since
// 1 November 2026 at 49 is paid; a run comes on 6 December for 1 December.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    STORAGE_2,
    WAREHOUSE,
    aTenantAboutToChange,
} from './helpers/a-change-composed-ahead.js';
import { codeFor } from './helpers/a-contract-written-again.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn } from './helpers/covered-add-ons.js';

const { dms: DMS, storage: STORAGE } = ADD_ONS;
const RUN = new Date('2026-12-06T00:15:00.000Z');
const FEBRUARY = utc('2027-02-01');
const RETIREMENT = 'ret-1';
const HOLD = `retirement-hold:${RETIREMENT}`;
const CODE = 'CODE';
const A_CODE_RUNS = { lines: [codeFor(7, 'MONTHS', 6)] };
/** A plan by the year since the day of the change, its add-on paid to 1 December. */
const YEAR_FROM_THE_CHANGE = {
    currentPeriodStart: CHANGE,
    currentPeriodEnd: utc('2027-11-16'),
    billingAnchorDay: 16,
};
const NEW_CODE = {
    code: 'WELCOME',
    valueType: 'ABSOLUTE',
    value: 10,
    durationType: 'MONTHS',
    durationValue: 3,
    redeemedAt: utc('2026-11-12'),
};

const heldUntilFebruary = (amountNet) => ({
    amountNet,
    until: FEBRUARY,
    lastDay: '2027-01-31',
});
const ended = (booking, at) => `covered-add-on:booking-${booking}:${at.toISOString()}`;
const cancelled = (version, on) => (account) =>
    Object.assign(
        account.bookings.find((one) => one.bundleVersionId === version.id),
        { canceledAt: utc('2026-11-10'), canceledEffectiveAt: on },
    );

/** On the plan and the version bound, changing nothing by itself. */
const NOTHING = {
    plan: 'STANDARD',
    names: null,
    binds: 'pv-standard',
    cycle: 'MONTHLY',
    endsAt: null,
    ends: [],
};
const NOW = { ...NOTHING, effectiveFrom: CHANGE };
const BY_THE_RUN = {
    ...NOTHING,
    effectiveFrom: RUN,
    endsAddOnsAt: DECEMBER,
    isMadeByARun: true,
};
const ONTO_BUSINESS = { plan: 'BUSINESS', names: 'pv-business', binds: 'pv-business' };

const FROM_STORAGE = { subscriptionBundleId: 'booking-1', to: STORAGE_2.id };
const STORAGE_RETIRED = {
    retirementId: RETIREMENT,
    addOn: { bundleVersionId: STORAGE_2.id, subscriptionBundleId: 'booking-1' },
};
const storageSwitched = (effectiveAt) => ({
    addOnSwitch: {
        subscriptionBundleId: 'booking-1',
        fromBundleVersionId: STORAGE.id,
        bundleVersionId: STORAGE_2.id,
        effectiveAt,
    },
});
const switchMark = (effectiveAt) => ({
    addOnSwitch: {
        subscriptionBundleId: 'booking-1',
        fromBundleVersionId: STORAGE.id,
        effectiveAt: effectiveAt.toISOString(),
    },
});
/** What the subscriber agreed to as they scheduled the switch, on 10 November. */
const AS_SCHEDULED = {
    termsVersion: '2026-10',
    cancellationNoticeDays: 21,
    agreedAt: utc('2026-11-10'),
};

const EARLY_PLAN_SWITCH = {
    ...NOW,
    ...ONTO_BUSINESS,
    terms: { retirementId: RETIREMENT, kind: 'switch', priceHold: heldUntilFebruary(50) },
};
const PLAN_MOVE = {
    ...BY_THE_RUN,
    ...ONTO_BUSINESS,
    terms: { retirementId: RETIREMENT, kind: 'move' },
    agreed: 'kept',
};
const EARLY_ADD_ON_SWITCH = {
    ...NOW,
    moves: FROM_STORAGE,
    terms: { ...STORAGE_RETIRED, kind: 'switch', priceHold: heldUntilFebruary(3) },
};
const ADD_ON_MOVE = {
    ...BY_THE_RUN,
    moves: FROM_STORAGE,
    terms: { ...STORAGE_RETIRED, kind: 'move' },
    agreed: 'kept',
};
const NEWER_VERSION = { ...NOW, moves: FROM_STORAGE, terms: storageSwitched(CHANGE) };
const NEWER_VERSION_AT_ITS_DATE = {
    ...BY_THE_RUN,
    moves: FROM_STORAGE,
    terms: storageSwitched(DECEMBER),
    agreed: AS_SCHEDULED,
};

/**
 * `[what, the tenant, the change, the add-ons it ends, the total, the lines by
 * key and price, the marks by line, and what the contract says besides]`.
 */
const CASES = [
    [
        'the early switch of a plan retirement, its price held, that ends an add-on',
        { addOns: [DMS, WAREHOUSE] },
        EARLY_PLAN_SWITCH,
        [DMS],
        52,
        { BUSINESS: 99, WAREHOUSE: 3, [HOLD]: -50, [ended(1, CHANGE)]: 0 },
        { BUSINESS: { retirementId: RETIREMENT } },
    ],
    [
        'the same beside a code that runs',
        A_CODE_RUNS,
        EARLY_PLAN_SWITCH,
        [],
        42,
        { BUSINESS: 99, [CODE]: -7, [HOLD]: -50 },
        { BUSINESS: { retirementId: RETIREMENT } },
    ],
    [
        'the same of a subscription cancelled for 1 January',
        { subscription: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: JANUARY } },
        { ...EARLY_PLAN_SWITCH, endsAt: JANUARY },
        [],
        49,
        { BUSINESS: 99, [HOLD]: -50 },
        { BUSINESS: { retirementId: RETIREMENT } },
        { until: JANUARY },
    ],
    [
        'the move of a plan retirement, five days late, that ends an add-on at its date',
        { addOns: [DMS, WAREHOUSE] },
        PLAN_MOVE,
        [DMS],
        102,
        { BUSINESS: 99, WAREHOUSE: 3, [ended(1, DECEMBER)]: 0 },
        { BUSINESS: { retirementId: RETIREMENT } },
        { noticeDays: 14 },
    ],
    [
        'the same beside a code that runs',
        A_CODE_RUNS,
        PLAN_MOVE,
        [],
        92,
        { BUSINESS: 99, [CODE]: -7 },
        { BUSINESS: { retirementId: RETIREMENT } },
        { noticeDays: 14 },
    ],
    [
        'the early switch of an add-on retirement, its price held',
        { addOns: [STORAGE, WAREHOUSE] },
        EARLY_ADD_ON_SWITCH,
        [],
        59,
        { STANDARD: 49, STORAGE: 8, WAREHOUSE: 5, [HOLD]: -3 },
        { STORAGE: { retirementId: RETIREMENT } },
    ],
    [
        'the same where the new version costs no more',
        { addOns: [STORAGE] },
        { ...EARLY_ADD_ON_SWITCH, terms: { ...STORAGE_RETIRED, kind: 'switch', priceHold: null } },
        [],
        57,
        { STANDARD: 49, STORAGE: 8 },
        { STORAGE: { retirementId: RETIREMENT } },
    ],
    [
        // The year the contract is counted for opens on 1 November 2027, after the date.
        'the same beside a plan by the year that is paid',
        { addOns: [STORAGE], cycle: 'YEARLY' },
        { ...EARLY_ADD_ON_SWITCH, cycle: 'YEARLY' },
        [],
        490 + 12 * 8,
        { STANDARD: 490, STORAGE: 8, [HOLD]: 0 },
        { STORAGE: { retirementId: RETIREMENT } },
    ],
    [
        'the same beside a year that opened that day: held in the first three of its months',
        { addOns: [STORAGE], cycle: 'YEARLY', subscription: YEAR_FROM_THE_CHANGE },
        { ...EARLY_ADD_ON_SWITCH, cycle: 'YEARLY' },
        [],
        490 + 12 * 8 - 3 * 3,
        { STANDARD: 490, STORAGE: 8, [HOLD]: -3 },
        { STORAGE: { retirementId: RETIREMENT } },
    ],
    [
        // The add-on is paid to 1 December: read on the version it leaves, it
        // would open with the plan, before the date, and 3 would come off.
        'the same with a date before the next period of the add-on, the plan’s having opened that day',
        { addOns: [STORAGE], cycle: 'YEARLY', subscription: YEAR_FROM_THE_CHANGE },
        {
            ...EARLY_ADD_ON_SWITCH,
            cycle: 'YEARLY',
            terms: {
                ...STORAGE_RETIRED,
                kind: 'switch',
                priceHold: { amountNet: 3, until: DECEMBER, lastDay: '2026-11-30' },
            },
        },
        [],
        490 + 12 * 8,
        { STANDARD: 490, STORAGE: 8, [HOLD]: 0 },
        { STORAGE: { retirementId: RETIREMENT } },
    ],
    [
        'the move of an add-on retirement, five days late',
        { addOns: [STORAGE] },
        ADD_ON_MOVE,
        [],
        57,
        { STANDARD: 49, STORAGE: 8 },
        { STORAGE: { retirementId: RETIREMENT } },
        { noticeDays: 14 },
    ],
    [
        'the same of a booking cancelled for 1 January',
        { addOns: [STORAGE], prepare: cancelled(STORAGE, JANUARY) },
        ADD_ON_MOVE,
        [],
        57,
        { STANDARD: 49, STORAGE: 8 },
        { STORAGE: { retirementId: RETIREMENT } },
        { leftOut: [STORAGE_2.id], noticeDays: 14 },
    ],
    [
        'a newer version of an add-on taken at once',
        { addOns: [STORAGE] },
        NEWER_VERSION,
        [],
        57,
        { STANDARD: 49, STORAGE: 8 },
        { STORAGE: switchMark(CHANGE) },
    ],
    [
        'the same with a code no contract records yet',
        { addOns: [STORAGE], redeemed: NEW_CODE },
        NEWER_VERSION,
        [],
        48.6,
        // 10 with the tax in it.
        { STANDARD: 49, STORAGE: 8, WELCOME: -8.4 },
        { STORAGE: switchMark(CHANGE) },
    ],
    [
        'a newer version taken for the end of the term, five days late, after another add-on ended',
        {
            addOns: [STORAGE, WAREHOUSE],
            prepare: cancelled(WAREHOUSE, utc('2026-12-05')),
        },
        NEWER_VERSION_AT_ITS_DATE,
        [],
        57,
        { STANDARD: 49, STORAGE: 8 },
        { STORAGE: switchMark(DECEMBER) },
        { noticeDays: 21 },
    ],
    [
        'the end of an add-on at its date, five days late',
        { addOns: [DMS, WAREHOUSE] },
        BY_THE_RUN,
        [DMS],
        54,
        { STANDARD: 49, WAREHOUSE: 5, [ended(1, DECEMBER)]: 0 },
        {},
    ],
];

const pricesOf = ({ lineItems }) =>
    Object.fromEntries(lineItems.map((item) => [item.sourceKey, Number(item.priceNet)]));
/** The marks of the plan and the add-ons that carry one. */
const marksOf = ({ lineItems }) =>
    Object.fromEntries(
        lineItems
            .filter((item) => item.kind !== 'discount' && item.metadata)
            .map((item) => [item.sourceKey, item.metadata]),
    );

/** `change` of `tenant` at its moment, with the bookings it ends. */
function askedOf(tenant, change, ends) {
    tenant.at(change.effectiveFrom);
    return { ...change, ends: tenant.ending(ends, 'Business') };
}

describe('the contract written with a change is the one the freeze writes after it', () => {
    for (const [what, given, change, ends, total, lines, marks, besides = {}] of CASES) {
        test(what, async (t) => {
            const with_ = await aTenantAboutToChange(t, given);
            const contract = await with_.madeWithItsContract(askedOf(with_, change, ends));

            t.mock.timers.reset();
            const after = await aTenantAboutToChange(t, given);
            assert.deepEqual(
                contract,
                await after.madeBeforeItsContract(askedOf(after, change, ends)),
            );

            assert.deepEqual(pricesOf(contract), lines);
            assert.equal(Number(contract.priceSnapshot.totalNet), total);
            assert.deepEqual(marksOf(contract), marks);
            assert.equal(contract.originalPlanVersionId, change.binds);
            assert.deepEqual(contract.effectiveFrom, change.effectiveFrom);
            assert.deepEqual(contract.effectiveUntil, besides.until ?? null);
            assert.equal(contract.cancellationNoticeDays, besides.noticeDays ?? 0);
            assert.deepEqual(
                contract.entitlementSnapshot.leftOutBundleVersionIds ?? [],
                besides.leftOut ?? [],
            );
        });
    }
});

describe('what a change nobody asked for keeps', () => {
    test('the terms, the notice and the moment the subscriber agreed to', async (t) => {
        const tenant = await aTenantAboutToChange(t, { addOns: [DMS], noticeDays: 30 });
        const agreed = await tenant.account.contracts.findActiveByTenantId('t1', CHANGE);

        const contract = await tenant.madeWithItsContract(
            askedOf(tenant, { ...BY_THE_RUN, agreed: 'kept' }, [DMS]),
        );

        assert.notEqual(contract.id, agreed.id);
        assert.deepEqual(
            [contract.cancellationNoticeDays, contract.termsVersion, contract.agreedAt],
            [30, agreed.termsVersion, agreed.agreedAt],
        );
    });
});

const refusedWith =
    (code, params = {}) =>
    (error) => {
        const answer = error.getResponse?.();
        assert.equal(answer?.code, code, String(error));
        for (const [name, value] of Object.entries(params)) {
            assert.equal(answer.params[name], value);
        }
        return true;
    };

describe('the version a retirement names', () => {
    const ONTO_ONE_NOT_SOLD = {
        ...PLAN_MOVE,
        plan: 'STANDARD',
        names: 'pv-standard-ended',
        binds: 'pv-standard-ended',
    };

    test('is the one its contract names, though it is not sold any more and another is', async (t) => {
        const tenant = await aTenantAboutToChange(t);

        const { next } = await tenant.ahead(askedOf(tenant, ONTO_ONE_NOT_SOLD, []));

        assert.equal(next.originalPlanVersionId, 'pv-standard-ended');
        assert.deepEqual(pricesOf(next), { STANDARD: 44 });
    });

    test('is not the one a change names that is no retirement: that keeps the version bound', async (t) => {
        const tenant = await aTenantAboutToChange(t);

        const { next } = await tenant.ahead(
            askedOf(tenant, { ...ONTO_ONE_NOT_SOLD, terms: null }, []),
        );

        assert.equal(next.originalPlanVersionId, 'pv-standard');
    });

    test('names no contract where it is a version of another plan', async (t) => {
        const tenant = await aTenantAboutToChange(t);

        assert.equal(
            await tenant.ahead(askedOf(tenant, { ...PLAN_MOVE, names: 'pv-eco' }, [])),
            null,
        );
    });
});

describe('a change a run makes, with no contract in force as it begins', () => {
    /** The contract ended on 1 December, and none was written since. */
    const withoutAContract = async (t) => {
        const tenant = await aTenantAboutToChange(t, { addOns: [STORAGE] });
        await tenant.account.supersede(DECEMBER);
        return tenant;
    };

    test('is refused as it is composed: it would conclude the first in the subscriber’s place', async (t) => {
        const tenant = await withoutAContract(t);

        await assert.rejects(
            tenant.ahead(askedOf(tenant, ADD_ON_MOVE, [])),
            refusedWith('SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED'),
        );
    });

    test('is composed where the subscriber makes it', async (t) => {
        const tenant = await withoutAContract(t);

        const { previous, next } = await tenant.ahead(
            askedOf(tenant, { ...ADD_ON_MOVE, isMadeByARun: false }, []),
        );

        assert.equal(previous, null);
        assert.deepEqual(pricesOf(next), { STANDARD: 49, STORAGE: 8 });
    });
});

describe('the price of an add-on beside the plan is the one its version names', () => {
    const versionOfDms = (id, extra) =>
        addOn(id, 'DMS', ['DMS'], 15, { bundleId: DMS.bundleId, version: 2, ...extra });
    const TWELVE_BESIDE_STANDARD = versionOfDms('bv-dms-12', {
        pricingOverrides: [{ planId: 'STANDARD', monthlyNet: '12.00', yearlyNet: null }],
    });
    const NOT_PRICED = versionOfDms('bv-dms-none', { monthlyNet: null });
    const onto = (version) => ({
        ...NOW,
        moves: { subscriptionBundleId: 'booking-1', to: version.id },
        terms: {
            addOnSwitch: {
                subscriptionBundleId: 'booking-1',
                fromBundleVersionId: DMS.id,
                bundleVersionId: version.id,
                effectiveAt: CHANGE,
            },
        },
    });

    test('12 beside STANDARD, where a source of its own rule says 15', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            addOns: [DMS],
            alsoSold: [TWELVE_BESIDE_STANDARD],
            sourcePriceOf: ({ monthlyNet }) => Number(monthlyNet),
        });

        const contract = await tenant.madeWithItsContract(
            askedOf(tenant, onto(TWELVE_BESIDE_STANDARD), []),
        );

        assert.deepEqual(pricesOf(contract), { STANDARD: 49, DMS: 12 });
    });

    test('none: refused by its name, though a source says 0', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            addOns: [DMS],
            alsoSold: [NOT_PRICED],
            sourcePriceOf: () => 0,
        });

        await assert.rejects(
            tenant.ahead(askedOf(tenant, onto(NOT_PRICED), [])),
            refusedWith('BUNDLE_NOT_PRICED_FOR_THIS_PLAN', { bundleName: 'DMS' }),
        );
    });
});

describe('a booking that cannot be moved has no contract', () => {
    test('one that ended before the contract begins', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            addOns: [STORAGE],
            prepare: cancelled(STORAGE, utc('2026-12-03')),
        });

        await assert.rejects(
            tenant.ahead(askedOf(tenant, ADD_ON_MOVE, [])),
            /onto add-on version bv-storage-2/,
        );
    });
});
