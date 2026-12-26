// @requirement SC-CHG-008 — A change that arrives later is the headline, and has to be acknowledged
// @requirement SC-CHG-009 — The date the tenant was shown is the date the change is made on

import { afterEach, describe, expect, test } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';

import PlanChangeWizard from '../../src/PlanChangeWizard.vue';
import { defaultTenantPlanSectionI18n, planChangeWizardI18n } from '../../src/default-i18n';
import { DEFAULT_SA_LOCALE } from '@saasicat/ui-vue';
import type { BillingCycleStr, CatalogPlan, PlanChangePreviewShape } from '@saasicat/ui-vue';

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

// @requirement SC-UI-006 — What a person is shown after a failure is what the failing side said
describe('a preview or a change that fails says why', () => {
    const IN_ITS_OWN_WORDS = 'Your contract is managed by your reseller.';

    for (const [failed, error, said] of [
        ['in the words of the application', () => new Error(IN_ITS_OWN_WORDS), IN_ITS_OWN_WORDS],
        [
            'by a request without a reason',
            () => new TypeError('Failed to fetch'),
            i18n.requestFailed,
        ],
        [
            'by a client that names the status alone',
            () => Object.assign(new Error('HTTP 502'), { status: 502 }),
            i18n.requestFailed,
        ],
        [
            'by a refusal the application read with axios',
            () =>
                Object.assign(new Error('Request failed with status code 409'), {
                    response: {
                        status: 409,
                        data: { code: 'PLAN_CHANGE_BLOCKED', message: 'Blocked.' },
                    },
                }),
            i18n.issueMessages.PLAN_CHANGE_BLOCKED!,
        ],
    ] as const) {
        test(`the preview, ${failed}`, async () => {
            const wrapper = openWizard({ previewPlanChange: () => Promise.reject(error()) });
            await nextTick();
            await pickPlan(wrapper, 'pl-2');
            nextButton().click();
            await flush();

            expect(panel().textContent).toContain(said);
        });

        test(`the change, ${failed}`, async () => {
            const wrapper = openWizard({ changePlan: () => Promise.reject(error()) });
            await reachConfirmation(wrapper);
            confirmButton().click();
            await flush();

            expect(panel().textContent).toContain(said);
        });
    }
});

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
            'Current usage 6 exceeds the limit of 5 (vehicles) you would have on the Basic plan. Please reduce usage first.',
        ]);
    });

    test('names the quota and the plan as the wizard shows them, whoever built its strings', async () => {
        const named = { quotaLabel: (key: string) => (key === 'vehicles' ? 'Vehicles' : key) };
        const onThePlan = {
            code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            message: 'Not on this plan.',
            params: { planKey: 'pl-2', allowedPlanKeys: 'pl-1' },
        };
        const wrapper = openWizard({
            ...named,
            changePlan: () => Promise.reject(blocked([OVER, onThePlan])),
        });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        const [quota, plan] = [...panel().querySelectorAll('.sp-wizard__error--spaced li')].map(
            (li) => li.textContent,
        );
        expect(quota).toContain('(Vehicles)');
        expect(plan).toContain('Pro');
        expect(plan).toContain('Basic');
        expect(plan).not.toContain('pl-');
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
    test('a body with no code and a list of messages is said as a sentence of the catalogue', async () => {
        // The shape a validation pipe answers with: nothing a catalogue can
        // resolve, and nothing a tenant can act on.
        const refusal = Object.assign(new Error('Bad Request'), {
            body: { statusCode: 400, message: ['plan must be a string'], error: 'Bad Request' },
        });
        const wrapper = openWizard({ changePlan: () => Promise.reject(refusal) });
        await reachConfirmation(wrapper);
        confirmButton().click();
        await flush();

        const error = panel().querySelector('.sp-wizard__error--spaced');
        expect(error?.textContent?.trim()).toBe(
            'That did not work. Please reload the page and try again.',
        );
    });
});
