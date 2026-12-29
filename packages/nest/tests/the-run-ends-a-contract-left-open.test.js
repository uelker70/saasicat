// A tenant's subscription ended and the store failed to end its contract. The
// end stands, and the contract goes on without one: a tenant that comes back
// would be refused over it, and its deletion would wait for it for good. The
// run that records the ends finds it a quarter of an hour later.
//
// | what ended it                    | the end is written | the run then                   |
// | -------------------------------- | ------------------ | ------------------------------ |
// | at once, on 16 November          | 24.50 credited     | ends the contract on that day  |
// | a cancellation for 1 December    | nothing credited   | ends the contract on that day  |
// | either, and the run fails as well | the same          | records no end, and tries again |

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { credits } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
const QUARTER_OF_AN_HOUR = 15 * 60_000;
const DOWN = () => new Error('the store is down');
const LEFT_OPEN = 'end of the contract';
const after = (moment, ms = QUARTER_OF_AN_HOUR) => new Date(moment.getTime() + ms);

/** Every contract, as its status and when it ends. */
const contractsOf = ({ account }) =>
    [...account.contracts.byId.values()].map(({ status, effectiveUntil }) => [
        status,
        effectiveUntil?.toISOString() ?? null,
    ]);
const planCharges = ({ account }) =>
    account.ledger.rows
        .filter(({ source, origin }) => source === 'plan' && origin !== 'credit')
        .map(({ amountNet }) => Number(amountNet));

/** The two ways a tenant ends it, each with its contract left open, and what the months cost then. */
const WAYS = [
    {
        way: 'ended at once',
        endsAt: CHANGE,
        ends: (tenant) => tenant.endsIt(),
        costs: [24.5, 0, 0],
        contract: ['terminated', CHANGE.toISOString()],
    },
    {
        way: 'cancelled for 1 December',
        endsAt: DECEMBER,
        ends: (tenant) => tenant.cancels(),
        costs: [49, 0, 0],
        contract: ['active', DECEMBER.toISOString()],
    },
];

/** That tenant, its subscription ended by `ends` and its contract still open. */
async function aContractLeftOpen(t, { ends }) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true });
    tenant.at(CHANGE);
    const ending = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE });
    ending.failAt(LEFT_OPEN, DOWN());
    await ends(ending);
    assert.deepEqual(contractsOf(ending), [['active', null]], 'premise: it is left open');
    return ending;
}

// @requirement SC-CANC-046 — A contract left open when its subscription ended is ended by the next run
// @requirement SC-CANC-019 — Recording a cancellation is never blocked by something that follows it
describe('a contract left open when its subscription ended', () => {
    for (const way of WAYS) {
        test(`${way.way}: the next run ends it there and records the end, and the months cost what they do`, async (t) => {
            const tenant = await aContractLeftOpen(t, way);
            tenant.at(after(way.endsAt));

            assert.deepEqual(await tenant.recordsTheEnds(), { ended: 1 });

            assert.deepEqual(contractsOf(tenant), [way.contract]);
            assert.deepEqual(
                tenant.endsOnRecord().map(({ endsAt }) => endsAt),
                [way.endsAt],
            );
            assert.equal(tenant.heldTenants().length, 1);
            assert.deepEqual(await tenant.chargedBy(MONTHS), way.costs);
        });

        test(`${way.way}, and the run fails to end it: no end is recorded, and the run after ends it once`, async (t) => {
            const tenant = await aContractLeftOpen(t, way);
            tenant.at(after(way.endsAt));
            tenant.failAt(LEFT_OPEN, DOWN());

            await assert.rejects(tenant.recordsTheEnds(), /the store is down/);

            assert.deepEqual(contractsOf(tenant), [['active', null]]);
            assert.deepEqual([tenant.endsOnRecord(), tenant.heldTenants()], [[], []]);
            tenant.at(after(way.endsAt, 2 * QUARTER_OF_AN_HOUR));
            assert.deepEqual(await tenant.recordsTheEnds(), { ended: 1 });
            assert.deepEqual(contractsOf(tenant), [way.contract]);
            assert.deepEqual(await tenant.recordsTheEnds(), { ended: 0 });
            assert.deepEqual(await tenant.chargedBy(MONTHS), way.costs);
        });
    }

    test('ended at once and credited once, however often the run comes', async (t) => {
        const tenant = await aContractLeftOpen(t, WAYS[0]);
        for (const quarters of [1, 2, 3]) {
            tenant.at(after(CHANGE, quarters * QUARTER_OF_AN_HOUR));
            await tenant.recordsTheEnds();
        }

        assert.deepEqual(
            credits(tenant.account).map(([, amount]) => Number(amount)),
            [-24.5],
        );
    });

    test('a cancellation that has not landed: the run leaves its contract open until it has', async (t) => {
        const tenant = await aContractLeftOpen(t, WAYS[1]);
        tenant.at(after(CHANGE));

        assert.deepEqual(await tenant.recordsTheEnds(), { ended: 0 });

        assert.deepEqual(contractsOf(tenant), [['active', null]]);
    });

    test('a contract that ended with its subscription is left as it ended', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { heals: true });
        tenant.at(CHANGE);
        const ending = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE });
        await ending.endsIt();
        const before = await ending.stands();
        ending.at(after(CHANGE));

        assert.deepEqual(await ending.recordsTheEnds(), { ended: 1 });

        assert.deepEqual(await ending.stands(), before);
    });
});

// Their version is replaced by one at 52 from 1 December, 14:00, the second
// month they pay. Warehouse is cancelled half an hour after that month ended,
// which writes a contract from 14:30, and the subscription is cancelled at
// 15:00 for 14:00. The move it makes first writes the version at 52 from
// 15:00 on: a contract that begins after the end and is in force on no day.
// December is charged at 52 only while that contract still runs.
//
// @requirement SC-CANC-046 — A contract left open when its subscription ended is ended by the next run
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
test('a contract that begins after the end: December is charged at its price before it is ended', async (t) => {
    const at = (moment) => new Date(`${moment}:00.000Z`);
    const RETIRED_FROM = at('2026-12-01T14:00');
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        startedAt: at('2026-11-01T14:00'),
        addOns: [WAREHOUSE],
    });
    const withoutNotice = () => {
        for (const contract of tenant.account.contracts.byId.values()) {
            contract.cancellationNoticeDays = 0;
        }
    };
    await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', RETIRED_FROM);
    tenant.at(at('2026-12-01T15:00'));
    await tenant.account.renew(new Date());
    const accountFails = t.mock.method(tenant.ports.charges, 'recordDueCharges', async () => {
        throw DOWN();
    });
    tenant.at(at('2027-01-01T14:30'));
    withoutNotice();
    await tenant.endsAddOn(WAREHOUSE);
    tenant.at(at('2027-01-01T15:00'));
    withoutNotice();
    tenant.failAt(LEFT_OPEN, DOWN());
    await tenant.cancels();
    accountFails.mock.restore();
    const [endsAt, open] = [tenant.account.subscription.canceledEffectiveAt, contractsOf(tenant)];
    assert.deepEqual(endsAt, at('2027-01-01T14:00'), 'premise: it lands where the month ended');
    assert.deepEqual(open.at(-1), ['active', null], 'premise: the contract is left open');
    assert.deepEqual(planCharges(tenant), [49], 'premise: December is not charged yet');

    tenant.at(at('2027-01-01T15:15'));
    await tenant.recordsTheEnds();

    assert.deepEqual(planCharges(tenant), [49, 52]);
    const { status, effectiveFrom, effectiveUntil } = [
        ...tenant.account.contracts.byId.values(),
    ].at(-1);
    assert.equal(status, 'terminated');
    assert.deepEqual(effectiveUntil, effectiveFrom, 'in force on no day');
});
