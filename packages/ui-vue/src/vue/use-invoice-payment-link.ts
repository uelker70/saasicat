// Sending the former customer a link to pay one of its invoices by, from its
// record (`SC-ADM-069`): the operator reads what is sent, to whom and until
// when, and confirms. It takes no second factor, because it moves no money.
//
// A link whose mail did not go out is written all the same, and nothing sends it
// again by itself. The dialog then stays open and says so, and confirming once
// more sends a new link.
//
// Whatever the server answers, the record is read again: a refusal names what
// stands in the way — a payment, a tenant, a deletion —, and the record then
// shows it. An answer that never arrived may still have sent a link, which the
// record lists then too.
//
// Offered only where the manifest announces it, and only at an invoice that can
// be paid by a link while its subscriber has no live tenant. A tenant whose
// deletion is under way counts as one: it stays linked to its subscriber until
// the deletion is complete.

import { computed, ref, type ComputedRef, type Ref } from 'vue';
import {
    INVOICE_PAYMENT_LINK_CAPABILITY,
    SUBSCRIBER_PAYMENTS_CAPABILITY,
    type AdminInvoicePaymentLink,
    type AdminManifest,
    type AdminSubscriberInvoice,
} from '@saasicat/core';

import type { AdminError } from '../client/admin-error.js';
import { formatDay, formatMessage } from '../client/i18n/format.js';
import {
    isPayableByLink,
    isPaymentLinkNotSent,
    type PaymentWayState,
} from '../client/invoice-payment-link.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { subscribersResource } from '../client/resources/subscribers.resource.js';
import { report } from './report.js';
import type { PillTone } from './status.js';
import type { UiNotify } from './ui-notify.js';
import { useSaMessages, useSuperAdminI18n } from './use-super-admin-i18n.js';

/**
 * Tone per state of a link or a page. `warning` marks what waits for the
 * operator: a link nobody received, and a page the gateway did not open.
 */
export const PAYMENT_WAY_TONE: Readonly<Record<PaymentWayState, PillTone>> = {
    mailed: 'muted',
    'not-mailed': 'warning',
    opening: 'info',
    open: 'info',
    unanswered: 'info',
    'under-way': 'primary',
    paid: 'positive',
    'payment-failed': 'muted',
    ended: 'muted',
    'not-opened': 'warning',
};

/** What the sending of a link needs of an invoice: a row of the subscriber's record. */
export type InvoicePayableByLink = Pick<
    AdminSubscriberInvoice,
    'id' | 'number' | 'currency' | 'owed' | 'correction' | 'paymentPages'
>;

/** The invoice operation the sending calls, already bound to the shell's client. */
export type InvoicePaymentLinkResource = Pick<
    Bound<(typeof subscribersResource)['ops']>,
    'sendInvoicePaymentLink'
>;

export interface InvoicePaymentLinkPorts {
    notify: UiNotify;
    /** Whether the subscriber has a live tenant, as its record reads; nothing is offered then. */
    liveTenant: () => boolean;
    /** The invoice as the record reads it now; `undefined` where it reads none of that id. */
    invoice: (id: string) => InvoicePayableByLink | undefined;
    /** Reads the record again: once after an answer of any kind, and where the operator asks for it. */
    readAgain: () => unknown;
    /** Why what the dialog shows could not be read again; `null` while it is as last read. */
    readError: () => AdminError | null;
}

export interface InvoicePaymentLinkFlow {
    /** Whether the platform serves the sending; the action is not offered without it. */
    readonly available: ComputedRef<boolean>;
    /** Whether a link is offered for `invoice`. */
    canSend: (invoice: InvoicePayableByLink) => boolean;
    /** The invoice a link is sent for while the dialog is open, as the record reads it now. */
    readonly target: ComputedRef<InvoicePayableByLink | null>;
    /** Whether the last link confirmed in this dialog was written and its mail did not go out. */
    readonly notSent: Ref<boolean>;
    /** Why what the dialog shows could not be read again; `null` where nothing failed. */
    readonly readError: ComputedRef<AdminError | null>;
    /** Reads the record again, which the dialog offers beside `readError`. */
    readAgain: () => Promise<void>;
    open: (invoice: InvoicePayableByLink) => void;
    close: () => void;
    /**
     * Sends a link and closes the dialog. Rejects on a refusal and where the
     * mail did not go out, with the dialog left open; resolves `null` while none
     * is. Confirmed again before the server answered, it sends no second link.
     */
    send: () => Promise<AdminInvoicePaymentLink | null>;
}

export function useInvoicePaymentLink(
    manifest: Ref<AdminManifest | null>,
    invoices: InvoicePaymentLinkResource,
    ports: InvoicePaymentLinkPorts,
): InvoicePaymentLinkFlow {
    const msg = useSaMessages('subscribers');
    const { intlLocale } = useSuperAdminI18n();

    const capable = (capability: string) => manifest.value?.capabilities?.[capability] === true;
    const available = computed(
        () => capable(SUBSCRIBER_PAYMENTS_CAPABILITY) && capable(INVOICE_PAYMENT_LINK_CAPABILITY),
    );
    const opened = ref<InvoicePayableByLink | null>(null);
    // The record is read again behind an open dialog, and what the invoice owes
    // can have moved with it.
    const target = computed(() => opened.value && (ports.invoice(opened.value.id) ?? opened.value));
    const notSent = ref(false);
    let underWay: { invoiceId: string; answer: Promise<AdminInvoicePaymentLink> } | null = null;

    function open(invoice: InvoicePayableByLink): void {
        opened.value = invoice;
        notSent.value = false;
    }

    function close(): void {
        opened.value = null;
        notSent.value = false;
    }

    async function sendFor({ id, number }: InvoicePayableByLink): Promise<AdminInvoicePaymentLink> {
        notSent.value = false;
        try {
            const link = await invoices.sendInvoicePaymentLink(id);
            report(() =>
                ports.notify(
                    'positive',
                    formatMessage(msg.value.payments.paymentLinkSent, {
                        number,
                        day: formatDay(link.usableThrough, intlLocale.value),
                    }),
                ),
            );
            if (opened.value?.id === id) close();
            return link;
        } catch (err) {
            // Only while the dialog is still on the invoice it was sent for.
            if (opened.value?.id === id) notSent.value = isPaymentLinkNotSent(err);
            throw err;
        } finally {
            await ports.readAgain();
        }
    }

    async function send(): Promise<AdminInvoicePaymentLink | null> {
        const invoice = target.value;
        if (!invoice) return null;
        if (underWay?.invoiceId === invoice.id) return underWay.answer;
        const sending = { invoiceId: invoice.id, answer: sendFor(invoice) };
        underWay = sending;
        try {
            return await sending.answer;
        } finally {
            if (underWay === sending) underWay = null;
        }
    }

    return {
        available,
        canSend: (invoice) => available.value && isPayableByLink(invoice) && !ports.liveTenant(),
        target,
        notSent,
        readError: computed(ports.readError),
        readAgain: async () => {
            await ports.readAgain();
        },
        open,
        close,
        send,
    };
}
