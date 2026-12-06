// @requirement SC-CHG-008 — A change that arrives later is the headline, and has to be acknowledged
// @requirement SC-CHG-009 — The date the tenant was shown is the date the change is made on

import { afterEach, describe, expect, test } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';

import PlanChangeWizard from '../../src/PlanChangeWizard.vue';
import { defaultTenantPlanSectionI18n, planChangeWizardI18n } from '../../src/default-i18n';
import { DEFAULT_SA_LOCALE } from '@saasicat/ui-vue';
import type { BillingCycleStr, CatalogPlan, PlanChangePreviewShape } from '@saasicat/ui-vue';
import { IMMEDIATE_UPGRADE, addOnEnding } from './support/plan-change-previews.js';

// The wizard's two claims that no picture holds: a guarded step refuses to
// advance, and focus lands on the heading of the step that just appeared.
//
// Both are asserted at the wizard rather than only at `useSteps`, because the
// wiring is where they break — a guard read from the wrong ref, or a heading
// that never got the ref bound to it, leaves the composable correct and the
// wizard wrong.

const PLANS: CatalogPlan[] = [
    {
        id: 'pl-1',
        key: 'BASIC',
        name: 'Basic',
        monthlyNet: 10,
        yearlyNet: 100,
        quotas: { users: 5 },
        features: [],
    },
    {
        id: 'pl-2',
        key: 'PRO',
        name: 'Pro',
        monthlyNet: 20,
        yearlyNet: 200,
        quotas: { users: 50 },
        features: [],
    },
] as unknown as CatalogPlan[];

const PREVIEW: PlanChangePreviewShape = {
    changeType: 'UPGRADE',
    isImmediate: true,
    effectiveAt: null,
    proration: null,
    limitsCheck: {},
    featuresGained: [],
    featuresLost: [],
    blockers: [],
    warnings: [],
    target: { plan: { monthlyNet: 20, yearlyNet: 200 }, planVersionId: 'plv-2' },
    projectedTrialEndsAt: null,
} as unknown as PlanChangePreviewShape;

const i18n = planChangeWizardI18n(defaultTenantPlanSectionI18n(DEFAULT_SA_LOCALE));
const mounted: VueWrapper[] = [];

function openWizard(overrides: Record<string, unknown> = {}) {
    const wrapper = mount(PlanChangeWizard, {
        attachTo: document.body,
        props: {
            modelValue: true,
            plans: PLANS,
            currentPlanId: 'pl-1',
            currentPlanName: 'Basic',
            currentCycle: 'MONTHLY' as BillingCycleStr,
            catalogQuotaKeys: ['users'],
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string) => iso.slice(0, 10),
            quotaLabel: (key: string) => key,
            featureLabel: (key: string) => key,
            previewPlanChange: () => Promise.resolve(PREVIEW),
            changePlan: () => Promise.resolve(),
            i18n,
            ...overrides,
        },
    });
    mounted.push(wrapper as VueWrapper);
    return wrapper;
}

const panel = () => document.body.querySelector<HTMLElement>('.sp-dialog__panel')!;
const stepHeading = () => panel().querySelector<HTMLElement>('.sp-wizard__step-title')!;
const nextButton = () =>
    [...panel().querySelectorAll('button')].find((b) => b.textContent?.trim() === i18n.next)!;

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
    document.body.style.overflow = '';
});

describe('the wizard refuses a step it may not leave', () => {
    test('no plan chosen: pressing next changes nothing', async () => {
        openWizard();
        await nextTick();
        expect(stepHeading().textContent?.trim()).toBe(i18n.stepChoose);

        nextButton().click();
        await nextTick();
        expect(stepHeading().textContent?.trim()).toBe(i18n.stepChoose);
    });

    test('choosing the plan the tenant is already on is not a change', async () => {
        // Same plan, same cycle — the guard's other half, and the one that a
        // "did the user pick something" check would let through.
        const wrapper = openWizard();
        await nextTick();
        await pickPlan(wrapper, 'pl-1');

        nextButton().click();
        await nextTick();
        expect(stepHeading().textContent?.trim()).toBe(i18n.stepChoose);
    });

    test('a different plan advances', async () => {
        const wrapper = openWizard();
        await nextTick();
        await pickPlan(wrapper, 'pl-2');

        nextButton().click();
        await nextTick();
        expect(stepHeading().textContent?.trim()).toBe(i18n.stepPreview);
    });
});

describe('the next button says whether it will do anything', () => {
    // The behaviour tests above prove the guard refuses the move. They pass
    // just as well when the button is enabled and inert, which is what the
    // rewrite left behind: the old `q-btn` carried `:disable`, the replacement
    // carried nothing, and a control that looks pressable and does nothing is
    // a worse answer than one that is plainly unavailable.

    test('no plan chosen: the button is disabled', async () => {
        openWizard();
        await nextTick();
        expect(nextButton().disabled).toBe(true);
    });

    test('the plan the tenant is already on: still disabled', async () => {
        const wrapper = openWizard();
        await nextTick();
        await pickPlan(wrapper, 'pl-1');
        expect(nextButton().disabled).toBe(true);
    });

    test('a different plan: enabled', async () => {
        const wrapper = openWizard();
        await nextTick();
        await pickPlan(wrapper, 'pl-2');
        expect(nextButton().disabled).toBe(false);
    });

    test('on the preview step it follows the blockers', async () => {
        // Same binding, second step: the guard there is "no blockers", and the
        // wizard reads it through the step machine rather than beside it.
        const wrapper = openWizard({
            previewPlanChange: () =>
                Promise.resolve({
                    ...PREVIEW,
                    blockers: [{ code: 'LIMIT', message: 'over quota' }],
                } as unknown as PlanChangePreviewShape),
        });
        await nextTick();
        await pickPlan(wrapper, 'pl-2');
        nextButton().click();
        await flush();

        expect(stepHeading().textContent?.trim()).toBe(i18n.stepPreview);
        expect(nextButton().disabled).toBe(true);
    });
});

describe('focus follows the step the tenant is now on', () => {
    test('advancing moves focus to the new heading', async () => {
        const wrapper = openWizard();
        await nextTick();
        await pickPlan(wrapper, 'pl-2');

        nextButton().click();
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(stepHeading());
        expect(stepHeading().textContent?.trim()).toBe(i18n.stepPreview);
    });

    test('a refused move leaves focus alone', async () => {
        openWizard();
        await nextTick();
        const before = document.activeElement;

        nextButton().click();
        await nextTick();
        await nextTick();
        expect(document.activeElement).toBe(before);
    });
});

describe('the progress list says where the tenant is without relying on colour', () => {
    test('exactly one step is marked current, and it carries a word', async () => {
        openWizard();
        await nextTick();
        const current = panel().querySelectorAll('[aria-current="step"]');
        expect(current).toHaveLength(1);
        expect(current[0]!.textContent).toContain(i18n.stepChoose);
    });
});

/** Lets the preview promise settle and the wizard re-render. */
async function flush() {
    await Promise.resolve();
    await nextTick();
    await nextTick();
}

/** Clicks the plan tile in the grid, the way a tenant does. */
async function pickPlan(wrapper: VueWrapper, planId: string) {
    wrapper.findComponent({ name: 'PlanGrid' }).vm.$emit('update:modelValue', planId);
    await nextTick();
}

/** Walks from the plan grid to the confirmation, the way a tenant does. */
async function reachConfirmation(wrapper: VueWrapper) {
    await nextTick();
    await pickPlan(wrapper, 'pl-2');
    nextButton().click();
    await flush();
    nextButton().click();
    await flush();
}

const confirmButton = () =>
    [...panel().querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === i18n.confirmAction,
    )!;

// @requirement SC-CHG-023 — A plan change binds the version its preview showed, or nothing
describe('the confirmation binds the version it showed', () => {
    test('it sends the version of the preview on screen', async () => {
        const sent: unknown[][] = [];
        const wrapper = openWizard({
            changePlan: (...args: unknown[]) => {
                sent.push(args);
                return Promise.resolve();
            },
        });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        expect(sent).toEqual([['pl-2', 'MONTHLY', 'plv-2']]);
    });

    test('refused because the plan changed, it shows the plan as it stands and says why', async () => {
        // A successor went on sale while the page was open. The refusal
        // carries the preview as it now stands; the confirmation shows that
        // price, and the next confirmation names its version.
        const now = {
            ...PREVIEW,
            target: { plan: { monthlyNet: 25, yearlyNet: 250 }, planVersionId: 'plv-3' },
        } as unknown as PlanChangePreviewShape;
        const sent: unknown[][] = [];
        const refusal = Object.assign(new Error('409'), {
            body: {
                code: 'PLAN_CHANGE_QUOTE_CHANGED',
                message: 'This plan changed since it was shown.',
                params: { planVersionId: 'plv-2' },
                preview: now,
            },
        });
        const wrapper = openWizard({
            changePlan: (...args: unknown[]) => {
                sent.push(args);
                return sent.length === 1 ? Promise.reject(refusal) : Promise.resolve();
            },
        });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        expect(panel().textContent).toContain(i18n.issueMessages.PLAN_CHANGE_QUOTE_CHANGED);
        expect(panel().textContent).toContain('€ 25.00');

        confirmButton().click();
        await flush();
        expect(sent[1]).toEqual(['pl-2', 'MONTHLY', 'plv-3']);
    });
});

describe('a change blocked at the moment it is made', () => {
    const blocked = (blockers: unknown[]) =>
        Object.assign(new Error('400'), {
            body: { code: 'PLAN_CHANGE_BLOCKED', message: 'Plan change is blocked.', blockers },
        });
    const OVER = {
        code: 'QUOTA_OVER_TARGET',
        message: 'Current usage 6 exceeds the target limit 5 (vehicles) in the Basic plan.',
        params: { used: 6, targetMax: 5, quotaKey: 'vehicles', planName: 'Basic' },
    };

    test('lists each reason the refusal carries under why it was refused', async () => {
        const wrapper = openWizard({ changePlan: () => Promise.reject(blocked([OVER])) });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        const error = panel().querySelector('.sp-wizard__error--spaced');
        expect(error?.textContent).toContain(i18n.issueMessages.PLAN_CHANGE_BLOCKED);
        expect(
            [...(error?.querySelectorAll('li') ?? [])].map((li) => li.textContent?.trim()),
        ).toEqual([
            'Current usage 6 exceeds the target limit 5 (vehicles) in the Basic plan. Please reduce usage first.',
        ]);
    });

    test('does not show an earlier refusal’s reasons while the next attempt is under way', async () => {
        let attempt = 0;
        const wrapper = openWizard({
            changePlan: () => {
                attempt += 1;
                return attempt === 1 ? Promise.reject(blocked([OVER])) : new Promise(() => {});
            },
        });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();
        expect(panel().querySelectorAll('.sp-wizard__error--spaced li')).toHaveLength(1);

        confirmButton().click();
        await flush();

        expect(panel().querySelectorAll('.sp-wizard__error--spaced li')).toHaveLength(0);
        expect(panel().textContent).not.toContain('Current usage 6 exceeds');
    });
});

describe('a refused change always says why', () => {
    test('a body with no code and a list of messages falls back to the thrown text', async () => {
        // The shape a validation pipe answers with: nothing a catalogue can
        // resolve, so the reader is shown the error rather than an empty line.
        const refusal = Object.assign(new Error('Bad Request'), {
            body: { statusCode: 400, message: ['plan must be a string'], error: 'Bad Request' },
        });
        const wrapper = openWizard({ changePlan: () => Promise.reject(refusal) });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        const error = panel().querySelector('.sp-wizard__error--spaced');
        expect(error?.textContent?.trim()).toBe('Bad Request');
    });
});

describe('a change refused because the subscription moved meanwhile', () => {
    // An add-on the preview said would end was cancelled, or ended, between the
    // preview and the click. The server changes nothing and answers
    // `SUBSCRIPTION_CHANGED`; the wizard asks again, so what the reader confirms
    // next is what the change does now.
    test('says nothing was changed and shows the preview as it stands now', async () => {
        const before: PlanChangePreviewShape = {
            ...IMMEDIATE_UPGRADE,
            addOnsEnding: [addOnEnding('DMS', 7.5)],
            creditCurrency: 'EUR',
            dueNet: 17.5,
        };
        let asked = 0;
        const refusal = Object.assign(new Error('409'), {
            body: {
                code: 'SUBSCRIPTION_CHANGED',
                message:
                    'This subscription changed while the request was being decided. Reload it.',
            },
        });
        const wrapper = openWizard({
            previewPlanChange: () => Promise.resolve(asked++ === 0 ? before : IMMEDIATE_UPGRADE),
            changePlan: () => Promise.reject(refusal),
        });
        await reachConfirmation(wrapper);
        expect(panel().querySelector('.sp-addon-credits')).not.toBeNull();

        confirmButton().click();
        await flush();
        await flush();

        expect(asked).toBe(2);
        const error = panel().querySelector('.sp-wizard__error--spaced');
        expect(error?.textContent?.trim()).toBe(i18n.subscriptionChanged);
        expect(panel().querySelector('.sp-addon-credits')).toBeNull();
        expect(panel().querySelector('.sp-wizard__price-row')?.textContent).toContain('€ 25.00');
    });
});
