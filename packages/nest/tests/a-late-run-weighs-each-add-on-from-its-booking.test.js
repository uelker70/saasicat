// A tenant on STANDARD at 49 a month with an add-on, whose plan changes on 1
// December 2026: a retirement moves them onto a replacement, or a change they
// scheduled comes due. The run that makes it comes on the 16th, and on the 15th
// they booked an add-on, or ended theirs at once. They pay what they would have
// paid had the run come on the day, and get back of an add-on what it still
// cost, once.
//
// The routes, the runs, the account and the end of a booking are the platform's
// own; the stores are kept in memory. December has 31 days, and 17 of them are
// left at nine o'clock on the 15th.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, NOVEMBER, ON_SALE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { invoiceAt } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, credits, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const ON_THE_DAY = at('2026-12-01T00:15');
const TWO_WEEKS_LATE = at('2026-12-16T00:15');
const THE_FIFTEENTH = at('2026-12-15T09:00');
const THE_TWENTIETH = at('2026-12-20T09:00');
const AT_NEW_YEAR = at('2026-12-31T00:15');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY];

/** 15 a month. */
const { dms: DMS, dmsPlus: DMS_WITH_STORAGE } = ADD_ONS;
/** 25 a month, and holds everything DMS does. */
const PLUS = addOn('bv-plus', 'Plus', ['DMS', 'PLUS'], 25);
/** 15 a month, held whole only by a plan with DMS and Planner together. */
const OFFICE = addOn('bv-office', 'Office', ['DMS', 'CALENDAR'], 15);
const PLANNER = addOn('bv-planner', 'Planner', ['CALENDAR', 'PLAN'], 10);

const retiredOnto =
    (version, from = DECEMBER) =>
    (tenant) =>
        tenant.tellsOfTheRetirement('pv-standard', version, from);
const scheduled = (plan, version) => (tenant) =>
    tenant.schedule({ plan, names: version, at: DECEMBER });

const DUE = {
    'a move onto 52 with DMS': retiredOnto('pv-standard-5'),
    'a move onto 52 with DMS on the 10th': retiredOnto('pv-standard-5', at('2026-12-10T00:00')),
    'a move onto 52 without DMS': retiredOnto('pv-standard-3'),
    'a move onto BUSINESS at 99 with DMS': retiredOnto('pv-business'),
    'a change to 52 with DMS': scheduled('STANDARD', 'pv-standard-5'),
    'a change to 52 without DMS': scheduled('STANDARD', 'pv-standard-3'),
    'a change to BUSINESS at 99 with DMS': scheduled('BUSINESS', 'pv-business'),
};

const runs = async (tenant, now) => {
    tenant.at(now);
    await tenant.runsTheMoves(now);
    await tenant.run(now);
};

/**
 * That tenant with `addOns`, whose `due` is made by the run at `madeAt`, and who
 * does `acts` on the 15th; renewed each month after the runs of its first day.
 */
async function aTenant(t, { due, addOns = [DMS], acts = async () => {}, madeAt }) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: [PLUS, OFFICE, PLANNER],
    });
    tenant.at(at('2026-11-16T09:00'));
    await DUE[due](tenant);
    const isLate = madeAt > THE_FIFTEENTH;
    if (!isLate) await runs(tenant, madeAt);
    tenant.at(at('2026-12-01T03:00'));
    await tenant.account.renew(new Date());
    tenant.at(THE_FIFTEENTH);
    await acts(tenant);
    if (isLate) await runs(tenant, madeAt);
    return tenant;
}

const books = (version) => (tenant) => tenant.booksPastWhatIsDue(version);
/** Books what ends another add-on: asked again, for what is due is made first. */
const booksAskedAgain = (version) => async (tenant) => {
    await assert.rejects(tenant.book(version), refusedWith('SUBSCRIPTION_CHANGED'));
    await tenant.book(version);
};
const endsDmsAtOnce = (tenant) =>
    endsAtOnceUnder(tenant, { featureKey: 'DMS', endsAddOn: true, from: DECEMBER }).endsIt();
const bookingOf = ({ account }, version) =>
    account.bookings.find((one) => one.bundleVersionId === version.id);

for (const [due, months] of [
    ['a move onto 52 with DMS', [64, 65.71, 77]],
    ['a move onto 52 without DMS', [64, 72.48, 77]],
    ['a move onto BUSINESS at 99 with DMS', [64, 112.71, 124]],
    ['a change to 52 with DMS', [64, 65.71, 77]],
    ['a change to 52 without DMS', [64, 72.48, 77]],
    ['a change to BUSINESS at 99 with DMS', [64, 112.71, 124]],
]) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    describe(`Plus, which holds DMS, booked after the date of ${due}`, () => {
        for (const [when, madeAt, acts] of [
            ['on the day', ON_THE_DAY, books(PLUS)],
            ['by the booking, two weeks late', TWO_WEEKS_LATE, booksAskedAgain(PLUS)],
        ]) {
            test(`costs what it does on the day: made ${when}`, async (t) => {
                const tenant = await aTenant(t, { due, acts, madeAt });

                assert.deepEqual(await tenant.chargedBy(MONTHS), months);
                const endsOn = due.includes('without')
                    ? bookingOf(tenant, PLUS).startedAt
                    : DECEMBER;
                assert.deepEqual(bookingOf(tenant, DMS).canceledEffectiveAt, endsOn);
                assert.equal(bookingOf(tenant, PLUS).canceledAt, null);
            });
        }
    });
}

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    describe(`an add-on that ${due} holds only with one booked after its date`, () => {
        for (const [when, madeAt] of [
            ['on the day', ON_THE_DAY],
            ['two weeks late', TWO_WEEKS_LATE],
        ]) {
            test(`ends as that one is booked: made ${when}`, async (t) => {
                const tenant = await aTenant(t, {
                    due,
                    addOns: [OFFICE],
                    acts: books(PLANNER),
                    madeAt,
                });

                // 52, Office to the 15th at 6.77 and Planner from then at 5.48.
                assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 64.25, 62]);
                assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_FIFTEENTH);
            });
        }
    });
}

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    describe(`add-ons booked after the date of ${due}`, () => {
        test('count each from its own booking: one is held whole with the next', async (t) => {
            const booksBoth = async (tenant) => {
                await tenant.booksPastWhatIsDue(OFFICE);
                tenant.at(THE_TWENTIETH);
                await tenant.booksPastWhatIsDue(PLANNER);
            };
            const late = await aTenant(t, {
                due,
                addOns: [],
                acts: booksBoth,
                madeAt: AT_NEW_YEAR,
            });

            assert.deepEqual(bookingOf(late, OFFICE).canceledEffectiveAt, THE_TWENTIETH);
            // Office for 5 of 31 days at 2.42, Planner for 12 at 3.87.
            assert.deepEqual(await late.chargedBy(MONTHS), [49, 58.29, 62]);
        });

        test('end none where one was cancelled since, which is gone on a day of its own', async (t) => {
            const cancelsAgain = async (tenant) => {
                await tenant.booksPastWhatIsDue(PLANNER);
                await tenant.endsAddOn(PLANNER);
            };
            const late = await aTenant(t, {
                due,
                addOns: [OFFICE],
                acts: cancelsAgain,
                madeAt: TWO_WEEKS_LATE,
            });

            assert.equal(bookingOf(late, OFFICE).canceledAt, null);
            assert.equal(late.account.subscription.planVersion.id, 'pv-standard-5');
        });

        for (const [what, version, endsAt] of [
            ['end where the plan holds them, as they were booked', DMS, THE_FIFTEENTH],
            ['run on where they add to a quota', DMS_WITH_STORAGE, null],
        ]) {
            test(what, async (t) => {
                const late = await aTenant(t, {
                    due,
                    addOns: [],
                    acts: books(version),
                    madeAt: TWO_WEEKS_LATE,
                });

                assert.equal(late.account.subscription.planVersion.id, 'pv-standard-5');
                assert.deepEqual(bookingOf(late, version).canceledEffectiveAt, endsAt);
            });
        }
    });
}

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
test('the contract of a late change names an add-on for the days it ran, and when it ended', async (t) => {
    const tenant = await aTenant(t, {
        due: 'a change to 52 with DMS',
        addOns: [OFFICE],
        acts: books(PLANNER),
        madeAt: TWO_WEEKS_LATE,
    });

    const { lineItems, priceSnapshot } = await tenant.contractAt(new Date());
    const { id } = bookingOf(tenant, OFFICE);
    assert.deepEqual(
        lineItems.map(({ sourceKey, priceNet }) => [sourceKey, priceNet]),
        [
            ['STANDARD', 52],
            ['OFFICE', 15],
            ['PLANNER', 10],
            [`covered-add-on:${id}:${THE_FIFTEENTH.toISOString()}`, 0],
        ],
    );
    // The totals state every line, Office's among them; the account charges it to the 15th.
    assert.equal(priceSnapshot.totalNet, 77);
    assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 64.25, 62]);
});

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test(`an add-on ended as of a later booking is credited as of then, not on the invoice of ${due}`, async (t) => {
        const tenant = await aTenant(t, {
            due,
            addOns: [OFFICE],
            acts: books(PLANNER),
            madeAt: TWO_WEEKS_LATE,
        });

        const contract = await tenant.contractAt(new Date());
        assert.deepEqual(invoiceAt(tenant.account, contract, THE_FIFTEENTH), {
            charges: [['credit', 'bundle', -8.23]],
            totalNet: -8.23,
        });
    });
}

for (const [due, month] of [
    ['a move onto 52 with DMS', 52],
    ['a move onto BUSINESS at 99 with DMS', 99],
]) {
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    describe(`DMS ended at once after the date of ${due}, which includes it`, () => {
        test('ended with the move, which is made first, and costs nothing from then', async (t) => {
            const acts = (tenant) =>
                assert.rejects(endsDmsAtOnce(tenant), refusedWith('CANCELLATION_TERMS_CHANGED'));
            const tenant = await aTenant(t, { due, acts, madeAt: TWO_WEEKS_LATE });

            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, month, month]);
            assert.deepEqual(bookingOf(tenant, DMS).canceledEffectiveAt, DECEMBER);
        });
    });
}

// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('a period of DMS credited in part at the first of two ends', () => {
    test('gets the rest of what it cost at the second, and nothing from the runs after', async (t) => {
        const tenant = await aTenant(t, {
            due: 'a move onto 52 with DMS on the 10th',
            acts: async (one) => {
                one.beforeAMoveLocks(() => {
                    throw new Error('the store is down');
                });
                await endsDmsAtOnce(one);
                one.beforeAMoveLocks(() => {});
            },
            madeAt: TWO_WEEKS_LATE,
        });
        const { id } = bookingOf(tenant, DMS);
        // Of December, paid before the 10th: 17 of 31 days from the 15th, and 5
        // more once the move has ended it on the 10th.
        const credited = [
            [id, -8.23],
            [id, -2.42],
        ];

        assert.deepEqual(credits(tenant.account), credited);
        await runs(tenant, at('2026-12-17T00:15'));
        await tenant.account.charge(new Date());
        assert.deepEqual(credits(tenant.account), credited);
    });
});

// A move on 1 December and a change the tenant scheduled for a day after it,
// both waiting for a run while they book Planner beside Office.

const THE_SECOND = at('2026-12-02T00:00');
const FEBRUARY = at('2027-02-01T00:00');

const makesTheMoves = (tenant) => tenant.runsTheMoves(new Date());
const makesTheChanges = (tenant) => tenant.run(new Date());
const makesBoth = async (tenant) => {
    await makesTheMoves(tenant);
    await makesTheChanges(tenant);
    // A move that waited for the change is made by the next run.
    await makesTheMoves(tenant);
};
const minutesAfter = (moment, minutes) => new Date(moment.getTime() + minutes * 60_000);
const aDayAfter = (moment) => minutesAfter(moment, 24 * 60);

/** The steps of the tenant and the jobs, each as `[moment, step]`, by who makes both steps when. */
const ordersOf = (first, second, booked) => ({
    'each on its day': [
        [minutesAfter(first, 15), makesBoth],
        [minutesAfter(second, 15), makesBoth],
    ],
    'both late, the moves first': [[aDayAfter(booked), makesBoth]],
    'both late, by the run of the changes': [[aDayAfter(booked), makesTheChanges]],
    'both late, the changes a day after the moves': [
        [aDayAfter(booked), makesTheMoves],
        [aDayAfter(aDayAfter(booked)), makesBoth],
    ],
});
const LATE = [[TWO_WEEKS_LATE, makesBoth]];

/**
 * That tenant with Office, moved onto `replacement` from `movesOn`, who
 * scheduled `change` and books Planner at `booked`, `steps` taken beside it;
 * renewed at the first night of each month.
 */
async function aTenantWithBothDue(
    t,
    {
        replacement = 'pv-standard-5',
        movesOn = DECEMBER,
        change,
        booked = THE_FIFTEENTH,
        steps,
        ...options
    },
) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns: [OFFICE],
        heals: true,
        alsoSold: [OFFICE, PLANNER],
        ...options,
    });
    tenant.at(at('2026-11-16T09:00'));
    await tenant.tellsOfTheRetirement('pv-standard', replacement, movesOn);
    tenant.schedule(change);
    const renewal = (start) => [
        minutesAfter(start, 180),
        ({ account }) => account.renew(new Date()),
    ];
    const timeline = [
        ...steps,
        renewal(DECEMBER),
        ...(booked > JANUARY ? [renewal(JANUARY)] : []),
        [booked, books(PLANNER)],
    ].sort(([a], [b]) => a - b);
    for (const [moment, step] of timeline) {
        tenant.at(moment);
        await step(tenant);
    }
    return tenant;
}

const TO_ECO = { plan: 'ECO', names: 'pv-eco' };
const TO_52_WITHOUT_DMS = { plan: 'STANDARD', names: 'pv-standard-3' };
const TO_52_WITH_DMS = { plan: 'STANDARD', names: 'pv-standard-5' };
const TO_BUSINESS = { plan: 'BUSINESS', names: 'pv-business' };
const TO_THE_MONTH = { plan: 'STANDARD', names: null };
const IN_JANUARY = at('2027-01-15T09:00');

for (const [what, { replacement, change, endsOn = null, months }] of Object.entries({
    'a move onto 52 with DMS and a change to ECO, without it': {
        replacement: 'pv-standard-5',
        change: TO_ECO,
        months: [64, 67, 49.48, 54],
    },
    'a move onto 52 with DMS and a change to a version at 52 without it': {
        replacement: 'pv-standard-5',
        change: TO_52_WITHOUT_DMS,
        months: [64, 67, 72.48, 77],
    },
    'a move onto 52 without DMS and a change to a version at 52 with it': {
        replacement: 'pv-standard-3',
        change: TO_52_WITH_DMS,
        endsOn: IN_JANUARY,
        months: [64, 67, 64.25, 62],
    },
    'a move onto 52 without DMS and a change to BUSINESS, which includes Office': {
        replacement: 'pv-standard-3',
        change: TO_BUSINESS,
        endsOn: JANUARY,
        months: [64, 67, 104.48, 109],
    },
})) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    describe(`an add-on booked after the dates of ${what}`, () => {
        for (const [order, steps] of Object.entries(ordersOf(DECEMBER, JANUARY, IN_JANUARY))) {
            test(`counts beside the plan of the change alone: made ${order}`, async (t) => {
                const tenant = await aTenantWithBothDue(t, {
                    replacement,
                    change: { ...change, at: JANUARY },
                    booked: IN_JANUARY,
                    steps,
                });

                assert.deepEqual(await tenant.chargedBy([...MONTHS, FEBRUARY]), months);
                assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, endsOn);
                assert.equal(bookingOf(tenant, PLANNER).canceledAt, null);
                assert.equal(tenant.account.subscription.planVersion.id, change.names);
            });
        }
    });
}

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('Planner booked while a move of 1 December and a change to ECO of the 2nd are due', () => {
    for (const [order, steps] of Object.entries(ordersOf(DECEMBER, THE_SECOND, THE_FIFTEENTH))) {
        test(`leaves Office running, and a month costs 54: made ${order}`, async (t) => {
            const tenant = await aTenantWithBothDue(t, {
                change: { ...TO_ECO, at: THE_SECOND },
                steps,
            });

            assert.equal((await tenant.chargedBy([...MONTHS, FEBRUARY])).at(-1), 54);
            assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
        });
    }

    for (const [when, booked, endsOn] of [
        ['a millisecond before the change: the move ends Office', -1, 'as booked'],
        ['at the moment of the change: Office runs on', 0, null],
    ]) {
        test(`booked ${when}`, async (t) => {
            const moment = new Date(THE_SECOND.getTime() + booked);
            const tenant = await aTenantWithBothDue(t, {
                change: { ...TO_ECO, at: THE_SECOND },
                booked: moment,
                steps: LATE,
            });

            assert.deepEqual(
                bookingOf(tenant, OFFICE).canceledEffectiveAt,
                endsOn === 'as booked' ? moment : null,
            );
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-eco');
        });
    }
});

/** Declared once December has begun, and before the change of the 2nd is due. */
const cancels = [at('2026-12-01T09:00'), (tenant) => tenant.cancels()];

for (const [what, options] of Object.entries({
    'a change of the rhythm alone, due after it': {
        cycle: 'YEARLY',
        change: { ...TO_THE_MONTH, at: THE_SECOND },
    },
    'a change of the rhythm alone, due before it': {
        cycle: 'YEARLY',
        movesOn: THE_SECOND,
        change: { ...TO_THE_MONTH, at: DECEMBER },
    },
    'a change to a year of ECO their cancellation settles': {
        change: { ...TO_ECO, cycle: 'YEARLY', at: THE_SECOND },
        acts: [cancels],
    },
    'a change to ECO no run of the installation makes': {
        change: { ...TO_ECO, at: THE_SECOND },
        scheduledChangesAreMade: false,
    },
})) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    describe(`a move beside ${what}`, () => {
        for (const [when, steps] of [
            ['on the day', ordersOf(DECEMBER, THE_SECOND, THE_FIFTEENTH)['each on its day']],
            ['two weeks late', LATE],
        ]) {
            test(`weighs every booking since: made ${when}`, async (t) => {
                const { acts = [], ...both } = options;
                const isMadeByNobody = both.scheduledChangesAreMade === false;
                const tenant = await aTenantWithBothDue(t, {
                    ...both,
                    steps: [
                        ...acts,
                        ...steps.map(([moment, run]) => [
                            moment,
                            isMadeByNobody ? makesTheMoves : run,
                        ]),
                    ],
                });

                assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_FIFTEENTH);
                assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-5');
            });
        }
    });
}

const A_MINUTE_LATER = minutesAfter(THE_TWENTIETH, 1);
const THE_TWENTY_FIRST = at('2026-12-21T09:00');
const THE_TWENTY_SECOND = at('2026-12-22T09:00');
/** Asks for `plan` on the 20th, and again at `confirmsAt` where what was due had to be made first. */
const changesTo = (plan, confirmsAt) => async (tenant) => {
    if (confirmsAt > THE_TWENTIETH) {
        await assert.rejects(tenant.change(plan), refusedWith('SUBSCRIPTION_CHANGED'));
        tenant.at(confirmsAt);
    }
    await tenant.change(plan);
};
/** Activates STANDARD on the 20th, and again at `confirmsAt` where what was due had to be made first. */
const activatesStandard = (confirmsAt) => async (tenant) => {
    if (confirmsAt > THE_TWENTIETH) {
        await assert.rejects(tenant.activates('STANDARD'), refusedWith('SUBSCRIPTION_CHANGED'));
        tenant.at(confirmsAt);
    }
    await tenant.activates('STANDARD');
};
/** What the months cost once the change they chose for the new year is made. */
const chargedFromNewYear = async (tenant) => {
    await tenant.run(minutesAfter(JANUARY, 15));
    return tenant.chargedBy(MONTHS);
};

/** Who makes the move of 1 December while the change to ECO of the 2nd is made by no run. */
const MOVED_BY = {
    'a late run made the move': { steps: LATE, chosenAt: THE_TWENTIETH },
    'their click makes the move': { steps: [], chosenAt: A_MINUTE_LATER },
};

/** A query of the application that names no change to ECO, so that no run makes one. */
const allButEco = (found) => found.filter(({ pendingPlan }) => pendingPlan !== 'ECO');
/** That tenant on 20 December, who does `act` while no run makes the change to ECO. */
const actsWhileNoRunMakesEco = (t, { steps, act, ...options }) =>
    aTenantWithBothDue(t, {
        change: { ...TO_ECO, at: THE_SECOND },
        names: allButEco,
        steps: [...steps, [THE_TWENTIETH, act]],
        ...options,
    });

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a click on BUSINESS that changes nothing, while the change to ECO is still to come', () => {
    for (const [what, click] of [
        [
            'a late run made the move, and the store fails at the click',
            async (tenant) => {
                tenant.failAt('change', new Error('the store is down'));
                await assert.rejects(
                    tenant.change('BUSINESS'),
                    refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
                );
            },
        ],
        [
            'the click makes the move, and they do not confirm what it asks again',
            (tenant) =>
                assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED')),
        ],
    ]) {
        test(`leaves Office running, and a month costs 54: ${what}`, async (t) => {
            const tenant = await aTenantWithBothDue(t, {
                change: { ...TO_ECO, at: THE_SECOND },
                // The query of the application names no change before January.
                names: (found, now) => (now < JANUARY ? [] : found),
                steps: [...(what.startsWith('a late run') ? LATE : []), [THE_TWENTIETH, click]],
            });
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-5');

            await tenant.run(minutesAfter(JANUARY, 15));

            assert.equal(tenant.account.subscription.planVersion.id, 'pv-eco');
            assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
            assert.equal((await tenant.chargedBy([...MONTHS, FEBRUARY])).at(-1), 54);
        });
    }
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a tenant who takes the place of a due change that no run makes', () => {
    for (const [what, { steps, chosenAt }] of Object.entries(MOVED_BY)) {
        for (const [does, plan, months, bound] of [
            ['changes to BUSINESS', 'BUSINESS', [64, 84.86, 109], 'pv-business'],
            ['stays on STANDARD', 'STANDARD', [64, 66.67, 62], 'pv-standard-5'],
        ]) {
            test(`pays Office until they choose: ${what}, and the tenant ${does}`, async (t) => {
                const tenant = await actsWhileNoRunMakesEco(t, {
                    steps,
                    act: changesTo(plan, chosenAt),
                });

                assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, chosenAt);
                assert.equal(bookingOf(tenant, PLANNER).canceledAt, null);
                assert.deepEqual(await chargedFromNewYear(tenant), months);
                assert.equal(tenant.account.subscription.planVersion.id, bound);
            });
        }
    }

    for (const [what, { steps, chosenAt }] of Object.entries(MOVED_BY)) {
        test(`pays Office until they choose ECO again and then STANDARD after all: ${what}`, async (t) => {
            const tenant = await actsWhileNoRunMakesEco(t, {
                steps: [...steps, [THE_TWENTY_FIRST, ({ change }) => change('STANDARD')]],
                act: changesTo('ECO', chosenAt),
            });

            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_TWENTY_FIRST);
            assert.equal(bookingOf(tenant, PLANNER).canceledAt, null);
            assert.deepEqual(await chargedFromNewYear(tenant), [64, 67.16, 62]);
        });
    }

    for (const [what, plans, endsAt] of [
        ['ECO twice, then STANDARD', ['ECO', 'ECO', 'STANDARD'], THE_TWENTY_SECOND],
        ['STANDARD between two times ECO', ['ECO', 'STANDARD', 'ECO'], THE_TWENTY_FIRST],
        ['ECO each time', ['ECO', 'ECO', 'ECO'], null],
    ]) {
        test(`has Office weighed at each choice: ${what}`, async (t) => {
            const [first, second, third] = plans.map(
                (plan) =>
                    ({ change }) =>
                        change(plan),
            );
            const tenant = await actsWhileNoRunMakesEco(t, {
                steps: [...LATE, [THE_TWENTY_FIRST, second], [THE_TWENTY_SECOND, third]],
                act: first,
            });

            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, endsAt);
            assert.equal(bookingOf(tenant, PLANNER).canceledAt, null);
        });
    }

    for (const [what, cancelsOne, endsOn] of [
        [
            'Planner, which includes it with the plan, is cancelled for later',
            ({ endsAddOn }) => endsAddOn(PLANNER),
            null,
        ],
        [
            'its own end is declared, and the store brings none forward',
            async ({ endsAddOn, platform }) => {
                await endsAddOn(OFFICE);
                delete platform.bookings.endNow;
            },
            JANUARY,
        ],
    ]) {
        test(`keeps Office to its own day at every choice: ${what}`, async (t) => {
            const tenant = await actsWhileNoRunMakesEco(t, {
                steps: [...LATE, [THE_TWENTY_FIRST, ({ change }) => change('STANDARD')]],
                async act(asked) {
                    await asked.change('ECO');
                    await cancelsOne(asked);
                },
            });

            assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD');
            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, endsOn);
        });
    }

    test('has Office weighed at the next choice where the store failed at the one before', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: [...LATE, [THE_TWENTY_FIRST, ({ change }) => change('STANDARD')]],
            async act(asked) {
                asked.failAt('end', new Error('the store is down'));
                await asked.change('STANDARD');
                assert.equal(bookingOf(asked, OFFICE).canceledAt, null);
            },
        });

        assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_TWENTY_FIRST);
        assert.deepEqual(await chargedFromNewYear(tenant), [64, 67.16, 62]);
    });

    test('has Office weighed where they activate the version they are on after the store failed at a choice', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: [...LATE, [THE_TWENTY_FIRST, ({ activates }) => activates('STANDARD')]],
            onSale: { ...ON_SALE, STANDARD: 'pv-standard-5' },
            async act(asked) {
                asked.failAt('end', new Error('the store is down'));
                await asked.change('STANDARD');
                assert.equal(bookingOf(asked, OFFICE).canceledAt, null);
            },
        });

        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-5');
        assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_TWENTY_FIRST);
        assert.equal(bookingOf(tenant, PLANNER).canceledAt, null);
        assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, OFFICE).id, -5.32]]);
    });

    for (const [what, options] of Object.entries({
        'in place of ECO due': { steps: LATE },
        'in place of ECO chosen again': {
            steps: [...LATE, [at('2026-12-18T09:00'), ({ change }) => change('ECO')]],
        },
        'before any run made the move, asked again': { steps: [], chosenAt: A_MINUTE_LATER },
    })) {
        test(`pays Office until they activate the plan they stay on: ${what}`, async (t) => {
            const { chosenAt = THE_TWENTIETH } = options;
            const tenant = await actsWhileNoRunMakesEco(t, {
                ...options,
                onSale: { ...ON_SALE, STANDARD: 'pv-standard-5' },
                act: activatesStandard(chosenAt),
            });

            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-5');
            assert.equal(tenant.account.subscription.pendingPlan, null);
            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, chosenAt);
            assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, OFFICE).id, -5.81]]);
        });
    }

    for (const [what, options] of Object.entries({
        'on a version at 47 on sale since, with DMS as well': {
            onSale: { ...ON_SALE, STANDARD: 'pv-standard-2' },
        },
        'a day before the date of the move, onto the replacement': {
            onSale: { ...ON_SALE, STANDARD: 'pv-standard-5' },
            movesOn: at('2026-12-21T00:00'),
        },
    })) {
        test(`pays Office until they activate the plan they stay on, ${what}`, async (t) => {
            const tenant = await actsWhileNoRunMakesEco(t, {
                steps: options.movesOn ? [] : LATE,
                ...options,
                act: ({ activates }) => activates('STANDARD'),
            });

            assert.equal(tenant.account.subscription.planVersion.id, options.onSale.STANDARD);
            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_TWENTIETH);
            assert.deepEqual(credits(tenant.account), [[bookingOf(tenant, OFFICE).id, -5.81]]);
        });
    }

    for (const [rhythm, cycle, months, endsOn] of [
        ['a month', 'MONTHLY', [64, 67.16, 0], JANUARY],
        ['a year', 'YEARLY', [505, 15.16, 10], at('2027-11-01T00:00')],
    ]) {
        test(`pays Office until their cancellation settles the change to ECO they chose again: by ${rhythm}`, async (t) => {
            const tenant = await actsWhileNoRunMakesEco(t, {
                cycle,
                steps: [...LATE, [THE_TWENTY_FIRST, ({ cancels }) => cancels()]],
                act: ({ change }) => change('ECO', cycle),
            });

            assert.deepEqual(tenant.account.subscription.canceledEffectiveAt, endsOn);
            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_TWENTY_FIRST);
            assert.deepEqual((await tenant.contractAt(new Date())).effectiveUntil, endsOn);
            assert.deepEqual(await tenant.chargedBy(MONTHS), months);
        });
    }

    test('has Office weighed by ECO where their cancellation lands after it: none ends', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: LATE,
            act: ({ cancels }) => cancels(),
        });

        assert.notEqual(tenant.account.subscription.canceledEffectiveAt, null);
        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
    });

    test('has Office weighed by the change they schedule in its place: none ends for ECO', async (t) => {
        let isRead = false;
        const tenant = await aTenantWithBothDue(t, {
            change: { ...TO_ECO, at: THE_SECOND },
            names: (found) => (isRead ? found : []),
            steps: [...LATE, [THE_TWENTIETH, ({ change }) => change('ECO')]],
        });
        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
        isRead = true;

        assert.deepEqual(await chargedFromNewYear(tenant), [64, 72.48, 54]);
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-eco');
        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
    });

    test('pays Office to the booking that ends it where the move was made on the day', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: ordersOf(DECEMBER, THE_SECOND, THE_FIFTEENTH)['each on its day'],
            act: ({ change }) => change('BUSINESS'),
        });

        assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_FIFTEENTH);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 82.44, 109]);
    });

    for (const place of ['end', 'record', 'contract']) {
        test(`pays Office on where the store fails as they stay, at the ${place}, and is not held up`, async (t) => {
            const tenant = await actsWhileNoRunMakesEco(t, {
                steps: LATE,
                async act(asked) {
                    asked.failAt(place, new Error('the store is down'));
                    assert.equal((await asked.change('STANDARD')).immediate, false);
                },
            });

            assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
            assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD');
            assert.deepEqual(await chargedFromNewYear(tenant), [64, 72.48, 77]);
        });
    }

    test('keeps Office where another request cancels Planner as it is weighed', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: LATE,
            async act(asked) {
                const before = asked.moveAttempts();
                asked.beforeAMoveLocks(async (attempt) => {
                    if (attempt === before + 1) await asked.endsAddOn(PLANNER);
                });
                await asked.change('STANDARD');
                // Decided again, nothing ends, and no lock is taken for that.
                assert.equal(asked.moveAttempts(), before + 1);
            },
        });

        assert.deepEqual(bookingOf(tenant, PLANNER).canceledEffectiveAt, JANUARY);
        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
    });

    test('keeps every add-on the plan they stay on does not include', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            replacement: 'pv-standard-3',
            steps: LATE,
            act: ({ change }) => change('STANDARD'),
        });

        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
        assert.deepEqual(await chargedFromNewYear(tenant), [64, 72.48, 77]);
    });

    test('has no add-on ended by the end of the subscription, which ends them all', async (t) => {
        const tenant = await actsWhileNoRunMakesEco(t, {
            steps: [],
            async act(asked) {
                const { endsIt } = endsAtOnceUnder(asked, { featureKey: 'BASIC', from: DECEMBER });
                await assert.rejects(endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
                await endsIt();
            },
        });

        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
        assert.equal(tenant.account.subscription.status, 'CANCELED');
    });
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
test('a choice refused for the change that could not be made weighs nothing left to it', async (t) => {
    const tenant = await aTenantWithBothDue(t, {
        change: { ...TO_ECO, at: THE_SECOND },
        steps: [
            ...LATE,
            [
                THE_TWENTIETH,
                async (asked) => {
                    asked.losesTheVersion('pv-eco');
                    const locks = asked.moveAttempts();
                    const before = await asked.stands();
                    await assert.rejects(
                        asked.change('STANDARD'),
                        refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
                    );
                    assert.deepEqual(await asked.stands(), before);
                    assert.equal(asked.moveAttempts(), locks);
                },
            ],
        ],
        names: (found, now) => (now < THE_TWENTIETH ? [] : found),
    });

    assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
test('nothing left to a change is weighed while that change is still to come', async (t) => {
    const tenant = await actsWhileNoRunMakesEco(t, { steps: LATE, act: async () => {} });
    const before = await tenant.stands();

    await tenant.ports.dueMoves.weighWhatWasLeftToAChange('t1', new Date());

    assert.deepEqual(await tenant.stands(), before);
});

const MOVED_ON_THE_DAY = [minutesAfter(DECEMBER, 15), makesTheMoves];
const TO_ECO_IN_JANUARY = { ...TO_ECO, at: JANUARY };
const NOTHING_SCHEDULED = { plan: null, names: null, at: null };

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('a choice in place of a change that was never due', () => {
    for (const [what, addOns, change] of [
        ['Planner, which ended Office as it was booked', [OFFICE], TO_ECO_IN_JANUARY],
        ['Storage, which adds to a quota', [DMS_WITH_STORAGE], TO_ECO_IN_JANUARY],
        ['Storage, with nothing scheduled at all', [DMS_WITH_STORAGE], NOTHING_SCHEDULED],
    ]) {
        test(`ends nothing and takes no lock for it: ${what}`, async (t) => {
            const chooses = async (tenant) => {
                const { subscription: _before, ...stood } = await tenant.stands();
                const locks = tenant.moveAttempts();
                await tenant.change('STANDARD');

                const { subscription, ...stands } = await tenant.stands();
                assert.equal(subscription.pendingPlan, 'STANDARD');
                assert.deepEqual(stands, stood);
                assert.equal(tenant.moveAttempts(), locks);
            };
            await aTenantWithBothDue(t, {
                addOns,
                alsoSold: [OFFICE, PLANNER, DMS_WITH_STORAGE],
                change,
                steps: [MOVED_ON_THE_DAY, [THE_TWENTIETH, chooses]],
            });
        });
    }

    test('is made where the installation retires no versions', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            addOns: [OFFICE],
            heals: true,
            alsoSold: [OFFICE],
            versionsAreRetired: false,
        });
        tenant.at(THE_TWENTIETH);
        await tenant.change('ECO');
        await tenant.change('STANDARD');

        assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD');
        assert.equal(bookingOf(tenant, OFFICE).canceledAt, null);
    });
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('ECO chosen again for the new year, with the move of 1 December made before it', () => {
    for (const [what, steps] of Object.entries({
        'on the day': [MOVED_ON_THE_DAY, [THE_TWENTIETH, ({ change }) => change('ECO')]],
        'by a run on the 25th, where the store failed at their click': [
            [
                THE_TWENTIETH,
                async (tenant) => {
                    tenant.failAt('contract', new Error('the store is down'));
                    await tenant.change('ECO');
                    assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');
                },
            ],
            [at('2026-12-25T00:15'), makesTheMoves],
        ],
    })) {
        test(`ends Office with the booking of Planner: made ${what}`, async (t) => {
            const tenant = await aTenantWithBothDue(t, {
                change: { ...TO_ECO, at: THE_SECOND },
                names: (found, now) => (now < JANUARY ? [] : found),
                steps,
            });
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-5');
            assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_FIFTEENTH);
            await tenant.run(minutesAfter(JANUARY, 15));

            assert.deepEqual(await tenant.chargedBy([...MONTHS, FEBRUARY]), [64, 64.25, 39, 39]);
        });
    }
});

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
test('nothing left to a change is weighed once the subscription has ended', async (t) => {
    const tenant = await actsWhileNoRunMakesEco(t, {
        steps: LATE,
        async act(asked) {
            asked.failAt('end', new Error('the store is down'));
            await asked.change('STANDARD');
        },
    });
    tenant.at(THE_TWENTY_FIRST);
    await endsAtOnceUnder(tenant, { featureKey: 'BASIC', from: DECEMBER }).endsIt();
    const before = await tenant.stands();
    assert.equal(before.subscription.status, 'CANCELED');

    const errors = t.mock.method(Logger.prototype, 'error', () => {});
    await tenant.ports.dueMoves.weighWhatWasLeftToAChange('t1', new Date());

    assert.deepEqual(await tenant.stands(), before);
    assert.equal(errors.mock.callCount(), 0);
});
