// Canonical row <-> record mapping for the reduction of a subscriber. Pure,
// and shared by both adapters for the reason `subscription-contract-mapping.ts`
// gives: the record is the proof of what was forgotten, so both read it back
// alike and refuse alike what nobody can read.

import { oneOf } from './closed-value.js';
import {
    SHRUNK_CONTACT_FIELDS,
    type GatewayCustomerToForget,
    type ShrunkContactField,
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

/** Where a payment method or a setup of one is kept at a gateway. */
export interface GatewayCustomerPlace {
    gatewayAccount: string;
    customerRef: string;
}

/** By account, then by customer, compared as strings are in JavaScript: code unit by code unit. */
function byPlace(a: GatewayCustomerPlace, b: GatewayCustomerPlace): number {
    if (a.gatewayAccount !== b.gatewayAccount) return a.gatewayAccount < b.gatewayAccount ? -1 : 1;
    if (a.customerRef === b.customerRef) return 0;
    return a.customerRef < b.customerRef ? -1 : 1;
}

/**
 * The gateway customers of a subscriber's payment methods and setups, each
 * once per account, with the references of its payment methods — what a
 * reduction sets out to forget. A setup alone names a customer with no
 * payment method. In the order of account and customer, so two reads of the
 * same rows name them alike.
 */
export function gatewayCustomersToForget(
    methods: readonly (GatewayCustomerPlace & { paymentMethodRef: string })[],
    setups: readonly GatewayCustomerPlace[],
): GatewayCustomerToForget[] {
    const customers: { place: GatewayCustomerPlace; refs: Set<string> }[] = [];
    const customerAt = (place: GatewayCustomerPlace) => {
        const known = customers.find((customer) => byPlace(customer.place, place) === 0);
        if (known) return known;
        const added = {
            place: { gatewayAccount: place.gatewayAccount, customerRef: place.customerRef },
            refs: new Set<string>(),
        };
        customers.push(added);
        return added;
    };
    for (const method of methods) customerAt(method).refs.add(method.paymentMethodRef);
    for (const setup of setups) customerAt(setup);
    return customers
        .sort((a, b) => byPlace(a.place, b.place))
        .map(({ place, refs }) => ({
            ...place,
            paymentMethodRefs: [...refs].sort(),
            forgottenAt: null,
        }));
}

/** The customers of a reduction the gateway confirmed gone. */
export function forgottenCustomersOf(
    customers: readonly GatewayCustomerToForget[],
): GatewayCustomerToForget[] {
    return customers.filter((customer) => customer.forgottenAt !== null);
}

/** The contact fields of `subscriber` that hold a value, which a reduction empties. */
export function contactHeldBy(
    subscriber: Readonly<Record<ShrunkContactField, string | null>>,
): ShrunkContactField[] {
    return SHRUNK_CONTACT_FIELDS.filter((field) => subscriber[field] !== null);
}

/**
 * What a reduction forgot as its `forgotten` column keeps it: the fields it
 * emptied, the rows it deleted and the notices as numbers, and the gateway
 * customers confirmed gone counted per account, in the order of the accounts.
 */
export function shrinkForgottenColumn(forgot: {
    contact: readonly ShrunkContactField[];
    paymentMethods: number;
    paymentMethodSetups: number;
    notices: number;
    customers: readonly GatewayCustomerToForget[];
}): SubscriberShrinkForgotten {
    const perAccount = new Map<string, number>();
    for (const { gatewayAccount } of forgottenCustomersOf(forgot.customers)) {
        perAccount.set(gatewayAccount, (perAccount.get(gatewayAccount) ?? 0) + 1);
    }
    return {
        contact: [...forgot.contact],
        paymentMethods: forgot.paymentMethods,
        paymentMethodSetups: forgot.paymentMethodSetups,
        notices: forgot.notices,
        gatewayCustomers: [...perAccount.entries()]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([gatewayAccount, count]) => ({ gatewayAccount, count })),
    };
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
