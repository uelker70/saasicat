// A tenant on STANDARD at 49 a month with DMS at 15, who asks to switch DMS on
// 15 December 2026: early, onto the replacement at 20 told for 1 February, or to a
// newer version at 20. On 1 December something came due that no run has made yet:
// a change of their plan, a retirement's move of it, or a switch of DMS itself.
//
// | due on 1 December, the early switch asked for | November to February |
// | --------------------------------------------- | -------------------- |
// | BUSINESS at 99, which includes DMS            | 64 / 99 / 99 / 99    |
// | the next version at 52, with DMS              | 64 / 52 / 52 / 52    |
// | DMS from 15 to 10                             | 64 / 59 / 59 / 59    |
//
// They pay what they do where the runs came on the day. So the switch waits for
// the run, at a quarter past nine here, and is asked for again a minute later. It
// waits for nothing that no run makes, and costs what it does beside the plan they
// keep then.
//
// The services, the runs and the account are the platform's own; the stores are
// kept in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { PlanStepsWaitedForService } from '../dist/billing/index.js';
import { DECEMBER, JANUARY } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const THE_FIFTEENTH = at('2026-12-15T09:00');
const THE_NEXT_RUN = at('2026-12-15T09:15');
const A_MINUTE_AFTER_IT = at('2026-12-15T09:16');
const FEBRUARY = utc('2027-02-01');
const MARCH = utc('2027-03-01');
const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02'];

const { dms: DMS } = ADD_ONS;
const dmsAt = (price, version, { features = [], ...more } = {}) =>
    addOn(`bv-dms-${version}`, 'DMS', ['DMS', ...features], price, {
        bundleId: DMS.bundleId,
        version,
        ...more,
    });
const DMS_AT_20 = dmsAt(20, 2, { features: ['OCR'] });
const DMS_AT_10 = dmsAt(10, 3);
const DMS_AT_12 = dmsAt(12, 6);
/** Versions of DMS that add to a quota as well, which run on beside a plan that includes DMS. */
const ADDS_TO_A_QUOTA = dmsAt(15, 4, { quotas: { storageGb: 10 } });
const MORE_OF_ITS_QUOTA = dmsAt(20, 5, { features: ['OCR'], quotas: { storageGb: 20 } });
const VERSIONS_OF_DMS = [
    DMS,
    DMS_AT_20,
    DMS_AT_10,
    DMS_AT_12,
    ADDS_TO_A_QUOTA,
    MORE_OF_ITS_QUOTA,
].map(({ id }) => id);

const PLAN_CHANGES = 'BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES';
const NOT_PENDING = 'RETIREMENT_SWITCH_NOT_PENDING';
const OFFER_CHANGED = 'BUNDLE_VERSION_OFFER_CHANGED';
/** What is due was made first, and the offer stands: the tenant is asked again, once. */
const ASKED_AGAIN = 'SUBSCRIPTION_CHANGED';
const DOWN = () => new Error('the store is down');

const changeTo =
    (plan, names, cycle, on = DECEMBER) =>
    (tenant) =>
        tenant.schedule({ plan, names, cycle, at: on });
const movedOnto =
    (version, on = DECEMBER) =>
    (tenant) =>
        tenant.tellsOfTheRetirement('pv-standard', version, on);
const switchesItself =
    (on = DECEMBER) =>
    (tenant) =>
        Object.assign(tenant.bookingOn(DMS), {
            pendingBundleVersionId: DMS_AT_10.id,
            pendingVersionEffectiveAt: on,
            pendingAgreement: null,
        });

const TO_BUSINESS = 'the change to BUSINESS, which includes DMS';
const MOVED_TO_BUSINESS = 'the move onto BUSINESS, which includes DMS';
const TO_52_WITH_DMS = 'the change to 52 with DMS';
const MOVED_TO_52_WITH_DMS = 'the move onto 52 with DMS';
const MOVED_TO_52 = 'the move onto 52 without DMS';
const TO_ECO = 'the change to ECO';
const TO_THE_YEAR = 'the change to the year';
const DMS_TO_10 = 'the switch of DMS from 15 to 10';
const NOTHING = 'nothing';
const DUE = {
    [TO_BUSINESS]: changeTo('BUSINESS', 'pv-business'),
    [MOVED_TO_BUSINESS]: movedOnto('pv-business'),
    [TO_52_WITH_DMS]: changeTo('STANDARD', 'pv-standard-5'),
    [MOVED_TO_52_WITH_DMS]: movedOnto('pv-standard-5'),
    [MOVED_TO_52]: movedOnto('pv-standard-3'),
    [TO_ECO]: changeTo('ECO', 'pv-eco'),
    [TO_THE_YEAR]: changeTo('STANDARD', null, 'YEARLY'),
    [DMS_TO_10]: switchesItself(),
    [NOTHING]: () => {},
};

/** The booking of DMS, on whichever version it runs by now. */
const dmsOf = ({ account }) => {
    const { bundleVersionId } = account.bookings.find((one) =>
        VERSIONS_OF_DMS.includes(one.bundleVersionId),
    );
    return { id: bundleVersionId };
};

const EARLY = 'the early switch to the replacement';
const NEWER = 'a newer version of the add-on';
const NEWER_FOR_LESS = 'a newer version with the same features for less';
const NEWER_WITH_A_QUOTA = 'a newer version of an add-on that adds to a quota';
const WAYS = {
    [EARLY]: {
        alsoSold: [DMS_AT_20, DMS_AT_10],
        prepare: (tenant) => tenant.tellsOfTheAddOns(DMS, DMS_AT_20, FEBRUARY),
        take: (tenant) => tenant.movesEarly(dmsOf(tenant), DMS_AT_20),
        shows: (tenant) => tenant.cardOfTheAddOn(dmsOf(tenant)),
    },
    [NEWER]: {
        alsoSold: [DMS_AT_20],
        prepare: () => {},
        take: (tenant) => tenant.takes(dmsOf(tenant), DMS_AT_20),
        shows: (tenant) => tenant.offerOf(dmsOf(tenant)),
    },
    [NEWER_FOR_LESS]: {
        alsoSold: [DMS_AT_12],
        prepare: () => {},
        take: (tenant) => tenant.takes(dmsOf(tenant), DMS_AT_12),
        shows: (tenant) => tenant.offerOf(dmsOf(tenant)),
    },
    [NEWER_WITH_A_QUOTA]: {
        alsoSold: [ADDS_TO_A_QUOTA, MORE_OF_ITS_QUOTA],
        prepare: () => {},
        take: (tenant) => tenant.takes(dmsOf(tenant), MORE_OF_ITS_QUOTA),
        shows: (tenant) => tenant.offerOf(dmsOf(tenant)),
    },
};

/** That tenant by the end of November, with `due` on its way and `way` open to them. */
async function aTenant(t, way, { due, addOns = [DMS], prepare = () => {}, ...options }) {
    const { alsoSold } = WAYS[way];
    const tenant = await aTenantChangingItsPlan(t, { addOns, heals: true, alsoSold, ...options });
    tenant.at(at('2026-11-20T00:00'));
    WAYS[way].prepare(tenant);
    await DUE[due](tenant);
    prepare(tenant);
    return tenant;
}

/** Every run of a quarter of an hour, each failing at the first thing it writes where `fails`. */
async function runs(tenant, now, { fails = false, changesAreMade = true } = {}) {
    tenant.at(now);
    if (fails) tenant.failAt('change', DOWN());
    await tenant.runsTheMoves(now);
    if (changesAreMade) await tenant.run(now);
    await tenant.runsTheMovesOfAddOns(now);
    await tenant.runsTheSwitchesOfAddOns(now);
}

const renews = (tenant, now) => {
    tenant.at(now);
    return tenant.account.renew(now);
};

/** `made`, or the code it is refused with. */
const answerOf = (work) =>
    work.then(
        () => 'made',
        (error) => error.getResponse?.().code ?? String(error),
    );

/** Asks for the switch at `now`: what the page shows of it, and what it answers. */
async function asks(tenant, way, now) {
    tenant.at(now);
    const shown = await WAYS[way].shows(tenant);
    const answer = await answerOf(WAYS[way].take(tenant));
    if (answer !== ASKED_AGAIN) {
        const isOpen = answer === 'made';
        assert.equal(shown !== null, isOpen, 'the page shows it exactly where it is open');
    }
    return answer;
}

/** What the account charges in each month, by the day a period begins. */
const chargedBy = ({ account }) =>
    MONTHS.map((month) => {
        const cents = account.ledger.rows
            .filter(({ periodStart }) => periodStart.toISOString().startsWith(month))
            .reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0);
        return cents / 100;
    });

async function throughFebruary(tenant, options) {
    for (const month of ['2027-01', '2027-02']) {
        await runs(tenant, at(`${month}-01T00:15`), options);
        await renews(tenant, at(`${month}-01T03:00`));
    }
}

/**
 * That tenant, asking by `way` on the 15th while `due` is not made, and again
 * after the next run where they were refused: every answer, and the months.
 * `isLate: false` has the runs come on the day.
 */
async function asked(t, way, { due, isLate = true, changesAreMade = true, ...options }) {
    const tenant = await aTenant(t, way, {
        due,
        scheduledChangesAreMade: changesAreMade,
        ...options,
    });
    if (!isLate) await runs(tenant, at('2026-12-01T00:15'), { changesAreMade });
    await renews(tenant, at('2026-12-01T03:00'));
    const answers = [await asks(tenant, way, THE_FIFTEENTH)];
    await runs(tenant, THE_NEXT_RUN, { changesAreMade });
    if (answers[0] !== 'made') answers.push(await asks(tenant, way, A_MINUTE_AFTER_IT));
    await throughFebruary(tenant, { changesAreMade });
    return { tenant, answers, months: chargedBy(tenant) };
}

/** Their contract ended in November, and none followed it. */
const withoutAContract = ({ account }) => {
    for (const contract of account.contracts.byId.values()) {
        Object.assign(contract, {
            status: 'terminated',
            effectiveUntil: at('2026-11-20T00:00'),
        });
    }
};

for (const { way, due, given = 'on 1 December', late, onTheDay, months, ...options } of [
    {
        way: EARLY,
        due: TO_BUSINESS,
        late: [PLAN_CHANGES, NOT_PENDING],
        onTheDay: [NOT_PENDING, NOT_PENDING],
        months: [64, 99, 99, 99],
    },
    {
        way: EARLY,
        due: MOVED_TO_BUSINESS,
        late: [PLAN_CHANGES, NOT_PENDING],
        onTheDay: [NOT_PENDING, NOT_PENDING],
        months: [64, 99, 99, 99],
    },
    {
        way: EARLY,
        due: TO_52_WITH_DMS,
        late: [PLAN_CHANGES, NOT_PENDING],
        onTheDay: [NOT_PENDING, NOT_PENDING],
        months: [64, 52, 52, 52],
    },
    {
        way: EARLY,
        due: MOVED_TO_52_WITH_DMS,
        late: [PLAN_CHANGES, NOT_PENDING],
        onTheDay: [NOT_PENDING, NOT_PENDING],
        months: [64, 52, 52, 52],
    },
    {
        way: EARLY,
        due: DMS_TO_10,
        late: [NOT_PENDING, NOT_PENDING],
        onTheDay: [NOT_PENDING, NOT_PENDING],
        months: [64, 59, 59, 59],
    },
    {
        way: EARLY,
        due: MOVED_TO_52,
        late: [PLAN_CHANGES, 'made'],
        onTheDay: ['made'],
        months: [64, 67, 67, 72],
    },
    {
        way: EARLY,
        due: TO_ECO,
        late: [PLAN_CHANGES, 'made'],
        onTheDay: ['made'],
        months: [64, 44, 44, 49],
    },
    {
        way: EARLY,
        due: TO_THE_YEAR,
        late: [PLAN_CHANGES, 'made'],
        onTheDay: ['made'],
        months: [64, 505, 15, 20],
    },
    {
        way: EARLY,
        due: NOTHING,
        late: ['made'],
        onTheDay: ['made'],
        months: [64, 64, 64, 69],
    },
    {
        way: NEWER,
        due: TO_BUSINESS,
        late: [OFFER_CHANGED, OFFER_CHANGED],
        onTheDay: [OFFER_CHANGED, OFFER_CHANGED],
        months: [64, 99, 99, 99],
    },
    {
        way: NEWER,
        due: MOVED_TO_BUSINESS,
        late: [OFFER_CHANGED, OFFER_CHANGED],
        onTheDay: [OFFER_CHANGED, OFFER_CHANGED],
        months: [64, 99, 99, 99],
    },
    {
        way: NEWER,
        due: TO_52_WITH_DMS,
        late: [OFFER_CHANGED, OFFER_CHANGED],
        onTheDay: [OFFER_CHANGED, OFFER_CHANGED],
        months: [64, 52, 52, 52],
    },
    {
        way: NEWER,
        due: MOVED_TO_52_WITH_DMS,
        late: [OFFER_CHANGED, OFFER_CHANGED],
        onTheDay: [OFFER_CHANGED, OFFER_CHANGED],
        months: [64, 52, 52, 52],
    },
    // The plan it leads to does not include DMS, so the offer stands.
    {
        way: NEWER,
        due: MOVED_TO_52,
        late: [ASKED_AGAIN, 'made'],
        onTheDay: ['made'],
        months: [64, 69.74, 72, 72],
    },
    // Another plan prices the add-on, so the version is offered beside that one.
    {
        way: NEWER,
        due: TO_ECO,
        late: [ASKED_AGAIN, 'made'],
        onTheDay: ['made'],
        months: [64, 46.74, 49, 49],
    },
    // It runs on beside a plan that includes DMS, so the change ends nothing of it.
    {
        way: NEWER_WITH_A_QUOTA,
        due: TO_52_WITH_DMS,
        late: [ASKED_AGAIN, 'made'],
        onTheDay: ['made'],
        months: [64, 69.74, 72, 72],
        addOns: [ADDS_TO_A_QUOTA],
    },
    // The run of a change makes it without a contract too.
    ...[
        [EARLY, TO_BUSINESS, [PLAN_CHANGES, NOT_PENDING], [64, 99, 99, 99]],
        [EARLY, TO_52_WITH_DMS, [PLAN_CHANGES, NOT_PENDING], [64, 52, 52, 52]],
        [NEWER, TO_52_WITH_DMS, [OFFER_CHANGED, OFFER_CHANGED], [64, 52, 52, 52]],
    ].map(([way, due, late, months]) => ({
        way,
        due,
        given: 'on 1 December and no contract in force',
        late,
        onTheDay: [late[1], late[1]],
        months,
        prepare: withoutAContract,
    })),
]) {
    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    describe(`${way}, with ${due} due ${given}`, () => {
        test(`costs ${months.join(' / ')} where the runs come on the day`, async (t) => {
            const onTime = await asked(t, way, { due, isLate: false, ...options });

            assert.deepEqual(onTime.answers, onTheDay);
            assert.deepEqual(onTime.months, months);
        });

        test('and the same where none has come by the 15th', async (t) => {
            const run = await asked(t, way, { due, ...options });

            assert.deepEqual(run.answers, late);
            assert.deepEqual(run.months, months);
        });
    });
}

for (const [way, due, code, months] of [
    [EARLY, TO_BUSINESS, PLAN_CHANGES, [64, 99, 99, 99]],
    [EARLY, MOVED_TO_BUSINESS, PLAN_CHANGES, [64, 99, 99, 99]],
    [EARLY, TO_52_WITH_DMS, PLAN_CHANGES, [64, 52, 52, 52]],
    [EARLY, MOVED_TO_52_WITH_DMS, PLAN_CHANGES, [64, 52, 52, 52]],
    [EARLY, DMS_TO_10, NOT_PENDING, [64, 59, 59, 59]],
    [NEWER, TO_52_WITH_DMS, OFFER_CHANGED, [64, 52, 52, 52]],
    [NEWER, MOVED_TO_52_WITH_DMS, OFFER_CHANGED, [64, 52, 52, 52]],
]) {
    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`${way}, while ${due} fails until 10 January`, () => {
        test('stays closed, writes nothing, and costs what it does on the day', async (t) => {
            const tenant = await aTenant(t, way, { due });
            await renews(tenant, at('2026-12-01T03:00'));
            const before = await tenant.stands();
            // What a tenant asks for may have it tried first: that fails too.
            const asksInVain = (now) => {
                tenant.failAt('change', DOWN());
                return asks(tenant, way, now);
            };

            assert.equal(await asksInVain(THE_FIFTEENTH), code);
            assert.deepEqual(await tenant.stands(), before);
            await runs(tenant, THE_NEXT_RUN, { fails: true });
            await runs(tenant, at('2027-01-01T00:15'), { fails: true });
            await renews(tenant, at('2027-01-01T03:00'));
            assert.equal(await asksInVain(at('2027-01-05T09:00')), code);

            await runs(tenant, at('2027-01-10T00:15'));
            await runs(tenant, at('2027-02-01T00:15'));
            await renews(tenant, at('2027-02-01T03:00'));
            assert.deepEqual(chargedBy(tenant), months);
        });
    });
}

/** Cancelled to 1 March, before the first year would end: nobody buys that year any more. */
const cancelledWithinTheYear = ({ account }) =>
    Object.assign(account.subscription, {
        canceledAt: at('2026-11-20T00:00'),
        canceledEffectiveAt: MARCH,
    });

/** What each way costs a tenant who keeps STANDARD at 49. */
const BESIDE_THE_PLAN_THEY_KEEP = {
    [EARLY]: [64, 64, 64, 69],
    [NEWER]: [64, 66.74, 69, 69],
    [NEWER_FOR_LESS]: [64, 64, 61, 61],
};
const NEVER_MADE = {
    'a change to the year their cancellation settles': {
        due: TO_THE_YEAR,
        prepare: cancelledWithinTheYear,
        costs: BESIDE_THE_PLAN_THEY_KEEP,
    },
    'a change to 52 with DMS in an installation that makes none': {
        due: TO_52_WITH_DMS,
        changesAreMade: false,
        costs: BESIDE_THE_PLAN_THEY_KEEP,
    },
    'a change to BUSINESS in an installation that makes none': {
        due: TO_BUSINESS,
        changesAreMade: false,
        costs: BESIDE_THE_PLAN_THEY_KEEP,
    },
    'a change to ECO in an installation that makes none': {
        due: TO_ECO,
        changesAreMade: false,
        costs: BESIDE_THE_PLAN_THEY_KEEP,
    },
    'a move without a contract to succeed': {
        due: MOVED_TO_52,
        prepare: withoutAContract,
        costs: { [EARLY]: [64, 67, 67, 72], [NEWER]: [64, 72, 72, 72] },
    },
    'a move onto a version with DMS, without a contract to succeed': {
        due: MOVED_TO_52_WITH_DMS,
        prepare: withoutAContract,
        costs: { [EARLY]: [64, 67, 67, 72], [NEWER]: [64, 72, 72, 72] },
    },
    'a switch of DMS itself, without a contract to succeed': {
        due: DMS_TO_10,
        prepare: withoutAContract,
        costs: { [EARLY]: [64, 59, 59, 59] },
    },
    'a switch of DMS itself that is not due before January': {
        due: NOTHING,
        prepare: switchesItself(JANUARY),
        costs: { [EARLY]: [64, 64, 59, 59] },
    },
};
for (const [what, { costs, ...given }] of Object.entries(NEVER_MADE)) {
    // @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
    // @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
    describe(`what no run makes closes nothing: ${what}`, () => {
        for (const [way, months] of Object.entries(costs)) {
            test(`${way} is made at once`, async (t) => {
                const run = await asked(t, way, given);

                assert.deepEqual(run.answers, ['made']);
                assert.deepEqual(run.months, months);
            });
        }
    });
}

/** An add-on priced otherwise beside BUSINESS, by its two versions. */
const pricedBesideBusiness = (label, features, versions) =>
    versions.map(([monthly, besideBusiness, yearly], index) =>
        addOn(`bv-${label}-${index + 1}`, label, features, monthly, {
            bundleId: `b-${label}`,
            version: index + 1,
            quotas: { units: index + 1 },
            yearlyNet: `${yearly}.00`,
            pricingOverrides: [
                { planId: 'BUSINESS', monthlyNet: `${besideBusiness}.00`, yearlyNet: null },
            ],
        }),
    );
const CHEAPER_BESIDE_BUSINESS = pricedBesideBusiness(
    'Warehouse',
    [],
    [
        [5, 3, 50],
        [8, 4, 80],
    ],
);
const DEARER_BESIDE_BUSINESS = pricedBesideBusiness(
    'Scan',
    ['SCAN'],
    [
        [12, 20, 120],
        [14, 28, 140],
    ],
);

/**
 * That tenant with the first of `versions`, told of its retirement onto the
 * second, who takes the early switch on the 15th while `due` is not made: what
 * the page shows, the lines of the contract, and the months.
 */
async function switchesEarly(t, [retired, replacement], { due, prepare, changesAreMade = true }) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns: [retired],
        alsoSold: [retired, replacement],
        heals: true,
        scheduledChangesAreMade: changesAreMade,
    });
    tenant.at(at('2026-11-20T00:00'));
    tenant.tellsOfTheAddOns(retired, replacement, FEBRUARY);
    await DUE[due](tenant);
    prepare?.(tenant);
    await renews(tenant, at('2026-12-01T03:00'));

    tenant.at(THE_FIFTEENTH);
    const { priceNet, billingCycle, held } = await tenant.cardOfTheAddOn(retired);
    await tenant.movesEarly(retired, replacement);
    const { lineItems } = [...tenant.account.contracts.byId.values()].at(-1);
    await runs(tenant, THE_NEXT_RUN, { changesAreMade });
    await throughFebruary(tenant, { changesAreMade });
    return {
        shown: { priceNet, billingCycle, keeps: held.priceNet, lessBy: held.amountNet },
        written: lineItems.filter(({ kind }) => kind !== 'plan').map((one) => one.priceNet),
        months: chargedBy(tenant),
    };
}

const MADE_BY_NONE = { due: TO_BUSINESS, changesAreMade: false };
/** Cancelled within the year, with the add-on billed in the rhythm of the plan. */
const SETTLED = {
    due: TO_THE_YEAR,
    prepare(tenant) {
        cancelledWithinTheYear(tenant);
        tenant.account.bookings[0].billingCycle = null;
    },
};
// @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
describe('beside a step that never comes, the early switch costs what it does beside the plan they keep', () => {
    for (const [what, versions, given, priceNet, keeps, months] of [
        [
            'BUSINESS, which no run makes, and an add-on cheaper beside it',
            CHEAPER_BESIDE_BUSINESS,
            MADE_BY_NONE,
            8,
            5,
            [54, 54, 54, 57],
        ],
        [
            'BUSINESS, which no run makes, and an add-on dearer beside it',
            DEARER_BESIDE_BUSINESS,
            MADE_BY_NONE,
            14,
            12,
            [61, 61, 61, 63],
        ],
        [
            'BUSINESS, which no run makes, while no contract is in force',
            CHEAPER_BESIDE_BUSINESS,
            { ...MADE_BY_NONE, prepare: withoutAContract },
            8,
            5,
            [54, 54, 54, 57],
        ],
        [
            'the year their cancellation settles, and an add-on at 5',
            CHEAPER_BESIDE_BUSINESS,
            SETTLED,
            8,
            5,
            [54, 54, 54, 57],
        ],
        [
            'the year their cancellation settles, and an add-on at 12',
            DEARER_BESIDE_BUSINESS,
            SETTLED,
            14,
            12,
            [61, 61, 61, 63],
        ],
    ]) {
        test(what, async (t) => {
            const lessBy = priceNet - keeps;

            assert.deepEqual(await switchesEarly(t, versions, given), {
                shown: { priceNet, billingCycle: 'MONTHLY', keeps, lessBy },
                written: [priceNet, -lessBy],
                months,
            });
        });
    }

    test('but beside BUSINESS where the move waits only for the contract the switch writes', async (t) => {
        const { shown, months } = await switchesEarly(t, CHEAPER_BESIDE_BUSINESS, {
            due: MOVED_TO_BUSINESS,
            prepare: withoutAContract,
        });

        assert.deepEqual(shown, { priceNet: 4, billingCycle: 'MONTHLY', keeps: 3, lessBy: 1 });
        assert.deepEqual(months.slice(2), [102, 103], '99 with 3, and with 4 from the date');
    });
});

// @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
test('no newer version is offered where the plan and another add-on hold it together, and it ends with the move', async (t) => {
    const { a, b } = ADD_ONS;
    const newer = addOn('bv-a-2', 'A', ['DMS', 'ONLINE', 'OCR'], 22, {
        bundleId: a.bundleId,
        version: 2,
    });
    const tenant = await aTenantChangingItsPlan(t, {
        addOns: [a, b],
        alsoSold: [newer],
        heals: true,
    });
    tenant.at(at('2026-11-20T00:00'));
    await DUE[MOVED_TO_52_WITH_DMS](tenant);

    tenant.at(THE_FIFTEENTH);
    assert.equal(await tenant.offerOf(a), null);
    await runs(tenant, THE_NEXT_RUN);

    assert.deepEqual(tenant.bookingOn(a).canceledEffectiveAt, DECEMBER);
    assert.equal(tenant.bookingOn(b).canceledAt, null);
});

const A_CHANGE = { pendingPlan: 'BUSINESS', pendingEffectiveAt: DECEMBER };
const A_MOVE_ON = (on) => ({
    kind: 'version-retired',
    delivery: { recipients: ['anna@kundin.example'], channel: 'email' },
    content: {
        kind: 'version-retired',
        subscriptionId: 'sub-1',
        retired: { planVersionId: 'pv-standard' },
        replacement: { planVersionId: 'pv-business' },
        effectiveAt: on.toISOString(),
    },
});
/** The platform's retirements, which the service only looks for. */
const RETIREMENTS = { pendingFor: () => assert.fail('it only asks whether there are any') };

/** What becomes of the steps of a plan that are due, read through the platform's service. */
function dueSteps(
    subscription,
    {
        now = THE_FIFTEENTH,
        changes = { findDuePendingPlanChanges: async () => [{ tenantId: 't1' }] },
        retirements = RETIREMENTS,
        records = async () => [],
        inForce = async () => true,
    } = {},
) {
    const service = new PlanStepsWaitedForService(
        { timeZone: 'UTC' },
        changes,
        retirements,
        { listForSubscription: records },
        inForce && { hasContractInForce: inForce },
    );
    const sub = {
        id: 'sub-1',
        status: 'ACTIVE',
        plan: 'STANDARD',
        planVersion: { id: 'pv-standard' },
        pendingPlan: null,
        pendingEffectiveAt: null,
        ...subscription,
    };
    return service.dueStepsOf('t1', sub, now);
}
const waitsSince = async (...asked) => (await dueSteps(...asked)).waitedForSince;

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('since when a plan waits for a step that is due', () => {
    const the = (day) => utc(`2026-12-${day}`);

    test('is the earliest day among the change and the moves', async () => {
        const changing = (on) => ({ ...A_CHANGE, pendingEffectiveAt: on });
        const records = async () => [A_MOVE_ON(the('10')), A_MOVE_ON(the('05'))];

        assert.deepEqual(await waitsSince({}, { records }), the('05'));
        assert.deepEqual(await waitsSince(changing(the('08')), { records }), the('05'));
        assert.deepEqual(await waitsSince(changing(the('03')), { records }), the('03'));
    });

    test('begins at the moment the step is due, not before it', async () => {
        const aMomentBefore = new Date(DECEMBER.getTime() - 1);
        const records = async () => [A_MOVE_ON(DECEMBER)];

        assert.deepEqual(await waitsSince(A_CHANGE, { now: DECEMBER }), DECEMBER);
        assert.equal(await waitsSince(A_CHANGE, { now: aMomentBefore }), null);
        assert.deepEqual(await waitsSince({}, { now: DECEMBER, records }), DECEMBER);
        assert.equal(await waitsSince({}, { now: aMomentBefore, records }), null);
    });

    test('is no day where no run makes the step', async () => {
        const records = async () => [A_MOVE_ON(DECEMBER)];

        assert.deepEqual(await waitsSince({}, { records }), DECEMBER);
        assert.equal(await waitsSince({ status: 'TRIAL' }, { records }), null);
        assert.equal(await waitsSince({ ...A_CHANGE, status: 'TRIAL' }), null);
        assert.equal(await waitsSince(A_CHANGE, { changes: null }), null);
        const namesNobody = { findDuePendingPlanChanges: async () => [] };
        assert.equal(await waitsSince(A_CHANGE, { changes: namesNobody }), null);
        assert.equal(await waitsSince({}, { records, retirements: null }), null);
        assert.equal(await waitsSince({}, { records, inForce: async () => false }), null);
    });

    test('is the day of a change without a contract too, which its run makes, but not of a move', async () => {
        const inForce = async () => false;
        const records = async () => [A_MOVE_ON(utc('2026-11-30'))];
        const areStillToCome = true;

        assert.deepEqual(await dueSteps(A_CHANGE, { inForce, records }), {
            waitedForSince: DECEMBER,
            areStillToCome,
        });
        assert.deepEqual(await dueSteps({}, { inForce, records }), {
            waitedForSince: null,
            areStillToCome,
        });
    });

    test('is that day too in an installation that keeps no contracts', async () => {
        assert.deepEqual(await waitsSince(A_CHANGE, { inForce: null }), DECEMBER);
    });

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('asks the application which changes are due once for however many tenants a run comes to', async () => {
        let asked = 0;
        const changes = {
            findDuePendingPlanChanges: async () => ((asked += 1), [{ tenantId: 't1' }]),
        };
        const isKept = { listForSubscription: async () => [] };
        const service = new PlanStepsWaitedForService(
            { timeZone: 'UTC' },
            changes,
            RETIREMENTS,
            isKept,
            null,
        );
        const named = service.namedBy(THE_FIFTEENTH);
        const sinceWhen = async (tenantId) => {
            const sub = { ...A_CHANGE, id: `sub-of-${tenantId}`, status: 'ACTIVE' };
            const due = await service.dueStepsOf(tenantId, sub, THE_FIFTEENTH, named);
            return due.waitedForSince;
        };

        assert.deepEqual([await sinceWhen('t1'), await sinceWhen('t2')], [DECEMBER, null]);
        assert.equal(asked, 1);
    });

    test('is refused, not answered as none, where it cannot be read', async () => {
        const down = async () => {
            throw DOWN();
        };

        await assert.rejects(waitsSince(A_CHANGE, { records: down }), DOWN());
        await assert.rejects(waitsSince(A_CHANGE, { inForce: down }), DOWN());
    });
});
