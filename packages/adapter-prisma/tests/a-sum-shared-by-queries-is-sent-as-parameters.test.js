// What of an invoice is still pursued is one piece of SQL that several raw
// queries name. Spliced into a query, it reaches `$queryRaw` as a tagged
// template does: one text more than there are values, the shape Prisma checks
// for, and every value of the piece a parameter in its place — none of them in
// the text the database parses.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { REOPENING_SETTLEMENT_KINDS, RESTORING_WRITE_OFF_KINDS } from '@saasicat/core';
import {
    PrismaInvoiceCollectionRepository,
    PrismaSubscriberPaymentRepository,
} from '../dist/index.js';

/** A client that keeps what each raw query was handed, and answers none. */
function recordingClient() {
    const queries = [];
    const client = {
        queries,
        async $queryRaw(strings, ...values) {
            queries.push({ strings, values });
            return [];
        },
        async $transaction(work) {
            return work(client);
        },
    };
    return client;
}

/** The query's text, `?` where a value goes, as `$queryRaw` hands it to the database. */
const textOf = ({ strings }) => strings.join('?');

describe('a sum shared by several queries', () => {
    test('reaches the open invoices as a template, every value of it a parameter in its place', async () => {
        const client = recordingClient();

        await new PrismaSubscriberPaymentRepository(client).listOpenInvoices({
            limit: 50,
            after: 'invoice-0',
            overdueOn: '2026-02-17',
        });

        const [query] = client.queries;
        assert.ok(Array.isArray(query.strings.raw), 'not the shape of a tagged template');
        assert.deepEqual([...query.strings.raw], [...query.strings]);
        assert.equal(query.values.length, query.strings.length - 1);
        assert.deepEqual(query.values, [
            [...REOPENING_SETTLEMENT_KINDS],
            [...RESTORING_WRITE_OFF_KINDS],
            'invoice-0',
            '2026-02-17',
            '2026-02-17',
            51,
        ]);
        const text = textOf(query);
        assert.ok(text.includes('s."kind" = ANY(?) THEN -s."amount"'), text);
        assert.ok(text.includes('w."kind" = ANY(?) THEN -w."amount"'), text);
        assert.ok(text.includes('"subscription_invoice_write_offs" w'), text);
        assert.ok(!text.includes('TAKEN_BACK'), 'a value reached the text');
    });

    test('reaches the invoices due beside the values of the query that names it, in order', async () => {
        const client = recordingClient();

        await new PrismaInvoiceCollectionRepository(client).listDue('2026-02-15', {
            limit: 10,
            after: 'invoice-0',
        });

        const [query] = client.queries;
        assert.equal(query.values.length, query.strings.length - 1);
        assert.deepEqual(query.values.slice(0, 3), [
            'invoice-0',
            [...REOPENING_SETTLEMENT_KINDS],
            [...RESTORING_WRITE_OFF_KINDS],
        ]);
        assert.deepEqual(query.values.slice(3, 4), ['2026-02-15']);
        assert.equal(query.values.at(-1), 10);
    });
});
