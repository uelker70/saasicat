// What the tenant concluded, as the page shows it: the plan and the add-ons by
// their names, in words the tenant knows. The snapshot is kept as the
// application froze it — the platform's own shape, or the offer as a whole —,
// and holds numbers and raw data nobody reads.

import { flushPromises, mount } from '@vue/test-utils';
import type { HttpClient, PackageSnapshotShape } from '@saasicat/ui-vue';
import { afterEach, describe, expect, test } from 'vitest';
import { computed, type App } from 'vue';

import PackageSnapshotPanel from '../../src/PackageSnapshotPanel.vue';
import TenantPlanSection from '../../src/TenantPlanSection.vue';
import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import { TENANT_I18N_KEY } from '../../src/tenant-i18n.js';
import { REPORTS, reply, seatsV1 } from './support/add-on-bookings.js';
import { aRunningSubscription } from './support/running-subscription.js';

const inGerman = {
    install: (app: App) =>
        app.provide(
            TENANT_I18N_KEY,
            computed(() => DEFAULT_I18N_DE),
        ),
};

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

const NAMES: Record<string, string> = { 'bv-1': 'Seats', 'bv-r1': 'Reports' };

function panel(snapshot: PackageSnapshotShape | null, named = true) {
    const wrapper = mount(PackageSnapshotPanel, {
        global: { plugins: [inGerman] },
        props: {
            snapshot,
            formatDate: (value: string | Date) => String(value).slice(0, 10),
            formatCurrency: (value: number) => `€ ${value}`,
            ...(named && {
                planName: (key: string) => (key === 'PRO' ? 'Professional' : key),
                bundleName: (id: string) => NAMES[id],
            }),
        },
    });
    mounted.push(wrapper);
    const rows = new Map<string, string>();
    for (const term of wrapper.findAll('dt')) {
        const said = term.element.nextElementSibling;
        const items = [...(said?.querySelectorAll('li') ?? [])].map((li) => li.textContent?.trim());
        rows.set(
            term.text(),
            items.length > 0 ? items.join(' | ') : (said?.textContent ?? '').trim(),
        );
    }
    return { wrapper, rows };
}

const PLAN = 'Abgeschlossenes Paket';
const ADD_ONS = 'Enthaltene Zusatzpakete';

describe('the plan concluded', () => {
    test('goes by the name it was offered under', () => {
        const { rows } = panel({ label: 'Pro Sommer', planId: 'PRO' });
        expect(rows.get(PLAN)).toBe('Pro Sommer');
    });

    test('and by the plan’s name where the snapshot names it by its key alone', () => {
        expect(panel({ planId: 'PRO' }).rows.get(PLAN)).toBe('Professional');
        expect(panel({ planKey: 'PRO' }).rows.get(PLAN)).toBe('Professional');
    });

    test('is not said to be the current one, nor given with its numbers or as raw data', () => {
        const { wrapper } = panel({
            planId: 'PRO',
            planVersionId: 'pv-7c1',
            bundleVersionIds: ['bv-1'],
            secretField: 'raw',
        });
        const text = wrapper.text();
        expect(text).not.toContain(DEFAULT_I18N_DE.activePlan);
        for (const raw of ['PRO', 'pv-7c1', 'bv-1', 'raw', '{']) expect(text).not.toContain(raw);
        expect(wrapper.findAll('button')).toEqual([]);
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('is not there where the subscription was concluded without an offer', () => {
        const { wrapper, rows } = panel(null);
        expect(rows.size).toBe(0);
        expect(wrapper.text()).toContain(DEFAULT_I18N_DE.packageSnapshotNone);
    });
});

describe('the add-ons concluded with it', () => {
    test('are listed by name, one or many', () => {
        expect(panel({ bundleVersionIds: ['bv-1'] }).rows.get(ADD_ONS)).toBe('Seats');
        expect(panel({ bundleVersionIds: ['bv-1', 'bv-r1'] }).rows.get(ADD_ONS)).toBe(
            'Seats | Reports',
        );
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('are said to be none where there were none, and not mentioned where the snapshot does not say', () => {
        expect(panel({ bundleVersionIds: [] }).rows.get(ADD_ONS)).toBe(
            DEFAULT_I18N_DE.packageSnapshotBundlesEmpty,
        );
        expect(panel({ planId: 'PRO' }).rows.has(ADD_ONS)).toBe(false);
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('are counted in one line where nobody the page asks knows their names', () => {
        expect(panel({ bundleVersionIds: ['bv-1', 'gone-1', 'gone-2'] }).rows.get(ADD_ONS)).toBe(
            'Seats | Name nicht verfügbar: 2',
        );
        expect(panel({ bundleVersionIds: ['gone-1'] }, false).rows.get(ADD_ONS)).toBe(
            'Name nicht verfügbar: 1',
        );
    });
});

describe('an offer kept as a whole', () => {
    const OFFER: PackageSnapshotShape = {
        id: 'offer-1',
        planKey: 'PRO',
        lineItems: [
            { kind: 'plan', sourceVersionId: 'pv-7', titleSnapshot: 'Professional 2025' },
            { kind: 'bundle', sourceVersionId: 'gone-1', titleSnapshot: 'Videochat' },
            { kind: 'discount', sourceVersionId: null, titleSnapshot: 'Sommeraktion' },
            null,
            { kind: 'bundle', sourceVersionId: 'bv-1' },
        ],
        bundleVersionIds: ['gone-1', 'bv-1'],
        priceBreakdown: { currency: 'EUR', planNet: 49, regularNet: 59, effectiveNet: 53.1 },
    };

    test('names the plan and the add-ons as they were offered', () => {
        const { rows } = panel(OFFER);
        expect(rows.get(PLAN)).toBe('Professional 2025');
        expect(rows.get(ADD_ONS)).toBe('Videochat | Seats');
    });

    test('says what the tenant pays, with the discount taken off', () => {
        const total = DEFAULT_I18N_DE.packageSnapshotPriceTotal;
        expect(panel(OFFER).rows.get(total)).toBe('€ 53.1');
        expect(panel({ ...OFFER, priceTotalNet: 50 }).rows.get(total)).toBe('€ 50');
        const free = { ...OFFER, priceBreakdown: { effectiveNet: 0 } };
        expect(panel(free).rows.get(total)).toBe('€ 0');
        for (const priceBreakdown of [undefined, null, {}, { effectiveNet: null }]) {
            expect(panel({ ...OFFER, priceBreakdown }).rows.has(total)).toBe(false);
        }
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('says the rhythm however the snapshot spells it', () => {
        const rhythm = DEFAULT_I18N_DE.packageSnapshotCycleLabel;
        const spelled = (billingCycle: string) => {
            // SAFETY: the snapshot is JSON the application froze; an offer
            // writes its rhythm in lower case, which the declared type does not say.
            const snapshot = { billingCycle } as PackageSnapshotShape;
            return panel(snapshot).rows.get(rhythm);
        };
        expect(spelled('yearly')).toBe(DEFAULT_I18N_DE.cycleYearly);
        expect(spelled('YEARLY')).toBe(DEFAULT_I18N_DE.cycleYearly);
        expect(spelled('monthly')).toBe(DEFAULT_I18N_DE.cycleMonthly);
        expect(spelled('weekly')).toBeUndefined();
    });
});

describe('on “Plan & usage”', () => {
    const PLANS = [
        {
            id: 'PRO',
            name: 'Professional',
            monthlyNet: 29,
            yearlyNet: null,
            quotas: {},
            features: [],
        },
    ];
    /** The box over a tenant that booked `booked`, beside a catalogue answering `sold`. */
    async function theBox(
        bundleVersionIds: string[],
        booked: unknown[],
        sold: { status: number; body: unknown },
    ) {
        const usage = aRunningSubscription({
            packageSnapshot: { planId: 'PRO', bundleVersionIds },
            checkoutOfferId: 'offer-1',
        });
        const http: HttpClient = async (url) => {
            if (url.endsWith('/usage')) return reply(200, usage);
            if (url.endsWith('/plans')) return reply(200, PLANS);
            if (url.endsWith('/subscription-bundles')) return reply(200, booked);
            if (url.endsWith('/bundles')) return reply(sold.status, sold.body);
            return reply(200, url.endsWith('/feature-registry') ? {} : []);
        };
        const wrapper = mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http,
                i18n: DEFAULT_I18N_DE,
                formatCurrency: (value: number) => `€ ${value}`,
                formatDate: (value: string | Date) => String(value).slice(0, 10),
            },
        });
        mounted.push(wrapper);
        await flushPromises();
        return wrapper.find('.sp-package-snapshot').text();
    }

    test('the names come from the catalogue and from what is booked', async () => {
        const box = await theBox(['bv-1', 'bv-r1', 'gone-1'], [seatsV1()], {
            status: 200,
            body: [REPORTS],
        });
        for (const said of ['Professional', 'Seats', 'Reports', 'Name nicht verfügbar: 1']) {
            expect(box).toContain(said);
        }
        for (const raw of ['offer-1', 'bv-1', 'bv-r1', 'gone-1']) expect(box).not.toContain(raw);
    });

    // Neither says that an add-on is no longer sold: a newer version of it is,
    // or the catalogue could not be read.
    test.each([
        ['is booked and sold in a newer version', { status: 200, body: [REPORTS] }],
        ['stands in a catalogue that cannot be read', { status: 500, body: null }],
    ])('an add-on is not said to be gone where it %s', async (_case, sold) => {
        const newer = seatsV1({ bundleVersionId: 'bv-2' });
        const box = await theBox(['bv-1'], [newer], sold);
        expect(box).toContain('Name nicht verfügbar: 1');
        expect(box).not.toMatch(/angeboten: /);
    });
});
