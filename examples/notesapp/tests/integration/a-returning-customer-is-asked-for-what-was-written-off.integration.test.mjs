// A former customer of the notes app comes back after its unpaid invoice was
// written off, and the operator joins its new subscriber into the one it had,
// through the platform as the notes app composes it, against PostgreSQL. Joined
// as it stands, the invoice is owed again and collected with the card the
// customer brought; kept written off with a reason, it asks nothing of the
// customer, whose own list says only that there is nothing to pay.
//
// Only the composed platform on the notes app's own database shows both: the
// join that runs beside the guard the shipped migration sets, and the
// collection that finds what it took back.
//
// The database is the notes app's own, built and seeded as its entrypoint does
// (`helpers/the-notes-apps-database.mjs`), and the platform is started on it
// (`helpers/the-notes-apps-platform.mjs`).
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema. Run after `pnpm --filter notesapp-example build`.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off

import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { aFormerCustomerWhoNeverPaid } from './helpers/a-former-customer.mjs';
import { buildAndSeed, databaseUrl } from './helpers/the-notes-apps-database.mjs';
import { startThePlatform } from './helpers/the-notes-apps-platform.mjs';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const DAY_MS = 24 * 60 * 60 * 1000;
const ISSUED = new Date(Date.now() - 90 * DAY_MS);
const WRITTEN_OFF_AT = new Date(Date.now() - 30 * DAY_MS);
const CAME_BACK = new Date(Date.now() - DAY_MS);
const OPERATOR = 'operator:anna';
const WRITTEN_OFF_FOR = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';
const KEPT_FOR = 'Discharge granted, AG Köln, 12 IN 345/27.';

describe('a customer of the notes app comes back after its invoice was written off, on PostgreSQL', () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    let app;
    let platform;

    before(async () => {
        await buildAndSeed(prisma);
        app = await startThePlatform();
        const billing = require('@saasicat/nest/billing');
        const { SubscriberJoinService } = require('@saasicat/nest/subscriber');
        platform = {
            writeOffs: app.get(billing.InvoiceWriteOffService),
            joins: app.get(SubscriberJoinService),
            collections: app.get(billing.InvoiceCollectionService),
            tenantInvoices: app.get(billing.TenantInvoiceService),
        };
    });

    after(async () => {
        await app?.close();
        await prisma.$disconnect();
    });

    /**
     * The `sequence`-th former customer, its invoice mailed, never paid and
     * written off since, and the subscriber it signed up again as, with a live
     * tenant and a card.
     */
    async function aCustomerWhoCameBack(sequence) {
        const invoiceId = `invoice-${sequence}`;
        const into = await aFormerCustomerWhoNeverPaid(prisma, {
            tenantId: `tenant-gone-${sequence}`,
            invoice: { id: invoiceId, sequence },
            issued: ISSUED,
        });
        await prisma.subscriptionInvoiceDocument.create({
            data: {
                invoiceId,
                checksum: 'a'.repeat(64),
                mediaType: 'application/pdf',
                fileName: `${invoiceId}.pdf`,
                size: 1,
                renderedAt: ISSUED,
                archivedAt: ISSUED,
                deliveredAt: ISSUED,
                deliveredTo: 'billing@ehemals.example',
            },
        });
        await platform.writeOffs.writeOff(
            invoiceId,
            { reason: WRITTEN_OFF_FOR, shownOwed: 11.9 },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        const tenantId = `tenant-back-${sequence}`;
        const from = await prisma.subscriber.create({
            data: {
                legalName: 'Ehemals GmbH',
                tenants: { create: [{ tenantId, linkedAt: CAME_BACK }] },
            },
        });
        const card = await prisma.subscriberPaymentMethod.create({
            data: {
                subscriberId: from.id,
                gatewayAccount: 'dev',
                provider: 'dev',
                customerRef: `cus_back_${sequence}`,
                paymentMethodRef: `pm_back_${sequence}`,
                type: 'card',
                last4: '4242',
                confirmedAt: CAME_BACK,
            },
        });
        return { invoiceId, into, from: from.id, tenantId, cardId: card.id };
    }

    /** Joins the customer's new subscriber into the earlier one, as the preview shown to the operator says. */
    async function joined({ from, into }, keepWrittenOff) {
        const shown = await platform.joins.preview(from, into);
        assert.deepEqual(
            shown.state.writtenOff.map(({ amount, stillOwed }) => [amount, stillOwed]),
            [[11.9, 0]],
        );
        return platform.joins.join(
            from,
            into,
            {
                kind: 'same-entity',
                reason: 'The same company under its new number',
                previewDigest: shown.digest,
                keepWrittenOff,
            },
            OPERATOR,
        );
    }

    /** What the customer's own invoice list says of the payment of `invoiceId`. */
    async function toldToTheCustomer({ tenantId, invoiceId }) {
        const { invoices } = await platform.tenantInvoices.page(tenantId);
        return invoices.find(({ id }) => id === invoiceId)?.payment;
    }

    /** The collections asked for `invoiceId`: how each ended, for how much and with which payment method. */
    const collectionsOf = async (invoiceId) =>
        (await prisma.subscriptionInvoiceCollection.findMany({ where: { invoiceId } })).map(
            ({ status, amount, paymentMethodId }) => [status, Number(amount), paymentMethodId],
        );

    const entriesOf = async (invoiceId) =>
        (
            await prisma.subscriptionInvoiceWriteOff.findMany({
                where: { invoiceId },
                orderBy: { recordedAt: 'asc' },
            })
        ).map(({ kind, amount, occasion, joinId }) => [kind, Number(amount), occasion, joinId]);

    test('joined as it stands, the invoice is owed again and collected with the card it brought', async () => {
        const customer = await aCustomerWhoCameBack(1);

        const { join } = await joined(customer);

        assert.deepEqual(await entriesOf(customer.invoiceId), [
            ['WRITE_OFF', 11.9, null, null],
            ['TAKEN_BACK', 11.9, 'JOINED', join.id],
        ]);
        assert.deepEqual(await toldToTheCustomer(customer), {
            kind: 'open',
            owed: 11.9,
            overdue: true,
        });

        await platform.collections.collectDue(new Date());

        assert.deepEqual(await collectionsOf(customer.invoiceId), [
            ['SUCCEEDED', 11.9, customer.cardId],
        ]);
        assert.equal((await toldToTheCustomer(customer)).kind, 'paid');
    });

    test('joined with the invoice kept written off, nothing is asked of it, and it is not told why', async () => {
        const customer = await aCustomerWhoCameBack(2);

        const { join } = await joined(customer, [
            { invoiceId: customer.invoiceId, reason: KEPT_FOR },
        ]);

        const recorded = await prisma.subscriberJoin.findUniqueOrThrow({ where: { id: join.id } });
        assert.deepEqual(recorded.keptWriteOffs, [
            { invoiceId: customer.invoiceId, reason: KEPT_FOR },
        ]);
        await platform.collections.collectDue(new Date());

        assert.deepEqual(await entriesOf(customer.invoiceId), [['WRITE_OFF', 11.9, null, null]]);
        assert.deepEqual(await collectionsOf(customer.invoiceId), []);
        assert.deepEqual(await toldToTheCustomer(customer), { kind: 'nothing-to-pay' });
    });
});
