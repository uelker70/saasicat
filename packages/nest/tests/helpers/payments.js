// A payment gateway and the two payment stores, in memory, for tests whose
// subject is what the platform does with a gateway: its callbacks, the claim
// and the effect on one transaction, and the payment method it confirms.
//
// The stores keep their rows in a form `RollbackRunner` can put back, so a
// handler that throws takes its claim and its writes with it — the property
// the persistence contract checks against PostgreSQL.

import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
    PaymentCallbackRejectedError,
    paymentMethodTypesInUseOf,
    refuseForeignPaymentMethodReference,
    subscriberPaymentMethodColumns,
} from '@saasicat/core';

import { PlanCatalogModule, TAX_TREATMENTS_TOKEN } from '../../dist/billing/index.js';
import { storeSecretsInPlainText } from '../../dist/index.js';
import {
    PaymentCallbackService,
    PaymentWebhookController,
    PaymentsModule,
    TenantBillingDetailsController,
    TenantPaymentMethodController,
} from '../../dist/payments/index.js';
import { SaaSiCatModule } from '../../dist/platform/index.js';
import { SubscriberService } from '../../dist/subscriber/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriberRepository,
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
    FakeSubscriberShrinkRepository,
    FakeTenantDeletionRepository,
} from '../../dist/testing/index.js';
import { aDeletion } from './installation-mark.js';
import { ISSUER } from './invoice-run.js';
import { anExport } from './tenant-data-export.js';
import { noticeRecord, sendingPort } from './version-notices.js';

/** The account every test takes payment methods at, unless it names another. */
export const MAIN_ACCOUNT = 'stripe-main';

/** The origin the tests' applications run at, and the only one they return to. */
export const APP_ORIGIN = 'https://app.example';

/** The reversal periods every test's file names, unless it names others. */
export const REVERSAL_DAYS = { card: 120, sepa_debit: 397 };

/** A catalogue with `payments`, and nothing else a payment test reads. */
export function paymentsCatalog(
    payments = {
        newPaymentMethods: MAIN_ACCOUNT,
        accounts: { [MAIN_ACCOUNT]: { provider: 'stripe', methods: ['card', 'sepa_debit'] } },
    },
) {
    return {
        schemaVersion: 1,
        app: { name: 'Test App' },
        currency: 'EUR',
        vatRate: 19,
        plans: [],
        // A sign-up concludes a contract, which names the issuer.
        issuer: ISSUER,
        payments: { returnUrlOrigins: [APP_ORIGIN], reversalDays: REVERSAL_DAYS, ...payments },
    };
}

const SIGNATURE_HEADER = 'x-test-signature';
const SIGNED = 'signed-by-the-gateway';

/** A gateway that records what it was asked, and reads the callbacks `signedCallback` builds. */
export class ScriptedGateway {
    constructor(provider = 'stripe') {
        this.provider = provider;
        this.setups = [];
        /** What a session reports as the last moment it can be confirmed; set it where a test reads it. */
        this.confirmableUntil = null;
        /** Set to an error to make the next start fail, as a gateway that is down does. */
        this.failNextStart = null;
        /** Every collection requested, as it was sent. */
        this.collections = [];
        /** Every question about an attempt, as it was asked. */
        this.asked = [];
        /**
         * The answers the next collections get, in turn: an outcome, an error
         * — a request that never arrived —, `lostAfter(outcome)` — one the
         * gateway made and whose answer did not come back —, or `hanging` —
         * one that never answers. Without one, a collection succeeds.
         */
        this.answers = [];
        /** What the gateway holds, by attempt key, which a question finds. */
        this.held = new Map();
        /**
         * What became of each page, by its reference: an outcome, `ended`,
         * `open`, or an error to throw. One nothing is said of is still open.
         */
        this.pageAnswers = new Map();
        /** Every page asked for, as it was sent. */
        this.pagesOpened = [];
        /**
         * The answers the next pages asked for get, in turn: what differs from
         * a page open for a day, an error — the gateway refused —, `hanging`,
         * or a promise of one of them. Without one, the page opens.
         */
        this.openings = [];
        /** Every question about a page, as it was asked. */
        this.askedPages = [];
        /** The customers forgotten, and the answers the next calls to forget get, in turn. */
        this.forgotten = [];
        this.forgetAnswers = [];
    }

    async collect(input) {
        this.collections.push(structuredClone(input));
        const answer = this.answers.shift() ?? {
            status: 'succeeded',
            paymentRef: `pi_${this.collections.length}`,
            amountCents: input.amountCents,
            currency: input.currency,
            paymentMethodType: input.type,
        };
        if (answer === hanging) return new Promise(() => {});
        if (answer instanceof Error) throw answer;
        // A repeat under a key the gateway holds is the same request: it
        // answers what the first one made, and makes nothing new.
        const made = this.held.get(input.attemptKey);
        if (made) return made;
        if (answer.lost) {
            this.held.set(input.attemptKey, answer.lost);
            throw new Error('the connection was reset before the answer arrived');
        }
        this.held.set(input.attemptKey, answer);
        return answer;
    }

    async findCollection(input) {
        this.asked.push(structuredClone(input));
        return this.held.get(input.attemptKey) ?? null;
    }

    async openInvoicePaymentPage(input) {
        this.pagesOpened.push(structuredClone(input));
        const pageRef = `cs_page_${this.pagesOpened.length}`;
        const answer = await this.openings.shift();
        if (answer === hanging) return new Promise(() => {});
        if (answer instanceof Error) throw answer;
        return {
            pageRef,
            url: `https://gateway.example/pay/${pageRef}`,
            payableUntil: new Date(Date.now() + 24 * 60 * 60_000),
            ...answer,
        };
    }

    async findInvoicePaymentPage(input) {
        this.askedPages.push(structuredClone(input));
        const answer = this.pageAnswers.get(input.pageRef) ?? { status: 'open' };
        if (answer === hanging) return new Promise(() => {});
        if (answer instanceof Error) throw answer;
        return answer;
    }

    /**
     * Forgets a customer: recorded in `forgotten`, unless `forgetAnswers` holds
     * an error for this call, which is thrown and leaves the customer there.
     */
    async forgetCustomer(input) {
        const answer = this.forgetAnswers.shift();
        if (answer instanceof Error) throw answer;
        this.forgotten.push(structuredClone(input));
    }

    async startPaymentMethodSetup(input) {
        if (this.failNextStart) {
            const failure = this.failNextStart;
            this.failNextStart = null;
            throw failure;
        }
        this.setups.push(structuredClone(input));
        const n = this.setups.length;
        return {
            sessionRef: `cs_${n}`,
            redirectUrl: `https://gateway.example/form/cs_${n}`,
            customerRef: input.holder.customerRef ?? `cus_${n}`,
            confirmableUntil: this.confirmableUntil,
        };
    }

    async readCallback({ body, headers }) {
        if (headers[SIGNATURE_HEADER] !== SIGNED) {
            throw new PaymentCallbackRejectedError('no valid test signature');
        }
        const event = JSON.parse(Buffer.from(body).toString('utf8'));
        return { ...event, occurredAt: new Date(event.occurredAt) };
    }
}

/** An answer to a collection that never comes. */
export const hanging = Symbol('hanging');

/** A collection the gateway made, whose answer was lost on the way back. */
export const lostAfter = (outcome) => ({ lost: outcome });

/**
 * What a provider's SDK throws when it refuses the account's keys: its own
 * status and a message meant for the operator, shaped as Stripe's errors are.
 */
export function providerRefusal() {
    return Object.assign(new Error('Invalid API Key provided: sk_test_****1234'), {
        type: 'StripeAuthenticationError',
        statusCode: 401,
        requestId: 'req_refused',
    });
}

/** The callback a gateway sends for `event`, as the webhook route receives it. */
export function signedCallback(event) {
    return { body: Buffer.from(JSON.stringify(event)), headers: { [SIGNATURE_HEADER]: SIGNED } };
}

/** The same callback, with the signature of somebody who is not the gateway. */
export function forgedCallback(event) {
    return { body: Buffer.from(JSON.stringify(event)), headers: { [SIGNATURE_HEADER]: 'forged' } };
}

/** A confirmed card for `subject`, from the session `sessionRef`. */
export function confirmation({
    eventId,
    sessionRef,
    subject,
    paymentMethodRef = 'pm_card_1',
    customerRef = 'cus_1',
    occurredAt = '2026-09-15T10:00:00.000Z',
}) {
    return {
        kind: 'payment-method-confirmed',
        eventId,
        occurredAt,
        sessionRef,
        subject,
        paymentMethod: {
            type: 'card',
            brand: 'visa',
            last4: '4242',
            expiryMonth: 12,
            expiryYear: 2030,
            country: 'DE',
            bankCode: null,
            mandateReference: null,
            customerRef,
            paymentMethodRef,
        },
    };
}

export class MemoryPaymentEventLog {
    constructor() {
        this.claims = [];
    }

    snapshot() {
        return structuredClone(this.claims);
    }

    restore(claims) {
        this.claims = claims;
    }

    async claim(claim, tx) {
        if (tx === undefined) throw new Error('a gateway event was claimed outside a transaction');
        const confirmation = claim.kind === 'payment-method-confirmed';
        const taken = this.claims.some(
            (held) =>
                held.gatewayAccount === claim.gatewayAccount &&
                (held.eventId === claim.eventId ||
                    // One session is confirmed once, as the partial unique index
                    // in sql/constraints.postgres.sql holds it. A claim without
                    // a session collides with nothing: nulls are distinct there.
                    (confirmation &&
                        held.kind === 'payment-method-confirmed' &&
                        claim.sessionId != null &&
                        held.sessionId === claim.sessionId)),
        );
        if (taken) return false;
        this.claims.push(structuredClone(claim));
        return true;
    }

    async releaseSession(gatewayAccount, eventId, tx) {
        if (tx === undefined) throw new Error('a session was released outside a transaction');
        const held = this.claims.find(
            (claim) => claim.gatewayAccount === gatewayAccount && claim.eventId === eventId,
        );
        if (held) held.sessionId = null;
    }
}

export class MemoryPaymentMethods {
    constructor() {
        this.rows = [];
        this.setups = [];
        this.writes = [];
    }

    snapshot() {
        return structuredClone({ rows: this.rows, setups: this.setups });
    }

    restore({ rows, setups }) {
        this.rows = rows;
        this.setups = setups;
    }

    async recordSetup(data) {
        if (
            this.setups.some(
                (s) => s.gatewayAccount === data.gatewayAccount && s.sessionRef === data.sessionRef,
            )
        ) {
            throw new Error(`session ${data.sessionRef} already has a setup`);
        }
        this.setups.push({ ...data, completedAt: null });
    }

    async completeSetup(match, completedAt) {
        const setup = this.setups.find(
            (s) =>
                s.gatewayAccount === match.gatewayAccount &&
                s.sessionRef === match.sessionRef &&
                s.subscriberId === match.subscriberId &&
                s.completedAt === null,
        );
        if (!setup) return false;
        setup.completedAt = completedAt;
        return true;
    }

    async recordConfirmed(data, tx) {
        this.writes.push({ paymentMethodRef: data.paymentMethodRef, tx });
        const recorded = this.rows.find(
            (row) =>
                row.gatewayAccount === data.gatewayAccount &&
                row.paymentMethodRef === data.paymentMethodRef,
        );
        if (recorded) {
            refuseForeignPaymentMethodReference(recorded, data.subscriberId);
            return { method: structuredClone(recorded), outcome: 'already-recorded' };
        }
        const active = this.rows.find(
            (row) => row.subscriberId === data.subscriberId && row.status === 'ACTIVE',
        );
        const row = {
            ...subscriberPaymentMethodColumns(data),
            id: `payment-method-${this.rows.length + 1}`,
            createdAt: new Date(),
        };
        if (active && active.confirmedAt > data.confirmedAt) {
            this.rows.push({ ...row, status: 'REPLACED', replacedAt: active.confirmedAt });
            return { method: structuredClone(this.rows.at(-1)), outcome: 'superseded' };
        }
        if (active) Object.assign(active, { status: 'REPLACED', replacedAt: data.confirmedAt });
        this.rows.push({ ...row, status: 'ACTIVE', replacedAt: null });
        return { method: structuredClone(this.rows.at(-1)), outcome: 'activated' };
    }

    async findActive(subscriberId) {
        const row = this.rows.find((r) => r.subscriberId === subscriberId && r.status === 'ACTIVE');
        return row ? structuredClone(row) : null;
    }

    async findByIds(ids) {
        return this.rows.filter((r) => ids.includes(r.id)).map((r) => structuredClone(r));
    }

    async findByReference(reference) {
        const row = this.rows.find(
            (r) =>
                r.subscriberId === reference.subscriberId &&
                r.gatewayAccount === reference.gatewayAccount &&
                r.paymentMethodRef === reference.paymentMethodRef,
        );
        return row ? structuredClone(row) : null;
    }

    async accountsInUse() {
        return [
            ...new Set(this.rows.filter((r) => r.status === 'ACTIVE').map((r) => r.gatewayAccount)),
        ];
    }

    async typesInUse() {
        return paymentMethodTypesInUseOf(
            this.rows.filter((r) => r.status === 'ACTIVE').map((r) => r.type),
        );
    }
}

/** A transaction runner that puts the stores it was given back when its callback throws. */
export class RollbackRunner {
    constructor(stores) {
        this.stores = stores;
        this.opened = 0;
    }

    async run(fn) {
        const snapshots = this.stores.map((store) => store.snapshot());
        const tx = { transaction: ++this.opened };
        try {
            return await fn(tx);
        } catch (error) {
            this.stores.forEach((store, i) => store.restore(snapshots[i]));
            throw error;
        }
    }
}

/** Lets every request through: the authentication a test is not about. */
export class AllowAll {
    canActivate() {
        return true;
    }
}

const openApps = [];

/** Closes every app `paymentsApp` built; register it with `afterEach`. */
export async function closePaymentsApps() {
    for (const app of openApps.splice(0)) await app.close();
}

/** The payments module on its own, with tenant routes, over in-memory stores. */
export async function paymentsApp(options) {
    const { moduleRef: app, gateway, log, methods, subscribers } = await paymentsModule(options);
    await app.init();
    openApps.push(app);
    return {
        app,
        gateway,
        log,
        methods,
        callbacks: app.get(PaymentCallbackService),
        routes: app.get(TenantPaymentMethodController),
        details: app.get(TenantBillingDetailsController),
        webhook: app.get(PaymentWebhookController),
        subscribers,
    };
}

/** The header `paymentsOverHttp` reads the requesting tenant from. */
export const TENANT_HEADER = 'x-test-tenant';

/** Signs the request in as an administrator of the tenant `TENANT_HEADER` names. */
class TenantFromHeader {
    canActivate(context) {
        const request = context.switchToHttp().getRequest();
        request.user = { tenantId: request.headers[TENANT_HEADER], role: 'TENANT_ADMIN' };
        return true;
    }
}

/**
 * The payments module of `paymentsApp`, served over HTTP behind the global
 * `ValidationPipe` an application installs, set as strictly as a consumer sets
 * it: `whitelist`, `forbidNonWhitelisted` and `transform`. The request's tenant
 * is the one `TENANT_HEADER` names. Closed by `closePaymentsApps`.
 */
export async function paymentsOverHttp(options) {
    const { moduleRef, subscribers } = await paymentsModule({
        ...options,
        authGuards: [new TenantFromHeader()],
    });
    const app = moduleRef.createNestApplication(undefined, { logger: false });
    app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    openApps.push(app);
    const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    return { base, subscribers };
}

async function paymentsModule({
    catalog = paymentsCatalog(),
    gateways,
    authGuards = [new AllowAll()],
    billingPermissionGuards,
    methods = new MemoryPaymentMethods(),
    subscribers = new FakeSubscriberRepository(),
    extraProviders,
    taxAdapter,
    billingDetails,
} = {}) {
    const gateway = new ScriptedGateway();
    const log = new MemoryPaymentEventLog();
    const moduleRef = await Test.createTestingModule({
        imports: [
            // Global, as the platform composes it: the subscribers ask it for the
            // tax adapter from inside the payments module.
            PlanCatalogModule.forRootWithCatalog(catalog, { global: true, taxAdapter }),
            PaymentsModule.forRoot({
                gateways:
                    gateways ??
                    Object.fromEntries(
                        Object.keys(catalog.payments?.accounts ?? {}).map((name) => [
                            name,
                            name === MAIN_ACCOUNT ? gateway : new ScriptedGateway(),
                        ]),
                    ),
                paymentEventLog: log,
                subscriberPaymentMethodRepository: methods,
                subscriberRepository: subscribers,
                transactionRunner: new RollbackRunner([log, methods]),
                tenantRoutes: { authGuards, billingPermissionGuards, billingDetails },
                extraProviders,
            }),
        ],
    }).compile();
    return {
        moduleRef,
        gateway,
        log,
        methods,
        subscribers: new SubscriberService(
            subscribers,
            catalog,
            moduleRef.get(TAX_TREATMENTS_TOKEN),
        ),
    };
}

/** The persistence bundle `composedPlatform` hands the platform: only what its composition reads. */
export function composablePersistence() {
    return {
        capabilities: {
            transactions: true,
            pessimisticLocking: true,
            rowLevelSecurity: false,
            advisoryLocks: false,
        },
        core: {
            tenantAccessHolds: new FakeTenantAccessHoldRepository(),
            subscriptionEnds: new FakeSubscriptionEndRepository(),
            installationMark: new FakeInstallationMarkRepository(),
            tenantDeletions: new FakeTenantDeletionRepository(),
            subscriberShrinks: new FakeSubscriberShrinkRepository(),
            mfa: {},
            audit: {},
            rlsBypass: {},
            transactionRunner: {},
        },
        entitlement: {
            subscriptionRepository: {},
            planVersionRepository: {},
            subscriberRepository: {},
        },
        tenantBilling: { subscriptionUsagePort: {}, subscriptionWritePort: {} },
        payments: { paymentEventLog: {}, subscriberPaymentMethodRepository: {} },
    };
}

/**
 * `SaaSiCatModule.forRoot` as an application with tenant billing calls it —
 * the dynamic module it composes, not booted. `tenantBilling` is merged into
 * the options every such application needs, and `null` leaves tenant billing
 * out; `payments` is passed as given.
 */
export function composedPlatform({
    tenantBilling = {},
    payments,
    persistence = composablePersistence(),
} = {}) {
    return SaaSiCatModule.forRoot({
        adapters: { secretSealer: storeSecretsInPlainText() },
        planCatalog: paymentsCatalog(),
        controller: { guards: [AllowAll] },
        persistence,
        tenantBilling:
            tenantBilling === null
                ? undefined
                : {
                      authGuards: [AllowAll],
                      notices: { port: sendingPort(), record: noticeRecord() },
                      subscriptionEnds: { export: anExport(), deletion: aDeletion() },
                      ...tenantBilling,
                  },
        payments,
    });
}

/** The payments module `composedPlatform` composed, or `undefined`. */
export const paymentsModuleOf = (dyn) =>
    dyn.imports.find((imported) => imported?.module?.name === 'PaymentsModule');

/** The modules of the tree `dyn` composed that mount `controller`. */
export function modulesMounting(dyn, controller, seen = new Set()) {
    const mounting = [];
    for (const imported of dyn.imports ?? []) {
        if (!imported?.module || seen.has(imported)) continue;
        seen.add(imported);
        if ((imported.controllers ?? []).includes(controller)) mounting.push(imported);
        mounting.push(...modulesMounting(imported, controller, seen));
    }
    return mounting;
}

/** How many modules of the tree `dyn` composed mount `controller`. */
export const mountsOf = (dyn, controller) => modulesMounting(dyn, controller).length;

/** The application's module that provides the guard class its tenant routes name. */
const ALLOW_ALL_MODULE = {
    module: class AllowAllModule {},
    providers: [AllowAll],
    exports: [AllowAll],
};

/**
 * The billing details as `SaaSiCatModule.forRoot` mounts them for an
 * application with tenant billing and no payment gateway, booted over an
 * in-memory subscriber store: `tenantBilling` as `composedPlatform` takes it.
 */
export async function billingDetailsWithoutPayments({ tenantBilling } = {}) {
    const catalog = paymentsCatalog();
    const subscribers = new FakeSubscriberRepository();
    const persistence = composablePersistence();
    persistence.entitlement.subscriberRepository = subscribers;
    const composed = composedPlatform({
        tenantBilling: { imports: [ALLOW_ALL_MODULE], ...tenantBilling },
        persistence,
    });
    const [mounted] = modulesMounting(composed, TenantBillingDetailsController);
    if (!mounted) throw new Error('the platform mounted no billing details');
    const app = await Test.createTestingModule({
        imports: [PlanCatalogModule.forRootWithCatalog(catalog, { global: true }), mounted],
    }).compile();
    await app.init();
    openApps.push(app);
    return {
        details: app.get(TenantBillingDetailsController),
        subscribers: new SubscriberService(subscribers, catalog, app.get(TAX_TREATMENTS_TOKEN)),
    };
}
