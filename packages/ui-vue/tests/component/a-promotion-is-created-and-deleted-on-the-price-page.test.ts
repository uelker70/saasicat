// A promotion's life on the price page: it begins with a badge prospects can
// read, and it ends only after the operator said so in the administration's own
// dialog, once, with the reason on screen where the server refuses.

import { afterEach, describe, expect, test } from 'vitest';

import type { PromotionRow } from '@saasicat/core';
import type { UiConfirmRequest, UiConfirmResult } from '../../src/vue/ui-confirm.js';
import {
    mountPricePage,
    pressNamed,
    promotion,
    settle,
    type PricePageOptions,
} from './support/price-page.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

const TEXTS = {
    de: { tab: 'Aktionen', add: '+ Aktion anlegen', remove: 'Aktion löschen' },
    en: { tab: 'Promotions', add: '+ Create promotion', remove: 'Delete promotion' },
} as const;

/** The page on its promotions; `answer` is what the operator says to each question. */
async function openPromotions({
    locale = 'en',
    answer = async () => ({ ok: true }),
    ...options
}: Omit<PricePageOptions, 'confirm'> & { answer?: () => Promise<UiConfirmResult> } = {}) {
    const asked: UiConfirmRequest[] = [];
    const page = mountPricePage({
        ...options,
        locale,
        confirm: (request) => {
            asked.push(request);
            return answer();
        },
    });
    mounted.push(page.wrapper);
    await settle();
    pressNamed(TEXTS[locale].tab, '.sa-marketing-tabbar');
    await settle();
    return { ...page, asked, texts: TEXTS[locale] };
}

const listed = () =>
    [...document.querySelectorAll('.mc-promo-row-title')].map((row) => row.textContent);

const openRows = () =>
    [...document.querySelectorAll('.mc-promo-list .sa-accordion__trigger')]
        .filter((trigger) => trigger.getAttribute('aria-expanded') === 'true')
        .map((trigger) => trigger.querySelector('.mc-promo-row-title')?.textContent);

async function openRow(label: string): Promise<void> {
    const trigger = [
        ...document.querySelectorAll<HTMLElement>('.mc-promo-list .sa-accordion__trigger'),
    ].find((row) => row.querySelector('.mc-promo-row-title')?.textContent === label);
    if (!trigger) throw new Error(`no promotion ${label}`);
    trigger.click();
    await settle();
}

/** A promise and the function that settles it, for an answer that comes later. */
function later<T>() {
    let give: (value: T) => void = () => {};
    const promise = new Promise<T>((resolve) => {
        give = resolve;
    });
    return { promise, give };
}

const WINTER = promotion({ id: 'pr-winter', internalLabel: 'Winter' });
const SPRING = promotion({ id: 'pr-spring', internalLabel: 'Spring', validFrom: '2098-12-15' });

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('the badge a new promotion begins with', () => {
    test.each([
        ['an English operator, a German catalogue', 'en', ['de'], { de: { badge: 'Aktion' } }],
        ['a German operator, an English catalogue', 'de', ['en'], { en: { badge: 'Promotion' } }],
        [
            'a catalogue in two languages',
            'de',
            ['en', 'de'],
            { en: { badge: 'Promotion' }, de: { badge: 'Aktion' } },
        ],
        ['a language of a region', 'en', ['de-AT'], { 'de-AT': { badge: 'Aktion' } }],
        [
            'a language without words of its own here',
            'de',
            ['fr', 'de'],
            { fr: { badge: 'Promotion' }, de: { badge: 'Aktion' } },
        ],
    ] as const)(
        '%s: a word of each language, not of the operator’s',
        async (_, locale, langs, i18n) => {
            const page = await openPromotions({ locale, contentLocales: [...langs] });

            pressNamed(page.texts.add, '.mc-promo');
            await settle();

            expect(page.promotionCalls.map((call) => [call.method, call.data.i18n])).toEqual([
                ['POST', i18n],
            ]);
        },
    );

    test('stands in a language that is switched on later too', async () => {
        const page = await openPromotions({
            contentLocales: ['en', 'de'],
            activeLocales: ['en'],
        });

        pressNamed(page.texts.add, '.mc-promo');
        await settle();

        expect(page.promotionCalls[0]?.data.i18n).toMatchObject({ de: { badge: 'Aktion' } });
    });

    test('says why where the server refuses the promotion', async () => {
        const page = await openPromotions({
            refusePromotion: () => ({ status: 403, body: { message: 'Not for you' } }),
        });

        pressNamed(page.texts.add, '.mc-promo');
        await settle();

        expect(page.said).toEqual([{ kind: 'negative', message: 'Not for you' }]);
        expect(listed()).toEqual([]);
    });
});

// @requirement SC-UI-009 — A destructive action says what it will destroy, by name
describe('deleting a promotion', () => {
    test.each([
        ['de', 'Aktion „Winter“ löschen', 'Aktion löschen', 'Abbrechen'],
        ['en', 'Delete promotion “Winter”', 'Delete promotion', 'Cancel'],
    ] as const)('asks for it by name, in %s', async (locale, title, confirmLabel, cancelLabel) => {
        const page = await openPromotions({ locale, promotions: [WINTER] });
        await openRow('Winter');

        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(page.asked).toHaveLength(1);
        expect(page.asked[0]).toMatchObject({ title, confirmLabel, cancelLabel, tone: 'negative' });
    });

    test('puts no quotation marks around a name left empty', async () => {
        const page = await openPromotions({ promotions: [promotion({ internalLabel: ' ' })] });
        await openRow(' ');

        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(page.asked[0]?.title).toBe('Delete promotion');
    });

    test('declined, deletes nothing and leaves the row open', async () => {
        const page = await openPromotions({
            promotions: [WINTER, SPRING],
            answer: async () => ({ ok: false }),
        });
        await openRow('Winter');

        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(page.asked).toHaveLength(1);
        expect(page.promotionCalls).toEqual([]);
        expect(listed()).toEqual(['Winter', 'Spring']);
        expect(openRows()).toEqual(['Winter']);
    });

    test('confirmed, deletes that one and closes it', async () => {
        const page = await openPromotions({ promotions: [WINTER, SPRING] });
        await openRow('Winter');

        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(page.promotionCalls.map(({ method, id }) => `${method} ${id}`)).toEqual([
            'DELETE pr-winter',
        ]);
        expect(listed()).toEqual(['Spring']);
        expect(openRows()).toEqual([]);
        expect(page.said).toEqual([]);
    });

    test('pressed twice before the answer, asks once', async () => {
        const answered = later<UiConfirmResult>();
        const page = await openPromotions({
            promotions: [WINTER],
            answer: () => answered.promise,
        });
        await openRow('Winter');

        pressNamed(page.texts.remove, '.mc-promo-list');
        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();
        answered.give({ ok: true });
        await settle();

        expect(page.asked).toHaveLength(1);
        expect(page.promotionCalls).toHaveLength(1);
    });

    /** The page while the server deletes "Winter", and only that one takes time. */
    async function deletingWinter(promotions: PromotionRow[]) {
        const deleted = later<void>();
        const page = await openPromotions({
            promotions,
            holdPromotion: ({ id }) => (id === WINTER.id ? deleted.promise : undefined),
        });
        await openRow('Winter');
        const pressDelete = async () => {
            pressNamed(page.texts.remove, '.mc-promo-list');
            await settle();
        };
        await pressDelete();
        const finish = async () => {
            deleted.give();
            await settle();
        };
        return { ...page, pressDelete, finish };
    }

    test('pressed again while the server deletes, deletes once', async () => {
        const page = await deletingWinter([WINTER]);

        await page.pressDelete();
        await page.finish();

        expect(page.asked).toHaveLength(1);
        expect(page.promotionCalls).toHaveLength(1);
        expect(listed()).toEqual([]);
    });

    test('shows which one the server deletes, and still asks for another', async () => {
        const isWaiting = () => document.querySelector('.mc-promo-delete .q-spinner') !== null;
        const page = await deletingWinter([WINTER, SPRING]);
        expect(isWaiting()).toBe(true);

        await openRow('Spring');
        expect(isWaiting()).toBe(false);
        await page.pressDelete();

        expect(page.asked.map(({ title }) => title)).toEqual([
            'Delete promotion “Winter”',
            'Delete promotion “Spring”',
        ]);
        expect(listed()).toEqual(['Winter']);

        await page.finish();
        expect(listed()).toEqual([]);
    });

    test('is not asked for again after another tab was looked at meanwhile', async () => {
        const page = await deletingWinter([WINTER]);

        pressNamed('Preview', '.sa-marketing-tabbar');
        await settle();
        pressNamed(page.texts.tab, '.sa-marketing-tabbar');
        await settle();
        await openRow('Winter');
        await page.pressDelete();
        await page.finish();

        expect(page.asked).toHaveLength(1);
        expect(page.promotionCalls).toHaveLength(1);
        expect(page.said).toEqual([]);
        expect(listed()).toEqual([]);
    });

    test('leaves a row open that was opened while the server deleted the other', async () => {
        const page = await deletingWinter([WINTER, SPRING]);

        await openRow('Spring');
        await page.finish();

        expect(openRows()).toEqual(['Spring']);
    });

    // @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen
    test('refused, says why, keeps the row open and can be tried again', async () => {
        let refuses = true;
        const page = await openPromotions({
            locale: 'de',
            promotions: [WINTER],
            refusePromotion: () => (refuses ? { status: 404, body: {} } : undefined),
        });
        await openRow('Winter');

        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(page.said).toEqual([
            { kind: 'negative', message: 'Der angeforderte Eintrag existiert nicht mehr.' },
        ]);
        expect(openRows()).toEqual(['Winter']);

        refuses = false;
        pressNamed(page.texts.remove, '.mc-promo-list');
        await settle();

        expect(listed()).toEqual([]);
    });
});

describe('the badge the preview shows', () => {
    /** On the monthly price of `PLAN` whatever the day. */
    const running = (i18n: PromotionRow['i18n']) =>
        promotion({ appliesTo: ['PRO'], validFrom: '2020-01-01', validTo: '2098-12-31', i18n });

    async function ribbonIn(content: string, i18n: PromotionRow['i18n']) {
        const page = mountPricePage({
            contentLocales: ['en', 'de'],
            promotions: [running(i18n)],
        });
        mounted.push(page.wrapper);
        await settle();
        pressNamed(content, '.sa-marketing-locale-mgr');
        await settle();
        expect(page.wrapper.findAll('.sa-marketing-card.has-promo')).toHaveLength(1);
        return page.wrapper.findAll('.sa-marketing-promo-ribbon').map((it) => it.text());
    }

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('is the one of the language shown', async () => {
        const i18n = { en: { badge: 'Promotion' }, de: { badge: 'Aktion' } };
        expect(await ribbonIn('DE', i18n)).toEqual(['Aktion']);
    });

    test('is missing where the price page has none', async () => {
        expect(await ribbonIn('DE', { en: { badge: 'Promotion' } })).toEqual([]);
    });
});

describe('an amount of a promotion', () => {
    const AMOUNT = promotion({ type: 'amount', value: 5 });
    const INTRO = promotion({ type: 'intro', value: { price: 9.9, months: 3 } });

    test.each([
        ['de', undefined, AMOUNT, '−5 €', '€ Rabatt (netto)'],
        ['de', 'CHF', AMOUNT, '−5 CHF', 'CHF Rabatt (netto)'],
        ['en', 'CHF', AMOUNT, '−CHF 5', 'CHF off (net)'],
        ['de', 'CHF', INTRO, '9,90 CHF · 3 Mo.', 'CHF/Monat (netto)'],
        ['en', undefined, INTRO, '€9.90 · 3 mo.', '€/mo (net)'],
    ] as const)(
        'in %s with currency %s is written as the prices of the page',
        async (locale, currency, stored, chip, unit) => {
            await openPromotions({ locale, currency, promotions: [stored] });
            await openRow('Winter');

            const text = (selector: string) =>
                [...document.querySelectorAll(selector)].map((it) =>
                    it.textContent?.trim().split(/\s+/).join(' '),
                );
            expect(text('.mc-promo-typechip')).toEqual([chip]);
            expect(text('.mc-promo-valrow .mc-promo-muted')).toContain(unit);
        },
    );
});

test('the texts of a promotion keep their names once they are filled in', async () => {
    const filled = promotion({ i18n: { en: { badge: 'Sale', fineprint: 'New customers only' } } });
    await openPromotions({ promotions: [filled], contentLocales: ['en'] });
    await openRow('Winter');

    const fields = [...document.querySelectorAll<HTMLInputElement>('.mc-promo-i18n-block input')];
    expect(fields.map((field) => [field.getAttribute('aria-label'), field.value])).toEqual([
        ['Badge text · EN', 'Sale'],
        ['Fine print (below the CTA) · EN', 'New customers only'],
    ]);
});

test('an empty text says what is read there, except in the language it is read from', async () => {
    const written = promotion({
        i18n: { de: { badge: 'Aktion', fineprint: 'Nur für Neukunden' } },
    });
    await openPromotions({ promotions: [written], contentLocales: ['de', 'en'] });
    await openRow('Winter');

    const fields = [...document.querySelectorAll<HTMLInputElement>('.mc-promo-i18n-block input')];
    expect(fields.map((field) => [field.getAttribute('aria-label'), field.placeholder])).toEqual([
        ['Badge text · DE', ''],
        ['Fine print (below the CTA) · DE', ''],
        ['Badge text · EN', 'empty: the German text'],
        ['Fine print (below the CTA) · EN', 'empty: the German text'],
    ]);
});
