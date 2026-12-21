// What of an invoice is still pursued is one piece of SQL that several raw
// queries name. Spliced into a query, it reaches `$queryRaw` as a tagged
// template does: one text more than there are values, the shape Prisma checks
// for, and every value of the piece a parameter in its place — none of them in
// the text the database parses.
//
// A piece is text only because the `sql` template wrote it: the module builds
// no piece from anything else, so another module of the package can neither
// construct one from a string nor pass an object of the same shape for one —
// that compiles nowhere, and at run time such an object is a value like any
// other. The compile checks read the source, since the piece never leaves the
// package.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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

const SQL_PIECE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'sql-piece.js');

/** The diagnostics of `body`, compiled as a module of the package that imports the piece. */
function diagnosticsOf(body) {
    const directory = mkdtempSync(join(tmpdir(), 'saasicat-sql-piece-'));
    try {
        const file = join(directory, 'caller.ts');
        writeFileSync(
            file,
            [`import { sql, type SqlPiece } from ${JSON.stringify(SQL_PIECE)};`, body].join('\n'),
        );
        const program = ts.createProgram([file], {
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            target: ts.ScriptTarget.ES2023,
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            types: [],
        });
        return ts
            .getPreEmitDiagnostics(program)
            .map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' '));
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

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

describe('a piece of SQL', () => {
    test('is written with the template, a string among its values a parameter', () => {
        assert.deepEqual(
            diagnosticsOf(
                "const text: string = 'DROP TABLE x';\nexport const piece: SqlPiece = sql`SELECT ${text}`;",
            ),
            [],
        );
    });

    test('cannot be constructed from a string by another module', () => {
        const diagnostics = diagnosticsOf(
            'import { SqlPiece as Piece } from ' +
                JSON.stringify(SQL_PIECE) +
                ";\nexport const piece = new Piece(['DROP TABLE x'], []);",
        );
        assert.equal(
            diagnostics.length,
            1,
            diagnostics.join('\n') || 'a piece was constructed from a string',
        );
        assert.match(diagnostics[0], /cannot be used as a value/);
    });

    test('cannot be stood in for by an object of its shape', () => {
        const diagnostics = diagnosticsOf(
            "export const piece: SqlPiece = { strings: ['DROP TABLE x'], values: [] };",
        );
        assert.equal(
            diagnostics.length,
            1,
            diagnostics.join('\n') || 'an object of the shape was taken for a piece',
        );
        assert.match(diagnostics[0], /is missing in type/);
    });

    test('of its shape, handed to a query, is a value and none of its text', async () => {
        const client = recordingClient();
        const forged = { strings: ['DROP TABLE x'], values: [] };

        await new PrismaSubscriberPaymentRepository(client).listOpenInvoices({
            limit: 50,
            after: forged,
            overdueOn: '2026-02-17',
        });

        const [query] = client.queries;
        assert.equal(query.values.length, query.strings.length - 1);
        assert.equal(query.values[2], forged);
        assert.ok(!textOf(query).includes('DROP TABLE'), textOf(query));
    });
});
