// The default confirmation renderer: a contract as the subscriber keeps it,
// read back the way a person reads it — the parties, the contract's facts, its
// lines and what it costs, its notice period and the terms it was concluded
// under — and the same bytes every time it is rendered.

// @requirement SC-AUD-016 — Concluding or changing a contract gives the subscriber a confirmation to keep

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { contractConfirmationRenderer } from '../dist/index.js';
import { FOOTER, aContract, line, toConfirm } from './support/contracts.js';
import { NOTHING_MISPLACED, misplacedOn } from './support/page-boxes.js';
import { pageRuns, pageTexts } from './support/page-text.js';
import { fontsWiderBy } from './support/wider-fonts.js';

const renderer = contractConfirmationRenderer();
const confirm = (contract = aContract(), footer = FOOTER) =>
    renderer.render(toConfirm(contract, { footer }));

describe('a contract’s confirmation', () => {
    test('names the parties, the contract’s facts, its lines and what it costs, in German and English', async () => {
        const [page] = await pageTexts((await confirm()).content);

        for (const text of [
            'AutohausPro Software GmbH',
            'USt-IdNr. / VAT ID: DE123456789',
            'Autohaus Müller GmbH & Co. KG',
            'Vertragsbestätigung / Contract confirmation contract-1',
            'Vertrag / Contract',
            'Geschlossen am / Concluded on',
            '01.02.2026',
            'K-10001',
            'Abrechnung / Billing',
            'monatlich / monthly',
            'Standard, monatlich',
            '01.02.2027',
            'Willkommensrabatt 10 %',
            '-4,90',
            'Zwischensumme netto / Subtotal net',
            '64,00',
            'Summe netto / Net total',
            '59,10',
            'USt 19 % / VAT 19 %',
            '11,23',
            'Gesamtbetrag / Total (EUR)',
            '70,33',
            FOOTER[0],
        ]) {
            assert.ok(page.includes(text), `the page does not say "${text}"`);
        }
    });

    test('states the notice period and the terms it was concluded under, attached', async () => {
        const text = (await pageTexts((await confirm()).content))[0].join(' ');

        assert.ok(text.includes('Kündigungsfrist: 14 Tage / Notice period: 14 days'), text);
        assert.ok(
            text.includes('in der Fassung 2026-10; sie liegen dieser Bestätigung bei.'),
            text,
        );
        assert.ok(text.includes('of version 2026-10 apply; they are attached'), text);
    });

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('says from when the plan’s price holds where that is before the contract begins, and only there', async () => {
        const pricedFrom = '2026-01-31T22:50:00.000Z';
        const contract = aContract({
            effectiveFrom: new Date('2026-02-05T09:00:00.000Z'),
            lineItems: [line('Standard, monatlich', 49, { metadata: { pricedFrom } })],
        });
        const [late] = await pageTexts((await confirm(contract)).content);
        const [onTime] = await pageTexts((await confirm()).content);

        const label = 'Planpreis gilt ab / Plan price from';
        // Ten to midnight in Berlin.
        assert.equal(late[late.indexOf(label) + 1], '31.01.2026');
        assert.equal(late[late.indexOf('Beginn / Start') + 1], '05.02.2026');
        assert.ok(!onTime.includes(label));
    });

    test('of a contract concluded under no terms says so, rather than naming a version', async () => {
        const text = (
            await pageTexts((await confirm(aContract({ termsVersion: null }))).content)
        )[0].join(' ');

        assert.ok(text.includes('keine Allgemeinen Geschäftsbedingungen vereinbart'), text);
        assert.ok(!text.includes('Fassung'), text);
    });

    test('carries the treatment’s note where the contract’s treatment has one', async () => {
        const note = 'Steuerschuldnerschaft des Leistungsempfängers';
        const contract = aContract({
            taxTreatment: { ...aContract().taxTreatment, kind: 'reverse-charge', rate: 0, note },
        });

        const text = (await pageTexts((await confirm(contract)).content))[0].join(' ');

        assert.ok(text.includes(note), text);
    });

    test('renders into the same bytes every time, and dated when the contract was written', async () => {
        const first = await confirm();
        const second = await confirm();

        assert.deepEqual(first.content, second.content);
        assert.equal(first.mediaType, 'application/pdf');
        assert.equal(first.fileName, 'contract-confirmation-contract-1.pdf');
        const raw = Buffer.from(first.content).toString('latin1');
        assert.ok(raw.includes('/CreationDate (D:20260131233000Z)'), 'dated when it was written');
    });

    test('runs on over as many pages as its lines need, each numbered', async () => {
        const lineItems = Array.from({ length: 60 }, (_, index) =>
            line(`Zusatzmodul ${index + 1}`, 1),
        );

        const pages = await pageTexts((await confirm(aContract({ lineItems }))).content);

        assert.ok(pages.length > 1, `${pages.length} page`);
        assert.ok(
            pages
                .at(-1)
                .includes(
                    `Seite ${pages.length} von ${pages.length} / Page ${pages.length} of ${pages.length}`,
                ),
        );
        const written = pages.flat().filter((text) => text.startsWith('Zusatzmodul '));
        assert.deepEqual(
            written,
            lineItems.map((item) => item.titleSnapshot),
            'every line once, in its order',
        );
    });

    test('is refused for a contract that names no issuer', async () => {
        await assert.rejects(confirm(aContract({ issuer: null })), /names no issuer/);
    });
});

describe('where a contract’s confirmation sets its text', () => {
    /** A contract's id as the stores write it. */
    const UUID = '3f2b8c1e-9d47-4a6b-8e15-7c0a4d9b2f63';
    const minimumTermUntil = new Date('2027-01-31T23:00:00.000Z');
    const unspaced = (text) => text.replaceAll(' ', '');
    const runsOf = async (contract, { by = renderer, ...options } = {}) =>
        pageRuns((await by.render(toConfirm(contract, options))).content);
    const saidOn = (runs) => unspaced(runs.map((run) => run.text).join(''));
    const amount = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2 });
    const RHYTHMS = { monthly: 'monatlich / monthly', yearly: 'jährlich / yearly' };
    /** A line of the contract as the table sets it: its name, rhythm, minimum term and price. */
    const rowOf = (entry) =>
        unspaced(
            entry.titleSnapshot +
                RHYTHMS[entry.billingCycle] +
                (entry.minimumTermUntil ? '01.02.2027' : '–') +
                amount.format(entry.priceNet),
        );

    /** Every page keeps to its margins and names the contract, and the table holds every line whole. */
    const assertWhole = (pages, contract, title) => {
        const rows = contract.lineItems.map(rowOf);
        pages.forEach((runs, index) => {
            const page = `page ${index + 1}`;
            const said = saidOn(runs);
            assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED, page);
            assert.ok(said.includes(unspaced(`${title} ${UUID}`)), page);
            // The totals may stand on a last page of their own.
            if (rows.some((row) => said.includes(row))) {
                assert.ok(said.includes('Mindestlaufzeitbis/Minimumtermuntil'), page);
            }
        });
        const said = pages.map(saidOn).join('');
        assert.deepEqual(
            rows.filter((row) => !said.includes(row)),
            [],
            'lines not on the page whole',
        );
    };
    const TITLE = 'Vertragsbestätigung / Contract confirmation';
    const TEST_TITLE = 'Test-Vertragsbestätigung / Test contract confirmation';

    const priced = (overrides) => ({
        priceSnapshot: { ...aContract().priceSnapshot, ...overrides },
    });
    const MILLIONS = 1234567.89;

    for (const [what, contract, testOperation = false] of [
        ['a monthly plan with a minimum term, an add-on without one and a discount', {}],
        [
            'yearly lines with a minimum term',
            {
                ...priced({ billingCycle: 'yearly' }),
                lineItems: [
                    line('Standard, jährlich', 490, { billingCycle: 'yearly', minimumTermUntil }),
                    line('Zusatzmodul', 150, { billingCycle: 'yearly', minimumTermUntil }),
                ],
            },
        ],
        ['a contract of a test operation', {}, true],
        [
            'a line’s name in the widest letters, prices in the millions and a rate with decimals',
            {
                ...priced({
                    subtotalNet: MILLIONS,
                    discountNet: MILLIONS,
                    totalNet: MILLIONS,
                    vatRate: 7.75,
                    totalGross: 1330246.9,
                }),
                lineItems: [
                    line('W'.repeat(80), MILLIONS, { minimumTermUntil }),
                    line('Rabatt', -MILLIONS, { minimumTermUntil }),
                ],
            },
        ],
        ['the currency with the widest code', priced({ currency: 'MWK' })],
        [
            'a table that runs on over several pages',
            {
                lineItems: Array.from({ length: 60 }, (_, index) =>
                    line(`Zusatzmodul ${index + 1}`, 1, { minimumTermUntil }),
                ),
            },
        ],
    ]) {
        test(`keeps ${what} between the margins, every run clear of every other, and every line whole`, async () => {
            const confirmed = aContract({ id: UUID, ...contract });
            const pages = await runsOf(confirmed, { testOperation });

            assertWhole(pages, confirmed, testOperation ? TEST_TITLE : TITLE);
            if (what.includes('several pages')) assert.ok(pages.length > 1, 'it did not run on');
        });
    }

    test('goes on in the next line with a rhythm and a following page’s heading that an application’s wider typeface takes past their place', async () => {
        const by = contractConfirmationRenderer({ fonts: await fontsWiderBy(1.25) });
        const contract = aContract({
            id: UUID,
            lineItems: Array.from({ length: 60 }, (_, index) =>
                line(`Zusatzmodul ${index + 1}`, 1, { minimumTermUntil }),
            ),
        });
        const pages = await runsOf(contract, { by, testOperation: true });

        assertWhole(pages, contract, TEST_TITLE);
        const inTable = pages.flat().filter((run) => run.size === 9);
        const second = inTable.filter((run) => run.text === 'monthly');
        assert.equal(second.length, 60, 'every rhythm goes on in a second line');
        const [, following] = pages;
        assert.ok(following.filter((run) => run.size === 10).length > 1, 'its heading goes on');
    });

    /** The lines the page sets the value of the fact `label` on. */
    const factLines = (runs, label) => {
        const values = runs.slice(runs.findIndex((run) => run.text === label) + 1);
        const next = values.findIndex((run) => run.size !== 9.5);
        return values.slice(0, next).map((run) => run.text);
    };
    const CONTRACT = 'Vertrag / Contract';
    const CUSTOMER = 'Kundennummer / Customer no.';
    const withCustomerNumber = (customerNumber) =>
        aContract({ id: UUID, subscriber: { ...aContract().subscriber, customerNumber } });

    test('sets an id that fits its column on one line', async () => {
        const [runs] = await runsOf(aContract({ id: UUID }));

        assert.deepEqual(factLines(runs, CONTRACT), [UUID]);
    });

    test('breaks an id wider than its column behind the last hyphen that fits', async () => {
        const [runs] = await runsOf(aContract({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }));

        assert.deepEqual(factLines(runs, CONTRACT), ['dddddddd-dddd-4ddd-8ddd-', 'dddddddddddd']);
        assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED);
    });

    for (const [what, number, rest] of [
        ['no hyphen', 'W'.repeat(40), ''],
        ['its only hyphen past the end of the line', `${'W'.repeat(40)}-1`, '-1'],
        // Broken there, a hyphen would stand on a line of its own.
        ['its only hyphen at its beginning', `-${'W'.repeat(40)}`, ''],
    ]) {
        test(`breaks a number wider than its column with ${what} after the last character that fits`, async () => {
            const [runs] = await runsOf(withCustomerNumber(number));
            const lines = factLines(runs, CUSTOMER);

            assert.equal(lines.join(''), number);
            assert.ok(lines.length > 1 && lines[0].length > 10, JSON.stringify(lines));
            assert.ok(lines.at(-1).endsWith(rest));
            assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED);
        });
    }

    test('is read by a check that reports a run past the margin and runs that overlap, not runs that touch', () => {
        const run = (text, x, y, width) => ({ text, x, y, size: 10, width });

        assert.deepEqual(
            misplacedOn([
                run('far left', 60, 700, 50),
                run('far right', 500, 700, 50),
                run('below', 100, 2, 50),
                run('first', 100, 500, 50),
                run('on it', 149, 505, 50),
            ]),
            { outside: ['far left', 'far right', 'below'], crowded: ['first | on it'] },
        );
        assert.deepEqual(
            misplacedOn([
                run('first', 100, 500, 50),
                run('beside it', 150, 500, 50),
                run('under it', 100, 490, 50),
            ]),
            NOTHING_MISPLACED,
        );
    });
});
