// What the plans page says about plans, versions and prices has to be what the
// server holds: how many tenants a plan has, what happened to it, what a price
// typed the way the reader writes one is stored as.

import { afterEach, beforeAll, describe, expect, test } from 'vitest';

import { dialog, settle } from './support/dialog-flow.js';
import {
    NO_NETWORK,
    storedVersion,
    type PlanAreaSetting,
    type Failure,
    type StoredVersion,
} from './support/plan-area-app.js';
import {
    button,
    field,
    loadThePages,
    openPlans,
    openThePlan,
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

const PRO = { id: 'pl-1', planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1 };
const LIVE = storedVersion('v-1', { features: ['export'], quotas: { notes: 1500 } });
const DRAFT = storedVersion('v-2', {
    version: 2,
    features: ['export'],
    quotas: { notes: 12000 },
    monthlyNet: '1234.00',
    publishedAt: null,
    changeNote: 'More notes.',
    validFrom: '2099-01-01',
});
/** Sold until a day gone by, so nothing is on sale. */
const ENDED = { ...LIVE, endsAt: '2026-02-01T23:59:59.000Z' };

const holds = (versions: StoredVersion[], more: object = {}): PlanAreaSetting => ({
    server: { plans: [PRO], versions, tenantCounts: { PRO: 1284 }, ...more },
});
const kpi = (app: PlansApp, label: string): string =>
    app.wrapper
        .findAll('.sa-kpi')
        .find((candidate) => candidate.text().includes(label))
        ?.text() ?? '';

describe('the page of a plan', () => {
    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test.each([
        ['en' as const, 'Tenants', '1,284'],
        ['de' as const, 'Mandanten', '1.284'],
    ])(
        'in %s counts the tenants of the plan also with nothing on sale',
        async (locale, label, n) => {
            const app = keep(await openThePlan({ ...holds([ENDED]), locale }));

            expect(kpi(app, label)).toContain(n);
            expect(app.wrapper.find('.pd-vrow').text()).not.toContain(n);
        },
    );

    test('offers no deletion of a plan somebody is on', async () => {
        const app = keep(await openThePlan(holds([])));
        expect(button(app, 'Delete plan')).toBeUndefined();

        const unused = keep(await openThePlan(holds([], { tenantCounts: {} })));
        expect(button(unused, 'Delete plan')).toBeDefined();
    });

    test('writes amounts and months the way the reader does', async () => {
        const app = keep(await openThePlan({ ...holds([LIVE, DRAFT]), locale: 'de' }));
        await app.wrapper.findAll('.pd-timeline-seg')[1]?.trigger('click');
        await settle();

        const changes = app.wrapper.find('.pd-diff-list').text();
        expect(changes).toContain('12.000');
        expect(changes).toContain('1.500');
        expect(changes).not.toContain('pricing');
        expect(app.wrapper.find('.pd-timeline-ticks').text()).toContain('Jan. 2026');
    });

    test('names what a comparison counts', async () => {
        const app = keep(await openThePlan(holds([LIVE])));
        const chips = app.wrapper.find('.pd-diff-chips').text();
        expect(chips).toContain('Features: 1');
        expect(chips).toContain('Quotas: 1');
    });
});

// @requirement SC-PLAN-031 — A plan's page says what happened to it and to its versions
describe('the audit log of a plan', () => {
    const entry = (day: number, entity: string, entityId: string, action: string, by?: string) => ({
        id: `a-${day}`,
        entity,
        entityId,
        action,
        createdAt: `2026-06-0${day}T08:30:00.000Z`,
        changes: null,
        userEmail: by ?? null,
    });

    test('holds what happened to its versions, in words', async () => {
        const app = keep(
            await openThePlan(
                holds([LIVE, DRAFT], {
                    audit: [
                        entry(1, 'PlanVersion', 'v-1', 'PLAN_VERSION_PUBLISH', 'ada@example.test'),
                        entry(2, 'PlanVersion', 'v-1', 'PLAN_VERSION_TERMINATE'),
                        entry(5, 'PlanVersion', 'v-elsewhere', 'PLAN_VERSION_PUBLISH'),
                        entry(3, 'Plan', 'pl-1', 'PLAN_ACTION_OF_THE_APPLICATION'),
                        entry(4, 'PlanVersion', 'v-1', 'PLAN_VERSION_RETIRE'),
                    ],
                }),
            ),
        );
        const rows = app.wrapper.findAll('.pd-audit-row').map((row) => row.text());

        const newestFirst = [
            ['v1 retired for running subscriptions', 'System'],
            // An application may write entries of its own; the platform has no word for them.
            ['PLAN_ACTION_OF_THE_APPLICATION', 'System'],
            ['End of sale of v1 set', 'System'],
            ['v1 published', 'ada@example.test'],
        ];
        expect(rows).toHaveLength(newestFirst.length);
        for (const [index, [what, who]] of newestFirst.entries()) {
            expect(rows[index]).toContain(what);
            expect(rows[index]).toContain(who);
        }
    });

    test.each([
        ['cli:ada@example.test:deploy-runner', 'ada@example.test (command line)'],
        ['web:"ada:ops"@example.test:s-1', '"ada:ops"@example.test'],
        ['job:platform:retirement-moves', 'Platform'],
    ])('names who %s is', async (actorTag, who) => {
        const tagged = { ...entry(1, 'PlanVersion', 'v-1', 'PLAN_VERSION_RETIRE'), actorTag };
        const app = keep(await openThePlan(holds([LIVE], { audit: [tagged] })));

        expect(app.wrapper.find('.pd-audit-who').text()).toBe(who);
    });

    test.each([
        ['en' as const, 'Jun 01, 2025'],
        ['de' as const, '01. Juni 2025'],
    ])('names the year of what happened, in %s', async (locale, day) => {
        const long = { ...entry(1, 'PlanVersion', 'v-1', 'PLAN_VERSION_PUBLISH') };
        long.createdAt = '2025-06-01T08:30:00.000Z';
        const app = keep(await openThePlan({ ...holds([LIVE], { audit: [long] }), locale }));

        expect(app.wrapper.find('.pd-audit-when').text()).toContain(day);
    });

    test('that cannot be read says so, instead of leaving the page without it', async () => {
        const app = keep(await openThePlan(holds([LIVE], { audit: 'unreadable' })));

        expect(app.wrapper.find('.pd-audit').text()).toContain(
            'The audit log could not be loaded.',
        );
    });
});

// @requirement SC-UI-005 — A failure appears where the person was looking
describe('versions that cannot be read', () => {
    const VERSIONS = '/catalog/plans/pl-1/versions';
    /** The setting of a server that answers the versions of the plan with `why` until it is let off. */
    const refusing = (why: Failure) => {
        const state = { reachable: false };
        const setting: PlanAreaSetting = {
            ...holds([LIVE], { tenantCounts: {} }),
            refusesReading: (path) => (path === VERSIONS && !state.reachable ? why : undefined),
        };
        return { state, setting };
    };

    describe.each<[string, Failure, string]>([
        ['403', { status: 403, body: null }, 'You do not have permission for this action.'],
        ['500', { status: 500, body: null }, 'The server could not process the request.'],
        ['no network', NO_NETWORK, 'The request could not be completed.'],
    ])('answered with %s', (_name, why, sentence) => {
        test('are not called none on the page of the plan', async () => {
            const { state, setting } = refusing(why);
            const app = keep(await openThePlan(setting));

            expect(pageText(app)).toContain('The versions could not be read');
            expect(pageText(app)).toContain(sentence);
            expect(pageText(app)).not.toContain('no version on sale');
            expect(button(app, 'New version')).toBeUndefined();
            expect(button(app, 'Create draft')).toBeUndefined();
            expect(button(app, 'Delete plan')).toBeUndefined();

            state.reachable = true;
            await press(app, 'Retry');
            expect(pageText(app)).not.toContain('could not be read');
            expect(kpi(app, 'Version on sale')).toContain('v1');
            expect(button(app, 'New version')).toBeDefined();
        });

        test.each([
            ['list', undefined],
            ['matrix', 'Matrix view'],
        ])('are not called none in the %s', async (_view, leadsThere) => {
            const { state, setting } = refusing(why);
            const app = keep(await openPlans(setting));
            if (leadsThere) await press(app, leadsThere);

            expect(pageText(app)).toContain('The versions could not be read');
            expect(pageText(app)).toContain('versions unknown');
            expect(pageText(app)).not.toContain('nothing on sale');
            expect(pageText(app)).not.toContain('no prices yet');
            expect(button(app, 'Delete plan')).toBeUndefined();

            state.reachable = true;
            await press(app, 'Retry');
            expect(pageText(app)).not.toContain('versions unknown');
            expect(pageText(app)).toContain('€10');
        });
    });

    test('of one plan leave the others as they are', async () => {
        const { setting } = refusing({ status: 500, body: null });
        const TEAM = { ...PRO, id: 'pl-2', planKey: 'TEAM', label: 'Team' };
        const app = keep(
            await openPlans({
                ...setting,
                server: {
                    plans: [PRO, TEAM],
                    versions: [LIVE, storedVersion('v-9', { planId: 'pl-2', monthlyNet: '77.00' })],
                },
            }),
        );

        expect(pageText(app)).toContain('€77');
        expect(pageText(app).match(/versions unknown/g)).toHaveLength(1);
    });
});

describe('the timeline of a plan', () => {
    const LATER = { ...DRAFT, validFrom: '2099-03-01' };
    const ticks = (app: PlansApp) =>
        app.wrapper.findAll('.pd-timeline-ticks span').map((tick) => tick.text());

    test('ends with now where every version has started', async () => {
        const app = keep(await openThePlan(holds([LIVE])));
        expect(ticks(app)).toEqual(['Jan 2026', 'now']);
    });

    // Each month stands at the start of its version, so the end stays without a word.
    test('does not put now behind a month to come', async () => {
        const app = keep(await openThePlan(holds([LIVE, LATER])));
        expect(ticks(app)).toEqual(['Jan 2026', 'Mar 2099', '']);
    });
});

describe('an empty list', () => {
    test('says that there are no plans', async () => {
        const app = keep(await openPlans({ server: { plans: [], versions: [] } }));
        expect(pageText(app)).toContain('No plans yet. Create the first one with “New plan”');
    });

    test('says that none is on sale where every plan ended', async () => {
        const app = keep(await openPlans(holds([ENDED])));
        expect(pageText(app)).toContain('No plan is on sale, scheduled or being drafted.');
        expect(pageText(app)).not.toContain('No plans yet.');
    });

    test('says that nothing matches what was searched for', async () => {
        const app = keep(await openPlans(holds([LIVE])));
        const search = app.wrapper.find<HTMLInputElement>('.sa-plans input');
        await search.setValue('zzz');
        await settle();
        expect(pageText(app)).toContain('No plan matches “zzz”.');
    });
});

test('the pencil of a plan opens it where there is no version to start from', async () => {
    const app = keep(await openPlans(holds([], { tenantCounts: {} })));
    expect(button(app, 'Create new version')).toBeUndefined();
    await press(app, 'Open plan');
    expect(button(app, 'New version')).toBeDefined();
});

// @requirement SC-UI-040 — A price of a plan is typed and read in the language of the interface
describe('a price typed into the editor', () => {
    const edit = async (locale: 'de' | 'en') => {
        const app = keep(await openThePlan({ ...holds([LIVE, DRAFT]), locale }));
        await press(app, locale === 'de' ? 'Entwurf bearbeiten' : 'Edit draft');
        return app;
    };
    const LABEL = { de: 'Monatspreis', en: 'Monthly price' };
    const NEXT = { de: 'Weiter', en: 'Next' };
    const SAVE = { de: 'Als Entwurf speichern', en: 'Save as draft' };

    test.each([
        ['de' as const, '19,90', '19.90'],
        ['de' as const, '1.234,56', '1234.56'],
        ['de' as const, '9.90', '9.90'],
        ['en' as const, '19.90', '19.90'],
        ['en' as const, '1,234.56', '1234.56'],
        ['en' as const, '19,90', '19.90'],
    ])('in %s, %s is stored as %s', async (locale, typed, stored) => {
        const app = await edit(locale);
        await typeAt(field(app.wrapper.element.parentElement!, LABEL[locale]), typed);
        await press(app, NEXT[locale]);
        await press(app, SAVE[locale]);

        expect(app.sent[0]?.body.monthlyNet).toBe(stored);
    });

    test('that nobody can read keeps the editor open and says so at the field', async () => {
        const app = await edit('en');
        const price = field(app.wrapper.element.parentElement!, LABEL.en);
        await typeAt(price, '12.345');
        await press(app, 'Next').catch(() => {});

        expect(app.at()).toBe('/admin/plans/version/edit');
        expect(price.closest('.sa-field')?.textContent).toContain('please give an amount');
        expect(price.value).toBe('12.345');
    });
});

describe('the fields of a plan', () => {
    const nameOf = (input: Element): string => {
        const labelled = input.id && document.querySelector(`label[for="${input.id}"]`);
        return input.getAttribute('aria-label') ?? (labelled ? (labelled.textContent ?? '') : '');
    };

    test('the amount of each quota is named after it in the editor', async () => {
        const app = keep(await openThePlan(holds([LIVE, DRAFT])));
        await press(app, 'Edit draft');
        const amounts = app.wrapper.findAll<HTMLInputElement>('.pve-sel-val-input input');

        expect(amounts.map(({ element }) => [nameOf(element), element.value])).toEqual([
            ['notes', '12000'],
        ]);
    });

    test('each field that creates a plan has its name', async () => {
        const app = keep(await openPlans(holds([LIVE])));
        await press(app, 'New plan');
        const fields = [...(dialog().node?.querySelectorAll('input, textarea') ?? [])];

        expect(fields.map((control) => nameOf(control).trim())).toEqual([
            'Key',
            'Name',
            'Description',
        ]);
    });
});

describe('the pool of components', () => {
    test('tells a search without a hit from a catalogue that is empty', async () => {
        const app = keep(await openThePlan(holds([LIVE, DRAFT])));
        await press(app, 'Edit draft');
        expect(app.wrapper.find('.pve-pool').text()).toContain('No features read in yet.');

        await app.wrapper.find<HTMLInputElement>('.pve-pool input').setValue('zzz');
        await settle();
        expect(app.wrapper.find('.pve-pool').text()).toContain('Nothing found.');
        expect(app.wrapper.find('.pve-pool').text()).not.toContain('⌘');
    });
});
