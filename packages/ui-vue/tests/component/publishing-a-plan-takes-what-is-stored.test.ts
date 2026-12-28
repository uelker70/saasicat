// A version of a plan is frozen from its first day, so what is confirmed has to
// be what is sold: on the plan's page, in the review, whoever changed the draft
// meanwhile, and never without the note that says a year later why it changed.

import { afterEach, beforeAll, describe, expect, test } from 'vitest';

import { dialog, enterTheCode, settle } from './support/dialog-flow.js';
import {
    storedVersion,
    type PlanAreaSetting,
    type StoredVersion,
} from './support/plan-area-app.js';
import {
    button,
    confirmWithTheCode,
    dialogOpen,
    dialogText,
    field,
    loadThePages,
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

const FIRST = storedVersion('v-1');
const draft = (differs: Partial<StoredVersion> = {}) =>
    storedVersion('v-2', {
        version: 2,
        features: ['export'],
        quotas: { notes: 100 },
        monthlyNet: '1234.00',
        publishedAt: null,
        changeNote: 'More notes.',
        validFrom: '2099-01-01',
        ...differs,
    });
/** Published, and on sale from a day to come: it replaces the first one then. */
const UPCOMING = draft({
    publishedAt: '2026-06-01T00:00:00.000Z',
    isLatestInChain: true,
    subscriptionCount: 0,
});
const FOLLOWED = storedVersion('v-1', { supersededAt: '2026-06-01T00:00:00.000Z' });

const versions = (...held: StoredVersion[]): PlanAreaSetting => ({ server: { versions: held } });
const change = (app: PlansApp, id: string, differs: Partial<StoredVersion>) => {
    app.server.versions = app.server.versions.map((version) =>
        version.id === id ? { ...version, ...differs } : version,
    );
};

const PUBLISH = 'Publish draft v2';
const NOTE_MISSING = 'v2: The change note is missing.';

// @requirement SC-UI-041 — What is published is the plan version that is stored, and the dialog shows it
describe('the dialog on the page of a plan', () => {
    test('says what is stored, also what somebody else stored since the page was opened', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        change(app, 'v-2', { monthlyNet: '1999.00', changeNote: 'Dearer.' });

        await press(app, PUBLISH);

        expect(dialogText()).toContain('€1,999');
        expect(dialogText()).toContain('€100');
        expect(dialogText()).toContain('Dearer.');
        expect(dialogText()).toContain('01/01/2099');
    });

    test('publishes once the code is entered, and says so', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        await press(app, PUBLISH);
        await confirmWithTheCode();

        expect(app.written).toEqual(['POST /catalog/plan-versions/v-2/publish']);
        expect(app.said.map(({ message }) => message)).toEqual(['v2 of PRO is published.']);
    });

    // @requirement SC-PLAN-007 — Publishing says what changed
    test.each([
        ['none', null],
        ['blanks', '   '],
    ])('is not confirmed without a change note: %s', async (_what, changeNote) => {
        const app = keep(await openThePlan(versions(FIRST, draft({ changeNote }))));
        await press(app, PUBLISH);

        expect(dialogText()).toContain(NOTE_MISSING);
        expect(dialog().submit?.textContent).toContain('Edit draft');
        dialog().submit?.click();
        await settle();

        expect(app.at()).toBe('/admin/plans/version/edit');
        expect(app.written).toEqual([]);
    });

    test.each([
        ['published', { publishedAt: '2026-06-01T00:00:00.000Z' }, 'has been published meanwhile'],
        ['discarded', null, 'has been discarded meanwhile'],
    ])('is not opened for a draft somebody else has %s', async (_what, now, sentence) => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        if (now) change(app, 'v-2', now);
        else app.server.versions = [FIRST];

        await press(app, PUBLISH);

        expect(dialogOpen()).toBe(false);
        expect(pageText(app)).toContain(sentence);
        expect(button(app, PUBLISH)).toBeUndefined();
    });

    test('is not opened where the draft cannot be read, and the page says why', async () => {
        let reachable = true;
        const app = keep(
            await openThePlan({
                ...versions(FIRST, draft()),
                refusesReading: () => (reachable ? undefined : 'no network'),
            }),
        );
        reachable = false;
        await press(app, PUBLISH);

        expect(dialogOpen()).toBe(false);
        expect(pageText(app)).toContain('The request could not be completed');
        expect(button(app, PUBLISH)).toBeDefined();
    });

    test('speaks of a version before only where there is one', async () => {
        const app = keep(await openThePlan(versions(draft())));
        await press(app, PUBLISH);

        expect(dialogText()).not.toContain('The version on sale until now');
        expect(dialogText()).not.toContain('Running subscriptions keep their version');
        expect(dialogText()).not.toContain('Publish anyway');
    });

    // The draft starts on 1 January 2099, so publishing it would sell the version before to 31 December.
    test.each([
        ['without an end of its own', null, true],
        ['set to end on that very day', '2098-12-31T23:59:59.000Z', true],
        ['set to end one day earlier', '2098-12-30T23:59:59.000Z', false],
        ['that ended long ago', '2026-02-01T23:59:59.000Z', false],
    ])('says how long the version before is sold: one %s', async (_which, endsAt, ends) => {
        const app = keep(await openThePlan(versions({ ...FIRST, endsAt }, draft())));
        await press(app, PUBLISH);

        const sentence = 'is sold for the last time on 12/31/2098';
        expect(dialogText().includes(sentence)).toBe(ends);
        expect(dialogText()).toContain('Running subscriptions keep their version');

        // The editor of the same draft says the same.
        dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
        await settle();
        await press(app, 'Edit draft');
        expect(pageText(app).includes(sentence)).toBe(ends);
    });

    test('asks for a word on a price of zero only where a price is zero', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        await press(app, PUBLISH);
        expect(dialogText()).not.toContain('Yes, the price of 0.00 is meant');

        const free = keep(await openThePlan(versions(FIRST, draft({ monthlyNet: '0.00' }))));
        await press(free, PUBLISH);
        expect(dialogText()).toContain('Yes, the price of 0.00 is meant');
    });

    test('names the price the refusal names, where the draft was made dearer meanwhile', async () => {
        const app = keep(
            await openThePlan({
                ...versions(FIRST, draft({ monthlyNet: '12.00' })),
                refuses: () => {
                    app.server.versions = [FIRST, draft({ monthlyNet: '52.00' })];
                    return {
                        status: 422,
                        body: {
                            code: 'PLAN_VERSION_REGRESSION',
                            changes: [
                                {
                                    field: 'monthlyNet',
                                    oldValue: '10.00',
                                    newValue: '52.00',
                                    direction: 'REGRESSION',
                                },
                            ],
                        },
                    };
                },
            }),
        );
        await press(app, PUBLISH);
        expect(dialogText()).toContain('€12');

        await confirmWithTheCode();

        expect(dialogText()).not.toContain('€12');
        expect(document.querySelector('.ppd__facts')?.textContent).toContain('€52');
    });

    test('lists what a refused version takes away in the words of the reader', async () => {
        const app = keep(
            await openThePlan({
                ...versions(FIRST, draft()),
                refuses: () => ({
                    status: 422,
                    body: {
                        code: 'PLAN_VERSION_REGRESSION',
                        changes: [
                            {
                                field: 'quotas.notes',
                                oldValue: 1500,
                                newValue: 1000,
                                direction: 'REGRESSION',
                            },
                            {
                                field: 'monthlyNet',
                                oldValue: '10.00',
                                newValue: '1234.00',
                                direction: 'REGRESSION',
                            },
                        ],
                    },
                }),
            }),
        );
        await press(app, PUBLISH);
        await confirmWithTheCode();

        expect(dialogText()).toContain('1,500');
        expect(dialogText()).toContain('€1,234');
        expect(dialogText()).not.toContain('monthlyNet');
    });
});

// @requirement SC-UI-041 — What is published is the plan version that is stored, and the dialog shows it
describe('the review of a version', () => {
    test('stores what was reviewed before it publishes', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        await openTheReview(app);
        await press(app, 'Publish v2');
        await enterTheCode('123456');

        expect(app.written).toEqual([
            'PATCH /catalog/plan-versions/v-2',
            'POST /catalog/plan-versions/v-2/publish',
        ]);
    });

    // @requirement SC-PLAN-007 — Publishing says what changed
    test.each([
        ['none', null],
        ['blanks', '   '],
    ])('does not publish without a change note: %s', async (_what, changeNote) => {
        const app = keep(await openThePlan(versions(FIRST, draft({ changeNote }))));
        await openTheReview(app);

        expect(button(app, 'Publish v2')?.disabled).toBe(true);
        expect(pageText(app)).toContain('No change note.');
    });

    test('of one published and not on sale yet only saves it', async () => {
        const app = keep(await openThePlan(versions(FOLLOWED, UPCOMING)));
        await press(app, 'Edit the version, it is not on sale yet');
        expect(pageText(app)).toContain('Edit v2');
        expect(pageText(app)).toContain('Before saving');
        expect(pageText(app)).not.toMatch(/draft|before publishing|needed for publishing/i);
        await press(app, 'Next');

        expect(button(app, 'Publish')).toBeUndefined();
        expect(button(app, 'Save as draft')).toBeUndefined();
        expect(pageText(app)).toContain('Before saving');
        expect(pageText(app)).not.toMatch(/draft|before publishing|needed for publishing/i);
        // Measured against the version it replaces, never against itself.
        expect(pageText(app)).toContain('“Valid from” is after that of v1');
        await press(app, 'Save');

        expect(app.written).toEqual(['PATCH /catalog/plan-versions/v-2']);
        expect(app.said.map(({ message }) => message)).toEqual(['v2 of PRO saved.']);
        expect(app.at()).toBe('/admin/plans');
    });

    describe('of one published and not on sale yet', () => {
        const ENDED = { ...FOLLOWED, validUntil: '2098-12-31' };
        const edit = async (...held: StoredVersion[]) => {
            const app = keep(await openThePlan(versions(...held)));
            await press(app, 'Edit the version, it is not on sale yet');
            const page = app.wrapper.element.parentElement;
            if (!page) throw new Error('the application is not mounted');
            return { app, page };
        };

        // A plan may be sold on its add-ons alone, and its price still be wrong.
        test.each([
            ['no quota', { quotas: {} }],
            ['no feature', { features: [] }],
            ['neither', { quotas: {}, features: [] }],
        ])('stores another price where the plan has %s', async (_what, without) => {
            const { app, page } = await edit(ENDED, { ...UPCOMING, ...without });
            await typeAt(field(page, 'Monthly price'), '1,500.00');
            expect(pageText(app)).not.toContain('At least one');
            await press(app, 'Next');
            expect(pageText(app)).not.toContain('At least one');
            await press(app, 'Save');

            expect(app.sent.map(({ write, body }) => [write, body.monthlyNet])).toEqual([
                ['PATCH /catalog/plan-versions/v-2', '1500.00'],
            ]);
        });

        test('is not saved without a change note', async () => {
            const { app, page } = await edit(ENDED, { ...UPCOMING, changeNote: '' });
            await press(app, 'Next');

            expect(app.at()).toBe('/admin/plans/version/edit');
            expect(field(page, 'Change note').getAttribute('aria-invalid')).toBe('true');
            expect(app.written).toEqual([]);
        });

        // @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
        test.each(['2099-01-02', '2098-12-31'])(
            'does not move to %s, away from the last day of the one before',
            async (day) => {
                const { app, page } = await edit(ENDED, UPCOMING);
                await typeAt(field(page, 'Valid from'), day);
                await press(app, 'Next').catch(() => {});

                expect(app.at()).toBe('/admin/plans/version/edit');
                expect(field(page, 'Valid from').closest('.sa-field')?.textContent).toContain(
                    'has to start the day after',
                );
                expect(app.written).toEqual([]);
            },
        );

        test('does not move to a day gone by, where no version is before it', async () => {
            const { app, page } = await edit(UPCOMING);
            await typeAt(field(page, 'Valid from'), '2020-01-01');
            await press(app, 'Next').catch(() => {});

            expect(app.at()).toBe('/admin/plans/version/edit');
            expect(field(page, 'Valid from').closest('.sa-field')?.textContent).toContain(
                'has to stay in the future',
            );
            expect(app.written).toEqual([]);
        });

        test('is not asked about a gap that an earlier write left', async () => {
            const { app } = await edit(ENDED, { ...UPCOMING, validFrom: '2099-02-01' });
            await press(app, 'Next');
            await press(app, 'Save');

            expect(app.sent[0]?.body.validFrom).toBe('2099-02-01');
        });
    });

    test('says that a draft was published meanwhile, and publishes it no second time', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        await openTheReview(app);
        change(app, 'v-2', { publishedAt: '2026-06-01T00:00:00.000Z' });

        await press(app, 'Publish v2');
        await settle();

        expect(app.written).toEqual(['PATCH /catalog/plan-versions/v-2']);
        expect(pageText(app)).toContain('Your changes are stored in it.');
        expect(button(app, 'Publish v2')).toBeUndefined();
    });

    describe('of a new version, while somebody else publishes one', () => {
        const SOLD = { ...FIRST, features: ['export'], quotas: { notes: 100 } };
        const consent = (app: PlansApp) =>
            app.wrapper
                .findAll('.pr [role="checkbox"]')
                .find((box) => box.text().includes('Publish anyway'));

        /** The review of what the page counts as v2, over a server that holds one by now. */
        async function overtaken(theirs: Partial<StoredVersion> = {}): Promise<PlansApp> {
            const app = keep(await openPlans(versions(SOLD)));
            await press(app, 'Create new version');
            const page = app.wrapper.element.parentElement;
            if (!page) throw new Error('the application is not mounted');
            await typeAt(field(page, 'Change note'), 'Ours.');
            await press(app, 'Next');
            app.server.versions = [
                { ...SOLD, supersededAt: '2026-02-01T00:00:00.000Z' },
                storedVersion('v-theirs', { version: 2, validFrom: '2026-02-01', ...theirs }),
            ];
            return app;
        }

        test('stops before the version nobody has seen beside theirs is sold', async () => {
            const app = await overtaken();
            await consent(app)?.trigger('click');
            expect(consent(app)?.attributes('aria-checked')).toBe('true');
            await press(app, 'Publish v2');

            expect(app.written).toEqual(['POST /catalog/plans/pl-1/versions']);
            expect(document.querySelector('.mfa-card')).toBeNull();
            expect(app.at()).toBe('/admin/plans/version/review');
            expect(pageText(app)).toContain('Yours is saved as draft v3 and not published yet.');
            expect(pageText(app)).toContain('“Valid from” is after that of v2');
            // It was given for a comparison with v1.
            expect(consent(app)?.attributes('aria-checked')).toBe('false');
        });

        test('publishes it once it is confirmed under its own number', async () => {
            const app = await overtaken();
            await press(app, 'Publish v2');
            await press(app, 'Publish v3');
            await enterTheCode('123456');

            expect(app.written.slice(1)).toEqual([
                'PATCH /catalog/plan-versions/v-new',
                'POST /catalog/plan-versions/v-new/publish',
            ]);
            expect(app.said.map(({ message }) => message)).toEqual(['v3 of PRO is published.']);
        });

        test('asks for a later first day where theirs starts after it', async () => {
            const app = await overtaken({ validFrom: '2099-01-01' });
            await press(app, 'Publish v2');

            expect(button(app, 'Publish v3')?.disabled).toBe(true);
        });

        test('saves it as a draft without asking', async () => {
            const app = await overtaken();
            await press(app, 'Save as draft');

            expect(app.said.map(({ message }) => message)).toEqual(['Draft v3 of PRO saved.']);
            expect(app.at()).toBe('/admin/plans');
        });
    });

    test('keeps what was typed where the draft was discarded, and saves it as a new one', async () => {
        const app = keep(await openThePlan(versions(FIRST, draft())));
        await openTheReview(app);
        app.server.versions = [FIRST];

        await press(app, 'Save as draft');
        expect(app.at()).toBe('/admin/plans/version/review');
        expect(pageText(app)).toContain('saving creates it again');

        await press(app, 'Save as draft');
        expect(app.written).toEqual([
            'PATCH /catalog/plan-versions/v-2',
            'POST /catalog/plans/pl-1/versions',
        ]);
        expect(app.sent[1]?.body.monthlyNet).toBe('1234.00');
        expect(app.at()).toBe('/admin/plans');
    });

    test('says what the check of the version found where it was refused for it', async () => {
        const app = keep(
            await openThePlan({
                ...versions(FIRST, draft()),
                refuses: () => ({
                    status: 422,
                    body: {
                        code: 'STRICT_MODE_VIOLATIONS',
                        warnings: [
                            {
                                code: 'PLAN_FEATURE_UNKNOWN',
                                value: 'export',
                                message: 'for a developer',
                            },
                        ],
                    },
                }),
            }),
        );
        await openTheReview(app);
        await press(app, 'Save as draft');

        expect(app.wrapper.find('.strict-mode-hints').text()).toContain('The feature “export”');
    });
});

test('the plans page opens where a plan has no version at all', async () => {
    const app = keep(await openPlans({ server: { versions: [] } }));
    expect(pageText(app)).not.toContain('undefined');
});
