// What the add-ons page says about an add-on is what the platform does with it:
// which plans it goes with, what the tenant would pay for twice, how many
// drafts there are, and what each control stands for.

import type { BundleVersionRow } from '@saasicat/core';
import { afterEach, describe, expect, test } from 'vitest';

import BundlesFilterBar from '../../src/internal/bundles-page/BundlesFilterBar.vue';
import {
    ADD_ON,
    addOnVersion,
    CREATE,
    fieldNamed,
    messageAt,
    mountAddOnsPage,
    openCreating,
    openTheAddOn,
    OTHER_ADD_ON,
    press,
    type CatalogueOptions,
} from './support/add-ons-page.js';
import { settle } from './support/dialog-flow.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function page(options: Partial<CatalogueOptions> = {}) {
    const opened = mountAddOnsPage({ versions: [addOnVersion()], ...options });
    mounted.push(opened.wrapper);
    await settle();
    return opened;
}

async function open(options: Partial<CatalogueOptions> = {}) {
    const opened = await page(options);
    await openTheAddOn();
    return opened;
}

const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? '';
const editor = () => textOf('.bve');

describe('the plans it goes with', () => {
    test('none chosen is said to be every plan, for that is what it is sold with', async () => {
        await open({ versions: [addOnVersion({ compatibility: {} })] });
        expect(editor()).toContain('with every plan');
        expect(editor()).toContain('If none is chosen, it can be booked with every plan.');
        expect(editor()).not.toContain('0 selected');

        press('.bv-compat-card', 'Pro');
        await settle();
        expect(editor()).toContain('1 selected');
        expect(editor()).not.toContain('with every plan ');
    });

    test('creating one says the same, below the heading of the step', async () => {
        await page({ versions: [] });
        await openCreating();
        const step = [...document.querySelectorAll(`${CREATE} .bcp-section-head`)][2];
        expect(step?.textContent).toContain('Bookable with these plans');
        expect(step?.textContent).toContain('If none is chosen');
    });
});

describe('what the plan contains already', () => {
    const PAID_TWICE = 'pay for them twice';

    test('the same quota adds up, so nothing warns', async () => {
        await open({ planOnSale: { features: [], quotas: { notes: 10 } } });

        expect(editor()).not.toContain(PAID_TWICE);
        expect(editor()).not.toContain('Overlap');
        expect(document.querySelectorAll('.bve .overlap, .bve .warn')).toHaveLength(0);
    });

    test('the same feature is paid twice: said once, at the plans, naming it', async () => {
        await open({ planOnSale: { features: ['export'], quotas: { notes: 10 } } });

        // The elements that say it themselves, not the ones around them.
        const warnings = [...document.querySelectorAll('.bve *')].filter((node) =>
            [...node.childNodes].some(
                (child) =>
                    child.nodeType === Node.TEXT_NODE && child.textContent?.includes(PAID_TWICE),
            ),
        );
        expect(warnings).toHaveLength(1);
        expect(warnings[0]?.closest('.bv-compat')).toBeTruthy();
        expect(textOf('.bv-compat-card.warn')).toContain('Export');
        expect(textOf('.bv-compat-card.warn')).not.toContain('Notes');
        expect(document.querySelectorAll('.bd-feature-pill.overlap')).toHaveLength(1);
        expect(document.querySelectorAll('.bd-quota-row.overlap')).toHaveLength(0);
    });

    test('a plan that is not chosen warns about nothing', async () => {
        await open({
            versions: [addOnVersion({ compatibility: { planIds: ['MAX'] } })],
            planOnSale: { features: ['export'], quotas: {} },
        });
        expect(editor()).not.toContain(PAID_TWICE);
    });

    test('while one is created: a feature warns beside the button, a quota does not', async () => {
        await page({ versions: [], planOnSale: { features: ['export'], quotas: { notes: 10 } } });
        await openCreating();
        press(`${CREATE} .bv-compat-card`, 'Pro');
        document.querySelector<HTMLElement>(`${CREATE} .bd-quota-toggle`)?.click();
        await settle();
        expect(textOf(`${CREATE} .bcp-foot`)).not.toContain('Overlap');

        press(`${CREATE} .bd-feature-pill`, 'Export');
        await settle();
        expect(textOf(`${CREATE} .bcp-foot`)).toContain('Overlap with 1 plan');
    });
});

describe('how many versions are drafts and scheduled', () => {
    const onSale = (over: Partial<BundleVersionRow> = {}) =>
        addOnVersion({
            publishedAt: '2025-01-01T00:00:00.000Z',
            validFrom: '2025-01-01T00:00:00.000Z',
            ...over,
        });
    const NOTES = { ...ADD_ON, id: 'b-7', bundleKey: 'NOTES', label: 'Notes' };
    const catalogue = {
        addOns: [ADD_ON, OTHER_ADD_ON, NOTES],
        versions: [
            onSale(),
            addOnVersion({ id: 'v-2', version: 2 }),
            addOnVersion({ id: 'v-9', bundleId: OTHER_ADD_ON.id }),
            onSale({ id: 'v-7', bundleId: NOTES.id }),
            addOnVersion({
                id: 'v-8',
                version: 2,
                bundleId: NOTES.id,
                publishedAt: '2025-06-01T00:00:00.000Z',
            }),
        ],
    };
    const tile = (label: string) =>
        [...document.querySelectorAll('.sa-kpi')].find((node) => node.textContent?.includes(label))
            ?.textContent ?? '';
    const listed = () =>
        [...document.querySelectorAll('.sa-bd-card__name')].map((node) => node.textContent);

    /** Chooses the state labelled `words`; the menu itself needs a layout to scroll in. */
    async function filterBy({ wrapper }: Awaited<ReturnType<typeof page>>, words: string) {
        const filter = wrapper.findComponent(BundlesFilterBar);
        const option = filter.props('statusFilterOptions').find(({ label }) => label === words);
        filter.findComponent({ name: 'QSelect' }).vm.$emit('update:modelValue', option?.value);
        await settle();
    }

    test('the tiles name what they count', async () => {
        await page(catalogue);
        expect(tile('Open drafts')).toContain('2');
        expect(tile('Open drafts')).toContain('not published yet');
        expect(tile('Scheduled versions')).toContain('1');
        expect(tile('Add-ons total')).toContain('2 on sale · 1 with a scheduled version');
    });

    test.each([
        ['Drafts', ['Extra', 'Archive']],
        ['With scheduled version', ['Notes']],
        ['On sale', ['Extra', 'Notes']],
    ])('the filter “%s” finds each of them, on sale beside it or not', async (filter, found) => {
        await filterBy(await page(catalogue), filter);
        expect(listed()).toEqual(found);
    });
});

// @requirement SC-A11Y-006 — Information is never carried by colour alone
describe('what a control says to somebody who does not see it', () => {
    const pressed = (selector: string) =>
        [...document.querySelectorAll(selector)].map((node) => node.getAttribute('aria-pressed'));

    test('a feature, a plan and a quota say whether they are chosen', async () => {
        await open();
        expect(pressed('.bd-feature-pill')).toEqual(['true', 'false']);
        expect(pressed('.bv-compat-card')).toEqual(['true', 'false']);
        expect(pressed('.bd-quota-toggle')).toEqual(['true']);

        document.querySelector<HTMLElement>('.bd-quota-toggle')?.click();
        await settle();
        expect(pressed('.bd-quota-toggle')).toEqual(['false']);
    });

    // @requirement SC-A11Y-007 — An icon that carries meaning has a name that can be announced
    test('the button of a quota is called what the quota is, chosen or not', async () => {
        await open();
        const name = () => document.querySelector('.bd-quota-toggle')?.getAttribute('aria-label');
        expect(name()).toBe('Notes a month');
        document.querySelector<HTMLElement>('.bd-quota-toggle')?.click();
        await settle();
        expect(name()).toBe('Notes a month');
    });

    test('a plan keeps its name when it warns, and the warning describes it', async () => {
        await open({ planOnSale: { features: ['export'], quotas: {} } });
        const card = document.querySelector('.bv-compat-card.warn');
        const said = (attribute: string) =>
            (card?.getAttribute(attribute) ?? '')
                .split(' ')
                .map((id) => document.getElementById(id)?.textContent?.trim())
                .join(' ');
        expect(said('aria-labelledby')).toBe('Pro');
        expect(said('aria-describedby')).toContain('Export');
    });

    test('the version that is open is the current one', async () => {
        await open({
            versions: [
                addOnVersion({
                    publishedAt: '2025-01-01T00:00:00.000Z',
                    validFrom: '2025-01-01T00:00:00.000Z',
                }),
                addOnVersion({ id: 'v-2', version: 2 }),
            ],
        });
        const current = () =>
            [...document.querySelectorAll('.bv-vtab[aria-current="true"]')].map(
                (node) => node.querySelector('.bv-vtab-name')?.textContent,
            );
        expect(current()).toEqual(['v2']);
        press('.bv-vtab', 'v1');
        await settle();
        expect(current()).toEqual(['v1']);
    });
});

// @requirement SC-MKT-038 — An add-on's name and description on a pricing page are in the reader's language first
describe('that the description is public', () => {
    for (const [locale, description, publicly, where, turnedOff] of [
        ['en', 'Description', 'Offer publicly', 'pricing page', 'off in the version'],
        ['de', 'Beschreibung', 'Öffentlich anbieten', 'Preisseite', 'in der Version aus'],
    ] as const) {
        test(`is said below its field, naming the switch as the version does (${locale})`, async () => {
            await open({ locale });
            const hint = messageAt(description, '.sa-bundles__form');
            expect(hint).toContain(where);
            expect(hint).toContain(publicly);
            expect(editor()).toContain(publicly);
        });

        test(`is said where an add-on is created, and where that is turned off (${locale})`, async () => {
            await page({ versions: [], locale });
            await openCreating();
            const hint = messageAt(description, CREATE);
            expect(hint).toContain(where);
            expect(hint).toContain(publicly);
            expect(hint).toContain(turnedOff);
        });
    }
});

describe('the hints below the fields', () => {
    test('a draft says what publishing needs, and what no last day means', async () => {
        await open();
        expect(messageAt('Change note')).toBe('Needed to publish');
        expect(messageAt('Valid until')).toContain('Empty');
    });

    test('a scheduled version needs nothing to be published, but can still end', async () => {
        await open({ versions: [addOnVersion({ publishedAt: '2025-06-01T00:00:00.000Z' })] });
        expect(messageAt('Change note')).toBe('');
        expect(messageAt('Valid until')).toContain('Empty');
    });

    test('a version on sale says neither', async () => {
        await open({
            versions: [
                addOnVersion({
                    publishedAt: '2025-01-01T00:00:00.000Z',
                    validFrom: '2025-01-01T00:00:00.000Z',
                }),
            ],
        });
        expect(messageAt('Change note')).toBe('');
        expect(messageAt('Valid until')).toBe('');
    });
});

test('two add-ons opened in quick succession: each shows its own version later', async () => {
    let arrive = (): void => {};
    const underWay = new Promise<void>((resolve) => {
        arrive = resolve;
    });
    // The page has read every version once before a row is opened.
    let isOpening = false;
    await page({
        addOns: [ADD_ON, OTHER_ADD_ON],
        versions: [
            addOnVersion({ monthlyNet: '9.90' }),
            addOnVersion({ id: 'v-9', bundleId: OTHER_ADD_ON.id, monthlyNet: '4.50' }),
        ],
        refuseList: (bundleId) => (isOpening && bundleId === ADD_ON.id ? underWay : undefined),
    });
    isOpening = true;
    await openTheAddOn(ADD_ON);
    await openTheAddOn(OTHER_ADD_ON);
    arrive();
    await settle();
    expect(fieldNamed('Monthly price').value).toBe('4.50');

    await openTheAddOn(ADD_ON);
    expect(editor()).not.toBe('');
    expect(fieldNamed('Monthly price').value).toBe('9.90');
});
