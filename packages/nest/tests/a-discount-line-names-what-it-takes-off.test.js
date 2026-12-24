// A customer reads three discounts on the offer they took and, months later,
// one on the invoice. What a line is called says which of them it is: a
// promotion that ended and a code that ran out are named no more, neither on a
// contract written after them nor on what is asked for a period after them.
//
// STANDARD at 49 a month and 490 a year and DMS at 15, from 1 January 2026.
// Herbst is 20 off the plan, START10 ten per cent of what it leaves. The lines
// are those the platform's own offer writes.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriberAccountService } from '../dist/billing/index.js';
import { followed } from './helpers/a-contract-that-follows.js';
import { MAY, anAprilInvoiced, on, standard } from './helpers/an-invoiced-account.js';
import { utc } from './helpers/charge-journal.js';
import {
    DMS,
    TEN_PERCENT,
    asOneLine,
    freeAddOns,
    offeredLines,
    planAt,
} from './helpers/offered-discounts.js';

const inBoth = (de, en) => `${de} / ${en}`;
const HERBST = 'Herbst';
const CODE_FOR_TWO = [
    'Promo-Code START10: 10 % Rabatt für die ersten 2 Monate',
    'Promo code START10: 10% discount for the first 2 months',
];
const CODE = inBoth(...CODE_FOR_TWO);
const HERBST_AND_CODE = inBoth(...CODE_FOR_TWO.map((code) => `Herbst, ${code}`));
const DMS_FREE = 'DMS: 3 Monate gratis';

const forMonths = (months, fields) => planAt(29, { value: { price: 29, months }, ...fields });
/** The discount lines of an offer with `promotions` and, unless `withCode` says otherwise, the code. */
const offered = async (promotions, given = {}) =>
    (await offeredLines({ withCode: true, promotions, ...given })).filter(
        ({ kind }) => kind === 'discount',
    );
/** A code of ten per cent for `durationValue` billing periods. */
const codeFor = (durationValue) => ({
    ...TEN_PERCENT,
    discount: { ...TEN_PERCENT.discount, durationValue },
});

const discountTitles = (contract) =>
    contract.lineItems.filter(({ kind }) => kind === 'discount').map((one) => one.titleSnapshot);
/** What the account calls what it took off from `start` on, for a period of the plan. */
async function chargedTitles(tenant, start) {
    const { entries } = await tenant.account.read();
    return entries
        .filter(({ charge }) => charge.source === 'discount')
        .filter(({ charge }) => charge.periodStart === start.toISOString())
        .sort((a, b) => a.charge.contractId.localeCompare(b.charge.contractId))
        .map(({ title }) => title);
}

/**
 * The contract the last of `changes` writes on its `day`, under `terms`: what
 * it calls its discounts, and what the account calls them in the period from
 * `prices`, the first the contract does.
 */
async function writtenBy(changes, prices, terms) {
    const tenant = await followed(terms);
    for (const change of changes) await tenant.change(...change);
    const [day] = changes.at(-1);
    const contract = await tenant.contractAt(utc(day));
    await tenant.chargedUntil(new Date(utc(prices).getTime() + 1));
    return { contract, charged: await chargedTitles(tenant, utc(prices)) };
}

// @requirement SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there
// @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
describe('a discount is called what of it still runs, on the contract and in the account', () => {
    const ON_BOTH = [
        [forMonths(2), freeAddOns(['DMS'], { value: 3 })],
        { addOns: [DMS], withCode: false },
    ];
    const CASES = [
        {
            what: 'both, while the promotion and the code run',
            lines: () => offered([forMonths(3)]),
            day: '2026-01-15',
            prices: '2026-02-01',
            titles: [HERBST_AND_CODE],
        },
        {
            what: 'the promotion, once the code ran out',
            lines: () => offered([forMonths(3)]),
            day: '2026-02-15',
            prices: '2026-03-01',
            titles: [HERBST],
        },
        {
            what: 'the code, once the promotion ended',
            lines: () => offered([forMonths(1)]),
            day: '2026-01-15',
            prices: '2026-02-01',
            titles: [CODE],
            description: 'Promo-Code START10',
        },
        {
            what: 'a promotion without a badge, as one in both languages',
            lines: () => offered([forMonths(3, { i18n: {} })]),
            day: '2026-02-15',
            prices: '2026-03-01',
            titles: ['Aktionsrabatt / Promotional discount'],
        },
        {
            what: 'each on its own, where an offer named a running code beside something new',
            lines: () => offered([], { code: codeFor(3) }),
            concludes: () => offered([forMonths(3)], { code: codeFor(3) }),
            day: '2026-01-20',
            prices: '2026-02-01',
            titles: [CODE.replaceAll('2', '3'), HERBST],
        },
        {
            what: 'both in one, on a line that was written for the plan and an add-on',
            lines: async () => asOneLine(await offered(...ON_BOTH)),
            dms: true,
            day: '2026-01-15',
            prices: '2026-02-01',
            titles: ['Herbst, 3 Monate gratis'],
            times: 2,
        },
        {
            what: 'the one on the add-on by its name, once that on the plan ended',
            lines: async () => asOneLine(await offered(...ON_BOTH)),
            dms: true,
            day: '2026-02-15',
            prices: '2026-03-01',
            titles: [DMS_FREE],
        },
        {
            what: 'what the application called it, whatever of it ran out',
            lines: async () =>
                (await offered([forMonths(3)])).map((one) => ({
                    ...one,
                    titleSnapshot: 'Winter special',
                })),
            day: '2026-02-15',
            prices: '2026-03-01',
            titles: ['Winter special'],
            description: 'Promo-Code START10',
        },
        {
            what: 'the promotion, whose rest a year takes at once',
            lines: () => offered([forMonths(3)]),
            day: '2026-03-01',
            prices: '2026-03-01',
            paysBy: 'YEARLY',
            titles: [HERBST],
        },
        {
            what: 'both, of which a year takes the rest at once',
            lines: () => offered([forMonths(3)]),
            day: '2026-02-01',
            prices: '2026-02-01',
            paysBy: 'YEARLY',
            titles: [HERBST_AND_CODE],
        },
    ];
    for (const one of CASES) {
        const { what, day, prices, titles, times = 1, paysBy, dms = false } = one;
        test(what, async () => {
            const changes = [];
            if (one.concludes) changes.push(['2026-01-15', 'concludes', await one.concludes()]);
            changes.push(paysBy ? [day, 'paysBy', paysBy] : [day, 'writtenAgain']);
            const terms = { lines: await one.lines(), dms };
            const { contract, charged } = await writtenBy(changes, prices, terms);
            assert.deepEqual(discountTitles(contract), titles, 'the contract');
            assert.deepEqual(charged, Array(times).fill(titles).flat(), 'the account');
            if (titles.length === 1) {
                const [line] = contract.lineItems.filter(({ kind }) => kind === 'discount');
                const isWhole = titles[0] === HERBST_AND_CODE;
                const description = one.description ?? (isWhole ? 'Promo-Code START10' : null);
                assert.equal(line.descriptionSnapshot, description);
            }
        });
    }
});

// @requirement SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there
// @requirement SC-ADM-074 — An operator reads a subscriber's charges in its record, each called what it was for
describe('the account of a subscriber', () => {
    test('calls each tenant its own discount, where two took the same offer', async () => {
        const tenants = ['t1', 't2'];
        const charges = [];
        const contracts = [];
        for (const id of tenants) {
            const { account, ...tenant } = await followed({ lines: await offered([forMonths(3)]) });
            await tenant.chargedUntil(utc('2026-03-02'));
            const own = (row) => ({ ...row, id: `${id}-${row.id}`, tenantId: id });
            for (const row of account.ledger.rows) {
                charges.push({
                    ...own(row),
                    subscriptionId: `${id}-subscription`,
                    sourceRef: row.source === 'plan' ? `${id}-subscription` : row.sourceRef,
                    contractId: `${id}-${row.contractId}`,
                    contractLineItemId: `${id}-${row.contractLineItemId}`,
                });
            }
            for (const contract of account.contracts.byId.values()) {
                contracts.push({ ...own(contract), lineItems: contract.lineItems.map(own) });
            }
        }
        const reader = new SubscriberAccountService(
            { listBySubscriber: async () => charges },
            { list: async () => contracts },
            { findById: async (id) => ({ id }) },
        );
        const { entries } = await reader.accountOf('subscriber-1');
        for (const id of tenants) {
            const titles = entries
                .filter(({ charge }) => charge.source === 'discount' && charge.tenantId === id)
                .map(({ title }) => title);
            assert.deepEqual(titles, [HERBST, HERBST_AND_CODE, HERBST_AND_CODE], id);
        }
    });
});

// @requirement SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there
describe('an offer', () => {
    test('names no code that a promotion leaves nothing for', async () => {
        const lines = await offered([planAt(0)]);
        assert.deepEqual(
            lines.map((one) => [one.titleSnapshot, one.descriptionSnapshot, one.priceNet]),
            [[HERBST, null, -49]],
        );
        const [{ metadata }] = lines;
        assert.equal(metadata.promoCodeSnapshot.code, 'START10', 'recorded all the same');
    });
});

// @requirement SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there
describe('an invoice', () => {
    const JUNE = on('06-01');
    const CODE_ONCE = inBoth(
        'Promo-Code START10: 10 % Rabatt für den ersten Monat',
        'Promo code START10: 10% discount for the first month',
    );
    const discountsOn = (invoice) =>
        invoice.lines
            .filter(({ source }) => source === 'discount')
            .map((line) => [line.title, line.amountNet]);

    /** April and May invoiced, on an offer of Herbst for three months and the code for one. */
    async function mayInvoiced() {
        const lines = [standard(), ...(await offered([forMonths(3)], { code: codeFor(1) }))];
        const world = await anAprilInvoiced({ lines, withdrawnFrom: null });
        world.account.roll(MAY, JUNE);
        const [may] = await world.run(MAY);
        return { ...world, may };
    }

    test('names the code in the month it comes off in, and not in the next', async () => {
        const { april, may } = await mayInvoiced();
        const both = inBoth(...CODE_ONCE.split(' / ').map((code) => `Herbst, ${code}`));
        assert.deepEqual(discountsOn(april), [[both, -22.9]]);
        assert.deepEqual(discountsOn(may), [[HERBST, -20]]);
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    test('is corrected under the title it was issued with', async () => {
        const { may, cancel } = await mayInvoiced();
        const { replacement } = await cancel(may, { plan: 10 }, on('05-10'));
        assert.deepEqual(
            new Set(discountsOn(replacement).map(([title]) => title)),
            new Set([HERBST]),
        );
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    test('a cancellation says what else moves by the title it was invoiced under', async () => {
        const runs = await offered([forMonths(1)], { code: codeFor(3) });
        const world = await anAprilInvoiced({ lines: [standard(), ...runs], withdrawnFrom: null });
        const { account } = world;
        await account.supersede(on('04-16'));
        const named = await offered([], { code: codeFor(3) });
        await account.contract({
            effectiveFrom: on('04-16'),
            lineItems: [standard(), ...named],
        });
        await world.run(on('04-16'));
        account.roll(MAY, JUNE);
        const invoices = await world.run(MAY);
        const may = invoices.find(({ lines }) => lines.some(({ source }) => source === 'plan'));
        const { accountMoves } = await world.preview(may, { plan: 0 }, on('05-10'));
        const invoiced = invoices.flatMap(discountsOn).map(([title]) => title);
        assert.deepEqual(invoiced, [CODE.replaceAll('2', '3')]);
        const elsewhere = invoices.filter((one) => one !== may).flatMap(discountsOn);
        assert.ok(elsewhere.length > 0, 'a discount stands on an invoice of its own');
        assert.deepEqual(
            accountMoves.map(({ title }) => title),
            elsewhere.map(([title]) => title),
        );
    });
});
