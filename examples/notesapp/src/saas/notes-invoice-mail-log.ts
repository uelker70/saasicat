import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import type {
    ContractConfirmationMail,
    InvoiceDocument,
    InvoiceMail,
    InvoiceMailPort,
    InvoiceNoticeMail,
    InvoicePaymentLinkNotice,
} from '@saasicat/core';

/**
 * The notes app's invoice mail: where an archived invoice, a notice about
 * collecting it and a contract's confirmation leave for the subscriber.
 *
 * The notes app sends no e-mail, so it writes each one to its log — which
 * invoice or contract, whose, and the name and size of each file it would
 * attach, and whether it is a test document, as a real message has to say. Not
 * the file, which is the subscriber's invoice, and not the address, so the log
 * carries nobody's e-mail; the platform records where each went.
 * A real app words the message in the subscriber's language and sends it
 * with its own mail infrastructure, attaching the files; a rejection there is
 * what makes the platform show the failure and try again on its next run.
 *
 * A payment link is the exception: whoever reads its address can use it, so the
 * log names the link and its last day and never the address. To follow it, name
 * a folder as `outbox`: the message is written there as its recipient would read
 * it. That folder stands in for somebody's mailbox, on a developer's machine
 * only — a real application hands the message on and keeps no copy.
 */
@Injectable()
export class NotesInvoiceMailLog implements InvoiceMailPort {
    private readonly logger = new Logger(NotesInvoiceMailLog.name);

    constructor(private readonly outbox: string | null = null) {}

    async deliver(mail: InvoiceMail): Promise<void> {
        const { invoice } = mail;
        const what = invoice.testOperation ? 'Test invoice' : 'Invoice';
        this.logger.log(
            `${what} ${invoice.number} to the invoice email of subscriber ${invoice.subscriberId}, ` +
                `attaching ${described(mail.document)}.`,
        );
    }

    async tell(mail: InvoiceNoticeMail): Promise<void> {
        const { notice } = mail;
        if (notice.kind === 'invoice-payment-link') return this.sendPaymentLink(notice);
        this.logger.log(
            `Notice ${notice.kind} about invoice ${notice.invoiceNumber} to the invoice email of ` +
                `subscriber ${notice.subscriberId}.`,
        );
    }

    private async sendPaymentLink(notice: InvoicePaymentLinkNotice): Promise<void> {
        if (this.outbox) {
            await mkdir(this.outbox, { recursive: true });
            await writeFile(join(this.outbox, `${notice.linkId}.txt`), paymentLinkMessage(notice), {
                mode: 0o600,
            });
        }
        this.logger.log(
            `Payment link ${notice.linkId} for invoice ${notice.invoiceNumber}, valid through ` +
                `${notice.usableThrough}, to the invoice email of subscriber ${notice.subscriberId}.`,
        );
    }

    async deliverConfirmation(mail: ContractConfirmationMail): Promise<void> {
        const { contract } = mail;
        const what = mail.testOperation ? 'Test confirmation' : 'Confirmation';
        this.logger.log(
            `${what} of contract ${contract.id} to the invoice email of subscriber ` +
                `${contract.subscriberId}, attaching ${mail.documents.map(described).join(' and ')}.`,
        );
    }
}

/** A file as the log names it: its name and its size, never its content. */
function described(document: InvoiceDocument): string {
    return `${document.fileName} (${document.content.byteLength} bytes)`;
}

/**
 * The message a payment link goes out in. It says what is asked for and until
 * when, and names no page behind a sign-in: a former customer has none.
 */
function paymentLinkMessage(notice: InvoicePaymentLinkNotice): string {
    return [
        `Subject: Invoice ${notice.invoiceNumber} is still open`,
        '',
        `Of invoice ${notice.invoiceNumber}, ${notice.owed.toFixed(2)} ${notice.currency} are still open.`,
        `You can pay by this link through ${notice.usableThrough}:`,
        '',
        notice.url,
        '',
        'You need no account for it. Anybody who has the link can use it.',
        '',
    ].join('\n');
}
