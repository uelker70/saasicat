// A run works through its tenants for minutes, and a tenant's request for a
// moment. A contract concluded for a tenant in between — an add-on booked, an
// operator's refresh — is in force by the time their change and the move of a
// retirement are made: each is made at the time it is by then, not at the time
// the run began. Read as of the beginning, no contract would be in force, and
// the days the move prices would be charged by nobody.
//
// BUSINESS costs 99 a month, its replacement 94 from 1 December, and ECO 29,
// chosen from the 2nd. STANDARD costs 49, its replacement 52 from 1 January.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, NOVEMBER, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const FEBRUARY = utc('2027-02-01');
const ITS_RUN = at('2026-12-02T00:15');
const MINUTE = 60_000;
const MOVED = ['PLAN_VERSION_RETIREMENT_MOVE', null];
const NO_CONTRACT = ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'no-contract'];

const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);
const later = (milliseconds) => new Date(Date.now() + milliseconds);
/** Writes the contract of `tenant` again on what it is bound to, as an operator's refresh does. */
const refreshes = ({ account, freeze }) =>
    freeze.freezeOnPlanChange(
        't1',
        account.subscription.plan,
        account.subscription.billingCycle,
        new Date(),
        null,
    );

/**
 * A tenant of `options` for whom `meanwhile(tenant)` happens once, as the
 * application's query first names the changes due after `passes` was called:
 * those of `named`, where it answers one, or else all of them.
 */
async function aTenantBesideWork(t, options, meanwhile) {
    let isAwaited = false;
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        ...options,
        async names(found) {
            if (!isAwaited) return found;
            isAwaited = false;
            const { named = found } = (await meanwhile(tenant)) ?? {};
            return named;
        },
    });
    return { ...tenant, passes: () => (isAwaited = true) };
}

/** On BUSINESS, replaced from 1 December, with ECO chosen from the 2nd and neither made. */
async function onBusiness(t, meanwhile, options) {
    const tenant = await aTenantBesideWork(
        t,
        { planVersionId: 'pv-business', ...options },
        meanwhile,
    );
    await tenant.tellsOfTheRetirement('pv-business', 'pv-business-2', DECEMBER);
    tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2026-12-02') });
    tenant.at(at('2026-12-01T03:00'));
    await tenant.account.renew(new Date());
    return tenant;
}

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a run of the changes that has worked for five minutes', () => {
    test('makes the move first in place of the contract concluded meanwhile, and December is charged', async (t) => {
        const tenant = await onBusiness(t, async (one) => {
            one.at(later(3 * MINUTE));
            await refreshes(one);
            one.at(later(2 * MINUTE));
        });
        tenant.passes();

        assert.deepEqual(await tenant.run(ITS_RUN), { applied: 1 });

        assert.deepEqual(recorded(tenant), [MOVED]);
        const months = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY, utc('2027-03-01')];
        assert.deepEqual(await tenant.chargedBy(months), [99, 94, 29, 29, 29]);
    });

    test('finds a subscription without a contract as one without: the move is recorded, and the change made', async (t) => {
        const tenant = await onBusiness(t, (one) => one.at(later(5 * MINUTE)), {
            heals: false,
            charged: false,
        });
        for (const contract of tenant.account.contracts.byId.values()) {
            Object.assign(contract, { status: 'terminated', effectiveUntil: utc('2026-11-20') });
        }
        tenant.passes();

        assert.deepEqual(await tenant.run(ITS_RUN), { applied: 1 });

        assert.deepEqual(recorded(tenant), [NO_CONTRACT]);
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-eco');
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
describe('a tenant changes the plan while what is due is made', () => {
    // The year is not renewed: it ends on 1 December, where the month begins.
    test('the move follows the contract the change just wrote, and they are asked again once', async (t) => {
        const tenant = await aTenantBesideWork(
            t,
            { cycle: 'YEARLY', startedAt: utc('2025-12-01') },
            (one) => one.at(later(5)),
        );
        tenant.schedule({ plan: 'STANDARD', names: null, at: DECEMBER });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
        tenant.at(at('2026-12-05T09:00'));
        await tenant.booksPastWhatIsDue(SIGNING);
        tenant.at(at('2027-01-05T09:00'));
        tenant.passes();

        await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.deepEqual(recorded(tenant), [MOVED]);
        assert.equal((await tenant.change('BUSINESS')).immediate, true);

        tenant.at(at('2027-02-05T09:00'));
        await tenant.account.renew(new Date());
        const charged = [];
        for (const month of [utc('2025-12-01'), DECEMBER, JANUARY, FEBRUARY]) {
            charged.push(...(await tenant.chargedBy([month])));
        }
        // The change charges 47 of difference for the 27 of 31 days left: 40.94.
        assert.deepEqual(charged, [490, 49 + 10.45, 52 + 12 + 40.94, 99 + 12]);
    });

    test('a change the application does not name took a while: the move is made all the same', async (t) => {
        const tenant = await aTenantBesideWork(t, {}, async (one) => {
            one.at(later(5));
            await refreshes(one);
            return { named: [] };
        });
        tenant.schedule({ plan: 'STANDARD', names: null, cycle: 'YEARLY', at: DECEMBER });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
        tenant.at(at('2027-01-05T09:00'));
        tenant.passes();

        await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(recorded(tenant), [MOVED]);
    });
});
