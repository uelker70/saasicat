// A former customer of the notes app, its tenant deleted, pays the invoice it
// left open: the operator sends the link from the administration, the customer
// follows it out of the message, pays on the page of the development gateway,
// and is told that the invoice is paid when it follows the link again.
//
// Over HTTP, through the application as it is served: the operator's route
// behind the demo's guard, the link's route and the gateway's webhook in front
// of it, with the raw body the signature is checked against.
//
// The database is the notes app's own, built and seeded as its entrypoint does
// (`helpers/the-notes-apps-database.mjs`), and the application is served on it
// (`helpers/the-notes-apps-platform.mjs`).
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open

import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { aFormerCustomerWhoNeverPaid } from './helpers/a-former-customer.mjs';
import { buildAndSeed, databaseUrl } from './helpers/the-notes-apps-database.mjs';
import { serveTheNotesApp } from './helpers/the-notes-apps-platform.mjs';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const DAY_MS = 24 * 60 * 60 * 1000;
const ISSUED = new Date(Date.now() - 90 * DAY_MS);
const INVOICE = 'invoice-left-open';
/** `payments.invoicePaymentLink` of `config/saas.yaml`. */
const LINK_URL = 'http://localhost:8080/api/v1/public/payment-links/';
const RETURN_URL = 'http://localhost:8080/payment-return';
const AS_THE_OPERATOR = { 'x-demo-tenant': 'admin', 'x-demo-role': 'SUPER_ADMIN' };

describe('a former customer of the notes app pays through a mailed link, on PostgreSQL', () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    let app;
    let outbox;
    let subscriberId;

    before(async () => {
        await buildAndSeed(prisma);
        outbox = await mkdtemp(join(tmpdir(), 'notesapp-outbox-'));
        app = await serveTheNotesApp({ NOTESAPP_OUTBOX: outbox });
        subscriberId = await aFormerCustomerWhoNeverPaid(prisma, {
            tenantId: 'tenant-gone',
            invoice: { id: INVOICE, sequence: 1 },
            issued: ISSUED,
        });
    });

    after(async () => {
        await app?.close();
        await prisma.$disconnect();
        if (outbox) await rm(outbox, { recursive: true });
    });

    const request = (path, init) =>
        fetch(`${app.origin}/api/v1/${path}`, { redirect: 'manual', ...init });

    /** The invoice as the subscriber's record in the administration shows it. */
    async function asTheRecordShowsIt() {
        const answer = await request(`admin/subscribers/${subscriberId}/payments`, {
            headers: AS_THE_OPERATOR,
        });
        assert.equal(answer.status, 200);
        const { invoices } = await answer.json();
        return invoices.find((invoice) => invoice.id === INVOICE);
    }

    /** Where following the mailed `address` leads, on the port this test serves. */
    async function followed(address) {
        const answer = await fetch(`${app.origin}${new URL(address).pathname}`, {
            redirect: 'manual',
        });
        assert.equal(answer.status, 303);
        return new URL(answer.headers.get('location'));
    }

    const payOn = (pageRef) => request(`demo/payment-pages/${pageRef}/pay`, { method: 'POST' });

    // @requirement SC-ADM-062 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return
    // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
    test('is sent the link, pays on the page it leads to, and reads afterwards that it is paid', async () => {
        const sent = await request(`admin/invoices/${INVOICE}/payment-link`, {
            method: 'POST',
            headers: AS_THE_OPERATOR,
        });
        const answered = await sent.text();
        assert.equal(sent.status, 201, answered);
        const link = JSON.parse(answered);
        assert.equal(link.delivered, true);

        const message = await readFile(join(outbox, `${link.id}.txt`), 'utf8');
        const address = message.split('\n').find((line) => line.startsWith(LINK_URL));
        assert.ok(address, message);
        const token = address.slice(LINK_URL.length);

        const page = await followed(address);
        assert.equal(`${page.origin}${page.pathname}`, RETURN_URL);
        assert.equal(page.searchParams.get('state'), 'cancelled');
        const pageRef = page.searchParams.get('dev_page');
        assert.equal((await asTheRecordShowsIt()).owed, 11.9);

        assert.equal((await payOn(pageRef)).status, 204);
        // The button pressed twice reports the one payment twice.
        assert.equal((await payOn(pageRef)).status, 204);

        const paid = await asTheRecordShowsIt();
        assert.equal(paid.owed, 0);
        assert.equal(paid.payment.kind, 'paid');
        assert.deepEqual(
            paid.paymentPages.map(({ status, amount }) => [status, amount]),
            [['PAID', 11.9]],
        );
        assert.equal(await prisma.subscriberPayment.count({ where: { subscriberId } }), 1);

        const again = await followed(address);
        assert.equal(again.href, `${RETURN_URL}?state=paid`);

        assert.ok(app.logged.some((line) => line.includes(link.id)));
        for (const line of [...app.logged, answered]) assert.ok(!line.includes(token), line);
    });

    test('cannot pay on a page the gateway does not hold', async () => {
        assert.equal((await payOn('dev_page_of-another-process')).status, 404);
    });
});
