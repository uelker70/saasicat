// The operator's route to writing off what an invoice still owes: what the
// request may hold, judged by the platform alone whatever pipe the application
// installs; the route behind the second factor that records itself in the
// audit log and reads past the tenants' row-level policy; and where it is
// served and announced. Who may reach it — the platform administrator with the
// second factor only — is held for every lasting action at once
// (`lasting-operator-actions-require-the-second-factor`), and that the
// administration stays reachable during maintenance for every controller of
// it (`the-administration-stays-reachable-during-maintenance`).
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { Module, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
    INVOICE_ERROR_CODES,
    INVOICE_WRITE_OFF_CAPABILITY,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    toCents,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../dist/admin/index.js';
import {
    INVOICE_WRITTEN_OFF_AUDIT_ACTION,
    InvoiceWriteOffModule,
    InvoiceWriteOffService,
    WriteOffInvoiceDto,
} from '../dist/billing/index.js';
import { AdminManifestService, MfaService, SaaSiCatModule } from '../dist/platform/index.js';
import { FIRST_RUN, clockFrom } from './helpers/invoice-collection.js';
import {
    REASON,
    WRITTEN_OFF_AT,
    anInvoiceOfAFormerCustomer,
    writeOffsOver,
} from './helpers/invoice-write-offs.js';
import { invoicingPlatform } from './helpers/invoicing-platform.js';
import { MAIN_ACCOUNT } from './helpers/payments.js';
import { controllersIn, handlersOf } from './helpers/operator-routes.js';

/** The code the second factor of the operator in these tests answers to. */
const CODE = '123456';

/** `amount` moved by `cents`, in the currency's units. */
const movedBy = (amount, cents) => (toCents(amount) + cents) / 100;

/** The route's own controller over `writeOffs`, logging into `logged`, inside `bypass`. */
function aController(writeOffs, logged = [], bypass = { runWithBypass: (fn) => fn() }) {
    const [Controller] = InvoiceWriteOffModule.forRoot({ guards: [], imports: [] }).controllers;
    return new Controller(
        writeOffs,
        {
            actorTagFromRequest: () => 'web:anna@example.com:admin',
            logFromRequest: async (...entry) => logged.push(entry),
        },
        bypass,
    );
}

/**
 * The route over HTTP, mounted as `SaaSiCatModule` mounts it, over the
 * write-off of `installation`, the operator signed in and the second factor
 * answering to `CODE`. `pipe` is the application's own: the one the
 * reference application installs, or none.
 */
async function writeOffOverHttp(t, installation, { pipe = true } = {}) {
    class WriteOffServices {}
    Module({
        providers: [
            { provide: InvoiceWriteOffService, useValue: writeOffsOver(installation) },
            { provide: RLS_BYPASS_PORT_TOKEN, useValue: { runWithBypass: (fn) => fn() } },
            {
                provide: MfaService,
                useValue: {
                    isEnabled: async () => true,
                    verify: async ({ code }) => code === CODE,
                },
            },
        ],
        exports: [InvoiceWriteOffService, RLS_BYPASS_PORT_TOKEN, MfaService],
    })(WriteOffServices);
    const moduleRef = await Test.createTestingModule({
        imports: [InvoiceWriteOffModule.forRoot({ guards: [], imports: [WriteOffServices] })],
    }).compile();
    const app = moduleRef.createNestApplication(undefined, { logger: false });
    app.use((request, _response, next) => {
        request.user = { id: 'operator', role: 'SUPER_ADMIN' };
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
    return async (body, invoiceId = installation.invoice.id) => {
        const response = await fetch(`${base}/admin/invoices/${invoiceId}/write-off`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-mfa-code': CODE },
            body: JSON.stringify(body),
        });
        return { status: response.status, body: await response.json() };
    };
}

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('what an operator gives a write-off', () => {
    const problemsOf = async (body) =>
        (await validate(plainToInstance(WriteOffInvoiceDto, body))).map((error) => error.property);

    for (const [why, body] of [
        ['a reason and the amount shown', { reason: REASON, shownOwed: 59 }],
        ['nothing', {}],
        ['a reason that is no text', { reason: 42, shownOwed: 59 }],
        ['the amount shown as text', { reason: REASON, shownOwed: '59' }],
        ['the amount shown as null', { reason: REASON, shownOwed: null }],
    ]) {
        test(`with ${why} is left to the write-off, which settles it`, async () => {
            assert.deepEqual(await problemsOf(body), []);
        });
    }
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe("a write-off behind the application's pipe, or none, is judged by the platform alone", () => {
    clockFrom(FIRST_RUN);

    for (const pipe of [true, false]) {
        const behind = pipe ? 'behind the pipe' : 'without a pipe';

        test(`${behind}, takes a reason at its bound, trimmed, and the amount shown to the cent`, async (t) => {
            const installation = await anInvoiceOfAFormerCustomer();
            const writeOff = await writeOffOverHttp(t, installation, { pipe });
            const reason = 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH);

            const answer = await writeOff({
                reason: ` ${reason}  `,
                shownOwed: installation.invoice.totalGross,
            });

            assert.deepEqual(
                [answer.status, answer.body.entry?.reason, answer.body.entry?.amount],
                [200, reason, installation.invoice.totalGross],
            );
        });

        for (const [why, reason] of [
            ['a character over its bound', 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH + 1)],
            ['of blanks', '   '],
            ['left out', undefined],
            ['that is no text', 42],
        ]) {
            test(`${behind}, refuses a reason ${why} with the platform's own answer, writing nothing`, async (t) => {
                const installation = await anInvoiceOfAFormerCustomer();
                const writeOff = await writeOffOverHttp(t, installation, { pipe });

                const answer = await writeOff({
                    reason,
                    shownOwed: installation.invoice.totalGross,
                });

                assert.deepEqual(
                    [answer.status, answer.body.code, answer.body.params?.max],
                    [
                        422,
                        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID,
                        INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
                    ],
                );
                assert.deepEqual(installation.payments.writeOffs, []);
            });
        }

        for (const [why, shown] of [
            ['a cent less', (owed) => movedBy(owed, -1)],
            ['a cent more', (owed) => movedBy(owed, 1)],
            ['as text', (owed) => String(owed)],
            ['left out', () => undefined],
        ]) {
            test(`${behind}, refuses the amount shown ${why} with what the invoice owes now`, async (t) => {
                const installation = await anInvoiceOfAFormerCustomer();
                const writeOff = await writeOffOverHttp(t, installation, { pipe });
                const owed = installation.invoice.totalGross;

                const answer = await writeOff({ reason: REASON, shownOwed: shown(owed) });

                assert.deepEqual(
                    [answer.status, answer.body.code, answer.body.params?.owed],
                    [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED, owed],
                );
                // SC-UI-033: the page writes the amount it names in the invoice's currency.
                assert.deepEqual(
                    [answer.body.params?.currency, answer.body.moneyParams],
                    ['EUR', ['owed']],
                );
                assert.ok(answer.body.message.includes(`owes ${owed.toFixed(2)} EUR now`));
                assert.deepEqual(installation.payments.writeOffs, []);
            });
        }

        test(`${behind}, refuses an invoice it does not hold, another installation's, as none, writing nothing`, async (t) => {
            const installation = await anInvoiceOfAFormerCustomer();
            const elsewhere = await anInvoiceOfAFormerCustomer();
            const writeOff = await writeOffOverHttp(t, installation, { pipe });

            const answer = await writeOff(
                { reason: REASON, shownOwed: elsewhere.invoice.totalGross },
                `${elsewhere.invoice.id}-elsewhere`,
            );

            assert.deepEqual(
                [answer.status, answer.body.code],
                [404, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND],
            );
            assert.deepEqual(installation.payments.writeOffs, []);
        });
    }

    test('behind the pipe, refuses a field it does not declare, writing nothing', async (t) => {
        const installation = await anInvoiceOfAFormerCustomer();
        const writeOff = await writeOffOverHttp(t, installation);

        const answer = await writeOff({
            reason: REASON,
            shownOwed: installation.invoice.totalGross,
            amount: 1,
        });

        assert.equal(answer.status, 400);
        assert.deepEqual(installation.payments.writeOffs, []);
    });

    test('without a pipe, leaves a field it does not declare unread: what is written off is what is owed', async (t) => {
        const installation = await anInvoiceOfAFormerCustomer();
        const writeOff = await writeOffOverHttp(t, installation, { pipe: false });

        const answer = await writeOff({
            reason: REASON,
            shownOwed: installation.invoice.totalGross,
            amount: 1,
        });

        assert.deepEqual(
            [answer.status, answer.body.entry?.amount],
            [200, installation.invoice.totalGross],
        );
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the write-off route', () => {
    clockFrom(FIRST_RUN);

    test('writes it off and records it under the operator, with the amount, the day, the reason and the collection withdrawn', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, method } = installation;
        await installation.collections.plan({
            invoiceId: invoice.id,
            after: 0,
            gatewayAccount: MAIN_ACCOUNT,
            paymentMethodId: method.id,
            paymentMethodType: 'card',
            customerRef: method.customerRef,
            paymentMethodRef: method.paymentMethodRef,
            invoiceNumber: invoice.number,
            amount: invoice.totalGross,
            currency: 'EUR',
            collectOn: '2026-03-25',
        });
        const logged = [];
        const request = { headers: {} };
        const service = writeOffsOver(installation);
        const writeOffs = {
            writeOff: (invoiceId, body, writtenBy) =>
                service.writeOff(invoiceId, body, writtenBy, WRITTEN_OFF_AT),
        };

        const answer = await aController(writeOffs, logged).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            request,
        );

        const [entry] = installation.payments.writeOffs;
        assert.deepEqual(answer, {
            invoiceId: invoice.id,
            number: invoice.number,
            entry: {
                id: entry.id,
                kind: 'WRITE_OFF',
                amount: invoice.totalGross,
                day: '2026-03-20',
                reason: REASON,
                occasion: null,
            },
            withdrawnCollections: 1,
        });
        assert.equal(entry.recordedBy, 'web:anna@example.com:admin');
        assert.deepEqual(logged, [
            [
                request,
                'SubscriptionInvoice',
                invoice.id,
                INVOICE_WRITTEN_OFF_AUDIT_ACTION,
                {
                    tenantId: 't1',
                    number: invoice.number,
                    entryId: entry.id,
                    amount: invoice.totalGross,
                    currency: 'EUR',
                    day: '2026-03-20',
                    reason: REASON,
                    withdrawnCollections: 1,
                },
            ],
        ]);
    });

    test('records nothing where the write-off is refused', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const logged = [];

        await assert.rejects(
            aController(writeOffsOver(installation), logged).writeOff(
                installation.invoice.id,
                { reason: REASON, shownOwed: 1 },
                { headers: {} },
            ),
            (error) =>
                error.getResponse().code ===
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
        );
        assert.deepEqual(logged, []);
    });

    // @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
    test("writes off and records inside the bypass of the tenants' row-level policy", async () => {
        let bypassed = 0;
        const seen = [];
        const bypass = {
            async runWithBypass(fn) {
                bypassed += 1;
                try {
                    return await fn();
                } finally {
                    bypassed -= 1;
                }
            },
        };
        const installation = await anInvoiceOfAFormerCustomer();
        const service = writeOffsOver(installation);
        const writeOffs = {
            writeOff: (...args) => {
                seen.push(['write-off', bypassed > 0]);
                return service.writeOff(...args);
            },
        };
        const audit = [];

        await aController(writeOffs, audit, bypass).writeOff(
            installation.invoice.id,
            { reason: REASON, shownOwed: installation.invoice.totalGross },
            { headers: {} },
        );

        assert.deepEqual(seen, [['write-off', true]]);
        assert.equal(audit.length, 1);
    });
});

// @requirement SC-ADM-015 — The administration only offers what the application actually has
describe('where the write-off is served', () => {
    const ROUTE = 'POST admin/invoices/:invoiceId/write-off';
    const servedBy = (options) =>
        controllersIn(SaaSiCatModule.forRoot(options))
            .flatMap(handlersOf)
            .map((handler) => handler.route)
            .filter((route) => route === ROUTE);

    test('beside the cancellation where payments are recorded, announced with its audit action', async () => {
        const root = SaaSiCatModule.forRoot(invoicingPlatform());
        const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
        try {
            const manifest = await moduleRef.get(AdminManifestService).getManifest();

            assert.deepEqual(servedBy(invoicingPlatform()), [ROUTE]);
            assert.equal(manifest.capabilities[INVOICE_WRITE_OFF_CAPABILITY], true);
            assert.ok(
                manifest.audit.actions.some(
                    (action) => action.key === INVOICE_WRITTEN_OFF_AUDIT_ACTION,
                ),
                'the audit action the write-off writes is not labelled',
            );
        } finally {
            await moduleRef.close();
        }
    });

    test('nowhere payments are not recorded, nor announced there', async () => {
        const options = invoicingPlatform({ recorded: false });
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(options)],
        }).compile();
        try {
            const manifest = await moduleRef.get(AdminManifestService).getManifest();

            assert.deepEqual(servedBy(options), []);
            assert.equal(manifest.capabilities[INVOICE_WRITE_OFF_CAPABILITY], undefined);
        } finally {
            await moduleRef.close();
        }
    });

    test('nowhere the administration shows no tenants', () => {
        assert.deepEqual(servedBy({ ...invoicingPlatform(), adminResources: false }), []);
    });
});
