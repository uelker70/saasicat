// A tenant whose subscription ended, read by its administrator: the answers of
// the routes the banner and its dialog ask, and the clicks that open the dialog
// and choose a plan in it. A case names the answers it is about and leaves the
// rest as they are here.

import { expect } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { TenantAccessView } from '@saasicat/core';
import {
    SUPER_ADMIN_I18N_KEY,
    createSuperAdminI18n,
    type HttpClient,
    type SubscriptionReturnTermsShape,
} from '@saasicat/ui-vue';

import TenantAccessBanner from '../../../src/TenantAccessBanner.vue';

export type Answer = [number, unknown];

/** The body of an answer that is no JSON: what a proxy sends in the server's place. */
export const A_PROXYS_PAGE = '<html><body><h1>502 Bad Gateway</h1></body></html>';

/** A client answering each `METHOD url` in turn with the answers listed for it, the last one again once the list runs out. */
export function httpRouting(routes: Record<string, Answer[]>) {
    const calls: Array<{ key: string; body: unknown }> = [];
    const http: HttpClient = async (url, init) => {
        const key = `${init?.method ?? 'GET'} ${url}`;
        calls.push({
            key,
            body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        const listed = routes[key];
        const [status, body] = (listed && listed.length > 1 ? listed.shift() : listed?.[0]) ?? [
            404,
            {},
        ];
        return {
            status,
            headers: { get: () => 'application/json' },
            json: async () => {
                if (body === A_PROXYS_PAGE) throw new SyntaxError('Unexpected token <');
                return body;
            },
            text: async () => JSON.stringify(body),
            bytes: async () => new TextEncoder().encode(JSON.stringify(body)),
        };
    };
    return { http, calls };
}

/** The subscription ended on 30 September; read until the 29th of October, deleted on the 30th. */
export const ENDED = {
    kind: 'ended',
    since: '2026-09-30',
    invoiceNumber: null,
    readOnlyUntil: '2026-10-29',
    deletesOn: '2026-10-30',
    deletionDue: false,
    deletionHeld: false,
} as const;

/** What the tenant's administrator reads of it: they may subscribe again. */
export const toAdministrator = (overrides: Partial<TenantAccessView> = {}): TenantAccessView => ({
    state: 'read-only',
    reasons: [ENDED],
    holdsBillingPermission: true,
    mayPay: false,
    mayExport: false,
    exportDeliveredBy: null,
    mayReturn: true,
    ...overrides,
});
export const OPEN = toAdministrator({ state: 'open', reasons: [], mayReturn: false });

export const PLANS = [
    {
        id: 'STANDARD',
        name: 'Standard',
        tagline: 'For a small team',
        monthlyNet: 59,
        yearlyNet: 590,
        popular: false,
        quotas: { users: 10 },
        features: [],
    },
];

/**
 * STANDARD at today's version. The moments fall on days no zone names as the
 * days beside them, so a sentence that wrote the moment instead of the
 * server's day would show.
 */
export const TERMS = {
    plan: 'STANDARD',
    billingCycle: 'MONTHLY',
    planVersionId: 'standard-v3',
    periodStart: '2026-10-17T12:00:00.000Z',
    periodEnd: '2026-11-15T12:00:00.000Z',
    periodStartDays: { until: '2026-10-19', from: '2026-10-20' },
    periodEndDays: { until: '2026-11-19', from: '2026-11-20' },
    refusal: null,
    deletesOn: '2026-10-30',
    blockers: [],
    price: {
        currency: 'EUR',
        billingCycle: 'monthly',
        subtotalNet: 59,
        discountNet: 0,
        totalNet: 59,
        vatRate: 19,
        totalGross: 70.21,
    },
    tax: { basis: 'decided', kind: 'standard', rate: 19 },
    cancellationNoticeDays: 0,
    paymentMethodRequired: false,
} satisfies SubscriptionReturnTermsShape;
export const RETURNED = {
    plan: 'STANDARD',
    billingCycle: 'MONTHLY',
    planVersionId: 'standard-v3',
    periodStart: TERMS.periodStart,
    periodEnd: TERMS.periodEnd,
    periodStartDays: TERMS.periodStartDays,
    periodEndDays: TERMS.periodEndDays,
};

export const PREVIEW = 'POST /billing/subscription/return/preview';
export const TAKE_OUT = 'POST /billing/subscription/return';

/** The routes a banner of a tenant that can come back reads, with `extra` beside them. */
export function aTenantThatCanComeBack(extra: Record<string, Answer[]> = {}) {
    return httpRouting({
        'GET /billing/access': [[200, toAdministrator()]],
        'GET /billing/access/keep': [[200, { keep: [] }]],
        'GET /billing/plans': [[200, PLANS]],
        'GET /billing/feature-registry': [[200, { features: [] }]],
        [PREVIEW]: [[200, TERMS]],
        ...extra,
    });
}

/** What the cases mounted, for `unmountAll` after each. */
export const mounted: Array<{ unmount(): void }> = [];
export function unmountAll(): void {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
}

export const formatDate = (iso: string | Date) => new Date(iso).toLocaleDateString('de-DE');
export const formatCurrency = (amount: number) => `${amount.toFixed(2)} €`;

/** The banner over `http`, in English unless another locale is chosen. */
export async function mountBanner(
    http: HttpClient,
    locale: 'en' | 'de' = 'en',
    named: { quotaLabel?: (key: string) => string } = {},
) {
    const wrapper = mount(TenantAccessBanner, {
        props: { http, formatDate, formatCurrency, ...named },
        attachTo: document.body,
        global: {
            provide: {
                [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale, persist: false }),
            },
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

/** The dialog is teleported to the body, so it is read from the document. */
export const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
export const buttonIn = (root: ParentNode | null, label: string) =>
    [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (button) => button.textContent?.trim() === label,
    );
export const SUBSCRIBE_AGAIN = 'Subscribe again';
export const CONFIRM = 'Subscribe and pay';

export async function click(button: HTMLButtonElement | undefined) {
    expect(button, 'the button is there').toBeDefined();
    button?.click();
    await flushPromises();
}

/** Opens the dialog from the banner, by its button's label, and chooses STANDARD. */
export async function openAndChoose(wrapper: VueWrapper, label = SUBSCRIBE_AGAIN) {
    await click(buttonIn(wrapper.element, label));
    await chooseStandard();
}

export async function chooseStandard() {
    const card = [...(dialog()?.querySelectorAll<HTMLButtonElement>('.sp-model') ?? [])].find(
        (button) => button.textContent?.includes('Standard'),
    );
    await click(card);
}
