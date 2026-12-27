// Creating an add-on: what is typed is what is stored, an entry that is wrong
// says so where it stands, and nothing already created is created twice.

import { afterEach, describe, expect, test } from 'vitest';

import { AdminError } from '../../src/client/admin-error.js';
import {
    CREATE,
    fieldNamed,
    messageAt,
    mountAddOnsPage,
    openCreating,
    press,
    pressCreate,
    type,
    type CatalogueOptions,
} from './support/add-ons-page.js';
import { settle } from './support/dialog-flow.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function create(options: Partial<CatalogueOptions> = {}) {
    const page = mountAddOnsPage({ versions: [], ...options });
    mounted.push(page.wrapper);
    await openCreating();
    return page;
}

const enter = (label: string, value: string) => type(label, value, CREATE);
const said = (label: string) => messageAt(label, CREATE);

const REFUSAL = () =>
    new AdminError({
        status: 409,
        code: 'BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING',
        body: { params: { count: 3, bundleKey: 'EXTRA' } },
    });

// @requirement SC-UI-038 — A price of an add-on is typed and read in the language of the interface
describe('what is typed is what is stored', () => {
    test('prices, the first day and the name', async () => {
        const { sent } = await create();
        await enter('Label', 'Communication');
        await enter('Monthly price', '19.90');
        await enter('Yearly price', '12,345.67');
        await enter('Valid from', '2099-03-01');
        await pressCreate();

        expect(sent[0]).toMatchObject({
            kind: 'create',
            data: { bundleKey: 'COMMUNICATION', label: 'Communication' },
        });
        expect(sent[1]).toMatchObject({
            kind: 'draft',
            data: {
                monthlyNet: '19.90',
                yearlyNet: '12345.67',
                validFrom: '2099-03-01',
                changeNote: 'First version',
            },
        });
        expect(sent).toHaveLength(2);
    });

    test('a price in the interface’s language', async () => {
        const { sent } = await create({ locale: 'de' });
        expect(fieldNamed('Monatspreis', CREATE).value).toBe('9,90');
        await enter('Bezeichnung', 'Kommunikation');
        await enter('Jahrespreis', '12.345,67');
        await pressCreate();

        expect(sent[1]).toMatchObject({
            data: { monthlyNet: '9.90', yearlyNet: '12345.67', changeNote: 'Erste Version' },
        });
    });

    test('an emptied price is no price, and an emptied first day is none yet', async () => {
        const { sent } = await create();
        await enter('Label', 'Communication');
        await enter('Yearly price', '');
        await enter('Valid from', '');
        await pressCreate();

        expect(sent[1]).toMatchObject({
            data: { monthlyNet: '9.90', yearlyNet: null, validFrom: null },
        });
    });
});

describe('the summary below the form counts what was chosen', () => {
    test.each([
        ['de', ['Pro'], '1 Funktion · 1 passender Plan'],
        ['de', ['Pro', 'Max'], '1 Funktion · 2 passende Pläne'],
        ['en', ['Pro'], '1 feature · 1 compatible plan'],
        ['en', ['Pro', 'Max'], '1 feature · 2 compatible plans'],
    ] as const)('in %s, with the plans %j', async (locale, plans, summary) => {
        await create({ locale });
        press(`${CREATE} .bd-feature-pill`, 'Export');
        for (const plan of plans) press(`${CREATE} .bv-compat-card`, plan);
        await settle();

        const said = document.querySelector(`${CREATE} .bcp-foot-hint > span`)?.textContent;
        expect(said?.replace(/\s+/g, ' ').trim()).toBe(summary);
    });
});

describe('an entry that is wrong', () => {
    test('is not complained about while nobody asked to create', async () => {
        await create();
        expect(document.querySelectorAll(`${CREATE} [aria-invalid="true"]`)).toHaveLength(0);
    });

    test('a missing name: says so there and gets the focus, and nothing is created', async () => {
        const { sent } = await create();
        fieldNamed('Monthly price', CREATE).focus();
        await pressCreate();

        expect(said('Label')).toBe('Please give a label.');
        expect(document.activeElement).toBe(fieldNamed('Label', CREATE));
        expect(sent).toEqual([]);
    });

    test('a name of blanks is a missing one', async () => {
        const { sent } = await create();
        await enter('Label', '   ');
        await pressCreate();
        expect(said('Label')).toBe('Please give a label.');
        expect(sent).toEqual([]);
    });

    test('a key that exists', async () => {
        const { sent } = await create();
        await enter('Label', 'Extra');
        await pressCreate();
        expect(said('Key')).toBe('This key already exists.');
        expect(document.activeElement).toBe(fieldNamed('Key', CREATE));
        expect(sent).toEqual([]);
    });

    test('a name no key can be built from', async () => {
        const { sent } = await create();
        await enter('Label', '2024');
        await pressCreate();
        expect(said('Key')).toContain('first character is a letter');
        expect(sent).toEqual([]);
    });

    test('a price nobody can read keeps what was typed', async () => {
        const { sent } = await create();
        await enter('Label', 'Communication');
        await enter('Monthly price', '19.90 or so');
        await pressCreate();
        expect(said('Monthly price')).not.toBe('');
        expect(fieldNamed('Monthly price', CREATE).value).toBe('19.90 or so');
        expect(document.activeElement).toBe(fieldNamed('Monthly price', CREATE));
        expect(sent).toEqual([]);
    });
});

describe('what the server refuses', () => {
    test('the add-on: the catalogue’s sentence, and the entries stay', async () => {
        const { sent } = await create({ refuseCreate: REFUSAL });
        await enter('Label', 'Communication');
        await pressCreate();

        expect(document.querySelector(`${CREATE} [role="alert"]`)?.textContent).toContain(
            'Bookings still to move onto a version of EXTRA, as a retirement told them: 3.',
        );
        expect(fieldNamed('Label', CREATE).value).toBe('Communication');
        expect(sent.map((entry) => entry.kind)).toEqual(['create']);
    });

    test('its first version: a second attempt only creates what is missing', async () => {
        const refusals = [REFUSAL(), undefined];
        const { sent } = await create({ refuseDraft: () => refusals.shift() });
        await enter('Label', 'Communication');
        await pressCreate();
        expect(fieldNamed('Label', CREATE).disabled).toBe(true);
        await enter('Monthly price', '19.90');
        await pressCreate();

        expect(sent.map((entry) => entry.kind)).toEqual(['create', 'draft', 'draft']);
        expect(sent[2]).toMatchObject({ data: { monthlyNet: '19.90' } });
        expect(document.querySelector(CREATE)).toBeNull();
    });
});

describe('the first version refused and the creating given up', () => {
    test.each([
        ['with “Cancel”', '.bcp-foot button'],
        ['with the cross', '.bcp-close'],
    ])('%s: the add-on that exists is listed and open', async (_how, button) => {
        const { sent } = await create({ refuseDraft: REFUSAL });
        await enter('Label', 'Communication');
        await pressCreate();
        document.querySelector<HTMLElement>(`${CREATE} ${button}`)?.click();
        await settle();

        expect(document.querySelector(CREATE)).toBeNull();
        const listed = [...document.querySelectorAll('.sa-bd-card__key')];
        expect(listed.map((node) => node.textContent)).toContain('COMMUNICATION');
        expect(document.querySelector('.sa-bd-empty-row')?.textContent).toContain('No version yet');
        // It has nothing on sale yet, which is not to say that it was deleted.
        const card = [...document.querySelectorAll('.sa-bd-card')].find((node) =>
            node.textContent?.includes('COMMUNICATION'),
        );
        expect(card?.querySelector('.sa-bundle-chip')?.textContent?.trim()).toBe('Draft');
        expect(sent.map((entry) => entry.kind)).toEqual(['create', 'draft']);
    });

    test('with nothing created: the list stays as it is', async () => {
        await create();
        await enter('Label', 'Communication');
        document.querySelector<HTMLElement>(`${CREATE} .bcp-foot button`)?.click();
        await settle();

        expect(document.querySelector(CREATE)).toBeNull();
        expect(document.querySelectorAll('.sa-bd-card')).toHaveLength(1);
        expect(document.querySelector('.sa-bd-grid')).toBeNull();
    });
});

describe('while it is being created, the form cannot be closed', () => {
    const closing = () => [
        ...document.querySelectorAll<HTMLButtonElement>(
            `${CREATE} .bcp-close, ${CREATE} .bcp-foot button`,
        ),
    ];

    test.each([
        ['the add-on', 'refuseCreate'],
        ['its first version', 'refuseDraft'],
    ] as const)('%s on its way: it closes by itself, on the add-on', async (_what, step) => {
        let arrive = (): void => {};
        const underWay = new Promise<void>((resolve) => {
            arrive = resolve;
        });
        const { sent } = await create({ [step]: () => underWay });
        await enter('Label', 'Communication');
        await pressCreate();

        expect(closing().map((button) => button.disabled)).toEqual([true, true, true]);
        for (const button of closing()) button.click();
        await settle();
        expect(document.querySelector(CREATE)).not.toBeNull();

        arrive();
        await settle();
        expect(document.querySelector(CREATE)).toBeNull();
        expect(document.querySelector('.sa-bd-grid')?.textContent).toContain('v1');
        expect(sent.map((entry) => entry.kind)).toEqual(['create', 'draft']);
    });

    test('refused, it can be closed again', async () => {
        await create({ refuseCreate: REFUSAL });
        await enter('Label', 'Communication');
        await pressCreate();
        expect(closing().map((button) => button.disabled)).toEqual([false, false, false]);
    });
});

test('pressing twice creates once', async () => {
    const { sent } = await create();
    await enter('Label', 'Communication');
    const button = [...document.querySelectorAll<HTMLElement>(`${CREATE} .bcp-foot button`)].at(-1);
    button?.click();
    button?.click();
    await settle();
    expect(sent.map((entry) => entry.kind)).toEqual(['create', 'draft']);
});
