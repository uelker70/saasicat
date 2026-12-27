// The pricing page mounted against a catalogue that keeps what it is sent, and
// driven the way an operator does: focus, one character at a time, ENTER or on
// to the next field. What is public afterwards is read off the catalogue.

import type { MarketingProjectionRow, PlanRow, PlanVersionRow, PromotionRow } from '@saasicat/core';
import { nextTick } from 'vue';

import type { HttpClient } from '../../../src/client/types.js';
import MarketingCatalogPage from '../../../src/pages/MarketingCatalogPage.vue';
import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
    SUPER_ADMIN_MANIFEST_KEY,
} from '../../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_CONFIRM_KEY, type UiConfirm } from '../../../src/vue/ui-confirm.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
} from '../../../src/vue/use-super-admin-i18n.js';
import { settle } from './dialog-flow.js';
import { manifestOf } from './manifest-of-pages.js';
import { provideStubResources } from './stub-resources.js';

export const PLAN = {
    id: 'p-pro',
    planKey: 'PRO',
    label: 'Pro',
    description: 'For teams',
    icon: null,
    sortOrder: 1,
    i18n: {},
    createdAt: '2026-01-15T12:00:00.000Z',
    updatedAt: '2026-01-15T12:00:00.000Z',
    deletedAt: null,
};

export const OTHER_PLAN = { ...PLAN, id: 'p-max', planKey: 'MAX', label: 'Max', sortOrder: 2 };

function planVersion(over: Partial<PlanVersionRow>): Partial<PlanVersionRow> {
    return {
        version: 1,
        publishedAt: '2026-01-10T00:00:00.000Z',
        supersededAt: null,
        validFrom: '2026-01-15T00:00:00.000Z',
        validUntil: null,
        changeNote: 'First version',
        features: [],
        quotas: {},
        monthlyNet: '29.00',
        yearlyNet: '290.00',
        marketed: true,
        ...over,
    };
}

/** What an entry says, as the catalogue stores it. */
export function entry(over: Partial<MarketingProjectionRow> = {}): MarketingProjectionRow {
    return {
        id: 'e-pro-en',
        targetType: 'PLAN',
        targetVersionId: 'v-pro-1',
        locale: 'en',
        displayLabel: 'Pro',
        description: 'For teams',
        visible: true,
        badge: '',
        topFeatures: [],
        trialEnabled: true,
        trialDays: 30,
        ctaLabel: null,
        priority: 0,
        highlight: false,
        priceTag: null,
        createdAt: '2026-01-15T12:00:00.000Z',
        updatedAt: '2026-01-15T12:00:00.000Z',
        ...over,
    };
}

/** A promotion that runs in the days of the next century, so none is on a price today. */
export function promotion(over: Partial<PromotionRow> = {}): PromotionRow {
    return {
        id: 'pr-winter',
        internalLabel: 'Winter',
        type: 'percent',
        value: 10,
        color: '#2563eb',
        validFrom: '2098-12-01',
        validTo: '2098-12-31',
        billingCycle: 'both',
        appliesTo: [],
        priority: 0,
        onlyLocales: null,
        requiresCoupon: false,
        codes: [],
        i18n: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...over,
    };
}

/** A call that writes a promotion: `POST`, or `DELETE` of the one named. */
export interface PromotionCall {
    method: string;
    id: string;
    data: Partial<PromotionRow>;
}

export interface Write {
    kind: 'create' | 'update';
    /** The entry written to, as `version/locale`. */
    at: string;
    data: Partial<MarketingProjectionRow>;
}

export interface PricePageOptions {
    /** The language of the administration; English by default. */
    locale?: 'de' | 'en';
    /** The languages of the catalogue, the default one first. */
    contentLocales?: string[];
    /** Those of them that are switched on; all by default. */
    activeLocales?: string[];
    /** The currency the manifest names; without one the page is mounted outside the shell. */
    currency?: string;
    promotions?: PromotionRow[];
    /** Answers a call that writes a promotion with this refusal, or lets it through. */
    refusePromotion?: (call: PromotionCall) => { status: number; body: unknown } | undefined;
    /** Holds a call that writes a promotion back until it resolves. */
    holdPromotion?: (call: PromotionCall) => Promise<void> | undefined;
    /** How the page asks; the platform's own dialog by default. */
    confirm?: UiConfirm;
    entries?: MarketingProjectionRow[];
    /** The published versions of `PLAN`; one by default. */
    versions?: Partial<PlanVersionRow>[];
    /** Answers a write with this refusal, or lets it through. */
    refuse?: (write: Write) => { status: number; body: unknown } | undefined;
    /** Holds a write back until it resolves. */
    hold?: (write: Write) => Promise<void> | undefined;
    /** Answers the list of a locale with an error. */
    unreadable?: (locale: string) => boolean;
    /** Answers the versions of `PLAN` with an error. */
    versionsUnreadable?: () => boolean;
}

function answer(status: number, body: unknown) {
    return {
        status,
        headers: { get: () => null },
        json: async () => body,
        text: async () => JSON.stringify(body),
    };
}

export function mountPricePage(options: PricePageOptions = {}) {
    const activeLocales = options.activeLocales ?? null;
    const entries = (options.entries ?? [entry()]).map((stored) => ({ ...stored }));
    const versions = options.versions ?? [planVersion({ id: 'v-pro-1' })];
    const writes: Write[] = [];
    const said: { kind: string; message: string }[] = [];
    let promotions = options.promotions ?? [];
    const promotionCalls: PromotionCall[] = [];

    async function answerPromotions(method: string, id: string, data: Partial<PromotionRow>) {
        if (method === 'GET') return answer(200, promotions);
        const call: PromotionCall = { method, id, data };
        promotionCalls.push(call);
        await options.holdPromotion?.(call);
        const refusal = options.refusePromotion?.(call);
        if (refusal) return answer(refusal.status, refusal.body);
        if (method === 'DELETE') {
            promotions = promotions.filter((stored) => stored.id !== id);
            return answer(204, null);
        }
        const created = promotion({ ...data, id: `pr-${promotionCalls.length}` });
        promotions = [...promotions, created];
        return answer(201, created);
    }

    async function write(sent: Write, store: () => unknown) {
        writes.push(sent);
        await options.hold?.(sent);
        const refusal = options.refuse?.(sent);
        return refusal ? answer(refusal.status, refusal.body) : answer(200, store());
    }

    const http = async (url: string, init?: { method?: string; body?: string }) => {
        const { pathname, searchParams } = new URL(url, 'http://admin.test');
        const method = init?.method ?? 'GET';
        const [, promotionId] = pathname.split('/catalog/promotions');
        if (promotionId !== undefined) {
            const body = init?.body ? JSON.parse(init.body) : {};
            return answerPromotions(method, promotionId.slice(1), body);
        }
        const data: Partial<MarketingProjectionRow> = init?.body ? JSON.parse(init.body) : {};
        if (pathname.endsWith('/catalog/plans')) return answer(200, [PLAN, OTHER_PLAN]);
        if (pathname.endsWith(`/plans/${PLAN.id}/versions`)) {
            if (options.versionsUnreadable?.()) return answer(503, { message: 'Down for now' });
            return answer(200, versions);
        }
        if (pathname.endsWith(`/plans/${OTHER_PLAN.id}/versions`)) {
            return answer(200, [planVersion({ id: 'v-max-1' })]);
        }
        if (pathname.endsWith('/marketing-projections')) {
            const locale = String(searchParams.get('locale') ?? data.locale);
            if (method === 'GET') {
                if (options.unreadable?.(locale)) return answer(500, { message: 'no' });
                return answer(
                    200,
                    entries.filter((stored) => stored.locale === locale).map((e) => ({ ...e })),
                );
            }
            const at = `${String(data.targetVersionId)}/${locale}`;
            return write({ kind: 'create', at, data }, () => {
                const created = entry({ ...data, id: `e-${at}` });
                entries.push(created);
                return { ...created };
            });
        }
        const id = decodeURIComponent(pathname.split('/marketing-projections/')[1] ?? '');
        const stored = entries.find((candidate) => candidate.id === id);
        if (stored && method === 'PATCH') {
            const at = `${stored.targetVersionId}/${stored.locale}`;
            return write({ kind: 'update', at, data }, () => ({ ...Object.assign(stored, data) }));
        }
        // An entry somebody else removed.
        if (method === 'PATCH') return answer(404, { message: 'no such entry' });
        return answer(200, []);
    };

    const served = manifestOf(['marketingCatalog']);
    const manifest = {
        ...served,
        planCatalogSnapshot: { ...served.planCatalogSnapshot, currency: options.currency },
    };
    const provided = {
        [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale: options.locale ?? 'en' }),
        [SUPER_ADMIN_ENDPOINTS_KEY]: {
            apiBase: '/api/admin',
            publicBootEndpoint: '/api/public/boot',
            manifestEndpoint: '/api/admin/manifest',
        },
        [SUPER_ADMIN_HTTP_KEY]: http satisfies HttpClient,
        [SUPER_ADMIN_NOTIFY_KEY]: (kind: string, message: string) => {
            said.push({ kind, message });
        },
        ...provideStubResources({
            marketing: {
                settings: async () => activeLocales && { activeLocales },
                saveSettings: async () => undefined,
            },
        }),
    };
    if (options.confirm) provided[SUPER_ADMIN_CONFIRM_KEY] = options.confirm;
    if (options.currency) provided[SUPER_ADMIN_MANIFEST_KEY] = () => manifest;
    const wrapper = mountWithQuasar(MarketingCatalogPage, {
        attachTo: document.body,
        props: { availableLocales: options.contentLocales ?? ['en', 'fr'] },
        global: {
            provide: provided,
        },
    });
    return { wrapper, entries, writes, said, promotionCalls };
}

export const planRow = (plan: Partial<PlanRow> = PLAN): HTMLElement => {
    const row = [...document.querySelectorAll<HTMLElement>('.sa-marketing-admin-row')].find(
        (candidate) =>
            candidate.querySelector('.sa-marketing-plan-key')?.textContent === plan.planKey,
    );
    if (!row) throw new Error(`no row of ${plan.planKey}`);
    return row;
};

/** Opens the tab the entries are edited in, and the row of `plan` in it. */
export async function openEntry(plan: Partial<PlanRow> | null = PLAN): Promise<void> {
    await settle();
    pressNamed('Manage', '.sa-marketing');
    await settle();
    if (!plan) return;
    await toggleRow(plan);
}

export async function toggleRow(plan: Partial<PlanRow> = PLAN): Promise<void> {
    planRow(plan).querySelector<HTMLElement>('.sa-marketing-plan-cell')?.click();
    await settle();
}

export function pressNamed(words: string, root: string): void {
    const button = [...document.querySelectorAll<HTMLElement>(`${root} button`)].find((candidate) =>
        candidate.textContent?.trim().startsWith(words),
    );
    if (!button) throw new Error(`no button "${words}" below ${root}`);
    button.click();
}

/** The badge field of a plan, which stands in its row. */
export const badge = (plan: Partial<PlanRow> = PLAN): HTMLInputElement =>
    inputIn(planRow(plan), '.sa-marketing-field--badge');

/** A field of the open row, by the heading over it. */
export function field(heading: string): HTMLInputElement {
    const section = [...document.querySelectorAll<HTMLElement>('.sa-marketing-expand-sec')].find(
        (candidate) =>
            candidate.querySelector('.sa-marketing-expand-label')?.textContent?.includes(heading),
    );
    if (!section) throw new Error(`no field below "${heading}"`);
    return inputIn(section, '.q-field');
}

function inputIn(root: HTMLElement, within: string): HTMLInputElement {
    const input = root.querySelector<HTMLInputElement>(`${within} input, ${within} textarea`);
    if (!input) throw new Error('no input');
    return input;
}

/**
 * One key after the other into a field that keeps the focus only while nothing
 * takes it away: what a disabled field misses is missing here too.
 */
export async function typeKeys(input: () => HTMLInputElement, text: string): Promise<void> {
    input().focus();
    input().value = '';
    input().dispatchEvent(new Event('input'));
    for (const key of text) {
        await nextTick();
        const target = input();
        if (target.disabled || document.activeElement !== target) return;
        target.value += key;
        target.dispatchEvent(new Event('input'));
        await settle();
    }
}

/** Pastes a text whole: a number field has no value halfway through "1.5". */
export async function paste(input: () => HTMLInputElement, text: string): Promise<void> {
    input().focus();
    input().value = text;
    input().dispatchEvent(new Event('input'));
    await settle();
}

/** On to somewhere else, as a tab stop or a click does. */
export async function leave(input: () => HTMLInputElement): Promise<void> {
    input().blur();
    await settle();
}

export async function pressEnter(input: () => HTMLInputElement): Promise<void> {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
}

export { planVersion, settle };
