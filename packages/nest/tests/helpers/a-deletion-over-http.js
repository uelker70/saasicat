// The administration over HTTP, as `SaaSiCatModule` composes it over the
// in-memory ports of a deletion (`./operator-deletion.js`), for what an
// operator does to a tenant's deletion through its routes. Both platforms an
// installation runs Nest on, with and without the application's own
// `ValidationPipe`, since the platform installs none.
//
// The routes read the clock, so a test sets it (`t.mock.timers`), and the
// second factor is the platform's own over a secret the operator enrolled: a
// code is right, wrong or expired as it would be at a desk.

import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, ValidationPipe } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { generate, generateSecret } from 'otplib';

import { storeSecretsInPlainText } from '../../dist/index.js';
import { SaaSiCatModule } from '../../dist/platform/index.js';
import { FakeSubscriberShrinkRepository } from '../../dist/testing/index.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import { ISSUER } from './invoice-run.js';
import { FakeMaintenanceWindowPort } from './maintenance-windows.js';
import { OPERATOR, TENANT } from './operator-deletion.js';
import { storesNoting } from './tenant-deletion.js';
import { planVersionReads } from './subscription-fixtures.js';
import { anExport } from './tenant-data-export.js';
import { noticeRecord, sendingPort } from './version-notices.js';

/** A second tenant the application has, whose subscription never ended. */
export const OTHER_TENANT = Object.freeze({ id: 't2', slug: 'bauer', name: 'Autohaus Bauer' });

/** The platforms an installation runs Nest on. */
export const PLATFORMS = [
    { name: 'Express', adapter: () => undefined },
    { name: 'Fastify', adapter: () => new FastifyAdapter() },
];

/** What the application may put before every body: nothing, or a pipe of its own. */
export const PIPES = [
    { pipe: 'no ValidationPipe', options: null },
    { pipe: 'a pipe that strips and transforms', options: { whitelist: true, transform: true } },
    {
        pipe: 'a pipe that converts what it can',
        options: {
            whitelist: true,
            transform: true,
            transformOptions: { enableImplicitConversion: true },
        },
    },
];

/** Who asks, by the headers the application's sign-in reads. */
export const PEOPLE = {
    operator: {
        'x-user': OPERATOR.userId,
        'x-role': 'SUPER_ADMIN',
        'x-session-id': OPERATOR.context,
    },
    operatorWithoutFactor: { 'x-user': 'user-new', 'x-role': 'SUPER_ADMIN' },
    support: { 'x-user': 'user-support', 'x-role': 'SUPPORT' },
    itsAdministrator: { 'x-user': 'user-anna', 'x-role': 'TENANT_ADMIN', 'x-tenant': TENANT.id },
    anotherAdministrator: {
        'x-user': 'user-ben',
        'x-role': 'TENANT_ADMIN',
        'x-tenant': OTHER_TENANT.id,
    },
    nobody: {},
};

/**
 * Fills `request.user` from the headers and rejects nobody: the platform's
 * guards decide. It guards the administration's routes and nothing else, so a
 * lock for maintenance, which is asked before them, meets nobody signed in.
 */
export class HeaderAuthGuard {
    canActivate(context) {
        const request = context.switchToHttp().getRequest();
        const { 'x-user': id, 'x-role': platformRole, 'x-tenant': tenantId } = request.headers;
        if (id) {
            const email = id === OPERATOR.userId ? OPERATOR.email : `${id}@example.com`;
            request.user = { id, email, platformRole, tenantId };
        }
        return true;
    }
}
Reflect.decorate([Injectable()], HeaderAuthGuard);

/**
 * The options of `SaaSiCatModule` over `tenant`'s ports (`anInstallation`), the
 * application knowing `known`. `looked` keeps each look at a tenant and each
 * read of a deletion, with whether it was made across tenants.
 */
function optionsOver(
    tenant,
    {
        known,
        looked,
        secrets,
        windows,
        adminResources,
        tenantBilling,
        subscriptions,
        auditQuery,
        scheduledChangesAreMade,
        contractsAreWritten,
    },
) {
    const frame = new AsyncLocalStorage();
    const noting = (what) => looked.push([what, frame.getStore() === 'bypass']);
    const { listAllOf } = tenant.holds;
    tenant.holds.listAllOf = (tenantId, tx) => {
        if (!tx) noting(`reasons of ${tenantId}`);
        return listAllOf.call(tenant.holds, tenantId, tx);
    };
    return {
        adapters: { secretSealer: storeSecretsInPlainText() },
        planCatalog: {
            schemaVersion: 1,
            app: { name: 'Probe' },
            currency: 'EUR',
            vatRate: 19,
            timeZone: 'Europe/Berlin',
            issuer: ISSUER,
            tenantBilling: {
                cancellationNoticeDays: { monthly: 0, yearly: 0 },
                selfServiceBlockedPlans: { asTarget: [], asSource: [] },
                endOfSubscription: { readOnlyDays: 31, reminderDaysBefore: [30, 7] },
            },
            plans: [],
        },
        controller: { guards: [HeaderAuthGuard] },
        discoverySnapshotPath: null,
        persistence: {
            capabilities: {
                transactions: true,
                pessimisticLocking: true,
                rowLevelSecurity: true,
                advisoryLocks: false,
            },
            core: {
                mfa: {
                    getSecret: async (userId) => secrets.get(userId) ?? null,
                    setSecret: async () => {},
                    isEnabled: async (userId) => secrets.has(userId),
                },
                audit: { write: (entry) => tenant.audit.log(entry) },
                ...(auditQuery && {
                    auditQuery: {
                        list(filter) {
                            noting(`${filter.action} of ${filter.tenantId}`);
                            return auditQuery.list(filter);
                        },
                    },
                }),
                rlsBypass: { runWithBypass: (work) => frame.run('bypass', work) },
                transactionRunner: tenant.transactions,
                maintenanceWindows: windows,
                tenantAccessHolds: tenant.holds,
                subscriptionEnds: tenant.ends,
                installationMark: tenant.marks,
                tenantDeletions: tenant.records,
                subscriberShrinks: new FakeSubscriberShrinkRepository(),
            },
            entitlement: {
                subscriberRepository: tenant.subscribers,
                subscriptionRepository: { findByTenantId: async () => null },
                planVersionRepository: { findById: async () => null },
                subscriptionContractRepository: tenant.contracts,
            },
            tenantBilling: {
                subscriptionUsagePort: {
                    async findForTenant(tenantId) {
                        noting(`subscription of ${tenantId}`);
                        return subscriptions.get(tenantId) ?? null;
                    },
                    listCancelled: async () => [],
                    listByIds: (ids) => tenant.subscriptions.listByIds(ids),
                },
                subscriptionWritePort: {},
            },
            adminResources: {
                resources: {
                    async getTenantDetail(slug) {
                        noting(`tenant ${slug}`);
                        return known.get(slug) ?? null;
                    },
                    findTenantsByIds: async () => [],
                    listTenants: async () => [],
                    listUsers: async () => [],
                    listAudit: async () => [],
                    listSubscriptions: async () => [],
                },
            },
        },
        tenantBilling: tenantBilling
            ? {
                  authGuards: [],
                  notices: { port: sendingPort(), record: noticeRecord() },
                  ...(scheduledChangesAreMade && {
                      pendingPlanQueryPort: { findDuePendingPlanChanges: async () => [] },
                  }),
                  ...(contractsAreWritten && {
                      contractFreeze: {
                          sourcePort: {},
                          subscriptionContractRepository: tenant.contracts,
                          subscriberRepository: tenant.subscribers,
                      },
                      planRepository: planVersionReads(),
                  }),
                  subscriptionEnds: {
                      export: anExport(),
                      deletion: {
                          installation: THIS_INSTALLATION,
                          erasers: storesNoting(tenant.calls, ['files', 'data'], {
                              // The store that holds the tenant itself: with it erased, the
                              // application no longer has one.
                              data: { erase: () => known.delete(TENANT.slug) },
                          }),
                          keep: {
                              keep: () => {
                                  tenant.askedToKeep += 1;
                                  return tenant.answer();
                              },
                          },
                          subscribers: tenant.subscribers,
                      },
                  },
              }
            : undefined,
        adminResources,
        maintenance: true,
    };
}

/**
 * `tenant` (`anInstallation`) behind the administration's routes, listening
 * until `t` ends. `on` is one of `PLATFORMS`, `pipe` the options of the
 * application's `ValidationPipe`, none unless given. `subscriptions` holds the
 * subscription of a tenant by its id, and `auditQuery` reads the audit log back;
 * without them no tenant has one, and the log is not read. A run makes the changes
 * subscribers schedule where `scheduledChangesAreMade`, and the platform writes the
 * contracts where `contractsAreWritten`; it reads them either way.
 */
export async function administrationOver(
    t,
    tenant,
    {
        on = PLATFORMS[0],
        pipe = null,
        adminResources = true,
        tenantBilling = true,
        subscriptions = new Map(),
        auditQuery = null,
        scheduledChangesAreMade = false,
        contractsAreWritten = false,
    } = {},
) {
    const known = new Map([TENANT, OTHER_TENANT].map((one) => [one.slug, { ...one }]));
    const looked = [];
    const secrets = new Map([[OPERATOR.userId, generateSecret()]]);
    const windows = new FakeMaintenanceWindowPort();
    const root = SaaSiCatModule.forRoot(
        optionsOver(tenant, {
            known,
            looked,
            secrets,
            windows,
            adminResources,
            tenantBilling,
            subscriptions,
            auditQuery,
            scheduledChangesAreMade,
            contractsAreWritten,
        }),
    );
    const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
    const app = moduleRef.createNestApplication(on.adapter(), { logger: false });
    if (pipe) app.useGlobalPipes(new ValidationPipe(pipe));
    await app.listen(0, '127.0.0.1');
    t.after(() => app.close());
    const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    /** The operator's code as of `ago` milliseconds before now. */
    const codeFrom = (ago = 0) =>
        generate({
            secret: secrets.get(OPERATOR.userId),
            epoch: Math.floor((Date.now() - ago) / 1000),
        });
    /** What came back of a request, its body read as JSON. */
    async function answerOf(response) {
        const text = await response.text();
        return { status: response.status, body: text === '' ? null : JSON.parse(text) };
    }
    const read = async (path, as = PEOPLE.operator) =>
        answerOf(await fetch(`${base}/admin/${path}`, { headers: as }));
    /** Posts `body` as JSON, or `raw` as it is. */
    async function post(path, { as = PEOPLE.operator, code, body, raw } = {}) {
        const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
        const headers = {
            ...as,
            ...(code !== undefined && { 'x-mfa-code': code }),
            ...(sent !== undefined && { 'content-type': 'application/json' }),
        };
        return answerOf(
            await fetch(`${base}/admin/${path}`, { method: 'POST', headers, body: sent }),
        );
    }
    const deletion = (slug) => `tenants/${slug}/deletion`;
    return {
        moduleRef,
        known,
        looked,
        windows,
        codeFrom,
        preview: ({ slug = TENANT.slug, ...sent } = {}) => post(`${deletion(slug)}/preview`, sent),
        confirm: async ({ slug = TENANT.slug, code, ...sent } = {}) =>
            post(deletion(slug), { code: code ?? (await codeFrom()), ...sent }),
        read: () => read(deletion(TENANT.slug)),
        changesNotMade: ({ slug = TENANT.slug, as } = {}) =>
            read(`tenants/${slug}/changes-not-made`, as),
        readOfSubscriber: (id) => read(`subscribers/${id}/deletions`),
    };
}
