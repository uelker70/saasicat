// The subscriber's record shows what the subscriber still keeps once its
// tenants are gone, and why: its state, every claim that keeps the data by
// the invoice and the amount it names, and every reduction recorded of it by
// what it forgot.
//
// Mounted through a router against a stubbed registry, as an app mounts it.
// The days and amounts are written for the catalog's English, `en-US`.

import type { AdminSubscriberShrink } from '@saasicat/core';
import { afterEach, describe, expect, test } from 'vitest';

import { AdminError } from '../../src/client/admin-error.js';
import { mountRecord } from './support/subscriber-record.js';

const SERVING = { 'deletions.read': true };

const FORGOTTEN = {
    contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'] as const,
    paymentMethods: 1,
    paymentMethodSetups: 0,
    notices: 2,
    gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
};

const HELD: AdminSubscriberShrink = {
    status: {
        kind: 'held',
        claims: [
            { kind: 'invoice-owed', number: 'RE-2026-0012', owed: 119, currency: 'EUR' },
            { kind: 'payment-reversible', lastDay: '2027-05-03' },
        ],
    },
    records: [],
};

const SHRUNK: AdminSubscriberShrink = {
    status: { kind: 'shrunk', closedAt: '2027-05-04T02:17:00.000Z', forgotten: FORGOTTEN },
    records: [
        {
            startedAt: '2027-05-04T02:15:00.000Z',
            closedAt: '2027-05-04T02:17:00.000Z',
            outcome: 'shrunk',
            abandonedBecause: null,
            forgotten: FORGOTTEN,
            attempts: 0,
            lastFailure: null,
        },
    ],
};

/** Came back after a reduction that was abandoned for it. */
const LIVE_AGAIN: AdminSubscriberShrink = {
    status: { kind: 'live' },
    records: [
        {
            startedAt: '2027-05-04T02:15:00.000Z',
            closedAt: '2027-05-04T02:30:00.000Z',
            outcome: 'abandoned',
            abandonedBecause: 'tenant-linked',
            forgotten: { ...FORGOTTEN, contact: [], notices: 0 },
            attempts: 1,
            lastFailure: null,
        },
    ],
};

afterEach(() => {
    document.body.innerHTML = '';
});

async function mountShrink({
    shrink = async (): Promise<AdminSubscriberShrink> => HELD,
    capabilities = SERVING,
}: {
    shrink?: () => Promise<AdminSubscriberShrink>;
    capabilities?: Record<string, boolean>;
} = {}) {
    const asked: string[] = [];
    const mounted = await mountRecord({
        capabilities,
        subscribers: {
            deletions: async () => [],
            shrink: async (id: string) => {
                asked.push(id);
                return shrink();
            },
        },
    });
    const section = () => mounted.wrapper.find('.sa-subscriber-personal-data');
    const items = () =>
        section()
            .findAll('.sa-subscriber-personal-data__status li')
            .map((item) => item.text());
    return { ...mounted, asked, section, items };
}

// @requirement SC-ADM-021 — An operator finds everything about a subscriber in one record
// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the subscriber’s record shows what the subscriber still keeps', () => {
    test('a subscriber kept by its claims: the invoice with what it owes, and the last day of a payment’s period', async () => {
        const { asked, section, items } = await mountShrink();

        expect(asked).toEqual(['s-1']);
        expect(section().find('h2').text()).toBe('Personal data after the deletion');
        expect(section().find('.sa-pill').text()).toBe('Kept');
        expect(section().text()).toContain(
            'Address, invoice email and payment methods are kept while something is still open:',
        );
        expect(items()).toEqual([
            'Invoice RE-2026-0012 still owes €119.',
            'A payment can still be reversed; the last day of its period is 05/03/2027.',
        ]);
        expect(section().text()).toContain('No record yet.');
    });

    test('a subscriber that was reduced: when, what it lost, and the record of it', async () => {
        const { section, items } = await mountShrink({ shrink: async () => SHRUNK });

        expect(section().find('.sa-pill').text()).toBe('Forgotten');
        expect(items()).toEqual([
            'Contact fields: Street and number, Postal code, City, Invoice email',
            'Payment methods: 1',
            'Recipients of notices: 2',
            'Customers at the payment account stripe-main: 1',
        ]);
        const records = section().findAll('.sa-subscriber-personal-data__records > li');
        expect(records).toHaveLength(1);
        expect(records[0]?.text()).toContain('Begun on ');
        expect(records[0]?.text()).toContain('Forgotten:');
        expect(records[0]?.findAll('li')).toHaveLength(4);
    });

    test.each([
        ['nothing-held', 'Nothing kept', 'there is nothing to forget'],
        ['due', 'Due', 'The next run forgets'],
    ] as const)(
        'a subscriber whose state is %s says so in one sentence',
        async (kind, pill, said) => {
            const { section, items } = await mountShrink({
                shrink: async () => ({ status: { kind }, records: [] }),
            });

            expect(section().find('.sa-pill').text()).toBe(pill);
            expect(section().text()).toContain(said);
            expect(items()).toEqual([]);
        },
    );

    test('a reduction held by the installation’s mark says what holds it', async () => {
        const { section } = await mountShrink({
            shrink: async () => ({
                status: { kind: 'halted', halt: 'installation-unmarked' },
                records: [],
            }),
        });

        expect(section().find('.sa-pill').text()).toBe('Held');
        expect(section().text()).toContain('The database is not marked as this installation’s');
    });

    test('a reduction under way says since when, what is left at the gateway, and what failed last', async () => {
        const { section } = await mountShrink({
            shrink: async () => ({
                status: {
                    kind: 'running',
                    startedAt: '2027-05-04T02:15:00.000Z',
                    customersLeft: 1,
                    lastFailure: { code: 'api_connection_error', at: '2027-05-04T02:16:00.000Z' },
                },
                records: [
                    {
                        startedAt: '2027-05-04T02:15:00.000Z',
                        closedAt: null,
                        outcome: null,
                        abandonedBecause: null,
                        forgotten: null,
                        attempts: 1,
                        lastFailure: {
                            code: 'api_connection_error',
                            at: '2027-05-04T02:16:00.000Z',
                        },
                    },
                ],
            }),
        });

        expect(section().find('.sa-pill').text()).toBe('Under way');
        const text = section().text();
        expect(text).toContain('Forgetting began on ');
        expect(text).toContain('Customers at a gateway not yet confirmed deleted: 1.');
        expect(text).toContain(': api_connection_error. The next run tries again.');
        expect(text).toContain('not closed yet.');
    });

    test('a subscriber with a live tenant and no reduction recorded has no such section', async () => {
        const { asked, section } = await mountShrink({
            shrink: async () => ({ status: { kind: 'live' }, records: [] }),
        });

        expect(asked).toEqual(['s-1']);
        expect(section().exists()).toBe(false);
    });

    test('a subscriber that came back shows the reduction abandoned for it, and no state', async () => {
        const { section } = await mountShrink({ shrink: async () => LIVE_AGAIN });

        expect(section().exists()).toBe(true);
        expect(section().find('.sa-pill').exists()).toBe(false);
        const [record] = section().findAll('.sa-subscriber-personal-data__records > li');
        expect(record?.text()).toContain('a tenant was linked again');
        expect(record?.findAll('li').map((item) => item.text())).toEqual([
            'Payment methods: 1',
            'Customers at the payment account stripe-main: 1',
        ]);
    });

    test('where the platform does not serve the deletions, nothing is asked and no section is shown', async () => {
        const { asked, section } = await mountShrink({ capabilities: {} });

        expect(asked).toEqual([]);
        expect(section().exists()).toBe(false);
    });

    test('a read that fails says so in the section, and reads again on request', async () => {
        let failing = true;
        const { section, wrapper } = await mountShrink({
            shrink: async () => {
                if (failing) {
                    throw new AdminError({
                        status: 500,
                        code: 'INTERNAL',
                        url: '/api/v1/admin/subscribers/s-1/shrink',
                        method: 'GET',
                    });
                }
                return HELD;
            },
        });

        expect(section().text()).toContain('The state of the personal data could not be loaded.');
        expect(section().find('.sa-pill').exists()).toBe(false);

        failing = false;
        await section().find('button').trigger('click');
        for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));

        expect(wrapper.find('.sa-subscriber-personal-data .sa-pill').text()).toBe('Kept');
    });
});
