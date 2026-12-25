// A change of plan, of version or of rhythm ends in a contract. Composed before
// anything of the change is written, it is the contract the freeze writes once
// the change is made: the same lines at the same prices, the same features and
// limits, the same end, field for field. Whatever differed would be charged or
// granted other than what the subscriber was shown.
//
// Each case names the lines and the total besides, written out, so that both
// being wrong in the same way is seen as well.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    WAREHOUSE,
    addOnVersion,
    aTenantAboutToChange,
    intendedBy,
} from './helpers/a-change-composed-ahead.js';
import {
    agreed,
    codeFor,
    onPlan,
    promotion,
    withdrawnFrom,
} from './helpers/a-contract-written-again.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';

const { dms: DMS, calendar: CALENDAR } = ADD_ONS;

const MINUTE = 60_000;
/** The run that makes a scheduled change, a quarter of an hour after its moment. */
const ON_THE_DAY = new Date(DECEMBER.getTime() + 15 * MINUTE);
/** The run, five days late. */
const FIVE_DAYS_LATE = new Date(utc('2026-12-06').getTime() + 15 * MINUTE);

const UPGRADE = {
    effectiveFrom: CHANGE,
    now: CHANGE,
    plan: 'BUSINESS',
    names: 'pv-business',
    binds: 'pv-business',
    cycle: 'MONTHLY',
    endsAt: null,
    ends: [],
};
const UPGRADE_TO_A_YEAR = { ...UPGRADE, cycle: 'YEARLY', opens: utc('2027-11-16') };
const ON_ITS_DATE = { effectiveFrom: DECEMBER, now: ON_THE_DAY, opens: JANUARY };
const DOWNGRADE = {
    ...UPGRADE,
    ...ON_ITS_DATE,
    plan: 'STANDARD',
    names: 'pv-standard',
    binds: 'pv-standard',
};
const NEXT_VERSION = { ...DOWNGRADE, names: 'pv-standard-2', binds: 'pv-standard-2' };
const BY_THE_YEAR = { ...DOWNGRADE, names: null, cycle: 'YEARLY', opens: utc('2027-12-01') };

const ended = (booking, at) => `covered-add-on:booking-${booking}:${at.toISOString()}`;
const PLAN_OFF = 'promotion-STANDARD';
const CODE = 'CODE';
const FOUR_MONTHS_OFF = [agreed(onPlan(10, 4))];
const OFF_THE_WAREHOUSE = [
    { ...agreed(promotion('WAREHOUSE', 2, { price: 0, months: 4 })), sourceKey: 'WAREHOUSE_OFF' },
];
const WITH_A_CODE = [codeFor(7, 'MONTHS', 6)];
const NEW_CODE = {
    code: 'WELCOME',
    valueType: 'ABSOLUTE',
    value: 10,
    durationType: 'MONTHS',
    durationValue: 3,
    redeemedAt: utc('2026-11-20'),
};
/** EXPORT withdrawn from 1 December, announced with 4 a month off STANDARD. */
const withoutExport = (account) =>
    withdrawnFrom(account, { from: DECEMBER, net: 4, on: 'plan', cycle: 'monthly' });
const cancelled = (key, on) => (account) =>
    Object.assign(
        account.bookings.find((one) => one.bundleVersionId === key.id),
        { canceledAt: utc('2026-11-10'), canceledEffectiveAt: on },
    );

/**
 * `[what, the tenant, the change, the add-ons it ends, the total, the lines by
 * key and price, and what the snapshot names besides]`.
 */
const CASES = {
    'an upgrade': [
        [
            'that ends an add-on, beside one priced lower on the new plan',
            { addOns: [DMS, WAREHOUSE] },
            UPGRADE,
            [DMS],
            102,
            { BUSINESS: 99, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
        ],
        [
            'that ends the only add-on',
            { addOns: [DMS] },
            UPGRADE,
            [DMS],
            99,
            { BUSINESS: 99, [ended(1, CHANGE)]: 0 },
        ],
        [
            'that ends two, one as the contract of it could not be written',
            { addOns: [CALENDAR], unnamed: [DMS] },
            UPGRADE,
            [CALENDAR, DMS],
            99,
            { BUSINESS: 99, [ended(1, CHANGE)]: 0, [ended(2, CHANGE)]: 0 },
        ],
        [
            'into a year',
            { addOns: [DMS, WAREHOUSE] },
            UPGRADE_TO_A_YEAR,
            [DMS],
            990 + 12 * 3,
            { BUSINESS: 990, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
        ],
        [
            'beside an add-on cancelled for 1 December',
            { addOns: [DMS, WAREHOUSE], prepare: cancelled(WAREHOUSE, DECEMBER) },
            UPGRADE,
            [DMS],
            102,
            { BUSINESS: 99, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
            { leftOut: ['bv-warehouse'], users: 50 },
        ],
        [
            'of a subscription cancelled for 1 January',
            {
                addOns: [DMS],
                subscription: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: JANUARY },
            },
            { ...UPGRADE, endsAt: JANUARY },
            [DMS],
            99,
            { BUSINESS: 99, [ended(1, CHANGE)]: 0 },
            { until: JANUARY },
        ],
        [
            'read as running on, though a cancellation ended the contract since',
            {
                subscription: { canceledAt: utc('2026-11-10'), canceledEffectiveAt: JANUARY },
            },
            UPGRADE,
            [],
            99,
            { BUSINESS: 99 },
            { until: JANUARY },
        ],
        [
            'beside the end of another add-on no contract names yet',
            {
                addOns: [CALENDAR, DMS],
                prepare: (account) => account.endedByChange(utc('2026-11-12'), 'booking-1'),
            },
            UPGRADE,
            [DMS],
            99,
            { BUSINESS: 99, [ended(2, CHANGE)]: 0, [ended(1, utc('2026-11-12'))]: 0 },
        ],
        [
            'before anything was charged',
            { addOns: [DMS], charged: false },
            UPGRADE,
            [DMS],
            99,
            { BUSINESS: 99, [ended(1, CHANGE)]: 0 },
        ],
        [
            'where the installation records no end',
            { addOns: [DMS], keepsRecords: false },
            UPGRADE,
            [DMS],
            99,
            { BUSINESS: 99 },
        ],
    ],
    'a downgrade on its date': [
        [
            'to the version agreed, though another is on sale',
            { planVersionId: 'pv-business', addOns: [WAREHOUSE] },
            DOWNGRADE,
            [],
            54,
            { STANDARD: 49, WAREHOUSE: 5 },
            { users: 5 },
        ],
        [
            'five days late',
            { planVersionId: 'pv-business', addOns: [WAREHOUSE] },
            { ...DOWNGRADE, now: FIVE_DAYS_LATE },
            [],
            54,
            { STANDARD: 49, WAREHOUSE: 5 },
            { users: 5 },
        ],
        [
            'that names no version: the one on sale',
            { planVersionId: 'pv-business', addOns: [WAREHOUSE] },
            { ...DOWNGRADE, names: null, binds: 'pv-standard-3' },
            [],
            57,
            { STANDARD: 52, WAREHOUSE: 5 },
            { users: 7 },
        ],
        [
            'to a version that ended before: the one on sale',
            { planVersionId: 'pv-business', addOns: [WAREHOUSE] },
            { ...DOWNGRADE, names: 'pv-standard-ended', binds: 'pv-standard-3' },
            [],
            57,
            { STANDARD: 52, WAREHOUSE: 5 },
            { users: 7 },
        ],
    ],
    'an upgrade on its date, five days late': [
        [
            'that ends an add-on booked in between, whose contract could not be written',
            {
                prepare: (account) =>
                    account.book({
                        bundleVersionId: 'bv-dms',
                        startedAt: utc('2026-12-03'),
                        currentPeriodStart: utc('2026-12-03'),
                        currentPeriodEnd: JANUARY,
                    }),
            },
            { ...UPGRADE, ...ON_ITS_DATE, now: FIVE_DAYS_LATE },
            [DMS],
            99,
            { BUSINESS: 99 },
            { leftOut: ['bv-dms'], users: 50 },
        ],
    ],
    'the next version on its date': [
        [
            'beside an add-on',
            { addOns: [WAREHOUSE] },
            NEXT_VERSION,
            [],
            52,
            { STANDARD: 47, WAREHOUSE: 5 },
            { users: 6 },
        ],
        [
            'that ends an add-on',
            { addOns: [DMS, WAREHOUSE] },
            NEXT_VERSION,
            [DMS],
            52,
            { STANDARD: 47, WAREHOUSE: 5, [ended(1, DECEMBER)]: 0 },
            { users: 6 },
        ],
        [
            'that ended before it could be taken: the one bound stays',
            { addOns: [WAREHOUSE] },
            { ...NEXT_VERSION, names: 'pv-standard-ended', binds: 'pv-standard' },
            [],
            54,
            { STANDARD: 49, WAREHOUSE: 5 },
            { users: 5 },
        ],
        [
            'after a feature was withdrawn',
            { addOns: [WAREHOUSE], prepare: withoutExport },
            NEXT_VERSION,
            [],
            48,
            {
                STANDARD: 47,
                WAREHOUSE: 5,
                'feature-withdrawal:fw-1:plan:STANDARD:MONTHLY': -4,
            },
        ],
    ],
    'the rhythm alone, on its date': [
        [
            'beside an add-on by the month, on the version bound',
            { addOns: [WAREHOUSE] },
            BY_THE_YEAR,
            [],
            490 + 12 * 5,
            { STANDARD: 490, WAREHOUSE: 5 },
            { users: 5 },
        ],
        ['without an add-on', {}, BY_THE_YEAR, [], 490, { STANDARD: 490 }, { users: 5 }],
    ],
    'an upgrade beside a discount': [
        [
            'from a code no contract records yet',
            { addOns: [DMS], redeemed: NEW_CODE },
            UPGRADE,
            [DMS],
            90.6,
            // 10 with the tax in it.
            { BUSINESS: 99, WELCOME: -8.4, [ended(1, CHANGE)]: 0 },
        ],
        [
            'on the plan, where the installation keeps no account',
            { addOns: [DMS], lines: FOUR_MONTHS_OFF, keepsAnAccount: false },
            UPGRADE,
            [DMS],
            89,
            { BUSINESS: 99, [PLAN_OFF]: -10, [ended(1, CHANGE)]: 0 },
        ],
    ],
    'where a tax adapter decides the rate': [
        [
            'an upgrade under the reverse charge',
            { addOns: [DMS, WAREHOUSE], taxAdapter: true },
            UPGRADE,
            [DMS],
            102,
            { BUSINESS: 99, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
            { vatRate: 0, gross: 102 },
        ],
    ],
};

/** What a discount agreed for months is agreed on, and the line the contract names it by. */
const DISCOUNTS_RUNNING = [
    ['on the plan', FOUR_MONTHS_OFF, { [PLAN_OFF]: -10 }],
    ['on the add-on that stays', OFF_THE_WAREHOUSE, { WAREHOUSE_OFF: -2 }],
    ['from a code', WITH_A_CODE, { [CODE]: -7 }],
];
const VERSION_2_ON_ITS_DATE = { STANDARD: 47, WAREHOUSE: 5, [ended(1, DECEMBER)]: 0 };
/**
 * `[the change, its terms, the add-ons booked, those it ends, the lines beside
 * the discount, the total with each discount]`. A year holds what is left of
 * four months, and of six for the code, once November is charged.
 */
const WHILE_A_DISCOUNT_RUNS = [
    [
        'an upgrade',
        UPGRADE,
        [DMS, WAREHOUSE],
        [DMS],
        { BUSINESS: 99, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
        [92, 100, 95],
    ],
    [
        'an upgrade into a year',
        UPGRADE_TO_A_YEAR,
        [DMS, WAREHOUSE],
        [DMS],
        { BUSINESS: 990, WAREHOUSE: 3, [ended(1, CHANGE)]: 0 },
        // The add-on has four periods until March, not three: the plan is billed
        // on the 16th from now on, so the one from 1 December is a short one,
        // which a contract counts whole.
        [1026 - 3 * 10, 1026 - 4 * 2, 1026 - 5 * 7],
    ],
    [
        'the next version on its date',
        NEXT_VERSION,
        [DMS, WAREHOUSE],
        [DMS],
        VERSION_2_ON_ITS_DATE,
        [42, 50, 45],
    ],
    [
        'the next version, five days late',
        { ...NEXT_VERSION, now: FIVE_DAYS_LATE },
        [DMS, WAREHOUSE],
        [DMS],
        VERSION_2_ON_ITS_DATE,
        [42, 50, 45],
    ],
    [
        'the rhythm on its date',
        BY_THE_YEAR,
        [WAREHOUSE],
        [],
        { STANDARD: 490, WAREHOUSE: 5 },
        [550 - 3 * 10, 550 - 3 * 2, 550 - 5 * 7],
    ],
    [
        'the rhythm, five days late',
        { ...BY_THE_YEAR, now: FIVE_DAYS_LATE },
        [WAREHOUSE],
        [],
        { STANDARD: 490, WAREHOUSE: 5 },
        [550 - 3 * 10, 550 - 3 * 2, 550 - 5 * 7],
    ],
];
CASES['while a discount runs'] = WHILE_A_DISCOUNT_RUNS.flatMap(
    ([change, terms, addOns, ends, lines, totals]) =>
        DISCOUNTS_RUNNING.map(([on, discount, named], index) => [
            `${on}, ${change}`,
            { addOns, lines: discount },
            terms,
            ends,
            totals[index],
            { ...lines, ...named },
        ]),
);

/** The contract composed and the one it takes the place of, as the write is handed them. */
const contractsOf = ({ previous, next }) => ({ previous, next });
const pricesOf = ({ lineItems }) =>
    Object.fromEntries(lineItems.map((item) => [item.sourceKey, item.priceNet]));

describe('the contract composed before a change is the one the freeze writes after it', () => {
    for (const [change, cases] of Object.entries(CASES)) {
        for (const [what, given, terms, ends, total, lines, besides = {}] of cases) {
            test(`${change}: ${what}`, async (t) => {
                const tenant = await aTenantAboutToChange(t, given);
                tenant.at(terms.now);
                // As every change does before it opens a window of its own.
                if (given.charged !== false) {
                    await tenant.account.charge(new Date(terms.effectiveFrom.getTime() - 1));
                }
                const asked = {
                    ...terms,
                    ends: tenant.ending(ends, terms.plan === 'BUSINESS' ? 'Business' : 'Standard'),
                };

                const ahead = await tenant.ahead(asked);
                await tenant.make(asked);
                const after = await tenant.written(asked);

                assert.deepStrictEqual(contractsOf(ahead), after);
                const { next } = ahead;
                assert.deepEqual(pricesOf(next), lines);
                assert.equal(next.priceSnapshot.totalNet, total);
                assert.equal(next.originalPlanVersionId, terms.binds);
                const { entitlementSnapshot, priceSnapshot, effectiveUntil } = next;
                assert.equal(entitlementSnapshot.plan, terms.plan);
                assert.deepEqual(
                    entitlementSnapshot.leftOutBundleVersionIds ?? [],
                    besides.leftOut ?? [],
                );
                assert.deepEqual(effectiveUntil, besides.until ?? null);
                assert.equal(priceSnapshot.vatRate, besides.vatRate ?? 19);
                if (besides.users) assert.equal(entitlementSnapshot.quotas.users, besides.users);
                if (besides.gross) assert.equal(priceSnapshot.totalGross, besides.gross);
            });
        }
    }
});

describe('a contract composed days after its change takes effect', () => {
    test('names an add-on that ended in between, which it prices to its end and grants nothing of', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            planVersionId: 'pv-business',
            addOns: [WAREHOUSE],
            prepare: cancelled(WAREHOUSE, utc('2026-12-03')),
        });
        tenant.at(FIVE_DAYS_LATE);

        const { next } = await tenant.ahead({ ...DOWNGRADE, now: FIVE_DAYS_LATE });

        assert.deepEqual(pricesOf(next), { STANDARD: 49, WAREHOUSE: 5 });
        assert.deepEqual(next.entitlementSnapshot.leftOutBundleVersionIds, ['bv-warehouse']);
        assert.equal(next.entitlementSnapshot.quotas.gb, undefined);
    });
});

const refusedWith = (code) => (error) => {
    assert.equal(error.getResponse?.().code, code, String(error));
    return true;
};

describe('what the contract of a change is refused for, before it as after it', () => {
    test('an add-on it adds although the plan holds it, where the change does not end it', async (t) => {
        const tenant = await aTenantAboutToChange(t, { unnamed: [DMS] });
        tenant.at(CHANGE);

        const covered = refusedWith('BUNDLE_ALREADY_COVERED');
        await assert.rejects(() => tenant.ahead(UPGRADE), covered);
        await tenant.make(UPGRADE);
        await assert.rejects(() => tenant.asItStands(UPGRADE), covered);
    });

    test('an add-on the contract in force names is continued beside a plan that holds it', async (t) => {
        const tenant = await aTenantAboutToChange(t, { addOns: [DMS] });
        tenant.at(CHANGE);

        const ahead = await tenant.ahead(UPGRADE);
        await tenant.make(UPGRADE);

        assert.deepStrictEqual(contractsOf(ahead), await tenant.written(UPGRADE));
        assert.deepEqual(pricesOf(ahead.next), { BUSINESS: 99, DMS: 15 });
    });

    test('an add-on not offered beside the new plan, unless the change ends it', async (t) => {
        const { dmsStandardOnly } = ADD_ONS;
        const tenant = await aTenantAboutToChange(t, { addOns: [dmsStandardOnly] });
        tenant.at(CHANGE);

        await assert.rejects(
            () => tenant.ahead(UPGRADE),
            refusedWith('BUNDLE_INCOMPATIBLE_WITH_PLAN'),
        );
        const { next } = await tenant.ahead({
            ...UPGRADE,
            ends: tenant.ending([dmsStandardOnly], 'Business'),
        });
        assert.deepEqual(pricesOf(next), { BUSINESS: 99, [ended(1, CHANGE)]: 0 });
    });

    test('an add-on that runs on, on a version nothing can read: left out, it would never be charged', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            addOns: [WAREHOUSE],
            unreadable: WAREHOUSE,
        });
        tenant.at(CHANGE);

        await assert.rejects(() => tenant.ahead(UPGRADE), /booking-1 .*'bv-warehouse'/);
    });

    test('where the freeze reads no bookings: billed as the source says, granted as the entitlements read them', async (t) => {
        const tenant = await aTenantAboutToChange(t, {
            addOns: [DMS, WAREHOUSE],
            readsBookings: false,
        });
        tenant.at(CHANGE);
        Object.assign(tenant.account.bookings[0], {
            canceledAt: CHANGE,
            canceledEffectiveAt: DECEMBER,
        });

        const { next } = await tenant.ahead(UPGRADE);

        assert.deepEqual(Object.keys(pricesOf(next)), ['BUSINESS', 'DMS', 'WAREHOUSE']);
        const { features, quotas, leftOutBundleVersionIds } = next.entitlementSnapshot;
        assert.deepEqual([...features].sort(), [
            'AUDIT',
            'BASIC',
            'CALENDAR',
            'DMS',
            'EXPORT',
            'WAREHOUSE',
        ]);
        assert.deepEqual(quotas, { users: 50, gb: 10 });
        assert.deepEqual(leftOutBundleVersionIds, [DMS.id], 'DMS runs to its last day');
    });

    test('a plan no version of which can be read has no contract', async (t) => {
        const tenant = await aTenantAboutToChange(t);
        tenant.at(CHANGE);

        assert.equal(
            await tenant.ahead({ ...UPGRADE, plan: 'PREMIUM', names: 'pv-premium' }),
            null,
        );
    });
});

describe('the contract asked for by the ids of the add-ons a change ends', () => {
    test('is the same, without the lines that name what holds them now', async (t) => {
        const tenant = await aTenantAboutToChange(t, { addOns: [DMS, WAREHOUSE] });
        tenant.at(CHANGE);
        const change = { ...UPGRADE, ends: tenant.ending([DMS], 'Business') };
        const target = { plan: change.plan, planVersionId: change.names };
        const terms = { endsAddOns: change.ends.map((one) => one.subscriptionBundleId) };

        const { next } = await tenant.ahead(change);
        const composed = await tenant.freeze.composeFor('t1', target, intendedBy(change), terms);

        assert.deepStrictEqual(composed, {
            ...next,
            lineItems: next.lineItems.filter((item) => item.sourceKey !== ended(1, CHANGE)),
        });
        await tenant.freeze.assertContractFor('t1', target, intendedBy(change), terms);
    });
});

describe('the contract a trial converts into', () => {
    test('is the one the freeze writes for the subscription once it is paid', async (t) => {
        const tenant = await aTenantAboutToChange(t, { addOns: [WAREHOUSE] });
        tenant.at(CHANGE);
        const converted = {
            bookings: tenant.account.bookings.map((booking) => ({
                booking,
                version: addOnVersion(booking.bundleVersionId),
            })),
            discounts: null,
        };

        const target = { plan: UPGRADE.plan, planVersionId: UPGRADE.names };
        const ahead = await tenant.freeze.composeForConversion(
            't1',
            target,
            intendedBy(UPGRADE),
            converted,
        );
        await tenant.make(UPGRADE);

        assert.deepStrictEqual(ahead, (await tenant.written(UPGRADE)).next);
        assert.deepEqual(pricesOf(ahead), { BUSINESS: 99, WAREHOUSE: 3 });
    });
});
