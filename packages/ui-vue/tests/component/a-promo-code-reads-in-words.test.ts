// What a promo code is and does, in words.
//
// The server sends `EXHAUSTED`, `PERCENT` and a statistics object; an operator
// reads "Aufgebraucht", "20 %" and "Einlösungen". A value the platform does not
// know comes from the application's own endpoint and reads as it was sent, in a
// tone that claims nothing about it.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import { ref, type Component } from 'vue';

import { promoDiscountText } from '../../src/client/promo-discount.js';
import PromoCodeDetailPage from '../../src/pages/PromoCodeDetailPage.vue';
import PromoCodesPage from '../../src/pages/PromoCodesPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import AdminStatusPill from '../../src/ui/data/AdminStatusPill.vue';
import KvBlock from '../../src/ui/data/KvBlock.vue';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../src/vue/ui-notify.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources, type ResourceStubs } from './support/stub-resources.js';

type Locale = 'de' | 'en';

const mounted: VueWrapper[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** One space of any kind, as `Intl` writes a no-break one between a number and its unit. */
const plain = (text: string) => text.split(/\s/).filter(Boolean).join(' ');

const CODE = {
    id: 'c-1',
    code: 'SPRING',
    status: 'ACTIVE',
    valueType: 'PERCENT',
    value: 20,
    maxRedemptions: null,
    redemptionsCount: 3,
    heldCount: 0,
    validUntil: null,
};

async function mountIn(
    locale: Locale,
    page: Component,
    ops: ResourceStubs[string],
    props: object = {},
): Promise<VueWrapper> {
    const wrapper = mountWithQuasar(page, {
        props,
        global: {
            provide: {
                ...provideStubResources({ promoCodes: ops }),
                // SAFETY: an injection key is a symbol; Vue types it as its own interface.
                [SUPER_ADMIN_I18N_KEY as symbol]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    return wrapper;
}

describe('the list of promo codes', () => {
    const listOf = (locale: Locale, ...codes: object[]) =>
        mountIn(locale, PromoCodesPage, {
            list: async () => codes.map((code, i) => ({ ...CODE, id: `c-${i}`, ...code })),
        });

    test.each([
        ['de', 'ACTIVE', 'Aktiv', 'positive'],
        ['de', 'PAUSED', 'Pausiert', 'warning'],
        ['de', 'EXPIRED', 'Abgelaufen', 'muted'],
        ['de', 'EXHAUSTED', 'Aufgebraucht', 'muted'],
        ['en', 'ACTIVE', 'Active', 'positive'],
        ['en', 'PAUSED', 'Paused', 'warning'],
        ['en', 'EXPIRED', 'Expired', 'muted'],
        ['en', 'EXHAUSTED', 'Used up', 'muted'],
        ['de', 'IN_REVIEW', 'IN_REVIEW', 'muted'],
        ['de', 'constructor', 'constructor', 'muted'],
    ] as const)('%s: a code that is %s reads "%s" (%s)', async (locale, status, name, tone) => {
        const wrapper = await listOf(locale, { status });

        const pill = wrapper.find('tbody').findComponent(AdminStatusPill);
        expect(pill.props()).toMatchObject({ label: name, tone });
    });

    test('writes the discount in its unit and the kind beside it', async () => {
        const wrapper = await listOf(
            'de',
            { valueType: 'PERCENT', value: 20 },
            { valueType: 'ABSOLUTE', value: '7.50' },
            { valueType: 'FREE_MONTHS', value: 2 },
        );

        const cells = wrapper
            .findAll('tbody tr')
            .map((row) => row.findAll('td').map((cell) => plain(cell.text())));
        expect(cells[0]).toEqual(expect.arrayContaining(['Prozent', '20 %']));
        expect(cells[1]).toEqual(expect.arrayContaining(['Betrag', '7,50 €']));
        expect(cells[2]).toEqual(expect.arrayContaining(['FREE_MONTHS', '2']));
    });

    test.each([
        ['de', { redemptionsCount: 1200, maxRedemptions: 5000 }, '1.200 / 5.000'],
        ['en', { redemptionsCount: 1200, maxRedemptions: 5000 }, '1,200 / 5,000'],
        ['de', { redemptionsCount: 999, maxRedemptions: 1000 }, '999 / 1.000'],
        ['de', { redemptionsCount: 0, maxRedemptions: null }, '0 / ∞'],
        ['de', { redemptionsCount: '1200', maxRedemptions: '5000' }, '1.200 / 5.000'],
        [
            'de',
            { redemptionsCount: 1200, heldCount: 1000, maxRedemptions: 5000 },
            '1.200 + 1.000 reserviert / 5.000',
        ],
    ] as const)('%s: counts the redemptions of %j as "%s"', async (locale, code, text) => {
        const wrapper = await listOf(locale, code);

        expect(wrapper.findAll('tbody td').map((cell) => plain(cell.text()))).toContain(text);
    });

    test('offers its filter by name, an application’s own status included', async () => {
        const wrapper = await mountIn(
            'de',
            PromoCodesPage,
            { list: async () => [CODE] },
            { options: { statusOptions: ['ACTIVE', 'IN_REVIEW'] } },
        );

        expect(wrapper.findComponent({ name: 'QSelect' }).props('options')).toEqual([
            { label: 'Aktiv', value: 'ACTIVE' },
            { label: 'IN_REVIEW', value: 'IN_REVIEW' },
        ]);
    });

    test('says by name what a code became', async () => {
        const said: string[] = [];
        const updates: unknown[] = [];
        const wrapper = mountWithQuasar(PromoCodesPage, {
            props: { options: { enableStatusToggle: true } },
            global: {
                provide: {
                    ...provideStubResources({
                        promoCodes: {
                            list: async () => [CODE],
                            update: async (id: string, change: unknown) => {
                                updates.push([id, change]);
                            },
                        },
                    }),
                    // SAFETY: an injection key is a symbol; Vue types it as its own interface.
                    [SUPER_ADMIN_I18N_KEY as symbol]: createSuperAdminI18n({
                        locale: ref<Locale>('de'),
                    }),
                    // SAFETY: as above.
                    [SUPER_ADMIN_NOTIFY_KEY as symbol]: (_kind: string, text: string) => {
                        said.push(text);
                    },
                },
            },
        });
        mounted.push(wrapper);
        await settle();

        await wrapper.find('button[title="Pausieren"]').trigger('click');
        await settle();

        expect(updates).toEqual([['c-1', { status: 'PAUSED' }]]);
        expect(said).toEqual(['SPRING → Pausiert']);
    });
});

describe('the page of one promo code', () => {
    const detailOf = (locale: Locale, promo: object, rest: object = {}, options: object = {}) =>
        mountIn(
            locale,
            PromoCodeDetailPage,
            {
                detail: async () => ({ promo: { ...CODE, ...promo }, redemptions: [], ...rest }),
            },
            { id: 'SPRING', options },
        );
    const factsOf = (wrapper: VueWrapper): Record<string, string> =>
        Object.fromEntries(
            wrapper
                .findAllComponents(KvBlock)
                .map((fact) => [fact.props('label'), plain(String(fact.props('value')))]),
        );
    const heroOf = (wrapper: VueWrapper) => plain(wrapper.find('.sa-page-head__sub').text());

    test('says under its name what it takes off and where it stands', async () => {
        const wrapper = await detailOf('de', { status: 'EXHAUSTED' });

        expect(heroOf(wrapper)).toContain('Prozent · 20 % · Aufgebraucht');
        expect(wrapper.findComponent(AdminStatusPill).props('tone')).toBe('muted');
    });

    test('leaves out of that line what the application does not send', async () => {
        const wrapper = await detailOf('de', { valueType: undefined, status: undefined, value: 5 });

        expect(heroOf(wrapper)).not.toContain('·');
        expect(heroOf(wrapper)).not.toContain('undefined');
    });

    test('lists every setting under the label the dialog gives it', async () => {
        const wrapper = await detailOf(
            'de',
            {
                valueType: 'ABSOLUTE',
                value: '12.50',
                durationType: 'MONTHS',
                durationValue: 3,
                validFrom: '2026-03-01T00:00:00.000Z',
                validUntil: '2026-10-31T23:59:59.999Z',
                maxRedemptions: 5000,
                appliesToPlans: ['PRO', 'GONE'],
                appliesToBilling: 'YEARLY',
                minimumPlanAmountGross: '49.00',
                firstTimeCustomersOnly: true,
                allowZeroInvoice: false,
                revenueDeductionAccount: '8736',
                campaignTag: 'Frühling',
                description: 'Messe',
                tenantRef: 'app-own-field',
            },
            {},
            { editPlans: [{ key: 'PRO', label: 'Profi' }] },
        );

        const facts = factsOf(wrapper);
        expect(Object.values(facts)).toEqual([
            'Betrag',
            '12,50 €',
            'Monate: 3',
            '01. März 2026',
            '31. Okt. 2026',
            '5.000',
            'Profi, GONE',
            'Jährlich',
            '49 €',
            'Ja',
            'Nein',
            '8736',
            'Frühling',
            'Messe',
        ]);
        expect(wrapper.text()).not.toContain('app-own-field');
        expect(wrapper.find('pre').exists()).toBe(false);
    });

    test('reads a code without campaign, note, days or limits as one that has none', async () => {
        const facts = factsOf(
            await detailOf('en', {
                durationType: 'ONCE',
                durationValue: null,
                validFrom: null,
                validUntil: null,
                maxRedemptions: null,
                appliesToPlans: [],
                appliesToBilling: null,
                minimumPlanAmountGross: null,
                firstTimeCustomersOnly: false,
                allowZeroInvoice: false,
                revenueDeductionAccount: null,
                campaignTag: null,
                description: null,
            }),
        );

        expect(Object.values(facts)).toEqual([
            'Percent',
            '20%',
            'Once',
            '—',
            '—',
            'Unlimited',
            'All plans',
            'No restriction',
            '—',
            'No',
            'No',
            '—',
            '—',
            '—',
        ]);
    });

    test('claims nothing about a setting the application does not send', async () => {
        const facts = factsOf(await detailOf('en', { maxRedemptions: undefined }));

        const { Value, ...rest } = facts;
        expect(Value).toBe('20%');
        expect(Object.values(rest).slice(1)).toEqual(Array.from({ length: 12 }, () => '—'));
    });

    test.each([
        [{ durationType: 'MONTHS', durationValue: 1 }, 'Laufzeit des Rabatts', 'Monate: 1'],
        [{ durationType: 'MONTHS', durationValue: '6' }, 'Laufzeit des Rabatts', 'Monate: 6'],
        [
            { durationType: 'BILLING_CYCLES', durationValue: 1 },
            'Laufzeit des Rabatts',
            'Abrechnungszeiträume: 1',
        ],
        [{ durationType: 'FOREVER' }, 'Laufzeit des Rabatts', 'FOREVER'],
        [{ maxRedemptions: '100' }, 'Höchstzahl der Einlösungen', '100'],
        [{ maxRedemptions: 999 }, 'Höchstzahl der Einlösungen', '999'],
        [{ maxRedemptions: 1000 }, 'Höchstzahl der Einlösungen', '1.000'],
        [{ maxRedemptions: 0 }, 'Höchstzahl der Einlösungen', '0'],
        [{ maxRedemptions: 'plenty' }, 'Höchstzahl der Einlösungen', 'plenty'],
        [{ appliesToPlans: null }, 'Gilt für diese Pläne', 'Alle Pläne'],
        [{ appliesToPlans: 'PRO' }, 'Gilt für diese Pläne', 'PRO'],
        [{ maxRedemptions: null }, 'Höchstzahl der Einlösungen', 'Unbegrenzt'],
        [
            { appliesToBilling: null },
            'Nur bei diesem Abrechnungs\u00ADrhythmus',
            'Keine Einschränkung',
        ],
        [{ appliesToBilling: 'MONTHLY' }, 'Nur bei diesem Abrechnungs\u00ADrhythmus', 'Monatlich'],
        [
            { appliesToBilling: 'QUARTERLY' },
            'Nur bei diesem Abrechnungs\u00ADrhythmus',
            'QUARTERLY',
        ],
        [{ minimumPlanAmountGross: 0 }, 'Mindestpreis des Plans (€ brutto)', '0 €'],
        [{ minimumPlanAmountGross: '' }, 'Mindestpreis des Plans (€ brutto)', '—'],
        [{ firstTimeCustomersOnly: 'staff' }, 'Nur Neukunden', 'staff'],
        [{ revenueDeductionAccount: 8736 }, 'Konto für Erlösminderungen (Buchhaltung)', '8736'],
        [{ validUntil: 'open end' }, 'Gültig bis', 'open end'],
    ])('reads %j under "%s" as "%s"', async (promo, label, text) => {
        expect(factsOf(await detailOf('de', promo))[label]).toBe(text);
    });

    test('hands the dialog a limit sent as text, so saving does not lift it', async () => {
        const wrapper = await detailOf('de', {
            maxRedemptions: '100',
            durationType: 'MONTHS',
            durationValue: '6',
        });

        expect(wrapper.findComponent({ name: 'PromoCodeEditDialog' }).props('row')).toMatchObject({
            maxRedemptions: 100,
            durationValue: 6,
        });
    });

    test('says in the dialog how often it was redeemed, as the list writes it', async () => {
        const wrapper = await detailOf('de', { redemptionsCount: 1200 });

        const dialog = wrapper.findComponent({ name: 'PromoCodeEditDialog' });
        expect(dialog.findComponent({ name: 'AdminDialog' }).props('subtitle')).toBe(
            'Code SPRING · Bisher eingelöst: 1.200',
        );
    });

    test('names each figure of its use', async () => {
        const wrapper = await detailOf(
            'de',
            {},
            {
                stats: {
                    code: 'SPRING',
                    validations: 1200,
                    redemptions: { active: 4, total: 9, reversed: 2, expired: 3 },
                    held: 0,
                    revenueDeductionGross: '240.50',
                },
            },
        );

        expect(factsOf(wrapper)).toMatchObject({
            Prüfungen: '1.200',
            Einlösungen: '9',
            'davon aktiv': '4',
            'davon zurückgenommen': '2',
            'davon beendet': '3',
            Reserviert: '0',
            'Erlösminderung brutto': '240,50',
        });
    });

    test.each([
        ['one decimal place', '240.5', '240,50'],
        ['none', '1240', '1.240,00'],
        ['a number', 240.5, '240,50'],
    ])(
        'writes a deduction with two decimal places where %s arrives',
        async (_what, sent, shown) => {
            const redemptions = { active: 1, total: 1, reversed: 0, expired: 0 };
            const stats = { validations: 1, redemptions, held: 0, revenueDeductionGross: sent };
            const wrapper = await detailOf('de', {}, { stats });

            expect(factsOf(wrapper)).toHaveProperty('Erlösminderung brutto', shown);
        },
    );

    test.each([
        ['no statistics', undefined],
        ['statistics of its own', { clicks: 12 }],
        ['a breakdown that is none', { redemptions: 9 }],
    ])('says that there are no figures where the application sends %s', async (_what, stats) => {
        const wrapper = await detailOf('de', {}, { stats });

        expect(wrapper.text()).toContain('Keine Daten vorhanden');
        expect(factsOf(wrapper)).not.toHaveProperty('Einlösungen');
    });

    test('says by name how each redemption stands', async () => {
        const redemption = (status: string) => ({
            id: status,
            tenant: { slug: `t-${status}` },
            status,
            startsAt: '2026-03-01T00:00:00.000Z',
            endsAt: null,
            redeemedAt: '2026-03-01T10:00:00.000Z',
        });
        const wrapper = await detailOf(
            'de',
            {},
            { redemptions: ['ACTIVE', 'REVERSED', 'EXPIRED', 'FROZEN'].map(redemption) },
        );

        const rows = wrapper
            .findAll('tbody tr')
            .map((row) => row.findAll('td').map((cell) => cell.text()));
        expect(rows.map((cells) => cells[1])).toEqual([
            'Aktiv',
            'Zurückgenommen',
            'Beendet',
            'FROZEN',
        ]);
        expect(rows[0].slice(2, 4)).toEqual(['01. März 2026', '∞']);
    });
});

describe('a discount as text', () => {
    const read = (valueType: unknown, value: unknown, locale: Locale = 'de') =>
        plain(
            promoDiscountText(valueType, value, {
                locale,
                intlLocale: locale === 'de' ? 'de-DE' : 'en-GB',
                currency: 'EUR',
            }),
        );

    test.each([
        ['PERCENT', 20, '20 %'],
        ['PERCENT', '12.5', '12,5 %'],
        ['PERCENT', 0, '0 %'],
        ['PERCENT', 100, '100 %'],
        ['ABSOLUTE', 15, '15 €'],
        ['ABSOLUTE', '15.00', '15 €'],
        ['ABSOLUTE', 0.5, '0,50 €'],
        ['FREE_MONTHS', 2, '2'],
        [undefined, 5, '5'],
        ['PERCENT', 'plenty', 'plenty'],
        ['PERCENT', '', '—'],
        ['ABSOLUTE', null, '—'],
        ['ABSOLUTE', undefined, '—'],
    ])('%s of %s reads %s', (valueType, value, text) => {
        expect(read(valueType, value)).toBe(text);
    });

    test('follows the language', () => {
        expect(read('PERCENT', 12.5, 'en')).toBe('12.5%');
        expect(read('ABSOLUTE', 7.5, 'en')).toBe('€7.50');
    });
});
