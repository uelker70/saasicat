import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import {
    SUPER_ADMIN_I18N_KEY,
    createSuperAdminI18n,
    type VersionOfferShape,
} from '@saasicat/ui-vue';
import type {
    BundleRetirementSwitchTerms,
    BundleVersionOfferView,
    QuotedTax,
    QuotedTaxBlockersView,
    QuotedTaxRefusal,
    QuotedTaxView,
    TaxTreatmentKind,
    VersionRetiredNoticeWithDays,
} from '@saasicat/core';

import { DEFAULT_I18N_DE, DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import { taxNoteOf } from '../../src/plan/tax-note.js';
import BundlePreviewDialog from '../../src/tenant-plan-section/BundlePreviewDialog.vue';
import BundleRetiredNotice from '../../src/tenant-plan-section/BundleRetiredNotice.vue';
import ReactivateBundleDialog from '../../src/tenant-plan-section/ReactivateBundleDialog.vue';
import VersionOfferCard from '../../src/tenant-plan-section/VersionOfferCard.vue';
import VersionRetiredCard from '../../src/tenant-plan-section/VersionRetiredCard.vue';
import { premiumPreview } from './support/add-ons-beside-a-booking.js';
import { seatsV1 } from './support/add-on-bookings.js';
import { NO_ADD_ONS, dmsEnds } from './support/add-ons-of-a-switch.js';
import { answered } from './support/server-days.js';

// A tenant confirming an amount reads once, beneath it, what tax it is charged
// at — the server's decision, never a rate the page assumed: the rate, or why
// none is charged, and the gross due now where the server names one. Where the
// server says nothing, or nothing it can stand by, the page says the amounts
// are net and no more.

const formatCurrency = (amount: number) => `${amount.toFixed(2)} €`;
const formatDate = (iso: string | Date) => String(iso).slice(0, 10);

const decided = (kind: TaxTreatmentKind, rate: number): QuotedTax => ({
    basis: 'decided',
    kind,
    rate,
});
const STANDARD_19 = decided('standard', 19);
const SMALL_BUSINESS = decided('small-business', 0);
const ADDRESS_MISSING: QuotedTax = { basis: 'undecided', missing: ['city'], refusal: null };
const INCOMPLETE: QuotedTaxRefusal = {
    code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
    message: "The subscriber's billing address is not complete yet.",
    params: { missing: ['city'] },
};

/** `INCOMPLETE` as the tenant reads it: the field by the billing details card's name, and where. */
const ADDRESS_GAPS_SAID =
    'Ihre Rechnungsadresse ist noch nicht vollständig. Bitte ergänzen Sie unter „Rechnungsdaten“: Ort.';
const TAX_REFUSED: QuotedTaxRefusal = {
    code: 'TAX_TREATMENT_NOT_SUPPORTED',
    message: 'The tax adapter tax-de does not support this case: consumer abroad',
    params: { adapter: 'tax-de', reason: 'consumer abroad' },
};
/** `TAX_REFUSED` as the tenant reads it: no adapter, only the reason and whom to ask. */
const TAX_REFUSED_SAID =
    'Für Ihren Fall können wir die Umsatzsteuer noch nicht berechnen (consumer abroad). Bitte melden Sie sich bei uns.';
/** What the page says where the server states no tax. */
const NET_ONLY = 'Alle Beträge sind Nettobeträge.';

const DE = { formatCurrency, intlLocale: 'de-DE' };
const EN = { formatCurrency, intlLocale: 'en' };

/** How often `sentence` stands in `text`: said twice, it reads as two facts. */
const timesSaid = (text: string, sentence: string) => text.split(sentence).length - 1;

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the sentence a tax is said in', () => {
    const zeroRated: TaxTreatmentKind[] = [
        'small-business',
        'reverse-charge',
        'not-taxable',
        'exempt',
    ];

    test.each([
        [STANDARD_19, 'Alle Beträge sind Nettobeträge, zuzüglich 19 % Umsatzsteuer.'],
        [decided('reduced', 7), 'Alle Beträge sind Nettobeträge, zuzüglich 7 % Umsatzsteuer.'],
        [decided('standard', 7.7), 'Alle Beträge sind Nettobeträge, zuzüglich 7,7 % Umsatzsteuer.'],
        [SMALL_BUSINESS, DEFAULT_I18N_DE.taxNoteByKind['small-business']],
        [decided('reverse-charge', 0), DEFAULT_I18N_DE.taxNoteByKind['reverse-charge']],
        [decided('not-taxable', 0), DEFAULT_I18N_DE.taxNoteByKind['not-taxable']],
        [decided('exempt', 0), DEFAULT_I18N_DE.taxNoteByKind.exempt],
        [
            { basis: 'file', rate: 19 },
            'Alle Beträge sind Nettobeträge, zuzüglich 19 % Umsatzsteuer.',
        ],
        [{ basis: 'file', rate: 0 }, 'Alle Beträge sind Nettobeträge.'],
        [ADDRESS_MISSING, DEFAULT_I18N_DE.taxNoteDetailsMissing],
        [
            { basis: 'undecided', missing: [], refusal: 'consumer abroad' },
            'Alle Beträge sind Nettobeträge.',
        ],
        [{ basis: 'undecided', missing: [], refusal: null }, 'Alle Beträge sind Nettobeträge.'],
    ] satisfies Array<[QuotedTax, string]>)('%o', (tax, sentence) => {
        expect(taxNoteOf({ tax }, DEFAULT_I18N_DE, DE).sentence).toBe(sentence);
    });

    test('a server that states no tax: the amounts are net, and nothing more', () => {
        expect(taxNoteOf({}, DEFAULT_I18N_DE, DE)).toEqual({
            sentence: 'Alle Beträge sind Nettobeträge.',
            dueGross: null,
        });
    });

    test.each(zeroRated)('%s names no rate', (kind) => {
        const { sentence } = taxNoteOf({ tax: decided(kind, 0) }, DEFAULT_I18N_DE, DE);
        expect(sentence).not.toContain('%');
        expect(sentence).not.toMatch(/\b0\b/);
    });

    test('in English, with the rate as the reader writes numbers', () => {
        expect(taxNoteOf({ tax: decided('standard', 7.7) }, DEFAULT_I18N_EN, EN).sentence).toBe(
            'All amounts are net, plus 7.7 % VAT.',
        );
        expect(taxNoteOf({ tax: SMALL_BUSINESS }, DEFAULT_I18N_EN, EN).sentence).toBe(
            'No VAT is charged (small business scheme); the amounts are final.',
        );
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('the gross due now where the server names it, and only then', () => {
        expect(taxNoteOf({ tax: STANDARD_19, dueGross: 13.69 }, DEFAULT_I18N_DE, DE).dueGross).toBe(
            'Heute fällig mit Umsatzsteuer: 13.69 €',
        );
        expect(taxNoteOf({ tax: STANDARD_19, dueGross: null }, DEFAULT_I18N_DE, DE).dueGross).toBe(
            null,
        );
        expect(taxNoteOf({ dueGross: 13.69 }, DEFAULT_I18N_DE, DE).dueGross).toBe(null);
    });
});

const mounted: Array<{ unmount(): void }> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

/** Mounting options for a reader of `locale`; dialogs are teleported, so the page is the body. */
const readerOf = (locale: 'de' | 'en' = 'de') => ({
    attachTo: document.body,
    global: {
        provide: { [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale, persist: false }) },
    },
});

/** The page once `wrapper` has rendered what it was given. */
async function page(wrapper: { unmount(): void }): Promise<HTMLElement> {
    mounted.push(wrapper);
    await flushPromises();
    return document.body;
}

const buttonNamed = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent?.trim() === label,
    );

describe('booking an add-on', () => {
    const dialog = (view: QuotedTaxView, locale: 'de' | 'en' = 'de') =>
        page(
            mount(BundlePreviewDialog, {
                props: {
                    modelValue: true,
                    preview: { ...premiumPreview(NO_ADD_ONS), ...view },
                    loading: false,
                    error: null,
                    submitting: false,
                    subscriptionStatus: 'ACTIVE',
                    formatCurrency,
                    formatDate,
                    featureLabel: (key: string) => key,
                },
                ...readerOf(locale),
            }),
        );

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('says the rate once, and the gross due today', async () => {
        const text = (await dialog({ tax: STANDARD_19, dueGross: 14.88 })).textContent ?? '';
        expect(timesSaid(text, 'zuzüglich 19 % Umsatzsteuer')).toBe(1);
        expect(text).toContain('Heute fällig mit Umsatzsteuer: 14.88 €');
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('under the small business scheme: no rate, no "0 %", no gross', async () => {
        const text = (await dialog({ tax: SMALL_BUSINESS, dueGross: null })).textContent ?? '';
        expect(timesSaid(text, DEFAULT_I18N_DE.taxNoteByKind['small-business'])).toBe(1);
        expect(text).not.toContain('0 %');
        expect(text).not.toContain('Heute fällig mit Umsatzsteuer');
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('from an older server: net, once, and no gross — in English too', async () => {
        const text = (await dialog({}, 'en')).textContent ?? '';
        expect(timesSaid(text, 'All amounts are net.')).toBe(1);
        expect(text).not.toContain('VAT');
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused by the tax adapter: says why as the billing details card does', async () => {
        const body = await page(
            mount(BundlePreviewDialog, {
                props: {
                    modelValue: true,
                    preview: {
                        ...premiumPreview(NO_ADD_ONS),
                        tax: { basis: 'undecided', missing: [], refusal: 'consumer abroad' },
                        blockers: [TAX_REFUSED],
                    },
                    loading: false,
                    error: null,
                    submitting: false,
                    subscriptionStatus: 'ACTIVE',
                    formatCurrency,
                    formatDate,
                    featureLabel: (key: string) => key,
                },
                ...readerOf(),
            }),
        );
        const text = body.textContent ?? '';
        expect(text).toContain(TAX_REFUSED_SAID);
        expect(text).not.toContain('Steueradapter');
    });
});

describe('a newer version of the plan offered', () => {
    const BOUND = {
        planVersionId: 'pv-1',
        version: 1,
        features: ['DASHBOARD'],
        quotas: {},
        monthlyNet: 49,
        yearlyNet: 490,
        validUntil: null,
        endsAt: null,
    };
    const offer = (view: QuotedTaxBlockersView) => {
        const shown: VersionOfferShape = {
            ...answered(
                {
                    plan: 'STANDARD',
                    bound: BOUND,
                    offered: { ...BOUND, planVersionId: 'pv-2', version: 2, monthlyNet: 59 },
                    class: 'more-for-more' as const,
                    changes: [],
                    takesEffectAt: '2026-10-15T09:00:00.000Z',
                    ...NO_ADD_ONS,
                },
                ['takesEffectAt'],
            ),
            ...view,
        };
        return page(
            mount(VersionOfferCard, {
                props: {
                    offer: shown,
                    busy: false,
                    formatCurrency,
                    formatDate,
                    quotaLabel: (key: string) => key,
                    featureLabel: (key: string) => key,
                    formatQuotaValue: (_key: string, value: number) => String(value),
                },
                ...readerOf(),
            }),
        );
    };
    const take = DEFAULT_I18N_DE.versionOfferTakeAction.replace('{version}', '2');

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('says the tax once, and takes it', async () => {
        const body = await offer({ tax: STANDARD_19, blockers: [], dueGross: null });
        expect(timesSaid(body.textContent ?? '', 'zuzüglich 19 % Umsatzsteuer')).toBe(1);
        expect(buttonNamed(body, take)?.disabled).toBe(false);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('with the billing address incomplete: says why, and the switch stays shut', async () => {
        const body = await offer({ tax: ADDRESS_MISSING, blockers: [INCOMPLETE], dueGross: null });
        const text = body.textContent ?? '';
        expect(text).toContain(DEFAULT_I18N_DE.taxNoteDetailsMissing);
        expect(text).toContain(ADDRESS_GAPS_SAID);
        expect(text).not.toContain('Vertragspartner');
        expect(buttonNamed(body, take)?.disabled).toBe(true);
    });
});

describe('switching before a retirement', () => {
    const SIDE = {
        planKey: 'STANDARD',
        features: ['DASHBOARD'],
        quotas: {},
        monthlyNet: 49,
        yearlyNet: 490,
        validUntil: null,
        endsAt: null,
    };
    const RETIREMENT: VersionRetiredNoticeWithDays = answered(
        {
            kind: 'version-retired' as const,
            tenantId: 't-1',
            subscriptionId: 'sub-1',
            retirementId: 'r-1',
            retired: { ...SIDE, planVersionId: 'pv-1', version: 1 },
            replacement: { ...SIDE, planVersionId: 'pv-9', version: 3, monthlyNet: 59 },
            changes: [],
            billingCycle: 'MONTHLY',
            effectiveAt: '2027-02-01T00:00:00.000Z',
            lastDayToCancel: '2027-01-31',
            addOnsEnding: [],
            addOnsOverlapping: [],
            addOnsRepriced: [],
        },
        ['effectiveAt'],
    );
    const askToSwitch = async (blockers: QuotedTaxRefusal[]) => {
        const body = await page(
            mount(VersionRetiredCard, {
                props: {
                    retirement: RETIREMENT,
                    planName: 'Standard',
                    switchTerms: {
                        priceNet: 59,
                        held: null,
                        ...NO_ADD_ONS,
                        tax: SMALL_BUSINESS,
                        blockers,
                        dueGross: null,
                    },
                    billingCycle: 'MONTHLY',
                    formatCurrency,
                    formatDate,
                    quotaLabel: (key: string) => key,
                    featureLabel: (key: string) => key,
                    formatQuotaValue: (_key: string, value: number) => String(value),
                },
                ...readerOf(),
            }),
        );
        buttonNamed(body, DEFAULT_I18N_DE.versionRetiredSwitch)!.click();
        await flushPromises();
        return body;
    };

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('the question says the tax once', async () => {
        const body = await askToSwitch([]);
        expect(
            timesSaid(body.textContent ?? '', DEFAULT_I18N_DE.taxNoteByKind['small-business']),
        ).toBe(1);
        expect(buttonNamed(body, DEFAULT_I18N_DE.versionRetiredSwitchConfirm)?.disabled).toBe(
            false,
        );
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused for the tax of the subscriber: says why, and the confirmation stays shut', async () => {
        const body = await askToSwitch([INCOMPLETE]);
        expect(body.textContent).toContain(ADDRESS_GAPS_SAID);
        expect(buttonNamed(body, DEFAULT_I18N_DE.versionRetiredSwitchConfirm)?.disabled).toBe(true);
    });
});

describe('undoing the cancellation of an add-on', () => {
    const ask = (
        reactivation: Parameters<typeof dmsEnds>[0] | null,
        view: QuotedTaxBlockersView = {},
    ) =>
        page(
            mount(ReactivateBundleDialog, {
                props: {
                    modelValue: true,
                    booking: seatsV1({
                        canceledAt: '2026-11-01T00:00:00.000Z',
                        canceledEffectiveAt: '2026-12-01T00:00:00.000Z',
                        reactivation: {
                            ...(reactivation === null ? NO_ADD_ONS : dmsEnds(reactivation)),
                            ...view,
                        },
                    }),
                    submitting: false,
                    changedMeanwhile: false,
                    formatCurrency,
                    formatDate,
                },
                ...readerOf(),
            }),
        );
    const undo = DEFAULT_I18N_DE.bundleReactivateAction;

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('from an older server: beneath the credits it names, the amounts are net, once', async () => {
        const text = (await ask(4)).textContent ?? '';
        expect(timesSaid(text, NET_ONLY)).toBe(1);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('beneath the credits it names, the rate the server states, once, and undoes it', async () => {
        const body = await ask(4, { tax: STANDARD_19, blockers: [], dueGross: null });
        const text = body.textContent ?? '';
        expect(timesSaid(text, 'zuzüglich 19 % Umsatzsteuer')).toBe(1);
        expect(text).not.toContain(NET_ONLY);
        expect(buttonNamed(body, undo)?.disabled).toBe(false);
    });

    test('where it credits nothing, it names no amount and says no tax', async () => {
        const text = (await ask(null, { tax: STANDARD_19, blockers: [], dueGross: null }))
            .textContent;
        expect(text).not.toContain('Nettobeträge');
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused for the tax of the subscriber: says why, and the confirmation stays shut', async () => {
        const body = await ask(4, { tax: ADDRESS_MISSING, blockers: [INCOMPLETE], dueGross: null });
        expect(body.textContent).toContain(ADDRESS_GAPS_SAID);
        expect(buttonNamed(body, undo)?.disabled).toBe(true);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused where it credits nothing too: the contract it renews would be', async () => {
        const body = await ask(null, {
            tax: { basis: 'undecided', missing: [], refusal: 'consumer abroad' },
            blockers: [TAX_REFUSED],
            dueGross: null,
        });
        expect(body.textContent).toContain(TAX_REFUSED_SAID);
        expect(buttonNamed(body, undo)?.disabled).toBe(true);
    });
});

/** A side of an add-on's offer or retirement: Seats, at `monthlyNet`. */
const seatsSide = (bundleVersionId: string, version: number, monthlyNet: number) => ({
    bundleVersionId,
    bundleKey: 'SEATS',
    label: 'Seats',
    version,
    features: ['SEATS'],
    quotas: { seats: 5 },
    monthlyNet,
    yearlyNet: 90,
});

describe('a newer version of an add-on offered', () => {
    const OFFER: BundleVersionOfferView = {
        subscriptionBundleId: 'sb-1',
        planKey: 'STANDARD',
        billingCycle: 'MONTHLY',
        bound: seatsSide('bv-1', 1, 9),
        offered: seatsSide('bv-2', 2, 11),
        class: 'more-for-more',
        changes: [],
        takesEffectAt: '2026-10-15T09:00:00.000Z',
    };
    const offer = (view: QuotedTaxBlockersView) =>
        page(
            mount(VersionOfferCard, {
                props: {
                    offer: { ...answered(OFFER, ['takesEffectAt']), ...view },
                    bundleLabel: 'Seats',
                    busy: false,
                    formatCurrency,
                    formatDate,
                    quotaLabel: (key: string) => key,
                    featureLabel: (key: string) => key,
                    formatQuotaValue: (_key: string, value: number) => String(value),
                },
                ...readerOf(),
            }),
        );
    const take = DEFAULT_I18N_DE.versionOfferTakeAction.replace('{version}', '2');

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('says the rate the server states once, and takes it', async () => {
        const body = await offer({ tax: decided('reduced', 7), blockers: [], dueGross: null });
        expect(timesSaid(body.textContent ?? '', 'zuzüglich 7 % Umsatzsteuer')).toBe(1);
        expect(buttonNamed(body, take)?.disabled).toBe(false);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('from an older server: net, once, and no rate', async () => {
        const text = (await offer({})).textContent ?? '';
        expect(timesSaid(text, NET_ONLY)).toBe(1);
        expect(text).not.toContain('Umsatzsteuer');
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused for the tax of the subscriber: says why, and the switch stays shut', async () => {
        const body = await offer({
            tax: { basis: 'undecided', missing: [], refusal: 'consumer abroad' },
            blockers: [TAX_REFUSED],
            dueGross: null,
        });
        expect(body.textContent).toContain(TAX_REFUSED_SAID);
        expect(buttonNamed(body, take)?.disabled).toBe(true);
    });
});

describe('switching an add-on before its retirement', () => {
    const NOTICE = answered(
        {
            kind: 'bundle-version-retired' as const,
            tenantId: 't-1',
            subscriptionId: 'sub-1',
            subscriptionBundleId: 'sb-1',
            retirementId: 'r-1',
            planKey: 'STANDARD',
            retired: seatsSide('bv-1', 1, 9),
            replacement: seatsSide('bv-2', 2, 11),
            changes: [],
            billingCycle: 'MONTHLY',
            effectiveAt: '2027-02-01T00:00:00.000Z',
            lastDayToCancel: '2027-01-31',
        },
        ['effectiveAt'],
    );
    const TERMS: BundleRetirementSwitchTerms = {
        priceNet: 11,
        held: null,
        billingCycle: 'MONTHLY',
    };
    const askToSwitch = async (view: QuotedTaxBlockersView) => {
        const body = await page(
            mount(BundleRetiredNotice, {
                props: {
                    notice: NOTICE,
                    label: 'Seats',
                    switchTerms: { ...TERMS, ...view },
                    formatCurrency,
                    formatDate,
                    quotaLabel: (key: string) => key,
                    featureLabel: (key: string) => key,
                    formatQuotaValue: (_key: string, value: number) => String(value),
                },
                ...readerOf(),
            }),
        );
        buttonNamed(body, DEFAULT_I18N_DE.versionRetiredSwitch)!.click();
        await flushPromises();
        return body;
    };
    const confirmSwitch = DEFAULT_I18N_DE.versionRetiredSwitchConfirm;

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('the question says the kind of tax once, and switches', async () => {
        const body = await askToSwitch({ tax: SMALL_BUSINESS, blockers: [], dueGross: null });
        expect(
            timesSaid(body.textContent ?? '', DEFAULT_I18N_DE.taxNoteByKind['small-business']),
        ).toBe(1);
        expect(buttonNamed(body, confirmSwitch)?.disabled).toBe(false);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('from an older server: net, once, and no rate', async () => {
        const text = (await askToSwitch({})).textContent ?? '';
        expect(timesSaid(text, NET_ONLY)).toBe(1);
        expect(text).not.toContain('Umsatzsteuer');
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('refused for the tax of the subscriber: says why, and the confirmation stays shut', async () => {
        const body = await askToSwitch({
            tax: ADDRESS_MISSING,
            blockers: [INCOMPLETE],
            dueGross: null,
        });
        expect(body.textContent).toContain(ADDRESS_GAPS_SAID);
        expect(buttonNamed(body, confirmSwitch)?.disabled).toBe(true);
    });
});
