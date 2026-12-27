// The period of a subscription is over and the application's renewal job has
// not come yet. A change that waits for the end of the term waits for the end
// of the period that runs by now, as it does once the job has come: dated to
// the day that is over, it would reach back over days the plan it replaces ran.
//
// The dates and amounts are worked out by hand; the routes, the previews, the
// run that makes scheduled changes and the account are the platform's own
// (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { SOLD, chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const MARCH = utc('2027-03-01');
const THE_TENTH = utc('2026-12-10');
const at = (iso) => new Date(iso);

/** A tenant on BUSINESS at 99 a month, paid to 1 December, acting at `now`. */
async function pastThePeriod(t, { now = THE_TENTH, ...options } = {}) {
    const tenant = await aTenantChangingItsPlan(t, {
        startedAt: NOVEMBER,
        planVersionId: 'pv-business',
        onSale: SOLD,
        heals: true,
        ...options,
    });
    tenant.at(now);
    return tenant;
}

/**
 * What the preview dates the change to and what the route records for it, which
 * are to be one day.
 */
async function datesOf(tenant, plan, cycle) {
    const shown = await tenant.preview(plan, cycle);
    assert.equal(shown.isImmediate, false, 'premise: the change waits');
    const { pendingEffectiveAt } = await tenant.change(plan, cycle);
    assert.deepEqual(shown.effectiveAt, pendingEffectiveAt);
    assert.deepEqual(tenant.account.subscription.pendingEffectiveAt, pendingEffectiveAt);
    return pendingEffectiveAt;
}

// @requirement SC-CHG-045 — A change that waits for the end of the term waits for the end of the period that runs
describe('a change asked for in between waits for the end of the period that runs', () => {
    for (const [what, options, [plan, cycle], expected] of [
        [
            'a downgrade, a millisecond before',
            { now: at('2026-11-30T23:59:59.999Z') },
            ['STANDARD'],
            DECEMBER,
        ],
        ['a downgrade, as the month ends', { now: DECEMBER }, ['STANDARD'], JANUARY],
        ['a downgrade, nine days after', {}, ['STANDARD'], JANUARY],
        ['a downgrade, months after', { now: utc('2027-02-10') }, ['STANDARD'], MARCH],
        [
            'the same plan by the year',
            { planVersionId: 'pv-standard' },
            ['STANDARD', 'YEARLY'],
            JANUARY,
        ],
        [
            'a downgrade out of a year, nine days after',
            { cycle: 'YEARLY', now: utc('2027-11-10') },
            ['STANDARD', 'YEARLY'],
            utc('2028-11-01'),
        ],
        [
            'the same plan by the month, out of a year',
            { cycle: 'YEARLY', now: utc('2027-11-10') },
            ['BUSINESS', 'MONTHLY'],
            utc('2028-11-01'),
        ],
        [
            'a downgrade under a commitment that runs longer',
            { subscription: { minimumTermUntil: MARCH } },
            ['STANDARD'],
            MARCH,
        ],
        [
            'a downgrade under a commitment that is over',
            { subscription: { minimumTermUntil: DECEMBER } },
            ['STANDARD'],
            JANUARY,
        ],
        [
            'a downgrade in a trial, whose own end counts',
            { subscription: { status: 'TRIAL', trialEndsAt: utc('2026-12-20') } },
            ['STANDARD'],
            utc('2026-12-20'),
        ],
    ]) {
        test(`${what}: ${expected.toISOString().slice(0, 10)}`, async (t) => {
            const tenant = await pastThePeriod(t, options);

            assert.deepEqual(await datesOf(tenant, plan, cycle ?? options.cycle), expected);
        });
    }

    test('a version of the plan that takes something away: 2027-01-01', async (t) => {
        const tenant = await pastThePeriod(t, {
            planVersionId: 'pv-standard-2',
            onSale: { ...SOLD, STANDARD: 'pv-standard-3' },
        });

        const offered = await tenant.offer();
        assert.equal(offered.class, 'takes-something-away', 'premise: the version waits');
        assert.equal(offered.takesEffectAt, JANUARY.toISOString());

        await tenant.takeTheOffer();
        assert.deepEqual(tenant.account.subscription.pendingEffectiveAt, JANUARY);
    });
});

const THE_RUN = at('2027-01-02T12:00:00.000Z');
const DAYS_THE_RENEWAL_COMES = {
    'the renewal on time': { renews: ['2026-12-01', '2027-01-02'] },
    'the renewal a day after the change': { renews: ['2026-12-11', '2027-01-02'] },
    'the renewal in January, before the run': { renews: ['2027-01-02'] },
    'the renewal in January, after the run': { renews: ['2027-01-03'] },
};

// @requirement SC-CHG-045 — A change that waits for the end of the term waits for the end of the period that runs
describe('the month that runs is charged at the plan the tenant was on', () => {
    for (const [when, { renews }] of Object.entries(DAYS_THE_RENEWAL_COMES)) {
        const theirLife = async (t, options, act) => {
            const tenant = await pastThePeriod(t, { ...options, now: NOVEMBER });
            const days = [
                ...renews.map((day) => [utc(day), () => tenant.account.renew(utc(day))]),
                [THE_TENTH, () => act(tenant)],
                [THE_RUN, () => tenant.run(THE_RUN)],
            ].sort(([a], [b]) => a - b);
            for (const [day, work] of days) {
                tenant.at(day);
                await work();
            }
            return tenant;
        };

        test(`BUSINESS to STANDARD, ${when}: 99 for November and December, 49 from January`, async (t) => {
            const { account } = await theirLife(t, {}, (tenant) => tenant.change('STANDARD'));

            assert.equal(account.subscription.plan, 'STANDARD');
            assert.deepEqual(chargedFor(account), { plan: 99 + 99 + 49 });
        });

        // A month no renewal opened before the run stays uncharged where the
        // run opens a window in another rhythm (`SC-PRIC-150`).
        if (utc(renews[0]) < THE_RUN) {
            test(`STANDARD by the month to the year, ${when}: 49 twice, the year from January`, async (t) => {
                const onStandard = { planVersionId: 'pv-standard' };
                const { account } = await theirLife(t, onStandard, (tenant) =>
                    tenant.change('STANDARD', 'YEARLY'),
                );

                assert.deepEqual(account.subscription.currentPeriodEnd, utc('2028-01-01'));
                assert.deepEqual(chargedFor(account), { plan: 49 + 49 + 490 });
            });
        }

        test(`cancelled to January before, then BUSINESS to STANDARD, ${when}: the end wins`, async (t) => {
            const { account, changesWritten } = await theirLife(
                t,
                { subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: JANUARY } },
                async (tenant) => {
                    const { pendingEffectiveAt } = await tenant.change('STANDARD');
                    assert.deepEqual(pendingEffectiveAt, JANUARY);
                },
            );

            assert.deepEqual(changesWritten, []);
            assert.equal(account.subscription.plan, 'BUSINESS');
            assert.deepEqual(chargedFor(account), { plan: 99 + 99 });
        });
    }
});
