// The routes `SaaSiCatModule.forRoot` mounts, read from the module graph it returns.
//
// Walking the graph rather than listing controllers is what lets a check about
// every operator route hold a composer that mounts one later, without anybody
// remembering to add it to a list.

import 'reflect-metadata';

import {
    SAASICAT_PUBLIC_ROUTE_KEY,
    SaaSiCatModule,
    storeSecretsInPlainText,
} from '../../dist/platform/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriberShrinkRepository,
    FakeTenantDeletionRepository,
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
} from '../../dist/testing/index.js';
import { aConfirmationRenderer, aMailbox, aRenderer, anArchive } from './invoice-documents.js';
import { aDeletion } from './installation-mark.js';
import { anExport } from './tenant-data-export.js';
import { ISSUER, invoicingAdapter } from './invoice-run.js';
import { APP_ORIGIN, MAIN_ACCOUNT, ScriptedGateway, paymentsCatalog } from './payments.js';
import { TERMS } from './terms.js';

/** Nest's own metadata keys. */
export const PATH = 'path';
export const METHOD = 'method';
export const GUARDS = '__guards__';
const CONTROLLERS = 'controllers';
const IMPORTS = 'imports';

/** Establishes a caller and nothing else, the way an application's JWT guard does. */
export class SignedInGuard {
    canActivate() {
        return true;
    }
}

const REPO = {};
const PORT = {};

/**
 * The options behind `everythingOn`, for a test that needs to change one of
 * them. Invoices are issued, so they are paid through the gateway: the payments
 * are composed, the invoices collected and what each collection brought
 * recorded.
 */
export function everythingOnOptions(guards = [SignedInGuard]) {
    const persistence = {
        capabilities: {
            transactions: true,
            pessimisticLocking: true,
            rowLevelSecurity: false,
            advisoryLocks: false,
        },
        core: {
            mfa: PORT,
            audit: PORT,
            rlsBypass: PORT,
            transactionRunner: PORT,
            superAdminProvisioning: PORT,
            auditStats: PORT,
            maintenanceWindows: PORT,
            tenantAccessHolds: new FakeTenantAccessHoldRepository(),
            subscriptionEnds: new FakeSubscriptionEndRepository(),
            installationMark: new FakeInstallationMarkRepository(),
            tenantDeletions: new FakeTenantDeletionRepository(),
            subscriberShrinks: new FakeSubscriberShrinkRepository(),
            appliedSettings: PORT,
            termsArchive: PORT,
        },
        catalog: {
            planRepository: REPO,
            bundleRepository: REPO,
            catalogEntryRepository: REPO,
            marketingProjectionRepository: REPO,
            promotionRepository: REPO,
            marketingSettingsRepository: REPO,
        },
        entitlement: {
            subscriptionRepository: REPO,
            planVersionRepository: REPO,
            subscriptionBundleRepository: REPO,
            subscriptionContractRepository: REPO,
            subscriberRepository: REPO,
            // Its start asks whether the database guards a join.
            subscriberJoinRepository: { protectionProblem: async () => null },
            subscriberLedgerRepository: REPO,
            contractConfirmationRepository: REPO,
            contractConfirmationArchive: REPO,
            invoicePaymentLinkRepository: REPO,
        },
        adminResources: { resources: REPO },
        payments: { paymentEventLog: REPO, subscriberPaymentMethodRepository: REPO },
        promo: {
            promoCodeRepository: REPO,
            redemptionRepository: REPO,
            validationLogRepository: REPO,
            subscriptionLookup: REPO,
            revenueAggregator: REPO,
        },
        tenantBilling: {
            subscriptionUsagePort: PORT,
            subscriptionWritePort: PORT,
            usageSnapshotPort: PORT,
            subscriptionNotices: REPO,
            versionRetirements: REPO,
            bundleVersionRetirements: REPO,
            featureWithdrawals: REPO,
        },
    };
    return {
        planCatalog: {
            schemaVersion: 1,
            app: { name: 'Probe', version: '0.0.1' },
            currency: 'EUR',
            // Invoices need a tax adapter, its zone, an issuer, a range and the terms.
            tax: { adapter: 'test-tax' },
            timeZone: 'Europe/Berlin',
            issuer: ISSUER,
            invoicing: { numberPrefix: 'AHP', paymentTermDays: 14 },
            terms: TERMS,
            payments: {
                ...paymentsCatalog().payments,
                invoicePaymentLink: {
                    url: `${APP_ORIGIN}/public/payment-links`,
                    returnUrl: `${APP_ORIGIN}/payment`,
                },
            },
            tenantBilling: {
                cancellationNoticeDays: { monthly: 0, yearly: 0 },
                selfServiceBlockedPlans: { asTarget: [], asSource: [] },
                endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] },
            },
            plans: [],
        },
        controller: { guards },
        discoverySnapshotPath: null,
        persistence,
        adapters: { secretSealer: storeSecretsInPlainText() },
        tax: { adapter: { adapterName: 'test-tax', create: () => invoicingAdapter() } },
        catalog: { featureUiRegistry: {} },
        adminResources: true,
        subscriberJoins: true,
        tenantBilling: {
            authGuards: guards,
            // Tenant billing resolves its guards from its own scope, where an
            // application provides them.
            extraProviders: guards,
            contractFreeze: {
                sourcePort: PORT,
                subscriptionContractRepository: REPO,
                subscriberRepository: REPO,
            },
            chargeJournal: {
                ledgerRepository: REPO,
                invoices: {
                    invoiceRepository: REPO,
                    renderer: aRenderer(),
                    archive: anArchive(),
                    mail: aMailbox(),
                    confirmations: { renderer: aConfirmationRenderer() },
                    includeCron: false,
                    collections: REPO,
                    payments: REPO,
                },
            },
            notices: { port: PORT },
            versionNotices: { includeCron: false },
            subscriptionEnds: { export: anExport(), deletion: aDeletion() },
        },
        payments: {
            gateways: { [MAIN_ACCOUNT]: new ScriptedGateway() },
            // The tenant's payment routes resolve the same guards tenant billing does.
            extraProviders: guards,
        },
        promoCodes: true,
        setup: true,
        adminStats: {
            subscriptionStatsPort: PORT,
            promoCodeStatsPort: PORT,
        },
        subscriptionContract: true,
        tenantManifest: true,
        maintenance: true,
        defaultPlanId: 'STARTER',
    };
}

/** `options` whose file says of no payment link where it leads, so none is served. */
export function withoutPaymentLinks(options) {
    const { invoicePaymentLink: _link, ...payments } = options.planCatalog.payments;
    return { ...options, planCatalog: { ...options.planCatalog, payments } };
}

/**
 * `options` without invoices: neither the blocks in the file nor the wiring, so
 * nothing that serves only beside invoices is composed.
 */
export function withoutInvoicing(options) {
    const { invoicing: _invoicing, ...planCatalog } = withoutPaymentLinks(options).planCatalog;
    const { invoices: _invoices, ...chargeJournal } = options.tenantBilling.chargeJournal;
    return {
        ...options,
        planCatalog,
        tenantBilling: { ...options.tenantBilling, chargeJournal },
    };
}

/**
 * A port that has every method, for services that check their repositories
 * when they are constructed: each answers `null`, except those `own` names. A
 * test that calls one binds its own in its place.
 */
export function answersEverything(own = {}) {
    return new Proxy(own, {
        get: (target, key) => {
            if (key in target) return target[key];
            return typeof key === 'symbol' || key === 'then' ? undefined : async () => null;
        },
    });
}

const ANSWERS_EVERYTHING = answersEverything();

/** The fixture with every port able to construct its service, for a test that compiles it. */
export function bootable(options = everythingOnOptions()) {
    const persistence = Object.fromEntries(
        Object.entries(options.persistence).map(([group, ports]) =>
            group === 'capabilities'
                ? [group, ports]
                : [
                      group,
                      Object.fromEntries(Object.keys(ports).map((k) => [k, ANSWERS_EVERYTHING])),
                  ],
        ),
    );
    return { ...options, persistence };
}

/** Every optional feature on and every port bound, so every composer mounts what it can. */
export function everythingOn(guards = [SignedInGuard]) {
    return SaaSiCatModule.forRoot(everythingOnOptions(guards));
}

/** Every controller class reachable from a module, through dynamic and static imports alike. */
export function controllersIn(root) {
    const seen = new Set();
    const found = new Set();
    const visit = (node) => {
        if (node === null || node === undefined || seen.has(node)) return;
        if (node instanceof Promise || 'forwardRef' in node) return;
        seen.add(node);
        const moduleClass = typeof node === 'function' ? node : node.module;
        const declared = (key) => [
            ...(typeof node === 'function' ? [] : (node[key] ?? [])),
            ...(Reflect.getMetadata(key, moduleClass) ?? []),
        ];
        for (const controller of declared(CONTROLLERS)) found.add(controller);
        for (const imported of declared(IMPORTS)) visit(imported);
    };
    visit(root);
    return [...found];
}

const withoutLeadingSlash = (path) => (path.startsWith('/') ? path.slice(1) : path);

export const pathOf = (controller) =>
    withoutLeadingSlash(String(Reflect.getMetadata(PATH, controller) ?? ''));
export const guardsOf = (controller) => Reflect.getMetadata(GUARDS, controller) ?? [];
export const isPublic = (controller) =>
    Reflect.getMetadata(SAASICAT_PUBLIC_ROUTE_KEY, controller) === true;
export const isOperatorRoute = (controller) =>
    (pathOf(controller) === 'admin' || pathOf(controller).startsWith('admin/')) &&
    !isPublic(controller);

/** Nest's `RequestMethod` enum, by number. */
const VERBS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD', 'SEARCH'];

/**
 * Every route handler a controller declares, as `VERB path` with the
 * controller's path in front, beside the function Nest reads its metadata from.
 */
export function handlersOf(controller) {
    const prototype = controller.prototype;
    return Object.getOwnPropertyNames(prototype)
        .filter((name) => name !== 'constructor')
        .map((name) => ({ name, handler: prototype[name] }))
        .filter(({ handler }) => Reflect.getMetadata(PATH, handler) !== undefined)
        .map(({ name, handler }) => {
            const own = withoutLeadingSlash(String(Reflect.getMetadata(PATH, handler)));
            const path = [pathOf(controller), own].filter(Boolean).join('/');
            const verb = VERBS[Reflect.getMetadata(METHOD, handler) ?? 0];
            return { controller, name, handler, route: `${verb} ${path}` };
        });
}

/** Runs a class-level guard chain the way Nest does, in order, for one caller. */
export async function passes(controller, user) {
    const request = { user, headers: {} };
    const context = {
        switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
        getClass: () => controller,
        getHandler: () => () => undefined,
        getType: () => 'http',
    };
    for (const Guard of guardsOf(controller)) {
        if (!(await new Guard().canActivate(context))) return false;
    }
    return true;
}
