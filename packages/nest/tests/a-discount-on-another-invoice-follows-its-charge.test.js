// Whose invoice does a discount stand on? On that of the contract it was agreed
// in. A tenant with a discount for three months upgrades in the first: from
// then on the plan stands on the new contract's invoice, and the discount
// beside it on the old one's. The operator who cancels the plan's invoice does
// not see the discount there, and it moves all the same: in the share its
// charge fell, as it would standing beside it (`SC-PRIC-143`).
//
// The services that do it in production, over one journal
// (`helpers/an-invoiced-account.js`). April 2026 at 49, the plan at 99 from
// 10 April, and May cancelled.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    EXPORT_WITHDRAWN,
    MAY,
    anAprilInvoiced,
    archive,
    on,
    standard,
} from './helpers/an-invoiced-account.js';
import { discountLine, line } from './helpers/charge-journal.js';

const UPGRADE = on('04-10');
const JUNE = on('06-01');
const [CANCELLED, LATER] = [on('05-10'), on('05-11')];

const promotion = (key, net) => ({
    id: `intro-${key}`,
    type: 'intro',
    value: { price: 0, months: 3 },
    label: 'Intro',
    resolvedAmountNet: net,
    appliesTo: [key],
    billingCycle: 'monthly',
});
const ON_PLAN = { net: 20, promotions: [promotion('STANDARD', 20)] };
const ON_ADD_ON = { net: 10, promotions: [promotion('ARCHIVE', 10)] };
const ON_BOTH = { net: 30, promotions: [...ON_PLAN.promotions, ...ON_ADD_ON.promotions] };
/** The add-on's price held 2 a month lower over a switch, until September. */
const HELD = { held: 2 };

const agreedLines = ({ net = 0, promotions = [], held = 0 }) => [
    ...(net ? [discountLine(net, { promotions })] : []),
    ...(held ? [priceHeld(held)] : []),
];
const priceHeld = (net) =>
    line('discount', 'retirement-hold:r-1', -net, {
        metadata: {
            generated: true,
            source: 'retirement',
            priceHold: {
                retirementId: 'r-1',
                subscriptionBundleId: 'booking-1',
                bundleVersionId: 'bv-archive',
                until: on('09-01').toISOString(),
                resolvedAmountNet: net,
            },
        },
    });

/** The larger plan at 99, from another version. */
const larger = () => standard(99, { sourceVersionId: 'pv-larger' });

/** The subscription ends at once at `at`, over a feature withdrawn: every rest is credited. */
async function endedAtOnce(world, at) {
    world.account.toldOfWithdrawal({ ...EXPORT_WITHDRAWN, effectiveFrom: at });
    await world.endedAtOnce(at);
}

/**
 * April with the discounts `agreed`, the upgrade on the 10th, and May: the
 * account, and the invoice May's plan and add-on stand on. The discounts stand
 * on another.
 */
async function mayAfterAnUpgrade(agreed) {
    const world = await anAprilInvoiced({
        lines: [standard(), archive(), ...agreedLines(agreed)],
        withdrawnFrom: null,
    });
    const { account } = world;
    await account.supersede(UPGRADE);
    await account.contract({ effectiveFrom: UPGRADE, lineItems: [larger(), archive()] });
    const [difference] = await world.run(UPGRADE);
    account.roll(MAY, JUNE);
    Object.assign(account.bookings[0], { currentPeriodStart: MAY, currentPeriodEnd: JUNE });
    const before = world.asks();
    const invoices = await world.run(MAY);
    const may = invoices.find(({ lines }) => lines.some(({ source }) => source === 'plan'));
    assert.deepEqual(
        may.lines.map(({ source, amountNet }) => [source, amountNet]),
        [
            ['plan', 99],
            ['bundle', 10],
        ],
    );
    return { world, may, difference, mayAsks: () => cents(world.asks() - before) };
}

const cents = (amount) => Math.round(amount * 100) / 100;

// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a discount on another invoice than the charge it is on', () => {
    for (const { what, agreed, owed, asks } of [
        {
            what: 'on the plan, the month not owed at all',
            agreed: ON_PLAN,
            owed: { plan: 0, bundle: 0 },
            asks: 0,
        },
        { what: 'on the plan, owed in part', agreed: ON_PLAN, owed: { plan: 49.5 }, asks: 49.5 },
        {
            what: 'on the plan, the add-on not owed',
            agreed: ON_PLAN,
            owed: { bundle: 0 },
            asks: 79,
        },
        { what: 'on the add-on, owed in part', agreed: ON_ADD_ON, owed: { bundle: 5 }, asks: 99 },
        { what: 'on the add-on, not owed', agreed: ON_ADD_ON, owed: { bundle: 0 }, asks: 99 },
        { what: 'on the add-on, the plan not owed', agreed: ON_ADD_ON, owed: { plan: 0 }, asks: 0 },
        {
            what: 'on both, the plan owed in part and the add-on not at all',
            agreed: ON_BOTH,
            owed: { plan: 49.5, bundle: 0 },
            asks: 39.5,
        },
        { what: 'a price held, owed in part', agreed: HELD, owed: { bundle: 5 }, asks: 103 },
        { what: 'a price held, not owed', agreed: HELD, owed: { bundle: 0 }, asks: 99 },
    ]) {
        test(`${what}: the month asks ${asks}`, async () => {
            const { world, may, mayAsks } = await mayAfterAnUpgrade(agreed);
            await world.cancel(may, owed, CANCELLED);
            assert.equal(mayAsks(), asks);
            const written = world.asks();
            await world.run(LATER);
            assert.equal(world.asks(), written);
        });
    }

    test('cancelled twice: each cancellation moves the discount from where it stands', async () => {
        const { world, may, mayAsks } = await mayAfterAnUpgrade(ON_BOTH);
        const { replacement } = await world.cancel(may, { plan: 49.5, bundle: 5 }, CANCELLED);
        assert.equal(mayAsks(), 39.5);
        await world.cancel(replacement, { plan: 0, bundle: 0 }, LATER);
        assert.equal(mayAsks(), 0);
        assert.deepEqual(world.of('reductionTakenBack'), [
            ['discount', '2026-05-01', 10],
            ['discount', '2026-05-01', 5],
            ['discount', '2026-05-01', 10],
            ['discount', '2026-05-01', 5],
        ]);
    });

    // @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
    test('a price held: the rest is what is left of it, and is taken back with it', async () => {
        const { world, may, mayAsks } = await mayAfterAnUpgrade(HELD);
        const { replacement } = await world.cancel(may, { bundle: 5 }, CANCELLED);
        // 5 less the 1 still held is 4, of which 16 of the 31 days are left: 2.06, and a cent
        // more with each entry rounded for itself.
        world.account.toldOfWithdrawal({ ...EXPORT_WITHDRAWN, effectiveFrom: on('05-16') });
        world.account.endAtOnce(on('05-16'), 'booking-1');
        await world.run(on('05-16'));
        assert.deepEqual(world.of('credit'), [['bundle', '2026-05-16', -2.07]]);
        assert.equal(mayAsks(), cents(99 + 4 - 2.07));

        await world.cancel(replacement, { bundle: 0 }, on('05-20'));
        assert.equal(mayAsks(), 99);
        assert.deepEqual(world.of('reductionTakenBack'), [
            ['discount', '2026-05-01', 1],
            ['discount', '2026-05-01', 1],
        ]);
    });

    test('is taken back under the contract it stands on, and the operator is shown it before', async () => {
        const { world, may, mayAsks } = await mayAfterAnUpgrade(ON_PLAN);
        const preview = await world.preview(may, { plan: 0 }, CANCELLED);
        assert.deepEqual(
            preview.accountMoves.map(({ origin, source, periodFrom, periodUntil, amountNet }) => ({
                origin,
                source,
                periodFrom,
                periodUntil,
                amountNet,
            })),
            [
                {
                    origin: 'reductionTakenBack',
                    source: 'discount',
                    periodFrom: '2026-05-01',
                    periodUntil: '2026-05-31',
                    amountNet: 20,
                },
            ],
        );
        assert.equal(mayAsks(), 89);

        const { accountEntries, cancellation } = await world.cancel(may, { plan: 0 }, CANCELLED);
        const discount = world.ledger.rows.find(
            (row) => row.source === 'discount' && row.periodStart.getTime() === MAY.getTime(),
        );
        assert.deepEqual(
            accountEntries.map((entry) => [entry.contractLineItemId, entry.sourceRef]),
            [[discount.contractLineItemId, `${may.id}/${discount.id}`]],
        );
        assert.ok(cancellation);
        const [next] = await world.invoiced(LATER);
        assert.equal(next.contractId, discount.contractId);
        assert.deepEqual(
            next.lines.map(({ source, amountNet }) => [source, amountNet]),
            [['discount', 20]],
        );
    });

    test('what was left of it as the plan turned yearly follows the year', async () => {
        const world = await anAprilInvoiced({
            lines: [standard(), discountLine(ON_PLAN.net, { promotions: ON_PLAN.promotions })],
            withdrawnFrom: null,
        });
        const yearly = { billingCycle: 'yearly', sourceVersionId: 'pv-standard-yearly' };
        const yearEnds = new Date('2027-04-16T00:00:00.000+02:00');
        const lines = [standard(990, yearly)];
        const invoices = await world.opensAPeriod(on('04-16'), yearEnds, lines);
        const year = invoices.find((one) => one.lines.some(({ source }) => source === 'plan'));
        // April at 29, its half of 14.50 set off against the year, and May and June of the 20.
        assert.equal(world.asks(), 29 + 990 - 14.5 - 40);

        const { replacement } = await world.cancel(year, { plan: 975.5 / 2 }, CANCELLED);
        assert.equal(world.asks(), 29 + 975.5 / 2 - 20);
        await world.cancel(replacement, { plan: 0 }, LATER);
        assert.equal(world.asks(), 29);
    });

    test('stays where only the difference of an upgrade is not owed: it was on the old price', async () => {
        const { world, difference } = await mayAfterAnUpgrade(ON_PLAN);
        const added = difference.lines[0].amountNet;
        const before = world.asks();
        await world.cancel(difference, { plan: 0 }, CANCELLED);
        assert.equal(world.asks(), cents(before - added));
    });

    test('follows with the tenant deleted: the journal and the contracts say it', async () => {
        const { world, may, mayAsks } = await mayAfterAnUpgrade(ON_PLAN);
        world.tenantDeleted();
        await world.cancel(may, { plan: 0, bundle: 0 }, CANCELLED);
        assert.equal(mayAsks(), 0);
    });

    test('whatever is discounted, cancelled and ended: the month asks what is owed of each item', async () => {
        const half = on('05-16');
        const off = [];
        const owedAt = [
            [{ plan: 49.5 }],
            [{ plan: 0 }],
            [{ bundle: 5 }],
            [{ plan: 49.5, bundle: 0 }],
            [{ plan: 49.5 }, { plan: 0 }],
            [{ bundle: 5 }, { plan: 49.5, bundle: 0 }],
        ];
        const discounts = [
            ...[0, 20, 99].flatMap((onPlan) =>
                [0, 5, 10].map((onAddOn) => ({ onPlan, onAddOn, held: 0 })),
            ),
            { onPlan: 0, onAddOn: 0, held: 2 },
            { onPlan: 20, onAddOn: 5, held: 2 },
        ].filter(({ onPlan, onAddOn, held }) => onPlan + onAddOn + held > 0);
        for (const { onPlan, onAddOn, held } of discounts)
            for (const steps of owedAt)
                for (const ends of ['not', 'before', 'between', 'after']) {
                    if (ends === 'between' && steps.length === 1) continue;
                    const { world, may, mayAsks } = await mayAfterAnUpgrade({
                        net: onPlan + onAddOn,
                        promotions: [
                            ...(onPlan ? [promotion('STANDARD', onPlan)] : []),
                            ...(onAddOn ? [promotion('ARCHIVE', onAddOn)] : []),
                        ],
                        held,
                    });
                    if (ends === 'before') await endedAtOnce(world, half);
                    let invoice = may;
                    const owed = { plan: 99, bundle: 10 };
                    for (const [index, step] of steps.entries()) {
                        Object.assign(owed, step);
                        const isAfterTheEnd = ends === 'before' || (ends === 'between' && index);
                        const at = isAfterTheEnd ? on(`05-2${index}`) : on(`05-1${index}`);
                        const { replacement } = await world.cancel(invoice, step, at);
                        invoice = replacement;
                        if (ends === 'between' && !index) await endedAtOnce(world, half);
                    }
                    if (ends === 'after') await endedAtOnce(world, half);
                    // Fifteen of the 31 days were used where it ended.
                    const used = ends === 'not' ? 1 : 15 / 31;
                    const plan = Math.max(0, 99 - onPlan) * (owed.plan / 99);
                    const addOn = Math.max(0, 10 - onAddOn - held) * (owed.bundle / 10);
                    const want = (plan + addOn) * used;
                    // Each entry is rounded to the cent of its own.
                    if (Math.abs(mayAsks() - want) <= 0.03) continue;
                    const given = { onPlan, onAddOn, held, steps, ends };
                    off.push(`${JSON.stringify(given)}: ${mayAsks()} for ${cents(want)}`);
                }
        assert.deepEqual(off, []);
    });
});
