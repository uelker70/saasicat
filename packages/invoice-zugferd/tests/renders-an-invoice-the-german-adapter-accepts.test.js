// The default renderer: an issued invoice as ZUGFeRD in the EN 16931 profile,
// for each treatment the German adapter decides, read back the way a person
// and a program read it. Whether the file meets PDF/A-3 and the EN 16931 and
// Factur-X rules is for the format's own validators, which CI runs over the
// same invoices (`scripts/write-samples.mjs`); this suite holds what they do
// not see — what the page says, and that it says the same every time.

// @requirement SC-PRIC-078 — The shipped renderer issues an invoice the format's own validators accept
// @requirement SC-PRIC-042 — An invoice is issued in the format its tax adapter requires
// @requirement SC-PRIC-028 — A direct debit is announced before it is collected

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { PDFDocument } from 'pdf-lib';
import { GermanTaxAdapter } from '@saasicat/tax-de';

import { ZugferdInvoiceRenderer, zugferdInvoiceRenderer } from '../dist/index.js';
import { embeddedXml } from './support/embedded-xml.js';
import { CARD, DIRECT_DEBIT, SAMPLES } from './support/invoices.js';
import { A4_HEIGHT, MM, NOTHING_MISPLACED, boxOf, misplacedOn } from './support/page-boxes.js';
import { pageRuns, pageTexts } from './support/page-text.js';
import { fontsWiderBy } from './support/wider-fonts.js';

const renderer = zugferdInvoiceRenderer();
const adapter = new GermanTaxAdapter();
const sample = (name) => SAMPLES.find((each) => each.name === name).invoice;
const render = (name) => renderer.render(sample(name));
const unspaced = (text) => text.replaceAll(' ', '');

describe('an issued invoice rendered by the default renderer', () => {
    for (const { name, invoice } of SAMPLES) {
        test(`(${name}) is the file the German adapter asks for, named by its number`, async () => {
            const document = await renderer.render(invoice);

            assert.deepEqual(await adapter.invoiceDocumentGaps(document, invoice), []);
            assert.equal(document.mediaType, 'application/pdf');
            assert.equal(document.fileName, `${invoice.number}.pdf`);
        });
    }

    test('is the same bytes every time, whatever was rendered in between', async () => {
        const first = await render('standard');
        await render('many-lines');
        const again = await zugferdInvoiceRenderer().render(sample('standard'));

        assert.deepEqual(again.content, first.content);
    });

    test('is dated from the moment the invoice was issued, not the clock', async () => {
        const { content } = await render('standard');
        const pdf = await PDFDocument.load(content, { updateMetadata: false });

        assert.deepEqual(pdf.getCreationDate(), sample('standard').issuedAt);
        assert.deepEqual(pdf.getModificationDate(), sample('standard').issuedAt);
    });

    test('of another invoice is another file, under another identifier', async () => {
        const standard = await render('standard');
        const other = await renderer.render({
            ...sample('standard'),
            id: 'invoice-other',
            number: 'AHP-2026-000124',
        });

        assert.notDeepEqual(other.content, standard.content);
        const idOf = async (content) =>
            (await PDFDocument.load(content)).context.trailerInfo.ID.toString();
        assert.notEqual(await idOf(other.content), await idOf(standard.content));
    });
});

// @requirement SC-AUD-024 — Every document issued in a test operation says it is one
describe('an issued invoice and its twin issued in a test operation', () => {
    for (const name of ['standard', 'cancellation', 'replacement']) {
        test(`(${name}) are each refused by the German adapter as the file of the other`, async () => {
            const live = sample(name);
            const marked = sample(`${name}-test`);

            assert.deepEqual(await adapter.invoiceDocumentGaps(await render(name), marked), [
                'xml.testOperation',
            ]);
            assert.deepEqual(
                await adapter.invoiceDocumentGaps(await render(`${name}-test`), live),
                ['xml.testOperation'],
            );
        });
    }
});

describe('what the page says', () => {
    test('the parties, the invoice’s facts, its lines and its total, labelled in German and English', async () => {
        const [page] = await pageTexts((await render('standard')).content);

        for (const text of [
            'AutohausPro Software GmbH',
            'USt-IdNr. / VAT ID: DE123456789',
            'Steuernummer / Tax number: 143/123/45678',
            'Autohaus Müller GmbH & Co. KG',
            'Rechnungsnummer / Invoice no.',
            'AHP-2026-000123',
            'Leistungszeitraum / Service period',
            '01.02.2026 – 28.02.2026',
            'K-10001',
            'Fällig am / Due date',
            '15.02.2026',
            'Willkommensrabatt 10 %',
            '-4,90',
            'USt 19 % auf 64,00 / VAT 19 % on 64,00',
            '12,16',
            'Gesamtbetrag / Total (EUR)',
            '76,16',
        ]) {
            assert.ok(page.includes(text), `the page does not say "${text}"`);
        }
    });

    test('the subscriber’s VAT id and its country by name, under the reverse charge', async () => {
        const [page] = await pageTexts((await render('reverse-charge')).content);

        assert.ok(page.includes('USt-IdNr. / VAT ID: ATU12345678'));
        assert.ok(page.includes('ÖSTERREICH'));
        assert.ok(
            page.includes(
                'Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG) / Reverse charge',
            ),
        );
        assert.ok(!page.some((text) => text.startsWith('USt 0')), 'a rate stood beside no tax');
    });

    test('a direct debit announced with its amount, the day it is collected from and its mandate, in German and English', async () => {
        const { content } = await render('direct-debit');
        const [page] = await pageTexts(content);
        const said = unspaced(page.join(''));
        const xml = await embeddedXml(content);

        assert.ok(page.includes('Fällig am / Due date') && page.includes('03.02.2026'));
        for (const text of [
            'Der Betrag von 58,31 EUR wird frühestens am 03.02.2026 per SEPA-Lastschrift von ' +
                'Ihrem Konto mit der Endung 3000 eingezogen, Mandatsreferenz MANDAT-2026-0001.',
            'The amount of 58,31 EUR is collected by SEPA direct debit from your account ending ' +
                'in 3000 on or after 03.02.2026, mandate reference MANDAT-2026-0001.',
        ]) {
            assert.ok(said.includes(unspaced(text)), text);
        }
        assert.ok(
            xml.includes(
                '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>59</ram:TypeCode>' +
                    '</ram:SpecifiedTradeSettlementPaymentMeans>',
            ),
        );
        assert.ok(
            xml.includes(
                '<ram:DueDateDateTime><udt:DateTimeString format="102">20260203</udt:DateTimeString>' +
                    '</ram:DueDateDateTime><ram:DirectDebitMandateID>MANDAT-2026-0001' +
                    '</ram:DirectDebitMandateID></ram:SpecifiedTradePaymentTerms>',
            ),
        );
        assert.ok(xml.includes('<ram:Description>Der Betrag von 58,31 EUR wird frühestens am'));
    });

    test('a card named by the last four digits of its number, and nothing more', async () => {
        const { content } = await render('card');
        const [page] = await pageTexts(content);
        const said = unspaced(page.join(''));
        const xml = await embeddedXml(content);

        for (const text of [
            'Der Betrag wird von Ihrer Karte mit der Endung 4242 eingezogen.',
            'The amount is charged to your card ending in 4242.',
        ]) {
            assert.ok(said.includes(unspaced(text)), text);
        }
        assert.ok(
            xml.includes(
                '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>48</ram:TypeCode>' +
                    '<ram:ApplicableTradeSettlementFinancialCard><ram:ID>4242</ram:ID>' +
                    '</ram:ApplicableTradeSettlementFinancialCard>' +
                    '</ram:SpecifiedTradeSettlementPaymentMeans>',
            ),
        );
        assert.ok(!xml.includes('DirectDebitMandateID'));
    });

    test('the treatment’s note before how the invoice is paid, each a paragraph of its own', async () => {
        const [page] = await pageTexts((await render('small-business-direct-debit')).content);
        const said = unspaced(page.join(''));

        const note = said.indexOf(unspaced('Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.'));
        const debit = said.indexOf(
            unspaced('Der Betrag von 49,00 EUR wird frühestens am 15.02.2026'),
        );
        assert.ok(note >= 0 && debit > note, JSON.stringify(page));
    });

    for (const [what, overrides] of [
        ['the day it is collected from', { collectionDate: null }],
        [
            'the mandate it is collected under',
            { payment: { ...sample('direct-debit').payment, mandateReference: null } },
        ],
    ]) {
        test(`no document for a direct debit without ${what}, which its announcement names`, async () => {
            await assert.rejects(
                renderer.render({ ...sample('direct-debit'), ...overrides }),
                /AHP-2026-000123 is collected by direct debit without the day or the mandate/,
            );
        });
    }

    test('nothing about a payment where the invoice is not collected', async () => {
        const { content } = await render('standard');
        const [page] = await pageTexts(content);
        const xml = await embeddedXml(content);

        assert.ok(!page.some((text) => text.includes('SEPA') || text.includes('Karte')));
        assert.ok(!xml.includes('PaymentMeans') && !xml.includes('<ram:Description>'));
    });

    test('the footer lines and the page’s number on every page of an invoice that runs on', async () => {
        const invoice = sample('many-lines');
        const pages = await pageTexts((await render('many-lines')).content);

        assert.equal(pages.length, 2);
        pages.forEach((page, index) => {
            for (const text of invoice.footer) assert.ok(page.includes(text), `page ${index + 1}`);
            assert.ok(page.includes(`Seite ${index + 1} von 2 / Page ${index + 1} of 2`));
            assert.ok(page.includes('Netto / Net (EUR)'), 'the table’s head on every page');
        });
        assert.ok(pages[1].includes('435,00'), 'the total after the last line');
    });

    test('a footer line wider than the page, broken onto the next line, on every page', async () => {
        const invoice = sample('widest-footer');
        const pages = await pageTexts((await render('widest-footer')).content);

        assert.ok(pages.length > 1, 'the table did not run on, so no page break was tried');
        pages.forEach((page, index) => {
            const said = unspaced(page.join(''));
            for (const text of invoice.footer) {
                assert.ok(said.includes(unspaced(text)), `page ${index + 1}: ${text}`);
                assert.ok(!page.includes(text), `page ${index + 1} set it on one line`);
            }
        });
    });

    test('a name or an address line wider than its column, all of it, line after line', async () => {
        const { issuer, subscriber } = sample('long-names');
        const [page] = await pageTexts((await render('long-names')).content);
        const said = unspaced(page.join(''));

        for (const text of [
            issuer.legalName,
            issuer.addressLine1,
            subscriber.legalName,
            subscriber.addressLine1,
            subscriber.addressLine2,
        ]) {
            assert.ok(said.includes(unspaced(text)), text);
            assert.ok(!page.includes(text), `set on one line: ${text}`);
        }
    });

    test('no footer where the invoice carries none', async () => {
        const [page] = await pageTexts(
            (await renderer.render({ ...sample('standard'), footer: [] })).content,
        );

        assert.ok(!page.some((text) => text.includes('Amtsgericht')));
        assert.ok(page.includes('Seite 1 von 1 / Page 1 of 1'));
    });

    test('Greek and Cyrillic in their letters, a character its font has no glyph for as ?, and the XML as written but for what XML cannot hold', async () => {
        const { content } = await render('unusual-characters');
        const [page] = await pageTexts(content);
        const xml = await embeddedXml(content);

        assert.ok(
            page.includes('z. Hd. Γιώργος Παπαδόπουλος / Ольга Иванова'),
            JSON.stringify(page),
        );
        assert.ok(page.includes('???? Müller &?Söhne <GmbH>'), JSON.stringify(page));
        assert.ok(page.includes('Ringstraße 1?'), 'a form feed shown as ?');
        assert.ok(xml.includes('<ram:LineOne>Ringstraße 1?</ram:LineOne>'), 'and written as ?');
        assert.ok(!xml.includes('\f') && !xml.includes('\v'));
        assert.ok(page.includes('Paket „Premium“ – 50 % auf <alles> & mehr ?'));
        assert.ok(xml.includes('<ram:Name>株式会社 Müller &amp;?Söhne &lt;GmbH&gt;</ram:Name>'));
    });
});

describe('where the page sets its text', () => {
    for (const { name } of SAMPLES) {
        test(`(${name}) keeps every run of text between the margins, clear of every other`, async () => {
            const pages = await pageRuns((await render(name)).content);

            pages.forEach((runs, index) => {
                assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED, `page ${index + 1}`);
            });
        });

        test(`(${name}) leaves 5 mm at least between the foot and the text above it`, async () => {
            const pages = await pageRuns((await render(name)).content);

            pages.forEach((runs, index) => {
                // The foot: the page number and the footer lines, set at 7 points in the lower half.
                const inFoot = (run) => run.size === 7 && run.y < A4_HEIGHT / 2;
                const footTop = Math.max(...runs.filter(inFoot).map((run) => boxOf(run).top));
                const above = Math.min(
                    ...runs.filter((run) => !inFoot(run)).map((run) => boxOf(run).bottom),
                );

                assert.ok(above - footTop >= 5 * MM, `page ${index + 1}: ${above - footTop} pt`);
            });
        });
    }

    /** `invoice` with its number, and that of the invoice it corrects, under `prefix`. */
    const numberedUnder = (prefix, invoice) => {
        const under = (number) => `${prefix}${number.slice(number.indexOf('-'))}`;
        const { correction } = invoice;
        return {
            ...invoice,
            number: under(invoice.number),
            numberPrefix: prefix,
            correction: correction && {
                ...correction,
                of: { ...correction.of, number: under(correction.of.number) },
            },
        };
    };

    for (const [name, title] of [
        ['standard-test', 'Testrechnung / Test invoice'],
        ['cancellation-test', 'Test-Stornorechnung / Test cancellation invoice'],
        ['replacement', 'Rechnung / Invoice'],
        ['many-lines-test', 'Testrechnung / Test invoice'],
    ]) {
        // The longest prefix an issuer may choose, in ordinary letters and in the widest.
        for (const prefix of ['AUTOHAUSPROGMBHX', 'W'.repeat(16)]) {
            test(`(${name}) keeps the title and the facts to their place under the prefix ${prefix}, and all of them`, async () => {
                const invoice = numberedUnder(prefix, sample(name));
                const pages = await pageRuns((await renderer.render(invoice)).content);

                pages.forEach((runs, index) => {
                    assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED, `page ${index + 1}`);
                    const said = unspaced(runs.map((run) => run.text).join(''));
                    assert.ok(
                        said.includes(unspaced(`${title} ${invoice.number}`)),
                        `page ${index + 1}: ${said}`,
                    );
                });
                const said = unspaced(pages[0].map((run) => run.text).join(''));
                assert.ok(said.includes(`Rechnungsnummer/Invoiceno.${invoice.number}`), said);
                if (invoice.correction) {
                    assert.ok(said.includes(`${invoice.correction.of.number}(01.02.2026)`), said);
                }
            });
        }
    }

    test('goes on in the next line with a following page’s heading that an application’s wider typeface takes past the margin', async () => {
        const cancellation = numberedUnder('W'.repeat(16), sample('cancellation-test'));
        const [entry] = cancellation.lines;
        const invoice = {
            ...cancellation,
            lines: Array.from({ length: 60 }, (_, index) => ({ ...entry, position: index + 1 })),
        };
        const wider = zugferdInvoiceRenderer({ fonts: await fontsWiderBy(1.25) });

        const pages = await pageRuns((await wider.render(invoice)).content);

        assert.ok(pages.length > 1, 'it did not run on');
        pages.forEach((runs, index) => {
            assert.deepEqual(misplacedOn(runs), NOTHING_MISPLACED, `page ${index + 1}`);
            const said = unspaced(runs.map((run) => run.text).join(''));
            const title = `Test-Stornorechnung / Test cancellation invoice ${invoice.number}`;
            assert.ok(said.includes(unspaced(title)), `page ${index + 1}: ${said}`);
        });
    });
});

describe('a figure', () => {
    /** The standard sample with one line of `amount`, its tax at 19 %. */
    const invoiceOf = (amount) => {
        const invoice = sample('standard');
        const tax = Math.round(amount * 19) / 100;
        return {
            ...invoice,
            lines: [{ ...invoice.lines[0], amountNet: amount }],
            taxes: [{ rate: 19, net: amount, tax }],
            totalNet: amount,
            totalTax: tax,
            totalGross: Math.round((amount + tax) * 100) / 100,
        };
    };

    for (const [amount, page, xml] of [
        [0, '0,00', '0.00'],
        [0.01, '0,01', '0.01'],
        [999.99, '999,99', '999.99'],
        [1000, '1.000,00', '1000.00'],
        [1234567.89, '1.234.567,89', '1234567.89'],
    ]) {
        test(`of ${amount} reads ${page} on the page and ${xml} in the XML`, async () => {
            const { content } = await renderer.render(invoiceOf(amount));
            const [text] = await pageTexts(content);

            assert.ok(text.includes(page), JSON.stringify(text));
            assert.ok((await embeddedXml(content)).includes(`<ram:LineTotalAmount>${xml}<`));
        });
    }

    test('taken off at the smallest amount reads -0,01, as one unit taken back at 0.01', async () => {
        const invoice = sample('standard');
        const { content } = await renderer.render({
            ...invoice,
            lines: [...invoice.lines.slice(0, 2), { ...invoice.lines[2], amountNet: -0.01 }],
        });
        const [text] = await pageTexts(content);
        const xml = await embeddedXml(content);

        assert.ok(text.includes('-0,01'));
        assert.ok(xml.includes('<ram:ChargeAmount>0.01</ram:ChargeAmount>'));
        assert.ok(xml.includes('<ram:LineTotalAmount>-0.01</ram:LineTotalAmount>'));
    });
});

describe('the XML it carries', () => {
    test('takes a line off as one unit taken back at a price that is not negative', async () => {
        const xml = await embeddedXml((await render('standard')).content);

        assert.ok(
            xml.includes(
                '<ram:ChargeAmount>4.90</ram:ChargeAmount></ram:NetPriceProductTradePrice>',
            ),
        );
        assert.ok(xml.includes('<ram:BilledQuantity unitCode="C62">-1</ram:BilledQuantity>'));
        assert.ok(xml.includes('<ram:LineTotalAmount>-4.90</ram:LineTotalAmount>'));
    });

    test('names the categories and reasons EN 16931 asks for each treatment', async () => {
        const categories = {};
        for (const name of ['standard', 'small-business', 'reverse-charge', 'not-taxable']) {
            const xml = await embeddedXml((await render(name)).content);
            const at = xml.indexOf('<ram:CategoryCode>');
            categories[name] = xml.slice(at + 18, xml.indexOf('<', at + 18));
        }

        assert.deepEqual(categories, {
            standard: 'S',
            'small-business': 'E',
            'reverse-charge': 'AE',
            'not-taxable': 'O',
        });
    });

    test('outside the scope of VAT, names no VAT id and no rate, and identifies the seller otherwise', async () => {
        const xml = await embeddedXml((await render('not-taxable')).content);

        assert.ok(!xml.includes('schemeID="VA"'));
        assert.ok(!xml.includes('RateApplicablePercent'));
        assert.ok(xml.includes('<ram:SellerTradeParty><ram:ID>DE123456789</ram:ID>'));
        assert.ok(
            xml.includes(
                '<ram:ExemptionReason>Nicht im Inland steuerbare Leistung / Service not taxable in Germany</ram:ExemptionReason>',
            ),
        );
    });

    test('of a small business with a tax number only, identifies the seller by it', async () => {
        const xml = await embeddedXml((await render('small-business-tax-number-only')).content);

        assert.ok(xml.includes('<ram:SellerTradeParty><ram:ID>143/123/45678</ram:ID>'));
        assert.ok(xml.includes('<ram:ID schemeID="FC">143/123/45678</ram:ID>'));
    });

    test('under the reverse charge, names both VAT ids', async () => {
        const xml = await embeddedXml((await render('reverse-charge')).content);

        assert.ok(xml.includes('<ram:ID schemeID="VA">DE123456789</ram:ID>'));
        assert.ok(xml.includes('<ram:ID schemeID="VA">ATU12345678</ram:ID>'));
    });
});

// @requirement SC-PRIC-089 — A cancellation is titled as one, and a correction names the invoice it corrects
describe('a cancellation invoice', () => {
    const unspaced = (text) => text.replaceAll(' ', '');

    test('is titled Stornorechnung on its page and in its metadata, and no document is a Gutschrift', async () => {
        const { content } = await render('cancellation');
        const [page] = await pageTexts(content);
        const pdf = await PDFDocument.load(content, { updateMetadata: false });

        assert.ok(page.includes('Stornorechnung / Cancellation invoice AHP-2026-000140'));
        assert.equal(pdf.getTitle(), 'Stornorechnung AHP-2026-000140');
        for (const { name } of SAMPLES) {
            const rendered = await render(name);
            const said = (await pageTexts(rendered.content)).flat().join(' ');
            const xml = await embeddedXml(rendered.content);
            assert.ok(
                !`${said} ${xml}`.includes('Gutschrift'),
                `${name} calls itself a Gutschrift`,
            );
        }
    });

    test('names the invoice it cancels and why, beside its facts and under its title', async () => {
        const [page] = await pageTexts((await render('cancellation')).content);
        const said = unspaced(page.join(''));

        assert.ok(page.includes('Storniert Rechnung / Cancels invoice'));
        assert.ok(page.includes('AHP-2026-000123 (01.02.2026)'));
        for (const text of [
            'Storniert die Rechnung AHP-2026-000123 vom 01.02.2026. Grund: Falsche ' +
                'Rechnungsanschrift: Ringstraße 1 statt Ringstraße 11',
            'Cancels invoice AHP-2026-000123 of 01.02.2026. Reason: Falsche Rechnungsanschrift: ' +
                'Ringstraße 1 statt Ringstraße 11',
        ]) {
            assert.ok(said.includes(unspaced(text)), text);
        }
    });

    test('states the cancelled amounts reversed, each line naming the line it cancels, and asks for nothing', async () => {
        const [page] = await pageTexts((await render('cancellation')).content);
        const said = unspaced(page.join(''));

        for (const text of ['-49,00', '-19,90', '4,90', '-64,00', '-12,16', '-76,16']) {
            assert.ok(page.includes(text), `the page does not say "${text}"`);
        }
        for (const position of [1, 2, 3]) {
            assert.ok(page.includes(`Storniert Pos. ${position} / Cancels item ${position}`));
        }
        assert.ok(
            said.includes(
                unspaced(
                    'Nichts zu zahlen: Diese Stornorechnung hebt die Rechnung AHP-2026-000123 auf.',
                ),
            ),
        );
        assert.ok(!page.includes('Fällig am / Due date'), 'a cancellation names a day it is due');
    });

    test('names no way of paying, whatever payment method its record still carries', async () => {
        for (const payment of [CARD, DIRECT_DEBIT]) {
            const invoice = {
                ...sample('cancellation'),
                payment,
                collectionDate: payment.type === 'sepa_debit' ? '2026-03-06' : null,
            };
            const document = await renderer.render(invoice);
            const said = (await pageTexts(document.content)).flat().join(' ');
            const xml = await embeddedXml(document.content);

            assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'), payment.type);
            assert.ok(!xml.includes('DirectDebitMandateID'), payment.type);
            assert.ok(!said.includes(payment.last4) && !xml.includes(payment.last4), payment.type);
            assert.deepEqual(await adapter.invoiceDocumentGaps(document, invoice), []);
        }
    });

    test('under the reverse charge states its tax as nothing, not as minus nothing', async () => {
        const [page] = await pageTexts((await render('cancellation-reverse-charge')).content);

        assert.ok(page.includes('-49,00'));
        assert.ok(!page.some((text) => text.includes('-0,00')));
    });

    test('carries a credit note stating the cancelled invoice’s amounts, naming it and why', async () => {
        const xml = await embeddedXml((await render('cancellation')).content);

        assert.ok(xml.includes('<ram:TypeCode>381</ram:TypeCode>'));
        assert.ok(xml.includes('<ram:GrandTotalAmount>76.16</ram:GrandTotalAmount>'));
        assert.ok(xml.includes('<ram:DuePayableAmount>76.16</ram:DuePayableAmount>'));
        // The discount it reverses is taken back again, as on the invoice it cancels.
        assert.ok(xml.includes('<ram:LineTotalAmount>-4.90</ram:LineTotalAmount>'));
        assert.ok(
            xml.includes(
                '<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>AHP-2026-000123' +
                    '</ram:IssuerAssignedID><ram:FormattedIssueDateTime><qdt:DateTimeString ' +
                    'format="102">20260201</qdt:DateTimeString></ram:FormattedIssueDateTime>' +
                    '</ram:InvoiceReferencedDocument>',
            ),
        );
        assert.ok(xml.includes('Grund: Falsche Rechnungsanschrift'));
        assert.ok(
            xml.includes(
                '<ram:LineID>1</ram:LineID><ram:IncludedNote><ram:Content>Storniert Pos. 1 / ' +
                    'Cancels item 1</ram:Content></ram:IncludedNote>',
            ),
        );
        assert.ok(!xml.includes('DueDateDateTime'), 'a cancellation is due on a day');
        assert.ok(!xml.includes('SpecifiedTradeSettlementPaymentMeans'));
        assert.ok(xml.includes('<ram:Description>Nichts zu zahlen: Diese Stornorechnung'));
    });
});

// @requirement SC-PRIC-089 — A cancellation is titled as one, and a correction names the invoice it corrects
describe('a replacement', () => {
    test('is an invoice naming the invoice it replaces and why, and each line the line it replaces', async () => {
        const { content } = await render('replacement');
        const [page] = await pageTexts(content);
        const said = page.join(' ').replaceAll(' ', '');
        const xml = await embeddedXml(content);

        assert.ok(page.includes('Rechnung / Invoice AHP-2026-000141'));
        assert.ok(page.includes('Ersetzt Rechnung / Replaces invoice'));
        assert.ok(page.includes('AHP-2026-000123 (01.02.2026)'));
        assert.ok(said.includes('ErsetztdieRechnungAHP-2026-000123vom01.02.2026.'));
        assert.ok(page.includes('Ersetzt Pos. 1 / Replaces item 1'));
        assert.ok(page.includes('Fällig am / Due date') && page.includes('06.03.2026'));
        assert.ok(page.includes('76,16'));
        assert.ok(xml.includes('<ram:TypeCode>380</ram:TypeCode>'));
        assert.ok(xml.includes('<ram:IssuerAssignedID>AHP-2026-000123</ram:IssuerAssignedID>'));
        assert.ok(xml.includes('<udt:DateTimeString format="102">20260306</udt:DateTimeString>'));
        assert.ok(!xml.includes('TotalPrepaidAmount'), 'nothing was paid on issue');
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    test('paid already, states what was paid and that nothing is due, and names no way of paying', async () => {
        const { content } = await render('replacement-paid');
        const [page] = await pageTexts(content);
        const said = page.join(' ');
        const xml = await embeddedXml(content);

        assert.ok(page.includes('Bereits bezahlt / Already paid'));
        assert.ok(page.includes('-76,16'));
        assert.ok(page.includes('Zu zahlen / Amount due (EUR)'));
        assert.ok(page.includes('0,00'));
        assert.ok(!said.includes('eingezogen') && !said.includes('charged'), said);
        assert.ok(xml.includes('<ram:GrandTotalAmount>76.16</ram:GrandTotalAmount>'));
        assert.ok(xml.includes('<ram:TotalPrepaidAmount>76.16</ram:TotalPrepaidAmount>'));
        assert.ok(xml.includes('<ram:DuePayableAmount>0.00</ram:DuePayableAmount>'));
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    // @requirement SC-PRIC-028 — A direct debit is announced before it is collected
    test('paid in part, announces the debit of what is left alone', async () => {
        const { content } = await render('replacement-paid-in-part');
        const said = (await pageTexts(content)).flat().join(' ').replaceAll(' ', '');
        const xml = await embeddedXml(content);

        assert.ok(said.includes('DerBetragvon26,16EURwirdfrühestensam25.02.2026'), said);
        assert.ok(xml.includes('<ram:TotalPrepaidAmount>50.00</ram:TotalPrepaidAmount>'));
        assert.ok(xml.includes('<ram:DuePayableAmount>26.16</ram:DuePayableAmount>'));
    });
});

// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('a replacement that lowers a line', () => {
    test('names, beside the counter-entry, the line it corrects, in the file and on the page', async () => {
        const { content } = await render('replacement-lowered');
        const page = (await pageTexts(content)).flat();
        const xml = await embeddedXml(content);

        assert.ok(page.includes('Korrektur zu Pos. 2 / Corrects item 2'), page.join(' | '));
        assert.ok(page.includes('Ersetzt Pos. 2 / Replaces item 2'));
        assert.ok(
            xml.includes(
                '<ram:IncludedNote><ram:Content>Korrektur zu Pos. 2 / Corrects item 2</ram:Content></ram:IncludedNote>',
            ),
        );
        assert.ok(xml.includes('<ram:LineTotalAmount>-9.95</ram:LineTotalAmount>'));
        assert.ok(xml.includes('<ram:GrandTotalAmount>64.32</ram:GrandTotalAmount>'));
    });
});

describe('an invoice that corrects none', () => {
    test('names no invoice it corrects and no reason', async () => {
        const { content } = await render('standard');
        const said = (await pageTexts(content)).flat().join(' ');
        const xml = await embeddedXml(content);

        assert.ok(!xml.includes('InvoiceReferencedDocument'));
        for (const text of ['Storniert', 'Ersetzt', 'Grund']) {
            assert.ok(!said.includes(text) && !xml.includes(text), text);
        }
    });
});

describe('a font the application passes', () => {
    test('is the one the page is set in', async () => {
        const bold = await readFile(new URL('../fonts/Roboto-Bold.ttf', import.meta.url));
        const boldOnly = new ZugferdInvoiceRenderer({ fonts: { regular: bold, bold } });

        const own = await boldOnly.render(sample('standard'));
        const shipped = await render('standard');

        assert.notDeepEqual(own.content, shipped.content);
        assert.deepEqual(await adapter.invoiceDocumentGaps(own, sample('standard')), []);
    });
});
