// A tenant on STANDARD at 49 a month whose version is replaced by one at 52
// from 1 January, and who scheduled nothing. Where no run made that move by the
// time they end the subscription at once, come back after its end or conclude an
// offer then, it is made first: no run makes it afterwards, and nobody would
// charge January. That holds whether or not the installation has anything make
// the changes tenants schedule.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { comesBackTo } from './helpers/a-return-beside-a-due-change.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { utc } from './helpers/charge-journal.js';
import { refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const FEBRUARY = utc('2027-02-01');
const MONTHS = [DECEMBER, JANUARY, FEBRUARY];
const DOWN = () => new Error('the store is down');
const MOVED = 'PLAN_VERSION_RETIREMENT_MOVE';
const MOVE_FAILED = 'PLAN_VERSION_RETIREMENT_MOVE_FAILED';

const actionsOf = ({ audited }) => audited.map(({ action }) => action);
const isBoundTo = ({ account }) => account.subscription.planVersion.id;
/** What the account holds for STANDARD from January on. */
const fromJanuary = ({ account }) =>
    account.ledger.rows
        .filter(({ source, periodStart }) => source === 'plan' && periodStart >= JANUARY)
        .map(({ amountNet }) => Number(amountNet));
/** Has the store fail the move at every attempt. */
const cannotBeMoved = (tenant) =>
    tenant.beforeAMoveLocks(() => {
        throw DOWN();
    });

/**
 * That tenant, not moved, and renewed on `renewals`; told of nothing where
 * `isRetired` is false.
 */
async function aTenantNotMoved(
    t,
    { isRetired = true, renewals = [DECEMBER, JANUARY], ...options } = {},
) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
    if (isRetired) await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
    for (const month of renewals) {
        tenant.at(month);
        await tenant.account.renew(month);
    }
    return tenant;
}

/** That tenant, whose subscription ended on 1 February, on the 5th. */
async function anEndedTenant(t, options) {
    const tenant = await aTenantNotMoved(t, options);
    tenant.at(at('2027-01-10T09:00'));
    Object.assign(tenant.account.subscription, {
        canceledAt: new Date(),
        canceledEffectiveAt: FEBRUARY,
    });
    await tenant.freeze.endOnCancellation('t1');
    tenant.at(at('2027-02-05T10:00'));
    return tenant;
}
const comesBack = comesBackTo('ECO', 'MONTHLY')[1];

for (const [where, options] of [
    ['where a run makes scheduled changes', {}],
    ['where nothing makes scheduled changes', { scheduledChangesAreMade: false }],
]) {
    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    // @requirement SC-PRIC-062 — A period from a retirement's date is charged at the replacement's price
    describe(`a move that is due and not made, ${where}`, () => {
        for (const [what, renewals, open] of [
            ['which the page then names: the tenant is asked again once', [DECEMBER], [null, 52]],
            // The move charges it, so the page would show what it showed before.
            ['which its renewal had opened: the tenant is asked once', undefined, [null]],
        ]) {
            test(`is made before the tenant comes back, and January charged, ${what}`, async (t) => {
                const tenant = await anEndedTenant(t, { ...options, renewals });

                const returned = await comesBack(tenant);

                assert.deepEqual(returned.open, open);
                assert.deepEqual(actionsOf(tenant), [MOVED]);
                assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 52, 29]);
            });
        }

        test('is made before an offer is concluded after the end', async (t) => {
            const tenant = await anEndedTenant(t, options);
            const { concludes } = await anOfferBesideADueChange(tenant, { plan: 'STANDARD' });

            await concludes();

            assert.deepEqual(actionsOf(tenant), [MOVED]);
            assert.deepEqual((await tenant.chargedBy(MONTHS)).slice(0, 2), [49, 52]);
        });

        test('is made before the subscription ends at once, and the tenant asked again once', async (t) => {
            const tenant = endsAtOnceUnder(await aTenantNotMoved(t, options), {
                featureKey: 'EXPORT',
            });
            tenant.at(at('2027-01-05T09:00'));

            await assert.rejects(tenant.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
            assert.equal(tenant.account.subscription.canceledAt, null);
            await tenant.endsIt();

            assert.deepEqual(actionsOf(tenant), [MOVED]);
            assert.deepEqual(fromJanuary(tenant), [52, -45.29]);
        });
    });
}

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a move that cannot be made', () => {
    test('keeps nobody from coming back, who is not asked again', async (t) => {
        const tenant = await anEndedTenant(t);
        cannotBeMoved(tenant);

        const { open } = await comesBack(tenant);

        assert.deepEqual(open, [null]);
        assert.deepEqual(actionsOf(tenant), [MOVE_FAILED]);
        assert.equal(tenant.account.subscription.plan, 'ECO');
    });

    test('keeps nobody from ending the subscription at once', async (t) => {
        const tenant = endsAtOnceUnder(await aTenantNotMoved(t), { featureKey: 'EXPORT' });
        tenant.at(at('2027-01-05T09:00'));
        cannotBeMoved(tenant);

        await tenant.endsIt();

        assert.deepEqual(actionsOf(tenant), [MOVE_FAILED]);
        assert.deepEqual(tenant.account.subscription.canceledEffectiveAt, new Date());
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('the end of an add-on alone', () => {
    const endsWarehouse = async (t) => {
        const tenant = endsAtOnceUnder(await aTenantNotMoved(t, { addOns: [WAREHOUSE] }), {
            featureKey: 'WAREHOUSE',
            endsAddOn: true,
        });
        tenant.at(at('2027-01-05T09:00'));
        return tenant;
    };

    test('comes after the move, and the tenant is asked again once', async (t) => {
        const tenant = await endsWarehouse(t);

        await assert.rejects(tenant.endsIt(), refusedWith('CANCELLATION_TERMS_CHANGED'));
        assert.equal(tenant.account.bookings[0].canceledAt, null);
        await tenant.endsIt();

        assert.deepEqual(actionsOf(tenant), [MOVED]);
        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, new Date());
    });

    test('is not held up by a move that cannot be made', async (t) => {
        const tenant = await endsWarehouse(t);
        cannotBeMoved(tenant);

        await tenant.endsIt();

        assert.deepEqual([isBoundTo(tenant), actionsOf(tenant)], ['pv-standard', [MOVE_FAILED]]);
        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, new Date());
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('what leaves a due move to its run', () => {
    test('a cancellation to the end of the period', async (t) => {
        const tenant = await aTenantNotMoved(t);
        tenant.at(at('2027-01-05T09:00'));

        await tenant.cancels();

        assert.deepEqual([isBoundTo(tenant), actionsOf(tenant)], ['pv-standard', []]);
        assert.deepEqual(await tenant.runsTheMoves(new Date()), { moved: 1, failed: 0 });
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a tenant whose version was not retired', () => {
    test('comes back after one look at the notices, asked once', async (t) => {
        const tenant = await anEndedTenant(t, { isRetired: false });
        const looks = t.mock.method(tenant.ports.dueMoves, 'hasDueMoveOn');
        const makes = t.mock.method(tenant.ports.dueMoves, 'makeDueMoveOf');

        const { open } = await comesBack(tenant);

        assert.equal(open.length, 1);
        assert.deepEqual([looks.mock.callCount(), makes.mock.callCount()], [1, 0]);
    });

    test('ends the subscription at once, asked once', async (t) => {
        const tenant = endsAtOnceUnder(await aTenantNotMoved(t, { isRetired: false }), {
            featureKey: 'EXPORT',
        });
        tenant.at(at('2027-01-05T09:00'));

        await tenant.endsIt();

        assert.deepEqual(fromJanuary(tenant), [49, -42.68]);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
test('an offer concluded on the application’s own transaction makes no move, and the log says so', async (t) => {
    const tenant = await anEndedTenant(t);
    const logged = t.mock.method(Logger.prototype, 'error', () => {});
    const { concludes } = await anOfferBesideADueChange(tenant, { plan: 'STANDARD' });

    await concludes({ tx: { over: 'the account' } });

    assert.deepEqual(actionsOf(tenant), []);
    const [line] = logged.mock.calls
        .map(({ arguments: [said] }) => String(said))
        .filter((said) => said.includes("on the caller's transaction"));
    assert.match(line, /move to the replacement of a retired version is not made/);
});
