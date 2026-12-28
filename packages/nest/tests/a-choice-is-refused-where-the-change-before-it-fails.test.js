// A tenant chooses another plan, or comes back after an end, while the change
// they scheduled is due and cannot be made. Decided beside the plan that change
// leaves, their choice would hold them to it: a year that is over, or a price
// they had given up. So it is refused with the reason, nothing of it is written
// or charged, and they try again. What each month costs is what it costs where
// the change was made on its date.
//
// STANDARD costs 49 a month and 490 a year, 52 and 520 at the version it is
// replaced by; BUSINESS 99 and 990, ECO 29 and 290. DMS costs 15 a month beside
// STANDARD and is part of BUSINESS, Warehouse 5 beside STANDARD and 3 beside
// BUSINESS.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
    ConflictException,
    HttpException,
    Logger,
    UnprocessableEntityException,
} from '@nestjs/common';

import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { ACTOR, theReturnOf } from './helpers/a-return-beside-a-due-change.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn } from './helpers/covered-add-ons.js';
import {
    byTheYear,
    onBusiness,
    onStandard,
    schedules,
    schedulesBusiness,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const DOWN = () => new Error('the store is down');
const INCOMPLETE = () =>
    new UnprocessableEntityException({
        code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
        message: 'The billing address is not complete yet.',
        params: { missing: ['street', 'city'] },
    });
/** A renewal each night at three, and the run of the changes at twenty past, failing for `nights`. */
const failingFor = (nights) => ({ first: 'renewal', fails: nights });
/** The nights of a change due on 1 December up to the morning of the 10th. */
const UNTIL_THE_TENTH = failingFor(10);
const ON_THE_TENTH = '2026-12-10T09:00';

const TO_THE_MONTH = schedules('STANDARD', 'MONTHLY');
const TO_THE_YEAR = schedules('STANDARD', 'YEARLY');
const onAYear = (more) => byTheYear('2025-12-01', more);
const onAYearOfBusiness = () => ({ cycle: 'YEARLY', startedAt: utc('2025-12-01') });

/** What `account` charges for the periods that begin in each month of `months`. */
const byMonth = ({ account }, months) =>
    months.map((month) => {
        const cents = account.ledger.rows
            .filter((row) => row.periodStart.toISOString().startsWith(month))
            .reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);
        return cents / 100;
    });
const WINTER = ['2025-12', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const inSum = (tenant) => {
    const cents = byMonth(tenant, WINTER).reduce((sum, net) => sum + Math.round(net * 100), 0);
    return cents / 100;
};
const failures = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);

/** What `ask` answered: `'made'`, `'scheduled'`, or the status and code it was refused with. */
async function answerTo(ask) {
    try {
        const { immediate } = await ask();
        return immediate === false ? 'scheduled' : 'made';
    } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        return `${error.getStatus()} ${error.getResponse().code}`;
    }
}

/** The store fails at `place`, once. */
const failsAt = (place, error) => (tenant) => tenant.failAt(place, error());
/** What is due on a tenant is read from two stores: either may be down as they click. */
const UNREAD = {
    'whether a retirement moves them first': ({ platform: { notices } }) => {
        const { listForSubscription } = notices;
        notices.listForSubscription = async () => {
            notices.listForSubscription = listForSubscription;
            throw DOWN();
        };
    },
    'which changes are due': (tenant) => tenant.queryFailsOnce(),
};

/**
 * Chooses `plan` at `moment` as its page does, which asks again where something
 * moved, and answers what each click came to. `breaks(tenant)` has something
 * fail for the first of them.
 */
const chooses = (plan, billingCycle, moment, { breaks = null } = {}) => [
    moment,
    async (tenant) => {
        breaks?.(tenant);
        const answers = [];
        do {
            answers.push(await answerTo(() => tenant.change(plan, billingCycle)));
        } while (answers.at(-1) === '409 SUBSCRIPTION_CHANGED' && answers.length < 3);
        return answers;
    },
];

const REFUSED = ['503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN'];
const AFTER_IT = ['409 SUBSCRIPTION_CHANGED', 'made'];

const throughTheWinter = (t, { tenant, steps, order = UNTIL_THE_TENTH }) =>
    throughTheNights(t, { tenant, steps, order, until: '2027-03-10' });

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a plan chosen while the change before it cannot be made', () => {
    for (const { what, tenant, scheduled, to, months, sum, second = AFTER_IT } of [
        {
            what: 'from the year to the month, then BUSINESS: the year that is over holds nobody',
            tenant: onAYear,
            scheduled: TO_THE_MONTH,
            to: ['BUSINESS', 'MONTHLY'],
            months: [490, 0, 84.48, 99, 99, 99],
            sum: 871.48,
        },
        {
            what: 'from the year to the month, then ECO',
            tenant: onAYear,
            scheduled: TO_THE_MONTH,
            to: ['ECO', 'MONTHLY'],
            months: [490, 0, 49, 29, 29, 29],
            sum: 626,
            second: ['409 SUBSCRIPTION_CHANGED', 'scheduled'],
        },
        {
            what: 'from a year of BUSINESS to one of STANDARD, then ECO',
            tenant: onAYearOfBusiness,
            scheduled: TO_THE_YEAR,
            to: ['ECO', 'MONTHLY'],
            months: [990, 0, 490, 0, 0, 0],
            sum: 1480,
            second: ['409 SUBSCRIPTION_CHANGED', 'scheduled'],
        },
        {
            what: 'from a month of BUSINESS to one of STANDARD, then ECO',
            tenant: onBusiness,
            scheduled: TO_THE_MONTH,
            to: ['ECO', 'MONTHLY'],
            months: [0, 99, 49, 29, 29, 29],
            sum: 235,
            second: ['409 SUBSCRIPTION_CHANGED', 'scheduled'],
        },
        {
            what: 'from the month to the year, then ECO',
            tenant: onStandard,
            scheduled: TO_THE_YEAR,
            to: ['ECO', 'MONTHLY'],
            months: [0, 49, 490, 0, 0, 0],
            sum: 539,
            second: ['409 SUBSCRIPTION_CHANGED', 'scheduled'],
        },
        {
            what: 'from the year to the month, with DMS beside it, then BUSINESS, which includes it',
            tenant: () => onAYear({ addOns: [ADD_ONS.dms] }),
            scheduled: TO_THE_MONTH,
            to: ['BUSINESS', 'MONTHLY'],
            months: null,
            sum: null,
        },
    ]) {
        test(`${what}`, async (t) => {
            const steps = (more) => [scheduled, ...more, chooses(...to, '2026-12-10T09:30')];
            const onTime = await throughTheWinter(t, {
                tenant: tenant(),
                steps: steps([]),
                order: failingFor(0),
            });
            t.mock.timers.reset();

            const late = await throughTheWinter(t, {
                tenant: tenant(),
                steps: steps([chooses(...to, ON_THE_TENTH, { breaks: failsAt('change', DOWN) })]),
            });

            assert.deepEqual(late.answers.slice(1), [REFUSED, second]);
            assert.deepEqual(byMonth(late, WINTER), byMonth(onTime, WINTER));
            if (months) assert.deepEqual([byMonth(late, WINTER), inSum(late)], [months, sum]);
        });
    }

    for (const [what, breaks] of Object.entries(UNREAD)) {
        test(`where it cannot be read ${what}: refused, and the next try costs what it does on time`, async (t) => {
            const tenant = await throughTheWinter(t, {
                tenant: onAYear(),
                steps: [
                    TO_THE_MONTH,
                    chooses('BUSINESS', 'MONTHLY', ON_THE_TENTH, { breaks }),
                    chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:30'),
                ],
            });

            assert.deepEqual(tenant.answers.slice(1), [REFUSED, AFTER_IT]);
            assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 84.48, 99, 99, 99]);
            assert.ok(
                failures(tenant).every(([, reason]) => reason !== 'retirement-move-not-made'),
                'no retirement was told',
            );
        });
    }

    test('on the very day of the change: refused, asked again, and 50 more for December', async (t) => {
        const tenant = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [
                TO_THE_MONTH,
                chooses('BUSINESS', 'MONTHLY', '2026-12-01T09:00', {
                    breaks: failsAt('change', DOWN),
                }),
                chooses('BUSINESS', 'MONTHLY', '2026-12-01T09:05'),
            ],
            order: failingFor(1),
        });

        assert.deepEqual(tenant.answers.slice(1), [REFUSED, AFTER_IT]);
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 99, 99, 99, 99]);
    });

    test('refused each time it cannot be made, and never charged for asking', async (t) => {
        const again = (moment) =>
            chooses('BUSINESS', 'MONTHLY', moment, { breaks: failsAt('change', DOWN) });
        const tenant = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [
                TO_THE_MONTH,
                again('2026-12-10T09:00'),
                again('2026-12-20T09:00'),
                again('2027-01-15T09:00'),
            ],
            order: failingFor(46),
        });

        assert.deepEqual(tenant.answers.slice(1), [REFUSED, REFUSED, REFUSED]);
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 49, 49, 49, 49]);
    });

    /** The tenant on the tenth whose month could not be made, before they choose. */
    const onTheTenth = (t, options) =>
        throughTheNights(t, {
            tenant: onAYear({ addOns: [WAREHOUSE], ...options }),
            steps: [TO_THE_MONTH],
            until: '2026-12-10',
            order: UNTIL_THE_TENTH,
        });
    /** Has the store fail at `place` and chooses BUSINESS, which is to be refused. */
    async function refusalOf(tenant, place, error) {
        tenant.failAt(place, error);
        const before = await tenant.stands();
        let refusal = null;
        await assert.rejects(tenant.change('BUSINESS'), (thrown) => {
            refusal = thrown;
            return true;
        });
        assert.deepEqual(await tenant.stands(), before, 'nothing of it is written or charged');
        return [refusal.getStatus(), refusal.getResponse()];
    }

    for (const place of ['change', 'contract', 'commit']) {
        test(`where the store fails at the ${place}, nothing is left behind`, async (t) => {
            const tenant = await onTheTenth(t);

            const [status, { code, scheduledChange }] = await refusalOf(tenant, place, DOWN());

            assert.deepEqual([status, code], [503, 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN']);
            assert.equal(scheduledChange, undefined, 'its sentence says all there is to say');
            assert.ok(failures(tenant).every(([, reason]) => reason !== null));
        });
    }

    test('where its contract is refused, that reason is answered with the change it is about', async (t) => {
        const tenant = await onTheTenth(t);

        assert.deepEqual(await refusalOf(tenant, 'contract', INCOMPLETE()), [
            422,
            {
                code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
                message: 'The billing address is not complete yet.',
                params: { missing: ['street', 'city'] },
                scheduledChange: { planKey: 'STANDARD' },
            },
        ]);
        assert.deepEqual(failures(tenant).at(-1), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'contract-refused',
        ]);
    });

    test('refused as its contract is composed, before the lock: the same', async (t) => {
        const tenant = await onTheTenth(t);
        tenant.beforeItComposes(() => {
            throw INCOMPLETE();
        });
        const before = await tenant.stands();

        await assert.rejects(tenant.change('BUSINESS'), (error) => {
            const { code, scheduledChange } = error.getResponse();
            assert.deepEqual([error.getStatus(), code], [422, 'SUBSCRIBER_IDENTITY_INCOMPLETE']);
            assert.deepEqual(scheduledChange, { planKey: 'STANDARD' });
            return true;
        });
        assert.deepEqual(await tenant.stands(), before);
    });

    test('where the subscription moved before every attempt, it is refused as a store that failed', async (t) => {
        const tenant = await onTheTenth(t);
        const { account } = tenant;
        tenant.beforeTheLock(() =>
            account.book({
                bundleVersionId: ADD_ONS.calendar.id,
                startedAt: new Date(),
                currentPeriodStart: new Date(),
                currentPeriodEnd: utc('2027-01-01'),
                createdAt: new Date(),
            }),
        );

        assert.deepEqual([await answerTo(() => tenant.change('BUSINESS'))], REFUSED);
        assert.deepEqual(failures(tenant).at(-1), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'subscription-moved',
        ]);
    });

    test('where an add-on it ends moved under the lock, the log says why it was refused', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onStandard({ addOns: [ADD_ONS.dms] }),
            // The change of a month that no run has met yet.
            steps: [schedulesBusiness],
            until: '2026-11-30',
            order: failingFor(0),
        });
        tenant.at(at('2026-12-01T02:00'));
        tenant.failAt('end', new ConflictException({ code: 'BUNDLE_BOOKING_CHANGED' }));
        const lines = [];
        t.mock.method(Logger.prototype, 'log', (line) => lines.push(String(line)));

        assert.deepEqual([await answerTo(() => tenant.change('ECO'))], REFUSED);

        const said = lines.filter((line) => line.includes('add-on'));
        assert.equal(said.length, 1);
        assert.match(said[0], /scheduled change of tenant t1 to BUSINESS was not made/);
        assert.deepEqual(failures(tenant), [], 'the next run decides it afresh: no entry');
    });

    test('where the run makes it at that moment, the page is asked again and not refused', async (t) => {
        const tenant = await onTheTenth(t);
        tenant.at(at(ON_THE_TENTH));

        const [, answer] = await Promise.all([
            tenant.run(at(ON_THE_TENTH)),
            answerTo(() => tenant.change('BUSINESS')),
        ]);
        assert.equal(answer, '409 SUBSCRIPTION_CHANGED');
        assert.equal((await tenant.change('BUSINESS')).immediate, true);
        assert.equal(tenant.changesWritten.length, 2);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a choice nothing stands in the way of', () => {
    const chosenOnTheTenth = (t, options) =>
        throughTheWinter(t, {
            tenant: onAYear(options),
            steps: [TO_THE_MONTH, chooses('BUSINESS', 'MONTHLY', ON_THE_TENTH)],
            order: failingFor(0),
        });

    for (const [what, options] of [
        ['the application does not name the change', { names: () => [] }],
        [
            'the application describes it otherwise, so that no run makes it',
            { names: (found) => found.map((one) => ({ ...one, pendingPlan: 'ECO' })) },
        ],
    ]) {
        test(`where ${what}: decided beside the plan that stands`, async (t) => {
            const tenant = await chosenOnTheTenth(t, options);

            assert.deepEqual(tenant.answers.at(-1), ['scheduled']);
            assert.deepEqual(
                tenant.account.subscription.pendingEffectiveAt,
                utc('2027-12-01'),
                'the year is charged once more',
            );
        });
    }

    test('where no run of the installation makes changes: the same', async (t) => {
        const tenant = await throughTheWinter(t, {
            tenant: onAYear({ scheduledChangesAreMade: false }),
            steps: [
                TO_THE_MONTH,
                // Before the nights call the run, which that installation never does.
                chooses('BUSINESS', 'MONTHLY', '2026-12-01T02:00'),
            ],
        });

        assert.deepEqual(tenant.answers.at(-1), ['scheduled']);
        assert.deepEqual(tenant.audited, []);
    });

    test('where the application leaves out a tenant without a contract: they pay nothing', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onAYear({ names: () => [] }),
            steps: [
                TO_THE_MONTH,
                ['2026-11-11T09:00', ({ account }) => account.contracts.byId.clear()],
                [ON_THE_TENTH, async (reached) => (await reached.cancels()).canceledEffectiveAt],
            ],
            until: '2026-12-11',
            order: failingFor(99),
        });

        assert.deepEqual(byMonth(tenant, WINTER.slice(1)), [0, 0, 0, 0, 0]);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('what is left to a tenant whose change is refused at every try', () => {
    /** Not sold beside ECO, which is refused while it runs. */
    const ARCHIVE = addOn('bv-archive', 'Archive', ['ARCHIVE_EXPORT'], 12, {
        compatibility: { planIds: ['STANDARD', 'BUSINESS'] },
    });
    const TO_ECO = [
        '2026-11-10T09:00',
        (tenant) => tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2026-12-01') }),
    ];
    const NOT_SOLD_BESIDE_IT = '422 BUNDLE_INCOMPATIBLE_WITH_PLAN';
    const throughIt = (t, ...steps) =>
        throughTheWinter(t, {
            tenant: onStandard({ addOns: [ARCHIVE], alsoSold: [ARCHIVE] }),
            steps: [TO_ECO, chooses('BUSINESS', 'MONTHLY', ON_THE_TENTH), ...steps],
            order: failingFor(0),
        });

    test('neither choosing the plan they are on nor ending the add-on helps', async (t) => {
        const tenant = await throughIt(
            t,
            chooses('STANDARD', 'MONTHLY', '2026-12-10T09:10'),
            ['2026-12-10T09:20', async (reached) => void (await reached.endsAddOn(ARCHIVE))],
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:30'),
        );

        const [, first, second, , third] = tenant.answers;
        assert.deepEqual([first, second, third], Array(3).fill([NOT_SOLD_BESIDE_IT]));
    });

    test('they can cancel, and the subscription ends with its month', async (t) => {
        const tenant = await throughIt(t, [
            '2026-12-10T09:10',
            async (reached) => (await reached.cancels()).canceledEffectiveAt,
        ]);

        assert.deepEqual(tenant.answers.at(-1), utc('2027-01-01'));
    });

    test('once the terms of the add-on are put right, the choice goes through', async (t) => {
        const tenant = await throughIt(
            t,
            [
                '2026-12-10T09:10',
                (reached) => reached.sells({ ...ARCHIVE, compatibility: { planIds: [] } }),
            ],
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:20'),
        );

        assert.deepEqual(tenant.answers.at(-1), AFTER_IT);
    });

    test('once the change is taken back in the application, the choice goes through', async (t) => {
        const tenant = await throughIt(
            t,
            [
                '2026-12-10T09:10',
                (reached) => reached.schedule({ plan: null, names: null, cycle: null, at: null }),
            ],
            chooses('BUSINESS', 'MONTHLY', '2026-12-10T09:20'),
        );

        assert.deepEqual(tenant.answers.at(-1), ['made']);
    });
});

/** Ends the subscription on `day`, declared at `moment`, a day no route names while the change is due. */
const endsOn = (moment, day) => [
    moment,
    ({ account: { subscription }, freeze }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: utc(day) });
        return freeze.endOnCancellation('t1');
    },
];

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a return beside a change that cannot be made', () => {
    /**
     * Comes back to a year of BUSINESS as the page does, once `breaks(tenant)`
     * had something fail; `compares: false` is a page that names no amount.
     */
    const comesBack = (moment, { breaks = null, compares = true } = {}) => [
        moment,
        async (tenant) => {
            const { service, audited } = await theReturnOf(tenant);
            const choice = {
                plan: 'BUSINESS',
                billingCycle: 'YEARLY',
                planVersionId: tenant.onSale('BUSINESS'),
            };
            const { dueNet } = await service.preview('t1', choice, new Date());
            breaks?.(tenant);
            const before = await tenant.stands();
            const shown = compares ? { expectedDueNet: dueNet } : {};
            const answer = await answerTo(() =>
                service.takeOut('t1', { ...choice, ...shown }, ACTOR, new Date()),
            );
            return { answer, untouched: isDeepEqual(await tenant.stands(), before), audited };
        },
    ];
    /** On a year from December 2025, the month from 1 December, and ended to 1 January. */
    const THEY_LEFT = [TO_THE_MONTH, endsOn('2026-12-10T09:00', '2027-01-01')];

    test('refused where it fails, and the next try costs what it costs with the change made on time', async (t) => {
        const returnedOnTime = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [...THEY_LEFT, comesBack('2027-02-05T10:30')],
            order: failingFor(0),
        });
        t.mock.timers.reset();
        const tenant = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [
                ...THEY_LEFT,
                comesBack('2027-02-05T10:00', { breaks: failsAt('change', DOWN) }),
                comesBack('2027-02-05T10:15'),
                comesBack('2027-02-05T10:30'),
            ],
            order: failingFor(99),
        });

        const [failed, asked, made] = tenant.answers.slice(2);
        assert.deepEqual(
            [failed.answer, failed.untouched, failed.audited],
            ['503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN', true, []],
        );
        assert.equal(asked.answer, '409 TENANT_RETURN_PLAN_CHANGE_MADE');
        assert.equal(made.answer, 'made');
        assert.deepEqual(byMonth(tenant, WINTER), byMonth(returnedOnTime, WINTER));
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 49, 0, 990, 0]);
    });

    test('refused for good while its contract is: the reason is named, and nothing is charged', async (t) => {
        const trying = (moment) => comesBack(moment, { breaks: failsAt('contract', INCOMPLETE) });
        const tenant = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [...THEY_LEFT, trying('2027-02-05T10:00'), trying('2027-02-20T10:00')],
            order: failingFor(365),
        });

        for (const { answer, untouched, audited } of tenant.answers.slice(2)) {
            assert.deepEqual(
                [answer, untouched, audited],
                ['422 SUBSCRIBER_IDENTITY_INCOMPLETE', true, []],
            );
        }
        assert.deepEqual(byMonth(tenant, WINTER), [490, 0, 0, 0, 0, 0]);
    });

    /** Concludes a new offer of STANDARD by the month, once `breaks(tenant)` had something fail. */
    const concludes = (moment, breaks = null) => [
        moment,
        async (tenant) => {
            const offered = await anOfferBesideADueChange(tenant);
            breaks?.(tenant);
            const before = await tenant.stands();
            const answer = await answerTo(() => offered.concludes());
            const untouched = isDeepEqual(await tenant.stands(), before);
            return { answer, untouched, status: offered.statusOf(), owed: offered.owed };
        },
    ];

    test('an offer is refused as well, and stays open', async (t) => {
        const tenant = await throughTheWinter(t, {
            tenant: onAYear(),
            steps: [
                ...THEY_LEFT,
                concludes('2027-02-05T10:00', failsAt('contract', DOWN)),
                concludes('2027-02-05T10:05', failsAt('contract', INCOMPLETE)),
                concludes('2027-02-05T10:10'),
            ],
            order: failingFor(99),
        });

        assert.deepEqual(tenant.answers.slice(2), [
            {
                answer: '503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN',
                untouched: true,
                status: 'open',
                owed: [],
            },
            {
                answer: '422 SUBSCRIBER_IDENTITY_INCOMPLETE',
                untouched: true,
                status: 'open',
                owed: [],
            },
            { answer: 'made', untouched: false, status: 'consumed', owed: [{ plan: 490 + 49 }] },
        ]);
    });

    for (const [what, breaks] of Object.entries(UNREAD)) {
        test(`where it cannot be read ${what}: neither goes through`, async (t) => {
            const tenant = await throughTheWinter(t, {
                tenant: onAYear(),
                steps: [
                    ...THEY_LEFT,
                    comesBack('2027-02-05T10:00', { breaks }),
                    comesBack('2027-02-05T10:05', { breaks, compares: false }),
                    concludes('2027-02-05T10:10', breaks),
                    concludes('2027-02-05T10:15'),
                ],
                order: failingFor(99),
            });

            const refused = tenant.answers.slice(2, 5);
            assert.deepEqual(
                refused.map(({ answer, untouched }) => [answer, untouched]),
                Array(3).fill([...REFUSED, true]),
            );
            assert.equal(refused.at(-1).status, 'open');
            assert.equal(tenant.answers.at(-1).answer, 'made');
            assert.deepEqual(byMonth(tenant, WINTER).slice(0, 4), [490, 0, 49, 0]);
        });
    }

    // STANDARD is replaced from December, at 52, and ECO chosen from January.
    describe('that comes after the move of a retirement, made as they come back', () => {
        const THE_MOVE_AND_THEN_ECO = [
            [
                '2026-11-05T09:00',
                (tenant) =>
                    tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', utc('2026-12-01')),
            ],
            [
                '2026-11-10T09:00',
                (tenant) =>
                    tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2027-01-01') }),
            ],
            endsOn('2026-11-11T09:00', '2027-02-01'),
        ];
        /** The change fails at every attempt the request makes, and the move does not. */
        const theChangeFails = (tenant) =>
            tenant.beforeTheLock(() => {
                throw DOWN();
            });
        const isUpAgain = ['2027-02-05T10:20', (tenant) => void tenant.beforeTheLock(null)];
        const theyComeBack = (t, ...steps) =>
            throughTheWinter(t, {
                tenant: onStandard(),
                steps: [...THE_MOVE_AND_THEN_ECO, ...steps],
                order: failingFor(99),
            });
        const SHOWN = [49, 52, 29];
        const AUTUMN = ['2026-11', '2026-12', '2027-01'];

        test('an offer is refused, and concluded again each month costs what was shown', async (t) => {
            const tenant = await theyComeBack(
                t,
                concludes('2027-02-05T10:00', theChangeFails),
                isUpAgain,
                concludes('2027-02-05T10:30'),
            );

            const [refused, , made] = tenant.answers.slice(3);
            assert.deepEqual(
                [refused.answer, refused.status, refused.owed],
                [...REFUSED, 'open', []],
            );
            assert.deepEqual([made.answer, made.status], ['made', 'consumed']);
            assert.deepEqual(byMonth(tenant, AUTUMN), SHOWN);
        });

        test('so is a return whose page names no amount', async (t) => {
            const tenant = await theyComeBack(
                t,
                comesBack('2027-02-05T10:00', { breaks: theChangeFails, compares: false }),
                isUpAgain,
                comesBack('2027-02-05T10:30', { compares: false }),
            );

            const [refused, , made] = tenant.answers.slice(3);
            assert.deepEqual([refused.answer, refused.audited], [...REFUSED, []]);
            assert.equal(made.answer, 'made');
            assert.deepEqual(byMonth(tenant, AUTUMN), SHOWN);
        });

        test('one whose page does is asked again for each of the two that moved it', async (t) => {
            const tenant = await theyComeBack(
                t,
                comesBack('2027-02-05T10:00', { breaks: theChangeFails }),
                comesBack('2027-02-05T10:10'),
                isUpAgain,
                comesBack('2027-02-05T10:30'),
                comesBack('2027-02-05T10:40'),
            );

            const [moved, refused, , asked, made] = tenant.answers.slice(3);
            assert.deepEqual(
                [moved, refused, asked, made].map(({ answer }) => answer),
                [
                    '409 TENANT_RETURN_PLAN_CHANGE_MADE',
                    ...REFUSED,
                    '409 TENANT_RETURN_PLAN_CHANGE_MADE',
                    'made',
                ],
            );
            assert.deepEqual(byMonth(tenant, AUTUMN), SHOWN);
        });

        test('refused by its contract, it names the plan the move carried the change over to', async (t) => {
            // The year becomes a month the day after STANDARD is replaced by BUSINESS.
            const tenant = await throughTheWinter(t, {
                tenant: onAYear(),
                steps: [
                    [
                        '2026-11-05T09:00',
                        (reached) =>
                            reached.tellsOfTheRetirement(
                                'pv-standard',
                                'pv-business',
                                utc('2026-11-30'),
                            ),
                    ],
                    ...THEY_LEFT,
                    [
                        '2027-02-05T10:00',
                        async (reached) => {
                            const offered = await anOfferBesideADueChange(reached);
                            // The move composes its contract first, and locks once it has.
                            reached.beforeAMoveLocks(() =>
                                reached.beforeItComposes(() => {
                                    throw INCOMPLETE();
                                }),
                            );
                            return offered.concludes().catch((error) => error.getResponse());
                        },
                    ],
                ],
                order: failingFor(99),
            });

            const { code, scheduledChange } = tenant.answers.at(-1);
            assert.deepEqual(
                [code, scheduledChange],
                ['SUBSCRIBER_IDENTITY_INCOMPLETE', { planKey: 'BUSINESS' }],
            );
        });
    });
});

function isDeepEqual(one, other) {
    try {
        assert.deepEqual(one, other);
        return true;
    } catch {
        return false;
    }
}
