// A tenant pays 49 a month for STANDARD, whose version is retired from 1
// December 2026 for BUSINESS at 99. Their add-ons run on beside it: Warehouse
// costs 5 beside STANDARD and 3 beside BUSINESS, Scan 12 and 20. From that date
// the tenant pays what the add-ons cost beside BUSINESS, whether the renewal or
// the run of the moves comes first, and however late that run is.
//
// | Warehouse at 5 and 3            | November | from December |
// | ------------------------------- | -------- | ------------- |
// | the move on time, or months late | 54      | 102           |
//
// The routes, the runs and the account are the platform's own; the stores are
// kept in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    DECEMBER,
    JANUARY,
    NOVEMBER,
    SIGNING,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import {
    PLANS,
    TRIAL_ENDED,
    aTrial,
    booked,
    contractOn,
    hoursAfter,
} from './helpers/a-trial-to-convert.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { discountLine, planReductionLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, cancellationOf, credits, refusedWith } from './helpers/covered-add-ons.js';
import { sevenOffForThreeMonths } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const { dms: DMS } = ADD_ONS;
/** 12 a month beside STANDARD, 20 beside BUSINESS. */
const SCAN = addOn('bv-scan', 'Scan', ['SCAN'], 12, {
    pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '20.00', yearlyNet: null }],
});
/** What Scan is retired for: 14 a month beside STANDARD, 18 beside BUSINESS. */
const SCAN_2 = addOn('bv-scan-2', 'Scan', ['SCAN', 'OCR'], 14, {
    bundleId: 'b-bv-scan',
    version: 2,
    pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '18.00', yearlyNet: null }],
});
/** 15 a month, held whole by BUSINESS with Stamping beside it. */
const SEALING = addOn('bv-sealing', 'Sealing', ['DMS', 'SIGN'], 15);
const STAMPING = addOn('bv-stamping', 'Stamping', ['SIGN', 'STAMP'], 12);

const ON_TIME = '2026-12-01T00:15';
const IN_JANUARY = '2027-01-10T00:15';
const IN_FEBRUARY = '2027-02-05T00:15';

const moves = (tenant) => tenant.runsTheMoves(new Date());
/** A run of the moves that the store fails. */
const movesInVain = async (tenant) => {
    tenant.failAt('contract', new Error('the store is down'));
    assert.deepEqual(await moves(tenant), { moved: 0, failed: 1 });
};
const makesTheChange = (tenant) => tenant.run(new Date());
const books = (version) => (tenant) => tenant.booksPastWhatIsDue(version);

/**
 * The tenant with `addOns`, told that `to` replaces its version from `from`, renewed at
 * `renewedAt` on the first of each month up to that of `until`, and moved by the
 * run at `movedAt`, where one comes; `steps` are taken beside it, each at its
 * moment.
 */
async function aTenantMoved(
    t,
    {
        addOns = [WAREHOUSE],
        from = DECEMBER,
        to = 'pv-business',
        movedAt,
        renewedAt = '03:00',
        steps = [],
        until = '2027-02-07T00:00',
        ...options
    },
) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: [SCAN, SCAN_2, SEALING, STAMPING],
        ...options,
    });
    await tenant.tellsOfTheRetirement('pv-standard', to, from);
    const renewals = MONTHS.slice(1).map((month) => [
        `${month}-01T${renewedAt}`,
        ({ account }) => account.renew(new Date()),
    ]);
    const timeline = [...renewals, ...steps, ...(movedAt ? [[movedAt, moves]] : [])]
        .filter(([moment]) => moment <= until)
        .sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(at(moment));
        await step(tenant);
    }
    return tenant;
}

const inCents = (rows) =>
    rows.reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);

/** What the account holds for each of the `count` first months, by when a period begins. */
const chargedFor = ({ account }, count) =>
    MONTHS.slice(0, count).map(
        (month) =>
            inCents(
                account.ledger.rows.filter((row) =>
                    row.periodStart.toISOString().startsWith(month),
                ),
            ) / 100,
    );
const isBoundTo = ({ account }) => account.subscription.planVersion.id;

/** What Warehouse costs less, as the promotion of its contract says. */
const promotionOf = (type, value, amountNet) => ({
    ...discountLine(amountNet, {
        promotions: [
            {
                id: 'welcome',
                type,
                value,
                appliesTo: ['WAREHOUSE'],
                resolvedAmountNet: amountNet,
                label: 'Welcome',
            },
        ],
    }),
    billingCycle: 'monthly',
});
/** 1 off a month of Warehouse, for the feature the tenant is told was withdrawn from it. */
const reducedForAWithdrawal = {
    addOns: [WAREHOUSE],
    lines: [reductionOf(WAREHOUSE, 1)],
    prepare: (account) => {
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'WAREHOUSE',
            effectiveFrom: NOVEMBER,
            announcedAt: utc('2026-10-01'),
            liftedFrom: null,
            liftedAt: null,
        });
        account.told.at(-1).content.tenantId = 't1';
    },
    charged: false,
    steps: [['2026-11-01T00:05', ({ account }) => account.charge(new Date())]],
};

function reductionOf({ bundleKey }, amountNet) {
    const reduction = planReductionLine(amountNet);
    Object.assign(reduction.metadata.reduction, {
        line: 'bundle',
        key: bundleKey,
        subscriptionBundleId: 'booking-1',
    });
    return { ...reduction, sourceKey: 'feature-withdrawal:fw-1:booking-1' };
}

/** Told of BUSINESS from December, with what a case says beside it. */
const COSTS = {
    'Warehouse, 3 there': { late: [54, 102, 102, 102] },
    'Scan, dearer there': { given: { addOns: [SCAN] }, late: [61, 119, 119, 119] },
    'Warehouse, from the middle of its month': {
        given: { from: utc('2026-12-16') },
        late: [54, 54, 102, 102],
    },
    'Warehouse by the month, STANDARD by the year': {
        given: { cycle: 'YEARLY', startedAt: utc('2025-12-01') },
        late: [5, 993, 3, 3],
    },
    'Warehouse, two months of it free': {
        given: { lines: [promotionOf('freeMonths', 2, 5)] },
        late: [49, 99, 102, 102],
    },
    'Warehouse, 1 less for three months': {
        given: { lines: [promotionOf('intro', { price: 4, months: 3 }, 1)] },
        late: [53, 101, 101, 102],
    },
    'Warehouse, with 7 off for three months': {
        given: { lines: [sevenOffForThreeMonths()] },
        late: [47, 95, 95, 102],
    },
    'Warehouse, 1 less for a feature withdrawn': {
        given: reducedForAWithdrawal,
        late: [53, 101, 101, 101],
    },
    'DMS, which BUSINESS includes': { given: { addOns: [DMS] }, late: [64, 99, 99, 99] },
};

// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('from the date the tenant was told, whenever the move is made', () => {
    for (const [what, { given = {}, late }] of Object.entries(COSTS)) {
        for (const [when, run] of Object.entries({
            'on time': { movedAt: ON_TIME },
            'on time, once renewed': { movedAt: ON_TIME, renewedAt: '00:05' },
            'on 10 January': { movedAt: IN_JANUARY },
            'on 5 February': { movedAt: IN_FEBRUARY },
        })) {
            test(`${what}: ${late.join(' / ')}, moved ${when}`, async (t) => {
                const onTime = given.from ? '2026-12-16T00:15' : ON_TIME;
                const tenant = await aTenantMoved(t, {
                    ...given,
                    ...run,
                    movedAt: run.movedAt === ON_TIME ? onTime : run.movedAt,
                });

                assert.equal(isBoundTo(tenant), 'pv-business');
                assert.deepEqual(chargedFor(tenant, 4), late);
            });
        }
    }

    test('what BUSINESS includes is not charged from the date, so nothing of it is given back', async (t) => {
        const tenant = await aTenantMoved(t, { addOns: [DMS], movedAt: IN_JANUARY });

        const [{ id, ...dms }] = tenant.account.bookings;
        assert.deepEqual(cancellationOf(dms), [DECEMBER, DECEMBER]);
        assert.deepEqual(
            tenant.account.ledger.rows
                .filter(({ sourceRef }) => sourceRef === id)
                .map(({ origin, periodStart }) => [origin, periodStart]),
            [['bundleBooking', NOVEMBER]],
        );
    });
});

// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('an add-on booked or ended between the date and the move', () => {
    for (const [when, movedAt] of [
        ['on time', ON_TIME],
        ['on 10 January', IN_JANUARY],
    ]) {
        test(`costs what the booking showed first, and 3 from January: moved ${when}`, async (t) => {
            const tenant = await aTenantMoved(t, {
                addOns: [],
                steps: [['2026-12-05T09:00', books(WAREHOUSE)]],
                movedAt,
            });

            // 27 of 31 days of December, at 3 where the plan had moved by then and at 5 before.
            const first = movedAt === ON_TIME ? 2.61 : 4.35;
            assert.deepEqual(chargedFor(tenant, 4), [49, 99 + first, 102, 102]);
        });

        test(`cancelled for the end of December, it costs 3 that month: moved ${when}`, async (t) => {
            const tenant = await aTenantMoved(t, {
                steps: [['2026-12-20T09:00', (one) => one.endsAddOn(WAREHOUSE)]],
                movedAt,
            });

            assert.deepEqual(chargedFor(tenant, 4), [54, 102, 99, 99]);
        });
    }
});

// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('what comes due beside the move', () => {
    const movesTheAddOns = (tenant) => tenant.runsTheMovesOfAddOns(new Date());

    for (const [order, runs] of [
        ['the add-on first', [movesTheAddOns, moves]],
        ['the plan first', [moves, movesTheAddOns]],
    ]) {
        test(`Scan retired on the same day costs 18 beside BUSINESS from then: ${order}`, async (t) => {
            const tenant = await aTenantMoved(t, {
                addOns: [SCAN],
                steps: [
                    ['2026-11-02T09:00', (one) => one.tellsOfTheAddOns(SCAN, SCAN_2, DECEMBER)],
                    // Twice: the add-on waits for the plan, and moves with the next run.
                    ...[...runs, ...runs].map((run, index) => [`2027-01-10T00:1${index}`, run]),
                ],
            });

            assert.deepEqual(chargedFor(tenant, 4), [61, 117, 117, 117]);
        });
    }

    for (const [what, { steps, charged }] of Object.entries({
        alone: { steps: [], charged: [5, 102, 102, 102] },
        'beside Signing booked since': {
            steps: [['2026-12-05T09:00', books(SIGNING)]],
            charged: [5, 102 + 10.45, 114, 114],
        },
    })) {
        for (const [when, day] of [
            ['on time', '2026-12-01'],
            ['on 10 January', '2027-01-10'],
        ]) {
            test(`from the year into the month on the same day, ${what}: both made ${when}`, async (t) => {
                const tenant = await aTenantMoved(t, {
                    cycle: 'YEARLY',
                    startedAt: utc('2025-12-01'),
                    movedAt: `${day}T00:15`,
                    steps: [
                        [
                            '2026-11-02T09:00',
                            (one) => one.schedule({ plan: 'STANDARD', names: null, at: DECEMBER }),
                        ],
                        [`${day}T00:16`, makesTheChange],
                        ...steps,
                    ],
                });

                assert.equal(tenant.account.subscription.billingCycle, 'MONTHLY');
                assert.deepEqual(chargedFor(tenant, 4), charged);
            });
        }
    }
});

// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('while the move fails at every run', () => {
    test('nothing is charged from the date, and each period once it is made', async (t) => {
        const told = [];
        const notes = ({ account }) => told.push(inCents(account.ledger.rows) / 100);
        await aTenantMoved(t, {
            movedAt: IN_FEBRUARY,
            steps: [
                [ON_TIME, movesInVain],
                ['2026-12-20T09:00', notes],
                [IN_JANUARY, movesInVain],
                ['2027-01-20T09:00', notes],
                ['2027-02-05T00:30', notes],
            ],
        });

        assert.deepEqual(told, [54, 54, 54 + 3 * 102]);
    });

    test('an add-on is charged at the lower of its two prices before its tenant is erased, which leaves no move to wait for', async (t) => {
        const tenant = await aTenantMoved(t, {
            steps: [[ON_TIME, movesInVain]],
            until: '2027-01-20T00:00',
        });
        const now = at('2027-01-20T09:00');
        tenant.at(now);
        const named = await tenant.account.service.workOutDueCharges('t1', now);

        const written = await tenant.account.service.recordChargesBeforeErasing('t1', now);

        const { rows } = tenant.account.ledger;
        assert.deepEqual(
            rows
                .filter(({ source }) => source === 'bundle')
                .map(({ periodStart, amountNet }) => [periodStart, amountNet]),
            [
                [NOVEMBER, 5],
                [DECEMBER, 3],
                [JANUARY, 3],
            ],
        );
        assert.equal(named.changeDueSince, null);
        assert.equal(
            inCents([...named.charges, ...named.awaitingRenewal]),
            inCents(written),
            'the preview of the deletion names what it books',
        );
    });

    test('where nothing makes a retirement’s moves, the account waits for none: 49 of 99, and 3 of 5', async (t) => {
        const tenant = await aTenantMoved(t, { versionsAreRetired: false });

        assert.deepEqual(chargedFor(tenant, 3), [54, 52, 52]);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('Warehouse ended at once on 5 January while the move is due', () => {
    const FIFTH = at('2027-01-05T09:00');
    /** That tenant on the 5th, and the end of Warehouse as its page shows and takes it. */
    async function endsWarehouse(t, steps = []) {
        const tenant = await aTenantMoved(t, { steps, until: '2027-01-05T00:00' });
        const { endsIt } = endsAtOnceUnder(tenant, { featureKey: 'WAREHOUSE', endsAddOn: true });
        tenant.at(FIFTH);
        const { id } = tenant.account.bookings[0];
        const shown = async () =>
            (await tenant.endsAtOnce.preview('t1', 'fw-1', id, new Date())).creditNet;
        return { tenant, endsIt, shown };
    }

    test('the move is made first, and what is shown then is credited', async (t) => {
        const { tenant, endsIt, shown } = await endsWarehouse(t);

        await assert.rejects(endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));

        assert.equal(isBoundTo(tenant), 'pv-business');
        // 27 of 31 days of January at 3.
        assert.equal(await shown(), 2.61);
        assert.equal((await endsIt()).creditNet, 2.61);
        assert.deepEqual(
            credits(tenant.account).map(([, net]) => net),
            [-2.61],
        );
        assert.deepEqual(chargedFor(tenant, 3), [54, 102, 99.39]);
    });

    test('a move that cannot be made leaves the month uncharged: nothing is shown, nor credited', async (t) => {
        const { tenant, endsIt, shown } = await endsWarehouse(t, [[ON_TIME, movesInVain]]);
        tenant.beforeAMoveLocks(() => {
            throw new Error('the store is down');
        });

        assert.equal(await shown(), 0);
        assert.equal((await endsIt()).creditNet, 0);

        assert.deepEqual(credits(tenant.account), []);
        tenant.beforeAMoveLocks(null);
        tenant.at(at(IN_JANUARY));
        assert.deepEqual(await moves(tenant), { moved: 1, failed: 0 });
        // December, and January to the 5th.
        assert.deepEqual(chargedFor(tenant, 3), [54, 102, 99.39]);
    });
});

// The trial of STANDARD ends on 16 November, the date BUSINESS replaces it from.
// The application converts it by a job of its own, before the run of the moves
// or after it.
// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
describe('a trial that ends on the date', () => {
    const MINUTES_AFTER = hoursAfter(TRIAL_ENDED, 0.1);
    const AFTER_THE_RUN = hoursAfter(TRIAL_ENDED, 0.5);
    const converts = (now) => (trial) => trial.convert({ now });
    const runsTheMoves = (now) => async (trial) =>
        assert.deepEqual(await trial.runsTheMoves(now), { moved: 1, failed: 0 });

    for (const [agreed, contracts] of [
        ['with no contract yet', []],
        ['with one concluded in the trial', [contractOn(PLANS.standard)]],
    ]) {
        for (const [order, steps] of [
            ['before the move', [converts(MINUTES_AFTER), runsTheMoves(AFTER_THE_RUN)]],
            ['after it', [runsTheMoves(MINUTES_AFTER), converts(AFTER_THE_RUN)]],
        ]) {
            test(`is charged the same, ${agreed}, converted ${order}`, async (t) => {
                const trial = await aTrial(t, {
                    contracts,
                    bookings: [booked(WAREHOUSE), booked(SCAN)],
                    versions: [WAREHOUSE, SCAN],
                    continuesOn: PLANS.business,
                });

                for (const step of steps) await step(trial);

                assert.deepEqual(
                    trial.charged().map(([what, , , net]) => [what, net]),
                    [
                        ['BUSINESS', 89],
                        ['Warehouse', 3],
                        ['Scan', 20],
                    ],
                );
            });
        }
    }

    test('the conversion answers nothing charged while the move is still to come', async (t) => {
        const trial = await aTrial(t, {
            bookings: [booked(WAREHOUSE)],
            versions: [WAREHOUSE],
            continuesOn: PLANS.business,
        });

        const { converted, charges } = await trial.convert({ now: MINUTES_AFTER });

        assert.deepEqual([converted, charges], [true, []]);
        assert.deepEqual(trial.charged(), []);
    });
});

/** 25 a month, and Scan with it. */
const SCAN_PLUS = addOn('bv-scan-plus', 'ScanPlus', ['SCAN', 'OCR', 'INDEX'], 25);

// Scan at 12, 20 beside BUSINESS, ends on 20 December as ScanPlus at 25 comes to
// run on beside it, which includes it: 12 of the 31 days are left.
// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an add-on that ends beside another while the move is due', () => {
    const asksAgain = refusedWith('SUBSCRIPTION_CHANGED');
    const creditedIn = ({ account }) => credits(account).map(([, net]) => net);
    const theStoreIsDown = () => {
        throw new Error('the store is down');
    };
    // What ScanPlus costs to the end of December, 9.68, less the rest of Scan.
    const ONTO_STANDARD = {
        to: 'STANDARD at 52',
        replacement: 'pv-standard-3',
        due: 5.03,
        credit: 4.65,
    };
    const ONTO_BUSINESS = { to: 'BUSINESS', replacement: 'pv-business', due: 1.94, credit: 7.74 };
    const shownFor = async (tenant) => {
        const { dueNet, addOnsEnding } = await tenant.previewOfBooking(SCAN_PLUS);
        return [dueNet, ...addOnsEnding.map(({ creditNet }) => creditNet)];
    };
    const renewsInJanuary = (tenant) => {
        tenant.at(at('2027-01-01T03:00'));
        return tenant.account.renew(new Date());
    };
    for (const [{ to, replacement, due, credit }, charged] of [
        [ONTO_STANDARD, [61, 69.03, 77]],
        [ONTO_BUSINESS, [61, 120.94, 124]],
    ]) {
        const onTheTwentieth = async (t) => {
            const tenant = await aTenantMoved(t, {
                addOns: [SCAN],
                alsoSold: [SCAN, SCAN_PLUS],
                to: replacement,
                until: '2026-12-19T00:00',
            });
            tenant.at(at('2026-12-20T09:00'));
            return tenant;
        };

        test(`a booking has the move to ${to} made first, and credits the rest when asked again`, async (t) => {
            const tenant = await onTheTwentieth(t);

            await assert.rejects(tenant.book(SCAN_PLUS), asksAgain);

            assert.equal(isBoundTo(tenant), replacement);
            assert.deepEqual(creditedIn(tenant), []);
            assert.deepEqual(await shownFor(tenant), [due, credit]);
            await tenant.book(SCAN_PLUS);
            assert.deepEqual(creditedIn(tenant), [-credit]);
            await renewsInJanuary(tenant);
            assert.deepEqual(chargedFor(tenant, 3), charged);
        });

        test(`a booking is not held up by a move to ${to} that cannot be made, which credits it later`, async (t) => {
            const tenant = await onTheTwentieth(t);
            tenant.beforeAMoveLocks(theStoreIsDown);

            assert.deepEqual(await shownFor(tenant), [9.68, 0]);
            await tenant.book(SCAN_PLUS);

            assert.deepEqual(creditedIn(tenant), []);
            tenant.beforeAMoveLocks(null);
            await renewsInJanuary(tenant);
            tenant.at(at(IN_JANUARY));
            assert.deepEqual(await moves(tenant), { moved: 1, failed: 0 });
            assert.deepEqual(chargedFor(tenant, 3), charged);
        });
    }

    // Kept, ScanPlus has run beside Scan since the date: Scan ends there, and December costs none of it.
    for (const [to, replacement, charged] of [
        ['STANDARD at 52', 'pv-standard-3', [86, 77, 77]],
        ['BUSINESS', 'pv-business', [86, 124, 124]],
    ]) {
        for (const [when, movedAt] of [
            ['on its date', '2026-12-01T00:15'],
            ['after it', null],
        ]) {
            test(`an end undone costs the same with the move to ${to} made ${when}`, async (t) => {
                const tenant = await aTenantMoved(t, {
                    addOns: [SCAN, SCAN_PLUS],
                    alsoSold: [SCAN, SCAN_PLUS],
                    to: replacement,
                    movedAt,
                    steps: [['2026-12-05T09:00', (one) => one.endsAddOn(SCAN_PLUS)]],
                    until: '2026-12-19T00:00',
                });
                tenant.at(at('2026-12-20T09:00'));

                await tenant.undoesTheEndOf(SCAN_PLUS);

                await renewsInJanuary(tenant);
                tenant.at(at(IN_JANUARY));
                await moves(tenant);
                assert.deepEqual(creditedIn(tenant), []);
                assert.deepEqual(chargedFor(tenant, 3), charged);
            });
        }
    }

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('one that ends no other has the move made first too, and is made when asked again', async (t) => {
        const tenant = await aTenantMoved(t, { addOns: [SCAN], until: '2026-12-19T00:00' });
        tenant.at(at('2026-12-20T09:00'));

        await assert.rejects(tenant.book(WAREHOUSE), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.deepEqual([isBoundTo(tenant), tenant.account.bookings.length], ['pv-business', 1]);

        await tenant.book(WAREHOUSE);
        assert.equal(tenant.account.bookings.length, 2);
    });
});

/** Declared by the tenant, asked again where what was due had to be made first. */
const chooses = (plan) => async (tenant) => {
    try {
        await tenant.change(plan);
    } catch (error) {
        if (!refusedWith('SUBSCRIPTION_CHANGED')(error)) throw error;
        tenant.at(new Date(Date.now() + 60_000));
        await tenant.change(plan);
    }
};

/** Schedules a change to ECO for `from`. */
const schedulesEco = (from) => (tenant) =>
    tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: from });
/** A query of the application that names no change to ECO, so that no run makes one. */
const allButEco = (found) => found.filter(({ pendingPlan }) => pendingPlan !== 'ECO');

// BUSINESS holds Sealing whole once Stamping is booked beside it. A move made
// after that booking left it to a change to ECO of 2 December that no run
// makes, until the tenant chooses: beside BUSINESS it ends then, and STANDARD,
// which does not hold DMS, weighs it on its own day and lets it run on.
// @requirement SC-PRIC-154 — From a retirement's date an add-on costs what it costs beside the replacement
// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('what a move left to a change that is never made is written when the tenant acts', () => {
    const IN_DECEMBER = '2026-12-20T09:00';
    const IN_NEW_YEAR = '2027-01-10T09:00';
    // Warehouse at 3 beside BUSINESS and 5 beside STANDARD, Stamping from the
    // 15th at 6.58; made on its date, the move leaves Sealing to the booking.
    for (const { movedAt, chosen, on, endsOn, charged } of [
        {
            movedAt: ON_TIME,
            chosen: 'STANDARD',
            on: IN_DECEMBER,
            endsOn: '2026-12-15T09:00',
            charged: [69, 115.35, 69, 69],
        },
        {
            movedAt: ON_TIME,
            chosen: 'STANDARD',
            on: IN_NEW_YEAR,
            endsOn: '2026-12-15T09:00',
            charged: [69, 115.35, 114, 69],
        },
        ...['2026-12-16T00:15', null].flatMap((late) => [
            {
                movedAt: late,
                chosen: 'STANDARD',
                on: IN_DECEMBER,
                endsOn: null,
                charged: [69, 123.58, 84, 84],
            },
            {
                movedAt: late,
                chosen: 'STANDARD',
                on: IN_NEW_YEAR,
                endsOn: null,
                charged: [69, 123.58, 129, 84],
            },
            {
                movedAt: late,
                chosen: 'BUSINESS',
                on: IN_DECEMBER,
                endsOn: '2026-12-20',
                charged: [69, 117.77, 114, 114],
            },
            {
                movedAt: late,
                chosen: 'BUSINESS',
                on: IN_NEW_YEAR,
                endsOn: '2027-01-10',
                charged: [69, 123.58, 118.35, 114],
            },
        ]),
    ]) {
        const moved = movedAt ? `on ${movedAt.slice(0, 10)}` : 'by the click';
        test(`each month is charged once and at its price: moved ${moved}, choosing ${chosen} on ${on.slice(0, 10)}`, async (t) => {
            const tenant = await aTenantMoved(t, {
                addOns: [SEALING, WAREHOUSE],
                movedAt,
                names: allButEco,
                steps: [
                    ['2026-11-02T09:00', schedulesEco(utc('2026-12-02'))],
                    ['2026-12-15T09:00', books(STAMPING)],
                    [on, chooses(chosen)],
                    ['2027-01-01T03:20', makesTheChange],
                    ['2027-02-01T03:20', makesTheChange],
                ],
            });

            const ends = tenant.bookingOn(SEALING).canceledEffectiveAt;
            assert.equal(ends && ends.toISOString().slice(0, endsOn?.length), endsOn);
            assert.deepEqual(chargedFor(tenant, 4), charged);
        });
    }
});
