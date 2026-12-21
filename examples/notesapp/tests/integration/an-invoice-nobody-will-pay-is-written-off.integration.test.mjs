// A former customer of the notes app that never paid its last invoice, against
// PostgreSQL on the notes app's own schema: the unpaid invoice keeps the
// subscriber's invoice email, address and payment method; the operator writes
// it off with a reason, the invoice stays as it was issued, and the subscriber
// is reduced at the next run — keeping the entry and its reason as a record.
// Only a database shows that the shipped statements take the account's and
// the chain's turn, write the entry and leave it out of what is pursued on the
// schema an integrator pushes.
//
// The database is built as the notes app's entrypoint builds it: the schema
// pushed, then the platform's shipped constraints.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need

import 'reflect-metadata';
import { after, before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    PrismaInstallationMarkRepository,
    PrismaInvoiceCollectionRepository,
    PrismaSubscriberLedgerRepository,
    PrismaSubscriberPaymentRepository,
    PrismaSubscriberRepository,
    PrismaSubscriberShrinkRepository,
    PrismaSubscriptionInvoiceRepository,
    PrismaSubscriptionNoticeRepository,
    PrismaTransactionRunner,
} from '@saasicat/adapter-prisma';
import { SubscriberService } from '@saasicat/nest';
import {
    InstallationMarkService,
    InvoiceWriteOffService,
    SubscriberClaimsReadingService,
    SubscriberShrinkService,
} from '@saasicat/nest/billing';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const NOTESAPP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONSTRAINTS = join(
    dirname(require.resolve('@saasicat/spec/package.json')),
    'sql',
    'constraints.postgres.sql',
);

const databaseUrl = process.env.SAASICAT_TEST_DATABASE_URL;
if (!databaseUrl) {
    throw new Error(
        'SAASICAT_TEST_DATABASE_URL is required for this test — point it at a disposable ' +
            'PostgreSQL database. It drops the `public` schema.',
    );
}

/** Runs the notes app's Prisma CLI against the test database. */
function prismaCli(args) {
    execFileSync('pnpm', ['exec', 'prisma', ...args, '--schema', 'prisma/schema.prisma'], {
        cwd: NOTESAPP_ROOT,
        env: { ...process.env, DATABASE_URL: databaseUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
        stdio: 'pipe',
    });
}

const INSTALLATION = 'notes-prod';
const SETTINGS = { timeZone: 'Europe/Berlin' };
const GONE = 'tenant-gone';
const ISSUED = new Date('2026-10-01T09:00:00.000Z');
/** 10:00 in Berlin on 10 December, when the operator writes the invoice off. */
const WRITTEN_OFF_AT = new Date('2026-12-10T09:00:00.000Z');
const INVOICE_ID = 'invoice-unpaid';
const REASON = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';

/**
 * The subscriber of a tenant deleted since, with its contact data, the card it
 * was to pay by, and one invoice over 11.90 nothing was ever paid of.
 * Answers the subscriber's id.
 */
async function aFormerCustomerWhoNeverPaid(prisma) {
    const subscriber = await prisma.subscriber.create({
        data: {
            legalName: 'Ehemals GmbH',
            addressLine1: 'Hauptstraße 1',
            postalCode: '10115',
            city: 'Berlin',
            country: 'DE',
            invoiceEmail: 'billing@ehemals.example',
            tenants: { create: [{ tenantId: GONE, linkedAt: ISSUED, unlinkedAt: ISSUED }] },
        },
    });
    const owned = { subscriberId: subscriber.id, tenantId: GONE };
    await prisma.subscriberPaymentMethod.create({
        data: {
            subscriberId: subscriber.id,
            gatewayAccount: 'main',
            provider: 'dev',
            customerRef: 'cus_ehemals',
            paymentMethodRef: 'pm_ehemals',
            type: 'card',
            last4: '4242',
            confirmedAt: ISSUED,
        },
    });
    const contract = await prisma.subscriptionContract.create({
        data: {
            ...owned,
            subscriberSnapshot: { legalName: 'Ehemals GmbH' },
            cancellationNoticeDays: 14,
            agreedAt: ISSUED,
            effectiveFrom: ISSUED,
            priceSnapshot: { currency: 'EUR', totalNet: 10 },
        },
    });
    await prisma.subscriptionInvoice.create({
        data: {
            ...owned,
            id: INVOICE_ID,
            chainId: INVOICE_ID,
            number: 'RE-2026-00001',
            numberPrefix: 'RE',
            numberYear: 2026,
            numberSequence: 1,
            subscriptionId: `sub-${GONE}`,
            contractId: contract.id,
            issuedAt: ISSUED,
            issueDate: ISSUED,
            dueDate: ISSUED,
            servicePeriodFrom: ISSUED,
            servicePeriodUntil: ISSUED,
            currency: 'EUR',
            issuerParty: { legalName: 'Notes Ltd' },
            subscriberParty: { legalName: 'Ehemals GmbH', customerNumber: 'K-10001' },
            taxTreatment: {
                kind: 'standard',
                rate: 19,
                note: null,
                adapter: { name: 'test', version: '1' },
            },
            taxes: [{ rate: 19, net: 10, tax: 1.9 }],
            totalNet: '10.00',
            totalTax: '1.90',
            totalGross: '11.90',
        },
    });
    return subscriber.id;
}

describe('an invoice of a former notes app customer written off on PostgreSQL', () => {
    let prisma;
    let subscriberId;
    const asked = [];

    /** The write-off and the reduction over the notes app's own tables. */
    function services() {
        const shrinks = new PrismaSubscriberShrinkRepository(prisma);
        const subscribers = new PrismaSubscriberRepository(prisma);
        const invoices = new PrismaSubscriptionInvoiceRepository(prisma);
        const ledger = new PrismaSubscriberLedgerRepository(prisma);
        const payments = new PrismaSubscriberPaymentRepository(prisma);
        const transactions = new PrismaTransactionRunner(prisma);
        const claims = new SubscriberClaimsReadingService(
            subscribers,
            shrinks,
            ledger,
            invoices,
            payments,
            SETTINGS,
        );
        const writeOff = new InvoiceWriteOffService(
            invoices,
            ledger,
            new SubscriberService(subscribers, SETTINGS),
            payments,
            new PrismaInvoiceCollectionRepository(prisma),
            SETTINGS,
            transactions,
        );
        writeOff.onModuleInit();
        const gateways = {
            account: (name) =>
                name === 'main'
                    ? {
                          name,
                          provider: 'dev',
                          gateway: { forgetCustomer: async (input) => void asked.push(input) },
                      }
                    : null,
        };
        const run = new SubscriberShrinkService(
            shrinks,
            claims,
            subscribers,
            transactions,
            new PrismaSubscriptionNoticeRepository(prisma),
            new InstallationMarkService(
                new PrismaInstallationMarkRepository(prisma),
                INSTALLATION,
                null,
            ),
            SETTINGS,
            gateways,
        );
        run.logger = { log() {}, warn() {}, error() {} };
        return { claims, payments, writeOff, run };
    }

    /** Sets the clock to `now` and runs the reduction there. */
    function runAt(now) {
        mock.timers.setTime(now.getTime());
        return services().run.shrinkDue(now);
    }

    before(async () => {
        prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
        await prisma.$executeRaw`DROP SCHEMA IF EXISTS public CASCADE`;
        await prisma.$executeRaw`CREATE SCHEMA public`;
        prismaCli(['db', 'push', '--skip-generate']);
        prismaCli(['db', 'execute', '--file', CONSTRAINTS]);
        subscriberId = await aFormerCustomerWhoNeverPaid(prisma);
        await new PrismaInstallationMarkRepository(prisma).markIfUnmarked({
            identifier: INSTALLATION,
            markedAt: ISSUED,
            markedBy: 'cli:ops',
        });
        mock.timers.enable({ apis: ['Date'], now: ISSUED });
    });

    after(async () => {
        mock.timers.reset();
        await prisma.$disconnect();
    });

    test('keeps the subscriber while the invoice is owed', async () => {
        assert.deepEqual(await runAt(WRITTEN_OFF_AT), {
            shrunk: 0,
            held: 1,
            halted: 0,
            failed: 0,
            abandoned: 0,
        });

        const read = await services().claims.read(subscriberId, WRITTEN_OFF_AT);
        assert.deepEqual(
            read.claims.map(({ kind, owed }) => [kind, owed]),
            [['invoice-owed', 11.9]],
        );
        assert.deepEqual(asked, []);
    });

    test('is written off with its reason on the installation’s day, and the invoice stays as it was issued', async () => {
        const { writeOff, payments } = services();

        const written = await writeOff.writeOff(
            INVOICE_ID,
            { reason: REASON, shownOwed: 11.9 },
            'operator:anna',
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(
            [written.invoice.number, written.entry.amount, written.entry.day, written.entry.reason],
            ['RE-2026-00001', 11.9, '2026-12-10', REASON],
        );
        const invoice = await prisma.subscriptionInvoice.findUniqueOrThrow({
            where: { id: INVOICE_ID },
        });
        assert.equal(invoice.totalGross.toString(), '11.9');
        assert.deepEqual((await payments.listOpenInvoices({ limit: 10 })).invoices, []);
    });

    test('is refused a second time, as an invoice that owes nothing', async () => {
        await assert.rejects(
            () =>
                services().writeOff.writeOff(
                    INVOICE_ID,
                    { reason: REASON, shownOwed: 11.9 },
                    'operator:anna',
                    WRITTEN_OFF_AT,
                ),
            (error) => error.getResponse().code === 'SUBSCRIPTION_INVOICE_OWES_NOTHING',
        );
        assert.equal(await prisma.subscriptionInvoiceWriteOff.count(), 1);
    });

    test('lets the next run reduce the subscriber, which keeps the entry and its reason', async () => {
        const later = new Date(WRITTEN_OFF_AT.getTime() + 15 * 60_000);

        assert.deepEqual(await runAt(later), {
            shrunk: 1,
            held: 0,
            halted: 0,
            failed: 0,
            abandoned: 0,
        });

        assert.deepEqual(asked, [
            { customerRef: 'cus_ehemals', paymentMethodRefs: ['pm_ehemals'] },
        ]);
        const kept = await prisma.subscriber.findUniqueOrThrow({ where: { id: subscriberId } });
        assert.deepEqual([kept.invoiceEmail, kept.addressLine1], [null, null]);
        const entries = await prisma.subscriptionInvoiceWriteOff.findMany();
        assert.deepEqual(
            entries.map(({ invoiceId, kind, reason, recordedBy }) => [
                invoiceId,
                kind,
                reason,
                recordedBy,
            ]),
            [[INVOICE_ID, 'WRITE_OFF', REASON, 'operator:anna']],
        );
    });
});
