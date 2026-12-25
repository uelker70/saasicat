// The plans page with its editor and its review, mounted by a router as an
// application mounts them, over a server that answers with two plans, the first with a draft.

import { flushPromises } from '@vue/test-utils';
import { defineComponent, type App } from 'vue';
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router';

import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
} from '../../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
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

const VERSIONS = new Map<string, object[]>([
    [PLAN.id, [LIVE, DRAFT]],
    [OTHER_PLAN.id, [OTHER_LIVE]],
]);

const ANSWERS = new Map<string, object>([
    [`${API}/catalog/plans`, [PLAN, OTHER_PLAN]],
    ...[...VERSIONS].map(
        ([id, versions]) => [`${API}/catalog/plans/${id}/versions`, versions] as const,
    ),
    [`${API}/catalog/plans/tenant-counts`, {}],
]);

/** What a server answers a write it refuses with. */
export interface Refusal {
    status: number;
    body: { code: string; message: string };
}

const answer = (status: number, body: object) => ({
    status,
    ok: status < 400,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
});

/** A server that keeps what was written, answers once `writes` lets it, and refuses as told. */
const serverWith =
    ({ writes = Promise.resolve(), refuses }: PlanAreaSetting, written: string[]) =>
    async (url: string, init?: { method?: string }) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET') return answer(200, ANSWERS.get(url) ?? []);
        await writes;
        const write = `${method} ${url.slice(API.length)}`;
        written.push(write);
        const refusal = refuses?.(write);
        if (refusal) return answer(refusal.status, refusal.body);
        return answer(200, { planVersion: DRAFT, warnings: [] });
    };

export interface PlanAreaSetting {
    /** The path the application mounts its administration at. */
    base?: string;
    /** What a write waits for before the server answers it. */
    writes?: Promise<void>;
    /** The refusal a write is answered with, named by its method and address; none lets it pass. */
    refuses?: (write: string) => Refusal | undefined;
}

/** The application at `path`, its administration made of `children`. */
export async function openPlanArea(
    children: RouteRecordRaw[],
    path: string,
    setting: PlanAreaSetting = {},
) {
    const { base = '/admin' } = setting;
    const written: string[] = [];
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
        app.provide(SUPER_ADMIN_HTTP_KEY, serverWith(setting, written));
        app.provide(SUPER_ADMIN_NOTIFY_KEY, () => {});
    };
    const wrapper = mountWithQuasar(defineComponent({ template: '<router-view />' }), {
        global: {
            plugins: [router, platform],
            provide: provideStubResources({
                audit: { list: async () => [] },
                plans: { list: async () => [PLAN, OTHER_PLAN] },
                planVersions: { listForPlan: async (id: string) => VERSIONS.get(id) ?? [] },
                versionRetirements: {},
            }),
        },
    });
    await flushPromises();

    return {
        wrapper,
        /** What reached the server to be written, in order. */
        written,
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
