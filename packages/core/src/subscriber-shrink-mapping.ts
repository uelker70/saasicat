// Canonical row <-> record mapping for the reduction of a subscriber. Pure,
// and shared by both adapters for the reason `subscription-contract-mapping.ts`
// gives: the record is the proof of what was forgotten, so both read it back
// alike and refuse alike what nobody can read.

import { oneOf } from './closed-value.js';
import {
    SHRUNK_CONTACT_FIELDS,
    type GatewayCustomerToForget,
    type SubscriberShrinkAbandonedBecause,
    type SubscriberShrinkForgotten,
    type SubscriberShrinkOutcome,
    type SubscriberShrinkRecord,
} from './subscriber-shrink.types.js';

const TABLE = 'subscriber_shrinks';

const OUTCOMES: readonly SubscriberShrinkOutcome[] = ['shrunk', 'abandoned'];
const REASONS_TO_ABANDON: readonly SubscriberShrinkAbandonedBecause[] = [
    'tenant-linked',
    'claim-arose',
];

/**
 * A `subscriber_shrinks` row as either adapter reads it back: the JSON columns
 * hold whatever was written to them.
 */
export interface CanonicalSubscriberShrinkRow {
    id: string;
    subscriberId: string;
    startedAt: Date;
    claimedAt: Date | null;
    closedAt: Date | null;
    outcome: string | null;
    abandonedBecause: string | null;
    customers: unknown;
    forgotten: unknown;
    attempts: number;
    lastFailureCode: string | null;
    lastFailureAt: Date | null;
}

/** A gateway customer in the `customers` column: the moment as ISO text, which JSON keeps. */
export interface GatewayCustomerColumn {
    gatewayAccount: string;
    customerRef: string;
    paymentMethodRefs: string[];
    forgottenAt: string | null;
}

/** `customers` as the `customers` column keeps them. */
export function gatewayCustomersColumn(
    customers: readonly GatewayCustomerToForget[],
): GatewayCustomerColumn[] {
    return customers.map((customer) => ({
        gatewayAccount: customer.gatewayAccount,
        customerRef: customer.customerRef,
        paymentMethodRefs: [...customer.paymentMethodRefs],
        forgottenAt: customer.forgottenAt?.toISOString() ?? null,
    }));
}

/**
 * `customers` with the one at `gatewayAccount` under `customerRef` forgotten
 * at `at`, or `null` where that changes nothing: the reduction names no such
 * customer, or it was forgotten before — the first moment stands.
 */
export function withCustomerForgotten(
    customers: readonly GatewayCustomerToForget[],
    gatewayAccount: string,
    customerRef: string,
    at: Date,
): GatewayCustomerToForget[] | null {
    const named = (customer: GatewayCustomerToForget): boolean =>
        customer.gatewayAccount === gatewayAccount && customer.customerRef === customerRef;
    if (!customers.some((customer) => named(customer) && customer.forgottenAt === null)) {
        return null;
    }
    return customers.map((customer) =>
        named(customer) ? { ...customer, forgottenAt: at } : customer,
    );
}

/**
 * Reads a row back as a record, naming each column rather than spreading the
 * row. A value the platform does not write stops at the read and names its
 * row.
 */
export function toSubscriberShrinkRecord(
    row: CanonicalSubscriberShrinkRow,
): SubscriberShrinkRecord {
    const where = (column: string) => ({ table: TABLE, column, id: row.id });
    if ((row.lastFailureCode === null) !== (row.lastFailureAt === null)) {
        throw new Error(
            `${TABLE} row '${row.id}' holds a last failure that is not a code with its moment.`,
        );
    }
    return {
        id: row.id,
        subscriberId: row.subscriberId,
        startedAt: row.startedAt,
        closedAt: row.closedAt,
        outcome: row.outcome === null ? null : oneOf(OUTCOMES, row.outcome, where('outcome')),
        abandonedBecause:
            row.abandonedBecause === null
                ? null
                : oneOf(REASONS_TO_ABANDON, row.abandonedBecause, where('abandonedBecause')),
        customers: customersOf(row.customers, row.id),
        forgotten: forgottenOf(row.forgotten, row.id),
        attempts: row.attempts,
        claimedAt: row.claimedAt,
        lastFailure:
            row.lastFailureCode !== null && row.lastFailureAt !== null
                ? { code: row.lastFailureCode, at: row.lastFailureAt }
                : null,
    };
}

/** A member of `value`, unread; undefined where `value` lacks it. */
function memberOf(value: object, key: string): unknown {
    return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function isObject(value: unknown): value is object {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

/** The gateway customers of an open reduction; anything but a list of them is refused. */
function customersOf(value: unknown, id: string): GatewayCustomerToForget[] {
    const refused = () =>
        new Error(
            `${TABLE} row '${id}' holds customers that are not a list of a gateway account, a ` +
                'customer reference, its payment method references and the moment it was forgotten.',
        );
    if (!Array.isArray(value)) throw refused();
    return value.map((entry: unknown): GatewayCustomerToForget => {
        if (!isObject(entry)) throw refused();
        const gatewayAccount = memberOf(entry, 'gatewayAccount');
        const customerRef = memberOf(entry, 'customerRef');
        const refs: unknown = memberOf(entry, 'paymentMethodRefs');
        const forgottenAt = memberOf(entry, 'forgottenAt');
        const moment = typeof forgottenAt === 'string' ? new Date(forgottenAt) : null;
        if (
            !isText(gatewayAccount) ||
            !isText(customerRef) ||
            !Array.isArray(refs) ||
            !refs.every(isText) ||
            (forgottenAt !== null && (moment === null || Number.isNaN(moment.getTime())))
        ) {
            throw refused();
        }
        return { gatewayAccount, customerRef, paymentMethodRefs: refs, forgottenAt: moment };
    });
}

/** What a reduction forgot, or null where it forgot nothing yet; anything else is refused. */
function forgottenOf(value: unknown, id: string): SubscriberShrinkForgotten | null {
    if (value === null || value === undefined) return null;
    const refused = () =>
        new Error(
            `${TABLE} row '${id}' holds forgotten that is not the contact fields, a count of ` +
                'payment methods, of their setups and of notices, and a count of gateway ' +
                'customers per account.',
        );
    if (!isObject(value)) throw refused();
    const contact: unknown = memberOf(value, 'contact');
    const paymentMethods = memberOf(value, 'paymentMethods');
    const paymentMethodSetups = memberOf(value, 'paymentMethodSetups');
    const notices = memberOf(value, 'notices');
    const gatewayCustomers: unknown = memberOf(value, 'gatewayCustomers');
    if (
        !Array.isArray(contact) ||
        !contact.every(isText) ||
        !isCount(paymentMethods) ||
        !isCount(paymentMethodSetups) ||
        !isCount(notices) ||
        !Array.isArray(gatewayCustomers)
    ) {
        throw refused();
    }
    return {
        contact: contact.map((field) =>
            oneOf(SHRUNK_CONTACT_FIELDS, field, { table: TABLE, column: 'forgotten', id }),
        ),
        paymentMethods,
        paymentMethodSetups,
        notices,
        gatewayCustomers: gatewayCustomers.map((entry: unknown) => {
            if (!isObject(entry)) throw refused();
            const gatewayAccount = memberOf(entry, 'gatewayAccount');
            const count = memberOf(entry, 'count');
            if (!isText(gatewayAccount) || !isCount(count)) throw refused();
            return { gatewayAccount, count };
        }),
    };
}
