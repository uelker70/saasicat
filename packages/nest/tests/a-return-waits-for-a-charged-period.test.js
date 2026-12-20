// A tenant whose subscription ended does not come back on a lower plan or in
// a shorter rhythm while a rest of the period it was charged for still runs:
// the rest is worth more than such a plan asks, and the excess is paid to
// nobody. What a plan change makes only at the end of the term waits here for
// the end of the period; the rest of the cases go through at once.
//
// Fahrschule Weber is on STANDARD, 49 a month and 490 a year, charged for the
// period of each case and ended at once by the operator; STARTER, at 19 and
// 190, is the plan below.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    NOV_1,
    OCT_1,
    STANDARD_AT_49,
    STANDARD_YEARLY,
    aChargedTenant,
    bookedInAllAt,
    cancelledInPart,
    endedAtOnce,
    endedAtOnceUnderAWithdrawal,
    movedUpToStandard,
    renewedByTheMonth,
} from './helpers/a-return-over-its-account.js';
import { line } from './helpers/charge-journal.js';
import {
    ADMIN,
    STANDARD_MONTHLY,
    TENANT,
    V2,
    contractsOf,
    endsOf,
    requestOf,
    routeOf,
} from './helpers/subscription-return.js';

const ENDED_ON_THE_5TH = new Date('2026-10-05T08:00:00.000Z');
const ON_THE_15TH = new Date('2026-10-15T08:00:00.000Z');
/** 1 October 2027, midnight in Berlin: where a year charged on 1 October 2026 ends. */
const A_YEAR_ON = new Date('2027-09-30T22:00:00.000Z');

const STARTER_MONTHLY = {
    plan: 'STARTER',
    billingCycle: 'MONTHLY',
    planVersionId: 'pv-starter-1',
};
const STARTER_YEARLY = { ...STARTER_MONTHLY, billingCycle: 'YEARLY' };
/** Charged 490 for the year from 1 October 2026. */
const A_YEAR = {
    cycle: 'YEARLY',
    period: { start: OCT_1, end: A_YEAR_ON },
    lines: [line('plan', 'STANDARD', 490, { sourceVersionId: V2.id, billingCycle: 'yearly' })],
};

/** STARTER, the plan below STANDARD, charged for October or for that year. */
const STARTERS_MONTH = {
    lines: [line('plan', 'STARTER', 19, { sourceVersionId: 'pv-starter-1' })],
};
const STARTERS_YEAR = {
    ...A_YEAR,
    lines: [
        line('plan', 'STARTER', 190, { sourceVersionId: 'pv-starter-1', billingCycle: 'yearly' }),
    ],
};

const CODE = 'TENANT_RETURN_CHARGED_PERIOD_RUNS';

/** The tenant of `world` ended on the 5th, the clock at `at`. */
async function ended(t, world, at = ON_THE_15TH, end = endedAtOnce) {
    const charged = await aChargedTenant(world);
    await end(charged, ENDED_ON_THE_5TH);
    t.mock.timers.enable({ apis: ['Date'], now: at.getTime() });
    return charged;
}

const refusedUntil = (availableFrom) => (error) => {
    assert.equal(error.getStatus(), 409);
    const { code, params, dayParams } = error.response;
    assert.deepEqual(
        { code, params, dayParams },
        { code: CODE, params: { availableFrom }, dayParams: ['availableFrom'] },
    );
    return true;
};

/** `choice` is refused at `at` until `availableFrom`, in its preview and as it is taken out, and nothing is written. */
async function waits({ tenant, ledger }, choice, at, availableFrom) {
    const written = ledger.rows.length;
    const shown = await tenant.service.preview(TENANT, choice, at);
    assert.deepEqual(
        shown.blockers.map(({ code, params }) => [code, params]),
        [[CODE, { availableFrom }]],
    );
    assert.deepEqual([shown.price, shown.dueNet, shown.proration], [null, null, null]);

    await assert.rejects(
        tenant.service.takeOut(TENANT, choice, ADMIN, at),
        refusedUntil(availableFrom),
    );
    assert.equal((await contractsOf(tenant)).length, 1);
    assert.equal(endsOf(tenant)[0].liftedAt, null);
    assert.equal(ledger.rows.length, written);
}

/** `choice` goes through at `at`, its preview without a blocker. */
async function goesThrough({ tenant }, choice, at) {
    const shown = await tenant.service.preview(TENANT, choice, at);
    assert.deepEqual(shown.blockers, []);
    await tenant.service.takeOut(TENANT, { ...choice, expectedDueNet: shown.dueNet }, ADMIN, at);
    assert.equal((await contractsOf(tenant)).length, 2);
    return shown;
}

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('a return on a lower plan or in a shorter rhythm inside a period charged', () => {
    for (const [what, world, choice, availableFrom] of [
        ['a lower plan by the month', {}, STARTER_MONTHLY, '2026-11-01'],
        ['a lower plan by the year, dearer than the month', {}, STARTER_YEARLY, '2026-11-01'],
        ['the same plan by the month, inside a year', A_YEAR, STANDARD_MONTHLY, '2027-10-01'],
        [
            'a higher plan by the month, inside a year',
            STARTERS_YEAR,
            STANDARD_MONTHLY,
            '2027-10-01',
        ],
        ['a lower plan by the year, inside a year', A_YEAR, STARTER_YEARLY, '2027-10-01'],
    ]) {
        test(`${what} waits for the period to end`, async (t) => {
            await waits(await ended(t, world), choice, ON_THE_15TH, availableFrom);
        });
    }

    for (const [what, world, choice] of [
        ['the same plan in the same rhythm', {}, STANDARD_MONTHLY],
        ['the same plan by the year, after a month', {}, STANDARD_YEARLY],
        ['a higher plan by the month', STARTERS_MONTH, STANDARD_MONTHLY],
        ['a higher plan by the year, inside a year', STARTERS_YEAR, STANDARD_YEARLY],
    ]) {
        test(`${what} goes through at once`, async (t) => {
            await goesThrough(await ended(t, world), choice, ON_THE_15TH);
        });
    }

    test('in the last moment of the period it waits still', async (t) => {
        const last = new Date(NOV_1.getTime() - 1);
        await waits(await ended(t, {}, last), STARTER_MONTHLY, last, '2026-11-01');
    });

    test('in the first moment after it every plan is open again, at its price', async (t) => {
        const shown = await goesThrough(await ended(t, {}, NOV_1), STARTER_MONTHLY, NOV_1);

        assert.deepEqual([shown.dueNet, shown.proration], [19, null]);
    });

    test('a period that ends in the afternoon names the day after, free at any hour', async (t) => {
        const end = new Date('2026-11-01T14:00:00.000Z');
        const world = { period: { start: new Date('2026-10-01T13:00:00.000Z'), end } };

        await waits(await ended(t, world), STARTER_MONTHLY, ON_THE_15TH, '2026-11-02');
    });

    test('moved up inside its month: the plan it left waits, the one it moved to does not', async (t) => {
        const moved = async (charged, at) => {
            await movedUpToStandard(charged, new Date('2026-10-03T08:00:00.000Z'));
            await endedAtOnce(charged, at);
        };
        const onStarter = {
            ...STARTERS_MONTH,
            row: { plan: 'STARTER', planVersionId: 'pv-starter-1' },
        };
        const world = await ended(t, onStarter, ON_THE_15TH, moved);
        assert.deepEqual(
            world.ledger.rows.map((row) => row.origin),
            ['renewal', 'planChange'],
        );

        const starter = await world.tenant.service.preview(TENANT, STARTER_MONTHLY, ON_THE_15TH);
        const standard = await world.tenant.service.preview(TENANT, STANDARD_MONTHLY, ON_THE_15TH);

        assert.deepEqual(
            starter.blockers.map(({ code }) => code),
            [CODE],
        );
        assert.deepEqual(standard.blockers, []);
    });

    test('the operator acting as the tenant reads the same answer, and takes nothing out', async (t) => {
        const { tenant } = await ended(t, {});
        const operator = requestOf('SUPER_ADMIN');

        const shown = await routeOf(tenant).preview(operator, STARTER_MONTHLY);

        assert.deepEqual(shown.blockers[0].params, { availableFrom: '2026-11-01' });
        await assert.rejects(
            routeOf(tenant).takeOut(operator, STARTER_MONTHLY),
            (error) => error.getResponse().code === 'TENANT_RETURN_NOT_FOR_OPERATOR',
        );
    });
});

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('a period nothing is left to sit out of', () => {
    test('its invoice cancelled in full: any plan, at its price', async (t) => {
        const world = await ended(t, {});
        await cancelledInPart(world, 49);

        const shown = await goesThrough(world, STARTER_MONTHLY, ON_THE_15TH);

        assert.equal(shown.dueNet, 19);
    });

    test('its invoice cancelled in part, a rest of it still costs: the lower plan waits', async (t) => {
        const world = await ended(t, {});
        await cancelledInPart(world, 48);

        await waits(world, STARTER_MONTHLY, ON_THE_15TH, '2026-11-01');
    });

    test('its rest credited as it ended: any plan', async (t) => {
        const world = await ended(t, {}, ON_THE_15TH, endedAtOnceUnderAWithdrawal);

        const shown = await goesThrough(world, STARTER_MONTHLY, ON_THE_15TH);

        assert.equal(shown.dueNet, 19);
    });

    test('charged nothing: any plan', async (t) => {
        const free = { lines: [line('plan', 'STANDARD', 0, { sourceVersionId: V2.id })] };

        await goesThrough(await ended(t, free), STARTER_MONTHLY, ON_THE_15TH);
    });

    test('never charged though it was owed: it is charged first, so the lower plan waits', async (t) => {
        await waits(await ended(t, { charged: false }), STARTER_MONTHLY, ON_THE_15TH, '2026-11-01');
    });

    test('an add-on’s rest alone holds nobody: the plan’s month was cancelled', async (t) => {
        const world = await ended(t, { addOn: true, lines: [STANDARD_AT_49()] });
        await cancelledInPart(world, 49);

        await goesThrough(world, STARTER_MONTHLY, ON_THE_15TH);
    });
});

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('a tenant that cannot take its own plan again in its rhythm waits with no other', () => {
    for (const [what, world, sale, choice, due, rest] of [
        ['its plan is off sale', {}, { gone: ['STANDARD'] }, STARTER_MONTHLY, 0, 26.87],
        [
            'its plan is off sale, and the one chosen costs more than the rest',
            {},
            { gone: ['STANDARD'] },
            STARTER_YEARLY,
            163.13,
            26.87,
        ],
        [
            'its plan is sold only by a contract of its own',
            {},
            { byContract: ['STANDARD'] },
            STARTER_MONTHLY,
            0,
            26.87,
        ],
        [
            'its plan is sold by the month alone, after a year',
            A_YEAR,
            { monthlyOnly: ['STANDARD'] },
            STANDARD_MONTHLY,
            0,
            471.21,
        ],
        [
            'its plan is sold by the month alone, after a year: a lower one too',
            A_YEAR,
            { monthlyOnly: ['STANDARD'] },
            STARTER_YEARLY,
            0,
            471.21,
        ],
    ]) {
        test(`${what}: ${due} is due, ${rest} of the period set off`, async (t) => {
            const charged = await ended(t, { ...world, sale });

            const shown = await goesThrough(charged, choice, ON_THE_15TH);

            assert.equal(shown.dueNet, due);
            assert.equal(shown.proration.remainderNet, rest);
            assert.equal(bookedInAllAt(charged, ON_THE_15TH), due);
        });
    }

    test('what is left of the rest lapses: named before, and no later month is less for it', async (t) => {
        const world = await ended(t, { sale: { gone: ['STANDARD'] } });

        const { proration } = await goesThrough(world, STARTER_MONTHLY, ON_THE_15TH);

        // 19 less 26.87: 7.87 of the rest is paid out to nobody.
        assert.deepEqual([proration.rawDeltaNet, proration.isFree], [-7.87, true]);
        assert.deepEqual(await renewedByTheMonth(world, 2), [[['plan', 19]], [['plan', 19]]]);
    });

    test('a year’s rest is set off once: from the second month on, the whole price', async (t) => {
        const world = await ended(t, { ...A_YEAR, sale: { monthlyOnly: ['STANDARD'] } });

        await goesThrough(world, STANDARD_MONTHLY, ON_THE_15TH);

        assert.deepEqual(await renewedByTheMonth(world, 2), [[['plan', 59]], [['plan', 59]]]);
    });

    for (const [what, sale] of [
        ['a newer version of its plan on sale', {}],
        ['sold by the month alone, after a month', { monthlyOnly: ['STANDARD'] }],
        ['another plan off sale', { gone: ['ENTERPRISE'] }],
    ]) {
        test(`${what}: it can take its own again, so the lower plan waits`, async (t) => {
            await waits(await ended(t, { sale }), STARTER_MONTHLY, ON_THE_15TH, '2026-11-01');
        });
    }

    test('its plan on sale again before it confirms: the lower plan waits again', async (t) => {
        const world = await ended(t, { sale: { gone: ['STANDARD'] } });
        const shown = await world.tenant.service.preview(TENANT, STARTER_MONTHLY, ON_THE_15TH);
        assert.deepEqual(shown.blockers, []);

        world.tenant.sale.gone = [];

        await waits(world, STARTER_MONTHLY, ON_THE_15TH, '2026-11-01');
    });

    test('its plan on sale again while it waits for the lock: refused there, and undone', async (t) => {
        const world = await ended(t, { sale: { gone: ['STANDARD'] } });
        const { tenant } = world;
        const lock = tenant.holds.lockAllOf.bind(tenant.holds);
        tenant.holds.lockAllOf = async (...given) => {
            const locked = await lock(...given);
            tenant.sale.gone = [];
            tenant.sale.asked = [];
            return locked;
        };

        await assert.rejects(
            tenant.service.takeOut(TENANT, STARTER_MONTHLY, ADMIN, ON_THE_15TH),
            refusedUntil('2026-11-01'),
        );

        assert.ok(tenant.sale.asked.length > 0);
        assert.ok(
            tenant.sale.asked.every(([, onTheTransaction]) => onTheTransaction),
            'what is on sale is read on the transaction',
        );
        assert.equal((await contractsOf(tenant)).length, 1);
        assert.equal(endsOf(tenant)[0].liftedAt, null);
    });
});

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('a return refused once it holds the lock', () => {
    test('the period read there runs, whatever was read before: refused, and undone', async (t) => {
        const world = await ended(t, {});
        const { charges } = world.tenant;
        const asked = charges.chargedPeriodAt;
        const reads = [];
        charges.chargedPeriodAt = async (tenantId, at, tx) => {
            reads.push([tenantId, tx !== undefined]);
            return tx === undefined ? null : asked(tenantId, at, tx);
        };

        await assert.rejects(
            world.tenant.service.takeOut(TENANT, STARTER_MONTHLY, ADMIN, ON_THE_15TH),
            refusedUntil('2026-11-01'),
        );

        assert.deepEqual(reads, [
            [TENANT, false],
            [TENANT, true],
        ]);
        assert.equal((await contractsOf(world.tenant)).length, 1);
        assert.equal(endsOf(world.tenant)[0].liftedAt, null);
        assert.equal(world.tenant.subscription.row.status, 'CANCELED');
    });
});
