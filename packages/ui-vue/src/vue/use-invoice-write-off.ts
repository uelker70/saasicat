// Writing off what one of a subscriber's invoices still owes, from its record
// (`SC-ADM-064`): the operator reads the amount, what holds afterwards and any
// credit the subscriber still holds open, gives a reason and confirms behind
// the second factor. The invoice stays as it was issued; what is written off
// is an entry of its own, which the record lists beside the invoice
// (`SC-PRIC-125`).
//
// What is confirmed is what was shown (`SC-UI-017`): the write-off carries the
// amount the dialog showed, and where a payment, a reversal or a cancellation
// moved it since, the server refuses it with what the invoice owes now.
//
// Whatever the server answers, the record is read again: before it refuses, it
// may have asked the gateway about a page, and recorded a payment or the page's
// end. What the invoice owes then takes the place of the amount shown, so the
// operator confirms again against what is true rather than what was, and
// confirms nothing where there is nothing left to write off.
//
// Offered only where the manifest announces it, which the platform does where
// it records what each invoice still owes; and only at an invoice that still
// owes something pursued while its subscriber has no live tenant. Everything
// else that refuses a write-off — a collection on its way, a deletion under
// way — is the server's to say, and it does with a sentence of its own.

import { computed, ref, type ComputedRef, type Ref } from 'vue';
import {
    INVOICE_WRITE_OFF_CAPABILITY,
    SUBSCRIBER_PAYMENTS_CAPABILITY,
    toCents,
    type AdminManifest,
    type AdminSubscriberCredits,
    type AdminSubscriberInvoice,
    type AdminWrittenOffInvoice,
} from '@saasicat/core';

import { formatCurrency } from '../client/i18n/currency.js';
import { formatMessage } from '../client/i18n/format.js';
import {
    isWriteOffable,
    isWriteOffAskable,
    movedOwedOf,
    openCreditOf,
    writeOffRequestOf,
    type InvoiceWriteOffDraft,
} from '../client/invoice-write-off.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { subscribersResource } from '../client/resources/subscribers.resource.js';
import { report } from './report.js';
import type { UiNotify } from './ui-notify.js';
import type { MfaPrompt } from './use-mfa-prompt.js';
import { useSaMessages, useSuperAdminI18n } from './use-super-admin-i18n.js';

/** What a write-off needs of the invoice it is opened on: a row of the subscriber's record. */
export type WriteOffableInvoice = Pick<
    AdminSubscriberInvoice,
    'id' | 'number' | 'currency' | 'owed'
>;

/** The invoice operation a write-off calls, already bound to the shell's client. */
export type InvoiceWriteOffResource = Pick<
    Bound<(typeof subscribersResource)['ops']>,
    'writeOffInvoice'
>;

export interface InvoiceWriteOffPorts {
    notify: UiNotify;
    /** The page's second-factor prompt; the write-off asks it for a code. */
    mfa: Pick<MfaPrompt, 'run'>;
    /** Whether the subscriber has a live tenant, as its record reads; nothing is offered then. */
    liveTenant: () => boolean;
    /** The subscriber's credits as the record read them; `null` where they are not served or read. */
    credits: () => AdminSubscriberCredits | null;
    /** The invoice as the record reads it now; `undefined` where it reads none of that id. */
    invoice: (id: string) => WriteOffableInvoice | undefined;
    /** Reads the record again, once after an answer of any kind. */
    onAnswered: () => unknown;
}

export interface InvoiceWriteOffFlow {
    /** Whether the platform serves writing off; the action is not offered without it. */
    readonly available: ComputedRef<boolean>;
    /** Whether `invoice` is offered for writing off. */
    canWriteOff: (invoice: WriteOffableInvoice) => boolean;
    /** The invoice being written off while the dialog is open. */
    readonly target: Ref<WriteOffableInvoice | null>;
    /**
     * What the write-off is confirmed against: what the invoice owed as the
     * record showed it, or, after a refusal, what it owes since.
     */
    readonly shownOwed: Ref<number | null>;
    /**
     * Whether what is shown can be confirmed: not once a refusal left nothing
     * to write off, or the subscriber has a live tenant again.
     */
    readonly confirmable: ComputedRef<boolean>;
    /** What the subscriber's credits hold open in the invoice's currency; nothing while closed. */
    readonly openCredit: ComputedRef<number>;
    /** `amount` written in the invoice's currency, as the dialog writes it. */
    money: (amount: number) => string;
    open: (invoice: WriteOffableInvoice) => void;
    close: () => void;
    /**
     * Writes off as shown, behind the second factor. Rejects on a refusal,
     * with what the invoice owes since in place and the dialog left open.
     * Resolves `null` where nothing was asked — for a draft that gives no
     * reason, or where nothing can be confirmed — or the second factor was not
     * given.
     */
    writeOff: (draft: InvoiceWriteOffDraft) => Promise<AdminWrittenOffInvoice | null>;
}

export function useInvoiceWriteOff(
    manifest: Ref<AdminManifest | null>,
    invoices: InvoiceWriteOffResource,
    ports: InvoiceWriteOffPorts,
): InvoiceWriteOffFlow {
    const msg = useSaMessages('subscribers');
    const shell = useSaMessages('shell');
    const { locale } = useSuperAdminI18n();

    const capable = (capability: string) => manifest.value?.capabilities?.[capability] === true;
    const available = computed(
        () => capable(SUBSCRIBER_PAYMENTS_CAPABILITY) && capable(INVOICE_WRITE_OFF_CAPABILITY),
    );
    const target = ref<WriteOffableInvoice | null>(null);
    const shownOwed = ref<number | null>(null);
    const openCredit = computed(() =>
        target.value ? openCreditOf(ports.credits(), target.value.currency) : 0,
    );
    const confirmable = computed(
        () => shownOwed.value !== null && toCents(shownOwed.value) > 0 && !ports.liveTenant(),
    );
    const money = (amount: number) => formatCurrency(amount, locale.value, target.value?.currency);

    function open(invoice: WriteOffableInvoice): void {
        target.value = invoice;
        shownOwed.value = invoice.owed;
    }

    function close(): void {
        target.value = null;
        shownOwed.value = null;
    }

    async function writeOff(draft: InvoiceWriteOffDraft): Promise<AdminWrittenOffInvoice | null> {
        const written = target.value;
        const shown = shownOwed.value;
        if (!written || shown === null || !confirmable.value || !isWriteOffAskable(draft)) {
            return null;
        }
        const request = writeOffRequestOf(draft, shown);
        let outcome;
        try {
            outcome = await ports.mfa.run(
                formatMessage(msg.value.payments.mfaWriteOff, { number: written.number }),
                shell.value.mfa.invalidCode,
                (code) => invoices.writeOffInvoice(written.id, request, code),
            );
        } catch (err) {
            await ports.onAnswered();
            // Only while the dialog is still on the invoice it was refused for.
            // What the refusal says it owes holds where the record could not be
            // read again.
            if (target.value === written) {
                shownOwed.value = ports.invoice(written.id)?.owed ?? movedOwedOf(err) ?? shown;
            }
            throw err;
        }
        if (!outcome.done) return null;
        const { entry, number } = outcome.value;
        report(() =>
            ports.notify(
                'positive',
                formatMessage(msg.value.payments.writtenOff, {
                    amount: formatCurrency(entry.amount, locale.value, written.currency),
                    number,
                }),
            ),
        );
        if (target.value === written) close();
        await ports.onAnswered();
        return outcome.value;
    }

    return {
        available,
        canWriteOff: (invoice) => available.value && isWriteOffable(invoice) && !ports.liveTenant(),
        target,
        shownOwed,
        confirmable,
        openCredit,
        money,
        open,
        close,
        writeOff,
    };
}
