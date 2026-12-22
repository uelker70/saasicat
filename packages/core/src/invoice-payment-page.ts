// Where following a payment link leads: to the page of the invoice it is for,
// to a new one, or to the installation's return page with what to say there.
// Decided on what was read of the invoice in the turn of its chain, so two
// people who follow its links at the same moment are decided one after the
// other.

import { stillPursuedOf, type WriteOffAmount } from './invoice-write-off.js';
import {
    PAYMENT_PAGE_ASK_INTERVAL_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    PAYMENT_PAGE_RETRY_AFTER_MS,
    type InvoicePaymentPageRecord,
} from './invoice-payment-page.types.js';

/** What the use of a payment link is decided on. */
export interface InvoicePaymentPageState {
    /** The first moment the link can no longer be used. */
    linkUsableUntil: Date;
    invoice: {
        /** Whether it was cancelled, or is the invoice that cancels another. */
        cancelled: boolean;
        /** What it owes after its settlements (`owedByInvoice`). */
        owed: number;
    };
    /** Every entry written against it so far. */
    writeOffs: readonly WriteOffAmount[];
    /** Whether the deletion of one of its subscriber's tenants has begun, or is held, and is not complete. */
    deletionUnderWay: boolean;
    /** Whether its subscriber has a live tenant, whose own list offers to pay it. */
    tenantLive: boolean;
    /** Whether a collection of it, or of an invoice of its chain it replaced, is on its way. */
    collectionUnderWay: boolean;
    /** Every page opened for it. */
    pages: readonly InvoicePaymentPageRecord[];
    /**
     * The page the gateway was asked about for this use of the link and
     * answered as still open; `null` where it was not asked, could not be, or
     * answered otherwise.
     */
    foundOpen: string | null;
}

/**
 * What the installation's return page is told where a link leads to no page:
 * the invoice is paid; a payment for it is on its way; it cannot be paid by
 * this link; or it can, and not at this moment.
 */
export type PaymentLinkReturnState = 'paid' | 'pending' | 'not-payable' | 'unavailable';

/** What following a payment link does. */
export type InvoicePaymentPageVerdict =
    /** The person is sent to this page. */
    | { kind: 'redirect'; pageId: string }
    /**
     * A page is opened for `amount`. `abandoned` is one whose opening was never
     * answered, to be settled as `FAILED` first: an invoice has one live page.
     */
    | { kind: 'open'; amount: number; abandoned: string | null }
    /** Somebody else is opening this page, which is waited for. */
    | { kind: 'wait'; pageId: string }
    /** This page's time is over; the gateway is asked what became of it, and this asked again. */
    | { kind: 'ask'; pageId: string }
    | { kind: 'state'; state: PaymentLinkReturnState };

/**
 * The page of an invoice that is live, of which there is at most one: being
 * opened, open, or with a payment on its way. One whose opening was not
 * answered within `PAYMENT_PAGE_OPENING_LEASE_MS` is not live; one that was
 * open is, until the gateway said what became of it.
 */
export function livePageOf(
    pages: readonly InvoicePaymentPageRecord[],
    now: Date,
): InvoicePaymentPageRecord | null {
    return (
        pages.find(
            (page) =>
                page.status === 'OPEN' ||
                page.status === 'PENDING' ||
                (page.status === 'OPENING' && !isAbandonedPage(page, now)),
        ) ?? null
    );
}

/** Whether the page can be paid on at `now`, as far as the gateway said when it opened it. */
export function isPayablePage(page: InvoicePaymentPageRecord, now: Date): boolean {
    return page.status === 'OPEN' && now < page.payableUntil;
}

/** Whether the gateway may be asked about the page again at `now` (`PAYMENT_PAGE_ASK_INTERVAL_MS`). */
export function mayAskAboutPage(
    page: Pick<InvoicePaymentPageRecord, 'askedAt'>,
    now: Date,
): boolean {
    return page.askedAt === null || since(page.askedAt, now) >= PAYMENT_PAGE_ASK_INTERVAL_MS;
}

/**
 * Where the use of a payment link at `now` leads. Asked in a fixed order, and
 * the first that holds is the answer. A link past its end says only that it
 * does not pay, whatever became of the invoice, so it tells nobody that it once
 * existed. Money comes before who may be asked for it: a person whose payment
 * arrived or is on its way is told so even where the subscriber has a tenant
 * again, rather than that the invoice cannot be paid.
 */
export function pageVerdict(state: InvoicePaymentPageState, now: Date): InvoicePaymentPageVerdict {
    const { invoice, pages } = state;
    if (now >= state.linkUsableUntil || invoice.cancelled) return leadsTo('not-payable');
    if (invoice.owed <= 0) return leadsTo('paid');
    const amount = stillPursuedOf(invoice.owed, state.writeOffs);
    if (amount <= 0) return leadsTo('not-payable');
    const live = livePageOf(pages, now);
    if (state.collectionUnderWay || live?.status === 'PENDING') return leadsTo('pending');
    if (state.tenantLive || state.deletionUnderWay) return leadsTo('not-payable');
    if (live?.status === 'OPENING') return { kind: 'wait', pageId: live.id };
    if (live) {
        if (isPayablePage(live, now) || state.foundOpen === live.id) {
            return { kind: 'redirect', pageId: live.id };
        }
        return mayAskAboutPage(live, now)
            ? { kind: 'ask', pageId: live.id }
            : leadsTo('unavailable');
    }
    if (wasJustRefused(pages, now)) return leadsTo('unavailable');
    const abandoned = pages.find((page) => isAbandonedPage(page, now));
    return { kind: 'open', amount, abandoned: abandoned?.id ?? null };
}

function leadsTo(state: PaymentLinkReturnState): InvoicePaymentPageVerdict {
    return { kind: 'state', state };
}

/** Whether the gateway's answer to opening the page is no longer awaited at `now`. */
export function isAbandonedPage(page: InvoicePaymentPageRecord, now: Date): boolean {
    return page.status === 'OPENING' && since(page.openedAt, now) >= PAYMENT_PAGE_OPENING_LEASE_MS;
}

/** Whether the gateway did not open the last page, too short a while ago to ask it for another. */
function wasJustRefused(pages: readonly InvoicePaymentPageRecord[], now: Date): boolean {
    const last = pages.reduce<InvoicePaymentPageRecord | null>(
        (latest, page) => (latest === null || page.seq > latest.seq ? page : latest),
        null,
    );
    return last?.status === 'FAILED' && since(last.resolvedAt, now) < PAYMENT_PAGE_RETRY_AFTER_MS;
}

function since(moment: Date, now: Date): number {
    return now.getTime() - moment.getTime();
}
