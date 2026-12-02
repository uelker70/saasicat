// The whole platform with invoices on, as `SaaSiCatModule.forRoot` starts it:
// a tax adapter, an issuer, the record of the applied settings, the file's
// `invoicing` block and the application's wiring of `invoices`, each of which a
// test can leave out or replace.

import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { documentOperationsOf } from '@saasicat/core';

import { SaaSiCatModule } from '../../dist/platform/index.js';
import { FakeAppliedSettingsPort } from './applied-settings-port.js';
import { aConfirmationRenderer, aMailbox, aRenderer, anArchive } from './invoice-documents.js';
import { ISSUER } from './invoice-run.js';
import { answersEverything, bootable, everythingOnOptions } from './operator-routes.js';
import {
    MAIN_ACCOUNT,
    MemoryPaymentEventLog,
    MemoryPaymentMethods,
    ScriptedGateway,
    paymentsCatalog,
} from './payments.js';
import { MemorySubscriberPayments } from './subscriber-payments.js';

export const INVOICING = { numberPrefix: 'AHP', paymentTermDays: 14 };

/** The invoices already issued live under `prefixes`, as far as the start asks. */
export const invoicesUnder = (...prefixes) => ({
    listIssuedNumberPrefixes: async () => prefixes,
    issuedOperations: async () => documentOperationsOf(prefixes.map(() => false)),
});

/**
 * The invoices already issued under the configured prefix, as far as the start
 * asks: each `true` one issued in a test operation, each `false` one issued live.
 */
export const invoicesIssuedIn = (...testOperations) => ({
    listIssuedNumberPrefixes: async () =>
        testOperations.length > 0 ? [INVOICING.numberPrefix] : [],
    issuedOperations: async () => documentOperationsOf(testOperations),
});

/**
 * The bundle's record of the confirmations, rendered in the operations
 * `testOperations` say, as far as the start asks.
 */
export const confirmationsMadeIn = (...testOperations) =>
    answersEverything({ recordedOperations: async () => documentOperationsOf(testOperations) });

/**
 * What the application wires for invoices: the repository, the ports of their
 * documents, and the renderer of the contracts' confirmations, whose record
 * and archive the platform takes from the persistence bundle.
 */
export const wiredInvoices = (overrides = {}) => ({
    invoiceRepository: invoicesUnder(),
    renderer: aRenderer(),
    archive: anArchive(),
    mail: aMailbox(),
    confirmations: { renderer: aConfirmationRenderer() },
    includeCron: false,
    ...overrides,
});

/**
 * The options of an installation whose file names `invoicing` and whose tenant
 * billing wires `invoices`, beside a tax adapter, an issuer and the record of
 * the applied settings, unless told otherwise. `payments` is whether it takes
 * payment methods: `'wired'` — the file names an account and the platform
 * composes the payments beside it, and the invoices are collected, as an
 * installation that issues invoices has to —, `'none'`,
 * `'uncollected'`, where they are composed and nothing collects the invoices,
 * or `'unread'`, where the file names the account and nothing composes them.
 * `notices: false` takes the record of subscriber notices out of the
 * persistence bundle the platform reads it from, and `recorded: false` the
 * record of what the collections brought.
 */
export function invoicingPlatform({
    invoicing = INVOICING,
    invoices = wiredInvoices(),
    tax = true,
    issuer = ISSUER,
    record = true,
    payments = 'wired',
    notices = true,
    recorded = true,
} = {}) {
    // Everything on composes the payments; each mode below composes what it names.
    const { payments: _composed, ...options } = everythingOnOptions();
    const { payments: _stored, ...persistence } = options.persistence;
    const {
        tax: _tax,
        timeZone: _zone,
        issuer: _issuer,
        invoicing: _invoicing,
        payments: _accounts,
        ...file
    } = options.planCatalog;
    // Version notices check their ports when the application starts, which
    // this fixture binds only far enough to compile; they are not the subject.
    const { versionNotices: _notices, ...tenantBilling } = options.tenantBilling;
    const { invoices: _invoices, ...journal } = tenantBilling.chargeJournal;
    const planCatalog = {
        ...file,
        ...(tax ? { tax: { adapter: 'test-tax' }, timeZone: 'Europe/Berlin' } : { vatRate: 19 }),
        ...(issuer ? { issuer } : {}),
        ...(invoicing ? { invoicing } : {}),
    };
    const composed = bootable({
        ...options,
        persistence,
        planCatalog,
        // Nothing to discover in a fixture whose ports answer nothing.
        catalog: { ...options.catalog, autoSyncDiscoveryAtBoot: false },
        tax: tax ? options.tax : undefined,
        tenantBilling: {
            ...tenantBilling,
            chargeJournal: { ...journal, ...(invoices ? { invoices } : {}) },
        },
    });
    // The bypass frame as an adapter without row-level security binds it: it
    // calls through, because the start reads the issued invoices through it.
    composed.persistence.core.rlsBypass = { runWithBypass: (fn) => fn() };
    // Nothing was confirmed yet, as the start reads the confirmations.
    composed.persistence.entitlement.contractConfirmationRepository = confirmationsMadeIn();
    // A record that has kept nothing yet: the first start that names an issuer.
    composed.persistence.core.appliedSettings = record ? new FakeAppliedSettingsPort() : undefined;
    if (!notices) composed.persistence.tenantBilling.subscriptionNotices = undefined;
    if (payments !== 'none') composed.planCatalog.payments = paymentsCatalog().payments;
    if ((payments === 'wired' || payments === 'unread') && invoices) {
        composed.tenantBilling.chargeJournal.invoices = {
            ...composed.tenantBilling.chargeJournal.invoices,
            // No attempt is open, so no account has to stay for one and no
            // payment method needs its reversal period for one.
            collections: { accountsInUse: async () => [], typesInUse: async () => [] },
        };
    }
    if (payments === 'wired' || payments === 'uncollected') {
        composed.payments = {
            gateways: { [MAIN_ACCOUNT]: new ScriptedGateway() },
            // The tenant's payment routes resolve the same guards tenant billing does.
            extraProviders: composed.tenantBilling.extraProviders,
        };
        composed.persistence.payments = {
            paymentEventLog: new MemoryPaymentEventLog(),
            subscriberPaymentMethodRepository: new MemoryPaymentMethods(),
        };
        composed.persistence.entitlement.subscriberPaymentRepository =
            payments === 'wired' && recorded ? new MemorySubscriberPayments([]) : undefined;
    }
    return composed;
}

/** The platform compiled and initialised, as an application starts. */
export async function started(options) {
    const moduleRef = await Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(options)],
    }).compile();
    await moduleRef.init();
    return moduleRef;
}

/** The message a start that fails throws. */
export async function refusal(options) {
    try {
        const moduleRef = await started(options);
        await moduleRef.close();
    } catch (error) {
        return error.message;
    }
    assert.fail('the installation started');
}
