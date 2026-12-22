// What of an invoice is written off and what is still pursued, whether the
// operator may write off what it owes now, and the entry as a store reads it
// back. Every amount is counted in whole cents, so a write-off is never a
// rounding away from what the invoice owed.
//
// "Owes" has two meanings, both named. What money can still settle is what the
// invoice owes after its settlements (`owedByInvoice`): a payment that arrives
// after a write-off still settles the invoice. What is pursued is that less
// what stands written off (`stillPursuedOf`): what is collected, offered for
// payment, counted among the open items and holds the subscriber's data.

import { oneOf } from './closed-value.js';
import { columnAmountOf } from './column-amount.js';
import { dayOf } from './column-day.js';
import { toDecimalString } from './decimal-string.js';
import { INVOICE_ERROR_CODES, type PlatformErrorCode } from './error-codes.js';
import {
    INVOICE_WRITE_OFF_KINDS,
    INVOICE_WRITE_OFF_OCCASIONS,
    RESTORING_WRITE_OFF_KINDS,
    type AdminInvoiceWriteOff,
    type InvoiceWriteOffCause,
    type InvoiceWriteOffRecord,
    type NewInvoiceWriteOff,
} from './invoice-write-off.types.js';
import { toCents } from './money.js';
import type { OpenPagePeriod } from './invoice-payment-page.js';
import type { CalendarDay } from './zoned-day.js';

/** What of an entry counts towards what stands written off. */
export type WriteOffAmount = Pick<InvoiceWriteOffRecord, 'kind' | 'amount'>;

/** What an entry adds to what stands written off, in cents: a taking back counts against it. */
function writtenOffCentsOf(entry: WriteOffAmount): number {
    const cents = toCents(entry.amount);
    return RESTORING_WRITE_OFF_KINDS.includes(entry.kind) ? -cents : cents;
}

/** What stands written off of an invoice after `entries`: each write-off less each taking back. */
export function writtenOffOf(entries: readonly WriteOffAmount[]): number {
    return entries.reduce((sum, entry) => sum + writtenOffCentsOf(entry), 0) / 100;
}

/**
 * What stands written off of an invoice after `entries` and the day of the
 * latest write-off among them, the day it came to be written off as it stands;
 * `null` where nothing stands written off of it.
 */
export function whatStandsWrittenOff(
    entries: readonly Pick<InvoiceWriteOffRecord, 'kind' | 'amount' | 'day'>[],
): { amount: number; on: CalendarDay } | null {
    const amount = writtenOffOf(entries);
    if (amount <= 0) return null;
    const on = entries
        .filter(({ kind }) => kind === 'WRITE_OFF')
        .reduce((latest, { day }) => (day > latest ? day : latest), '');
    return { amount, on };
}

/**
 * What of an invoice is still pursued: what it `owed` after its settlements,
 * less what stands written off of it. Nothing or less where it is paid,
 * written off for all it owes, or brought by money beyond what was pursued.
 */
export function stillPursuedOf(owed: number, entries: readonly WriteOffAmount[]): number {
    return (toCents(owed) - toCents(writtenOffOf(entries))) / 100;
}

/**
 * What money that settled an invoice takes back of what stands written off of
 * it: as much as it brought beyond what was still pursued — what the invoice
 * `owed` after its settlements, the money's included, less what stands
 * written off after `entries` — and never more than stands written off;
 * `null` where it brought nothing beyond (`SC-PRIC-125`). What a payment
 * brings beyond what the invoice owed is a credit of its own and is not
 * among its settlements, so it takes nothing back.
 */
export function takenBackByMoney(owed: number, entries: readonly WriteOffAmount[]): number | null {
    const writtenOffCents = toCents(writtenOffOf(entries));
    const beyondCents = writtenOffCents - toCents(owed);
    const takenBackCents = Math.min(beyondCents, writtenOffCents);
    return takenBackCents > 0 ? takenBackCents / 100 : null;
}

/** Each invoice's entries among `entries`, each in the order `entries` holds them. */
export function writeOffsByInvoice<Entry extends Pick<InvoiceWriteOffRecord, 'invoiceId'>>(
    entries: readonly Entry[],
): Map<string, Entry[]> {
    const byInvoice = new Map<string, Entry[]>();
    for (const entry of entries) {
        const known = byInvoice.get(entry.invoiceId) ?? [];
        known.push(entry);
        byInvoice.set(entry.invoiceId, known);
    }
    return byInvoice;
}

/** An entry as the operator's record and register list it beside its invoice. */
export function adminInvoiceWriteOffOf({
    id,
    kind,
    amount,
    day,
    reason,
    occasion,
}: AdminInvoiceWriteOff): AdminInvoiceWriteOff {
    return { id, kind, amount, day, reason, occasion };
}

/**
 * How an invoice nothing collects any more can still be paid without the
 * operator (`SC-ADM-069`).
 */
export interface InvoiceStillPayable {
    /**
     * Whether a payment made on a page of the invoice, or of another of its
     * chain, is on its way: either would settle it.
     */
    pagePaymentUnderWay: boolean;
    /**
     * The last day a payment link of the invoice whose mail was handed on can be
     * used, in the installation's zone; `null` where none can.
     */
    linkUsableThrough: CalendarDay | null;
    /** Until when a page of the invoice, or of another of its chain, is open; `null` where none is. */
    pageOpen: OpenPagePeriod | null;
}

/** What the write-off of an invoice is decided on, read in the turn of its chain. */
export interface InvoiceWriteOffState {
    invoice: {
        number: string;
        /**
         * What it owes after its settlements (`owedByInvoice`): nothing for an
         * invoice cancelled and for a cancellation invoice, less than nothing
         * for one whose total is negative.
         */
        owed: number;
        /** ISO 4217, which a refusal names its amount in. */
        currency: string;
    };
    /** Every entry written against it so far. */
    writeOffs: readonly WriteOffAmount[];
    /** Whether the deletion of one of its subscriber's tenants has begun, or is held, and is not complete. */
    deletionUnderWay: boolean;
    /** Whether its subscriber has a live tenant. */
    tenantLive: boolean;
    /**
     * Whether a collection of it, or of an invoice of its chain it replaced, is
     * on its way at the gateway: the money of either would settle it.
     */
    collectionUnderWay: boolean;
    /** How it can still be paid by a link; `null` where the installation keeps no payment links. */
    stillPayable: InvoiceStillPayable | null;
}

/**
 * A write-off refused, with its code and the values a screen names it by;
 * `moneyParams` names those that are amounts in `params.currency`
 * (`writeMoneyParams`), `dayParams` those that are days (`writeDayParams`).
 */
export interface InvoiceWriteOffRefusal {
    code: PlatformErrorCode;
    params: Record<string, string | number>;
    moneyParams?: readonly string[];
    dayParams?: readonly string[];
}

/**
 * Why what the invoice owes cannot be written off now, or `null` where it can.
 * Asked in a fixed order — the invoice, its subscriber, a collection, a payment
 * made on a page, a payment link, an open page, the amount shown — and the first
 * that holds is the answer: an invoice that owes nothing is refused as such
 * whatever else holds; money on its way comes before what may only bring some; a
 * link, which can be used for days and opens a page anew, before a page that is
 * open for one; and the amount is compared last, so the operator is shown a new
 * amount only where it can be written off.
 * `shownOwed` is what the record showed, as the request carries it: anything
 * but that amount to the cent is refused with what the invoice owes now.
 */
export function invoiceWriteOffRefusal(
    state: InvoiceWriteOffState,
    shownOwed: unknown,
): InvoiceWriteOffRefusal | null {
    const { number, currency } = state.invoice;
    const pursued = stillPursuedOf(state.invoice.owed, state.writeOffs);
    if (pursued <= 0)
        return { code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING, params: { number } };
    if (state.deletionUnderWay) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY,
            params: { number },
        };
    }
    if (state.tenantLive) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
            params: { number },
        };
    }
    if (state.collectionUnderWay) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
            params: { number },
        };
    }
    const payable = state.stillPayable && stillPayableRefusal(number, state.stillPayable);
    if (payable) return payable;
    if (!isTheAmount(shownOwed, pursued)) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
            params: { number, owed: pursued, currency },
            moneyParams: ['owed'],
        };
    }
    return null;
}

/** Which way of paying invoice `number` by a link is still open, or `null` where none is. */
function stillPayableRefusal(
    number: string,
    { pagePaymentUnderWay, linkUsableThrough, pageOpen }: InvoiceStillPayable,
): InvoiceWriteOffRefusal | null {
    if (pagePaymentUnderWay) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY,
            params: { number },
        };
    }
    if (linkUsableThrough !== null) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
            params: { number, through: linkUsableThrough },
            dayParams: ['through'],
        };
    }
    if (pageOpen !== null) {
        return {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
            params: {
                number,
                through: pageOpen.through,
                until: pageOpen.until.toISOString(),
            },
            dayParams: ['through'],
        };
    }
    return null;
}

/** Whether `shown` is `amount` to the cent; anything but a finite number is not. */
function isTheAmount(shown: unknown, amount: number): boolean {
    return (
        typeof shown === 'number' && Number.isFinite(shown) && toCents(shown) === toCents(amount)
    );
}

const WRITE_OFFS = 'subscription_invoice_write_offs';

/** A `subscription_invoice_write_offs` row as either adapter reads it back. */
export interface CanonicalInvoiceWriteOffRow {
    id: string;
    invoiceId: string;
    kind: string;
    amount: unknown;
    /** A `date` column: a `Date` from Prisma, the text from Drizzle. */
    day: unknown;
    reason: string | null;
    occasion: string | null;
    joinId: string | null;
    settlementId: string | null;
    recordedBy: string;
    recordedAt: Date;
}

/**
 * The columns an entry is written as, all but its id. Each column is passed on
 * as the entry holds it: what the table's checks refuse of an entry — an amount
 * of nothing, a write-off without a reason, a taking back that names neither
 * its join nor its settlement — is refused by the database, not reshaped here.
 */
export function invoiceWriteOffColumns(entry: NewInvoiceWriteOff): Omit<
    CanonicalInvoiceWriteOffRow,
    'id' | 'amount' | 'day'
> & {
    amount: string;
    day: CalendarDay;
} {
    return {
        invoiceId: entry.invoiceId,
        kind: entry.kind,
        amount: toDecimalString(entry.amount),
        day: entry.day,
        reason: entry.reason,
        occasion: entry.occasion,
        joinId: entry.joinId,
        settlementId: entry.settlementId,
        recordedBy: entry.recordedBy,
        recordedAt: entry.recordedAt,
    };
}

/**
 * The entry a row holds. Its kind, its occasion and what each names are
 * checked as the table's constraints hold them, so a row of another shape —
 * written by a later release or by hand — stops the read and names itself
 * rather than counting as an entry it is not.
 */
export function toInvoiceWriteOffRecord(row: CanonicalInvoiceWriteOffRow): InvoiceWriteOffRecord {
    const where = (column: string) => ({ table: WRITE_OFFS, column, id: row.id });
    const amount = columnAmountOf(row.amount, where('amount'));
    if (toCents(amount) <= 0) {
        throw new Error(
            `${WRITE_OFFS} row '${row.id}' holds the amount ${amount}, which is not above nothing.`,
        );
    }
    return {
        id: row.id,
        invoiceId: row.invoiceId,
        amount,
        day: dayOf(row.day, where('day')),
        recordedBy: row.recordedBy,
        recordedAt: row.recordedAt,
        ...causeOf(row),
    };
}

/** What a row is written for, in the one shape its kind takes. */
function causeOf(row: CanonicalInvoiceWriteOffRow): InvoiceWriteOffCause {
    const where = (column: string) => ({ table: WRITE_OFFS, column, id: row.id });
    const kind = oneOf(INVOICE_WRITE_OFF_KINDS, row.kind, where('kind'));
    const misshapen = (what: string) =>
        new Error(`${WRITE_OFFS} row '${row.id}' is a ${kind} ${what}.`);
    if (kind === 'WRITE_OFF') {
        if (row.reason === null || row.reason === '') throw misshapen('without a reason');
        if (row.occasion !== null || row.joinId !== null || row.settlementId !== null) {
            throw misshapen(
                'with an occasion, a join or a settlement, which only a taking back names',
            );
        }
        return { kind, reason: row.reason, occasion: null, joinId: null, settlementId: null };
    }
    if (row.reason !== null) throw misshapen('with a reason, which only a write-off names');
    const occasion = oneOf(INVOICE_WRITE_OFF_OCCASIONS, row.occasion ?? '', where('occasion'));
    if (occasion === 'JOINED' && row.joinId !== null && row.settlementId === null) {
        return { kind, reason: null, occasion, joinId: row.joinId, settlementId: null };
    }
    if (occasion === 'PAID' && row.settlementId !== null && row.joinId === null) {
        return { kind, reason: null, occasion, joinId: null, settlementId: row.settlementId };
    }
    throw misshapen(
        `${occasion} that does not name its ${occasion === 'JOINED' ? 'join' : 'settlement'} alone`,
    );
}
