// What a subscriber still keeps once its tenants are gone, worded for its
// record. The platform decides where the reduction stands
// (`subscriberShrinkStatusOf` in core); this only words it: every claim that
// keeps the data by what the subscriber's documents name, and every reduction
// by what it forgot.
//
// Framework-free, so it is tested without a browser.

import type {
    AdminSubscriberClaim,
    AdminSubscriberShrinkRecord,
    AdminSubscriberShrinkStatus,
    CalendarDay,
    SubscriberShrinkForgotten,
} from '@saasicat/core';

import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';

/** The words of what a subscriber still keeps, from `subscribers.record.personalData`. */
export type SubscriberShrinkMessages = SaMessages['subscribers']['record']['personalData'];

/** The names of a subscriber's contact fields, as its master data names them. */
export type SubscriberFieldLabels = Pick<
    SaMessages['subscribers']['subscriber'],
    'invoiceEmail'
> & {
    field: Pick<
        SaMessages['subscribers']['subscriber']['field'],
        'addressLine1' | 'addressLine2' | 'postalCode' | 'city'
    >;
};

/** How the page writes a day, a moment, a number of things and an amount of money. */
export interface SubscriberShrinkWriters {
    day: (day: CalendarDay) => string;
    /** A moment, ISO 8601. */
    moment: (iso: string) => string;
    count: (value: number) => string;
    money: (amount: number, currency: string) => string;
}

/** Where a subscriber's reduction stands, in words. */
export interface SubscriberShrinkWording {
    /** The state, for its pill. */
    label: string;
    /** What the state says. */
    lines: string[];
    /** What the lines list: every claim that keeps the data, or what was forgotten. */
    items: string[];
}

/** One reduction of the subscriber, in words. */
export interface SubscriberShrinkRecordRow {
    /** When it began and how it ended. */
    line: string;
    /** What it forgot; empty while it is under way. */
    forgot: string[];
}

function claimLine(
    claim: AdminSubscriberClaim,
    messages: SubscriberShrinkMessages,
    writers: SubscriberShrinkWriters,
): string {
    const template = messages.claim[claim.kind];
    switch (claim.kind) {
        case 'charge-to-invoice':
            return formatMessage(template, { day: writers.day(claim.bookedOn) });
        case 'invoice-owed':
            return formatMessage(template, {
                number: claim.number,
                amount: writers.money(claim.owed, claim.currency),
            });
        case 'invoice-to-refund':
            return formatMessage(template, { number: claim.number });
        case 'credit-to-refund':
            return formatMessage(template, { amount: writers.money(claim.open, claim.currency) });
        case 'refund-pending':
            return formatMessage(template, {
                amount: writers.money(claim.amount, claim.currency),
            });
        case 'payment-reversible':
            return formatMessage(template, { day: writers.day(claim.lastDay) });
    }
}

/** What a reduction forgot, one line for each kind of thing it forgot any of. */
function forgotLines(
    forgotten: SubscriberShrinkForgotten,
    messages: SubscriberShrinkMessages,
    labels: SubscriberFieldLabels,
    writers: SubscriberShrinkWriters,
): string[] {
    const counted = (template: string, count: number) =>
        count > 0 ? [formatMessage(template, { count: writers.count(count) })] : [];
    const fields = forgotten.contact.map((field) =>
        field === 'invoiceEmail' ? labels.invoiceEmail : labels.field[field],
    );
    const lines = [
        ...(fields.length > 0
            ? [formatMessage(messages.forgot.contact, { fields: fields.join(', ') })]
            : []),
        ...counted(messages.forgot.paymentMethods, forgotten.paymentMethods),
        ...counted(messages.forgot.paymentMethodSetups, forgotten.paymentMethodSetups),
        ...counted(messages.forgot.notices, forgotten.notices),
        ...forgotten.gatewayCustomers
            .filter((customers) => customers.count > 0)
            .map((customers) =>
                formatMessage(messages.forgot.gatewayCustomers, {
                    account: customers.gatewayAccount,
                    count: writers.count(customers.count),
                }),
            ),
    ];
    return lines.length > 0 ? lines : [messages.forgot.nothing];
}

/**
 * Where the reduction stands, in words; `null` for a subscriber with a live
 * tenant, of which there is nothing to say here.
 */
export function subscriberShrinkWording(
    status: AdminSubscriberShrinkStatus,
    messages: SubscriberShrinkMessages,
    labels: SubscriberFieldLabels,
    writers: SubscriberShrinkWriters,
): SubscriberShrinkWording | null {
    if (status.kind === 'live') return null;
    const label = messages.state[status.kind];
    switch (status.kind) {
        case 'nothing-held':
            return { label, lines: [messages.nothingHeld], items: [] };
        case 'held':
            return {
                label,
                lines: [messages.held],
                items: status.claims.map((claim) => claimLine(claim, messages, writers)),
            };
        case 'due':
            return { label, lines: [messages.due], items: [] };
        case 'halted':
            return { label, lines: [messages.halt[status.halt]], items: [] };
        case 'running':
            return {
                label,
                lines: [
                    formatMessage(messages.running, { moment: writers.moment(status.startedAt) }),
                    ...(status.customersLeft > 0
                        ? [
                              formatMessage(messages.customersLeft, {
                                  count: writers.count(status.customersLeft),
                              }),
                          ]
                        : []),
                    ...(status.lastFailure
                        ? [
                              formatMessage(messages.lastFailure, {
                                  moment: writers.moment(status.lastFailure.at),
                                  code: status.lastFailure.code,
                              }),
                          ]
                        : []),
                ],
                items: [],
            };
        case 'shrunk':
            return {
                label,
                lines: [
                    formatMessage(messages.shrunk, { moment: writers.moment(status.closedAt) }),
                ],
                items: forgotLines(status.forgotten, messages, labels, writers),
            };
    }
}

/** Every reduction of the subscriber in words, in the order given. */
export function subscriberShrinkRecordRows(
    records: readonly AdminSubscriberShrinkRecord[],
    messages: SubscriberShrinkMessages,
    labels: SubscriberFieldLabels,
    writers: SubscriberShrinkWriters,
): SubscriberShrinkRecordRow[] {
    return records.map((record) => {
        const begun = writers.moment(record.startedAt);
        if (record.closedAt === null || record.forgotten === null) {
            return { line: formatMessage(messages.recordUnderWay, { begun }), forgot: [] };
        }
        const closed = writers.moment(record.closedAt);
        const forgot = forgotLines(record.forgotten, messages, labels, writers);
        if (record.outcome === 'abandoned' && record.abandonedBecause) {
            const because = messages.because[record.abandonedBecause];
            return {
                line: formatMessage(messages.recordAbandoned, { begun, closed, because }),
                forgot,
            };
        }
        return { line: formatMessage(messages.recordShrunk, { begun, closed }), forgot };
    });
}
