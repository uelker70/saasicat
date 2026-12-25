// The plans page and the two steps of its wizard, at whatever address and in
// whatever way an application mounts them.
//
// The editor and the review are children of the plans page and are drawn in its
// `<router-view>`: the page stays mounted, because it holds the draft that is
// saved nowhere until the review. It therefore has to step aside while a step
// is open, and each step has to lead to the next below the page it belongs to.
// Both depend on the route the page is mounted under, so this mounts it.

// @requirement SC-UI-002 — Mounting a shipped screen costs no wiring

import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { defineComponent, h } from 'vue';
import type { RouteRecordRaw } from 'vue-router';

import PlanDetail from '../../src/features/plan/PlanDetail.vue';
import PlanList from '../../src/features/plan/PlanList.vue';
import PlanReview from '../../src/features/plan/PlanReview.vue';
import PlanVersionEditor from '../../src/features/plan/PlanVersionEditor.vue';
import { adminPages, standardAdminChildren } from '../../src/pages/index.js';
import PlansPage from '../../src/pages/PlansPage.vue';
import { enterTheCode } from './support/dialog-flow.js';
import { DRAFT_PRICE, openPlanArea, type PlanAreaSetting } from './support/plan-area-app.js';

type App = Awaited<ReturnType<typeof openPlanArea>>;

// The router loads a page on the way to it; loaded once here, no case waits for
// a module on its way to a step.
beforeAll(async () => {
    await Promise.all([
        adminPages.PlansPage(),
        adminPages.PlanVersionEditorPage(),
        adminPages.PlanReviewPage(),
    ]);
});

const opened: App[] = [];
afterEach(() => {
    while (opened.length) opened.pop()?.wrapper.unmount();
    document.body.innerHTML = '';
});

async function open(
    children: RouteRecordRaw[],
    path: string,
    setting?: PlanAreaSetting,
): Promise<App> {
    const app = await openPlanArea(children, path, setting);
    opened.push(app);
    return app;
}

/** The two steps, as an application lists them itself. */
const steps = (): RouteRecordRaw[] => [
    { path: 'version/edit', component: adminPages.PlanVersionEditorPage },
    { path: 'version/review', component: adminPages.PlanReviewPage },
];

/** A page of the application's own around the plans page, to hand it something. */
const OwnPage = defineComponent({
    setup: () => () => h('section', { class: 'own' }, [h(PlansPage, { planAccents: {} })]),
});

/** Every way to mount the plans page the guide names, and the address it then has. */
const MOUNTINGS: ReadonlyArray<{
    how: string;
    at: string;
    base?: string;
    children: () => RouteRecordRaw[];
}> = [
    { how: 'the standard pages', at: '/admin/plans', children: () => standardAdminChildren() },
    {
        how: 'routes written by hand',
        at: '/admin/plans',
        children: () => [{ path: 'plans', component: PlansPage, children: steps() }],
    },
    {
        how: 'an own page around it, among the standard pages',
        at: '/admin/plans',
        children: () => standardAdminChildren([{ path: 'plans', component: OwnPage }]),
    },
    {
        how: 'the page at another address, among the standard pages',
        at: '/admin/offers',
        children: () =>
            standardAdminChildren([{ path: 'offers', component: adminPages.PlansPage }]),
    },
    {
        how: 'an own page around it at another address, its steps written by hand',
        at: '/admin/shop/offers',
        children: () =>
            standardAdminChildren([{ path: 'shop/offers', component: OwnPage, children: steps() }]),
    },
    {
        how: 'the page imported directly at another address, its steps written by hand',
        at: '/admin/offers',
        children: () =>
            standardAdminChildren([{ path: 'offers', component: PlansPage, children: steps() }]),
    },
    {
        how: 'the page at an address written with a slash at its end',
        at: '/admin/offers',
        children: () =>
            standardAdminChildren([{ path: 'offers/', component: adminPages.PlansPage }]),
    },
    ...['/admin/plans', '/de/admin/plans'].map((at) => ({
        how: `an optional language before the administration, at ${at}`,
        at,
        base: '/:locale(de|en)?/admin',
        children: () => standardAdminChildren(),
    })),
    {
        how: 'the organisation in the address',
        at: '/acme/admin/plans',
        base: '/:org/admin',
        children: () => standardAdminChildren(),
    },
];

const hasList = ({ wrapper }: App) => wrapper.findComponent(PlanList).exists();
const headings = ({ wrapper }: App) => wrapper.findAll('h1').length;

/** Opens the draft from the list, which is what leads into the wizard. */
async function editDraft(app: App): Promise<void> {
    app.wrapper.findComponent(PlanList).vm.$emit('editDraft', ...draftOf(app));
    await flushPromises();
}

/** From the editor on to the review, with what the editor was opened with. */
async function reviewDraft(app: App): Promise<void> {
    const editor = app.wrapper.findComponent(PlanVersionEditor);
    editor.vm.$emit('save', editor.props('initialForm'));
    await flushPromises();
}

describe.each(MOUNTINGS)('the plans page, mounted with $how', ({ at, base, children }) => {
    test('shows its list where no step is open', async () => {
        const app = await open(children(), at, { base });

        expect(hasList(app)).toBe(true);
        expect(headings(app)).toBe(1);
    });

    test('steps aside for a step, and is back when the step is left', async () => {
        const app = await open(children(), at, { base });
        await editDraft(app);
        expect(app.wrapper.findComponent(PlanVersionEditor).exists()).toBe(true);
        expect(hasList(app), 'above the editor').toBe(false);
        expect(headings(app), 'above the editor').toBe(1);

        await reviewDraft(app);
        expect(app.wrapper.findComponent(PlanReview).exists()).toBe(true);
        expect(hasList(app), 'above the review').toBe(false);
        expect(headings(app), 'above the review').toBe(1);

        // Back at the plan the draft belongs to, which is where it was opened.
        await app.goTo(at);
        expect(app.wrapper.findComponent(PlanReview).exists()).toBe(false);
        expect(app.wrapper.findComponent(PlanDetail).exists()).toBe(true);
        expect(headings(app)).toBe(1);
    });

    test('leads a step opened without a draft to the list', async () => {
        for (const step of ['version/edit', 'version/review']) {
            const app = await open(children(), `${at}/${step}`, { base });

            expect(app.at(), step).toBe(at);
            expect(hasList(app), step).toBe(true);
            expect(headings(app), step).toBe(1);
        }
    });

    test('leads through the wizard below its own address, with the draft', async () => {
        const app = await open(children(), at, { base });

        await editDraft(app);
        expect(app.at()).toBe(`${at}/version/edit`);
        const editor = () => app.wrapper.findComponent(PlanVersionEditor);
        expect(editor().props('initialForm').monthlyNet).toBe(DRAFT_PRICE);

        const typed = { ...editor().props('initialForm'), monthlyNet: '4321.00' };
        editor().vm.$emit('save', typed);
        await flushPromises();
        expect(app.at()).toBe(`${at}/version/review`);
        const review = () => app.wrapper.findComponent(PlanReview);
        expect(review().props('version').monthlyNet).toBe('4321.00');

        review().vm.$emit('back');
        await flushPromises();
        expect(app.at()).toBe(`${at}/version/edit`);
        expect(editor().props('initialForm').monthlyNet).toBe('4321.00');

        editor().vm.$emit('cancel');
        await flushPromises();
        expect(app.at()).toBe(at);
    });

    test('comes back from the review once the draft is saved, for good', async () => {
        const app = await open(children(), at, { base });
        await editDraft(app);
        await reviewDraft(app);

        app.wrapper.findComponent(PlanReview).vm.$emit('saveAndExit');
        await flushPromises();
        expect(app.at()).toBe(at);

        // The saved draft is no longer open: the review has nothing to show.
        await app.back();
        expect(app.at()).toBe(at);
        expect(headings(app)).toBe(1);
    });
});

test('the page follows from one of its addresses to another', async () => {
    const children = standardAdminChildren([{ path: 'offers', component: adminPages.PlansPage }]);
    const app = await open(children, '/admin/plans');
    await app.goTo('/admin/offers');

    await editDraft(app);
    expect(app.at()).toBe('/admin/offers/version/edit');
});

test('a save that ends after the operator went elsewhere still leads to the plans', async () => {
    let answer = () => {};
    const writes = new Promise<void>((resolve) => (answer = resolve));
    const Record = { template: '<p />' };
    const children = standardAdminChildren([{ path: 'records/:slug', component: Record }]);
    const app = await open(children, '/admin/plans', { writes });
    await editDraft(app);
    await reviewDraft(app);
    app.wrapper.findComponent(PlanReview).vm.$emit('saveAndExit');

    await app.goTo('/admin/records/acme');
    expect(app.at()).toBe('/admin/records/acme');
    answer();
    await flushPromises();

    expect(app.at()).toBe('/admin/plans');
});

describe('a step reached by the browser once its plan was left', () => {
    /** Into the draft's editor and back out of its plan to the list, by the browser and the page. */
    async function leaveTheDraftsPlan(): Promise<App> {
        const app = await open(standardAdminChildren(), '/admin/plans');
        await editDraft(app);
        await app.back();
        const back = app.wrapper.findAll('button').find((b) => b.text().includes('arrow_back'));
        await back?.trigger('click');
        expect(hasList(app)).toBe(true);
        return app;
    }

    test('leads to the list, not to a page with nothing on it', async () => {
        const app = await leaveTheDraftsPlan();

        await app.forward();

        expect(app.at()).toBe('/admin/plans');
        expect(headings(app)).toBe(1);
    });

    test('does not open the draft under the plan opened since', async () => {
        const app = await leaveTheDraftsPlan();
        const list = app.wrapper.findComponent(PlanList);
        list.vm.$emit('openPlan', list.props('plans')[1]);
        await flushPromises();

        await app.forward();

        expect(app.at()).toBe('/admin/plans');
        expect(app.wrapper.findComponent(PlanVersionEditor).exists()).toBe(false);
        expect(app.wrapper.findComponent(PlanDetail).props('plan').planKey).toBe('TEAM');
    });
});

describe('a write the server refuses, in the review', () => {
    const REGRESSIVE = {
        status: 422,
        body: { code: 'PLAN_VERSION_REGRESSION', message: 'The version takes something away.' },
    };
    const review = (app: App) => app.wrapper.findComponent(PlanReview);
    const reasonIn = (app: App) => app.wrapper.find('.pr-banner');

    // @requirement SC-UI-005 — A failure appears where the person was looking
    test('says why a draft was not saved, and no longer once it is opened again', async () => {
        const app = await open(standardAdminChildren(), '/admin/plans', {
            refuses: () => ({
                status: 422,
                body: { code: 'PLAN_VERSION_NOT_EDITABLE', message: 'It is on sale by now.' },
            }),
        });
        await editDraft(app);
        await reviewDraft(app);
        expect(reasonIn(app).exists(), 'before anything was refused').toBe(false);

        review(app).vm.$emit('saveAndExit');
        await flushPromises();
        expect(app.at()).toBe('/admin/plans/version/review');
        expect(reasonIn(app).text()).toContain('It is on sale by now.');

        await app.goTo('/admin/plans');
        app.wrapper.findComponent(PlanDetail).vm.$emit('editDraft', draftOfTheDetail(app));
        await flushPromises();
        await reviewDraft(app);
        expect(reasonIn(app).exists(), 'opened again').toBe(false);
    });

    test('writes a new version once, however often publishing it is refused', async () => {
        const app = await open(standardAdminChildren(), '/admin/plans', {
            refuses: (write) => (write.endsWith('/publish') ? REGRESSIVE : undefined),
        });
        const list = app.wrapper.findComponent(PlanList);
        const team = list.props('plans')[1];
        list.vm.$emit('newVersion', team, list.props('versionsByPlanId')[team.id][0]);
        await flushPromises();
        await reviewDraft(app);

        for (const forceRegressive of [false, true]) {
            review(app).vm.$emit('publish', { forceRegressive, allowZeroPrice: false });
            await enterTheCode('123456');
            expect(reasonIn(app).exists()).toBe(true);
        }

        const methods = app.written.map((write) => write.split(' ')[0]);
        expect(methods).toEqual(['POST', 'POST', 'PATCH', 'POST']);
    });
});

/** The draft the plan's own page shows. */
function draftOfTheDetail(app: App) {
    const versions = app.wrapper.findComponent(PlanDetail).props('versions');
    return versions.find((v) => v.publishedAt === null);
}

/** The plan the list shows and its draft, as the list hands them on. */
function draftOf(app: App) {
    const list = app.wrapper.findComponent(PlanList);
    const [plan] = list.props('plans');
    return [plan, list.props('versionsByPlanId')[plan.id].find((v) => v.publishedAt === null)];
}

describe('the standard pages bring the steps of the wizard', () => {
    const stepsAt = (path: string, children: RouteRecordRaw[]) =>
        children.find((route) => route.path === path)?.children?.map((child) => child.path);

    test('below the plans page, at its own address and at another', () => {
        const moved = standardAdminChildren([{ path: 'offers', component: adminPages.PlansPage }]);

        expect(stepsAt('plans', moved)).toEqual(['version/edit', 'version/review']);
        expect(stepsAt('offers', moved)).toEqual(['version/edit', 'version/review']);
    });

    test('below the plans page at the address of another standard page', () => {
        const swapped = standardAdminChildren([
            { path: 'dashboard', component: adminPages.PlansPage },
        ]);

        expect(stepsAt('dashboard', swapped)).toEqual(['version/edit', 'version/review']);
    });

    test('and leave the children an application lists itself', () => {
        const Own = { template: '<div />' };
        const mine = [{ path: 'mine', component: Own }];
        const own = standardAdminChildren([
            { path: 'plans', component: Own, children: mine },
            { path: 'offers', component: adminPages.PlansPage, children: mine },
        ]);

        expect(stepsAt('plans', own)).toEqual(['mine']);
        expect(stepsAt('offers', own)).toEqual(['mine']);
    });

    test('and give no other page any', () => {
        const others = standardAdminChildren([
            { path: 'clubs', component: adminPages.TenantsPage },
        ]);

        expect(others.filter((route) => route.children).map((route) => route.path)).toEqual([
            'plans',
        ]);
    });
});
