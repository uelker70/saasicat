// What the public route behind a mailed payment link answers over real HTTP, on
// both platforms an installation runs Nest on: always a redirect that no cache
// keeps and that names no page it came from, the same for every link that does
// not pay, and made of nothing the request brought but the token. Where a link
// leads, and what finding out costs, is `a-payment-link-is-followed`'s.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { map } from 'rxjs';

import { AdminAuditService, RLS_BYPASS_PORT_TOKEN, SuperAdminGuard } from '../dist/admin/index.js';
import {
    InvoicePaymentLinkModule,
    InvoicePaymentLinkService,
    InvoicePaymentLinkUseService,
} from '../dist/billing/index.js';
import { MaintenanceService, isSaaSiCatPublicRoute } from '../dist/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { clockAt, clockFrom, quietLog } from './helpers/invoice-collection.js';
import {
    PAYMENT_LINK,
    SENT_AT,
    USABLE_UNTIL,
    anInvoiceLeftOpen,
    linkUsesOver,
    noMailHandedOn,
    returnedWith,
    tokenMailed,
} from './helpers/invoice-payment-links.js';
import { MemoryInvoicePaymentPages } from './helpers/invoice-payment-pages.js';
import { OPERATOR, REASON, writeOffsOver } from './helpers/invoice-write-offs.js';
import { invoicingPlatform } from './helpers/invoicing-platform.js';
import { FakeMaintenanceWindowPort, OPERATOR as DEPLOYER } from './helpers/maintenance-windows.js';
import { SignedInGuard } from './helpers/operator-routes.js';

const PAGE = 'https://gateway.example/pay/cs_page_1';

const PLATFORMS = [
    { name: 'Express', adapter: () => undefined },
    { name: 'Fastify', adapter: () => new FastifyAdapter() },
];

/** `app` listening until the test ends, asked for a link's address without following where it leads. */
async function listening(t, app) {
    await app.listen(0, '127.0.0.1');
    t.after(() => app.close());
    const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    return async (token, { method = 'GET', headers = {}, query = '' } = {}) => {
        const response = await fetch(`${base}/public/payment-links/${token}${query}`, {
            method,
            headers,
            redirect: 'manual',
        });
        const answered = Object.fromEntries(response.headers);
        delete answered.date;
        return { status: response.status, headers: answered, body: await response.text() };
    };
}

/**
 * The authentication an application puts in front of every route: nobody is
 * signed in here, so it lets nothing through but what is marked as public.
 */
const NOBODY_SIGNED_IN = {
    canActivate: (context) => isSaaSiCatPublicRoute(new Reflector(), context),
};

/** The route over HTTP, mounted as the platform mounts it, over the uses of `installation`'s links. */
async function overHttp(t, installation, { platform = PLATFORMS[0], over, interceptor } = {}) {
    class LinkServices {}
    Module({
        providers: [
            { provide: InvoicePaymentLinkService, useValue: {} },
            { provide: InvoicePaymentLinkUseService, useValue: linkUsesOver(installation, over) },
            { provide: RLS_BYPASS_PORT_TOKEN, useValue: { runWithBypass: (work) => work() } },
            { provide: AdminAuditService, useValue: {} },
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
    const app = moduleRef.createNestApplication(platform.adapter(), { logger: false });
    app.useGlobalGuards(NOBODY_SIGNED_IN);
    if (interceptor) app.useGlobalInterceptors(interceptor);
    return listening(t, app);
}

for (const platform of PLATFORMS) {
    // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
    describe(`the route a payment link leads to, on ${platform.name}`, () => {
        clockFrom(SENT_AT);

        for (const method of ['GET', 'HEAD']) {
            test(`answers ${method} with a redirect to the gateway’s page, kept by no cache and naming no referrer`, async (t) => {
                const installation = await anInvoiceLeftOpen();
                const token = await tokenMailed(installation);
                const follow = await overHttp(t, installation, { platform });

                const answer = await follow(token, { method });

                assert.deepEqual(
                    [
                        answer.status,
                        answer.headers.location,
                        answer.headers['cache-control'],
                        answer.headers['referrer-policy'],
                        answer.body,
                    ],
                    [303, PAGE, 'no-store', 'no-referrer', ''],
                );
                assert.equal(installation.gateway.pagesOpened.length, 1);
            });
        }

        test('answers every link that does not pay alike, to the last header', async (t) => {
            const pristine = await anInvoiceLeftOpen();
            const token = await tokenMailed(pristine);
            const asked = await overHttp(t, pristine, { platform });
            const answers = {
                'a token nobody was sent': await asked('A'.repeat(43)),
                'a token that is none': await asked('invoice-1'),
                'no token': await asked(''),
            };
            for (const [what, become] of [
                [
                    'an invoice cancelled',
                    ({ cancellation, invoice }) =>
                        cancellation.cancel(invoice.id, { reason: REASON }, OPERATOR, SENT_AT),
                ],
                [
                    'an invoice written off',
                    (at) => {
                        noMailHandedOn(at);
                        return writeOffsOver(at).writeOff(
                            at.invoice.id,
                            { reason: REASON, shownOwed: at.invoice.totalGross },
                            OPERATOR,
                            SENT_AT,
                        );
                    },
                ],
                [
                    'a subscriber with a live tenant',
                    ({ subscriberRepository, subscriber }) =>
                        subscriberRepository.linkTenant(subscriber.id, 't2'),
                ],
            ]) {
                const at = await anInvoiceLeftOpen();
                const sent = await tokenMailed(at);
                await become(at);
                answers[what] = await (await overHttp(t, at, { platform }))(sent);
            }
            clockAt(USABLE_UNTIL);
            answers['a link whose time is over'] = await asked(token);

            const expected = answers['a token nobody was sent'];
            assert.deepEqual(
                [expected.status, expected.headers.location, expected.body],
                [303, returnedWith('not-payable'), ''],
            );
            for (const [what, answer] of Object.entries(answers)) {
                assert.deepEqual(answer, expected, what);
            }
        });

        test('answers what goes wrong with the return page as well', async (t) => {
            quietLog();
            const installation = await anInvoiceLeftOpen();
            const token = await tokenMailed(installation);
            const links = {
                findLinkByTokenHash: async () => {
                    throw new Error('the database is gone');
                },
            };
            const follow = await overHttp(t, installation, { platform, over: { links } });

            const answer = await follow(token);

            assert.deepEqual(
                [answer.status, answer.headers.location, answer.body],
                [303, returnedWith('unavailable'), ''],
            );
        });

        test('takes nothing of the request but the token', async (t) => {
            const installation = await anInvoiceLeftOpen();
            const token = await tokenMailed(installation);
            const follow = await overHttp(t, installation, { platform });
            const brought = {
                headers: {
                    authorization: 'Bearer somebody-else',
                    cookie: 'session=t7',
                    'x-tenant-id': 't7',
                    'x-forwarded-host': 'evil.example',
                    'x-forwarded-proto': 'http',
                },
                query: '?state=paid&returnUrl=https://evil.example&tenantId=t7',
            };

            const answers = [
                await follow(token),
                await follow(token, brought),
                await follow('A'.repeat(43)),
                await follow('A'.repeat(43), brought),
            ];

            assert.deepEqual(answers[1], answers[0]);
            assert.deepEqual(answers[3], answers[2]);
            assert.equal(answers[0].headers.location, PAGE);
            assert.ok(!JSON.stringify(installation.gateway.pagesOpened).includes('evil'));
        });

        test('leads there where the application wraps every answer', async (t) => {
            const installation = await anInvoiceLeftOpen();
            const token = await tokenMailed(installation);
            const interceptor = {
                intercept: (_context, next) => next.handle().pipe(map((data) => ({ data }))),
            };
            const follow = await overHttp(t, installation, { platform, interceptor });

            const answer = await follow(token);

            assert.deepEqual([answer.status, answer.headers.location], [303, PAGE]);
        });
    });

    describe(`the route a payment link leads to, in the whole platform on ${platform.name}`, () => {
        /** The platform with everything a link needs, its maintenance windows kept by `windows`. */
        async function thePlatform(t, windows) {
            const options = invoicingPlatform();
            options.persistence.entitlement.invoicePaymentLinkRepository =
                new MemoryInvoicePaymentPages([]);
            options.persistence.core.maintenanceWindows = windows;
            options.planCatalog = {
                ...options.planCatalog,
                payments: { ...options.planCatalog.payments, invoicePaymentLink: PAYMENT_LINK },
            };
            const moduleRef = await Test.createTestingModule({
                imports: [SaaSiCatModule.forRoot(options)],
            }).compile();
            return listening(
                t,
                moduleRef.createNestApplication(platform.adapter(), { logger: false }),
            );
        }

        // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
        test('answers somebody nobody signed in', async (t) => {
            const follow = await thePlatform(t, new FakeMaintenanceWindowPort());

            const answer = await follow('A'.repeat(43));

            assert.deepEqual(
                [answer.status, answer.headers.location],
                [303, returnedWith('not-payable')],
            );
        });

        // @requirement SC-OPS-018 — While the lock holds, neither a tenant's request nor a payment link reaches the application
        test('sends them to the return page while the application is locked for maintenance', async (t) => {
            const windows = new FakeMaintenanceWindowPort();
            await new MaintenanceService(windows).lock({}, DEPLOYER);
            const follow = await thePlatform(t, windows);

            const answer = await follow('A'.repeat(43));

            assert.deepEqual(
                [answer.status, answer.headers.location],
                [303, returnedWith('unavailable')],
            );
        });
    });
}
