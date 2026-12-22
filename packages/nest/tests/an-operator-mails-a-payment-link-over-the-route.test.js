// The operator's route to mailing a payment link: what it answers and records,
// whatever pipe the application installs; who may ask it; and where it is
// served and announced. That it needs no second factor, runs in the bypass and
// stays reachable during maintenance is held for every operator's route at once
// (`lasting-operator-actions-require-the-second-factor`,
// `an-operator-route-acts-across-tenants`,
// `the-administration-stays-reachable-during-maintenance`).
//
// Over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { Module, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { INVOICE_ERROR_CODES, INVOICE_PAYMENT_LINK_CAPABILITY } from '@saasicat/core';

import { AdminAuditService, RLS_BYPASS_PORT_TOKEN, SuperAdminGuard } from '../dist/admin/index.js';
import {
    INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION,
    InvoicePaymentLinkModule,
    InvoicePaymentLinkService,
    InvoicePaymentLinkUseService,
} from '../dist/billing/index.js';
import { AdminManifestService, SaaSiCatModule } from '../dist/platform/index.js';
import { FIRST_RUN, clockFrom, quietLog } from './helpers/invoice-collection.js';
import { aMailbox } from './helpers/invoice-documents.js';
import {
    PAYMENT_LINK,
    SENT_AT,
    USABLE_THROUGH,
    anInvoiceLeftOpen,
    paymentLinksOver,
    tokenIn,
} from './helpers/invoice-payment-links.js';
import { MemoryInvoicePaymentPages } from './helpers/invoice-payment-pages.js';
import { invoicingPlatform, wiredInvoices } from './helpers/invoicing-platform.js';
import { SignedInGuard, controllersIn, handlersOf } from './helpers/operator-routes.js';

const OPERATOR = { id: 'operator', email: 'anna@example.com', role: 'SUPER_ADMIN' };
const TENANT_USER = { id: 'tenant-user', role: 'TENANT_ADMIN', tenantId: 't1' };

/**
 * The route over HTTP behind the operator's guards, over the mailing of
 * `installation`, `user` signed in — nobody where it is `null`. `pipe` is the
 * application's own: the one the reference application installs, or none.
 */
async function overHttp(t, installation, { user = OPERATOR, pipe = true } = {}) {
    const service = paymentLinksOver(installation);
    const audited = [];
    class LinkServices {}
    Module({
        providers: [
            {
                provide: InvoicePaymentLinkService,
                useValue: {
                    send: (invoiceId, sentBy) => service.send(invoiceId, sentBy, SENT_AT),
                },
            },
            // The public route a link leads to is mounted beside the operator's.
            { provide: InvoicePaymentLinkUseService, useValue: {} },
            { provide: RLS_BYPASS_PORT_TOKEN, useValue: { runWithBypass: (work) => work() } },
            { provide: AdminAuditService, useValue: { log: async (entry) => audited.push(entry) } },
        ],
        exports: [
            InvoicePaymentLinkService,
            InvoicePaymentLinkUseService,
            RLS_BYPASS_PORT_TOKEN,
            AdminAuditService,
        ],
    })(LinkServices);
    const moduleRef = await Test.createTestingModule({
        imports: [
            InvoicePaymentLinkModule.forRoot({
                guards: [SignedInGuard, SuperAdminGuard],
                imports: [LinkServices],
            }),
        ],
    }).compile();
    const app = moduleRef.createNestApplication(undefined, { logger: false });
    app.use((request, _response, next) => {
        if (user) request.user = user;
        next();
    });
    if (pipe) {
        app.useGlobalPipes(
            new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
        );
    }
    await app.listen(0, '127.0.0.1');
    t.after(() => app.close());
    const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    return {
        audited,
        async send({ invoiceId = installation.invoice.id, body } = {}) {
            const request = { method: 'POST' };
            if (body !== undefined) {
                request.headers = { 'content-type': 'application/json' };
                request.body = JSON.stringify(body);
            }
            const response = await fetch(
                `${base}/admin/invoices/${invoiceId}/payment-link`,
                request,
            );
            return { status: response.status, body: await response.json() };
        },
    };
}

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the route a payment link is mailed by', () => {
    clockFrom(FIRST_RUN);

    for (const pipe of [true, false]) {
        const behind = pipe ? 'behind the application’s pipe' : 'without a pipe';

        test(`${behind}, answers the link with its last day, and records it under the operator`, async (t) => {
            const installation = await anInvoiceLeftOpen();
            const { audited, send } = await overHttp(t, installation, { pipe });

            const answer = await send();

            const [link] = installation.pages.links;
            assert.deepEqual(answer, {
                status: 201,
                body: {
                    id: link.id,
                    sentAt: SENT_AT.toISOString(),
                    usableThrough: USABLE_THROUGH,
                    delivered: true,
                },
            });
            assert.match(link.sentBy, /^web:anna@example\.com/);
            const [{ actor, ...entry }, ...others] = audited;
            assert.equal(actor.email, OPERATOR.email);
            assert.deepEqual(entry, {
                entity: 'SubscriptionInvoice',
                entityId: installation.invoice.id,
                action: INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION,
                changes: {
                    tenantId: 't1',
                    number: installation.invoice.number,
                    linkId: link.id,
                    usableThrough: USABLE_THROUGH,
                    delivered: true,
                },
            });
            assert.deepEqual(others, []);
        });

        test(`${behind}, reads nothing a request sends along: the address is the platform’s to know`, async (t) => {
            const installation = await anInvoiceLeftOpen();
            const { send } = await overHttp(t, installation, { pipe });

            const answer = await send({ body: { to: 'mallory@evil.example', url: 'https://x' } });

            assert.equal(answer.status, 201);
            assert.deepEqual(
                installation.mail.told.map((each) => each.to),
                ['billing@t1.example'],
            );
        });

        test(`${behind}, refuses an invoice it does not hold as none, and one it may not mail for with the reason`, async (t) => {
            const installation = await anInvoiceLeftOpen();
            const { invoice, store } = installation;
            const { audited, send } = await overHttp(t, installation, { pipe });

            const unknown = await send({ invoiceId: 'invoice-elsewhere' });
            store.invoices.find((each) => each.id === invoice.id).currency = 'CHF';
            const refused = await send();

            assert.deepEqual(
                [unknown.status, unknown.body.code],
                [404, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND],
            );
            assert.deepEqual(
                [refused.status, refused.body.code, refused.body.params],
                [
                    409,
                    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY,
                    { number: invoice.number, currency: 'CHF', accountCurrency: 'EUR' },
                ],
            );
            assert.deepEqual([audited, installation.pages.links], [[], []]);
        });
    }

    test('answers a mail that did not go out with 502, and records the link it wrote as not delivered', async (t) => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1 });
        const installation = await anInvoiceLeftOpen('card', undefined, { mail });
        const { audited, send } = await overHttp(t, installation);

        const failed = await send();
        const again = await send();

        assert.deepEqual(
            [failed.status, failed.body.code, failed.body.params],
            [
                502,
                INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT,
                { number: installation.invoice.number },
            ],
        );
        assert.equal(again.status, 201);
        assert.deepEqual(
            audited.map(({ changes }) => [changes.linkId, changes.delivered]),
            [
                ['link-1', false],
                ['link-2', true],
            ],
        );
        assert.ok(!JSON.stringify([failed, again]).includes(tokenIn(mail.told[0])));
    });

    for (const [who, user, status] of [
        ['nobody signed in', null, [401, 403]],
        ['a tenant’s administrator', TENANT_USER, [403]],
    ]) {
        test(`refuses ${who}, mailing nothing`, async (t) => {
            const installation = await anInvoiceLeftOpen();
            const { audited, send } = await overHttp(t, installation, { user });

            const answer = await send();

            assert.ok(status.includes(answer.status), String(answer.status));
            assert.deepEqual(
                [installation.pages.links, installation.mail.told, audited],
                [[], [], []],
            );
        });
    }
});

// @requirement SC-ADM-015 — The administration only offers what the application actually has
// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('where the mailing of a payment link is served, and the route the link leads to', () => {
    const ROUTES = [
        'POST admin/invoices/:invoiceId/payment-link',
        'GET public/payment-links/:token',
        'GET public/payment-links',
    ];

    /** The whole platform with everything a link needs, but for what `without` names. */
    function platform({ without = null, linksOf = 'persistence' } = {}) {
        const { mail: _mail, ...mailless } = wiredInvoices();
        const options = invoicingPlatform({
            invoices: without === 'the mail' ? mailless : wiredInvoices(),
            recorded: without !== 'the payments',
        });
        const { payments } = options.planCatalog;
        const links = without === 'the links' ? undefined : new MemoryInvoicePaymentPages([]);
        if (linksOf === 'persistence') {
            options.persistence.entitlement.invoicePaymentLinkRepository = links;
        } else {
            options.tenantBilling.chargeJournal.invoices.paymentLinks = links;
        }
        if (without !== 'the block') {
            options.planCatalog = {
                ...options.planCatalog,
                payments: { ...payments, invoicePaymentLink: PAYMENT_LINK },
            };
        }
        return options;
    }

    const servedBy = (options) =>
        controllersIn(SaaSiCatModule.forRoot(options))
            .flatMap(handlersOf)
            .map((handler) => handler.route)
            .filter((route) => ROUTES.includes(route))
            .toSorted()
            .toReversed();

    async function manifestOf(options) {
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(options)],
        }).compile();
        try {
            return await moduleRef.get(AdminManifestService).getManifest();
        } finally {
            await moduleRef.close();
        }
    }

    for (const linksOf of ['persistence', 'the application']) {
        test(`with the block, the mail and the links of ${linksOf}, announced with its audit action`, async () => {
            const manifest = await manifestOf(platform({ linksOf }));

            assert.deepEqual(servedBy(platform({ linksOf })), ROUTES);
            assert.equal(manifest.capabilities[INVOICE_PAYMENT_LINK_CAPABILITY], true);
            assert.ok(
                manifest.audit.actions.some(
                    (action) => action.key === INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION,
                ),
                'the audit action the mailing writes is not labelled',
            );
        });
    }

    test('nowhere without the block, nor announced there', async () => {
        const manifest = await manifestOf(platform({ without: 'the block' }));

        assert.deepEqual(servedBy(platform({ without: 'the block' })), []);
        assert.equal(manifest.capabilities[INVOICE_PAYMENT_LINK_CAPABILITY], undefined);
    });

    /** Why the platform does not start with `options`, about the payment link. */
    function refusalOf(options) {
        try {
            SaaSiCatModule.forRoot(options);
        } catch (error) {
            const [, about] = error.message.split('[payments.requires-what-a-payment-link-needs]');
            assert.ok(about, `refused for something else: ${error.message}`);
            return about.split('\n')[0];
        }
        throw new Error('it was not refused');
    }

    for (const [without, option, options] of [
        ['the links', 'persistence.entitlement.invoicePaymentLinkRepository'],
        ['the payments', 'persistence.entitlement.subscriberPaymentRepository'],
        ['the mail', 'tenantBilling.chargeJournal.invoices.mail'],
        [
            'the administration’s tenants',
            'adminResources',
            () => ({ ...platform(), adminResources: false }),
        ],
    ]) {
        test(`with the block and without ${without}, the start is refused and names it`, () => {
            const refusal = refusalOf(options?.() ?? platform({ without }));

            assert.match(refusal, /config\/saas\.yaml#payments\.invoicePaymentLink/);
            const [, missing] = refusal.split('is not wired: ');
            assert.ok(missing.includes(option), refusal);
        });
    }
});
