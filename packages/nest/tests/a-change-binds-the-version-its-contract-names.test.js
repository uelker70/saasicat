// The contract of a plan change is composed before the change is written, from
// the version the change is about to bind. So the two have to end on the same
// version: a tenant promised 49 is not moved to 52 because the version at 49
// cannot be read, and a subscription left on another version than its contract
// names is charged nothing for its plan.
//
// | what happens                                  | the tenant           | the run                       |
// | --------------------------------------------- | -------------------- | ----------------------------- |
// | the version named cannot be read              | 503, nothing written | due, 'contract-not-written'   |
// | it cannot once the charges are recorded       | 503, nothing written | due, 'contract-not-written'   |
// | the store binds another version               | 503, nothing written | due, 'contract-not-written'   |
// | the record does not say what is bound         | made                 | made                          |
// | the charges of a running month are missing    | charged first, the   | charged first, the            |
// |                                               | discount cut short   | discount cut short            |
// | the contract is refused after the charges     | the contract's code  | due, 'contract-refused'       |
//
// STANDARD costs 49 a month in version 1, which the tenant is on or was
// promised, and 52 in version 3, which is on sale. BUSINESS costs 99, or 990 a
// year.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { CHANGE, DECEMBER, JANUARY, ON_SALE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { discountLine, utc } from './helpers/charge-journal.js';

Logger.overrideLogger(false);

const ON_THE_DAY = new Date('2026-12-01T00:15:00.000Z');
const OFFERED = { ...ON_SALE, STANDARD: 'pv-standard-2' };
/** The change to STANDARD at the 49 it was scheduled at, from BUSINESS. */
const DOWNGRADE = { plan: 'STANDARD', names: 'pv-standard', at: DECEMBER };

const refusedWith = (code) => (error) => {
    assert.equal(error.getResponse?.().code, code, String(error));
    return true;
};

/** The errors logged from here on. */
function errorsLogged(t) {
    const { mock } = t.mock.method(Logger.prototype, 'error', () => {});
    return () => mock.calls.map((call) => call.arguments[0]);
}

/**
 * The ways a tenant changes, at 16 November and on version 1 of STANDARD:
 * `make` makes the change, `names` is the version it is quoted at, and `what`
 * the log calls it.
 */
const BY_THE_TENANT = {
    'a plan change': {
        make: (tenant) => tenant.change('BUSINESS'),
        names: 'pv-business',
        plan: 'BUSINESS',
        what: 'a plan change',
    },
    'a version switch': {
        make: (tenant) => tenant.takeTheOffer(),
        names: 'pv-standard-2',
        plan: 'STANDARD',
        what: 'a version switch',
        world: { onSale: OFFERED },
    },
};

/** That `way` is refused with 503, writes nothing and logs `reason`. */
async function assertNothingWritten(t, tenant, way, reason) {
    const before = await tenant.stands();
    const logged = errorsLogged(t);

    await assert.rejects(way.make(tenant), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

    assert.deepEqual(await tenant.stands(), before);
    assert.deepEqual(logged(), [
        `Nothing of ${way.what} of tenant t1 was written: Error: ${reason}`,
    ]);
}

/** That the run leaves the change due, writes nothing and records `failure`. */
async function assertLeftDue(tenant, failure, at = ON_THE_DAY) {
    const before = await tenant.stands();

    assert.deepEqual(await tenant.run(at), { applied: 0 });

    assert.deepEqual(await tenant.stands(), before);
    assert.equal(tenant.audited.length, 1);
    const { reason, error, code } = tenant.audited[0].changes;
    assert.deepEqual({ reason, error, code }, { error: undefined, code: undefined, ...failure });
}

const unreadable = (plan, id) =>
    `No version of plan '${plan}' (${id}) can be read that the change would bind, so no ` +
    'contract can name it.';

describe('the version a change names cannot be read', () => {
    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        // @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
        test(`${name}: refused, with plan and contract as they were, and the log names the version`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, way.world);
            tenant.at(CHANGE);
            tenant.beforeItComposes(() => tenant.losesTheVersion(way.names));

            await assertNothingWritten(t, tenant, way, unreadable(way.plan, way.names));
        });
    }

    // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
    test('the run: STANDARD promised at 49 is not made at the 52 on sale', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { planVersionId: 'pv-business' });
        tenant.schedule(DOWNGRADE);
        tenant.losesTheVersion('pv-standard');

        await assertLeftDue(tenant, {
            reason: 'contract-not-written',
            error: `Error: ${unreadable('STANDARD', 'pv-standard')}`,
        });
    });

    // @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
    test('only once the charges are recorded, for a change into a year: refused as well', async (t) => {
        const way = {
            ...BY_THE_TENANT['a plan change'],
            make: (tenant) => tenant.change('BUSINESS', 'YEARLY'),
        };
        const tenant = await aTenantChangingItsPlan(t);
        tenant.at(CHANGE);
        tenant.beforeItComposes(() => {
            tenant.beforeItComposes(() => tenant.losesTheVersion(way.names));
        });

        await assertNothingWritten(t, tenant, way, unreadable(way.plan, way.names));
    });
});

describe('the store binds another version than the contract of the change names', () => {
    const mismatch = (bound, named) =>
        `The change left the subscription on plan version '${bound}', and its contract names ` +
        `'${named}'. \`TenantSubscriptionWritePort.changePlanImmediate\` has to bind the ` +
        'version it is given as `quotedPlanVersionId`, or keep the one bound where ' +
        '`keepsBoundVersion` is set, on the transaction it is given.';

    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        // @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
        test(`${name}, the version left as it was: refused, and nothing stands`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, {
                ...way.world,
                binds: () => 'pv-standard',
            });
            tenant.at(CHANGE);

            await assertNothingWritten(t, tenant, way, mismatch('pv-standard', way.names));
            assert.equal(tenant.changesWritten.length, 1, 'the change was not written first');
        });
    }

    // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
    test('the run, the version on sale in place of the one promised: due, with nothing written', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            planVersionId: 'pv-business',
            binds: ({ planId }) => ON_SALE[planId],
        });
        tenant.schedule(DOWNGRADE);

        await assertLeftDue(tenant, {
            reason: 'contract-not-written',
            error: `Error: ${mismatch('pv-standard-3', 'pv-standard')}`,
        });
        assert.equal(tenant.changesWritten.length, 1, 'the change was not written first');
    });

    // @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
    test('a subscription record that does not say which version is bound: made', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { saysWhatIsBound: false });
        tenant.at(CHANGE);

        await tenant.change('BUSINESS');

        const contract = await tenant.contractAt(new Date());
        assert.equal(contract.originalPlanVersionId, 'pv-business');
    });
});

// 7 off each month for six months, of which November is charged. The window
// has moved on to December, and December is not charged. Making the change
// charges it, so four of the six months are left: 28 off the year. A contract
// composed before that charge would still count December and take 35 off.
describe('a month nobody charged yet, before a change into a year while a discount runs', () => {
    const SEVEN_OFF_FOR_SIX_MONTHS = discountLine(7, {
        promoCode: {
            code: 'WELCOME',
            valueType: 'ABSOLUTE',
            value: 7,
            durationType: 'MONTHS',
            durationValue: 6,
            resolvedAmountNet: 7,
        },
    });

    async function withDecemberUncharged(t) {
        const tenant = await aTenantChangingItsPlan(t, {
            lines: [SEVEN_OFF_FOR_SIX_MONTHS],
            onSale: { ...ON_SALE, STANDARD: 'pv-standard' },
        });
        Object.assign(tenant.account.subscription, {
            currentPeriodStart: DECEMBER,
            currentPeriodEnd: JANUARY,
        });
        return tenant;
    }
    const totalOf = (contract) => Number(contract.priceSnapshot.totalNet);

    // @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
    test('a plan change takes 28 off the 990 of the year: 962', async (t) => {
        const tenant = await withDecemberUncharged(t);
        tenant.at(utc('2026-12-10'));

        await tenant.change('BUSINESS', 'YEARLY');

        assert.equal(totalOf(await tenant.contractAt(new Date())), 962);
    });

    // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
    test('the run takes 28 off the 490 of the year: 462', async (t) => {
        const tenant = await withDecemberUncharged(t);
        tenant.schedule({ plan: 'STANDARD', names: 'pv-standard', cycle: 'YEARLY', at: JANUARY });

        assert.deepEqual(await tenant.run(new Date('2027-01-01T01:00:00.000Z')), { applied: 1 });

        assert.equal(totalOf(await tenant.contractAt(new Date())), 462);
    });
});

// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('what the run tells the store and the operator of a scheduled change', () => {
    const CASES = [
        [
            'another version: that one and no other',
            { plan: 'BUSINESS', names: 'pv-business' },
            { keeps: false, quoted: 'pv-business', only: true },
        ],
        [
            'the version bound, into the year: that one kept',
            { plan: 'STANDARD', names: 'pv-standard', cycle: 'YEARLY' },
            { keeps: true, quoted: null, only: undefined },
        ],
        [
            'no version, into the year: the one bound kept',
            { plan: 'STANDARD', names: null, cycle: 'YEARLY' },
            { keeps: true, quoted: null, only: undefined },
        ],
        [
            'a version that ended before the date: the one the contract names instead',
            { plan: 'STANDARD', names: 'pv-standard-ended' },
            { keeps: false, quoted: 'pv-standard-3', only: true },
            'pv-business',
        ],
    ];
    for (const [name, change, expected, planVersionId = 'pv-standard'] of CASES) {
        test(`names ${name}`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, { planVersionId });
            tenant.schedule({ ...change, at: DECEMBER });

            assert.deepEqual(await tenant.run(ON_THE_DAY), { applied: 1 });

            const [written] = tenant.changesWritten;
            assert.deepEqual(
                {
                    keeps: written.keepsBoundVersion,
                    quoted: written.quotedPlanVersionId,
                    only: written.quotedVersionOnly,
                },
                expected,
            );
            const contract = await tenant.contractAt(ON_THE_DAY);
            assert.equal(
                contract.originalPlanVersionId,
                tenant.account.subscription.planVersion.id,
            );
        });
    }

    test('a contract refused only once the charges are recorded: due, with its code', async (t) => {
        const tenant = await aTenantChangingItsPlan(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: DECEMBER });
        tenant.beforeItComposes(() => {
            tenant.beforeItComposes(() => {
                tenant.platform.subscribers.findByTenantId = async () => null;
            });
        });

        await assertLeftDue(tenant, { reason: 'contract-refused', code: 'SUBSCRIBER_REQUIRED' });
        assert.deepEqual(tenant.changesWritten, [], 'the change was written');
    });

    for (const place of ['change', 'commit']) {
        test(`a store that fails at the ${place}: the entry names the subscription and the plan it stays on`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t);
            tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: DECEMBER });
            tenant.failAt(place, new Error('connection reset'));

            await tenant.run(ON_THE_DAY);

            const [{ entity, entityId, tenantId, changes }] = tenant.audited;
            assert.deepEqual([entity, entityId, tenantId], ['Subscription', 'sub-1', 't1']);
            assert.deepEqual(changes, {
                tenantId: 't1',
                fromPlan: 'STANDARD',
                toPlan: 'BUSINESS',
                toCycle: 'MONTHLY',
                toPlanVersionId: 'pv-business',
                reason: 'failed',
                error: 'Error: connection reset',
            });
        });
    }
});

// @requirement SC-CHG-036 — A plan change made at once is written with its contract, or not at all
describe('a store that fails a change made at once', () => {
    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        test(`${name}: the log says what of whom was not written, and what the store threw`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, way.world);
            tenant.at(CHANGE);
            tenant.failAt('contract', new Error('connection reset'));

            await assertNothingWritten(t, tenant, way, 'connection reset');
        });
    }
});
