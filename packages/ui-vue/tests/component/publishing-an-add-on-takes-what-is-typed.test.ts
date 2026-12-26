// What an operator types into an add-on's version is what publishing puts on
// sale. A version is frozen from its first day, so a price left behind in the
// form would be charged until its successor.

// @requirement SC-UI-039 — An editor with a button that saves writes nothing before it is pressed

import { afterEach, describe, expect, test } from 'vitest';
import type { BundleVersionRow } from '@saasicat/core';

import { AdminError } from '../../src/client/admin-error.js';
import {
    addOnVersion,
    buttonNamed,
    fieldNamed,
    messageAt,
    mountAddOnsPage,
    openTheAddOn,
    press,
    pressPublish,
    publishButton,
    type,
    type CatalogueOptions,
} from './support/add-ons-page.js';
import { dialog, enterTheCode, settle } from './support/dialog-flow.js';

const CODE = '123456';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function open(options: Partial<CatalogueOptions> = {}) {
    const page = mountAddOnsPage({ versions: [addOnVersion()], ...options });
    mounted.push(page.wrapper);
    await openTheAddOn();
    return page;
}

const kinds = (sent: { kind: string }[]) => sent.map((entry) => entry.kind);
const dialogText = () => dialog().node?.textContent ?? '';

/** Confirms the dialog and answers the second factor. */
async function confirm(): Promise<void> {
    dialog().submit?.click();
    await enterTheCode(CODE);
}

/** A first version on sale, and the draft that follows it. */
const successor = (previous: Partial<BundleVersionRow>, draft: Partial<BundleVersionRow> = {}) => [
    addOnVersion({
        publishedAt: '2025-01-01T00:00:00.000Z',
        validFrom: '2025-01-01T00:00:00.000Z',
        ...previous,
    }),
    addOnVersion({ id: 'v-2', version: 2, ...draft }),
];

const EDITS: Array<{ entry: string; edit: () => Promise<void>; sold: Partial<BundleVersionRow> }> =
    [
        {
            entry: 'the monthly price',
            edit: () => type('Monthly price', '19.90'),
            sold: { monthlyNet: '19.90' },
        },
        {
            entry: 'the yearly price',
            edit: () => type('Yearly price', '12345.67'),
            sold: { yearlyNet: '12345.67' },
        },
        {
            entry: 'the first day',
            edit: () => type('Valid from', '2099-04-01'),
            sold: { validFrom: '2099-04-01' },
        },
        {
            entry: 'the last day',
            edit: () => type('Valid until', '2099-12-31'),
            sold: { validUntil: '2099-12-31' },
        },
        {
            entry: 'the plans',
            edit: async () => press('.bv-compat-card', 'Max'),
            sold: { compatibility: { planIds: ['PRO', 'MAX'] } },
        },
        {
            entry: 'the features',
            edit: async () => press('.bd-feature-pill', 'Import'),
            sold: { features: ['export', 'import'] },
        },
        {
            entry: 'a quota',
            edit: async () => {
                const field = document.querySelector<HTMLInputElement>('.bd-quota-val input');
                if (!field) throw new Error('no quota field');
                field.value = '250';
                field.dispatchEvent(new Event('input'));
            },
            sold: { quotas: { notes: 250 } },
        },
        {
            entry: 'whether it is offered publicly',
            edit: async () => press('.bve .q-toggle', 'Offer publicly'),
            sold: { marketed: false },
        },
    ];

// @requirement SC-UI-036 — Publishing an add-on puts on sale what the form says
describe('publishing puts on sale what the form says', () => {
    test.each(EDITS)('$entry, typed and not saved', async ({ edit, sold }) => {
        const page = await open();
        await edit();
        await settle();
        await pressPublish();
        await confirm();

        expect(kinds(page.sent)).toEqual(['save', 'publish']);
        expect(page.onSale[0]).toMatchObject(sold);
    });

    test('the change note, typed and not saved', async () => {
        const page = await open();
        const note = document.querySelector<HTMLTextAreaElement>('.bve textarea');
        if (!note) throw new Error('no change note');
        note.value = 'WhatsApp added';
        note.dispatchEvent(new Event('input'));
        await settle();
        await pressPublish();
        await confirm();

        expect(page.onSale[0]?.changeNote).toBe('WhatsApp added');
    });

    test('the dialog shows the price just typed, not the one stored before', async () => {
        await open();
        await type('Monthly price', '19.90');
        await pressPublish();

        expect(dialogText()).toContain('€19.90');
        expect(dialogText()).not.toContain('€9.90');
    });

    test('with nothing typed, nothing is saved first', async () => {
        const page = await open();
        await pressPublish();
        await confirm();

        expect(kinds(page.sent)).toEqual(['publish']);
    });

    describe('while the draft before it is still being saved', () => {
        async function saving() {
            let release = (): void => {};
            const page = await open({
                versions: successor({}),
                holdSave: new Promise((resolve) => {
                    release = resolve;
                }),
            });
            await type('Monthly price', '19.90');
            await pressPublish();
            return {
                page,
                saved: async () => {
                    release();
                    await settle();
                },
            };
        }

        test('what is typed on stays a change, and the dialog shows what was stored', async () => {
            const { page, saved } = await saving();
            await type('Monthly price', '29.90');
            await saved();

            expect(dialogText()).toContain('€19.90');
            expect(dialogText()).not.toContain('€29.90');
            expect(fieldNamed('Monthly price').value).toBe('29.90');
            expect(buttonNamed('Save version').disabled).toBe(false);
            expect(kinds(page.sent)).toEqual(['save']);
        });

        test('another version chosen: no dialog about the one that was left', async () => {
            const { page, saved } = await saving();
            press('.bv-vtab', 'v1');
            await saved();

            expect(dialog().node).toBeUndefined();
            expect(kinds(page.sent)).toEqual(['save']);
        });
    });

    test('the publish sends no dates: the server takes those of the draft', async () => {
        const page = await open();
        await pressPublish();
        await confirm();

        const publish = page.sent.at(-1);
        expect(publish?.kind === 'publish' && Object.keys(publish.opts).sort()).toEqual([
            'allowZeroPrice',
            'forceRegressive',
        ]);
    });
});

// @requirement SC-UI-036 — Publishing an add-on puts on sale what the form says
describe('what keeps the dialog shut', () => {
    test('a refused save: the reason stands at the editor, and nothing is published', async () => {
        const page = await open({
            refuseSave: () =>
                new AdminError({
                    status: 409,
                    code: 'BUNDLE_VERSION_VALID_FROM_NOT_FUTURE',
                    body: { params: { validFrom: '2020-01-01' } },
                }),
        });
        await type('Monthly price', '19.90');
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(kinds(page.sent)).toEqual(['save']);
        const said = document.querySelector('.bve-error')?.textContent ?? '';
        expect(said).toContain('2020');
        expect(said).not.toContain('409');
        // What was typed is still there to be corrected.
        expect(fieldNamed('Monthly price').value).toBe('19.90');
    });

    test('nothing typed, but the draft cannot be read again: it says so', async () => {
        const refusals: unknown[] = [];
        const page = await open({ refuseList: () => refusals.shift() });
        refusals.push(new AdminError({ status: 503 }));
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(page.sent).toEqual([]);
        expect(document.querySelector('.bve-error')?.textContent?.trim()).toBeTruthy();
    });

    test('published by somebody else meanwhile: it says so, and shows the version locked', async () => {
        const page = await open();
        Object.assign(page.catalogue.versions[0] ?? {}, {
            publishedAt: '2026-01-20T12:00:00.000Z',
            validFrom: '2025-01-01T00:00:00.000Z',
        });
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(document.querySelector('.bve-error')?.textContent).toContain('published');
        expect(fieldNamed('Monthly price').disabled).toBe(true);
    });

    test('published for a later day meanwhile, with a price typed: it says both', async () => {
        const page = await open();
        Object.assign(page.catalogue.versions[0] ?? {}, {
            publishedAt: '2026-01-20T12:00:00.000Z',
        });
        await type('Monthly price', '19.90');
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(kinds(page.sent)).toEqual(['save']);
        const said = document.querySelector('.bve-error')?.textContent;
        expect(said).toContain('published');
        expect(said).toContain('changes are stored in it');
    });

    test('discarded by somebody else meanwhile: the page says so, naming it', async () => {
        const page = await open({ versions: successor({}) });
        page.catalogue.versions.pop();
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(page.said).toEqual([expect.stringMatching(/^Extra · v2: .*discarded/)]);
        // What is left to look at is the version that remains.
        expect(document.querySelector('.bv-vtab-current')?.textContent).toContain('v1');
    });

    const MISSING: Array<{
        what: string;
        stored?: Partial<BundleVersionRow>;
        edit?: () => Promise<void>;
        field: string;
        says: string;
    }> = [
        {
            what: 'no first day',
            stored: { validFrom: null },
            field: 'Valid from',
            says: 'Valid from',
        },
        {
            what: 'a monthly price nobody can read',
            edit: () => type('Monthly price', '19.9.0'),
            field: 'Monthly price',
            says: 'two decimal places',
        },
        {
            what: 'a yearly price nobody can read',
            edit: () => type('Yearly price', 'abc'),
            field: 'Yearly price',
            says: 'two decimal places',
        },
        {
            what: 'no change note',
            stored: { changeNote: '' },
            field: 'Change note',
            says: 'change note',
        },
        {
            what: 'a change note of blanks',
            stored: { changeNote: '   ' },
            field: 'Change note',
            says: 'change note',
        },
        {
            what: 'a last day before the first',
            edit: () => type('Valid until', '2099-02-28'),
            field: 'Valid until',
            says: 'after',
        },
        {
            what: 'a last day that is the first',
            edit: () => type('Valid until', '2099-03-01'),
            field: 'Valid until',
            says: 'after',
        },
    ];

    test.each(MISSING)('$what: the field says so and has the focus', async (scenario) => {
        const page = await open({ versions: [addOnVersion(scenario.stored)] });
        await scenario.edit?.();
        await pressPublish();

        expect(dialog().node).toBeUndefined();
        expect(page.sent).toEqual([]);
        expect(messageAt(scenario.field)).toContain(scenario.says);
        expect(document.activeElement).toBe(fieldNamed(scenario.field));
    });

    test('a last day right after the first is accepted', async () => {
        const page = await open();
        await type('Valid until', '2099-03-02');
        await pressPublish();

        expect(dialog().node).toBeTruthy();
        expect(kinds(page.sent)).toEqual(['save']);
    });

    test('two fields wrong: both say so, the first has the focus', async () => {
        await open({ versions: [addOnVersion({ validFrom: null, changeNote: '' })] });
        await pressPublish();

        expect(messageAt('Valid from')).not.toBe('');
        expect(messageAt('Change note')).toContain('change note');
        expect(document.activeElement).toBe(fieldNamed('Valid from'));
    });

    test('nothing complains before publishing is asked for', async () => {
        await open({ versions: [addOnVersion({ validFrom: null, changeNote: '' })] });

        expect(document.querySelectorAll('.bve .sa-field__error')).toHaveLength(0);
    });
});

describe('what keeps a version from being saved', () => {
    const scheduled = { publishedAt: '2026-01-10T00:00:00.000Z', changeNote: '' };
    const save = async () => {
        buttonNamed('Save version').click();
        await settle();
    };

    test('a scheduled version without a note: the field says so, and then it is saved', async () => {
        const page = await open({ versions: [addOnVersion(scheduled)] });
        await type('Monthly price', '19.90');
        expect(messageAt('Change note')).toBe('');
        await save();

        expect(page.sent).toEqual([]);
        expect(messageAt('Change note')).toContain('change note');
        expect(document.activeElement).toBe(fieldNamed('Change note'));

        await type('Change note', 'Price raised');
        await save();
        expect(page.sent).toMatchObject([
            { kind: 'save', data: { monthlyNet: '19.90', changeNote: 'Price raised' } },
        ]);
    });

    test('a draft may still lack the note', async () => {
        const page = await open({ versions: [addOnVersion({ changeNote: '' })] });
        await type('Monthly price', '19.90');
        await save();

        expect(kinds(page.sent)).toEqual(['save']);
    });

    test('a price nobody can read: the field has the focus, and nothing is sent', async () => {
        const page = await open();
        await type('Yearly price', 'abc');
        await save();

        expect(page.sent).toEqual([]);
        expect(messageAt('Yearly price')).toContain('two decimal places');
        expect(document.activeElement).toBe(fieldNamed('Yearly price'));
    });

    test('nothing changed: there is nothing to save', async () => {
        await open();
        expect(buttonNamed('Save version').disabled).toBe(true);
    });
});

// @requirement SC-UI-036 — Publishing an add-on puts on sale what the form says
describe('the dialog shows the draft the server holds', () => {
    test('changed by somebody else since the page read it', async () => {
        const page = await open();
        Object.assign(page.catalogue.versions[0] ?? {}, {
            monthlyNet: '29.90',
            validFrom: '2099-05-01T00:00:00.000Z',
        });
        await pressPublish();

        expect(dialogText()).toContain('€29.90');
        expect(dialogText()).toContain('05/01/2099');
        expect(dialogText()).not.toContain('€9.90');
        await confirm();
        expect(page.onSale[0]?.monthlyNet).toBe('29.90');
    });

    test('saved, not read again, and the form set back: the saved price is the one shown', async () => {
        const refusals: unknown[] = [];
        const page = await open({ refuseList: () => refusals.shift() });
        await type('Monthly price', '19.90');
        refusals.push(new AdminError({ status: 503 }));
        buttonNamed('Save version').click();
        await settle();
        expect(kinds(page.sent)).toEqual(['save']);
        buttonNamed('Reset', '.bve-actions').click();
        await settle();
        await pressPublish();

        expect(dialogText()).toContain('€19.90');
        expect(dialogText()).not.toContain('€9.90');
    });
});

describe('the publishing given up', () => {
    test('the dialog cancelled: the draft stays saved, nothing is published', async () => {
        const page = await open();
        await type('Monthly price', '19.90');
        await pressPublish();
        dialog().node?.querySelector<HTMLButtonElement>('.sa-dialog__actions button')?.click();
        await settle();

        expect(kinds(page.sent)).toEqual(['save']);
        expect(fieldNamed('Monthly price').value).toBe('19.90');
        // The form is the stored version now, so there is nothing left to save.
        await pressPublish();
        expect(kinds(page.sent)).toEqual(['save']);
    });

    test('the second factor cancelled: the dialog stays, nothing is published', async () => {
        const page = await open();
        await pressPublish();
        dialog().submit?.click();
        await settle();
        document.querySelector<HTMLButtonElement>('.mfa-card button')?.click();
        await settle();

        expect(page.sent).toEqual([]);
        expect(dialog().node).toBeTruthy();
    });

    test('a refused publish says why in the dialog', async () => {
        const page = await open({
            refusePublish: () => new AdminError({ status: 409, code: 'BUNDLE_VERSION_NO_PRICE' }),
        });
        await pressPublish();
        await confirm();

        expect(kinds(page.sent)).toEqual(['publish']);
        expect(page.onSale).toEqual([]);
        expect(dialogText()).toContain('price');
        expect(dialog().node?.querySelector('.sa-banner--negative')).toBeTruthy();
    });
});

describe('a second attempt in the same dialog', () => {
    const finding = {
        code: 'QUOTA_NOT_APPROVED',
        message: 'not approved',
        value: 'notes',
    } as const;
    const hints = () => dialog().node?.querySelectorAll('.strict-mode-hints li').length;

    test('a wrong code, then the right one: published once, and the hints stay', async () => {
        const refusals = [new AdminError({ status: 401, code: 'MFA_INVALID_CODE' }), undefined];
        const page = await open({ warnings: [finding], refusePublish: () => refusals.shift() });
        await type('Monthly price', '19.90');
        await pressPublish();
        expect(hints()).toBe(1);
        dialog().submit?.click();
        await enterTheCode('000000');
        expect(hints()).toBe(1);
        expect(page.onSale).toEqual([]);

        await enterTheCode(CODE);
        expect(page.sent.map((entry) => entry.kind === 'publish' && entry.code)).toEqual([
            false,
            '000000',
            CODE,
        ]);
        expect(page.onSale).toHaveLength(1);
        expect(dialog().node).toBeUndefined();
    });

    test('refused, then accepted: the reason goes, and the version is on sale', async () => {
        const refusals = [
            new AdminError({ status: 409, code: 'BUNDLE_VERSION_NO_PRICE' }),
            undefined,
        ];
        const page = await open({ refusePublish: () => refusals.shift() });
        await pressPublish();
        await confirm();
        expect(dialog().node?.querySelector('.sa-banner--negative')).toBeTruthy();
        await confirm();

        expect(kinds(page.sent)).toEqual(['publish', 'publish']);
        expect(page.onSale).toHaveLength(1);
        expect(dialog().node).toBeUndefined();
    });
});

describe('pressed twice', () => {
    test('the editor’s button saves once', async () => {
        let release = (): void => {};
        const page = await open({
            holdSave: new Promise((resolve) => {
                release = resolve;
            }),
        });
        await type('Monthly price', '19.90');
        publishButton().click();
        publishButton().click();
        await settle();
        publishButton().click();
        release();
        await settle();

        expect(kinds(page.sent)).toEqual(['save']);
        expect(dialog().node).toBeTruthy();
    });

    test('the dialog’s button publishes once', async () => {
        const page = await open();
        await pressPublish();
        dialog().submit?.click();
        dialog().submit?.click();
        await enterTheCode(CODE);

        expect(kinds(page.sent)).toEqual(['publish']);
    });
});

// @requirement SC-UI-036 — Publishing an add-on puts on sale what the form says
describe('the dialog is the last check, not a second form', () => {
    test('it asks for nothing the form already has', async () => {
        await open();
        await pressPublish();

        expect(dialog().node?.querySelectorAll('input')).toHaveLength(0);
    });

    test('a first version: its days, prices and offer, and nothing to compare', async () => {
        await open();
        await pressPublish();

        expect(dialogText()).toContain('03/01/2099');
        expect(dialogText()).toContain('open-ended');
        expect(dialogText()).toContain('€9.90');
        expect(dialogText()).toContain('€99');
        expect(dialogText()).toContain('First version');
        expect(dialogText()).not.toContain('Changes compared to');
    });

    test('a version that ends, and one offered to nobody publicly', async () => {
        await open({
            versions: [addOnVersion({ validUntil: '2099-12-31T00:00:00.000Z', marketed: false })],
        });
        await pressPublish();

        expect(dialogText()).toContain('12/31/2099');
        expect(dialogText()).toContain('Private');
    });

    test('a price not set is said, not shown as zero', async () => {
        await open({ versions: [addOnVersion({ yearlyNet: null })] });
        await pressPublish();

        expect(dialogText()).toContain('no price');
        expect(dialogText()).not.toContain('€0');
    });

    test('a plan with a price of its own for the add-on is named with it', async () => {
        await open({
            versions: [addOnVersion({ pricingOverrides: [{ planId: 'PRO', monthlyNet: '7.50' }] })],
        });
        await pressPublish();

        expect(dialogText()).toContain('With the plan Pro');
        // Where the plan names no yearly price, the add-on's own applies.
        expect(dialogText()).toContain('€7.50 a month, €99 a year');
    });

    test('a plan whose own price says there is none has none', async () => {
        await open({
            versions: [
                addOnVersion({
                    pricingOverrides: [{ planId: 'PRO', monthlyNet: '7.50', yearlyNet: null }],
                }),
            ],
        });
        await pressPublish();

        expect(dialogText()).toContain('€7.50 a month, no price a year');
    });

    test('a price of its own that names no plan applies to none, and is not shown', async () => {
        await open({
            versions: [addOnVersion({ pricingOverrides: [{ monthlyNet: '7.50' }] })],
        });
        await pressPublish();

        expect(dialogText()).not.toContain('With the plan');
        expect(dialogText()).not.toContain('€7.50');
    });

    test('a first version: its features and quotas, with names and amounts', async () => {
        await open({ versions: [addOnVersion({ features: ['export', 'import'] })] });
        await pressPublish();

        expect(dialogText()).toContain('Extra (EXTRA) · v1');
        expect(dialogText()).toContain('Export, Import');
        expect(dialogText()).toContain('Notes a month: 100 pcs');
    });

    test('a quota without a limit is said, not shown as minus one', async () => {
        await open({ versions: [addOnVersion({ quotas: { notes: -1 } })] });
        await pressPublish();

        expect(dialogText()).toContain('Notes a month: unlimited');
        expect(dialogText()).not.toContain('-1');
    });

    test.each([
        ['a first version', [addOnVersion({ features: [], quotas: {} })]],
        [
            'one after another',
            successor({ features: [], quotas: {} }, { features: [], quotas: {} }),
        ],
    ])('%s that gives nothing says so', async (_which, versions) => {
        await open({ versions });
        await pressPublish();

        expect(dialogText()).toContain('neither features nor quotas');
    });

    test.each([
        { planIds: ['PRO'], says: 'Pro' },
        { planIds: ['MAX', 'PRO'], says: 'Max, Pro' },
        { planIds: [], says: 'every plan' },
        { planIds: undefined, says: 'every plan' },
        { planIds: ['GONE'], says: 'GONE' },
    ])('which plans it goes with: $says', async ({ planIds, says }) => {
        await open({ versions: [addOnVersion({ compatibility: { planIds } })] });
        await pressPublish();

        expect(dialogText()).toContain(`Bookable with${says}`);
        expect(dialogText()).not.toContain('until now');
    });

    test('other plans than its predecessor: both are said', async () => {
        await open({ versions: successor({}, { compatibility: { planIds: ['MAX'] } }) });
        await pressPublish();

        expect(dialogText()).toContain('Bookable withMax');
        expect(dialogText()).toContain('until now: Pro');
    });

    test('from chosen plans to every one', async () => {
        await open({ versions: successor({}, { compatibility: {} }) });
        await pressPublish();

        expect(dialogText()).toContain('Bookable withevery plan');
        expect(dialogText()).toContain('until now: Pro');
    });

    test('the same plans in another order are no change', async () => {
        await open({
            versions: successor(
                { compatibility: { planIds: ['PRO', 'MAX'] } },
                { compatibility: { planIds: ['MAX', 'PRO'] } },
            ),
        });
        await pressPublish();

        expect(dialogText()).not.toContain('until now');
    });

    test('a predecessor without an end stops the day before', async () => {
        await open({ versions: successor({}) });
        await pressPublish();

        expect(dialogText()).toContain('Version 1 on sale until');
        expect(dialogText()).toContain('02/28/2099');
    });

    test('a predecessor with an end keeps it', async () => {
        await open({ versions: successor({ validUntil: '2099-02-15T00:00:00.000Z' }) });
        await pressPublish();

        expect(dialogText()).toContain('02/15/2099');
    });

    test('the changes are in the operator’s words', async () => {
        await open({
            versions: successor(
                {},
                { monthlyNet: '12345.67', features: ['import'], quotas: { notes: 250 } },
            ),
        });
        await pressPublish();

        const text = dialogText();
        expect(text).toContain('€12,345.67');
        expect(text).toContain('Import');
        expect(text).toContain('Notes a month');
        for (const internal of ['monthlyNet', 'features.', 'quotas.', '12345.67']) {
            expect(text).not.toContain(internal);
        }
    });

    test('the same content twice: it says so', async () => {
        await open({ versions: successor({}) });
        await pressPublish();

        expect(dialogText()).toContain('same as in the previous version');
    });
});

describe('what has to be confirmed first', () => {
    const toggles = () => [...(dialog().node?.querySelectorAll<HTMLElement>('.q-toggle') ?? [])];
    const blocked = () => dialog().submit?.disabled ?? false;

    // @requirement SC-BUN-030 — An add-on price of exactly zero has to be meant
    test.each([
        { price: 'a monthly price of zero', stored: { monthlyNet: '0.00' } },
        { price: 'a yearly price of zero', stored: { yearlyNet: '0' } },
    ])('$price has to be meant', async ({ stored }) => {
        const page = await open({ versions: [addOnVersion(stored)] });
        await pressPublish();
        expect(toggles()).toHaveLength(1);
        expect(blocked()).toBe(true);

        toggles()[0]?.click();
        await settle();
        expect(blocked()).toBe(false);
        await confirm();
        expect(page.sent.at(-1)).toMatchObject({ kind: 'publish', opts: { allowZeroPrice: true } });
    });

    test.each([
        { price: 'one cent', stored: { monthlyNet: '0.01' } },
        { price: 'no price', stored: { monthlyNet: null } },
    ])('$price is not zero', async ({ stored }) => {
        const page = await open({ versions: [addOnVersion(stored)] });
        await pressPublish();
        expect(toggles()).toHaveLength(0);
        await confirm();
        expect(page.sent.at(-1)).toMatchObject({ opts: { allowZeroPrice: false } });
    });

    test('a dearer version can be published once the operator says so', async () => {
        const page = await open({ versions: successor({}, { monthlyNet: '19.90' }) });
        await pressPublish();
        expect(toggles()).toHaveLength(1);
        expect(blocked()).toBe(true);

        toggles()[0]?.click();
        await settle();
        await confirm();
        expect(page.sent.at(-1)).toMatchObject({
            kind: 'publish',
            opts: { forceRegressive: true },
        });
        expect(page.onSale).toHaveLength(1);
    });

    test('a cheaper one needs no such word', async () => {
        await open({ versions: successor({}, { monthlyNet: '4.90' }) });
        await pressPublish();
        expect(toggles()).toHaveLength(0);
        expect(blocked()).toBe(false);
    });
});

describe('after the save', () => {
    test('the form has nothing left to save, and a second change counts from it', async () => {
        const page = await open();
        const save = () =>
            [...document.querySelectorAll<HTMLButtonElement>('.bve-actions button')][1];
        await type('Monthly price', '19.90');
        save()?.click();
        await settle();
        expect(kinds(page.sent)).toEqual(['save']);
        expect(save()?.disabled).toBe(true);

        // Back to what was stored before the save: that is a change again.
        await type('Monthly price', '9.90');
        expect(save()?.disabled).toBe(false);
    });

    test('a version without a first day is saved, for the date is only needed to publish', async () => {
        const page = await open({ versions: [addOnVersion({ validFrom: null })] });
        await type('Monthly price', '19.90');
        [...document.querySelectorAll<HTMLButtonElement>('.bve-actions button')][1]?.click();
        await settle();
        expect(page.sent).toMatchObject([{ kind: 'save', data: { validFrom: null } }]);
    });
});
