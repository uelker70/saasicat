// @requirement SC-BUN-074 — A tenant reads what a booking commits to before confirming it

import { afterEach, describe, expect, test, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { computed, nextTick } from 'vue';

import BundlePreviewDialog from '../../src/tenant-plan-section/BundlePreviewDialog.vue';
import { defaultTenantPlanSectionI18n } from '../../src/default-i18n';
import { TENANT_I18N_KEY } from '../../src/tenant-i18n';
import type { BundleAddPreviewShape } from '@saasicat/ui-vue';

import { answered } from './support/server-days.js';

// What a tenant is told before they agree to a bundle.
//
// A bundle runs in step with the plan that pays for it: its periods end on the
// plan's billing day, and it ends when the plan does, without a cancellation of
// its own. Both of those are terms of the booking, so both have to be on the
// screen the tenant confirms — the first period they are committing to, the day
// the plan takes it down with it, and the fact that a period cut short that way
// is not refunded.
//
// The panel is teleported to `document.body`, so it is read from there;
// `wrapper.find` never sees a teleported node and a test looking for it in the
// wrapper would pass by finding nothing.

/** A booking's preview as the service answers it; the route adds the days (`asAnswered`). */
const BASE: Omit<
    BundleAddPreviewShape,
    'minimumTermEndsDays' | 'firstPeriodEndDays' | 'endsWithPlanDays'
> = {
    action: 'add',
    bundle: {
        bundleVersionId: 'bv-1',
        bundleKey: 'ANALYTICS',
        label: 'Analytics',
        features: [],
        quotas: {},
    },
    billingCycle: 'MONTHLY',
    blockers: [],
    warnings: [],
    proration: null,
    nextPeriodPriceNet: 900,
    minimumTermMonths: 0,
    minimumTermEndsAt: null,
    firstPeriodEnd: '2026-06-01T00:00:00.000Z',
    endsWithPlanAt: null,
    missingRequires: [],
    redundantFeatures: [],
};

const mounted: VueWrapper[] = [];
const panel = () => document.body.querySelector<HTMLElement>('.sp-dialog__panel');
/** The text of every list entry in the panel. */
const listed = () => [...panel()!.querySelectorAll('li')].map((item) => item.textContent?.trim());

/** The moments a preview may carry, as ISO text. */
interface PreviewMoments {
    action: string;
    minimumTermEndsAt?: string | null;
    firstPeriodEnd?: string | null;
    endsWithPlanAt?: string | null;
    effectiveAt?: string | null;
}

/** `preview` as the server answers it: with the days of its moments. */
function asAnswered<Preview extends PreviewMoments>(preview: Preview) {
    return preview.action === 'cancel'
        ? answered(preview, ['effectiveAt'])
        : answered(preview, ['minimumTermEndsAt', 'firstPeriodEnd', 'endsWithPlanAt']);
}

function mountPreview<Preview extends PreviewMoments>(
    preview: Preview,
    locale?: 'de' | 'en',
    loading = false,
    names: { planLabel?(key: string): string; bundleLabel?(key: string): string } = {},
) {
    // `as never` on the component collapses the options type along with it, so
    // the options are built separately and handed over as one value.
    const options: Record<string, unknown> = {
        attachTo: document.body,
        global: locale
            ? {
                  provide: {
                      [TENANT_I18N_KEY as symbol]: computed(() =>
                          defaultTenantPlanSectionI18n(locale),
                      ),
                  },
              }
            : {},
        props: {
            modelValue: true,
            preview: asAnswered(preview),
            loading,
            error: null,
            submitting: false,
            subscriptionStatus: 'ACTIVE',
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string) => iso.slice(0, 10),
            featureLabel: (key: string) => key,
            ...names,
        },
    };
    const wrapper = mount(BundlePreviewDialog as never, options as never);
    mounted.push(wrapper as VueWrapper);
    return wrapper;
}

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
    document.body.style.overflow = '';
});

describe('the first period is named before it is agreed to', () => {
    test('the date the first period runs to is on the screen', async () => {
        mountPreview(BASE);
        await nextTick();
        expect(panel()!.textContent).toContain('2026-06-01');
    });

    test('a booking with no period to align to says nothing rather than nothing-as-a-date', async () => {
        // A trial, or a subscription not yet started: the backend answers null
        // rather than inventing a period, and a row reading "until —" would be
        // a commitment the tenant cannot check.
        mountPreview({ ...BASE, firstPeriodEnd: null });
        await nextTick();
        expect(panel()!.textContent).not.toContain('First billing period');
        expect(panel()!.textContent).not.toContain('null');
    });
});

describe('the minimum term says its length and its last day', () => {
    test.each([
        ['de', 1, '1 Monat, bis 2026-05-31'],
        ['de', 12, '12 Monate, bis 2026-05-31'],
        ['en', 1, '1 month, until 2026-05-31'],
        ['en', 12, '12 months, until 2026-05-31'],
    ] as const)('in %s, over %i', async (locale, minimumTermMonths, term) => {
        const preview = {
            ...BASE,
            minimumTermMonths,
            minimumTermEndsAt: '2026-05-31T22:00:00.000Z',
        };
        mountPreview(preview, locale);
        await nextTick();
        expect(panel()!.textContent?.replace(/\s+/g, ' ')).toContain(term);
    });
});

describe('ending with the plan is stated, not left to be discovered', () => {
    test('a plan that is already ending names the day', async () => {
        mountPreview({ ...BASE, endsWithPlanAt: '2026-08-01T00:00:00.000Z' });
        await nextTick();
        expect(panel()!.textContent).toContain('2026-08-01');
        expect(panel()!.textContent).toContain('Ends with the plan');
    });

    test('a plan that runs on shows no end date', async () => {
        mountPreview(BASE);
        await nextTick();
        expect(panel()!.textContent).not.toContain('Ends with the plan on');
    });

    test('the no-refund rule holds whether or not the plan is ending', async () => {
        // It is a term of every booking, not a warning about this one. A
        // warning that always fires teaches people to skip warnings, so this
        // sits in the price block and reads the same either way.
        for (const endsWithPlanAt of [null, '2026-08-01T00:00:00.000Z']) {
            mountPreview({ ...BASE, endsWithPlanAt });
            await nextTick();
            expect(panel()!.textContent).toContain('not refunded');
            mounted.splice(0).forEach((w) => w.unmount());
            document.body.innerHTML = '';
        }
    });

    test('a cancellation preview does not repeat the booking terms', async () => {
        // Nothing is being committed to here — the terms belong to the act of
        // booking, and restating them on the way out is noise.
        mountPreview({
            action: 'cancel',
            subscriptionBundleId: 'sb-1',
            bundle: BASE.bundle,
            billingCycle: 'MONTHLY',
            effectiveAt: '2026-06-01T00:00:00.000Z',
            nextPeriodSavingsNet: 900,
            blockers: [],
            warnings: [],
        });
        await nextTick();
        expect(panel()!.textContent).not.toContain('not refunded');
        expect(panel()!.textContent).not.toContain('First billing period');
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a reason the booking cannot be made reads in the chosen language', () => {
    /** The refusal for a plan the subscription is set to move to, with the English the backend sends. */
    const upcoming = (planKey: string, from: string) => ({
        code: 'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN',
        message: `This add-on cannot run on the ${planKey} plan, which the subscription moves to with effect from ${from}.`,
        params: { planKey, billingCycle: 'YEARLY', from },
    });

    test('each of two reasons with one code, with its own values', async () => {
        // A booking can meet two plans it is set to move to: a change it
        // scheduled, and a retirement it was told of.
        mountPreview(
            { ...BASE, blockers: [upcoming('BASIC', '2027-01-01'), upcoming('PRO', '2027-03-01')] },
            'de',
        );
        await nextTick();
        expect(listed()).toEqual(
            expect.arrayContaining([
                'Ihr Abonnement wechselt am 2027-01-01 in das Paket BASIC. Dazu lässt sich dieses Zusatzpaket nicht buchen.',
                'Ihr Abonnement wechselt am 2027-03-01 in das Paket PRO. Dazu lässt sich dieses Zusatzpaket nicht buchen.',
            ]),
        );
    });

    test('and read again in another order, each still keeps its own', async () => {
        // A list keyed by the code alone cannot tell the two apart once Vue has
        // to match the old entries to the new by key, and it says so.
        const incompatible = {
            code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            message: 'not for this plan',
            params: { bundleVersionId: 'bv-1', planKey: 'STARTER', allowedPlanKeys: 'PRO' },
        };
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const wrapper = mountPreview(
            {
                ...BASE,
                blockers: [
                    upcoming('BASIC', '2027-01-01'),
                    upcoming('PRO', '2027-03-01'),
                    incompatible,
                ],
            },
            'en',
        );
        await nextTick();
        // Typed as the mount is, through `never`: see `mountPreview`.
        await wrapper.setProps({
            preview: {
                ...BASE,
                blockers: [
                    incompatible,
                    upcoming('PRO', '2027-03-01'),
                    upcoming('BASIC', '2027-01-01'),
                ],
            },
        } as never);
        const duplicates = warn.mock.calls.filter(([message]) =>
            String(message).includes('Duplicate keys'),
        );
        warn.mockRestore();

        expect(duplicates).toEqual([]);
        expect(listed()).toEqual(
            expect.arrayContaining([
                'This add-on cannot run on the PRO plan, which the subscription moves to with effect from 2027-03-01.',
                'This add-on cannot run on the BASIC plan, which the subscription moves to with effect from 2027-01-01.',
            ]),
        );
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a reason against the plan of today reads as a sentence, not as data', () => {
    test('naming the plan rather than the version, and the rhythm in words of its own', async () => {
        mountPreview(
            {
                ...BASE,
                blockers: [
                    {
                        code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
                        message:
                            "BundleVersion 'f3d1c0de-0000-4000-8000-000000000001' is not compatible",
                        params: {
                            bundleVersionId: 'f3d1c0de-0000-4000-8000-000000000001',
                            planKey: 'BASIC',
                            allowedPlanKeys: 'STANDARD, PRO',
                        },
                    },
                    {
                        code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                        message: 'This bundle has no monthly price for the BASIC plan.',
                        params: { billingCycle: 'MONTHLY', planKey: 'BASIC' },
                    },
                ],
            },
            'de',
        );
        await nextTick();
        const text = panel()!.textContent ?? '';

        expect(listed()).toEqual(
            expect.arrayContaining([
                'Dieses Zusatzpaket lässt sich zum Paket BASIC nicht buchen. Buchbar ist es zu: STANDARD, PRO.',
                'Für das Paket BASIC hat dieses Zusatzpaket in diesem Abrechnungsrhythmus keinen Preis. Es kann hier deshalb nicht gebucht werden.',
            ]),
        );
        expect(text).not.toContain('f3d1c0de');
        expect(text).not.toContain('MONTHLY');
    });
});

describe('an add-on the tenant already holds is refused on the screen, by its code', () => {
    /** The blockers the server sends for an add-on covered today and on the plan moved to. */
    const COVERED = [
        {
            code: 'BUNDLE_ALREADY_COVERED',
            message: 'Every feature of Premium is already included in PRO, Archive.',
            params: { bundleName: 'Premium', coveredBy: 'PRO, Archive' },
        },
        {
            code: 'BUNDLE_COVERED_ON_UPCOMING_PLAN',
            message: 'Every feature of Premium is included in BUSINESS, Archive.',
            params: { bundleName: 'Premium', coveredBy: 'BUSINESS, Archive', from: '2027-01-01' },
            dayParams: ['from'],
        },
    ];

    for (const [locale, sentences] of [
        [
            'de',
            [
                'Alle Funktionen von Premium sind schon in PRO, Archive enthalten. Mit der Buchung würden Sie sie doppelt bezahlen.',
                'Ab 2027-01-01, wenn Ihr Abonnement wechselt, sind alle Funktionen von Premium in BUSINESS, Archive enthalten. Mit der Buchung würden Sie sie doppelt bezahlen.',
            ],
        ],
        [
            'en',
            [
                'Every feature of Premium is already included in PRO, Archive. Booking it would mean paying for them twice.',
                'From 2027-01-01, when the subscription changes, every feature of Premium is included in BUSINESS, Archive. Booking it would mean paying for them twice.',
            ],
        ],
    ] as const) {
        test(`in ${locale}, naming what covers it, and the booking cannot be confirmed`, async () => {
            mountPreview({ ...BASE, blockers: COVERED }, locale);
            await nextTick();
            expect(listed()).toEqual(expect.arrayContaining([...sentences]));
            const confirm = [...panel()!.querySelectorAll('button')].find((button) =>
                button.classList.contains('sp-btn--solid'),
            );
            expect(confirm?.disabled).toBe(true);
        });
    }
});

// @requirement SC-UI-031 — What a tenant agrees to is in view beside the button that agrees to it
describe('what is confirmed stands directly above the confirmation, outside what scrolls', () => {
    const terms = () => panel()!.querySelector('.sp-dialog__terms')!;
    const body = () => panel()!.querySelector('.sp-dialog__body')!;

    test('the price, the first period and the term of a booking', async () => {
        mountPreview(BASE);
        await nextTick();

        expect(terms().textContent).toContain('900.00');
        expect(terms().textContent).toContain('2026-06-01');
        expect(terms().nextElementSibling?.querySelector('.sp-btn--solid')).not.toBeNull();
        expect(body().textContent).not.toContain('900.00');
    });

    test('the day a cancellation lands and what it saves', async () => {
        mountPreview({
            action: 'cancel',
            bundle: BASE.bundle,
            effectiveAt: '2026-06-01T00:00:00.000Z',
            nextPeriodSavingsNet: 900,
            blockers: [],
            warnings: [],
        });
        await nextTick();

        expect(terms().textContent).toContain('2026-06-01');
        expect(terms().textContent).toContain('900.00');
    });

    test('while what is asked is loading, no terms — and the region is there to announce them', async () => {
        mountPreview(BASE, 'en', true);
        await nextTick();

        expect(terms().getAttribute('aria-live')).toBe('polite');
        expect(terms().textContent?.trim()).toBe('');
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a feature the tenant has already', () => {
    const TWICE = {
        ...BASE,
        redundantFeatures: [
            { featureKey: 'export', coveredBy: 'PLAN', coveredByKey: 'PRO' },
            { featureKey: 'audit', coveredBy: 'BUNDLE', coveredByKey: 'COMPLIANCE' },
        ],
    };
    const NAMES = {
        planLabel: (key: string) => (key === 'PRO' ? 'Professional' : key),
        // A name is text, also where it reads like a pattern of a replacement.
        bundleLabel: (key: string) => (key === 'COMPLIANCE' ? 'Recht & $& Ordnung' : key),
    };
    const lines = () => listed().map((line) => line?.replace(/\s+/g, ' '));

    test('is said to be in the plan or the add-on, by its name', async () => {
        mountPreview(TWICE, 'de', false, NAMES);
        await nextTick();
        expect(lines()).toEqual([
            'export — schon in Ihrem Paket „Professional“',
            'audit — schon im Zusatzpaket „Recht & $& Ordnung“',
        ]);
    });

    test('in English with English quotation marks, and by the key without a name', async () => {
        mountPreview(TWICE, 'en');
        await nextTick();
        expect(lines()).toEqual([
            'export — already in the plan “PRO”',
            'audit — already in the add-on “COMPLIANCE”',
        ]);
    });
});
