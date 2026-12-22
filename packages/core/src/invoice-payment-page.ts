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
import { dayInZone, type CalendarDay } from './zoned-day.js';

/** What the use of a payment link is decided on. */
export interface InvoicePaymentPageState {
    /** The first moment the link can no longer be used. */
    linkUsableUntil: Date;
    /** The invoice the link is for. */
    invoice: {
        id: string;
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
    /**
     * Every page opened for it, or for another invoice of its chain: a payment
     * on the page of an invoice it replaced settles it.
     */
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

/**
 * Everything the installation's return page reads as `state` from its query:
 * what a link that led to no page says, and where the gateway sends a person
 * from its page — `completed` once they paid, `cancelled` where they left it.
 */
export type PaymentReturnState = PaymentLinkReturnState | 'completed' | 'cancelled';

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
    /**
     * This page's time is over, of the invoice or of another of its chain; the
     * gateway is asked what became of it, and this asked again.
     */
    | { kind: 'ask'; pageId: string }
    | { kind: 'state'; state: PaymentLinkReturnState };

/** Whether a link that can be used until `usableUntil` still leads anywhere at `now`. */
export function isUsablePaymentLink(usableUntil: Date, now: Date): boolean {
    return now < usableUntil;
}

/**
 * Whether money for the invoice is on its way: a collection, or a payment made
 * on a page, of it or of another invoice of its chain. Either settles it.
 */
export function isPaymentUnderWay(
    state: Pick<InvoicePaymentPageState, 'collectionUnderWay' | 'pages'>,
): boolean {
    return state.collectionUnderWay || isPagePaymentUnderWay(state.pages);
}

/** Whether a payment made on one of `pages` is on its way. */
export function isPagePaymentUnderWay(pages: readonly InvoicePaymentPageRecord[]): boolean {
    return pages.some((page) => page.status === 'PENDING');
}

/** Until when a page of an invoice is in the way of whoever waits for it to be over. */
export interface OpenPagePeriod {
    /**
     * The first moment it is worth looking again: when the page's time is over;
     * once that has passed, when the gateway may next be asked what became of
     * it; and for one still being opened, when its opening counts as given up.
     */
    until: Date;
    /** The day the last moment before `until` falls on, in the installation's zone. */
    through: CalendarDay;
}

/**
 * Until when one of `pages` can still be paid on, as far as is known at `now`:
 * of several, the one that is open longest. `null` where none is open or being
 * opened. A page whose time has passed counts until the gateway said what became
 * of it; one with a payment on its way is `isPagePaymentUnderWay`'s.
 */
export function openPagePeriodOf(
    pages: readonly InvoicePaymentPageRecord[],
    now: Date,
    timeZone: string,
): OpenPagePeriod | null {
    const ends = pages
        .filter((page) => page.status !== 'PENDING' && isLivePage(page, now))
        .map((page) => openUntil(page, now));
    if (ends.length === 0) return null;
    const until = new Date(Math.max(...ends));
    return { until, through: dayInZone(new Date(until.getTime() - 1), timeZone) };
}

function openUntil(page: InvoicePaymentPageRecord, now: Date): number {
    if (page.payableUntil === null) {
        return page.openedAt.getTime() + PAYMENT_PAGE_OPENING_LEASE_MS;
    }
    if (page.askedAt === null || isPayablePage(page, now)) return page.payableUntil.getTime();
    return page.askedAt.getTime() + PAYMENT_PAGE_ASK_INTERVAL_MS;
}

/**
 * The first of `pages` that is live: being opened, open, or with a payment on
 * its way. An invoice has at most one, and a chain may have one per invoice.
 * One whose opening was not answered within `PAYMENT_PAGE_OPENING_LEASE_MS` is
 * not live; one that was open is, until the gateway said what became of it.
 */
export function livePageOf(
    pages: readonly InvoicePaymentPageRecord[],
    now: Date,
): InvoicePaymentPageRecord | null {
    return pages.find((page) => isLivePage(page, now)) ?? null;
}

function isLivePage(page: InvoicePaymentPageRecord, now: Date): boolean {
    return (
        page.status === 'OPEN' ||
        page.status === 'PENDING' ||
        (page.status === 'OPENING' && !isAbandonedPage(page, now))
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
 * arrived or is on its way, on whichever invoice of the chain, is told so even
 * where the subscriber has a tenant again, rather than that the invoice cannot
 * be paid.
 *
 * The invoice's own live page comes before that too: it can be paid on whoever
 * asks, and nothing else collects the invoice meanwhile, so a subscriber that
 * returned has no other way to pay it. A new page is opened neither for such a
 * subscriber nor beside the live page of another invoice of the chain. Nobody is
 * led to that one: it asks for the amount of the invoice it was opened for.
 */
export function pageVerdict(state: InvoicePaymentPageState, now: Date): InvoicePaymentPageVerdict {
    const { invoice, pages } = state;
    if (!isUsablePaymentLink(state.linkUsableUntil, now) || invoice.cancelled) {
        return leadsTo('not-payable');
    }
    if (invoice.owed <= 0) return leadsTo('paid');
    const amount = stillPursuedOf(invoice.owed, state.writeOffs);
    if (amount <= 0) return leadsTo('not-payable');
    if (isPaymentUnderWay(state)) return leadsTo('pending');
    const own = pages.filter((page) => page.invoiceId === invoice.id);
    const live = livePageOf(own, now);
    if (live) return ownPageVerdict(live, state.foundOpen, now);
    if (state.tenantLive || state.deletionUnderWay) return leadsTo('not-payable');
    const beside = pages.filter((page) => page.invoiceId !== invoice.id && isLivePage(page, now));
    if (beside.length > 0) return besideVerdict(beside, now);
    if (wasJustRefused(own, now)) return leadsTo('unavailable');
    const abandoned = own.find((page) => isAbandonedPage(page, now));
    return { kind: 'open', amount, abandoned: abandoned?.id ?? null };
}

/** Where the live page of the link's own invoice leads: to it, as long as it can be paid on. */
function ownPageVerdict(
    live: InvoicePaymentPageRecord,
    foundOpen: string | null,
    now: Date,
): InvoicePaymentPageVerdict {
    if (live.status === 'OPENING') return { kind: 'wait', pageId: live.id };
    if (isPayablePage(live, now) || foundOpen === live.id) {
        return { kind: 'redirect', pageId: live.id };
    }
    return mayAskAboutPage(live, now) ? { kind: 'ask', pageId: live.id } : leadsTo('unavailable');
}

/**
 * What the live pages of the chain's other invoices leave: the gateway is asked
 * about one whose time is over, unless another can be paid on all the same. One
 * it was just asked about, and that is still live, is not asked about again.
 */
function besideVerdict(
    beside: readonly InvoicePaymentPageRecord[],
    now: Date,
): InvoicePaymentPageVerdict {
    const inTheWay = beside.some(
        (page) =>
            page.status === 'OPENING' || isPayablePage(page, now) || !mayAskAboutPage(page, now),
    );
    return inTheWay ? leadsTo('unavailable') : { kind: 'ask', pageId: beside[0].id };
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
