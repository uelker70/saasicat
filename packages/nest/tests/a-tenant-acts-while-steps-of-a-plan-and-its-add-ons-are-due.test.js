// A tenant pays 49 a month for STANDARD since November, with an add-on beside
// it. On 1 December a step of the add-on fell due, of the plan, or of both, and
// no job of the platform came. On 15 December the tenant does something. All of
// it is made first, in the order of the dates; what they were shown no longer
// stands, so they are asked again, once, however much was due. The month then
// costs what it costs where every job came on its day.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { answerTo, byMonth, recorded } from './helpers/a-choice-beside-a-due-change.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { utc } from './helpers/charge-journal.js';
import { addOn } from './helpers/covered-add-ons.js';
import {
    BUSINESS,
    DMS,
    DMS_10,
    DMS_20,
    DMS_30,
    ECO,
    PACK,
    PACK_13,
    PLUS,
    STANDARD_3,
    STANDARD_5,
    asked,
    failing,
    healed,
    moveOf,
    planChange,
    planMove,
    switchOf,
    throughFebruary,
} from './helpers/steps-due-by-date.js';

Logger.overrideLogger(false);

const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02'];
const FIRST = '2026-12-01';
const THE_TENTH = '2026-12-10';
const SECOND = '2027-01-01';
const THIRD = '2027-02-01';
const MADE_BY = '2026-12-16';

const booked = ({ account, versionOn }) => versionOn(account.bookings[0]);
/** What the tenant does, as each page asks for it. */
const changes = (plan) => (tenant) => tenant.change(plan);
const takesTheNewerAddOn = (tenant) => tenant.takes(booked(tenant), DMS_30);
const books = (version) => (tenant) => tenant.book(version);
const switchesEarly = (version) => (tenant) => tenant.switchesEarly(version);
const activates = (plan) => (tenant) => tenant.activates(plan);

/** `featureKey` is withdrawn on the first, which lets them end DMS at once, or the subscription. */
const withdrawn = (featureKey, endsAddOn) => ({
    on: FIRST,
    dueOn(tenant) {
        const { endsIt } = endsAtOnceUnder(tenant, { featureKey, endsAddOn, from: utc(FIRST) });
        Object.assign(tenant, { endsIt });
    },
});
const endsItAtOnce = (tenant) => tenant.endsIt();

const AGAIN = '409 SUBSCRIPTION_CHANGED';
/** The click of `act` at `moment`, asked again as its page does. */
const click = (act, day = '2026-12-15') => [`${day}T09:00`, (tenant) => asked(tenant, act)];

/** The retirement of the plan for February, which the tenant may take early. */
const RETIRED_FOR_FEBRUARY = planMove(STANDARD_5, THIRD);

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('what a tenant does while steps are due', () => {
    const CLICKS = {
        'changes the plan, a switch due': {
            due: [switchOf(DMS, DMS_10, FIRST)],
            act: changes('BUSINESS'),
            costs: [64, 80.94, 99, 99],
        },
        'changes the plan, a move of the add-on due': {
            due: [moveOf(DMS, DMS_20, FIRST)],
            act: changes('BUSINESS'),
            costs: [64, 85.45, 99, 99],
        },
        'switches the plan early, a switch due': {
            due: [switchOf(DMS, DMS_10, FIRST), RETIRED_FOR_FEBRUARY],
            act: switchesEarly(STANDARD_5),
            costs: [64, 53.52, 49, 52],
        },
        'switches the plan early, a move of the add-on due': {
            due: [moveOf(DMS, DMS_20, FIRST), RETIRED_FOR_FEBRUARY],
            act: switchesEarly(STANDARD_5),
            costs: [64, 58.03, 49, 52],
        },
        'books an add-on that includes the other, a switch due': {
            due: [switchOf(DMS, DMS_10, FIRST)],
            act: books(PLUS),
            costs: [64, 67.23, 74, 74],
        },
        'books an add-on that includes the other, a move of the add-on due': {
            due: [moveOf(DMS, DMS_20, FIRST)],
            act: books(PLUS),
            costs: [64, 71.74, 74, 74],
        },
        'books it, a switch and the move of the plan due': {
            due: [switchOf(DMS, DMS_10, FIRST), planMove(STANDARD_3, FIRST)],
            act: books(PLUS),
            costs: [64, 70.23, 77, 77],
        },
        'books it, a switch and the change of the plan due': {
            due: [switchOf(DMS, DMS_10, FIRST), planChange(ECO, FIRST)],
            act: books(PLUS),
            costs: [64, 47.23, 54, 54],
        },
        'takes a newer add-on version, both moved on one day': {
            due: [planMove(STANDARD_3, FIRST), moveOf(DMS, DMS_20, FIRST)],
            act: takesTheNewerAddOn,
            costs: [64, 77.48, 82, 82],
        },
        'takes a newer add-on version, the plan moved, then the add-on': {
            due: [planMove(STANDARD_3, FIRST), moveOf(DMS, DMS_20, THE_TENTH)],
            act: takesTheNewerAddOn,
            costs: [64, 72.48, 82, 82],
        },
        'takes a newer add-on version, the change of the plan and a move of the add-on due': {
            due: [planChange(ECO, FIRST), moveOf(DMS, DMS_20, FIRST)],
            act: takesTheNewerAddOn,
            costs: [64, 54.48, 59, 59],
        },
        'activates a plan, the move of the plan due': {
            due: [planMove(STANDARD_3, FIRST)],
            act: activates('BUSINESS'),
            costs: [49, 122.48, 99, 99],
        },
        'activates a plan, a move of the add-on due': {
            due: [moveOf(DMS, DMS_20, FIRST)],
            act: activates('BUSINESS'),
            costs: [64, 130.16, 99, 99],
        },
    };
    for (const [step, dueOnTheAddOn, ofTheAddOn, ofBoth] of [
        ['a switch', switchOf(DMS, DMS_10, FIRST), 53.52, 26.65],
        ['a move', moveOf(DMS, DMS_20, FIRST), 58.03, 31.16],
    ]) {
        const again = '409 CANCELLATION_TERMS_CHANGED';
        CLICKS[`ends the add-on at once, ${step} due on it`] = {
            due: [dueOnTheAddOn, withdrawn('DMS', true)],
            act: endsItAtOnce,
            again,
            costs: [64, ofTheAddOn, 49, 49],
        };
        CLICKS[`ends the subscription at once, ${step} of the add-on due`] = {
            due: [dueOnTheAddOn, withdrawn('EXPORT', false)],
            act: endsItAtOnce,
            again,
            costs: [64, ofBoth, 0, 0],
        };
    }
    for (const [what, { due, act, costs, again = AGAIN }] of Object.entries(CLICKS)) {
        test(`${what}: asked again once, then made`, async (t) => {
            const tenant = await throughFebruary(t, {
                due,
                runsOn: [MADE_BY, SECOND, THIRD],
                steps: [click(act)],
            });

            assert.deepEqual(tenant.answers, [[again, 'made']]);
            assert.deepEqual(byMonth(tenant, MONTHS), costs);
        });

        test(`${what}: the same where every job came on its day`, async (t) => {
            const tenant = await throughFebruary(t, {
                due,
                runsOn: [FIRST, THE_TENTH, SECOND, THIRD],
                steps: [click(act)],
            });

            assert.deepEqual(tenant.answers, [['made']]);
            assert.deepEqual(byMonth(tenant, MONTHS), costs);
        });
    }
});

const everyDay = [FIRST, THE_TENTH, SECOND, '2027-01-20', THIRD, '2027-02-20'];

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a tenant who chooses BUSINESS while a step cannot be made', () => {
    const chooses = (day) => click(changes('BUSINESS'), day);

    test('their own change: refused, and nothing is written, the step due later on their add-on included', async (t) => {
        const refused = ['503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN'];
        const tenant = await throughFebruary(t, {
            due: [planChange(ECO, FIRST), switchOf(DMS, DMS_10, SECOND)],
            runsOn: everyDay,
            prepare: failing('change'),
            steps: [chooses('2027-01-10')],
        });

        assert.deepEqual(tenant.answers, [refused]);
        assert.deepEqual(recorded(tenant), [['SCHEDULED_PLAN_CHANGE_FAILED', 'failed']]);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 0, 0, 0]);
    });

    test('their own change, which the application does not name: it holds up nothing', async (t) => {
        const tenant = await throughFebruary(t, {
            due: [planChange(ECO, FIRST), switchOf(DMS, DMS_10, FIRST)],
            runsOn: everyDay,
            options: { names: () => [] },
            steps: [chooses('2027-01-10')],
        });

        assert.deepEqual(tenant.answers, [['made']]);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 59, 87.38, 99]);
    });

    test('the switch of their add-on: passed, and it is charged at the version it ran on', async (t) => {
        const tenant = await throughFebruary(t, {
            due: [switchOf(DMS, DMS_10, FIRST), planChange(BUSINESS, SECOND)],
            runsOn: everyDay,
            prepare: failing('add-on switch'),
            steps: [chooses('2027-01-06')],
        });

        assert.equal(tenant.answers[0][0], AGAIN, 'the change that waited for it is made');
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 64, 99, 99]);
    });

    test('the move of their add-on: passed by the move and the change of their plan too', async (t) => {
        const tenant = await throughFebruary(t, {
            due: [moveOf(DMS, DMS_20, FIRST), planMove(STANDARD_5, SECOND), planChange(ECO, THIRD)],
            runsOn: everyDay,
            prepare: failing('add-on move'),
            steps: [chooses('2027-02-05')],
        });

        assert.deepEqual(tenant.answers, [[AGAIN, 'made']]);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 64, 52, 89]);
    });
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a tenant who chooses ECO for February while a step of each of two add-ons is due', () => {
    for (const [what, stepOf, version, costs] of [
        ['switches', switchOf, DMS_10, [74, 69, 72, 42]],
        ['moves', moveOf, DMS_20, [74, 79, 82, 42]],
    ]) {
        test(`the ${what} are made by date, though the later one was booked first: DMS runs on beside Pack until it includes it`, async (t) => {
            const tenant = await throughFebruary(t, {
                due: [stepOf(PACK, PACK_13, SECOND), stepOf(DMS, version, FIRST)],
                runsOn: ['2027-01-20', THIRD],
                steps: [click(changes('ECO'), '2027-01-10')],
            });

            assert.deepEqual(tenant.answers, [[AGAIN, 'scheduled']]);
            assert.deepEqual(byMonth(tenant, MONTHS), costs);
        });
    }
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a tenant who ends the subscription at once while their change cannot be made', () => {
    for (const [what, step, costs] of [
        ['moves to 20', moveOf(DMS, DMS_20, SECOND), [64, 44, 14.23, 0]],
        ['switches to 10', switchOf(DMS, DMS_10, SECOND), [64, 44, 11.32, 0]],
    ]) {
        test(`DMS at 15 ${what} a month after it: made after the end, the change prices each month beside the version of that month`, async (t) => {
            const tenant = await throughFebruary(t, {
                due: [planChange(ECO, FIRST), step, withdrawn('EXPORT', false)],
                runsOn: ['2027-01-20'],
                prepare: failing('change'),
                steps: [click(endsItAtOnce, '2027-01-10'), ['2027-01-19T09:00', healed('change')]],
            });

            assert.deepEqual(tenant.answers[0], ['409 CANCELLATION_TERMS_CHANGED', 'made']);
            assert.deepEqual(byMonth(tenant, MONTHS), costs);
        });
    }
});

/** 15 a month: 52 with DMS holds it whole once Planner at 10 is beside it, ECO does not. */
const OFFICE = addOn('bv-office', 'Office', ['DMS', 'CALENDAR'], 15);
const PLANNER = addOn('bv-planner', 'Planner', ['CALENDAR', 'PLAN'], 10);
// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('an add-on booked while a change of the plan is due', () => {
    for (const [when, runsOn, answers] of [
        ['on time', [FIRST], ['made']],
        ['by the click', [MADE_BY], [AGAIN, 'made']],
    ]) {
        test(`ends the add-ons the plan of that day holds, and no other: made ${when}`, async (t) => {
            const tenant = await throughFebruary(t, {
                due: [planChange(ECO, FIRST)],
                runsOn: [...runsOn, SECOND],
                options: {
                    planVersionId: STANDARD_5,
                    addOns: [OFFICE],
                    alsoSold: [OFFICE, PLANNER],
                },
                steps: [click(books(PLANNER))],
            });

            assert.deepEqual(tenant.answers, [answers]);
            assert.deepEqual(byMonth(tenant, MONTHS), [67, 49.48, 54, 54]);
        });
    }

    const whereNobodyMakesIt = {
        'where no run makes the changes scheduled': { scheduledChangesAreMade: false },
        'where the application does not name it': { names: () => [] },
    };
    for (const [what, options] of Object.entries(whereNobodyMakesIt)) {
        test(`is not refused for a plan that never comes, ${what}`, async (t) => {
            const tenant = await throughFebruary(t, {
                due: [planChange(BUSINESS, FIRST)],
                options: { ...options, addOns: [] },
                steps: [click(books(DMS))],
            });

            assert.deepEqual(tenant.answers, [['made']]);
        });
    }

    test('is refused where the plan that is due already includes it', async (t) => {
        const tenant = await throughFebruary(t, {
            due: [planChange(BUSINESS, FIRST)],
            options: { addOns: [] },
            steps: [click(books(DMS))],
        });

        assert.deepEqual(tenant.answers, [[AGAIN, '422 BUNDLE_ALREADY_COVERED']]);
    });
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
test('what a click asks again for is all that was made: it wrote nothing of its own', async (t) => {
    let after = null;
    const tenant = await throughFebruary(t, {
        due: [switchOf(DMS, DMS_10, FIRST)],
        steps: [
            [
                '2026-12-15T09:00',
                async (one) => {
                    const answer = await answerTo(() => one.change('BUSINESS'));
                    const [booking] = one.account.bookings;
                    after = [one.account.subscription.plan, booking.bundleVersionId];
                    return [answer, booking.canceledAt];
                },
            ],
        ],
    });

    assert.deepEqual(tenant.answers, [[AGAIN, null]]);
    assert.deepEqual(after, ['STANDARD', DMS_10.id]);
    assert.deepEqual(recorded(tenant), [['BUNDLE_VERSION_SWITCH', null]]);
});
