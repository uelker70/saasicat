// A version that writes a feature with the key that replaced its old one takes
// nothing away. The dialog that publishes an add-on asks for a confirmation
// exactly where the server refuses without one, which the table both are held
// to says (`packages/nest/tests/a-rename-is-published-without-a-confirmation.test.js`).
// The operator still reads that the feature is written differently.

import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import type { VersionChange } from '@saasicat/core';

import {
    VERSIONS_THAT_RENAME,
    sidesOf,
    type VersionThatRenames,
} from '../support/versions-that-rename.mjs';
import { AdminError } from '../../src/client/admin-error.js';
import {
    addOnVersion,
    mountAddOnsPage,
    openTheAddOn,
    pressPublish,
    type CatalogueOptions,
    type KnownFeature,
} from './support/add-ons-page.js';
import { dialog, enterTheCode, settle } from './support/dialog-flow.js';
import { NO_NETWORK, storedVersion, type PlanAreaSetting } from './support/plan-area-app.js';
import {
    confirmWithTheCode,
    dialogText,
    loadThePages,
    openThePlan,
    press,
    type PlansApp,
} from './support/plans-page.js';

beforeAll(loadThePages);

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

const ON_SALE = {
    publishedAt: '2025-01-01T00:00:00.000Z',
    validFrom: '2025-01-01T00:00:00.000Z',
};

/** Opens the dialog that publishes the add-on's draft. */
async function askToPublish(options: CatalogueOptions) {
    const page = mountAddOnsPage(options);
    mounted.push(page.wrapper);
    await openTheAddOn();
    await pressPublish();
    return page;
}

const confirmations = () => [
    ...(dialog().node?.querySelectorAll<HTMLElement>('.sa-banner .q-toggle') ?? []),
];
const rows = (selector: string) =>
    [...document.querySelectorAll(selector)].map((row) =>
        (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
/** The lines of the comparison, each without the name of its icon. */
const changesShown = () => rows('.sa-diff-preview__row');

/** The features of `version`, as the code declares them and the catalogue holds them. */
function known({ before, after, replacing, planned = [] }: VersionThatRenames): KnownFeature[] {
    const keys = new Set([...before, ...after, ...Object.keys(replacing)]);
    return [...keys].map((featureKey) => ({
        featureKey,
        replaces: replacing[featureKey],
        plannedOnly: planned.includes(featureKey),
    }));
}

/** An add-on whose draft writes the feature with its new key, both named the same. */
const RENAMING: CatalogueOptions = {
    versions: [
        addOnVersion({ ...ON_SALE, features: ['OLD'] }),
        addOnVersion({ id: 'v-2', version: 2, features: ['NEW'] }),
    ],
    features: [
        { featureKey: 'OLD', label: 'Document search' },
        { featureKey: 'NEW', label: 'Document search', replaces: ['OLD'] },
    ],
};

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
describe('the dialog that publishes an add-on', () => {
    for (const version of VERSIONS_THAT_RENAME) {
        test(`${version.what}: ${version.asks ? 'asks to confirm, as the server does' : 'asks for nothing'}`, async () => {
            const { previous, draft } = sidesOf(version);
            await askToPublish({
                versions: [
                    addOnVersion({ ...ON_SALE, ...previous }),
                    addOnVersion({ id: 'v-2', version: 2, ...draft }),
                ],
                features: known(version),
            });

            expect(confirmations()).toHaveLength(version.asks ? 1 : 0);
            expect(dialog().submit?.disabled).toBe(version.asks);
            expect(changesShown().filter((row) => row.includes('Removed features'))).toHaveLength(
                version.removed ? 1 : 0,
            );
            expect(changesShown().filter((row) => row.includes('Renamed features'))).toHaveLength(
                version.renamed?.length ?? 0,
            );
        });
    }

    test.each([
        ['en', 'Renamed features', 'Document search (OLD)', 'Document search (NEW)'],
        ['de', 'Umbenannte Funktionen', 'Document search (OLD)', 'Document search (NEW)'],
    ] as const)('says a rename as such, with both keys: %s', async (locale, ...words) => {
        const page = await askToPublish({ ...RENAMING, locale });

        const [row, ...others] = changesShown();
        expect(others).toEqual([]);
        for (const word of [...words, 'Neutral']) expect(row).toContain(word);

        dialog().submit?.click();
        await enterTheCode('123456');
        expect(page.sent.at(-1)).toMatchObject({
            kind: 'publish',
            opts: { forceRegressive: false },
        });
        expect(page.onSale).toHaveLength(1);
    });

    test('names a feature the catalogue has no word for by its key alone', async () => {
        await askToPublish({
            ...RENAMING,
            features: [{ featureKey: 'NEW', label: 'NEW', replaces: ['OLD'] }],
        });

        expect(changesShown()[0]).not.toContain('(');
        expect(changesShown()[0]).toContain('OLD');
    });

    test('asks where only the plan catalogue says that the new key has no code yet', async () => {
        await askToPublish({ ...RENAMING, granted: [{ key: 'NEW', plannedOnly: true }] });

        expect(confirmations()).toHaveLength(1);
        expect(changesShown().join()).not.toContain('Renamed features');
    });

    describe('where the server finds more than the page', () => {
        const RENAME: VersionChange = {
            field: 'features.renamed',
            oldValue: ['OLD'],
            newValue: ['NEW'],
            direction: 'NEUTRAL',
        };
        const DEARER: VersionChange = {
            field: 'monthlyNet',
            oldValue: '9.90',
            newValue: '52.00',
            direction: 'REGRESSION',
        };
        const NOT_BUILT: VersionChange[] = [
            { field: 'features.removed', oldValue: ['OLD'], newValue: [], direction: 'REGRESSION' },
            { field: 'features.added', oldValue: [], newValue: ['NEW'], direction: 'IMPROVEMENT' },
        ];

        /** Refuses the first publish for `changes`, once `meanwhile` has happened. */
        const refusedOnce = (changes: VersionChange[], meanwhile = () => {}) => {
            let refused = false;
            return () => {
                if (refused) return undefined;
                refused = true;
                meanwhile();
                return new AdminError({
                    status: 422,
                    code: 'BUNDLE_VERSION_REGRESSION',
                    body: { code: 'BUNDLE_VERSION_REGRESSION', changes },
                    url: '/api/admin/catalog/bundle-versions/v-2/publish',
                    method: 'POST',
                });
            };
        };

        /** Opens the dialog, and publishes while a colleague makes the draft dearer. */
        async function publishWhileItGetsDearer(refuseList?: () => unknown) {
            let happened = false;
            const page = await askToPublish({
                ...RENAMING,
                refusePublish: refusedOnce([RENAME, DEARER], () => {
                    happened = true;
                    Object.assign(page.catalogue.versions[1] ?? {}, { monthlyNet: '52.00' });
                }),
                refuseList: () => (happened ? refuseList?.() : undefined),
            });
            expect(confirmations()).toEqual([]);
            dialog().submit?.click();
            await enterTheCode('123456');
            return page;
        }
        const facts = () => rows('.bvpd__facts > *').join();

        /** Confirms what is taken away, and publishes. */
        async function confirmAndPublish(): Promise<void> {
            expect(dialog().submit?.disabled).toBe(true);
            confirmations()[0]?.click();
            await settle();
            dialog().submit?.click();
            await enterTheCode('123456');
        }

        test('a new key was marked as not built yet: it shows the loss and asks', async () => {
            const page = await askToPublish({
                ...RENAMING,
                refusePublish: refusedOnce(NOT_BUILT),
            });
            expect(confirmations()).toEqual([]);

            dialog().submit?.click();
            await enterTheCode('123456');

            expect(page.onSale).toEqual([]);
            expect(dialogText()).toContain('Changes compared to v1');
            expect(changesShown().filter((row) => row.includes('Removed features'))).toHaveLength(
                1,
            );
            expect(confirmations()).toHaveLength(1);
            await confirmAndPublish();

            expect(page.sent.at(-1)).toMatchObject({ opts: { forceRegressive: true } });
            expect(page.onSale).toHaveLength(1);
        });

        test('the draft was made dearer: the facts name the price the change names', async () => {
            const page = await publishWhileItGetsDearer();

            expect(changesShown().at(-1)).toContain('€52');
            expect(facts()).toContain('€52');
            expect(facts()).not.toContain('€9.90');
            expect(confirmations()).toHaveLength(1);
            await confirmAndPublish();

            expect(page.onSale).toMatchObject([{ monthlyNet: '52.00' }]);
        });

        test('a draft that cannot be read again still shows what the server found', async () => {
            await publishWhileItGetsDearer(() => new Error('The catalogue is not there.'));

            expect(changesShown().at(-1)).toContain('€52');
            expect(confirmations()).toHaveLength(1);
            expect(document.body.textContent).toContain('The catalogue is not there.');
        });

        test('opened again, it judges for itself again', async () => {
            const page = await askToPublish({
                ...RENAMING,
                refusePublish: refusedOnce(NOT_BUILT),
            });
            dialog().submit?.click();
            await enterTheCode('123456');
            expect(confirmations()).toHaveLength(1);

            dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
            await settle();
            await pressPublish();

            expect(confirmations()).toEqual([]);
            expect(page.onSale).toEqual([]);
        });
    });
});

/** The names of the lines a comparison on the plan's page has. */
const kindsOf = (shown: string[]) => shown.map((row) => /Added|Removed|Renamed/.exec(row)?.[0]);

const plan = (features: string[], planned: string[] = []): PlanAreaSetting => ({
    server: {
        versions: [
            storedVersion('v-1', { features: ['OLD'] }),
            storedVersion('v-2', {
                version: 2,
                features,
                publishedAt: null,
                changeNote: 'The new name.',
                validFrom: '2099-01-01',
            }),
        ],
        declared: [{ featureKey: 'NEW', replaces: ['OLD'] }],
        featureEntries: [
            { featureKey: 'OLD', label: 'Document search' },
            {
                featureKey: 'NEW',
                label: 'Document search',
                plannedOnly: planned.includes('NEW'),
            },
        ],
    },
});

async function openPlanWith(setting: PlanAreaSetting): Promise<PlansApp> {
    const app = await openThePlan(setting);
    mounted.push(app.wrapper);
    return app;
}

/** The comparison on the plan's page, with its draft chosen. */
async function cockpitRows(setting: PlanAreaSetting): Promise<{ rows: string[]; chips: string }> {
    const app = await openPlanWith(setting);
    await app.wrapper.findAll('.pd-timeline-seg')[1]?.trigger('click');
    await settle();
    return {
        rows: app.wrapper.findAll('.pd-diff-row').map((row) => row.text()),
        chips: app.wrapper.find('.pd-diff-chips').text(),
    };
}

/** The comparison the editor of the draft opens. */
async function editorRows(setting: PlanAreaSetting): Promise<string[]> {
    const app = await openPlanWith(setting);
    await press(app, 'Edit draft');
    await press(app, 'Show changes');
    return rows('.pve-diff-row');
}

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
describe('a plan version that renames a feature', () => {
    test('is published without a tick', async () => {
        const app = await openPlanWith(plan(['NEW']));
        await press(app, 'Publish draft v2');
        expect(dialogText()).toContain('Publish anyway if something is taken away or costs more');

        await confirmWithTheCode();

        expect(app.sent.at(-1)).toEqual({
            write: 'POST /catalog/plan-versions/v-2/publish',
            body: expect.objectContaining({ forceRegressive: false }),
        });
        expect(app.said.map(({ message }) => message)).toEqual(['v2 of PRO is published.']);
    });

    test('reads so on the plan’s page: one line, neither added nor removed', async () => {
        const { rows: shown, chips } = await cockpitRows(plan(['NEW', 'X']));

        expect(shown).toHaveLength(2);
        expect(shown[0]).toContain('Added');
        expect(shown[0]).toContain('X');
        expect(shown[1]).toContain('Renamed');
        expect(shown[1]).toContain('Document search (OLD)');
        expect(shown[1]).toContain('Document search (NEW)');
        expect(chips).toContain('Features: +1 −0');
    });

    test('reads so in the comparison of the editor', async () => {
        const shown = await editorRows(plan(['NEW', 'X']));

        expect(shown).toHaveLength(2);
        expect(shown[0]).toContain('X');
        expect(shown[1]).toContain('Renamed');
        expect(shown[1]).toContain('Document search (OLD)');
        expect(shown[1]).toContain('Document search (NEW)');
        for (const tag of ['new', 'removed']) expect(shown[1]?.endsWith(tag)).toBe(false);
    });

    test('takes the old one away in both while the new one is not built yet', async () => {
        const { rows: shown } = await cockpitRows(plan(['NEW'], ['NEW']));
        expect(kindsOf(shown)).toEqual(['Added', 'Removed']);

        const compared = await editorRows(plan(['NEW'], ['NEW']));
        expect(compared).toHaveLength(2);
        expect(compared.join()).not.toContain('Renamed');
    });

    const BUILT = [{ key: 'NEW' }];
    const NOT_BUILT = [{ key: 'NEW', plannedOnly: true }];
    const NO_ENTRIES = { status: 404, body: null };
    const FAILED = { status: 500, body: null };

    test.each([
        ['kept nowhere, and granted as built', NO_ENTRIES, BUILT, ['Renamed']],
        ['kept nowhere, and granted as not built yet', NO_ENTRIES, NOT_BUILT, ['Added', 'Removed']],
        ['kept nowhere, and no manifest names them', NO_ENTRIES, undefined, ['Added', 'Removed']],
        ['not to be read', FAILED, BUILT, ['Added', 'Removed']],
        ['not to be reached', NO_NETWORK, BUILT, ['Added', 'Removed']],
    ] as const)(
        'where the entries of the catalogue are %s',
        async (_what, refusal, granted, kinds) => {
            const { rows: shown } = await cockpitRows({
                ...plan(['NEW']),
                refusesReading: (path) => (path === '/catalog/features' ? refusal : undefined),
                granted: granted && [...granted],
            });

            expect(kindsOf(shown)).toEqual(kinds);
        },
    );
});

// @requirement SC-UI-005 — A failure appears where the person was looking
describe('features that the code says replace each other in a circle', () => {
    const CIRCLE = 'replace each other in a circle: OLD → NEW → OLD';

    test('are named on the plan’s page, which compares the keys as written', async () => {
        const setting = plan(['NEW']);
        setting.server = {
            ...setting.server,
            declared: [
                { featureKey: 'NEW', replaces: ['OLD'] },
                { featureKey: 'OLD', replaces: ['NEW'] },
            ],
        };
        const app = await openPlanWith(setting);
        expect(app.wrapper.text()).toContain(CIRCLE);

        await app.wrapper.findAll('.pd-timeline-seg')[1]?.trigger('click');
        await settle();
        expect(kindsOf(app.wrapper.findAll('.pd-diff-row').map((row) => row.text()))).toEqual([
            'Added',
            'Removed',
        ]);
    });

    test('are named on the add-ons page, which asks to confirm', async () => {
        const page = await askToPublish({
            ...RENAMING,
            features: [
                { featureKey: 'NEW', replaces: ['OLD'] },
                { featureKey: 'OLD', replaces: ['NEW'] },
            ],
        });

        expect(page.wrapper.text()).toContain(CIRCLE);
        expect(confirmations()).toHaveLength(1);
    });
});
