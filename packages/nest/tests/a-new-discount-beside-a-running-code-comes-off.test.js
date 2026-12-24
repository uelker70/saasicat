// A promo code runs, and an offer concluded meanwhile names it again beside
// something new. Both offers write one line for the plan, and both lines are
// keyed by the code: the code runs on from the first, and what is new comes off
// beside it from the next period on, in the account as in the contract.
//
// STANDARD at 49 a month and 490 a year and DMS at 15, from 1 January 2026; the
// later offers in the middle of January. What each month costs is written out
// beside its case.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { contractTotalsOf } from '../dist/subscription-contract/index.js';

import {
    DMS,
    contractsOver,
    dmsHeld,
    onDms,
    onPlan,
    planHeld,
    sumOf,
    writtenAgain,
} from './helpers/a-contract-written-again.js';
import {
    EXPORT_WITHDRAWN,
    MAY,
    anAprilInvoiced,
    archive,
    on,
    standard,
} from './helpers/an-invoiced-account.js';
import { discountLine, utc } from './helpers/charge-journal.js';
import { discountsOverAccount } from './helpers/discounts-as-charged.js';

/** WELCOME takes `net` off each of its first `periods` billing periods. */
const code = (net, periods) => ({
    code: 'WELCOME',
    durationType: 'BILLING_CYCLES',
    durationValue: periods,
    resolvedAmountNet: net,
});
const named = (id, promotion) => ({ ...promotion, id });
const autumn = (net, months) => named('autumn', onPlan(net, months));
const winter = (net, months) => named('winter', onPlan(net, months));
const netOf = (discounts) =>
    sumOf(discounts.map(({ resolvedAmountNet }) => ({ amountNet: resolvedAmountNet })));
/** One discount line of `promoCode` and `promotions`, keyed by the code. */
const beside = (promoCode, ...promotions) =>
    discountLine(netOf([promoCode, ...promotions]), { promoCode, promotions });
/** One discount line of `promotions`, keyed by the first. */
const alone = (...promotions) => discountLine(netOf(promotions), { promotions });
/** The line of its own the platform writes for `promotion` on DMS. */
const ofDms = (promotion) => ({ ...alone(promotion), sourceKey: `${promotion.id}:DMS` });
/** `line` as an application composes it of the same and the price `held` holds. */
const andHeld = (line, held) => ({
    ...line,
    metadata: { ...line.metadata, priceHold: held.metadata.priceHold },
});

const CODE = code(5, 3);

/** What came off in the period from `start`, by the reference it is booked under. */
const takenFrom = ({ ledger }, start) =>
    Object.fromEntries(
        ledger.rows
            .filter(({ source, periodStart }) => source === 'discount' && +periodStart === +start)
            .map(({ sourceRef, amountNet }) => [sourceRef, -amountNet]),
    );

/** That each entry was derived once, under a key of its own: the journal turned none away. */
const assertNoneTurnedAway = ({ ledger: { offered, rows } }) =>
    assert.equal(offered.length, rows.length, 'an entry was turned away');

/** Written again on each of `days`: what the account asks, and what the contract states. */
async function costsAfter(world, days) {
    const costs = { asks: [], states: [] };
    for (const day of days) {
        const { contract, asked, account } = await writtenAgain({ ...world, at: utc(day) });
        costs.asks.push(asked);
        costs.states.push(contract.priceSnapshot.totalNet);
        const entries = account.entries();
        await account.charge(account.ledger.rows.at(-1).bookedAt);
        assert.deepEqual(account.entries(), entries, 'a second run writes nothing');
        assertNoneTurnedAway(account);
    }
    return costs;
}

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a promo code named again beside something new, while it runs', () => {
    // From February to May, also where the last offer leaves out a promotion that
    // runs.
    for (const { what, asks, ...world } of [
        {
            what: 'a promotion',
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3))],
            asks: [24, 24, 29, 49],
        },
        {
            what: 'a promotion that ends before the code',
            lines: [beside(code(5, 6))],
            again: [beside(code(5, 6), autumn(20, 2))],
            asks: [24, 24, 44, 44],
        },
        {
            what: 'two promotions',
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3), winter(10, 2))],
            asks: [14, 14, 29, 49],
        },
        {
            what: 'another promotion than the one beside it before',
            lines: [beside(CODE, autumn(20, 3))],
            again: [beside(CODE, winter(10, 3))],
            asks: [14, 14, 39, 49],
        },
        {
            what: 'the promotion beside it before, and another',
            lines: [beside(CODE, autumn(20, 3))],
            again: [beside(CODE, autumn(20, 3), winter(10, 3))],
            asks: [14, 14, 39, 49],
        },
        {
            what: 'nothing new but the code, beside a promotion that runs',
            lines: [alone(autumn(20, 3))],
            again: [beside(CODE, autumn(20, 3))],
            asks: [24, 24, 44, 49],
        },
        {
            what: 'the code and another promotion, beside a promotion that runs',
            lines: [alone(autumn(20, 3))],
            again: [beside(CODE, autumn(20, 3), winter(10, 3))],
            asks: [14, 14, 34, 49],
        },
        {
            what: 'more than the plan costs',
            lines: [beside(code(15, 3))],
            again: [beside(code(15, 3), autumn(40, 3))],
            asks: [0, 0, 9, 49],
        },
        {
            what: 'the price of the plan held, on a line an application composed',
            lines: [beside(CODE)],
            again: [andHeld(beside(CODE), planHeld(4, '2026-04-01'))],
            asks: [40, 40, 49, 49],
        },
        {
            what: 'one promotion, and then another',
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3))],
            andAgain: [beside(CODE, winter(10, 3))],
            asks: [14, 14, 19, 49],
        },
        {
            what: 'one promotion, and then that one and another',
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3))],
            andAgain: [beside(CODE, autumn(20, 3), winter(10, 3))],
            asks: [14, 14, 19, 49],
        },
        {
            what: 'one promotion, and then that one beside another without the code',
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3))],
            andAgain: [alone(autumn(20, 3), winter(10, 3))],
            asks: [14, 14, 19, 49],
        },
        {
            what: 'a promotion on the plan and one on an add-on, a line each',
            dms: DMS,
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3)), ofDms(onDms(15, 3))],
            asks: [24, 24, 29, 64],
        },
        {
            what: 'a promotion on the plan and one on an add-on, in one line',
            dms: DMS,
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3), onDms(15, 3))],
            asks: [24, 24, 29, 64],
        },
        {
            what: 'a promotion on an add-on, in one line',
            dms: DMS,
            lines: [beside(CODE)],
            again: [beside(CODE, onDms(15, 3))],
            asks: [44, 44, 49, 64],
        },
        {
            what: 'another promotion on the add-on than before, in one line',
            dms: DMS,
            lines: [beside(CODE, named('six', onDms(6, 3)))],
            again: [beside(CODE, named('four', onDms(4, 3)))],
            asks: [49, 49, 60, 64],
        },
    ]) {
        test(`${what}: ${asks.join(', ')}`, async () => {
            const costs = await costsAfter(world, [
                '2026-01-20',
                '2026-02-15',
                '2026-03-15',
                '2026-04-15',
            ]);
            assert.deepEqual(costs, { asks, states: asks });
        });
    }

    test('by the year, a promotion of fourteen months: 340, 390, 490', async () => {
        const byTheYear = (line) => ({ ...line, billingCycle: 'yearly' });
        const world = {
            cycle: 'yearly',
            lines: [byTheYear(beside(code(50, 2)))],
            again: [byTheYear(beside(code(50, 2), autumn(100, 14)))],
        };
        const costs = await costsAfter(world, ['2026-06-15', '2027-06-15', '2028-06-15']);
        assert.deepEqual(costs, { asks: [340, 390, 490], states: [340, 390, 490] });
    });

    for (const [what, lines] of [
        ['first on a line an application composed of it and the code', [beside(CODE)]],
        ['on a line of its own before that one', [dmsHeld(3, '2026-04-01')]],
    ]) {
        test(`the price of an add-on, held ${what}, is held once`, async () => {
            const again = [andHeld(beside(CODE), dmsHeld(3, '2026-04-01'))];
            const world = { dms: DMS, lines, again, at: utc('2026-01-20') };
            const { account, asked } = await writtenAgain(world);
            assert.equal(asked, 56);
            const held = { WELCOME: 5, 'retirement-hold:r-1': 3 };
            assert.deepEqual(takenFrom(account, utc('2026-02-01')), held);
            assertNoneTurnedAway(account);
        });
    }

    // Booked under the code: beside the code in the first month, and instead of it in the second.
    test('a price held and booked under the code so far is booked once, under its own key from then on', async () => {
        const { account } = await writtenAgain({
            dms: DMS,
            lines: [andHeld(beside(CODE), dmsHeld(3, '2026-06-01'))],
            at: utc('2026-01-20'),
        });
        const { rows } = account.ledger;
        const isHeld = ({ sourceRef }) => sourceRef === 'retirement-hold:r-1';
        const [january, february] = rows.filter(isHeld);
        january.sourceRef = 'WELCOME';
        rows.splice(rows.indexOf(february), 1);
        const before = account.entries();
        await account.charge(utc('2026-02-20'));
        assert.deepEqual(account.entries(), before);
        await account.renew(utc('2026-03-01'));
        const booked = { WELCOME: 5, 'retirement-hold:r-1': 3 };
        assert.deepEqual(takenFrom(account, utc('2026-03-01')), booked);
        assert.equal(rows.filter(isHeld).length, 1);
    });

    test('an account charged without it so far is charged with it from its next period on', async () => {
        const { account } = await writtenAgain({
            lines: [beside(CODE)],
            again: [beside(CODE, autumn(20, 3))],
            at: utc('2026-01-20'),
        });
        const { rows } = account.ledger;
        const isNew = ({ sourceRef }) => sourceRef === 'autumn';
        rows.splice(rows.findIndex(isNew), 1);
        const before = account.entries();
        await account.charge(utc('2026-02-20'));
        assert.deepEqual(account.entries(), before);
        await account.renew(utc('2026-03-01'));
        assert.deepEqual(takenFrom(account, utc('2026-03-01')), { WELCOME: 5, autumn: 20 });
    });
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
describe('what a discount is booked under', () => {
    const inFebruary = async (world) => {
        const { account } = await writtenAgain({ dms: DMS, ...world, at: utc('2026-01-20') });
        return takenFrom(account, utc('2026-02-01'));
    };
    const loyalty = (line) => ({ ...line, sourceKey: 'loyalty' });
    for (const [what, world, taken] of [
        [
            'its line’s key, on the first line of that key',
            { lines: [beside(CODE, autumn(20, 3), onDms(15, 3))] },
            { WELCOME: 25, 'WELCOME@booking-1': 15 },
        ],
        [
            'its line’s key as well where only a part of the line is new',
            {
                lines: [alone(autumn(20, 3))],
                again: [loyalty(alone(autumn(20, 3), winter(10, 3)))],
            },
            { autumn: 20, loyalty: 10 },
        ],
        [
            'the key of the first new discount on a later line of that key',
            {
                lines: [beside(CODE)],
                again: [beside(CODE, autumn(20, 3), winter(10, 3), onDms(15, 3))],
            },
            { WELCOME: 5, autumn: 30, 'autumn@booking-1': 15 },
        ],
        [
            'the key of the first new one on the add-on where nothing is new on the plan',
            { lines: [beside(CODE)], again: [beside(CODE, onDms(15, 3))] },
            { WELCOME: 5, 'promotion-DMS:DMS@booking-1': 15 },
        ],
        [
            'another key where a line an application wrote has taken the first',
            {
                lines: [beside(CODE)],
                again: [{ ...alone(winter(10, 3)), sourceKey: 'autumn' }],
                andAgain: [beside(CODE, autumn(20, 3), named('spring', onPlan(1, 3)))],
            },
            { WELCOME: 5, autumn: 10, spring: 21 },
        ],
    ]) {
        test(what, async () => {
            assert.deepEqual(await inFebruary(world), taken);
        });
    }
});

// The code of 5 for three months from April, and from May on 20 off the plan
// and 2 off the add-on beside it, under the contract of the middle of April.
describe('what follows from the month it comes off in', () => {
    const onArchive = (id, net) => ({ ...named(id, onPlan(net, 3)), appliesTo: ['ARCHIVE'] });
    const FIRST = beside(CODE, onArchive('three', 3));
    const LATER = beside(CODE, autumn(20, 3), onArchive('two', 2));

    /** April and May charged and invoiced: May costs 59 less 5, 20, 3 and 2, or `costs`. */
    async function mayInvoiced({ first = FIRST, later = LATER, costs = 29 } = {}) {
        const items = [standard(), archive()];
        const world = await anAprilInvoiced({ lines: [...items, first], withdrawnFrom: null });
        const { account } = world;
        await account.supersede(on('04-16'));
        await account.contract({ effectiveFrom: on('04-16'), lineItems: [...items, later] });
        await world.run(on('04-16'));
        const before = world.asks();
        account.roll(MAY, on('06-01'));
        const window = { currentPeriodStart: MAY, currentPeriodEnd: on('06-01') };
        Object.assign(account.bookings[0], window);
        const invoices = await world.run(MAY);
        const mayAsks = () => Math.round((world.asks() - before) * 100) / 100;
        assert.equal(mayAsks(), costs);
        const may = invoices.find(({ lines }) => lines.some(({ source }) => source === 'plan'));
        return { world, may, mayAsks };
    }

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    for (const [what, owed, asks] of [
        ['the plan not owed', { plan: 0 }, 5],
        ['the plan owed in half', { plan: 24.5 }, 17],
        ['the add-on not owed', { bundle: 0 }, 24],
        ['the add-on owed in half', { bundle: 5 }, 26.5],
        ['nothing owed', { plan: 0, bundle: 0 }, 0],
    ]) {
        test(`the invoice cancelled, ${what}: the month asks ${asks}`, async () => {
            const { world, may, mayAsks } = await mayInvoiced();
            await world.cancel(may, owed, on('05-10'));
            assert.equal(mayAsks(), asks);
            const written = world.asks();
            await world.run(on('05-11'));
            assert.equal(world.asks(), written, 'a second run writes nothing');
        });
    }

    // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
    test('an end at once credits the rest of what was paid, not of what it cost', async () => {
        const { world, mayAsks } = await mayInvoiced();
        world.account.toldOfWithdrawal({ ...EXPORT_WITHDRAWN, effectiveFrom: on('05-16') });
        await world.endedAtOnce(on('05-16'));
        // Sixteen of the 31 days of 24 and of 5.
        assert.deepEqual(world.of('credit'), [
            ['plan', '2026-05-16', -12.39],
            ['bundle', '2026-05-16', -2.58],
        ]);
        assert.equal(mayAsks(), 14.03);
    });

    // Lines an application wrote under one key, the later one for a price held
    // that names no retirement: it is booked under a key made of theirs.
    const ofTheDeal = (line) => ({ ...line, sourceKey: 'deal@acme' });
    const heldFor = (on) => {
        const priceHold = { ...on, until: '2026-08-01T00:00:00.000Z', resolvedAmountNet: 4 };
        return andHeld(ofTheDeal(discountLine(4)), { metadata: { priceHold } });
    };
    // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
    for (const { what, first, later, costs, plan, bundle } of [
        {
            what: 'a price held for the plan',
            first: ofTheDeal(beside(CODE)),
            later: heldFor({ planVersionId: 'pv-standard' }),
            costs: 59 - 5 - 4,
            // Sixteen of the 31 days of 40 and of 10.
            plan: -20.65,
            bundle: -5.16,
        },
        {
            what: 'a price held for the add-on',
            first: ofTheDeal(beside(CODE)),
            later: heldFor({ subscriptionBundleId: 'booking-1', bundleVersionId: 'bv-archive' }),
            costs: 59 - 5 - 4,
            // Of 44 and of 6.
            plan: -22.71,
            bundle: -3.1,
        },
        {
            what: 'a promotion on each',
            first: FIRST,
            later: beside(CODE, named('autumn@acme', onPlan(20, 3)), onArchive('two@acme', 2)),
            costs: 29,
            // Of 24 and of 5.
            plan: -12.39,
            bundle: -2.58,
        },
    ]) {
        test(`an end at once credits each item its own rest, ${what} booked under a key that holds an @`, async () => {
            const { world, may } = await mayInvoiced({ first, later, costs });
            const isOnIt = ({ id }) => may.lines.some(({ chargeId }) => chargeId === id);
            const booked = world.account.ledger.rows.filter(isOnIt);
            assert.ok(booked.some(({ sourceRef }) => sourceRef.endsWith('@acme')));
            world.account.toldOfWithdrawal({ ...EXPORT_WITHDRAWN, effectiveFrom: on('05-16') });
            await world.endedAtOnce(on('05-16'));
            assert.deepEqual(world.of('credit'), [
                ['plan', '2026-05-16', plan],
                ['bundle', '2026-05-16', bundle],
            ]);
        });
    }

    // May costs 59 less the code of 5 on the plan and the 3 held for the add-on, agreed on one line.
    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    describe('a price held for the add-on on the line of the code', () => {
        const held = dmsHeld(3, '2026-12-01').metadata.priceHold;
        const together = andHeld(discountLine(8, { promoCode: CODE }), {
            metadata: { priceHold: { ...held, bundleVersionId: 'bv-archive' } },
        });
        const invoiced = () => mayInvoiced({ first: together, later: together, costs: 51 });

        for (const [what, owed, asks] of [
            ['the plan not owed: the add-on keeps its price', { plan: 0 }, 7],
            ['the add-on not owed: the plan keeps its code', { bundle: 0 }, 44],
            ['nothing owed', { plan: 0, bundle: 0 }, 0],
        ]) {
            test(`the invoice cancelled, ${what}`, async () => {
                const { world, may, mayAsks } = await invoiced();
                await world.cancel(may, owed, on('05-10'));
                assert.equal(mayAsks(), asks);
            });
        }

        test('an end at once credits each item its own rest', async () => {
            const { world } = await invoiced();
            world.account.toldOfWithdrawal({ ...EXPORT_WITHDRAWN, effectiveFrom: on('05-16') });
            await world.endedAtOnce(on('05-16'));
            // Sixteen of the 31 days of 44 and of 7.
            assert.deepEqual(world.of('credit'), [
                ['plan', '2026-05-16', -22.71],
                ['bundle', '2026-05-16', -3.61],
            ]);
        });
    });

    // @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
    test('the plan turns yearly in June: the year takes what is left of both', async () => {
        const { world } = await mayInvoiced();
        const { account } = world;
        const JUNE = on('06-01');
        const yearly = standard(990, { billingCycle: 'yearly' });
        const lines = [yearly, archive(), LATER];
        const contracts = await contractsOver(account);
        const inBerlin = {
            installationZone: 'Europe/Berlin',
            list: (filter) => contracts.list(filter),
        };
        const running = await account.contracts.findActiveByTenantId('t1', MAY);
        const written = await discountsOverAccount(inBerlin, account).inSuccessorOf(
            { ...running, priceSnapshot: { ...running.priceSnapshot, billingCycle: 'yearly' } },
            lines,
            JUNE,
        );
        const before = world.asks();
        await world.opensAPeriod(JUNE, new Date('2027-06-01T00:00:00.000+02:00'), written);
        // One month of the code, and two of the promotion.
        assert.deepEqual(takenFrom(account, JUNE), { WELCOME: 5, autumn: 40 });
        assert.equal(world.asks() - before, 990 - 45);
        // Beside it a year of the add-on, less one month of the first promotion on it and two of
        // the later one.
        const taxed = written.map((one) => ({ ...one, taxRate: 19 }));
        assert.equal(contractTotalsOf(taxed, 'yearly').totalNet, 990 - 45 + 120 - 3 - 2 * 2);
    });
});
