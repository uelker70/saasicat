// What the server refuses on the add-ons page is said where the operator is
// looking, in the catalogue's sentence for its code, and so are the findings of
// the check, which the server words for a developer.

// @requirement SC-UI-005 — A failure appears where the person was looking

import type { StrictModeWarning } from '@saasicat/core';
import { afterEach, describe, expect, test } from 'vitest';

import { AdminError } from '../../src/client/admin-error.js';
import {
    ADD_ON,
    addOnVersion,
    buttonNamed,
    fieldNamed,
    mountAddOnsPage,
    openTheAddOn,
    OTHER_ADD_ON,
    press,
    pressPublish,
    type,
} from './support/add-ons-page.js';
import { dialog, enterTheCode, settle } from './support/dialog-flow.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

type Options = Parameters<typeof mountAddOnsPage>[0];

async function open(options: Partial<Options> = {}) {
    const page = mountAddOnsPage({ versions: [addOnVersion()], ...options });
    mounted.push(page.wrapper);
    await openTheAddOn();
    return page;
}

/** What the server says of a finding: written for whoever owns the code. */
const DEVELOPER_SENTENCE = 'missing an @ImplementsCapability annotation (#20)';
const finding = (code: StrictModeWarning['code'], value: string): StrictModeWarning => ({
    code,
    message: DEVELOPER_SENTENCE,
    value,
});

const refusedByTheCheck = (...warnings: unknown[]) =>
    new AdminError({ status: 422, code: 'STRICT_MODE_VIOLATIONS', body: { warnings } });

describe('a finding of the check', () => {
    test('of a save that went through stands below the editor, with names for the keys', async () => {
        await open({
            warnings: [
                finding('BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED', 'import'),
                finding('QUOTA_NOT_APPROVED', 'notes'),
                finding('BUNDLE_PLAN_KEY_UNKNOWN', 'GONE'),
            ],
        });
        await type('Monthly price', '19.90');
        buttonNamed('Save version').click();
        await settle();

        const hints = [...document.querySelectorAll('.strict-mode-hints li')].map(
            (node) => node.textContent,
        );
        expect(hints).toEqual([
            expect.stringContaining('“Import”'),
            expect.stringContaining('“Notes a month”'),
            expect.stringContaining('“GONE”'),
        ]);
        expect(document.body.textContent).not.toContain(DEVELOPER_SENTENCE);
        expect(document.body.textContent).toContain('Hints from the check: 3');
    });

    test('can be put away', async () => {
        await open({ warnings: [finding('QUOTA_MISSING', 'notes')] });
        await type('Monthly price', '19.90');
        buttonNamed('Save version').click();
        await settle();
        document.querySelector<HTMLElement>('.sa-banner__close')?.click();
        await settle();

        expect(document.querySelector('.strict-mode-hints')).toBeNull();
    });

    test('that refused the save says what to correct, not only that something was found', async () => {
        await open({
            refuseSave: () => refusedByTheCheck(finding('BUNDLE_FEATURE_UNKNOWN', 'export')),
        });
        await type('Monthly price', '19.90');
        buttonNamed('Save version').click();
        await settle();

        expect(document.querySelector('.bve-error')?.textContent).toContain('The check found');
        expect(document.querySelector('.strict-mode-hints')?.textContent).toContain('“Export”');
    });

    test('that refused the publish says so in the dialog', async () => {
        await open({
            refusePublish: () =>
                refusedByTheCheck(finding('BUNDLE_FEATURE_NOT_APPROVED', 'export')),
        });
        await pressPublish();
        dialog().submit?.click();
        await enterTheCode('123456');

        expect(dialog().node?.querySelector('.strict-mode-hints')?.textContent).toContain(
            '“Export”',
        );
    });

    test('with a code the catalog does not know keeps the server’s sentence', async () => {
        // SAFETY: a server newer than this catalogue sends codes the union does not list.
        const unlisted = 'SOMETHING_NEW' as StrictModeWarning['code'];
        await open({ warnings: [finding(unlisted, 'x')] });
        await type('Monthly price', '19.90');
        buttonNamed('Save version').click();
        await settle();

        expect(document.querySelector('.strict-mode-hints')?.textContent).toContain(
            DEVELOPER_SENTENCE,
        );
    });
});

describe('a refusal of the server', () => {
    const REFUSAL = () =>
        new AdminError({
            status: 409,
            code: 'BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING',
            body: { params: { count: 3, bundleKey: 'EXTRA' } },
        });

    test('of the master data stands beside its button, and the entries stay', async () => {
        await open({ refuseMasterData: REFUSAL });
        await type('Label', 'Extra Plus', '.sa-bundles__form');
        document.querySelector<HTMLElement>('.sa-bd-save')?.click();
        await settle();

        const column = document.querySelector('.sa-bd-col');
        expect(column?.textContent).toContain('as a retirement told them: 3');
        expect(fieldNamed('Label', '.sa-bundles__form').value).toBe('Extra Plus');
    });

    test('of a deletion is said on the page, and the add-on stays', async () => {
        await open({ refuseDelete: REFUSAL });
        document.querySelector<HTMLElement>('.sa-bd-card__delete')?.click();
        await settle();

        expect(document.querySelector('.sa-page')?.textContent).toContain(
            'as a retirement told them: 3',
        );
        expect(document.querySelector('.sa-bd-card')).not.toBeNull();
    });
});

describe('master data refused after the operator moved on', () => {
    async function savingTheMasterData() {
        let refuse = (): void => {};
        const page = await open({
            addOns: [ADD_ON, OTHER_ADD_ON],
            versions: [addOnVersion(), addOnVersion({ id: 'v-9', bundleId: OTHER_ADD_ON.id })],
            refuseMasterData: () =>
                new Promise((resolve) => {
                    refuse = () =>
                        resolve(new AdminError({ status: 409, code: 'BUNDLE_VERSION_NO_PRICE' }));
                }),
        });
        await type('Label', 'Extra Plus', '.sa-bundles__form');
        document.querySelector<HTMLElement>('.sa-bd-save')?.click();
        await settle();
        return {
            page,
            refused: async () => {
                refuse();
                await settle();
            },
        };
    }
    const atTheForm = () => document.querySelector('.sa-bd-col [role="alert"]');

    test('to another add-on: said once, with the name of the one it is about', async () => {
        const { page, refused } = await savingTheMasterData();
        await openTheAddOn(OTHER_ADD_ON);
        await refused();

        expect(document.querySelector('.sa-bd-save')).not.toBeNull();
        expect(atTheForm()).toBeNull();
        expect(page.said).toEqual([expect.stringMatching(/^Extra: .*price/)]);
    });

    test('to another page: the same', async () => {
        const { page, refused } = await savingTheMasterData();
        mounted.pop()?.unmount();
        await refused();

        expect(page.said).toEqual([expect.stringMatching(/^Extra: .*price/)]);
    });
});

describe('a refusal that arrives after the operator moved on', () => {
    async function savingADraft() {
        let release = (): void => {};
        const page = await open({
            addOns: [ADD_ON, OTHER_ADD_ON],
            versions: [
                addOnVersion({
                    publishedAt: '2025-01-01T00:00:00.000Z',
                    validFrom: '2025-01-01T00:00:00.000Z',
                }),
                addOnVersion({ id: 'v-2', version: 2 }),
                addOnVersion({ id: 'v-9', bundleId: OTHER_ADD_ON.id }),
            ],
            refuseSave: () => new AdminError({ status: 409, code: 'BUNDLE_VERSION_NO_PRICE' }),
            holdSave: new Promise((resolve) => {
                release = resolve;
            }),
        });
        await type('Monthly price', '19.90');
        await pressPublish();
        return {
            page,
            refused: async () => {
                release();
                await settle();
            },
        };
    }
    const atTheEditor = () => document.querySelector('.bve-error');

    test('to another add-on: said once, with the add-on and its version', async () => {
        const { page, refused } = await savingADraft();
        await openTheAddOn(OTHER_ADD_ON);
        await refused();

        expect(document.querySelector('.bve')).not.toBeNull();
        expect(atTheEditor()).toBeNull();
        expect(page.said).toEqual([expect.stringMatching(/^Extra · v2: .*price/)]);
    });

    test('to another version of it: the same', async () => {
        const { page, refused } = await savingADraft();
        press('.bv-vtab', 'v1');
        await refused();

        expect(atTheEditor()).toBeNull();
        expect(page.said).toEqual([expect.stringMatching(/^Extra · v2: /)]);
    });

    test('to another page: the same', async () => {
        const { page, refused } = await savingADraft();
        mounted.pop()?.unmount();
        await refused();

        expect(page.said).toEqual([expect.stringMatching(/^Extra · v2: /)]);
    });

    test('nowhere else: it stands at the editor and is not said twice', async () => {
        const { page, refused } = await savingADraft();
        await refused();

        expect(atTheEditor()?.textContent).toContain('price');
        expect(page.said).toEqual([]);
    });
});

test('a first version refused where the add-on has none yet is said there', async () => {
    await open({ versions: [], refuseDraft: () => refusedByTheCheck() });
    buttonNamed('New version', '.bv-vstrip').click();
    await settle();

    expect(document.querySelector('.sa-bd-col--versions [role="alert"]')?.textContent).toContain(
        'The check found',
    );
});

describe('what a draft and a scheduled version offer', () => {
    test('a draft can be discarded', async () => {
        await open();
        expect(() => buttonNamed('Discard', '.bv-status-banner')).not.toThrow();
    });

    test('a version that is published already cannot, for the server refuses it', async () => {
        await open({ versions: [addOnVersion({ publishedAt: '2026-01-10T00:00:00.000Z' })] });
        expect(document.querySelector('.bv-status-banner')?.textContent).toContain('until then');
        expect(() => buttonNamed('Discard', '.bv-status-banner')).toThrow();
    });
});

test('versions that cannot be read offer no new one, which would copy nothing', async () => {
    const refusals: unknown[] = [];
    const page = mountAddOnsPage({
        versions: [addOnVersion({ publishedAt: '2026-01-20T12:00:00.000Z' })],
        refuseList: () => refusals.shift(),
    });
    mounted.push(page.wrapper);
    await settle();
    refusals.push(new AdminError({ status: 503, detail: 'Down for now' }));
    await openTheAddOn();

    expect(document.body.textContent).toContain('Down for now');
    expect(document.querySelector('.bv-vstrip')).toBeNull();

    await openTheAddOn();
    expect(document.body.textContent).not.toContain('Down for now');
    expect(document.querySelector('.bv-vstrip')).not.toBeNull();
});
