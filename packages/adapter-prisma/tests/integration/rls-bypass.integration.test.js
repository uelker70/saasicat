// The bundle's RLS bypass against a real, forced row policy, and a run of the
// platform through it.
//
// A policy is only tested by a role it applies to: a superuser skips every
// policy, FORCE or not. So this suite builds its tables in a database of its
// own, puts a tenant policy on some of them — the one the policy docs in the
// README describe — and runs the bundle as a role without BYPASSRLS. Every
// kind of statement the platform issues inside the bypass has to see across
// tenants: a read, a write through a shipped repository, a raw statement, and
// a transaction the platform's runner opens. And nothing outside the bypass
// may. A run of the platform's own is the other half: what it reads and writes
// is every tenant's, and a part of it outside the bypass reads nothing.
//
// Requires SAASICAT_TEST_DATABASE_URL, as the contract suite does. It creates
// the database `<name>_rls` and the role `saasicat_rls_probe` beside it.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import pg from 'pg';
import { reversalPeriodOf } from '@saasicat/core';
import {
    InstallationMarkService,
    InvoicePaymentLinkUseService,
    OverdueInvoiceService,
    SubscriberClaimsReadingService,
    SubscriberShrinkService,
} from '@saasicat/nest/billing';

import { PrismaRlsBypass, prismaPersistence } from '../../dist/index.js';
import { assertTheOtherTenantIsUntouched } from '../../../nest/tests/helpers/a-conversion-beside-another.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PROBE_ROLE = 'saasicat_rls_probe';
const PROBE_PASSWORD = 'rls-probe';
/**
 * The tables under the tenant policy: the redemptions the bundle's own cases
 * read and write, and every table with a tenant that the overdue run, the
 * reduction of a subscriber, the use of a payment link or the conversion of a
 * trial reads or writes.
 */
const TENANT_TABLES = [
    'promo_code_redemptions',
    'tenant_access_holds',
    'subscription_invoices',
    'subscriber_payments',
    'subscriber_tenants',
    'subscriber_ledger_entries',
    'subscription_notices',
    'subscriptions',
    'subscription_contracts',
    'audit_logs',
];

const adminUrl = new URL(testDatabaseUrl());
const databaseName = `${adminUrl.pathname.slice(1)}_rls`;
const ownerUrl = withDatabase(adminUrl, databaseName);
const probeUrl = new URL(ownerUrl);
probeUrl.username = PROBE_ROLE;
probeUrl.password = PROBE_PASSWORD;

function withDatabase(url, name) {
    const next = new URL(url);
    next.pathname = `/${name}`;
    return next;
}

const PrismaClient = generatedPrismaClient('rls-bypass');

/** The policy the README gives an installation, on one table. */
function tenantPolicy(table) {
    const visible =
        `"tenantId" = current_setting('app.tenant_id', true) ` +
        `OR current_setting('app.bypass_rls', true) = 'true'`;
    return [
        `ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`,
        `ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`,
        `CREATE POLICY tenant_rows ON "${table}" USING (${visible}) WITH CHECK (${visible})`,
    ];
}

async function prepareDatabase() {
    const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() });
    try {
        await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
        await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
        const roles = await admin.$queryRaw`SELECT 1 FROM pg_roles WHERE rolname = ${PROBE_ROLE}`;
        if (roles.length === 0) {
            await admin.$executeRawUnsafe(
                `CREATE ROLE ${PROBE_ROLE} LOGIN PASSWORD '${PROBE_PASSWORD}' NOSUPERUSER NOBYPASSRLS`,
            );
        }
    } finally {
        await admin.$disconnect();
    }

    const owner = new PrismaClient({ datasourceUrl: ownerUrl.toString() });
    try {
        await rebuildFromReferenceSchema(owner);
        await owner.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${PROBE_ROLE}`);
        await owner.$executeRawUnsafe(
            `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${PROBE_ROLE}`,
        );
        await owner.$executeRawUnsafe(
            `GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${PROBE_ROLE}`,
        );
        for (const statement of TENANT_TABLES.flatMap(tenantPolicy)) {
            await owner.$executeRawUnsafe(statement);
        }
        await seedTwoTenants(owner);
    } finally {
        await owner.$disconnect();
    }
}

const LONG_AGO = new Date('2026-01-01T00:00:00.000Z');
const TENANTS = ['tenant-a', 'tenant-b'];

/** A subscription and a redemption that has run out, for each of two tenants. */
async function seedTwoTenants(owner) {
    const version = await owner.planVersion.create({
        data: {
            planId: 'PRO',
            version: 1,
            features: [],
            quotas: {},
            monthlyNet: '9.90',
            yearlyNet: '99.00',
            changeNote: 'seed',
        },
    });
    for (const tenantId of TENANTS) {
        const code = await owner.promoCode.create({
            data: { code: `CODE-${tenantId}`, valueType: 'PERCENT', value: '10.00' },
        });
        const subscription = await owner.subscription.create({
            data: { tenantId, plan: 'PRO', planVersionId: version.id },
        });
        await owner.promoCodeRedemption.create({
            data: {
                promoCodeId: code.id,
                subscriptionId: subscription.id,
                tenantId,
                appliedValueType: 'PERCENT',
                appliedValue: '10.00',
                appliedDurationType: 'ONCE',
                startsAt: LONG_AGO,
                endsAt: LONG_AGO,
            },
        });
    }
}

await prepareDatabase();

// @requirement SC-COMP-019 — Under row-level security, the Prisma bundle lifts it for cross-tenant work
describe('the bundle lifts a forced tenant policy inside the bypass, and only there', () => {
    const probe = new PrismaClient({ datasourceUrl: probeUrl.toString() });
    const rls = new PrismaRlsBypass();
    const bundle = prismaPersistence({ client: probe, rlsIntegration: rls });
    const bypass = bundle.core.rlsBypass;
    const runner = bundle.core.transactionRunner;
    const redemptions = bundle.promo.redemptionRepository;
    // The client every adapter of the bundle runs its statements through.
    const lifted = rls.extend(probe);

    before(async () => {
        await probe.$connect();
    });
    after(async () => {
        await probe.$disconnect();
    });

    test('the port the platform calls is the one the adapters answer to', () => {
        assert.equal(bypass, rls.port);
    });

    test('outside the bypass the policy hides every row: the probe is subject to it', async () => {
        assert.equal(await lifted.promoCodeRedemption.count(), 0);
        assert.equal(await probe.promoCodeRedemption.count(), 0);
    });

    test('a read inside the bypass sees every tenant', async () => {
        const count = await bypass.runWithBypass(() => lifted.promoCodeRedemption.count());
        assert.equal(count, TENANTS.length);
    });

    test('a raw statement inside the bypass sees every tenant', async () => {
        const [row] = await bypass.runWithBypass(
            () => lifted.$queryRaw`SELECT count(*)::int AS n FROM promo_code_redemptions`,
        );
        assert.equal(row.n, TENANTS.length);
    });

    test("a shipped repository's write inside the bypass reaches every tenant", async () => {
        const expired = await bypass.runWithBypass(() =>
            redemptions.expireDueRedemptions(new Date()),
        );
        assert.equal(expired, TENANTS.length);
    });

    test('a transaction the runner opens inside the bypass reads and writes every tenant', async () => {
        const { seen, reversed } = await bypass.runWithBypass(() =>
            runner.run(async (tx) => ({
                seen: await tx.promoCodeRedemption.count(),
                reversed: (
                    await tx.promoCodeRedemption.updateMany({
                        where: { status: 'EXPIRED' },
                        data: { status: 'REVERSED', reversedAt: new Date() },
                    })
                ).count,
            })),
        );
        assert.equal(seen, TENANTS.length);
        assert.equal(reversed, TENANTS.length);
    });

    test('a transaction a repository opens on the client itself is lifted, and stays one transaction', async () => {
        // Seen from inside, every tenant's rows; and a failure rolls back what
        // it wrote, which it would not if its statements had each gone out as
        // a batch of their own.
        const reversed = () =>
            bypass.runWithBypass(() =>
                lifted.promoCodeRedemption.count({ where: { status: 'REVERSED' } }),
            );
        const before = await reversed();

        await assert.rejects(
            () =>
                bypass.runWithBypass(() =>
                    lifted.$transaction(async (tx) => {
                        const { count } = await tx.promoCodeRedemption.updateMany({
                            data: { status: 'ACTIVE' },
                        });
                        assert.equal(count, TENANTS.length, 'it wrote every tenant');
                        throw new Error('roll back');
                    }),
                ),
            /roll back/,
        );

        assert.equal(before, TENANTS.length);
        assert.equal(await reversed(), before, 'the write went back with its transaction');
    });

    test('a statement on the client from inside a lifted transaction is lifted on its own', async () => {
        // It runs on another connection than the transaction's, where the
        // transaction's setting does not reach.
        const { viaTransaction, viaClient } = await bypass.runWithBypass(() =>
            lifted.$transaction(async (tx) => ({
                viaTransaction: await tx.promoCodeRedemption.count(),
                viaClient: await lifted.promoCodeRedemption.count(),
            })),
        );
        assert.equal(viaTransaction, TENANTS.length);
        assert.equal(viaClient, TENANTS.length);
    });

    test('a statement on the client from inside a transaction opened outside the bypass is lifted, not refused', async () => {
        const count = await lifted.$transaction(() =>
            bypass.runWithBypass(() => lifted.promoCodeRedemption.count()),
        );
        assert.equal(count, TENANTS.length);
    });

    test('a batch inside the bypass carries the setting and answers with its own results', async () => {
        const [count, [row]] = await bypass.runWithBypass(() =>
            lifted.$transaction([
                lifted.promoCodeRedemption.count(),
                lifted.$queryRaw`SELECT count(*)::int AS n FROM promo_code_redemptions`,
            ]),
        );
        assert.equal(count, TENANTS.length);
        assert.equal(row.n, TENANTS.length);
    });

    test('a lifted statement in a batch opened on another client is refused, not run unlifted', async () => {
        // The batch is the probe's own client's: nothing puts the setting at
        // its head, and the policy would hide every row without a word.
        await assert.rejects(
            () =>
                bypass.runWithBypass(() =>
                    probe.$transaction([lifted.promoCodeRedemption.count()]),
                ),
            /batch opened on another client/,
        );
    });

    test('a batch inside the bypass stays one transaction: a failure rolls back what it wrote', async () => {
        const reversed = () =>
            bypass.runWithBypass(() =>
                lifted.promoCodeRedemption.count({ where: { status: 'REVERSED' } }),
            );
        const before = await reversed();

        await assert.rejects(() =>
            bypass.runWithBypass(() =>
                lifted.$transaction([
                    lifted.promoCodeRedemption.updateMany({ data: { status: 'ACTIVE' } }),
                    lifted.$executeRaw`SELECT 1 / 0`,
                ]),
            ),
        );

        assert.equal(before, TENANTS.length);
        assert.equal(await reversed(), before, 'the write went back with its batch');
    });

    test('the setting ends with its transaction: the next statement on the same connection is filtered again', async () => {
        // One connection, so the statement after the bypass meets the very
        // connection that carried the setting.
        const single = new URL(probeUrl);
        single.searchParams.set('connection_limit', '1');
        const one = new PrismaClient({ datasourceUrl: single.toString() });
        const rlsOfOne = new PrismaRlsBypass();
        const liftedOne = rlsOfOne.extend(one);
        try {
            const inside = await rlsOfOne.port.runWithBypass(() =>
                liftedOne.promoCodeRedemption.count(),
            );
            const after = await liftedOne.promoCodeRedemption.count();
            assert.equal(inside, TENANTS.length);
            assert.equal(after, 0);
        } finally {
            await one.$disconnect();
        }
    });

    test('entering the bypass inside a transaction opened outside it is refused, and nothing is written', async () => {
        await assert.rejects(
            () =>
                runner.run((tx) =>
                    bypass.runWithBypass(() =>
                        tx.promoCodeRedemption.updateMany({ data: { status: 'ACTIVE' } }),
                    ),
                ),
            /inside a transaction opened outside it/,
        );
        const active = await bypass.runWithBypass(() =>
            lifted.promoCodeRedemption.count({ where: { status: 'ACTIVE' } }),
        );
        assert.equal(active, 0);
    });
});

// An invoice of February, due on 1 March, and the moments the run and the
// payments come at.
const ISSUED = new Date('2026-02-15T09:00:00.000Z');
const PERIOD_FROM = new Date('2026-02-01T00:00:00.000Z');
const PERIOD_UNTIL = new Date('2026-02-28T00:00:00.000Z');
const DUE_DAY = new Date('2026-03-01T00:00:00.000Z');
const RUN = new Date('2026-03-02T09:00:00.000Z');
const PAID = new Date('2026-03-03T09:00:00.000Z');
const NEXT_RUN = new Date('2026-03-03T09:15:00.000Z');
const GROSS = '11.90';

/** The actor a payment lifts a reason as. */
const PAYMENT_TAG = 'job:platform:subscription-invoices';

/** A party as an invoice names it, with the fields it reads back. */
const partyNamed = (legalName) => ({
    legalName,
    vatId: null,
    taxNumber: null,
    addressLine1: 'Hauptstraße 1',
    addressLine2: null,
    postalCode: '10115',
    city: 'Berlin',
    country: 'DE',
});

/** The German standard rate, as the tax adapter decided it. */
const STANDARD_RATE = {
    kind: 'standard',
    rate: 19,
    note: null,
    adapter: { name: '@saasicat/tax-de', version: '1.0.0' },
};

/** A February invoice of `tenantId`, unpaid, billed to `subscriberId`: its id. */
async function seedInvoice(owner, { tenantId, subscriberId, subscriptionId, sequence }) {
    const contract = await owner.subscriptionContract.create({
        data: {
            tenantId,
            subscriberId,
            subscriberSnapshot: {},
            cancellationNoticeDays: 0,
            agreedAt: LONG_AGO,
            effectiveFrom: LONG_AGO,
            priceSnapshot: {},
        },
    });
    const id = randomUUID();
    await owner.subscriptionInvoice.create({
        data: {
            id,
            number: `RE-2026-${sequence}`,
            numberPrefix: 'RE-',
            numberYear: 2026,
            numberSequence: sequence,
            tenantId,
            subscriberId,
            subscriptionId,
            contractId: contract.id,
            chainId: id,
            issuedAt: ISSUED,
            issueDate: ISSUED,
            dueDate: DUE_DAY,
            servicePeriodFrom: PERIOD_FROM,
            servicePeriodUntil: PERIOD_UNTIL,
            currency: 'EUR',
            issuerParty: partyNamed('Example Software GmbH'),
            subscriberParty: {
                ...partyNamed(`Subscriber of ${tenantId}`),
                customerNumber: `K-${sequence}`,
            },
            taxTreatment: STANDARD_RATE,
            taxes: [{ rate: 19, net: 10, tax: 1.9 }],
            totalNet: '10.00',
            totalTax: '1.90',
            totalGross: GROSS,
        },
    });
    return id;
}

/**
 * For each tenant, a subscriber live for it and its February invoice, unpaid:
 * by tenant, the invoice's id.
 */
async function seedUnpaidInvoices(owner) {
    const invoices = new Map();
    for (const [index, tenantId] of TENANTS.entries()) {
        const subscriber = await owner.subscriber.create({
            data: { legalName: `Subscriber of ${tenantId}` },
        });
        await owner.subscriberTenant.create({ data: { subscriberId: subscriber.id, tenantId } });
        const subscription = await owner.subscription.findUniqueOrThrow({ where: { tenantId } });
        const id = await seedInvoice(owner, {
            tenantId,
            subscriberId: subscriber.id,
            subscriptionId: subscription.id,
            sequence: index + 1,
        });
        invoices.set(tenantId, id);
    }
    return invoices;
}

// @requirement SC-PRIC-104 — An invoice unpaid on its due date makes the tenant read-only until it is paid
describe('under a forced tenant policy the overdue run holds a tenant back, and its payment lets it go', () => {
    const owner = new PrismaClient({ datasourceUrl: ownerUrl.toString() });
    const probe = new PrismaClient({ datasourceUrl: probeUrl.toString() });
    const bundle = prismaPersistence({ client: probe, rlsIntegration: true });
    const { entitlement } = bundle;
    const overdue = new OverdueInvoiceService(
        entitlement.subscriberPaymentRepository,
        entitlement.subscriptionInvoiceRepository,
        entitlement.subscriberRepository,
        entitlement.invoiceCollectionRepository,
        { timeZone: 'Europe/Berlin' },
        bundle.core.rlsBypass,
        bundle.core.tenantAccessHolds,
    );
    let invoices;

    /** The open reasons, as the database holds them, whatever the policy shows. */
    const openReasons = async () =>
        (
            await owner.tenantAccessHold.findMany({
                where: { liftedAt: null },
                orderBy: { tenantId: 'asc' },
            })
        ).map((hold) => [hold.tenantId, hold.kind, hold.reference]);

    /** The gateway's report of `tenantId`'s invoice collected, recorded as the platform records it. */
    async function payTheInvoiceOf(tenantId, at) {
        const invoiceId = invoices.get(tenantId);
        const collection = await owner.subscriptionInvoiceCollection.create({
            data: {
                invoiceId,
                attempt: 1,
                attemptKey: `${invoiceId}:1`,
                gatewayAccount: 'main',
                paymentMethodId: `pm-${tenantId}`,
                paymentMethodType: 'card',
                customerRef: `cus-${tenantId}`,
                paymentMethodRef: `pm_card_${tenantId}`,
                invoiceNumber: invoiceId,
                amount: GROSS,
                currency: 'EUR',
                status: 'SUCCEEDED',
                submittedAt: at,
                resolvedAt: at,
            },
        });
        await bundle.core.rlsBypass.runWithBypass(() =>
            entitlement.subscriberPaymentRepository.recordPayment({
                invoiceId,
                collectionId: collection.id,
                gatewayAccount: 'main',
                provider: 'test',
                gatewayRef: `pi_${tenantId}`,
                amount: Number(GROSS),
                currency: 'EUR',
                at,
                reversibleUntil: reversalPeriodOf(at, 120, 'Europe/Berlin').reversibleUntil,
            }),
        );
    }

    before(async () => {
        invoices = await seedUnpaidInvoices(owner);
    });
    after(async () => {
        await owner.$disconnect();
        await probe.$disconnect();
    });

    test('the run records a reason on each tenant whose invoice is overdue', async () => {
        const run = await overdue.holdBackDue(RUN);

        assert.deepEqual(run, { held: 2, lifted: 0 });
        assert.deepEqual(
            await openReasons(),
            TENANTS.map((tenantId) => [tenantId, 'overdue', invoices.get(tenantId)]),
        );
        assert.equal(
            await probe.tenantAccessHold.count(),
            0,
            'the premise: outside the bypass the probe reads none of them',
        );
    });

    test('the payment that settles an invoice lifts its reason at once, and only that one', async () => {
        await payTheInvoiceOf('tenant-a', PAID);

        assert.equal(await overdue.liftSettled(invoices.get('tenant-a'), PAID, PAYMENT_TAG), 1);
        assert.deepEqual(await openReasons(), [['tenant-b', 'overdue', invoices.get('tenant-b')]]);
    });

    test('the next run lifts the reason of an invoice paid since', async () => {
        await payTheInvoiceOf('tenant-b', PAID);

        const run = await overdue.holdBackDue(NEXT_RUN);

        assert.deepEqual(run, { held: 0, lifted: 1 });
        assert.deepEqual(await openReasons(), []);
    });
});

const THIS_INSTALLATION = 'rls-probe-installation';
const REDUCED_AT = new Date('2027-06-01T08:00:00.000Z');

/** The contact a reduction forgets, as each subscriber of this suite holds it. */
const CONTACT = {
    addressLine1: 'Hauptstraße 1',
    postalCode: '10115',
    city: 'Berlin',
    country: 'DE',
    invoiceEmail: 'billing@example.com',
};

/**
 * For each tenant, a former customer — its link ended, a notice its tenant was
 * sent kept with its recipient — and, for the first, a second subscriber the
 * tenant is linked to still: by name, the subscriber's id.
 */
async function seedFormerCustomers(owner) {
    const ids = new Map();
    for (const tenantId of TENANTS) {
        const former = await owner.subscriber.create({
            data: { legalName: `Former customer of ${tenantId}`, ...CONTACT },
        });
        const gone = `${tenantId}-gone`;
        await owner.subscriberTenant.create({
            data: {
                subscriberId: former.id,
                tenantId: gone,
                linkedAt: LONG_AGO,
                unlinkedAt: LONG_AGO,
            },
        });
        await owner.subscriptionNotice.create({
            data: {
                tenantId: gone,
                subscriptionId: `sub-${gone}`,
                kind: 'version-offered',
                subject: 'v2',
                content: {},
                deliveredAt: LONG_AGO,
                recipients: [`owner@${gone}.example`],
                channel: 'email',
            },
        });
        ids.set(`former of ${tenantId}`, former.id);
    }
    const live = await owner.subscriber.create({
        data: { legalName: 'Customer still here', ...CONTACT },
    });
    await owner.subscriberTenant.create({
        data: { subscriberId: live.id, tenantId: 'tenant-still-here', linkedAt: LONG_AGO },
    });
    ids.set('live', live.id);
    return ids;
}

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('under a forced tenant policy the run reduces every tenant’s former customer, and nobody else', () => {
    const owner = new PrismaClient({ datasourceUrl: ownerUrl.toString() });
    const probe = new PrismaClient({ datasourceUrl: probeUrl.toString() });
    const bundle = prismaPersistence({ client: probe, rlsIntegration: true });
    const { core, entitlement } = bundle;
    const settings = { timeZone: 'Europe/Berlin' };
    const claims = new SubscriberClaimsReadingService(
        entitlement.subscriberRepository,
        core.subscriberShrinks,
        entitlement.subscriberLedgerRepository,
        entitlement.subscriptionInvoiceRepository,
        entitlement.subscriberPaymentRepository,
        settings,
    );
    const run = new SubscriberShrinkService(
        core.subscriberShrinks,
        claims,
        entitlement.subscriberRepository,
        core.transactionRunner,
        bundle.tenantBilling.subscriptionNotices,
        new InstallationMarkService(core.installationMark, THIS_INSTALLATION, null),
        settings,
        null,
        core.rlsBypass,
    );
    run.logger = { log() {}, warn() {}, error() {} };
    let ids;

    /** A subscriber's invoice email, as the database holds it, whatever the policy shows. */
    const emailOf = async (name) =>
        (await owner.subscriber.findUniqueOrThrow({ where: { id: ids.get(name) } })).invoiceEmail;

    before(async () => {
        ids = await seedFormerCustomers(owner);
        await core.installationMark.markIfUnmarked({
            identifier: THIS_INSTALLATION,
            markedAt: LONG_AGO,
            markedBy: 'cli:ops',
        });
    });
    after(async () => {
        await owner.$disconnect();
        await probe.$disconnect();
    });

    test('outside the bypass the policy hides every link: a subscriber with a tenant reads as one without', async () => {
        const outside = await core.subscriberShrinks.listCandidates({ limit: 50 });
        const inside = await core.rlsBypass.runWithBypass(() =>
            core.subscriberShrinks.listCandidates({ limit: 50 }),
        );

        assert.equal(
            outside.includes(ids.get('live')),
            true,
            'the probe is not subject to the policy',
        );
        assert.equal(inside.includes(ids.get('live')), false);
        assert.deepEqual(
            [
                inside.includes(ids.get('former of tenant-a')),
                inside.includes(ids.get('former of tenant-b')),
            ],
            [true, true],
        );
    });

    test('the run reduces the former customer of each tenant and leaves the one with a tenant whole', async () => {
        const result = await run.shrinkDue(REDUCED_AT);

        assert.deepEqual(result, { shrunk: 2, held: 0, halted: 0, failed: 0, abandoned: 0 });
        assert.deepEqual(
            [
                await emailOf('former of tenant-a'),
                await emailOf('former of tenant-b'),
                await emailOf('live'),
            ],
            [null, null, CONTACT.invoiceEmail],
        );
    });

    test('the recipients of the notices of both former tenants are forgotten, each counted', async () => {
        const notices = await owner.subscriptionNotice.findMany({
            where: { tenantId: { in: TENANTS.map((tenantId) => `${tenantId}-gone`) } },
            orderBy: { tenantId: 'asc' },
        });

        assert.deepEqual(
            notices.map((notice) => [notice.tenantId, notice.recipients, notice.recipientCount]),
            [
                ['tenant-a-gone', [], 1],
                ['tenant-b-gone', [], 1],
            ],
        );
    });
});

const DAY_MS = 24 * 60 * 60_000;
const RETURN_URL = 'https://app.example/payment';
const PAGE_URL = 'https://gateway.example/pay/cs_1';

// @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
describe('under a forced tenant policy a payment link is used by whoever has it', () => {
    const owner = new PrismaClient({ datasourceUrl: ownerUrl.toString() });
    const probe = new PrismaClient({ datasourceUrl: probeUrl.toString() });
    const bundle = prismaPersistence({ client: probe, rlsIntegration: true });
    const { core, entitlement } = bundle;
    const links = entitlement.invoicePaymentLinkRepository;

    /** The use of a link over the bundle, inside `rlsBypass`. */
    function uses(rlsBypass) {
        const service = new InvoicePaymentLinkUseService(
            entitlement.subscriptionInvoiceRepository,
            entitlement.subscriberLedgerRepository,
            { requireById: (id) => entitlement.subscriberRepository.findById(id) },
            entitlement.subscriberPaymentRepository,
            entitlement.invoiceCollectionRepository,
            links,
            { ask: () => assert.fail('no page has run out') },
            {
                currency: 'EUR',
                payments: { invoicePaymentLink: { url: RETURN_URL, returnUrl: RETURN_URL } },
            },
            {
                forNewPaymentMethods: () => ({
                    name: 'main',
                    provider: 'test',
                    methods: ['card'],
                    gateway: {
                        openInvoicePaymentPage: async () => ({
                            pageRef: 'cs_1',
                            url: PAGE_URL,
                            payableUntil: new Date(Date.now() + DAY_MS),
                        }),
                    },
                }),
            },
            core.transactionRunner,
            null,
            rlsBypass,
        );
        service.logger = { log() {}, warn() {}, error() {} };
        return service;
    }

    /** An unpaid invoice of a customer of `tenantId`, `former` or not, and the token of a link mailed for it. */
    async function aLinkFor(tenantId, sequence, { former }) {
        const subscriber = await owner.subscriber.create({
            data: { legalName: `Customer of ${tenantId}` },
        });
        await owner.subscriberTenant.create({
            data: {
                subscriberId: subscriber.id,
                tenantId,
                linkedAt: LONG_AGO,
                unlinkedAt: former ? LONG_AGO : null,
            },
        });
        const invoiceId = await seedInvoice(owner, {
            tenantId,
            subscriberId: subscriber.id,
            subscriptionId: `sub-${tenantId}`,
            sequence,
        });
        const token = randomBytes(32).toString('base64url');
        await core.rlsBypass.runWithBypass(() =>
            core.transactionRunner.run((tx) =>
                links.recordLink(
                    {
                        invoiceId,
                        tokenHash: createHash('sha256').update(token).digest('hex'),
                        sentAt: new Date(),
                        usableUntil: new Date(Date.now() + DAY_MS),
                        sentBy: 'cli:ops',
                    },
                    tx,
                ),
            ),
        );
        return { token, invoiceId };
    }

    after(async () => {
        await owner.$disconnect();
        await probe.$disconnect();
    });

    test('leads to the page of a former customer’s invoice, and to none without the bypass', async () => {
        const { token, invoiceId } = await aLinkFor('tenant-left', 101, { former: true });

        assert.equal(await uses(null).follow(token), `${RETURN_URL}?state=unavailable`);
        assert.deepEqual(await links.listPages([invoiceId]), []);

        assert.equal(await uses(core.rlsBypass).follow(token), PAGE_URL);
        assert.deepEqual(
            (await links.listPages([invoiceId])).map((page) => [page.status, page.amount]),
            [['OPEN', Number(GROSS)]],
        );
    });

    test('sees the live tenant the policy would hide, and leads to no page', async () => {
        const { token, invoiceId } = await aLinkFor('tenant-stays', 102, { former: false });

        assert.equal(await uses(core.rlsBypass).follow(token), `${RETURN_URL}?state=not-payable`);
        assert.deepEqual(await links.listPages([invoiceId]), []);
    });
});

// @requirement SC-COMP-019 — Under row-level security, the Prisma bundle lifts it for cross-tenant work
describe('under a forced tenant policy the application converts a trial without a request of its tenant', () => {
    const probe = new PrismaClient({ datasourceUrl: probeUrl.toString() });
    const pool = new pg.Pool({ connectionString: ownerUrl.toString() });
    after(() => Promise.all([probe.$disconnect(), pool.end()]));

    test('outside the bypass the policy hides every subscription', async () => {
        assert.equal(await probe.subscription.count(), 0);
    });

    test('the trial is converted, and the subscription, contract, add-ons and account of another tenant stay as they were', (t) => {
        const persistence = prismaPersistence({ client: probe, rlsIntegration: true });
        return assertTheOtherTenantIsUntouched(t, { persistence, pool });
    });
});
