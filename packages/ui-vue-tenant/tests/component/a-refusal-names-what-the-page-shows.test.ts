// A refusal names a plan, a quota, a feature, a billing cycle or a reason by
// the word the page shows it by, never by the key or the word of the code the
// server sent.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
// @requirement SC-LANG-006 — Text a customer reads carries its values beside its code, not inside a sentence

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { BundleVersionOfferWithDays } from '@saasicat/core';
import type { HttpClient } from '@saasicat/ui-vue';
import { afterEach, describe, expect, test } from 'vitest';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import TenantPlanSection from '../../src/TenantPlanSection.vue';
import {
    DEFAULT_I18N_DE,
    DEFAULT_I18N_EN,
    planChangeWizardI18n,
    type TenantPlanSectionI18n,
} from '../../src/default-i18n';
import { hookFailureMessage, issueSentence, refusalMessage } from '../../src/refusal-of.js';
import { aServer, reply, seatsV1 } from './support/add-on-bookings.js';
import {
    CONFIRM,
    PLANS,
    PREVIEW,
    TAKE_OUT,
    TERMS,
    aTenantThatCanComeBack,
    buttonIn,
    click,
    dialog,
    mountBanner,
    openAndChoose,
    unmountAll,
    type Answer,
} from './support/an-ended-tenant.js';
import { answered } from './support/server-days.js';

const formatDate = (value: string | Date): string => `<${String(value).slice(0, 10)}>`;
const formatCurrency = (amount: number): string => String(amount);

const NAMES = {
    plan: (key: string) => (key === 'PRO' ? 'Professional' : key === 'BIZ' ? 'Business' : key),
    quota: (key: string) => (key === 'users' ? 'Benutzer' : key),
    feature: (key: string) => (key === 'DMS' ? 'Dokumente' : key === 'API' ? 'Zugang' : key),
};
const NAMED: TenantPlanSectionI18n = { ...DEFAULT_I18N_DE, issueNames: NAMES };

interface Refusal {
    code: string;
    message: string;
    params?: Record<string, string | number | readonly string[]>;
    dayParams?: readonly string[];
    /** Two refusals carry their features beside the values, for a caller that reads them there. */
    missingRequires?: readonly string[];
    featureKey?: string;
    featureKeys?: readonly string[];
    offers?: readonly string[];
    scheduledChange?: { planKey: string };
}

const said = (body: Refusal, i18n: TenantPlanSectionI18n = NAMED): string =>
    refusalMessage(Object.assign(new Error('422'), { body }), i18n, formatDate, formatCurrency);

const OVER_QUOTA = {
    code: 'QUOTA_OVER_TARGET',
    message: 'Current usage 11 exceeds the target limit 5 (users) in the Basic plan.',
    params: { used: '11', targetMax: 5, quotaKey: 'users', planName: 'Basic' },
};
const WRONG_PLAN = {
    code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
    message: 'Not on this plan.',
    params: { planKey: 'PRO', allowedPlanKeys: 'BIZ, GONE' },
};

describe('a refusal the tenant reads', () => {
    test('names the plan, and each plan of a list', () => {
        const sentence = said(WRONG_PLAN);
        expect(sentence).toContain('Professional');
        expect(sentence).toContain('Business, GONE');
        expect(sentence).not.toContain('PRO');
        expect(sentence).not.toContain('BIZ');
    });

    test('names the quota', () => {
        expect(said(OVER_QUOTA)).toContain('(Benutzer)');
    });

    test('names the features of a list, beside the values as well as among them', () => {
        const joined = said({
            code: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
            message: 'The bundle requires [DMS, API].',
            params: { features: 'DMS, API' },
        });
        expect(joined).toContain('Dokumente, Zugang');
        const listed = said({
            code: 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED',
            message: '[DMS, API] are missing.',
            missingRequires: ['DMS', 'API'],
        });
        expect(listed).toContain('Dokumente, Zugang');
        const locked = said({
            code: 'FEATURE_NOT_LICENSED',
            message: 'Feature DMS is not included in the current plan.',
            featureKey: 'DMS',
            featureKeys: ['DMS'],
            offers: [],
        });
        expect(locked).toContain('Dokumente');
        expect(locked).not.toContain('DMS');
    });

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    test('about the change scheduled before says which one, and that nothing was changed', () => {
        const incomplete = {
            code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
            message: 'The billing address is not complete yet.',
            params: { missing: ['street', 'city'] },
        };
        const about = { ...incomplete, scheduledChange: { planKey: 'BIZ' } };

        expect(said(about)).toBe(
            `Ihr vorgemerkter Wechsel zu Business konnte noch nicht ausgeführt werden, deshalb wurde nichts geändert. Grund: ${said(incomplete)}`,
        );
        const english: TenantPlanSectionI18n = { ...DEFAULT_I18N_EN, issueNames: NAMES };
        expect(said(about, english)).toBe(
            `Your scheduled change to Business could not be made yet, so nothing was changed. Reason: ${said(incomplete, english)}`,
        );
        expect(said(about, DEFAULT_I18N_EN)).toContain('scheduled change to BIZ could not');
        expect(said({ ...about, code: 'NOBODY_WORDED_IT', message: 'NOBODY_WORDED_IT' })).toBe(
            DEFAULT_I18N_DE.requestFailed,
        );
        // The page that lists it before the click says the same sentence.
        expect(issueSentence(about, NAMED, formatDate)).toBe(said(about));
        expect(issueSentence(about, english, formatDate)).toBe(said(about, english));
        expect(issueSentence(incomplete, NAMED, formatDate)).toBe(said(incomplete));
    });

    test('names a billing cycle and a reason in the language of the page', () => {
        const notOffered = {
            code: 'CHECKOUT_OFFER_PLAN_NOT_OFFERED',
            message: "Plan 'PRO' is not offered with a yearly price at the moment.",
            params: { planKey: 'PRO', billingCycle: 'yearly' },
        };
        expect(said(notOffered)).toContain('jährlich');
        expect(said(notOffered, DEFAULT_I18N_EN)).toContain('a yearly price');
        const wrongPlan = {
            code: 'CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED',
            message: 'The promo code cannot be applied to this offer (PLAN_MISMATCH).',
            params: { reason: 'PLAN_MISMATCH' },
        };
        expect(said(wrongPlan)).toContain('der Code gilt nicht für dieses Paket');
        expect(said(wrongPlan, DEFAULT_I18N_EN)).toContain('the code does not apply to this plan');
    });

    test('writes a day as a day beside the plan it names', () => {
        const sentence = said({
            code: 'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN',
            message: 'This bundle cannot run on the PRO plan.',
            params: { planKey: 'PRO', from: '2027-01-01' },
            dayParams: ['from'],
        });
        expect(sentence).toContain('Professional');
        expect(sentence).toContain('<2027-01-01>');
    });

    test('reads the same as a blocker, and where a hook of the application was refused', () => {
        expect(issueSentence(OVER_QUOTA, NAMED, formatDate)).toBe(said(OVER_QUOTA));
        expect(
            hookFailureMessage(
                { response: { status: 422, data: OVER_QUOTA } },
                NAMED,
                formatDate,
                formatCurrency,
            ),
        ).toBe(said(OVER_QUOTA));
    });

    test('reads the same in the wizard, whose strings are built from the section’s', () => {
        expect(issueSentence(OVER_QUOTA, planChangeWizardI18n(NAMED), formatDate)).toContain(
            '(Benutzer)',
        );
    });
});

describe('where nobody names a value', () => {
    test('a key stays the key, and a word of the code the word', () => {
        const { issueValues: _none, ...without } = DEFAULT_I18N_DE;
        expect(said(OVER_QUOTA, without)).toContain('(users)');
        const refused = {
            code: 'PROMO_CODE_NOT_REDEEMABLE',
            message: 'Code cannot be redeemed: EXPIRED',
            params: { reason: 'EXPIRED' },
        };
        expect(said(refused, without)).toContain('EXPIRED');
    });

    test('and a value the sentence needs and the refusal lacks leaves the server’s own', () => {
        const { code, message } = OVER_QUOTA;
        expect(said({ code, message, params: { used: '11' } })).toBe(message);
        expect(said({ code, message })).toBe(message);
    });
});

describe('the page the tenant is on brings the names it shows', () => {
    const mounted: { unmount(): void }[] = [];
    afterEach(() => {
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = '';
    });

    const OFFERED = {
        bundleVersionId: 'bv-2',
        bundleKey: 'SEATS',
        label: 'Seats',
        version: 2,
        features: ['SEATS'],
        quotas: { seats: 10 },
        monthlyNet: 9,
        yearlyNet: 90,
    };
    const OFFER: BundleVersionOfferWithDays = answered(
        {
            subscriptionBundleId: 'sb-1',
            planKey: 'STANDARD',
            billingCycle: 'MONTHLY' as const,
            bound: { ...OFFERED, bundleVersionId: 'bv-1', version: 1, quotas: { seats: 5 } },
            offered: OFFERED,
            class: 'improvement' as const,
            changes: [],
            takesEffectAt: '2026-10-15T09:00:00.000Z',
        },
        ['takesEffectAt'],
    );
    const LACKS_A_FEATURE = {
        code: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
        message: 'The bundle requires [DMS].',
        params: { features: 'DMS' },
    };

    /** A server that refuses the switch of the booked add-on with `refusal`. */
    function refusing(refusal: Refusal): HttpClient {
        const billing = aServer(
            () => [seatsV1({ offer: OFFER })],
            '/sb-1/version-offer/accept',
            () => ({ status: 422, body: refusal }),
        );
        const plans = [
            { id: 'STANDARD', name: 'Standard-Paket', monthlyNet: 49, yearlyNet: 490, quotas: {} },
        ];
        return (url, init) =>
            url.endsWith('/plans') ? Promise.resolve(reply(200, plans)) : billing(url, init);
    }

    /** Takes the newer version beside the add-on, and reads the page. */
    async function textAfterTheSwitch(wrapper: VueWrapper): Promise<string> {
        mounted.push(wrapper);
        await flushPromises();
        await wrapper.find('.sp-version-offer__actions button').trigger('click');
        await flushPromises();
        return wrapper.text();
    }

    const planSection = (refusal: Refusal, i18n: Partial<TenantPlanSectionI18n> = {}) =>
        mount(TenantPlanSection, {
            attachTo: document.body,
            props: {
                http: refusing(refusal),
                formatCurrency,
                formatDate,
                quotaLabel: NAMES.quota,
                featureLabel: NAMES.feature,
                i18n: { ...DEFAULT_I18N_DE, ...i18n },
                showBundleStore: true,
            },
        });
    const addOnsPage = (refusal: Refusal, i18n: Partial<TenantPlanSectionI18n> = {}) =>
        mount(MySubscriptionBundlesPage, {
            attachTo: document.body,
            props: {
                billingEndpoint: '/api',
                http: refusing(refusal),
                quotaLabel: NAMES.quota,
                featureLabel: NAMES.feature,
                i18n: { ...DEFAULT_I18N_DE, ...i18n },
            },
        });

    test('“Plan & usage”: the plan from the catalogue, the quota and the feature from the application', async () => {
        const incompatible = {
            ...WRONG_PLAN,
            params: { planKey: 'STANDARD', allowedPlanKeys: 'STANDARD, GONE' },
        };
        const planText = await textAfterTheSwitch(planSection(incompatible));
        expect(planText).toContain('Standard-Paket, GONE');
        expect(await textAfterTheSwitch(planSection(OVER_QUOTA))).toContain('(Benutzer)');
        expect(await textAfterTheSwitch(planSection(LACKS_A_FEATURE))).toContain('Dokumente');
    });

    test('“My add-ons”: the quota and the feature from the application', async () => {
        expect(await textAfterTheSwitch(addOnsPage(OVER_QUOTA))).toContain('(Benutzer)');
        expect(await textAfterTheSwitch(addOnsPage(LACKS_A_FEATURE))).toContain('Dokumente');
    });

    test('an application that names one of the three itself keeps the page’s other two', async () => {
        const named = (key: string) => `${NAMES.plan(key)}!`;
        const i18n = { issueNames: { plan: named } };
        expect(await textAfterTheSwitch(addOnsPage(LACKS_A_FEATURE, i18n))).toContain('Dokumente');
        expect(await textAfterTheSwitch(addOnsPage(OVER_QUOTA, i18n))).toContain('(Benutzer)');
        expect(await textAfterTheSwitch(addOnsPage(WRONG_PLAN, i18n))).toContain('Business!');
        expect(await textAfterTheSwitch(planSection(LACKS_A_FEATURE, i18n))).toContain('Dokumente');
        expect(await textAfterTheSwitch(planSection(OVER_QUOTA, i18n))).toContain('(Benutzer)');
        expect(await textAfterTheSwitch(planSection(WRONG_PLAN, i18n))).toContain('Business!');
    });

    test('“My add-ons”: what an application words itself also reads so on the cards of the page', async () => {
        const wrapper = addOnsPage(OVER_QUOTA, { versionOfferTakeAction: 'Version {version}!' });
        mounted.push(wrapper);
        await flushPromises();
        expect(wrapper.find('.sp-version-offer__actions button').text()).toBe('Version 2!');
    });
});

describe('the dialog a locked tenant opens from the banner, above every page', () => {
    afterEach(unmountAll);

    const REGISTRY = { DMS: { label: 'Documents', description: '', icon: '' } };
    const quotaLabel = (key: string) => (key === 'users' ? 'Users of the workspace' : key);
    /** The dialog with STANDARD chosen, over a server that answers with `routes`. */
    async function opened(routes: Record<string, Answer[]>) {
        const { http } = aTenantThatCanComeBack({
            'GET /billing/feature-registry': [[200, REGISTRY]],
            ...routes,
        });
        await openAndChoose(await mountBanner(http, 'en', { quotaLabel }));
    }

    test('names the quota the chosen plan is too small for', async () => {
        await opened({ [PREVIEW]: [[200, { ...TERMS, blockers: [OVER_QUOTA] }]] });
        const listed = dialog()?.querySelector('.sp-return__blockers')?.textContent;
        expect(listed).toContain('(Users of the workspace)');
        expect(listed).not.toContain('(users)');
    });

    test('names the plan and the feature a refused preview is about', async () => {
        const params = { planKey: 'STANDARD', allowedPlanKeys: 'STANDARD, GONE' };
        const plans = [{ ...PLANS[0]!, name: 'Standard package' }];
        await opened({
            'GET /billing/plans': [[200, plans]],
            [PREVIEW]: [[422, { ...WRONG_PLAN, params }]],
        });
        expect(dialog()?.textContent).toContain('Standard package, GONE');
        unmountAll();

        const lacks = {
            code: 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
            message: 'The bundle requires [DMS].',
            params: { features: 'DMS' },
        };
        await opened({ [PREVIEW]: [[422, lacks]] });
        expect(dialog()?.textContent).toContain('Documents');
        expect(dialog()?.textContent).not.toContain('DMS');
    });

    test('names the quota where the subscription itself is refused, and why', async () => {
        const blocked = {
            code: 'PLAN_CHANGE_BLOCKED',
            message: 'Plan change is blocked.',
            blockers: [OVER_QUOTA],
        };
        await opened({ [TAKE_OUT]: [[422, blocked]] });
        await click(buttonIn(dialog(), CONFIRM));
        const refused = dialog()?.querySelector('.sp-return__error')?.textContent;
        expect(refused).toContain('(Users of the workspace)');
    });
});
