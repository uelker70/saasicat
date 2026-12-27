// What a refusal on the plans page says, where it says it, and that the page
// stays usable. A session that ended, a second factor that was never set up and
// a missing permission are three things to do, so they are three sentences.

// @requirement SC-UI-005 — A failure appears where the person was looking

import { nextTick } from 'vue';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';

import { dialog, settle } from './support/dialog-flow.js';
import {
    NO_NETWORK,
    storedVersion,
    type Failure,
    type PlanAreaSetting,
    type Refusal,
    type StoredVersion,
} from './support/plan-area-app.js';
import {
    button,
    confirmWithTheCode,
    dialogOpen,
    dialogText,
    field,
    loadThePages,
    openPlan,
    openPlans,
    openThePlan,
    openTheReview,
    pageText,
    press,
    typeAt,
    type PlansApp,
} from './support/plans-page.js';

beforeAll(loadThePages);

const opened: PlansApp[] = [];
afterEach(() => {
    while (opened.length) opened.pop()?.wrapper.unmount();
    document.body.innerHTML = '';
});

const keep = (app: PlansApp): PlansApp => {
    opened.push(app);
    return app;
};

const LIVE = storedVersion('v-1');
const DRAFT = storedVersion('v-2', {
    version: 2,
    features: ['export'],
    quotas: { notes: 100 },
    publishedAt: null,
    changeNote: 'More notes.',
    validFrom: '2099-01-01',
});
const PRO = { id: 'pl-1', planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1 };

const refusal = (status: number, body: object | null = null): Refusal => ({ status, body });

/** Every kind of refusal a write can meet, and what the operator reads. */
const REFUSALS: ReadonlyArray<[string, Refusal | typeof NO_NETWORK, string]> = [
    ['401 without a code', refusal(401), 'Your session has expired. Please sign in again.'],
    [
        '401 MFA_NOT_SET_UP',
        refusal(401, { code: 'MFA_NOT_SET_UP' }),
        "The second factor is not set up for this account yet. It is set up on the application's command line.",
    ],
    ['401 NOT_AUTHENTICATED', refusal(401, { code: 'NOT_AUTHENTICATED' }), 'Not authenticated'],
    ['403', refusal(403), 'You do not have permission for this action.'],
    ['409', refusal(409), 'The entry changed in the meantime. Please reload.'],
    [
        '422 with a code of the platform',
        refusal(422, {
            code: 'PLAN_VERSION_VALID_FROM_REQUIRED',
            message: 'for a developer',
        }),
        '“Valid from” is missing.',
    ],
    [
        '422 with a sentence of the application',
        refusal(422, { code: 'OWN_RULE', message: 'Not on a Sunday.' }),
        'Not on a Sunday.',
    ],
    ['500', refusal(500), 'The server could not process the request.'],
    ['no network', NO_NETWORK, 'The request could not be completed.'],
];

/** The second factor refuses a 401 that names no code itself: it asks for another one. */
const PAST_THE_CODE = REFUSALS.filter(([name]) => name !== '401 without a code');

const both = (setting: PlanAreaSetting = {}): PlanAreaSetting => ({
    ...setting,
    server: { versions: [LIVE, DRAFT], ...setting.server },
});

describe.each(PAST_THE_CODE)('refused with %s', (_name, refused, sentence) => {
    test('publishing says so in the dialog, which stays open', async () => {
        const app = keep(await openThePlan(both({ refuses: () => refused })));
        await press(app, 'Publish draft v2');
        await confirmWithTheCode();

        expect(dialogText()).toContain(sentence);
        expect(dialog().submit?.disabled).toBe(false);
    });

    test('ending the sale says so in the dialog, which keeps the day', async () => {
        const app = keep(await openThePlan(both({ refuses: () => refused })));
        await press(app, 'End sale');
        const node = dialog().node;
        if (!node) throw new Error('no dialog');
        await typeAt(field(node, 'Last day of sale'), '2099-12-31');
        await confirmWithTheCode();

        expect(dialogText()).toContain(sentence);
        expect(field(node, 'Last day of sale').value).toBe('2099-12-31');
    });

    test('deleting a plan says so in the dialog', async () => {
        const app = keep(await openThePlan({ server: { versions: [] }, refuses: () => refused }));
        await press(app, 'Delete plan');
        await confirmWithTheCode();

        expect(dialogText()).toContain(sentence);
    });
});

describe.each(REFUSALS)('refused with %s', (_name, refused, sentence) => {
    test('saving a draft says so in the review, which stays', async () => {
        const app = keep(await openThePlan(both({ refuses: () => refused })));
        await openTheReview(app);
        await press(app, 'Save as draft');

        expect(app.at()).toBe('/admin/plans/version/review');
        expect(pageText(app)).toContain(sentence);
        expect(button(app, 'Save as draft')?.disabled).toBe(false);
    });

    test('discarding a draft says so in the dialog', async () => {
        const app = keep(await openPlans(both({ refuses: () => refused })));
        await press(app, 'Discard draft v2');
        dialog().submit?.click();
        await settle();

        expect(dialogText()).toContain(sentence);
    });

    test('creating a plan says so in the dialog, which keeps what was typed', async () => {
        const app = keep(await openPlans(both({ refuses: () => refused })));
        await press(app, 'New plan');
        const [key, label] = dialog().node?.querySelectorAll('input') ?? [];
        if (!key || !label) throw new Error('the dialog has no fields');
        await typeAt(key, 'SCALE');
        await typeAt(label, 'Scale');
        [...document.querySelectorAll<HTMLButtonElement>('.sa-dialog button')].at(-1)?.click();
        await settle();

        expect(dialogText()).toContain(sentence);
        expect([key.value, label.value]).toEqual(['SCALE', 'Scale']);
    });

    test('renaming a plan says so at the name, which keeps what was typed', async () => {
        const app = keep(await openThePlan(both({ refuses: () => refused })));
        await press(app, 'Change the name');
        const name = app.wrapper.find<HTMLInputElement>('.pd-title-edit input');
        name.element.value = 'Professional';
        name.element.dispatchEvent(new Event('input'));
        await nextTick();
        await name.trigger('keydown', { key: 'Enter' });
        await settle();

        expect(app.wrapper.find('.pd-title-edit').text()).toContain(sentence);
        expect(app.wrapper.find<HTMLInputElement>('.pd-title-edit input').element.value).toBe(
            'Professional',
        );
    });
});

describe('a 401 while the code is asked for', () => {
    const askedAgain = async (refused: Refusal): Promise<string> => {
        const app = keep(await openThePlan(both({ refuses: () => refused })));
        await press(app, 'Publish draft v2');
        await confirmWithTheCode();
        return document.querySelector('.mfa-card')?.textContent ?? '';
    };

    // Whether the code or the session is what was refused, the answer does not say.
    test('that names nothing says that the session may have ended', async () => {
        const card = await askedAgain(refusal(401));
        expect(card).toContain('The code is wrong, or your session has expired.');
        expect(card).toContain('sign in again');
    });

    test('that names the code says only that', async () => {
        const card = await askedAgain(refusal(401, { code: 'MFA_FAILED' }));
        expect(card).toContain('The code is not valid.');
        expect(card).not.toContain('session');
        expect(card).not.toContain('MFA not set up');
    });
});

describe('a plan just created', () => {
    async function createACopy(setting: PlanAreaSetting): Promise<PlansApp> {
        const COPIED = { ...LIVE, features: ['export'] };
        const app = keep(await openPlans({ ...setting, server: { versions: [COPIED] } }));
        await press(app, 'Copy plan');
        const [key, label] = dialog().node?.querySelectorAll('input') ?? [];
        if (!key || !label) throw new Error('the dialog has no fields');
        await typeAt(key, 'SCALE');
        await typeAt(label, 'Scale');
        [...document.querySelectorAll<HTMLButtonElement>('.sa-dialog button')].at(-1)?.click();
        await settle();
        return app;
    }

    test.each<[string, Failure]>([
        ['no network', NO_NETWORK],
        ['500', refusal(500)],
    ])('opens with what was copied, though the versions cannot be read: %s', async (_why, why) => {
        let created = false;
        const app = await createACopy({
            refuses: (write) => {
                created ||= write === 'POST /catalog/plans';
                return undefined;
            },
            refusesReading: (path) => (created && path.endsWith('/versions') ? why : undefined),
        });

        expect(dialogOpen()).toBe(false);
        expect(app.said.map(({ message }) => message)).toEqual([
            'Plan SCALE is created. Now put its first version together.',
        ]);
        expect(app.at()).toBe('/admin/plans/version/edit');
        expect(pageText(app)).toContain('New version v1');
        expect(pageText(app)).toContain('export');
        expect(pageText(app)).toContain('The versions could not be read');
    });
});

describe('what somebody else removed', () => {
    test('a plan is gone from the page, not only called so', async () => {
        const app = keep(await openPlans({ server: { plans: [PRO], versions: [DRAFT] } }));
        app.server.versions = [];
        await openPlan(app);
        app.server.plans = [];
        await press(app, 'Delete plan');
        await confirmWithTheCode();

        expect(dialogText()).toContain('This plan no longer exists.');
        dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
        await settle();
        expect(button(app, 'Back')).toBeUndefined();
        expect(pageText(app)).toContain('No plans yet.');
    });

    test('a draft is gone from the list', async () => {
        const app = keep(await openPlans(both()));
        app.server.versions = [LIVE];
        await press(app, 'Discard draft v2');
        dialog().submit?.click();
        await settle();

        expect(dialogText()).toContain('This draft no longer exists.');
        expect(button(app, 'Discard draft v2')).toBeUndefined();
    });
});

describe('a plan just deleted', () => {
    test('is no longer the page that is shown', async () => {
        const app = keep(await openThePlan({ server: { versions: [] } }));
        await press(app, 'Delete plan');
        await confirmWithTheCode();

        expect(dialogOpen()).toBe(false);
        expect(pageText(app)).not.toContain('Delete plan');
        expect(button(app, 'New plan')).toBeDefined();
    });
});

describe('the last day of sale', () => {
    const endOn = async (day: string, setting: PlanAreaSetting = {}) => {
        const app = keep(await openThePlan(both(setting)));
        await press(app, 'End sale');
        const node = dialog().node;
        if (!node) throw new Error('no dialog');
        await typeAt(field(node, 'Last day of sale'), day);
        await confirmWithTheCode();
        return app;
    };

    test('may be today, and is sold until its end', async () => {
        const today = new Date().toISOString().slice(0, 10);
        const app = await endOn(today);

        expect(app.sent.map(({ write, body }) => [write, body])).toEqual([
            ['POST /catalog/plan-versions/v-1/terminate', { endsAt: `${today}T23:59:59.000Z` }],
        ]);
        expect(app.said.map(({ message }) => message)).toEqual(['The end of sale of v1 is set.']);
    });

    test.each([
        [
            'in the past',
            {
                code: 'PLAN_TERMINATE_DATE_NOT_FUTURE',
                params: { endsAt: '2026-01-31' },
                dayParams: ['endsAt'],
            },
            'The last day of sale (01/31/2026) must not be in the past.',
        ],
        [
            'before the subscriptions have moved to the version',
            {
                code: 'PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES',
                params: { version: 1, planKey: 'PRO', date: '2026-12-31' },
                dayParams: ['date'],
            },
            '12/31/2026',
        ],
    ])('%s is refused with the day as the language writes it', async (_when, body, sentence) => {
        await endOn('2026-01-31', { refuses: () => refusal(422, body) });

        expect(dialogText()).toContain(sentence);
    });

    // The version that follows ends its sale; the server refuses a day beside it.
    test('is not asked for where a version that follows sets it', async () => {
        const followed: StoredVersion = { ...LIVE, supersededAt: '2026-06-01T00:00:00.000Z' };
        const app = keep(
            await openThePlan({
                server: {
                    versions: [followed, { ...DRAFT, publishedAt: '2026-06-01T00:00:00.000Z' }],
                },
            }),
        );

        expect(button(app, 'End sale')).toBeUndefined();
    });
});
