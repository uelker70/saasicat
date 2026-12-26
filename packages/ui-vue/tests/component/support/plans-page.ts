// The plans page driven as an operator drives it: a plan opened from the list,
// its buttons, its wizard and its dialogs.

import { nextTick } from 'vue';
import type { VueWrapper } from '@vue/test-utils';

import PlanList from '../../../src/features/plan/PlanList.vue';
import PlanReview from '../../../src/features/plan/PlanReview.vue';
import { adminPages, standardAdminChildren } from '../../../src/pages/index.js';
import { dialog, enterTheCode, settle } from './dialog-flow.js';
import { openPlanArea, type PlanAreaSetting } from './plan-area-app.js';

export type PlansApp = Awaited<ReturnType<typeof openPlanArea>>;

/** Loads the page and its steps, so that no case waits for a module on its way. */
export async function loadThePages(): Promise<void> {
    await Promise.all([
        adminPages.PlansPage(),
        adminPages.PlanVersionEditorPage(),
        adminPages.PlanReviewPage(),
    ]);
}

export async function openPlans(setting: PlanAreaSetting = {}): Promise<PlansApp> {
    return openPlanArea(standardAdminChildren(), '/admin/plans', setting);
}

/** Opens the page of the plan called `planKey`. */
export async function openPlan(app: PlansApp, planKey = 'PRO'): Promise<void> {
    const list = app.wrapper.findComponent(PlanList);
    const plan = list.props('plans').find((candidate) => candidate.planKey === planKey);
    list.vm.$emit('openPlan', plan);
    await settle();
}

export async function openThePlan(setting: PlanAreaSetting = {}): Promise<PlansApp> {
    const app = await openPlans(setting);
    await openPlan(app);
    return app;
}

const named = (button: Element, name: string): boolean =>
    [button.textContent ?? '', button.getAttribute('title') ?? '', button.ariaLabel ?? ''].some(
        (text) => text.includes(name),
    );

/** The button on the page whose words or title contain `name`; none is `undefined`. */
export function button(app: PlansApp, name: string): HTMLButtonElement | undefined {
    const root: HTMLElement = app.wrapper.element.parentElement ?? app.wrapper.element;
    return [...root.querySelectorAll('button')].find((candidate) => named(candidate, name));
}

export async function press(app: PlansApp, name: string): Promise<void> {
    const found = button(app, name);
    if (!found) throw new Error(`no button "${name}" on the page`);
    found.click();
    await settle();
}

/** The field labelled `label` in `root`, a field being whatever carries a label and one control. */
export function field(root: ParentNode, label: string): HTMLInputElement {
    const at = [...root.querySelectorAll('.sa-field')].find((candidate) =>
        candidate.textContent?.includes(label),
    );
    const input = at?.querySelector<HTMLInputElement>('input, textarea');
    if (!input) throw new Error(`no field "${label}"`);
    return input;
}

export async function typeAt(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await nextTick();
    input.dispatchEvent(new Event('blur'));
    await nextTick();
}

export const pageText = (app: PlansApp): string => app.wrapper.text();
export const dialogText = (): string => dialog().node?.textContent ?? '';
export const dialogOpen = (): boolean =>
    [...document.querySelectorAll('.sa-dialog')].some((node) => node.isConnected);

/** Confirms the dialog on screen and answers the second factor. */
export async function confirmWithTheCode(): Promise<void> {
    dialog().submit?.click();
    await enterTheCode('123456');
}

/** Answers held back, each until it is let go. */
export function heldBack() {
    const waiting: { name: string; go: () => void }[] = [];
    return {
        hold: (name: string): Promise<void> =>
            new Promise((resolve) => {
                waiting.push({ name, go: resolve });
            }),
        /** Lets the answers whose name contains `name` arrive. */
        letGo: async (name: string): Promise<void> => {
            const now = waiting.filter((answer) => answer.name.includes(name));
            if (now.length === 0) throw new Error(`nothing waits for "${name}"`);
            for (const answer of now) {
                waiting.splice(waiting.indexOf(answer), 1);
                answer.go();
            }
            await settle();
        },
    };
}

/** Into the editor of the draft, and on to its review. */
export async function openTheReview(app: PlansApp): Promise<VueWrapper> {
    await press(app, 'Edit draft');
    await press(app, 'Next');
    return app.wrapper.findComponent(PlanReview);
}
