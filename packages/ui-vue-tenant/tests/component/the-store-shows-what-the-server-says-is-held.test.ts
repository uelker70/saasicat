import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { computed, type App } from 'vue';

import BundlePreviewDialog from '../../src/tenant-plan-section/BundlePreviewDialog.vue';
import TenantBundleStore from '../../src/tenant-plan-section/TenantBundleStore.vue';
import { DEFAULT_I18N_EN, defaultTenantPlanSectionI18n } from '../../src/default-i18n.js';
import { TENANT_I18N_KEY } from '../../src/tenant-i18n.js';
import type { CatalogBundle, HttpClient, SubscriptionBundleShape } from '@saasicat/ui-vue';
import type { BundleStanding } from '@saasicat/core';

import { REPORTS, reply, seatsV1 } from './support/add-on-bookings.js';
import {
    PREMIUM,
    aSectionOver,
    aServerBesidePremium,
    dmsEndsBesidePremium,
    panel,
    premiumPreview,
    storeAsks,
} from './support/add-ons-beside-a-booking.js';
import { addOnsSaidIn } from './support/add-ons-of-a-switch.js';
import { aRunningSubscription } from './support/running-subscription.js';

// Whether the tenant holds an add-on already is the server's to say: it reads
// the plan the subscription booked, in the version it is bound to, and the
// add-ons running — the rule a booking is refused by. The store shows that
// answer. What the page knows of the tenant's features is what they are
// granted, which a trial, a pilot or a wait on sales sets apart from the plan
// booked, so the store does not judge by it.

/** Calendar and DMS, as the catalogue sells it. */
const ORGANISER: CatalogBundle = {
    bundleVersionId: 'bv-organiser',
    bundleKey: 'ORGANISER',
    label: 'Organiser',
    description: null,
    features: ['CALENDAR', 'DMS'],
    quotas: {},
    monthlyNet: 10,
    yearlyNet: 100,
    requiresFeatures: [],
    priceTag: null,
};

const FEATURE_NAMES: Record<string, string> = { CALENDAR: 'Calendar', DMS: 'Documents' };

const mounted: Array<{ unmount(): void }> = [];

interface Shown {
    standing?: BundleStanding;
    /** What the tenant is granted now. */
    granted?: string[];
    booked?: SubscriptionBundleShape[];
    available?: CatalogBundle[];
    locale?: 'de' | 'en';
}

function storeShowing({
    standing,
    granted = [],
    booked = [],
    available = [ORGANISER],
    locale,
}: Shown = {}) {
    const wrapper = mount(TenantBundleStore, {
        global: {
            plugins: locale
                ? [
                      {
                          install: (app: App) =>
                              app.provide(
                                  TENANT_I18N_KEY,
                                  computed(() => defaultTenantPlanSectionI18n(locale)),
                              ),
                      },
                  ]
                : [],
        },
        props: {
            booked,
            available,
            planFeatures: granted,
            standings: standing ? { [ORGANISER.bundleVersionId]: standing } : {},
            planCycle: 'MONTHLY',
            formatCurrency: (n: number) => `${n.toFixed(2)} EUR`,
            formatDate: (iso: string) => iso,
            featureLabel: (key: string) => FEATURE_NAMES[key] ?? key,
            quotaLabel: (key: string) => key,
            formatQuotaValue: (_key: string, value: number) => String(value),
            buyingId: null,
            cancelingId: null,
            reactivatingId: null,
            error: null,
        },
    });
    mounted.push(wrapper);
    return wrapper;
}

afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
});

/** A mounted store or section: what the cases read from it. */
type Shows = Pick<VueWrapper, 'find'>;

const card = (wrapper: Shows) => wrapper.find('.sp-bundle-store__card');
const offered = (wrapper: Shows) => card(wrapper).find('.sp-bundle-store__card-action').exists();
const badge = (wrapper: Shows) => card(wrapper).find('.sp-bundle-store__card-badge');
const reason = (wrapper: Shows) => card(wrapper).find('.sp-bundle-store__card-reason');

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on the server says is covered', () => {
    test('offers no booking, and says in words that it is included in the plan', () => {
        const wrapper = storeShowing({ standing: { state: 'covered', coveredBy: 'PRO' } });

        expect(offered(wrapper)).toBe(false);
        expect(badge(wrapper).text()).toBe('Already included');
        expect(reason(wrapper).text()).toBe(
            'Every feature of this add-on is already included in PRO.',
        );
        expect(card(wrapper).classes()).toContain('sp-bundle-store__card--disabled');
    });

    test('names the add-on running that covers it', () => {
        const wrapper = storeShowing({ standing: { state: 'covered', coveredBy: 'Archive' } });

        expect(offered(wrapper)).toBe(false);
        expect(reason(wrapper).text()).toBe(
            'Every feature of this add-on is already included in Archive.',
        );
    });

    test('names the plan and the add-on where the two cover it together', () => {
        const wrapper = storeShowing({ standing: { state: 'covered', coveredBy: 'PRO, Archive' } });

        expect(reason(wrapper).text()).toBe(
            'Every feature of this add-on is already included in PRO, Archive.',
        );
    });

    test('says so in German, addressing the reader formally', () => {
        const wrapper = storeShowing({
            standing: { state: 'covered', coveredBy: 'PRO' },
            locale: 'de',
        });

        expect(badge(wrapper).text()).toBe('Schon enthalten');
        expect(reason(wrapper).text()).toBe(
            'Alle Funktionen dieses Zusatzpakets sind schon in PRO enthalten.',
        );
    });

    test('waiting on sales on a smaller plan than the one booked, it is still covered', () => {
        // Granted is the interim plan, which holds neither feature; the plan
        // booked holds both, and the booking would be refused.
        const wrapper = storeShowing({
            standing: { state: 'covered', coveredBy: 'PRO' },
            granted: ['CORE'],
        });

        expect(offered(wrapper)).toBe(false);
    });

    test('covered beats a feature it needs: the reason it cannot be booked is the coverage', () => {
        const wrapper = storeShowing({
            standing: { state: 'covered', coveredBy: 'PRO' },
            available: [{ ...ORGANISER, requiresFeatures: ['CORE'] }],
        });

        expect(badge(wrapper).text()).toBe('Already included');
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on the server says overlaps in part', () => {
    test('is offered, and names the features that would be paid for twice and what holds them', () => {
        const wrapper = storeShowing({
            standing: { state: 'overlaps', coveredBy: 'PRO', features: ['DMS'] },
        });

        expect(offered(wrapper)).toBe(true);
        expect(badge(wrapper).exists()).toBe(false);
        expect(reason(wrapper).text()).toBe(
            'Already included in PRO: Documents. You would pay for these features twice.',
        );
        expect(card(wrapper).classes()).not.toContain('sp-bundle-store__card--disabled');
    });

    test('says so in German', () => {
        const wrapper = storeShowing({
            standing: { state: 'overlaps', coveredBy: 'PRO', features: ['DMS', 'CALENDAR'] },
            locale: 'de',
        });

        expect(reason(wrapper).text()).toBe(
            'Schon in PRO enthalten: Documents, Calendar. Diese Funktionen würden Sie doppelt bezahlen.',
        );
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('an add-on the server says nothing of the tenant holds', () => {
    test('is offered, with no reason beside it', () => {
        const wrapper = storeShowing({ standing: { state: 'bookable' } });

        expect(offered(wrapper)).toBe(true);
        expect(reason(wrapper).exists()).toBe(false);
    });

    test('in a trial granting a larger plan that holds it, it is still offered', () => {
        // The trial grants Calendar and DMS; the plan booked holds neither,
        // and the tenant needs the add-on once the trial ends.
        const wrapper = storeShowing({
            standing: { state: 'bookable' },
            granted: ['CORE', 'CALENDAR', 'DMS'],
        });

        expect(offered(wrapper)).toBe(true);
        expect(badge(wrapper).exists()).toBe(false);
    });
});

describe('what the server judgement does not change', () => {
    test('an add-on with no judgement, where the route is not wired, is offered', () => {
        const wrapper = storeShowing({ granted: ['CALENDAR', 'DMS'] });

        expect(offered(wrapper)).toBe(true);
    });

    test('an add-on of which a version is booked says so, whatever the server judges', () => {
        const wrapper = storeShowing({
            standing: { state: 'covered', coveredBy: 'PRO' },
            booked: [seatsV1({ bundleVersionId: 'bv-organiser', bundleKey: 'ORGANISER' })],
        });

        expect(offered(wrapper)).toBe(false);
        expect(badge(wrapper).text()).toBe('Already booked');
        expect(reason(wrapper).exists()).toBe(false);
    });

    test('an add-on that needs a feature the tenant does not have is not offered', () => {
        const wrapper = storeShowing({
            standing: { state: 'bookable' },
            available: [{ ...ORGANISER, requiresFeatures: ['CORE'] }],
        });

        expect(offered(wrapper)).toBe(false);
        expect(badge(wrapper).text()).toBe('Requires: CORE');
    });

    test('an empty catalogue says there is nothing to book', () => {
        const wrapper = storeShowing({ available: [] });

        expect(wrapper.find('.sp-bundle-store__empty').exists()).toBe(true);
        expect(wrapper.find('.sp-bundle-store__card').exists()).toBe(false);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('the plan section', () => {
    /**
     * A server selling Reports, which it judges covered by Pro, and booking
     * Seats when asked to book anything — recording what was asked.
     */
    function aServerJudgingReportsCovered() {
        const asked: string[] = [];
        let booked: SubscriptionBundleShape[] = [];
        const http: HttpClient = async (url, init) => {
            const method = init?.method ?? 'GET';
            asked.push(`${method} ${url}`);
            if (url.endsWith('/subscription-bundles/prices')) {
                return reply(200, {
                    [REPORTS.bundleVersionId]: {
                        monthlyNet: 10,
                        yearlyNet: 100,
                        standing: { state: 'covered', coveredBy: 'PRO' },
                    },
                });
            }
            // What the preview says is not the subject here; the confirmation is.
            if (url.endsWith('/subscription-bundles/preview')) {
                return reply(503, { message: 'The preview is not answered here.' });
            }
            if (url.endsWith('/subscription-bundles') && method === 'POST') {
                booked = [seatsV1()];
                return reply(201, booked[0]);
            }
            if (url.endsWith('/subscription-bundles')) return reply(200, booked);
            if (url.endsWith('/bundles')) return reply(200, [REPORTS]);
            if (url.endsWith('/usage')) return reply(200, aRunningSubscription());
            return reply(200, []);
        };
        const pricesAsked = () => asked.filter((line) => line.endsWith('/prices')).length;
        return { http, pricesAsked };
    }

    test('hands the store what the server judged, and the store says it', async () => {
        const wrapper = await aSectionOver(
            aServerJudgingReportsCovered().http,
            mounted,
            DEFAULT_I18N_EN,
        );

        expect(offered(wrapper)).toBe(false);
        expect(reason(wrapper).text()).toBe(
            'Every feature of this add-on is already included in PRO.',
        );
    });

    test('asks again once an add-on is booked, because a booking can cover another', async () => {
        const server = aServerJudgingReportsCovered();
        const wrapper = await aSectionOver(server.http, mounted, DEFAULT_I18N_EN);
        const before = server.pricesAsked();

        wrapper.findComponent(TenantBundleStore).vm.$emit('buy', 'bv-seats', 'MONTHLY');
        await flushPromises();
        wrapper.findComponent(BundlePreviewDialog).vm.$emit('confirm');
        await flushPromises();

        expect(before).toBe(1);
        expect(server.pricesAsked()).toBe(2);
    });

    // @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
    test('offers an add-on whose booking ends one running as the server judges it, and leaves the ending to its preview', async () => {
        // Premium holds every feature of DMS, which runs beside it. That is
        // not the store's to weigh: the server judges Premium bookable, and
        // the booking's preview names DMS as ending.
        const server = aServerBesidePremium({
            bookings: () => [
                seatsV1({
                    id: 'booking-dms',
                    bundleVersionId: 'bv-dms',
                    bundleKey: 'DMS',
                    label: 'DMS',
                }),
            ],
            prices: {
                [PREMIUM.bundleVersionId]: {
                    monthlyNet: 25,
                    yearlyNet: 250,
                    standing: { state: 'bookable' },
                },
            },
            previews: [premiumPreview(dmsEndsBesidePremium(5, 0))],
        });
        const wrapper = await aSectionOver(server.http, mounted, DEFAULT_I18N_EN);
        const premium = wrapper
            .findAll('.sp-bundle-store__card')
            .find((each) => each.text().includes('Premium'))!;

        expect(premium.find('.sp-bundle-store__card-action').exists()).toBe(true);
        expect(premium.find('.sp-bundle-store__card-reason').exists()).toBe(false);

        await storeAsks(wrapper, 'buy', PREMIUM.bundleVersionId, 'MONTHLY');

        expect(addOnsSaidIn(panel()).lines).toEqual([
            'Premium includes every feature of DMS. DMS ends once you confirm, and we credit you € 7.50 of what you paid for it.',
        ]);
    });
});
