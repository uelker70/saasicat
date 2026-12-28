// The plans page with its editor and its review, mounted by a router as an
// application mounts them, over a server that answers with two plans, the first with a draft.

import { flushPromises } from '@vue/test-utils';
import { defineComponent, type App } from 'vue';
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router';

import { markTransportFailure } from '../../../src/client/admin-error.js';
import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
    SUPER_ADMIN_MANIFEST_KEY,
} from '../../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
} from '../../../src/vue/use-super-admin-i18n.js';
import { manifestIn, type GrantedFeature } from './manifest-of-pages.js';
import { provideStubResources } from './stub-resources.js';

const API = '/api/admin';

const PLAN = { id: 'pl-1', planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1 };
const OTHER_PLAN = { ...PLAN, id: 'pl-2', planKey: 'TEAM', label: 'Team', sortOrder: 2 };

const LIVE = {
    id: 'v-1',
    planId: PLAN.id,
    version: 1,
    features: [],
    bundles: [],
    quotas: {},
    monthlyNet: '10.00',
    yearlyNet: '100.00',
    marketed: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    supersededAt: null,
    changeNote: 'The first one.',
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    endsAt: null,
};

/** A draft with a price no other version has, so what the steps show names it. */
export const DRAFT_PRICE = '1234.00';
const DRAFT = {
    ...LIVE,
    id: 'v-2',
    version: 2,
    monthlyNet: DRAFT_PRICE,
    publishedAt: null,
    validFrom: '2027-01-01T00:00:00.000Z',
};

const OTHER_LIVE = { ...LIVE, id: 'v-9', planId: OTHER_PLAN.id };

/** The parts of a stored version these cases look at; the rest is as the server keeps it. */
export interface StoredVersion {
    id: string;
    planId: string;
    version: number;
    features: string[];
    quotas: Record<string, number>;
    monthlyNet: string;
    yearlyNet: string;
    publishedAt: string | null;
    supersededAt: string | null;
    changeNote: string | null;
    validFrom: string | null;
    validUntil: string | null;
    endsAt: string | null;
    /** What the server adds to the newest version of a plan. */
    isLatestInChain?: boolean;
    subscriptionCount?: number;
}
type StoredPlan = typeof PLAN;

/** What the server holds. A case changes it to say what somebody else did meanwhile. */
export interface PlanServer {
    plans: StoredPlan[];
    versions: StoredVersion[];
    tenantCounts: Record<string, number>;
    /** The features the code declares, with the keys each replaces. */
    declared: { featureKey: string; replaces?: string[] }[];
    /** What the catalogue says of features. */
    featureEntries: { featureKey: string; label: string; plannedOnly?: boolean }[];
    /** The entries of the log, or nothing the server can answer with. */
    audit: object[] | 'unreadable';
}

/** A version of the first plan, or of the plan it names, that differs from its first one in `with`. */
export const storedVersion = (id: string, differs: Partial<StoredVersion> = {}): StoredVersion => ({
    ...LIVE,
    id,
    ...differs,
});

const freshServer = (): PlanServer => ({
    plans: [PLAN, OTHER_PLAN],
    versions: [
        storedVersion(LIVE.id),
        storedVersion(DRAFT.id, DRAFT),
        storedVersion('v-9', OTHER_LIVE),
    ],
    tenantCounts: {},
    declared: [],
    featureEntries: [],
    audit: [],
});

/** What a server answers a request it refuses. */
export interface Refusal {
    status: number;
    body: object | null;
}

/** The request never reached the server. */
export const NO_NETWORK = 'no network';
export type Failure = Refusal | typeof NO_NETWORK;
type Answered = Failure | undefined;

/** What the page may send about a plan or a version. */
type WrittenBody = Partial<StoredPlan> & Partial<StoredVersion>;

/** What reached the server to be written. */
export interface Written {
    write: string;
    body: WrittenBody;
}

const answer = (status: number, body: object | null) => ({
    status,
    ok: status < 400,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
});

function read(server: PlanServer, path: string): object {
    if (path === '/catalog/plans') return server.plans;
    if (path === '/catalog/plans/tenant-counts') return server.tenantCounts;
    if (path === '/discovery') return { features: server.declared, quotas: [] };
    if (path === '/catalog/features') return server.featureEntries;
    const plan = server.plans.find(({ id }) => path === `/catalog/plans/${id}/versions`);
    return plan ? server.versions.filter(({ planId }) => planId === plan.id) : [];
}

const NOT_FOUND: Refusal = { status: 404, body: null };

function write(server: PlanServer, method: string, path: string, body: WrittenBody) {
    const [, , kind, id = '', step] = path.split('/');
    if (kind === 'plans' && step === 'versions') {
        const created = storedVersion('v-new', { publishedAt: null, ...body, planId: id });
        created.version = server.versions.filter(({ planId }) => planId === id).length + 1;
        server.versions = [...server.versions, created];
        return answer(200, { planVersion: created, warnings: [] });
    }
    if (kind === 'plans') {
        if (method === 'POST') {
            const created = { ...PLAN, description: null, ...body, id: 'pl-new' };
            server.plans = [...server.plans, created];
            return answer(200, created);
        }
        const held = server.plans.find((plan) => plan.id === id);
        if (!held) return answer(NOT_FOUND.status, NOT_FOUND.body);
        const changed = { ...held, ...body };
        server.plans = server.plans.flatMap((plan) => {
            if (plan !== held) return [plan];
            return method === 'DELETE' ? [] : [changed];
        });
        return answer(method === 'DELETE' ? 204 : 200, changed);
    }
    const held = server.versions.find((version) => version.id === id);
    if (!held) return answer(NOT_FOUND.status, NOT_FOUND.body);
    const changed = {
        ...held,
        ...(step === 'publish' ? { publishedAt: '2026-12-01T00:00:00.000Z' } : body),
    };
    server.versions = server.versions.flatMap((version) => {
        if (version !== held) return [version];
        return method === 'DELETE' ? [] : [changed];
    });
    if (method === 'DELETE') return answer(204, null);
    return answer(200, step === 'terminate' ? changed : { planVersion: changed, warnings: [] });
}

/** A server that keeps what was written, answers once `writes` lets it, and refuses as told. */
const serverWith =
    (
        { writes = Promise.resolve(), reads, refuses, refusesReading }: PlanAreaSetting,
        server: PlanServer,
        sent: Written[],
    ) =>
    async (url: string, init?: { method?: string; body?: string }) => {
        const method = init?.method ?? 'GET';
        const path = url.slice(API.length);
        const reading = method === 'GET';
        const request = `${method} ${path}`;
        const body: WrittenBody = init?.body ? JSON.parse(init.body) : {};
        if (!reading) {
            await writes;
            sent.push({ write: request, body });
        }
        const refusal = reading ? refusesReading?.(path) : refuses?.(request);
        // What the server held when it was asked, however late the answer arrives.
        const found = reading ? read(server, path) : null;
        if (reading) await reads?.(path);
        // As the platform's own client reports a request that never left.
        if (refusal === NO_NETWORK) throw markTransportFailure(new TypeError('Failed to fetch'));
        if (refusal) return answer(refusal.status, refusal.body);
        return reading ? answer(200, structuredClone(found)) : write(server, method, path, body);
    };

export interface PlanAreaSetting {
    /** The path the application mounts its administration at. */
    base?: string;
    /** What a write waits for before the server answers it. */
    writes?: Promise<void>;
    /** What the answer to a read waits for, named by its address; none lets it pass at once. */
    reads?: (path: string) => Promise<void> | undefined;
    /** The refusal a write is answered with, named by its method and address; none lets it pass. */
    refuses?: (write: string) => Answered;
    /** The same for a read, named by its address. */
    refusesReading?: (path: string) => Answered;
    /** What the server holds beside or in place of the two plans. */
    server?: Partial<PlanServer>;
    /** The language of the interface. */
    locale?: 'de' | 'en';
    /** The currency the manifest names; without it or `granted` there is no manifest. */
    currency?: string;
    /** The features the manifest carries, as they are granted. */
    granted?: GrantedFeature[];
}

/** The application at `path`, its administration made of `children`. */
export async function openPlanArea(
    children: RouteRecordRaw[],
    path: string,
    setting: PlanAreaSetting = {},
) {
    const { base = '/admin' } = setting;
    const server: PlanServer = { ...freshServer(), ...setting.server };
    const sent: Written[] = [];
    const said: { kind: string; message: string }[] = [];
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: base, component: { template: '<router-view />' }, children },
            { path: '/:rest(.*)', component: { template: '<p class="nowhere" />' } },
        ],
    });
    await router.push(path);
    const platform = (app: App) => {
        app.provide(SUPER_ADMIN_ENDPOINTS_KEY, {
            apiBase: API,
            manifestEndpoint: `${API}/manifest`,
            publicBootEndpoint: `${API}/boot`,
        });
        app.provide(SUPER_ADMIN_HTTP_KEY, serverWith(setting, server, sent));
        app.provide(SUPER_ADMIN_I18N_KEY, createSuperAdminI18n({ locale: setting.locale ?? 'en' }));
        const { currency = 'EUR', granted } = setting;
        if (setting.currency || granted)
            app.provide(SUPER_ADMIN_MANIFEST_KEY, () => manifestIn(currency, [], granted));
        app.provide(SUPER_ADMIN_NOTIFY_KEY, (kind: string, message: string) => {
            said.push({ kind, message });
        });
    };
    const wrapper = mountWithQuasar(defineComponent({ template: '<router-view />' }), {
        global: {
            plugins: [router, platform],
            provide: provideStubResources({
                audit: {
                    list: async ({ entity }: { entity: string }) => {
                        if (server.audit === 'unreadable') throw new Error('no log');
                        return server.audit.filter(
                            (entry) => 'entity' in entry && entry.entity === entity,
                        );
                    },
                },
                plans: { list: async () => server.plans },
                planVersions: {
                    listForPlan: async (id: string) =>
                        server.versions.filter(({ planId }) => planId === id),
                },
                versionRetirements: {},
            }),
        },
    });
    await flushPromises();

    return {
        wrapper,
        /** What the server holds now. */
        server,
        /** What reached the server to be written, in order. */
        get written() {
            return sent.map(({ write: request }) => request);
        },
        /** The same with what it carried. */
        sent,
        /** What the page said beside its content. */
        said,
        /** Where the application stands. */
        at: () => router.currentRoute.value.fullPath,
        goTo: async (target: string) => {
            await router.push(target);
            await flushPromises();
        },
        /** The browser's own way back. */
        back: async () => {
            router.back();
            await flushPromises();
        },
        /** The browser's own way forward. */
        forward: async () => {
            router.forward();
            await flushPromises();
        },
    };
}
