// What a block in which the tenant confirms an amount says about its tax, once,
// from what the server decided (`QuotedTax`): the rate, or why none is charged,
// and where the server names it, the gross due now. Every amount on the page is
// net, so "the amounts are net" is true in every case, and it is all that is
// said where the server states no tax — an older server, an installation
// without contracts — or a rate of 0 from the file, which names no reason. No
// rate is ever said that the server did not name.
//
// A refusal by the tax adapter is said as "net" alone: where the change ends in
// a contract, the refusal stands beside it as a blocker in its own words, and
// where it does not, nothing on the page depends on it yet.

import type { QuotedTax, QuotedTaxView, TaxTreatmentKind } from '@saasicat/core';

import { messageText } from '../message-parts.js';

/** The sentences a tax note is said in. */
export interface TaxNoteI18n {
    /**
     * One sentence per kind of treatment the tax adapter decides; `{rate}` is
     * the rate in per cent, as the application writes numbers. A kind that
     * charges a rate (`standard`, `reduced`) names it; the others say why none
     * is charged. `standard` is said for the rate of `config/saas.yaml` too,
     * where no adapter is bound.
     */
    taxNoteByKind: Readonly<Record<TaxTreatmentKind, string>>;
    /** That the amounts are net, and nothing more: where no tax is stated. */
    taxNoteNet: string;
    /** As `taxNoteNet`, where the tax waits for the billing details to be complete. */
    taxNoteDetailsMissing: string;
    /** What is due now with its tax, `{gross}` as the application writes amounts. */
    taxNoteDueGross: string;
}

/** How the application writes what a tax note names. */
export interface TaxNoteFormats {
    formatCurrency: (amount: number) => string;
    /** The BCP-47 tag a rate is written by. */
    intlLocale: string;
}

/** A tax note: its sentence, and the gross due now where the server names one. */
export interface TaxNote {
    sentence: string;
    dueGross: string | null;
}

/** What `view` says about the tax of the amounts beside it. */
export function taxNoteOf(
    view: QuotedTaxView,
    texts: TaxNoteI18n,
    formats: TaxNoteFormats,
): TaxNote {
    const { tax } = view;
    const dueGross =
        tax !== undefined && typeof view.dueGross === 'number'
            ? messageText(texts.taxNoteDueGross, { gross: formats.formatCurrency(view.dueGross) })
            : null;
    return { sentence: taxSentence(tax, texts, formats.intlLocale), dueGross };
}

/** Whether `tax` adds a rate above 0 to the amounts, as a contract's gross then states. */
export function chargesARate(tax: QuotedTax | undefined): boolean {
    return tax !== undefined && tax.basis !== 'undecided' && tax.rate > 0;
}

function taxSentence(tax: QuotedTax | undefined, texts: TaxNoteI18n, intlLocale: string): string {
    if (tax === undefined) return texts.taxNoteNet;
    if (tax.basis === 'undecided') {
        return tax.missing.length > 0 ? texts.taxNoteDetailsMissing : texts.taxNoteNet;
    }
    const rate = new Intl.NumberFormat(intlLocale).format(tax.rate);
    if (tax.basis === 'file') {
        return tax.rate > 0
            ? messageText(texts.taxNoteByKind.standard, { rate })
            : texts.taxNoteNet;
    }
    return messageText(texts.taxNoteByKind[tax.kind], { rate });
}
