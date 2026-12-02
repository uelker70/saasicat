// A former customer of the notes app against PostgreSQL, on the notes app's
// own schema: its tenant is gone, and its subscriber keeps its invoice email,
// its address and its payment method while a payment can still be reversed —
// then loses them, the customer at the gateway first, and keeps its commercial
// record. Only a database shows that the shipped statements find the
// subscriber, hold it and forget exactly this on the schema an integrator
// pushes.
//
// The database is built as the notes app's entrypoint builds it: the schema
// pushed, then the platform's shipped constraints.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops the `public` schema.

// @requirement SC-COMP-014 — The example application is kept in step with the platform
// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need

import 'reflect-metadata';
import { after, before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    PrismaInstallationMarkRepository,
    PrismaSubscriberLedgerRepository,
    PrismaSubscriberPaymentRepository,
    PrismaSubscriberRepository,
    PrismaSubscriberShrinkRepository,
    PrismaSubscriptionInvoiceRepository,
    PrismaSubscriptionNoticeRepository,
    PrismaTransactionRunner,
} from '@saasicat/adapter-prisma';
import {
    InstallationMarkService,
    SubscriberClaimsReadingService,
    SubscriberShrinkReadingService,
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
const PAID = new Date('2026-10-01T09:00:00.000Z');
/** Midnight in Berlin after the last day the card payment can be reversed. */
const PERIOD_ENDS = new Date('2027-01-29T23:00:00.000Z');

/**
 * The subscriber of a tenant deleted since, with its contact data, the card it
 * paid by, one invoice and the payment that settled it, and a notice its
 * tenant was sent. Answers the subscriber's id.
 */
async function aFormerCustomer(prisma) {
    const subscriber = await prisma.subscriber.create({
        data: {
            legalName: 'Ehemals GmbH',
            vatId: 'DE123456789',
            addressLine1: 'Hauptstraße 1',
            postalCode: '10115',
            city: 'Berlin',
            country: 'DE',
            invoiceEmail: 'billing@ehemals.example',
            tenants: { create: [{ tenantId: GONE, linkedAt: PAID, unlinkedAt: PAID }] },
        },
    });
    const owned = { subscriberId: subscriber.id, tenantId: GONE };
    const subscriptionId = `sub-${GONE}`;
    await prisma.subscriberPaymentMethod.create({
        data: {
            subscriberId: subscriber.id,
            gatewayAccount: 'main',
            provider: 'dev',
            customerRef: 'cus_ehemals',
            paymentMethodRef: 'pm_ehemals',
            type: 'card',
            last4: '4242',
            confirmedAt: PAID,
        },
    });
    const contract = await prisma.subscriptionContract.create({
        data: {
            ...owned,
            subscriberSnapshot: { legalName: 'Ehemals GmbH' },
            cancellationNoticeDays: 14,
            agreedAt: PAID,
            effectiveFrom: PAID,
            priceSnapshot: { currency: 'EUR', totalNet: 10 },
        },
    });
    const invoiceId = 'invoice-ehemals';
    await prisma.subscriptionInvoice.create({
        data: {
            ...owned,
            id: invoiceId,
            chainId: invoiceId,
            number: 'RE-2026-00001',
            numberPrefix: 'RE',
            numberYear: 2026,
            numberSequence: 1,
            subscriptionId,
            contractId: contract.id,
            issuedAt: PAID,
            issueDate: PAID,
            dueDate: PAID,
            servicePeriodFrom: PAID,
            servicePeriodUntil: PAID,
            currency: 'EUR',
            issuerParty: { legalName: 'Notes Ltd' },
            subscriberParty: {
                legalName: 'Ehemals GmbH',
                customerNumber: 'K-10001',
                addressLine1: 'Hauptstraße 1',
            },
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
    const collection = await prisma.subscriptionInvoiceCollection.create({
        data: {
            invoiceId,
            attempt: 1,
            attemptKey: `${invoiceId}:1`,
            gatewayAccount: 'main',
            paymentMethodId: 'method',
            paymentMethodType: 'card',
            customerRef: 'cus_ehemals',
            paymentMethodRef: 'pm_ehemals',
            invoiceNumber: 'RE-2026-00001',
            amount: '11.90',
            currency: 'EUR',
            status: 'SUCCEEDED',
        },
    });
    const payment = await prisma.subscriberPayment.create({
        data: {
            ...owned,
            invoiceId,
            collectionId: collection.id,
            gatewayAccount: 'main',
            provider: 'dev',
            gatewayRef: 'pi_ehemals',
            amount: '11.90',
            currency: 'EUR',
            recordedAt: PAID,
            reversibleUntil: PERIOD_ENDS,
        },
    });
    await prisma.subscriptionInvoiceSettlement.create({
        data: { invoiceId, paymentId: payment.id, kind: 'PAYMENT', amount: '11.90' },
    });
    await prisma.subscriptionNotice.create({
        data: {
            tenantId: GONE,
            subscriptionId,
            kind: 'version-offered',
            subject: 'v2',
            content: {},
            deliveredAt: PAID,
            recipients: ['owner@ehemals.example'],
            channel: 'email',
        },
    });
    return subscriber.id;
}

describe('a former customer of the notes app on PostgreSQL', () => {
    let prisma;
    let subscriberId;
    const asked = [];

    /** The run and the record's reading over the notes app's own tables. */
    function services() {
        const shrinks = new PrismaSubscriberShrinkRepository(prisma);
        const subscribers = new PrismaSubscriberRepository(prisma);
        const claims = new SubscriberClaimsReadingService(
            subscribers,
            shrinks,
            new PrismaSubscriberLedgerRepository(prisma),
            new PrismaSubscriptionInvoiceRepository(prisma),
            new PrismaSubscriberPaymentRepository(prisma),
            SETTINGS,
        );
        const marks = new InstallationMarkService(
            new PrismaInstallationMarkRepository(prisma),
            INSTALLATION,
            null,
        );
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
            new PrismaTransactionRunner(prisma),
            new PrismaSubscriptionNoticeRepository(prisma),
            marks,
            SETTINGS,
            gateways,
        );
        run.logger = { log() {}, warn() {}, error() {} };
        const record = new SubscriberShrinkReadingService(
            claims,
            shrinks,
            marks,
            SETTINGS,
            gateways,
        );
        return { run, record };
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
        subscriberId = await aFormerCustomer(prisma);
        await new PrismaInstallationMarkRepository(prisma).markIfUnmarked({
            identifier: INSTALLATION,
            markedAt: PAID,
            markedBy: 'cli:ops',
        });
        mock.timers.enable({ apis: ['Date'], now: PAID });
    });

    after(async () => {
        mock.timers.reset();
        await prisma.$disconnect();
    });

    test('keeps everything to the last moment its payment can be reversed, and the record says which day that is', async () => {
        const lastMoment = new Date(PERIOD_ENDS.getTime() - 1);

        assert.deepEqual(await runAt(lastMoment), {
            shrunk: 0,
            held: 1,
            halted: 0,
            failed: 0,
            abandoned: 0,
        });

        assert.deepEqual(asked, []);
        const kept = await prisma.subscriber.findUniqueOrThrow({ where: { id: subscriberId } });
        assert.equal(kept.invoiceEmail, 'billing@ehemals.example');
        assert.deepEqual(await services().record.ofSubscriber(subscriberId, lastMoment), {
            status: {
                kind: 'held',
                claims: [{ kind: 'payment-reversible', until: '2027-01-30' }],
            },
            records: [],
        });
    });

    test('is reduced at the end of the period: the gateway first, then its contact but the country, its payment method and the recipient of its notice', async () => {
        assert.deepEqual(await runAt(PERIOD_ENDS), {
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
        assert.deepEqual(
            [kept.invoiceEmail, kept.addressLine1, kept.postalCode, kept.city, kept.country],
            [null, null, null, null, 'DE'],
        );
        assert.deepEqual([kept.legalName, kept.vatId], ['Ehemals GmbH', 'DE123456789']);
        assert.equal(await prisma.subscriberPaymentMethod.count({ where: { subscriberId } }), 0);
        const notice = await prisma.subscriptionNotice.findFirstOrThrow({
            where: { tenantId: GONE },
        });
        assert.deepEqual([notice.recipients, notice.recipientCount], [[], 1]);
    });

    test('keeps its commercial record, and each document the address it was delivered to', async () => {
        const invoice = await prisma.subscriptionInvoice.findUniqueOrThrow({
            where: { id: 'invoice-ehemals' },
        });

        assert.equal(invoice.subscriberParty.addressLine1, 'Hauptstraße 1');
        assert.deepEqual(
            [
                await prisma.subscriptionContract.count({ where: { subscriberId } }),
                await prisma.subscriberPayment.count({ where: { subscriberId } }),
                await prisma.subscriberTenant.count({ where: { subscriberId } }),
            ],
            [1, 1, 1],
        );
    });

    test('says in its record what was forgotten, in numbers, and the next run finds nothing to do', async () => {
        const later = new Date(PERIOD_ENDS.getTime() + 15 * 60_000);

        const read = await services().record.ofSubscriber(subscriberId, later);

        assert.equal(read.status.kind, 'shrunk');
        assert.deepEqual(read.status.forgotten, {
            contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
            paymentMethods: 1,
            paymentMethodSetups: 0,
            notices: 1,
            gatewayCustomers: [{ gatewayAccount: 'main', count: 1 }],
        });
        assert.equal(read.records.length, 1);
        assert.ok(!JSON.stringify(read).includes('cus_ehemals'), 'a gateway reference is kept');
        assert.deepEqual(await runAt(later), {
            shrunk: 0,
            held: 0,
            halted: 0,
            failed: 0,
            abandoned: 0,
        });
        assert.equal(asked.length, 1);
    });
});
