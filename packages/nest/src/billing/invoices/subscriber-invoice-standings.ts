import {
    dayInZone,
    invoiceStandingsOf,
    type InvoiceStanding,
    type SubscriberCreditStanding,
    type SubscriberPaymentRepository,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type TransactionContext,
} from '@saasicat/core';

/** The invoices of one subscriber with where each stands, and its credits. */
export interface SubscriberInvoiceStandings {
    /** Every invoice of the subscriber's, the latest number first. */
    invoices: SubscriptionInvoiceRecord[];
    credits: SubscriberCreditStanding[];
    /** Each invoice of `invoices`, in their order, with its standing. */
    standings: { invoice: SubscriptionInvoiceRecord; standing: InvoiceStanding }[];
}

/**
 * Reads the invoices of one subscriber, their settlements and its credits, and
 * where each invoice stands at `now` in the installation's zone.
 *
 * One reading for the record an operator is shown and for the rule that keeps
 * a subscriber's contact data while an invoice still owes: read twice, the
 * record would one day show an invoice as paid that the rule still holds the
 * subscriber for. On `tx` where one is given, so a decision made in a
 * transaction sees what that transaction wrote.
 */
export async function subscriberInvoiceStandingsOf(
    ports: {
        invoices: Pick<SubscriptionInvoiceRepository, 'listBySubscriber'>;
        payments: Pick<SubscriberPaymentRepository, 'listSettlements' | 'listCredits'>;
    },
    subscriberId: string,
    clock: { now: Date; timeZone: string },
    tx?: TransactionContext,
): Promise<SubscriberInvoiceStandings> {
    const invoices = await ports.invoices.listBySubscriber(subscriberId, tx);
    const settlements = await ports.payments.listSettlements(
        invoices.map((invoice) => invoice.id),
        tx,
    );
    const credits = await ports.payments.listCredits(subscriberId, tx);
    const standings = invoiceStandingsOf(
        { invoices, settlements, credits },
        { today: dayInZone(clock.now, clock.timeZone), timeZone: clock.timeZone },
    );
    return { invoices, credits, standings };
}
