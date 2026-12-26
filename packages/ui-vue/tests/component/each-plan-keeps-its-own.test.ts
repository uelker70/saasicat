// An answer of the server may arrive after the operator has gone on to another
// plan. What it is about stays with the plan it was asked for: under another
// name it would be published, or renamed, as something it is not.

import { afterEach, beforeAll, describe, expect, test } from 'vitest';

import { SA_MESSAGES } from '../../src/client/i18n/messages.js';
import { enterTheCode, settle } from './support/dialog-flow.js';
import { NO_NETWORK, storedVersion, type PlanAreaSetting } from './support/plan-area-app.js';
import {
    button,
    heldBack,
    loadThePages,
    openPlan,
    openPlans,
    openTheReview,
    pageText,
    press,
    type PlansApp,
} from './support/plans-page.js';

beforeAll(loadThePages);

const opened: PlansApp[] = [];
afterEach(() => {
    while (opened.length) opened.pop()?.wrapper.unmount();
    document.body.innerHTML = '';
});

const PRO_VERSIONS = '/catalog/plans/pl-1/versions';

const DRAFT_OF = (id: string, planId: string, monthlyNet: string) =>
    storedVersion(id, {
        planId,
        version: 2,
        features: ['export'],
        quotas: { notes: 100 },
        monthlyNet,
        publishedAt: null,
        changeNote: `The draft of ${planId}.`,
        validFrom: '2099-01-01',
    });

/** Two plans, PRO and TEAM, each with a version on sale and a draft of its own. */
const TWO_PLANS = {
    versions: [
        storedVersion('pro-1', { planId: 'pl-1' }),
        DRAFT_OF('pro-2', 'pl-1', '1111.00'),
        storedVersion('team-1', { planId: 'pl-2' }),
        DRAFT_OF('team-2', 'pl-2', '2222.00'),
    ],
};

async function open(setting: PlanAreaSetting = {}): Promise<PlansApp> {
    const app = await openPlans({ server: TWO_PLANS, ...setting });
    opened.push(app);
    return app;
}

const versionTable = (app: PlansApp): string => app.wrapper.find('.pd-versions').text();
const heading = (app: PlansApp): string => app.wrapper.find('h1').text();
const auditEntry = (entityId: string, action: string) => ({
    id: `a-${entityId}`,
    entity: 'PlanVersion',
    entityId,
    action,
    createdAt: '2026-06-01T08:30:00.000Z',
    changes: null,
    userEmail: null,
});

// @requirement SC-UI-041 — What is published is the plan version that is stored, and the dialog shows it
describe('a plan opened while the one before is still being read', () => {
    /** TEAM is open; the versions of PRO, opened before it, arrive last. */
    async function leaveProForTeam(): Promise<PlansApp> {
        const answers = heldBack();
        let slow = false;
        const app = await open({
            reads: (path) => (slow && path === PRO_VERSIONS ? answers.hold(path) : undefined),
            server: { ...TWO_PLANS, audit: [auditEntry('pro-1', 'PLAN_VERSION_PUBLISH')] },
        });
        slow = true;
        await openPlan(app, 'PRO');
        await press(app, 'Back');
        await openPlan(app, 'TEAM');
        await answers.letGo(PRO_VERSIONS);
        return app;
    }

    test('shows its own versions, and its own log', async () => {
        const app = await leaveProForTeam();

        expect(heading(app)).toContain('Team');
        expect(versionTable(app)).toContain('€2,222');
        expect(versionTable(app)).not.toContain('€1,111');
        expect(app.wrapper.findAll('.pd-audit-row')).toHaveLength(0);
    });

    test('publishes its own draft', async () => {
        const app = await leaveProForTeam();
        await openTheReview(app);
        await press(app, 'Publish v2');
        await enterTheCode('123456');

        expect(app.written).toEqual([
            'PATCH /catalog/plan-versions/team-2',
            'POST /catalog/plan-versions/team-2/publish',
        ]);
        expect(app.said.map(({ message }) => message)).toEqual(['v2 of TEAM is published.']);
    });

    test('does not lead into the editor that was asked for at the one before', async () => {
        const answers = heldBack();
        let slow = false;
        const app = await open({
            reads: (path) => (slow && path === PRO_VERSIONS ? answers.hold(path) : undefined),
        });
        slow = true;
        await press(app, 'Edit draft');
        expect(heading(app)).toContain('Pro');
        await press(app, 'Back');
        await openPlan(app, 'TEAM');
        await answers.letGo(PRO_VERSIONS);

        expect(app.at()).toBe('/admin/plans');
        expect(heading(app)).toContain('Team');
    });
});

// @requirement SC-UI-041 — What is published is the plan version that is stored, and the dialog shows it
describe('a version being stored while its plan is left', () => {
    test('is published under the name of its own plan', async () => {
        let store = () => {};
        const writes = new Promise<void>((resolve) => (store = resolve));
        const app = await open({ writes });
        await openPlan(app, 'PRO');
        await openTheReview(app);
        await press(app, 'Publish v2');
        await app.goTo('/admin/plans');
        await press(app, 'Back');
        await openPlan(app, 'TEAM');
        store();
        await settle();

        expect(document.querySelector('.mfa-card')?.textContent).toContain('Publish v2 of PRO.');
        await enterTheCode('123456');
        expect(app.written).toEqual([
            'PATCH /catalog/plan-versions/pro-2',
            'POST /catalog/plan-versions/pro-2/publish',
        ]);
        expect(app.said.map(({ message }) => message)).toEqual(['v2 of PRO is published.']);
        // The page still shows the plan that is open.
        expect(heading(app)).toContain('Team');
        expect(versionTable(app)).toContain('€2,222');
    });
});

describe('a save that ends in the wizard of another plan', () => {
    /** The review of PRO is saved and left for the editor of TEAM; then the server answers. */
    async function saveProInTeamsEditor(setting: PlanAreaSetting = {}): Promise<PlansApp> {
        let answer = () => {};
        const writes = new Promise<void>((resolve) => (answer = resolve));
        const app = await open({ ...setting, writes });
        await openPlan(app, 'PRO');
        await openTheReview(app);
        await press(app, 'Save as draft');
        await app.goTo('/admin/plans');
        await press(app, 'Back');
        await openPlan(app, 'TEAM');
        await press(app, 'Edit draft');
        answer();
        await settle();
        return app;
    }

    test('leaves it open, and says what was saved', async () => {
        const app = await saveProInTeamsEditor();

        expect(app.said.map(({ message }) => message)).toEqual(['Draft v2 of PRO saved.']);
        expect(app.at()).toBe('/admin/plans/version/edit');
        expect(pageText(app)).toContain('TEAM');
        expect(pageText(app)).toContain('Edit draft v2');
    });

    test('says aloud that it was refused, not in the form of the other', async () => {
        const app = await saveProInTeamsEditor({ refuses: () => NO_NETWORK });

        const { network } = SA_MESSAGES.en.errors;
        expect(app.said).toEqual([{ kind: 'negative', message: `Pro: ${network}` }]);
        expect(pageText(app)).not.toContain(network);
        expect(pageText(app)).toContain('Edit draft v2');
    });
});

// @requirement SC-UI-005 — A failure appears where the person was looking
describe('a plan renamed and left at once', () => {
    async function renameAndLeave(setting: PlanAreaSetting = {}, by = 'Back') {
        let answer = () => {};
        const writes = new Promise<void>((resolve) => (answer = resolve));
        const app = await open({ ...setting, writes });
        await openPlan(app, 'PRO');
        await press(app, 'Change the name');
        const name = app.wrapper.find<HTMLInputElement>('.pd-title-edit input').element;
        name.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        await settle();
        name.value = 'Professional';
        name.dispatchEvent(new Event('input'));
        // The press takes the focus from the field, which stores the name.
        name.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        await settle();
        await press(app, by);
        return {
            app,
            answer: async () => {
                answer();
                await settle();
            },
        };
    }

    test('leaves the plan opened since on the page', async () => {
        const { app, answer } = await renameAndLeave();
        await openPlan(app, 'TEAM');
        await answer();

        expect(app.written).toEqual(['PATCH /catalog/plans/pl-1']);
        expect(heading(app)).toContain('Team');
        expect(versionTable(app)).toContain('€2,222');
        await press(app, 'Back');
        expect(pageText(app)).toContain('Professional');
    });

    test('leaves the list on the page', async () => {
        const { app, answer } = await renameAndLeave();
        await answer();

        expect(button(app, 'New plan')).toBeDefined();
        expect(pageText(app)).toContain('Professional');
    });

    test('is told that it was refused, though the field is gone', async () => {
        const { app, answer } = await renameAndLeave({ refuses: () => NO_NETWORK });
        await openPlan(app, 'TEAM');
        await answer();

        expect(app.said).toEqual([
            { kind: 'negative', message: `Pro: ${SA_MESSAGES.en.errors.network}` },
        ]);
    });

    test('is told so in the editor of the same plan too', async () => {
        const { app, answer } = await renameAndLeave({ refuses: () => NO_NETWORK }, 'Edit draft');
        expect(app.at()).toBe('/admin/plans/version/edit');
        await answer();

        expect(app.said).toEqual([
            { kind: 'negative', message: `Pro: ${SA_MESSAGES.en.errors.network}` },
        ]);
    });
});
