// What a cancellation takes back of the unused rest of a period that a later
// one set off (`SC-PRIC-119`): a tenant upgrades into a year, or returns while
// its month still runs, and pays for the new period less the rest of the month;
// afterwards the operator cancels the month's invoice. The month then costs
// less, so less of it was there to set off, and the new period asks the
// difference.
//
// The services that do it in production, over one journal
// (`helpers/an-invoiced-account.js`). April 2026 costs 49; on 16 April, fifteen
// of its thirty days are left, 24.50, and the year at 990 is charged 965.50.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { anAprilInvoiced, archive, on, standard } from './helpers/an-invoiced-account.js';
import { planReductionLine } from './helpers/charge-journal.js';

const UPGRADE = on('04-16');
const YEAR_ENDS = new Date('2027-04-16T00:00:00.000+02:00');
const CANCELLED = on('04-22');
const LATER = on('04-24');

const YEARLY = () => [
    standard(990, { sourceVersionId: 'pv-standard-yearly', billingCycle: 'yearly' }),
];
const told = (invoices) =>
    invoices.map((invoice) => invoice.lines.map((one) => [one.origin, one.source, one.amountNet]));

/**
 * April, then the year at 990 from the 16th, each invoiced: 49 and 965.50.
 * `beside` runs on beside either plan.
 */
async function upgraded({ beside = [], lines = [standard(), ...beside], ...options } = {}) {
    const world = await anAprilInvoiced({ withdrawnFrom: null, lines, ...options });
    const invoices = await world.opensAPeriod(UPGRADE, YEAR_ENDS, [...YEARLY(), ...beside]);
    return { ...world, year: invoices.find((one) => one.lines[0].origin === 'planChange') };
}

// @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a month set off against a year and then cancelled: the year asks the difference', () => {
    for (const { name, owed, takenBack, asks } of [
        {
            name: 'April owed at nothing: the 24.50 are taken back, and the year costs its 990',
            owed: 0,
            takenBack: 24.5,
            asks: 990,
        },
        {
            name: 'April owed at 29: 14.50 stay set off, 10 are taken back',
            owed: 29,
            takenBack: 10,
            asks: 1004.5,
        },
    ]) {
        test(`upgraded, then cancelled: ${name}`, async () => {
            const world = await upgraded();

            await world.cancel(world.april, owed, CANCELLED);

            assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-16', takenBack]]);
            assert.equal(world.asks(), asks);
            assert.deepEqual(told(await world.invoiced(CANCELLED)), [
                [['restTakenBack', 'plan', takenBack]],
            ]);
            assert.equal(world.documentsSay(), asks);
            assert.deepEqual(await world.account.charge(CANCELLED), [], 'a run finds nothing left');
        });

        test(`cancelled, then upgraded, comes to the same: ${name}`, async () => {
            const world = await anAprilInvoiced({ withdrawnFrom: null });
            await world.cancel(world.april, owed, on('04-14'));

            await world.opensAPeriod(UPGRADE, YEAR_ENDS, YEARLY());

            assert.deepEqual(world.of('restTakenBack'), []);
            assert.equal(world.asks(), asks);
        });
    }

    test('the entry is the year’s: its contract, its line, its period', async () => {
        const world = await upgraded();
        const { journal } = world.installation;
        const year = journal.find((row) => row.origin === 'planChange');

        await world.cancel(world.april, 0, CANCELLED);

        const entry = journal.at(-1);
        assert.deepEqual(
            { ...entry, id: null, createdAt: null },
            {
                ...year,
                id: null,
                createdAt: null,
                origin: 'restTakenBack',
                sourceRef: `${world.april.id}/${year.id}`,
                amountNet: 24.5,
                bookedAt: CANCELLED,
            },
        );
    });

    test('owed at 29, then its replacement owed at nothing: 10, then the 14.50 left', async () => {
        const world = await upgraded();
        const { replacement } = await world.cancel(world.april, 29, CANCELLED);

        await world.cancel(replacement, 0, LATER);

        assert.deepEqual(
            world.of('restTakenBack').map(([, , amount]) => amount),
            [10, 14.5],
        );
        assert.equal(world.asks(), 990);
    });

    test('a reduction on its own invoice moves first, and the rest by what April costs then', async () => {
        // EXPORT is missing from 10 April and takes the whole price off its
        // days: 34.30 for twenty-one, of which the upgrade leaves six, 9.80.
        const world = await upgraded({
            lines: [standard(), planReductionLine(49)],
            withdrawnFrom: on('04-10'),
            toldLater: true,
        });
        assert.equal(world.asks(), 49 - 9.8 + 965.5);

        await world.cancel(world.april, 8, CANCELLED);

        // At 8 the six days cost 1.60, and fifteen of thirty days 4.
        assert.deepEqual(world.of('reductionTakenBack').at(-1), ['discount', '2026-04-10', 8.2]);
        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-16', 20.5]]);
        assert.equal(world.asks(), 8 - 1.6 + 986);
    });
});

// @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
describe('an add-on that ran beside the month was set off nowhere: the year asks nothing for it', () => {
    test('only the add-on owed at nothing: the account falls by its 10', async () => {
        const world = await upgraded({ beside: [archive()] });
        assert.equal(world.asks(), 49 + 10 + 965.5);

        await world.cancel(world.april, { bundle: 0 }, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), []);
        assert.equal(world.asks(), 49 + 965.5);
        assert.deepEqual(await world.account.charge(CANCELLED), [], 'a run finds nothing left');
    });

    test('the whole of April owed at nothing: the plan’s 24.50, and nothing for the add-on', async () => {
        const world = await upgraded({ beside: [archive()] });

        await world.cancel(world.april, 0, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-16', 24.5]]);
        assert.equal(world.asks(), 990);
    });
});

// @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
describe('what the operator has said of the year stands', () => {
    test('the year not owed at all: April’s cancellation asks nothing under it', async () => {
        const world = await upgraded();
        await world.cancel(world.year, 0, CANCELLED);

        await world.cancel(world.april, 0, LATER);

        assert.deepEqual(world.of('restTakenBack'), []);
        assert.equal(world.asks(), 0);
    });

    test('the year owed in part: what April no longer covers is asked beside it', async () => {
        const world = await upgraded();
        await world.cancel(world.year, 500, CANCELLED);

        await world.cancel(world.april, 0, LATER);

        assert.equal(world.asks(), 524.5);
    });

    test('a take-back waived stays waived when April is lowered once more', async () => {
        const world = await upgraded();
        const { replacement } = await world.cancel(world.april, 29, CANCELLED);
        const [takenBack] = await world.invoiced(CANCELLED);
        await world.cancel(takenBack, 0, LATER);

        await world.cancel(replacement, 0, LATER);

        assert.equal(world.of('restTakenBack').at(-1)[2], 14.5);
        assert.equal(world.asks(), 980, 'the 10 waived stay the customer’s');
    });

    test('never more than the year set off, where an application charged it itself', async () => {
        const world = await anAprilInvoiced({ withdrawnFrom: null });
        const { account, installation, ledger } = world;
        await account.supersede(UPGRADE);
        const contract = await account.contract({ effectiveFrom: UPGRADE, lineItems: YEARLY() });
        await ledger.recordCharges([
            {
                ...structuredClone(installation.journal[0]),
                contractId: contract.id,
                contractLineItemId: contract.lineItems[0].id,
                origin: 'planChange',
                periodStart: UPGRADE,
                periodEnd: YEAR_ENDS,
                amountNet: 980,
                bookedAt: UPGRADE,
            },
        ]);

        await world.cancel(world.april, 0, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-16', 10]]);
        assert.equal(world.asks(), 990);
    });
});

// @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
describe('a year returned from into a month: the month asks what the year no longer covers', () => {
    const BACK = on('04-26');
    const MONTH_ENDS = on('05-26');

    /** The year at 990 from 16 April; ten days later a month at 59 opens inside it, and costs nothing. */
    async function returnedIntoAMonth() {
        const world = await upgraded();
        world.account.endAtOnce(on('04-25'));
        await world.run(on('04-25'));
        assert.deepEqual(world.of('credit'), [], 'no feature was withdrawn: no rest is credited');
        await world.opensAPeriod(BACK, MONTH_ENDS, [
            standard(59, { sourceVersionId: 'pv-standard-3' }),
        ]);
        assert.equal(world.installation.journal.at(-1).amountNet, 0);
        return world;
    }

    for (const { name, owed, takenBack } of [
        { name: 'the year owed at 100: its rest still covers the month', owed: 100, takenBack: [] },
        {
            // 35.50 × 355/365 = 34.53.
            name: 'the year owed at 35.50: 34.53 are left of it, and the month asks 24.47',
            owed: 35.5,
            takenBack: [24.47],
        },
        { name: 'the year owed at nothing: the month asks its 59', owed: 0, takenBack: [59] },
    ]) {
        test(`back on a month at 59: ${name}`, async () => {
            const world = await returnedIntoAMonth();

            await world.cancel(world.year, owed, on('04-28'));

            assert.deepEqual(
                world.of('restTakenBack').map(([, , amount]) => amount),
                takenBack,
            );
        });
    }
});

// @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
describe('a period that set off less costs more, and its own rest grows with it', () => {
    test('the year ended at once too: of the 24.50 asked, its unused days go back', async () => {
        const inOrder = await anAprilInvoiced({ withdrawnFrom: on('04-18') });
        await inOrder.cancel(inOrder.april, 0, on('04-14'));
        await inOrder.opensAPeriod(UPGRADE, YEAR_ENDS, YEARLY());
        await inOrder.endedAtOnce(on('04-20'));

        const world = await upgraded({ withdrawnFrom: on('04-18') });
        await world.endedAtOnce(on('04-20'));
        await world.cancel(world.april, 0, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-16', 24.5]]);
        assert.deepEqual(world.of('credit'), [
            ['plan', '2026-04-20', -954.92],
            ['plan', '2026-04-20', -24.23],
        ]);
        assert.deepEqual(inOrder.of('credit'), [['plan', '2026-04-20', -979.15]]);
        assert.equal(world.asks(), inOrder.asks());
        assert.deepEqual(told(await world.invoiced(CANCELLED)), [
            [
                ['restTakenBack', 'plan', 24.5],
                ['credit', 'plan', -24.23],
            ],
        ]);
    });

    describe('a month returned into twice', () => {
        const FIRST = on('04-10');
        const SECOND = on('04-20');
        const at = (price, version) => [standard(price, { sourceVersionId: version })];

        /** Left on the 9th for a month at 59, and on the 19th for one at 69: that month's invoice. */
        async function returnedTwice(world) {
            world.account.endAtOnce(on('04-09'));
            await world.run(on('04-09'));
            await world.opensAPeriod(FIRST, on('05-10'), at(59, 'pv-standard-3'));
            world.account.endAtOnce(on('04-19'));
            await world.run(on('04-19'));
            const [second] = await world.opensAPeriod(SECOND, on('05-20'), at(69, 'pv-standard-4'));
            return second;
        }

        test('the second return is credited its share of what the first asks more', async () => {
            const inOrder = await anAprilInvoiced({ withdrawnFrom: null });
            await inOrder.cancel(inOrder.april, 0, on('04-08'));
            await returnedTwice(inOrder);

            const world = await anAprilInvoiced({ withdrawnFrom: null });
            await returnedTwice(world);
            await world.cancel(world.april, 0, CANCELLED);

            // 49 × 21/30 = 34.30 set off against 59, which leaves 24.70; twenty
            // of thirty days on, 16.47 of it set off against 69. The 34.30 taken
            // back add 22.87 to that rest: each entry's share rounds by itself,
            // so it is a cent more than 59 × 20/30 = 39.33.
            assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-10', 34.3]]);
            assert.deepEqual(world.of('credit'), [['plan', '2026-04-20', -22.87]]);
            assert.equal(inOrder.asks(), 88.67);
            assert.equal(world.asks(), 88.66);
        });

        test('the second month owed at 5: its 5 are credited, and no more', async () => {
            const world = await anAprilInvoiced({ withdrawnFrom: null });
            const second = await returnedTwice(world);
            await world.cancel(second, 5, CANCELLED);

            await world.cancel(world.april, 0, LATER);

            assert.deepEqual(world.of('credit'), [['plan', '2026-04-20', -5]]);
            assert.equal(world.asks(), 59, 'the first month’s 59, and nothing for the second');
        });
    });
});
