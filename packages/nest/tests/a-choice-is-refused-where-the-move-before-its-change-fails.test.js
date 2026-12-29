// A tenant chooses another plan, or comes back after an end, while the change
// they scheduled waits for the move of a retirement that was due before it and
// cannot be made. Nobody made their change, for a reason of the platform's, so
// the choice is refused as where the change itself fails, with the reason of the
// move, and nothing of it is written or charged. Once the reason is removed, each
// month costs what it costs where both were made on their dates.
//
// Where nobody removes the reason, refusing would hold them back for good: the
// choice is decided beside the plan that stands. So it is where nobody tries the
// move or the change.
//
// STANDARD costs 49 a month and 490 a year, 52 and 520 at the version it is
// replaced by from 30 November; BUSINESS 99 and 990, ECO 29 a month.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import {
    AFTER_IT,
    DOWN,
    INCOMPLETE,
    REFUSED,
    WINTER,
    byMonth,
    chooses,
    comesBack,
    concludes,
    endsOn,
    recorded,
} from './helpers/a-choice-beside-a-due-change.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { utc } from './helpers/charge-journal.js';
import { addOn } from './helpers/covered-add-ons.js';
import {
    byTheYear,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const THE_LAST_NIGHT_BEFORE = '2026-11-29T22:00';
const INCOMPLETE_ADDRESS = '422 SUBSCRIBER_IDENTITY_INCOMPLETE';
const ON_TIME = { first: 'renewal', fails: 0 };

const REPLACED = 'pv-standard-3';
/** Told on 5 November that STANDARD is replaced from 30 November. */
const isTold = (replacement = REPLACED, on = '2026-11-30') => [
    '2026-11-05T09:00',
    (tenant) => tenant.tellsOfTheRetirement('pv-standard', replacement, utc(on)),
];
const scheduled = (change) => [
    '2026-11-10T09:00',
    (tenant) => tenant.schedule({ at: utc('2026-12-01'), names: null, ...change }),
];
const TO_THE_MONTH = schedules('STANDARD', 'MONTHLY');
const TO_THE_YEAR = scheduled({ plan: 'STANDARD', cycle: 'YEARLY' });
const TO_ECO = scheduled({ plan: 'ECO', names: 'pv-eco' });
const onAYear = (more) => byTheYear('2025-12-01', more);

/** What keeps the move from being made until it is removed, by the run and by every request alike. */
const REASONS = {
    'the store fails': {
        breaks: (tenant) =>
            tenant.beforeAMoveLocks(() => {
                throw DOWN();
            }),
        heals: (tenant) => tenant.beforeAMoveLocks(null),
        answer: REFUSED[0],
        reason: 'failed',
    },
    'its contract is refused for the address': {
        breaks(tenant) {
            const refuses = () => {
                tenant.beforeItComposes(refuses);
                throw INCOMPLETE();
            };
            tenant.beforeItComposes(refuses);
        },
        heals: (tenant) => tenant.beforeItComposes(null),
        answer: INCOMPLETE_ADDRESS,
        reason: 'identity-incomplete',
    },
};
const isBroken = ({ breaks }, moment = THE_LAST_NIGHT_BEFORE) => [
    moment,
    (tenant) => void breaks(tenant),
];
const isHealed = ({ heals }, moment) => [moment, (tenant) => void heals(tenant)];

/** Through the winter; what the `clicks` last steps answered is in `clicked`. */
async function throughTheWinter(t, tenant, steps, clicks = 1) {
    const reached = await throughTheNights(t, {
        tenant,
        steps,
        order: ON_TIME,
        until: '2027-03-10',
    });
    return { ...reached, clicked: reached.answers.slice(-clicks) };
}

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a plan chosen while the change before it waits for a move that fails', () => {
    const MADE_LATER = ['409 SUBSCRIPTION_CHANGED', 'scheduled'];
    const CASES = [
        {
            what: 'from the year to the month, then BUSINESS',
            tenant: onAYear,
            change: TO_THE_MONTH,
            plan: 'BUSINESS',
            months: [490, 0, 85.35, 99, 99, 99],
            made: AFTER_IT,
        },
        {
            what: 'from the year to the month, then ECO',
            tenant: onAYear,
            change: TO_THE_MONTH,
            plan: 'ECO',
            months: [490, 0, 52, 29, 29, 29],
            made: MADE_LATER,
        },
        {
            what: 'from the month to the year, then BUSINESS',
            tenant: onStandard,
            change: TO_THE_YEAR,
            plan: 'BUSINESS',
            months: [0, 49, 520, 0, 0, 0],
            made: MADE_LATER,
        },
        {
            what: 'to another plan, then BUSINESS',
            tenant: onStandard,
            change: TO_ECO,
            plan: 'BUSINESS',
            months: [0, 49, 78.68, 99, 99, 99],
            made: AFTER_IT,
        },
    ];
    for (const { what, tenant, change, plan, months, made } of CASES) {
        test(`${what}: what the months cost with both made on their dates`, async (t) => {
            const steps = [isTold(), change, chooses(plan, 'MONTHLY', '2026-12-10T09:30')];
            const { clicked, ...onTime } = await throughTheWinter(t, tenant(), steps);

            assert.deepEqual(clicked, [made.slice(1)]);
            assert.deepEqual(byMonth(onTime, WINTER), months);
        });

        for (const [why, cause] of Object.entries(REASONS)) {
            test(`${what}, where ${why}: refused, and the same once it is removed`, async (t) => {
                const { clicked, ...late } = await throughTheWinter(
                    t,
                    tenant(),
                    [
                        isTold(),
                        change,
                        isBroken(cause),
                        chooses(plan, 'MONTHLY', '2026-12-10T09:00'),
                        isHealed(cause, '2026-12-10T09:20'),
                        chooses(plan, 'MONTHLY', '2026-12-10T09:30'),
                    ],
                    3,
                );

                assert.deepEqual([clicked[0], clicked[2]], [[cause.answer], made]);
                assert.deepEqual(byMonth(late, WINTER), months);
                assert.deepEqual(recorded(late), [
                    ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', cause.reason],
                    ['SCHEDULED_PLAN_CHANGE_FAILED', 'retirement-move-not-made'],
                    ['PLAN_VERSION_RETIREMENT_MOVE', null],
                ]);
            });
        }
    }

    test('refused at every try while it fails, and the run after makes both', async (t) => {
        const cause = REASONS['the store fails'];
        const { clicked, ...tenant } = await throughTheWinter(
            t,
            onAYear(),
            [
                isTold(),
                TO_THE_MONTH,
                isBroken(cause),
                chooses('BUSINESS', 'MONTHLY', '2026-12-01T09:00'),
                chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
                chooses('BUSINESS', 'MONTHLY', '2027-01-15T09:00'),
                isHealed(cause, '2027-01-15T10:00'),
            ],
            4,
        );

        assert.deepEqual(clicked.slice(0, 3), [REFUSED, REFUSED, REFUSED]);
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 52, 52, 52, 52]);
    });

    test('nothing of it is written, and the reason names the change it holds up', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onAYear(),
            steps: [
                isTold(),
                TO_THE_MONTH,
                isBroken(REASONS['its contract is refused for the address']),
            ],
            order: ON_TIME,
            until: '2026-12-10',
        });
        const before = await tenant.stands();

        await assert.rejects(tenant.change('BUSINESS'), (error) => {
            assert.equal(error.getStatus(), 422);
            assert.deepEqual(error.getResponse(), {
                code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
                message: 'The billing address is not complete yet.',
                params: { missing: ['street', 'city'] },
                scheduledChange: { planKey: 'STANDARD' },
            });
            return true;
        });

        assert.deepEqual(await tenant.stands(), before);
    });

    test('before the date of their change nothing is refused', async (t) => {
        const { clicked } = await throughTheWinter(t, onAYear(), [
            isTold(),
            TO_THE_MONTH,
            isBroken(REASONS['the store fails']),
            chooses('BUSINESS', 'MONTHLY', '2026-11-30T09:00'),
        ]);

        assert.deepEqual(clicked, [['scheduled']]);
    });

    test('nor where only the move is due, and no change of theirs', async (t) => {
        const { clicked } = await throughTheWinter(t, onStandard(), [
            isTold(),
            isBroken(REASONS['the store fails']),
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
        ]);

        assert.deepEqual(clicked, [['made']]);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a return while the change before the end waits for a move that fails', () => {
    /** On a year from December 2025, the month from 1 December, and ended to 1 January. */
    const THEY_LEFT = [isTold(), TO_THE_MONTH, endsOn('2026-11-20T09:00', '2027-01-01')];
    const WAYS = {
        // The page named December as it costs without the move, which this makes.
        'a return': {
            asks: comesBack,
            asksAgain: true,
            months: [490, 0, 52, 0, 990, 0],
        },
        'a return whose page names no amount': {
            asks: (moment) => comesBack(moment, { compares: false }),
            months: [490, 0, 52, 0, 990, 0],
        },
        'an offer': { asks: concludes, months: [490, 0, 52, 0, 0, 0] },
    };

    for (const [way, { asks, asksAgain = false, months }] of Object.entries(WAYS)) {
        for (const [why, cause] of Object.entries(REASONS)) {
            test(`${way} is refused where ${why}, and December is charged once it is removed`, async (t) => {
                const { clicked, ...tenant } = await throughTheWinter(
                    t,
                    onAYear(),
                    [
                        ...THEY_LEFT,
                        isBroken(cause),
                        asks('2027-02-05T10:00'),
                        isHealed(cause, '2027-02-05T10:10'),
                        asks('2027-02-05T10:20'),
                        ...(asksAgain ? [asks('2027-02-05T10:30')] : []),
                    ],
                    asksAgain ? 4 : 3,
                );
                const [refused, , ...then] = clicked;

                assert.deepEqual([refused.answer, refused.untouched], [cause.answer, true]);
                if (way === 'an offer') assert.equal(refused.status, 'open');
                assert.deepEqual(
                    then.map(({ answer }) => answer),
                    [...(asksAgain ? ['409 TENANT_RETURN_PLAN_CHANGE_MADE'] : []), 'made'],
                );
                assert.deepEqual(byMonth(tenant, WINTER), months);
            });
        }
    }
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a reason of the move that lasts', () => {
    /** Sold beside STANDARD and ECO only, so not beside BUSINESS, which replaces STANDARD here. */
    const ARCHIVE = addOn('bv-archive', 'Archive', ['ARCHIVE_EXPORT'], 12, {
        compatibility: { planIds: ['STANDARD', 'ECO'] },
    });
    /** The replacement ends before the move is made, and binds nobody any more. */
    const HAS_ENDED = [
        THE_LAST_NIGHT_BEFORE,
        ({ ports: { writes } }) => {
            const { changePlanImmediate } = writes;
            writes.changePlanImmediate = async (tenantId, input, tx) =>
                input.quotedPlanVersionId === REPLACED
                    ? { claimed: false }
                    : changePlanImmediate(tenantId, input, tx);
        },
    ];
    /** The replacement as `versionOf` changes it, from then on. */
    const readsItAs = (moment, versionOf) => [
        moment,
        ({ platform: { plans } }) => {
            const { findVersionById } = plans;
            plans.findVersionById = async (id) =>
                id === REPLACED ? versionOf(await findVersionById(id)) : findVersionById(id);
        },
    ];
    const NOT_SOLD_BY_THE_YEAR = readsItAs(THE_LAST_NIGHT_BEFORE, (version) => ({
        ...version,
        yearlyNet: null,
    }));

    for (const { what, tenant, steps, plan, reason } of [
        {
            what: 'the replacement has ended',
            tenant: onAYear(),
            steps: [isTold(), HAS_ENDED],
            plan: 'BUSINESS',
            reason: 'replacement-not-bookable',
        },
        {
            what: 'the replacement is not sold in their rhythm',
            tenant: onAYear(),
            steps: [isTold(), NOT_SOLD_BY_THE_YEAR],
            plan: 'BUSINESS',
            reason: 'contract-refused',
        },
        {
            what: 'an add-on is not sold beside the replacement',
            tenant: onAYear({ addOns: [ARCHIVE], alsoSold: [ARCHIVE] }),
            steps: [isTold('pv-business')],
            plan: 'ECO',
            reason: 'contract-refused',
        },
    ]) {
        test(`${what}: nobody removes that, so the choice goes through`, async (t) => {
            const { clicked, ...reached } = await throughTheWinter(t, tenant, [
                ...steps,
                TO_THE_MONTH,
                chooses(plan, 'MONTHLY', '2026-12-10T09:00'),
            ]);

            assert.deepEqual(clicked, [['scheduled']]);
            assert.equal(reached.account.subscription.pendingPlan, plan);
            assert.deepEqual(recorded(reached), [
                ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', reason],
                ['SCHEDULED_PLAN_CHANGE_FAILED', 'retirement-move-not-made'],
            ]);
        });
    }

    test('no contract is in force: the change does not wait, and the choice stands on it', async (t) => {
        const { clicked, ...tenant } = await throughTheWinter(t, onAYear(), [
            isTold(),
            TO_THE_MONTH,
            [
                THE_LAST_NIGHT_BEFORE,
                ({ account }) => {
                    for (const contract of account.contracts.byId.values()) {
                        Object.assign(contract, {
                            status: 'terminated',
                            effectiveUntil: utc('2026-11-20'),
                        });
                    }
                },
            ],
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
        ]);

        assert.equal(clicked[0].at(-1), 'made');
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
    });

    test('the store no longer holds the replacement: refused until the application brings it back', async (t) => {
        let isGone = true;
        const { clicked, ...tenant } = await throughTheWinter(
            t,
            onAYear(),
            [
                isTold(),
                TO_THE_MONTH,
                readsItAs(THE_LAST_NIGHT_BEFORE, (version) => (isGone ? null : version)),
                chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
                ['2026-12-10T09:10', () => void (isGone = false)],
                chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:30'),
            ],
            3,
        );

        assert.deepEqual([clicked[0], clicked[2]], [REFUSED, AFTER_IT]);
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 85.35, 99, 99, 99]);
    });

    /** Refused on 10 December, and then `does` something else. */
    async function whileRefused(t, does, more = {}) {
        const { clicked, ...tenant } = await throughTheWinter(
            t,
            onAYear(more),
            [
                isTold(),
                TO_THE_MONTH,
                isBroken(REASONS['the store fails']),
                chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:00'),
                ['2026-12-10T09:10', does],
            ],
            2,
        );
        assert.deepEqual(clicked[0], REFUSED);
        return { did: clicked[1], tenant };
    }

    test('while they are refused, they can cancel', async (t) => {
        const { did } = await whileRefused(
            t,
            async (tenant) => (await tenant.cancels()).canceledEffectiveAt,
        );

        assert.deepEqual(did, utc('2027-01-01'));
    });

    test('while they are refused, they can end the subscription at once', async (t) => {
        const { tenant } = await whileRefused(t, (reached) =>
            endsAtOnceUnder(reached, { featureKey: 'EXPORT', from: utc('2026-12-05') }).endsIt(),
        );

        assert.deepEqual(
            tenant.account.subscription.canceledEffectiveAt,
            new Date('2026-12-10T09:10:00.000Z'),
        );
    });

    test('while they are refused, they can book an add-on', async (t) => {
        const { tenant } = await whileRefused(t, (reached) => reached.book(ARCHIVE), {
            alsoSold: [ARCHIVE],
        });

        assert.deepEqual(
            tenant.account.bookings.map(({ bundleVersionId }) => bundleVersionId),
            [ARCHIVE.id],
        );
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a move or a change nobody tried refuses nothing', () => {
    const NOBODY_WAS_REACHED = [
        '2026-11-06T09:00',
        ({ account }) => void (account.told.at(-1).delivery = { recipients: [] }),
    ];
    /** Decided beside the year, and beside the month the change made first. */
    const [BESIDE_THE_YEAR, ON_THE_MONTH] = [['scheduled'], AFTER_IT];
    for (const [what, options, answers, more = []] of [
        ['the application does not name the change', { names: () => [] }, BESIDE_THE_YEAR],
        [
            'no run of the installation makes changes',
            { scheduledChangesAreMade: false },
            BESIDE_THE_YEAR,
        ],
        ['the notice reached nobody', {}, ON_THE_MONTH, [NOBODY_WAS_REACHED]],
        ['the installation retires no plan versions', { versionsAreRetired: false }, ON_THE_MONTH],
    ]) {
        test(`${what}`, async (t) => {
            const { clicked } = await throughTheWinter(t, onAYear(options), [
                isTold(),
                ...more,
                TO_THE_MONTH,
                isBroken(REASONS['the store fails']),
                // Before the nights call the run, which one of these never does.
                chooses('BUSINESS', 'MONTHLY', '2026-12-01T02:00'),
            ]);

            assert.deepEqual(clicked, [answers]);
        });
    }
});
