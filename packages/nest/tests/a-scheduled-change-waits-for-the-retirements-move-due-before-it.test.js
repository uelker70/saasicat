// A tenant whose plan version is replaced from 1 December, and who chose
// another plan from a later day. Where no run has made the move by the time the
// change is made, the run of the changes makes it first: once the subscription
// is off the version retired, nobody moves it any more, and the days in between
// would be charged by nobody. Where the move cannot be made, the change waits
// with it.
//
// BUSINESS costs 99 a month, its replacement 94 and ECO 29.
//
// | the change to ECO, and the move           | November to March       | sum |
// | ----------------------------------------- | ----------------------- | --- |
// | from 2 December, whichever run makes it   | 99 / 94 / 29 / 29 / 29  | 280 |
// | from 10 December                          | 99 / 94 / 29 / 29 / 0   | 251 |
// | from 1 December, which settles the move   | 99 / 29 / 29 / 29 / 29  | 215 |
//
// The month paid as the change comes runs on, so December holds no 29.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, NOVEMBER } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import { refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const MONTHS = [NOVEMBER, DECEMBER, JANUARY, utc('2027-02-01'), utc('2027-03-01')];
const at = (moment) => new Date(`${moment}:00.000Z`);
const THE_SECOND = utc('2026-12-02');
const ITS_RUN = at('2026-12-02T00:15');
const DOWN = () => new Error('the store is down');

const MADE = { applied: 1 };
const NONE_MADE = { applied: 0 };
const BOTH_CHARGED = [99, 94, 29, 29, 29];

const MOVED = ['PLAN_VERSION_RETIREMENT_MOVE', null];
const moveFailed = (reason) => ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', reason];
const changeFailed = (reason) => ['SCHEDULED_PLAN_CHANGE_FAILED', reason];
const CHANGE_WAITS = changeFailed('retirement-move-not-made');
/** What the runs recorded, each as `[action, reason]`. */
const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);

const isBoundTo = ({ account }) => account.subscription.planVersion.id;
const renews = (tenant, moment) => {
    tenant.at(moment);
    return tenant.account.renew(moment);
};
/** `tenant` runs its scheduled change into the end it cancelled to. */
const endsOn = (tenant, day) => {
    Object.assign(tenant.account.subscription, {
        canceledAt: new Date(),
        canceledEffectiveAt: day,
    });
    return tenant.freeze.endOnCancellation('t1');
};

/**
 * The tenant on BUSINESS, told of its replacement from 1 December, who chose
 * ECO from `due`, with their December begun and neither made.
 */
async function aTenantWithBoth(t, { due = THE_SECOND, ...options } = {}) {
    const tenant = await aTenantChangingItsPlan(t, {
        planVersionId: 'pv-business',
        heals: true,
        ...options,
    });
    await tenant.tellsOfTheRetirement('pv-business', 'pv-business-2', DECEMBER);
    tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: due });
    await renews(tenant, at('2026-12-01T03:00'));
    return tenant;
}

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('what the months cost where the move was due before the change', () => {
    for (const { what, due = THE_SECOND, run, charged } of [
        { what: 'on 2 December', run: ITS_RUN, charged: BOTH_CHARGED },
        {
            what: 'on 10 December',
            due: utc('2026-12-10'),
            run: at('2026-12-10T00:15'),
            charged: [99, 94, 29, 29, 0],
        },
        {
            what: 'on 2 December, five weeks late',
            run: at('2027-01-06T00:15'),
            charged: BOTH_CHARGED,
        },
    ]) {
        test(`the change ${what}: the move first, and each pays from its own date`, async (t) => {
            const tenant = await aTenantWithBoth(t, { due });

            assert.deepEqual(await tenant.run(run), MADE);

            assert.deepEqual(recorded(tenant), [MOVED]);
            assert.equal(tenant.attempts(), 1, 'the move costs the change no attempt');
            assert.equal(isBoundTo(tenant), 'pv-eco');
            assert.deepEqual(await tenant.chargedBy(MONTHS), charged);
        });
    }

    test('as where the run of the moves came on the date', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(at('2026-12-01T03:15'));
        await tenant.runsTheMoves(new Date());

        assert.deepEqual(await tenant.run(ITS_RUN), MADE);

        assert.deepEqual(recorded(tenant), [MOVED]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), BOTH_CHARGED);
    });

    test('also where the subscription ended before any run came', async (t) => {
        const tenant = await aTenantWithBoth(t);
        await endsOn(tenant, JANUARY);

        assert.deepEqual(await tenant.run(at('2027-01-05T00:15')), MADE);

        const contract = [...tenant.account.contracts.byId.values()].at(-1);
        assert.equal(contract.lineItems[0].sourceVersionId, 'pv-eco');
        assert.deepEqual(contract.effectiveUntil, JANUARY);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [99, 94, 0, 0, 0]);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a move that cannot be made keeps the change due', () => {
    test('failing twice: recorded once each, and both are made by the run after', async (t) => {
        const tenant = await aTenantWithBoth(t);

        for (const run of [ITS_RUN, at('2026-12-03T00:15')]) {
            tenant.failAt('change', DOWN());
            assert.deepEqual(await tenant.run(run), NONE_MADE);
            assert.equal(isBoundTo(tenant), 'pv-business');
            assert.deepEqual(tenant.account.subscription.pendingEffectiveAt, THE_SECOND);
        }
        assert.deepEqual(recorded(tenant), [moveFailed('failed'), CHANGE_WAITS]);
        assert.deepEqual(await tenant.run(at('2026-12-04T00:15')), MADE);

        assert.deepEqual(await tenant.chargedBy(MONTHS), BOTH_CHARGED);
    });

    test('the account waits for both, however often it is brought up to date', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.failAt('change', DOWN());
        await tenant.run(ITS_RUN);

        await renews(tenant, at('2027-01-07T03:00'));

        assert.deepEqual(
            tenant.account.entries().map(([start]) => start),
            ['2026-11-01'],
        );
    });

    test('the tenant chooses another plan themselves: refused, and recorded as by the run', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(at('2026-12-10T09:00'));
        // The store fails the move at every attempt the request makes.
        tenant.beforeAMoveLocks(() => {
            throw DOWN();
        });

        await assert.rejects(
            tenant.change('STANDARD'),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
        );

        assert.deepEqual(recorded(tenant), [moveFailed('failed'), CHANGE_WAITS]);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a change that has no move to wait for', () => {
    test('without a contract in force it is made, and the move is recorded as the run records it', async (t) => {
        const tenant = await aTenantWithBoth(t, { heals: false, charged: false });
        for (const contract of tenant.account.contracts.byId.values()) {
            Object.assign(contract, { status: 'terminated', effectiveUntil: utc('2026-11-20') });
        }

        assert.deepEqual(await tenant.run(ITS_RUN), MADE);

        assert.equal(isBoundTo(tenant), 'pv-eco');
        assert.deepEqual(recorded(tenant), [moveFailed('no-contract')]);
    });

    test('on the very day of the move it takes the subscription off the version itself', async (t) => {
        const tenant = await aTenantWithBoth(t, { due: DECEMBER });

        assert.deepEqual(await tenant.run(at('2026-12-01T03:15')), MADE);

        assert.deepEqual(recorded(tenant), []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [99, 29, 29, 29, 29]);
    });

    test('in a trial, where the application names it: nothing is charged, and it is made', async (t) => {
        const tenant = await aTenantWithBoth(t, {
            subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
            charged: false,
            names: () => [
                {
                    tenantId: 't1',
                    pendingPlan: 'ECO',
                    pendingBillingCycle: 'MONTHLY',
                    pendingChangeVersionId: 'pv-eco',
                    pendingEffectiveAt: THE_SECOND,
                    canceledAt: null,
                    canceledEffectiveAt: null,
                },
            ],
        });

        assert.deepEqual(await tenant.run(ITS_RUN), MADE);
        assert.deepEqual(recorded(tenant), []);
    });

    test('where no plan versions are retired', async (t) => {
        const tenant = await aTenantWithBoth(t, { versionsAreRetired: false });

        assert.deepEqual(await tenant.run(ITS_RUN), MADE);

        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-eco', []]);
    });

    // STANDARD costs 490 a year and 49 a month, its replacement 52 a month.
    test('into another rhythm before the date of the move: its days are charged at the version they ran on', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            cycle: 'YEARLY',
            startedAt: utc('2025-12-01'),
            heals: true,
        });
        tenant.schedule({ plan: 'STANDARD', names: null, at: DECEMBER });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
        const run = at('2027-01-05T00:15');

        assert.deepEqual(await tenant.run(run), MADE);
        assert.equal(isBoundTo(tenant), 'pv-standard');
        tenant.at(at('2027-01-05T00:30'));
        assert.deepEqual(await tenant.runsTheMoves(new Date()), { moved: 1, failed: 0 });

        assert.deepEqual(
            await tenant.chargedBy([utc('2025-12-01'), DECEMBER, JANUARY]),
            [490, 49, 52],
        );
    });
});

/**
 * The tenant on STANDARD at 49 a month, replaced by BUSINESS at 99 from 1
 * December, who chose the year, and no other plan, from the 2nd.
 */
async function aTenantChoosingTheYear(t, options) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
    await tenant.tellsOfTheRetirement('pv-standard', 'pv-business', DECEMBER);
    tenant.schedule({ plan: 'STANDARD', names: null, cycle: 'YEARLY', at: THE_SECOND });
    await renews(tenant, at('2026-12-01T03:00'));
    return tenant;
}
// 99 for December, and 990 for the year less the 30 of 31 days of it left.
const A_YEAR_OF_BUSINESS = [49, 99 + 990 - 95.81];

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a change of rhythm follows the move to the replacement’s plan', () => {
    const assertOnAYearOfBusiness = async (tenant) => {
        const { planVersion, billingCycle, pendingPlan } = tenant.account.subscription;
        assert.deepEqual(
            [planVersion.id, billingCycle, pendingPlan],
            ['pv-business', 'YEARLY', null],
        );
        assert.deepEqual(await tenant.chargedBy([NOVEMBER, DECEMBER]), A_YEAR_OF_BUSINESS);
    };

    test('both in the same run', async (t) => {
        const tenant = await aTenantChoosingTheYear(t);

        assert.deepEqual(await tenant.run(at('2026-12-10T00:15')), MADE);

        assert.deepEqual(recorded(tenant), [MOVED]);
        await assertOnAYearOfBusiness(tenant);
    });

    test('both before a cancellation, which a page drawn before them is asked once more', async (t) => {
        const tenant = await aTenantChoosingTheYear(t);
        tenant.at(at('2026-12-10T09:00'));

        await assert.rejects(tenant.cancels(JANUARY.toISOString()), (error) => {
            assert.equal(error.response.code, 'CANCELLATION_TERMS_CHANGED');
            assert.deepEqual(error.response.effectiveAt, utc('2027-12-02'));
            return true;
        });
        const { canceledEffectiveAt } = await tenant.cancels('2027-12-02T00:00:00.000Z');

        assert.deepEqual(canceledEffectiveAt, utc('2027-12-02'));
        await assertOnAYearOfBusiness(tenant);
    });

    test('where the application no longer names it, it is left for the next run', async (t) => {
        let asked = 0;
        const tenant = await aTenantChoosingTheYear(t, {
            names: (found) => (++asked === 2 ? [] : found),
        });

        assert.deepEqual(await tenant.run(at('2026-12-10T00:15')), NONE_MADE);
        assert.deepEqual(recorded(tenant), [MOVED]);
        assert.deepEqual(await tenant.run(at('2026-12-10T00:30')), MADE);

        await assertOnAYearOfBusiness(tenant);
    });

    test('where the application’s query fails after the move, that is recorded, and the next run makes it', async (t) => {
        let asked = 0;
        const tenant = await aTenantChoosingTheYear(t, {
            names: (found) => {
                if (++asked === 2) throw DOWN();
                return found;
            },
        });

        assert.deepEqual(await tenant.run(at('2026-12-10T00:15')), NONE_MADE);
        assert.deepEqual(recorded(tenant), [MOVED, changeFailed('failed')]);
        assert.deepEqual(await tenant.run(at('2026-12-10T00:30')), MADE);

        await assertOnAYearOfBusiness(tenant);
    });
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a tenant who acts before either is made', () => {
    const ON_THE_TENTH = at('2026-12-10T09:00');

    test('cancels: both are made, and it lands on the day shown', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(ON_THE_TENTH);
        const shown = await tenant.wouldCancelTo();

        const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());

        assert.deepEqual(canceledEffectiveAt, utc('2027-01-02'));
        assert.deepEqual([isBoundTo(tenant), recorded(tenant)], ['pv-eco', [MOVED]]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [99, 94, 0, 0, 0]);
    });

    test('comes back after the end: both are made, and December is charged at the replacement', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(ON_THE_TENTH);
        await endsOn(tenant, JANUARY);
        const [, comesBack] = comesBackTo('ECO', 'MONTHLY');
        tenant.at(at('2027-01-02T10:00'));

        assert.deepEqual((await comesBack(tenant)).shown.at(-1), 29);

        assert.deepEqual(recorded(tenant), [MOVED]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), BOTH_CHARGED);
    });

    test('where the move is made and the change is not, what was read for them no longer stands', async (t) => {
        const tenant = await aTenantWithBoth(t);
        tenant.at(ON_THE_TENTH);
        tenant.beforeTheLock((attempt) => {
            if (attempt === 1) throw DOWN();
        });
        const { dueChanges, usage } = tenant.ports;
        const read = await usage.findForTenant('t1');

        assert.deepEqual(await dueChanges.makeDueChangeOf('t1', read, new Date()), {
            refusal: null,
            isMoved: true,
        });

        assert.deepEqual(recorded(tenant), [MOVED, changeFailed('failed')]);
        assert.equal(isBoundTo(tenant), 'pv-business-2');
        assert.equal(tenant.account.subscription.pendingPlan, 'ECO', 'the change is still due');
    });
});
