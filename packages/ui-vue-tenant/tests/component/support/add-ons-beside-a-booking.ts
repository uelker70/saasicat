// What booking Premium beside a running DMS does, and what undoing the
// cancellation of a Premium booking does: Premium includes every feature of
// DMS, so DMS ends once the tenant confirms. The plan section over a server
// that answers both, records what the page sent, and refuses where a case
// says so. Shared by the booking's dialog and the reactivation's.

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import {
    BILLING_ERROR_CODES,
    type AddOnEndingView,
    type AddOnsOfAChangeView,
} from '@saasicat/core';
import type {
    BundleAddPreviewShape,
    CatalogBundle,
    HttpClient,
    SubscriptionBundleShape,
} from '@saasicat/ui-vue';

import TenantPlanSection from '../../../src/TenantPlanSection.vue';
import TenantBundleStore from '../../../src/tenant-plan-section/TenantBundleStore.vue';
import { DEFAULT_I18N_DE, type TenantPlanSectionI18n } from '../../../src/default-i18n.js';
import { reply } from './add-on-bookings.js';
import { NO_ADD_ONS } from './add-ons-of-a-switch.js';
import { aRunningSubscription } from './running-subscription.js';
import { answered } from './server-days.js';

/** Premium, as the catalogue sells it. */
export const PREMIUM: CatalogBundle = {
    bundleVersionId: 'bv-premium',
    bundleKey: 'PREMIUM',
    label: 'Premium',
    description: null,
    features: ['DMS', 'CALENDAR'],
    quotas: {},
    monthlyNet: 25,
    yearlyNet: 250,
    requiresFeatures: [],
    priceTag: null,
};

/** `bundleName`, included in Premium, ends once confirmed, crediting `creditNet`. */
export const endsBesidePremium = (bundleName: string, creditNet: number): AddOnEndingView => ({
    subscriptionBundleId: `booking-${bundleName.toLowerCase()}`,
    bundleName,
    coveredBy: 'Premium',
    endsAt: '2026-11-16T00:00:00.000Z',
    creditNet,
});

/** DMS ends, crediting 7.50; `dueNet` is left to pay and `toAccountNet` goes to the account. */
export const dmsEndsBesidePremium = (
    dueNet: number,
    toAccountNet: number,
): AddOnsOfAChangeView => ({
    ...NO_ADD_ONS,
    addOnsEnding: [endsBesidePremium('DMS', 7.5)],
    creditCurrency: 'EUR',
    dueNet,
    creditToAccountNet: toAccountNet,
});

/** DMS ends in a trial: nothing was charged that could be credited, and no sum is told. */
export const DMS_ENDS_UNCREDITED: AddOnsOfAChangeView = {
    ...NO_ADD_ONS,
    addOnsEnding: [endsBesidePremium('DMS', 0)],
};

/** DMS is cancelled to 30 November, which the store cannot bring forward. */
export const DMS_OVERLAPS_PREMIUM: AddOnsOfAChangeView = {
    ...NO_ADD_ONS,
    addOnsOverlapping: [
        {
            subscriptionBundleId: 'booking-dms',
            bundleName: 'DMS',
            coveredBy: 'Premium',
            lastDay: '2026-11-30',
        },
    ],
};

/** The sentences `DEFAULT_I18N_DE` says for the cases above, with amounts as `€ 0.00`. */
export const SAID_ON_CONFIRMING = {
    ends: (bundleName: string, amount: string) =>
        `Premium enthält alle Funktionen von ${bundleName}. ${bundleName} endet, sobald Sie bestätigen, und ${amount} des schon Bezahlten rechnen wir Ihnen an.`,
    endsUncredited:
        'Premium enthält alle Funktionen von DMS, deshalb endet DMS, sobald Sie bestätigen.',
    overlaps:
        'DMS ist gekündigt und läuft bis 2026-11-30; bis dahin bezahlen Sie seine Funktionen doppelt, einmal in Premium.',
};

/** Premium's preview, charging 12.50 for the rest of the period, beside `addOns`. */
export function premiumPreview(
    addOns: Partial<AddOnsOfAChangeView>,
    warnings: BundleAddPreviewShape['warnings'] = [],
) {
    return answered(
        {
            action: 'add' as const,
            bundle: {
                bundleVersionId: 'bv-premium',
                bundleKey: 'PREMIUM',
                label: 'Premium',
                features: ['DMS', 'CALENDAR'],
                quotas: {},
            },
            billingCycle: 'MONTHLY',
            proration: {
                daysRemainingInPeriod: 15,
                daysInPeriod: 30,
                periodStart: '2026-11-01T00:00:00.000Z',
                periodEnd: '2026-12-01T00:00:00.000Z',
                currentPriceNet: 0,
                targetPriceNet: 25,
                prorataDeltaNet: 12.5,
            },
            nextPeriodPriceNet: 25,
            minimumTermMonths: 0,
            minimumTermEndsAt: null,
            firstPeriodEnd: '2026-12-01T00:00:00.000Z',
            endsWithPlanAt: null,
            redundantFeatures: [],
            missingRequires: [],
            blockers: [],
            warnings,
            ...addOns,
        },
        ['minimumTermEndsAt', 'firstPeriodEnd', 'endsWithPlanAt'],
    );
}

/** A refusal because the subscription moved since the page read it. */
export const SUBSCRIPTION_CHANGED = {
    status: 409,
    body: {
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
        params: {},
    },
};

interface Answers {
    /** The bookings the list answers, read anew each time it is asked. */
    bookings?: () => SubscriptionBundleShape[];
    /** The previews of a booking, one per request; the last repeats. */
    previews?: unknown[];
    /** What a booking or a reactivation answers, one per request; then a plain success. */
    refusals?: Array<{ status: number; body: unknown }>;
    /** The prices and standings of the add-ons the store shows; none by default. */
    prices?: unknown;
}

/** Every POST the page sent that writes, by its path and body. */
export type Sent = Array<[string, unknown]>;

/** A server answering the plan section, recording each booking and reactivation it was sent. */
export function aServerBesidePremium({
    bookings = () => [],
    previews = [],
    refusals = [],
    prices = {},
}: Answers) {
    const sent: Sent = [];
    let previewsAsked = 0;
    const http: HttpClient = async (url, init) => {
        const method = init?.method ?? 'GET';
        if (url.endsWith('/subscription-bundles/prices')) return reply(200, prices);
        if (url.endsWith('/subscription-bundles/preview')) {
            const preview = previews[Math.min(previewsAsked, previews.length - 1)];
            previewsAsked += 1;
            return reply(200, preview);
        }
        const writes =
            method === 'POST' &&
            (url.endsWith('/subscription-bundles') || url.endsWith('/reactivate'));
        if (writes) {
            sent.push([url.replace(/^.*\/billing/, ''), JSON.parse(String(init?.body ?? 'null'))]);
            const refusal = refusals.shift();
            return refusal ? reply(refusal.status, refusal.body) : reply(201, {});
        }
        if (url.endsWith('/subscription-bundles')) return reply(200, bookings());
        if (url.endsWith('/bundles')) return reply(200, [PREMIUM]);
        if (url.endsWith('/usage')) return reply(200, aRunningSubscription());
        if (url.endsWith('/version-offer')) return reply(200, { offer: null });
        return reply(200, []);
    };
    return { http, sent };
}

/** `http` with how often each route was read; `forget` starts counting anew. */
export function countingReads(http: HttpClient) {
    const reads: string[] = [];
    const counted: HttpClient = (url, init) => {
        if ((init?.method ?? 'GET') === 'GET') reads.push(url);
        return http(url, init);
    };
    return {
        http: counted,
        of: (route: string) => reads.filter((url) => url.endsWith(route)).length,
        forget: () => reads.splice(0),
    };
}

/** A mounted plan section: what the cases read from it and ask of it. */
export type Section = Pick<VueWrapper, 'find' | 'findAll' | 'findComponent'>;

/** The plan section over `http`, in German unless `i18n` says otherwise, with the add-on store shown. */
export async function aSectionOver(
    http: HttpClient,
    mounted: Array<{ unmount(): void }>,
    i18n: TenantPlanSectionI18n = DEFAULT_I18N_DE,
): Promise<Section> {
    const wrapper = mount(TenantPlanSection, {
        attachTo: document.body,
        props: {
            http,
            formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
            formatDate: (value: string | Date) => String(value).slice(0, 10),
            i18n,
            showBundleStore: true,
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

/** What the store asks for: the section opens its dialog on it. */
export async function storeAsks(wrapper: Section, event: string, ...args: unknown[]) {
    wrapper.findComponent(TenantBundleStore).vm.$emit(event, ...args);
    await flushPromises();
}

/** The dialog open in the document. */
export const panel = () => document.body.querySelector<HTMLElement>('.sp-dialog__panel');

/** Clicks the panel's button reading `words`. */
export async function clickInPanel(words: string) {
    const button = [...(panel()?.querySelectorAll('button') ?? [])].find(
        (candidate) => candidate.textContent?.trim() === words,
    );
    if (!button) throw new Error(`no button "${words}" in the dialog`);
    button.click();
    await flushPromises();
}
