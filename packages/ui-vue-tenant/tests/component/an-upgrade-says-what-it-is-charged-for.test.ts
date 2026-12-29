import { afterEach, describe, expect, test } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';

import PlanChangeWizard from '../../src/PlanChangeWizard.vue';
import { defaultTenantPlanSectionI18n, planChangeWizardI18n } from '../../src/default-i18n';
import { DEFAULT_SA_LOCALE } from '@saasicat/ui-vue';
import type { BillingCycleStr, CatalogPlan, PlanChangePreviewShape } from '@saasicat/ui-vue';
import { addOnCredits } from '../../src/plan/add-on-credits';
import { dayAsInstant } from '../../src/day-as-instant.js';
import type { MessagePart } from '../../src/message-parts';
import { SAID, addOnsSaidIn, endedAtRetirement } from './support/add-ons-of-a-switch.js';
import {
    DEFERRED_UPGRADE,
    IMMEDIATE_UPGRADE,
    addOnEnding,
    endsWithChange,
    openForDecember,
} from './support/plan-change-previews.js';

// An immediate upgrade is charged one of two ways, and the preview has to say
// which. In the same rhythm it is the difference for what is left of the
// period; into a longer rhythm it is the new period's full price, less the
// unused rest of the old one. A page that showed the second as "additional
// amount until the end of the period" would name a figure for a period it is
// not charged for.

const PLANS: CatalogPlan[] = [
    {
        id: 'pl-1',
        key: 'BASIC',
        name: 'Basic',
        monthlyNet: 49,
        yearlyNet: 490,
        quotas: {},
        features: [],
    },
    {
        id: 'pl-2',
        key: 'PRO',
        name: 'Pro',
        monthlyNet: 99,
        yearlyNet: 990,
        quotas: {},
        features: [],
    },
] as unknown as CatalogPlan[];

function previewWith(proration: Record<string, unknown>): PlanChangePreviewShape {
    return {
        changeType: 'UPGRADE',
        planDirection: 'UP',
        cycleDirection: proration.basis === 'newPeriod' ? 'LONGER' : 'SAME',
        isImmediate: true,
        effectiveAt: null,
        proration: {
            daysRemainingInPeriod: 15,
            daysInPeriod: 30,
            periodStart: '2026-06-01T00:00:00.000Z',
            periodEnd: '2026-07-01T00:00:00.000Z',
            currentPriceNet: 49,
            ...proration,
        },
        limitsCheck: {},
        featuresGained: [],
        featuresLost: [],
        blockers: [],
        warnings: [],
        target: { plan: { monthlyNet: 99, yearlyNet: 990 } },
        projectedTrialEndsAt: null,
    } as unknown as PlanChangePreviewShape;
}

const i18n = planChangeWizardI18n(defaultTenantPlanSectionI18n(DEFAULT_SA_LOCALE));
const mounted: VueWrapper[] = [];

async function previewStep(preview: PlanChangePreviewShape): Promise<HTMLElement> {
    const wrapper = mount(PlanChangeWizard, {
        attachTo: document.body,
        props: {
            modelValue: true,
            plans: PLANS,
            currentPlanId: 'pl-1',
            currentPlanName: 'Basic',
            currentCycle: 'MONTHLY' as BillingCycleStr,
            catalogQuotaKeys: [],
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string) => iso.slice(0, 10),
            quotaLabel: (key: string) => key,
            featureLabel: (key: string) => key,
            previewPlanChange: () => Promise.resolve(preview),
            changePlan: () => Promise.resolve(),
            i18n,
        },
    });
    mounted.push(wrapper as VueWrapper);
    await nextTick();
    wrapper.findComponent({ name: 'PlanGrid' }).vm.$emit('update:modelValue', 'pl-2');
    await nextTick();
    const panel = document.body.querySelector<HTMLElement>('.sp-dialog__panel')!;
    [...panel.querySelectorAll('button')].find((b) => b.textContent?.trim() === i18n.next)!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
    return panel.querySelector<HTMLElement>('.sp-wizard__proration')!;
}

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
    document.body.style.overflow = '';
});

describe('the preview names what an upgrade is charged for', () => {
    // @requirement SC-CHG-021 — An immediate upgrade into a longer rhythm starts today, less the unused rest
    test('into a longer rhythm: the new period in full, and the rest it is reduced by', async () => {
        const block = await previewStep(
            previewWith({
                basis: 'newPeriod',
                targetPriceNet: 990,
                remainderNet: 24.5,
                prorataDeltaNet: 965.5,
                rawDeltaNet: 965.5,
                isFree: false,
            }),
        );

        const text = block.textContent ?? '';
        expect(text).toContain(i18n.newPeriodLine);
        expect(text).toContain('€ 990.00');
        expect(text).toContain(i18n.remainderLine);
        expect(text).toContain('€ 24.50');
        expect(text).not.toContain(i18n.prorationLine);
    });

    // @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
    test('in the same rhythm: the difference for what is left of the period', async () => {
        const block = await previewStep(
            previewWith({
                basis: 'difference',
                targetPriceNet: 99,
                remainderNet: 0,
                prorataDeltaNet: 25,
                rawDeltaNet: 25,
                isFree: false,
            }),
        );

        const text = block.textContent ?? '';
        expect(text).toContain(i18n.prorationLine);
        expect(text).toContain('€ 25.00');
        expect(text).not.toContain(i18n.newPeriodLine);
    });
});

// An add-on the new plan includes ends with the change, and what was paid for
// the rest of its period is set against the change. The reader is told which
// add-on ends, what it is credited, and what is left to pay or goes to their
// account — before the click, in the amounts the server worked out.

const de = planChangeWizardI18n(defaultTenantPlanSectionI18n('de'));
const MONTHLY: BillingCycleStr = 'MONTHLY';

/** The wizards these tests opened, each closed by the function that opened it. */
const opened: Array<() => void> = [];

function closeOpened(): void {
    for (const unmount of opened.splice(0)) unmount();
    document.body.innerHTML = '';
}

afterEach(closeOpened);

interface Opened {
    panel: HTMLElement;
    toConfirmation: () => Promise<HTMLElement>;
}

async function atThePreview(
    preview: PlanChangePreviewShape,
    options: {
        status?: string;
        locale?: 'de';
        previewPlanChange?: () => Promise<PlanChangePreviewShape>;
        changePlan?: (...args: unknown[]) => Promise<void>;
    } = {},
): Promise<Opened> {
    const german = options.locale === 'de';
    const strings = german ? de : i18n;
    const wrapper = mount(PlanChangeWizard, {
        attachTo: document.body,
        props: {
            modelValue: true,
            plans: PLANS,
            currentPlanId: 'pl-1',
            currentPlanName: 'Standard',
            currentCycle: MONTHLY,
            currentStatus: options.status ?? 'ACTIVE',
            catalogQuotaKeys: [],
            formatCurrency: german
                ? (n: number) => `${n.toFixed(2).replace('.', ',')} €`
                : (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string) => iso.slice(0, 10),
            quotaLabel: (key: string) => key,
            featureLabel: (key: string) => key,
            previewPlanChange: options.previewPlanChange ?? (() => Promise.resolve(preview)),
            changePlan: options.changePlan ?? (() => Promise.resolve()),
            i18n: strings,
        },
    });
    opened.push(() => wrapper.unmount());
    await nextTick();
    wrapper.findComponent({ name: 'PlanGrid' }).vm.$emit('update:modelValue', 'pl-2');
    await nextTick();
    const panel = document.body.querySelector<HTMLElement>('.sp-dialog__panel')!;
    const next = () =>
        [...panel.querySelectorAll('button')].find((b) => b.textContent?.trim() === strings.next)!;
    next().click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
    return {
        panel,
        toConfirmation: async () => {
            next().click();
            await nextTick();
            return panel.querySelector<HTMLElement>('.sp-wizard__price-summary')!;
        },
    };
}

/** Lets a promise the wizard awaits settle, and the wizard render what it brought. */
async function settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
}

/** How often `sentence` stands in `text`: a fact said twice is read as two facts. */
function timesSaid(text: string, sentence: string): number {
    return text.split(sentence).length - 1;
}

const A_ENDS =
    'DMS is included in Business. Your add-on ends with this change, and we credit you € 7.50 for the time after that.';

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
describe('a change says which add-ons it ends and what it credits for them', () => {
    test('one add-on (Example A): what it is credited, and what is left to pay today', async () => {
        const { panel, toConfirmation } = await atThePreview({
            ...IMMEDIATE_UPGRADE,
            addOnsEnding: [addOnEnding('DMS', 7.5)],
            creditCurrency: 'EUR',
            dueNet: 17.5,
            warnings: [endsWithChange('DMS', '7.50')],
        });

        const text = panel.textContent ?? '';
        expect(timesSaid(text, A_ENDS)).toBe(1);
        expect(text).not.toContain('7.50 EUR');
        const total = panel.querySelector('.sp-addon-credits__total')?.textContent ?? '';
        expect(total).toContain(i18n.addOnDueAfterCredit);
        expect(total).toContain('€ 17.50');

        const summary = await toConfirmation();
        expect(summary.textContent).toContain(A_ENDS);
        expect(summary.querySelector('.sp-addon-credits__total')?.textContent).toContain('€ 17.50');
    });

    // @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
    test('an add-on that ended on the date of a retirement nobody made: since when, once', async () => {
        const { panel, toConfirmation } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                addOnsEnding: [endedAtRetirement(7.74)],
                creditCurrency: 'EUR',
                dueNet: 10.45,
                warnings: [
                    {
                        code: 'ADD_ON_ENDED_AT_RETIREMENT',
                        message: 'DMS ended on 16 December.',
                        params: {
                            bundleName: 'DMS',
                            coveredBy: 'Standard Plus',
                            date: '2026-12-16',
                            creditNet: '7.74',
                            currency: 'EUR',
                        },
                        dayParams: ['date'],
                    },
                ],
            },
            { locale: 'de' },
        );

        const sentence = SAID.dmsEndedAtRetirement.replace('€ 7.74', '7,74 €');
        expect(addOnsSaidIn(panel).lines).toEqual([sentence]);
        expect(timesSaid(panel.textContent ?? '', 'DMS sollte ab dem')).toBe(1);
        expect((await toConfirmation()).textContent).toContain(sentence);
    });

    test('two add-ons (Example B): one sentence each, one amount left to pay', async () => {
        const { panel } = await atThePreview({
            ...IMMEDIATE_UPGRADE,
            addOnsEnding: [addOnEnding('DMS', 7.5), addOnEnding('Calendar', 5)],
            creditCurrency: 'EUR',
            dueNet: 12.5,
            warnings: [endsWithChange('DMS', '7.50'), endsWithChange('Calendar', '5.00')],
        });

        const lines = [...panel.querySelectorAll('.sp-addon-credits li')].map((li) =>
            li.textContent?.trim(),
        );
        expect(lines).toEqual([
            A_ENDS,
            'Calendar is included in Business. Your add-on ends with this change, and we credit you € 5.00 for the time after that.',
        ]);
        expect(panel.querySelector('.sp-addon-credits__total')?.textContent).toContain('€ 12.50');
    });

    test('a credit above what the change costs (Example C): nothing to pay, the rest to the account', async () => {
        const { panel } = await atThePreview({
            ...IMMEDIATE_UPGRADE,
            proration: IMMEDIATE_UPGRADE.proration && {
                ...IMMEDIATE_UPGRADE.proration,
                prorataDeltaNet: 3,
            },
            addOnsEnding: [addOnEnding('DMS', 7.5)],
            creditCurrency: 'EUR',
            dueNet: 0,
            creditToAccountNet: 4.5,
        });

        const total = panel.querySelector('.sp-addon-credits__total')?.textContent ?? '';
        expect(total.trim()).toBe(
            'After the credit you pay nothing today; € 4.50 is credited to your account.',
        );
        expect(panel.textContent).not.toContain(i18n.addOnDueAfterCredit);
    });

    test('in a trial (Example I): the add-on ends, nothing is credited and no sum is shown', async () => {
        const { panel } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                proration: null,
                addOnsEnding: [addOnEnding('DMS', 0)],
                dueNet: 0,
                warnings: [
                    {
                        code: 'ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT',
                        message:
                            'DMS is included in Business, so your add-on ends with this change.',
                        params: { bundleName: 'DMS', coveredBy: 'Business' },
                    },
                ],
            },
            { status: 'TRIAL' },
        );

        const text = panel.textContent ?? '';
        expect(
            timesSaid(text, 'DMS is included in Business, so your add-on ends with this change.'),
        ).toBe(1);
        expect(panel.querySelector('.sp-addon-credits__total')).toBeNull();
    });

    test('cancelled for later in a store that cannot end it sooner (Example P): its last day, paid twice', async () => {
        const { panel } = await atThePreview({
            ...IMMEDIATE_UPGRADE,
            addOnsOverlapping: [
                {
                    subscriptionBundleId: 'booking-DMS',
                    bundleName: 'DMS',
                    coveredBy: 'Business',
                    lastDay: '2026-11-30',
                },
            ],
            warnings: [
                {
                    code: 'ADD_ON_OVERLAPS_UNTIL',
                    message:
                        'DMS is cancelled and runs until 2026-11-30; until then you pay for its features twice, once in Business.',
                    params: { bundleName: 'DMS', coveredBy: 'Business', lastDay: '2026-11-30' },
                    dayParams: ['lastDay'],
                },
            ],
        });

        const sentence =
            'DMS is cancelled and runs until 2026-11-30; until then you pay for its features twice, once in Business.';
        expect(timesSaid(panel.textContent ?? '', sentence)).toBe(1);
        expect(panel.querySelector('.sp-addon-credits li')?.textContent?.trim()).toBe(sentence);
        expect(panel.querySelector('.sp-addon-credits__total')).toBeNull();
    });

    test('an add-on kept for its quota is a hint among the others, in the reader’s language', async () => {
        const { panel } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                warnings: [
                    {
                        code: 'ADD_ON_FEATURES_IN_PLAN',
                        message:
                            'Business already includes every feature of DMS plus. DMS plus carries on for the quota it adds.',
                        params: { bundleName: 'DMS plus', coveredBy: 'Business' },
                    },
                ],
            },
            { locale: 'de' },
        );

        expect(panel.querySelector('.sp-wizard__warnings')?.textContent?.trim()).toBe(
            'Business enthält bereits alle Funktionen von DMS plus. DMS plus läuft wegen seines Kontingents weiter.',
        );
        expect(panel.querySelector('.sp-addon-credits')).toBeNull();
    });

    test('in German, in the formal address, with the amount as the application writes it', async () => {
        const { panel } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                addOnsEnding: [addOnEnding('DMS', 7.5)],
                creditCurrency: 'EUR',
                dueNet: 17.5,
            },
            { locale: 'de' },
        );

        expect(panel.querySelector('.sp-addon-credits li')?.textContent?.trim()).toBe(
            'DMS ist in Business enthalten. Ihr Zusatzpaket endet mit diesem Wechsel, und für die Zeit danach rechnen wir Ihnen 7,50 € an.',
        );
        const total = panel.querySelector('.sp-addon-credits__total')?.textContent ?? '';
        expect(total).toContain('Nach der Anrechnung heute zu zahlen');
        expect(total).toContain('17,50 €');
    });

    test('where nothing ends, the preview and the price overview are as they were', async () => {
        // A server that predates the add-on fields answers without them.
        const older: PlanChangePreviewShape = { ...IMMEDIATE_UPGRADE };
        delete older.addOnsEnding;
        delete older.addOnsOverlapping;
        delete older.creditCurrency;
        delete older.dueNet;
        delete older.creditToAccountNet;
        for (const preview of [IMMEDIATE_UPGRADE, older]) {
            const { panel, toConfirmation } = await atThePreview(preview);
            expect(panel.querySelector('.sp-addon-credits')).toBeNull();
            const summary = await toConfirmation();
            expect(summary.querySelector('.sp-addon-credits')).toBeNull();
            expect(summary.querySelector('.sp-wizard__price-row')?.textContent).toContain(
                '€ 25.00',
            );
            closeOpened();
        }
    });
});

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the confirmation says once what tax the change is charged at', () => {
    test('the rate, and the gross due today, beneath the amounts', async () => {
        const { toConfirmation } = await atThePreview({
            ...IMMEDIATE_UPGRADE,
            tax: { basis: 'decided', kind: 'standard', rate: 19 },
            dueGross: 29.75,
        });

        const text = (await toConfirmation()).textContent ?? '';
        expect(timesSaid(text, 'All amounts are net, plus 19 % VAT.')).toBe(1);
        expect(text).toContain('Due today including VAT: € 29.75');
    });

    test('in German, a reverse charge: who owes the tax, and no gross', async () => {
        const { toConfirmation } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                tax: { basis: 'decided', kind: 'reverse-charge', rate: 0 },
                dueGross: null,
            },
            { locale: 'de' },
        );

        const text = (await toConfirmation()).textContent ?? '';
        expect(timesSaid(text, de.taxNoteByKind['reverse-charge'])).toBe(1);
        expect(text).not.toContain('0 %');
        expect(text).not.toContain('Heute fällig mit Umsatzsteuer');
    });

    test('from a server that states no tax: the amounts are net, and nothing more', async () => {
        const { toConfirmation } = await atThePreview(IMMEDIATE_UPGRADE);

        const text = (await toConfirmation()).textContent ?? '';
        expect(timesSaid(text, 'All amounts are net.')).toBe(1);
        expect(text).not.toContain('VAT');
    });
});

describe('a change refused because the subscription moved meanwhile', () => {
    // An add-on the preview said would end was cancelled, or ended, between the
    // preview and the click. The server changes nothing and answers
    // `SUBSCRIPTION_CHANGED`; the wizard asks again, so what the reader confirms
    // next is what the change does now.
    test('says nothing was changed and shows the preview as it stands now', async () => {
        const before: PlanChangePreviewShape = {
            ...IMMEDIATE_UPGRADE,
            addOnsEnding: [addOnEnding('DMS', 7.5)],
            creditCurrency: 'EUR',
            dueNet: 17.5,
        };
        let asked = 0;
        const refusal = Object.assign(new Error('409'), {
            body: {
                code: 'SUBSCRIPTION_CHANGED',
                message:
                    'This subscription changed while the request was being decided. Reload it.',
            },
        });
        const { panel, toConfirmation } = await atThePreview(before, {
            previewPlanChange: () => Promise.resolve(asked++ === 0 ? before : IMMEDIATE_UPGRADE),
            changePlan: () => Promise.reject(refusal),
        });
        await toConfirmation();
        expect(panel.querySelector('.sp-addon-credits')).not.toBeNull();

        [...panel.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === i18n.confirmAction)!
            .click();
        await settled();
        await settled();

        expect(asked).toBe(2);
        const error = panel.querySelector('.sp-wizard__error--spaced');
        expect(error?.textContent?.trim()).toBe(i18n.subscriptionChanged);
        expect(panel.querySelector('.sp-addon-credits')).toBeNull();
        expect(panel.querySelector('.sp-wizard__price-row')?.textContent).toContain('€ 25.00');
    });
});

// @requirement SC-CHG-054 — An add-on a change or an activation includes ends with it, its rest credited
describe('what the add-on lines read, from the amounts the server named', () => {
    const strings = i18n;
    const formats = {
        formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        formatDate: (iso: string) => iso.slice(0, 10),
    };
    const textOf = (parts: readonly MessagePart[]) => parts.map((part) => part.text).join('');

    test('a credit exactly as large as the change (Example D): 0.00 to pay, nothing to the account', () => {
        const { total } = addOnCredits(
            {
                addOnsEnding: [addOnEnding('DMS', 7.5)],
                creditCurrency: 'EUR',
                dueNet: 0,
                creditToAccountNet: 0,
            },
            strings,
            formats,
        );
        expect(total).toEqual({ kind: 'due', label: i18n.addOnDueAfterCredit, amount: '€ 0.00' });
    });

    test('one add-on with a credit and one without: each line says its own', () => {
        const { lines } = addOnCredits(
            {
                addOnsEnding: [addOnEnding('DMS', 7.5), addOnEnding('Calendar', 0)],
                creditCurrency: 'EUR',
                dueNet: 17.5,
                creditToAccountNet: 0,
            },
            strings,
            formats,
        );
        expect(lines.map((line) => textOf(line.parts))).toEqual([
            A_ENDS,
            'Calendar is included in Business, so your add-on ends with this change.',
        ]);
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('the last day reaches the application’s formatter as the day the server named', () => {
        const { lines } = addOnCredits(
            {
                addOnsOverlapping: [
                    {
                        subscriptionBundleId: 'booking-DMS',
                        bundleName: 'DMS',
                        coveredBy: 'Business',
                        lastDay: '2026-11-30',
                    },
                ],
            },
            strings,
            {
                ...formats,
                formatDate: (iso: string) =>
                    iso === dayAsInstant('2026-11-30') ? '30 November 2026' : `not the day: ${iso}`,
            },
        );
        expect(lines.map((line) => textOf(line.parts))).toEqual([
            'DMS is cancelled and runs until 30 November 2026; until then you pay for its features twice, once in Business.',
        ]);
    });

    test('the amount and the last day are what the reader’s eye lands on', () => {
        const { lines } = addOnCredits(
            {
                addOnsEnding: [addOnEnding('DMS', 7.5)],
                addOnsOverlapping: [
                    {
                        subscriptionBundleId: 'booking-Calendar',
                        bundleName: 'Calendar',
                        coveredBy: 'Business',
                        lastDay: '2026-11-30',
                    },
                ],
                creditCurrency: 'EUR',
                dueNet: 17.5,
                creditToAccountNet: 0,
            },
            strings,
            formats,
        );
        expect(lines.map((line) => line.parts.filter((p) => p.strong).map((p) => p.text))).toEqual([
            ['€ 7.50'],
            ['2026-11-30'],
        ]);
    });
});

// A change scheduled for later ends, on its day, each add-on the plan it moves
// to will include. Nothing of them is credited — from that day nothing is paid
// for them — so the reader is told which add-on ends and on which day, once,
// and no amount. A change made now still says what it credits.

/** Pro, monthly, from 1 January 2027: the yearly Standard subscriber's deferred upgrade. */
const SCHEDULED: PlanChangePreviewShape = {
    ...DEFERRED_UPGRADE,
    addOnsEnding: [],
    addOnsOverlapping: [],
    creditCurrency: null,
    dueNet: 0,
    creditToAccountNet: 0,
};

/** `bundleName`, which Pro will include, ends as the change takes effect: nothing to credit. */
const endsAtTheChange = (bundleName: string) => ({
    ...addOnEnding(bundleName, 0),
    coveredBy: 'Pro',
    endsAt: '2027-01-01T00:00:00.000Z',
});

const DMS_ENDS_AT_THE_CHANGE: PlanChangePreviewShape = {
    ...SCHEDULED,
    addOnsEnding: [endsAtTheChange('DMS')],
    warnings: [
        {
            code: 'ADD_ON_ENDS_AT_SCHEDULED_CHANGE',
            message:
                'Pro includes every feature of DMS, so DMS is cancelled for 2027-01-01, when the change takes effect.',
            params: { bundleName: 'DMS', coveredBy: 'Pro', date: '2027-01-01' },
            dayParams: ['date'],
        },
    ],
};

const DMS_ENDS_ON_THE_DAY =
    'DMS is included in Pro, so your add-on ends on 2027-01-01, when the change takes effect.';

/** Ticks the deferral the confirmation asks for, and confirms. */
async function confirmed(panel: HTMLElement): Promise<void> {
    panel.querySelector<HTMLInputElement>('.sp-wizard__deferred-ack input')!.click();
    await nextTick();
    [...panel.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === i18n.confirmAction)!
        .click();
    await settled();
    await settled();
}

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('a change scheduled for later says which add-ons end on its day', () => {
    test('an add-on the plan will include: one sentence with the day, said once, and no amount', async () => {
        const { panel, toConfirmation } = await atThePreview(DMS_ENDS_AT_THE_CHANGE);

        expect(addOnsSaidIn(panel)).toEqual({ lines: [DMS_ENDS_ON_THE_DAY], total: null });
        expect(timesSaid(panel.textContent ?? '', 'DMS')).toBe(1);
        expect(panel.querySelector('.sp-wizard__warnings')).toBeNull();

        const summary = await toConfirmation();
        expect(addOnsSaidIn(summary)).toEqual({ lines: [DMS_ENDS_ON_THE_DAY], total: null });
    });

    test('in German, in the formal address, with the day as the application writes it', async () => {
        const { panel } = await atThePreview(DMS_ENDS_AT_THE_CHANGE, { locale: 'de' });

        expect(addOnsSaidIn(panel).lines).toEqual([
            'DMS ist in Pro enthalten, deshalb endet Ihr Zusatzpaket am 2027-01-01, wenn der Wechsel wirksam wird.',
        ]);
    });

    test('one cancelled for a day after the change runs on to it, and says so once', async () => {
        const sentence =
            'DMS is cancelled and runs until 2027-01-31; until then you pay for its features twice, once in Pro.';
        const { panel } = await atThePreview({
            ...SCHEDULED,
            addOnsOverlapping: [
                {
                    subscriptionBundleId: 'booking-DMS',
                    bundleName: 'DMS',
                    coveredBy: 'Pro',
                    lastDay: '2027-01-31',
                },
            ],
            warnings: [
                {
                    code: 'ADD_ON_OVERLAPS_UNTIL',
                    message: sentence,
                    params: { bundleName: 'DMS', coveredBy: 'Pro', lastDay: '2027-01-31' },
                    dayParams: ['lastDay'],
                },
            ],
        });

        expect(addOnsSaidIn(panel)).toEqual({ lines: [sentence], total: null });
        expect(timesSaid(panel.textContent ?? '', sentence)).toBe(1);
    });

    test('where no add-on ends, the preview reads as it did, from this server and an older one', async () => {
        const older: PlanChangePreviewShape = { ...DEFERRED_UPGRADE };
        for (const preview of [SCHEDULED, older]) {
            const { panel, toConfirmation } = await atThePreview(preview);
            expect(panel.querySelector('.sp-addon-credits')).toBeNull();
            const summary = await toConfirmation();
            expect(summary.querySelector('.sp-addon-credits')).toBeNull();
            closeOpened();
        }
    });

    test('a change made now with nothing to credit still ends the add-on with the change, not on a day', async () => {
        const { panel } = await atThePreview(
            {
                ...IMMEDIATE_UPGRADE,
                proration: null,
                addOnsEnding: [addOnEnding('DMS', 0)],
                dueNet: 0,
            },
            { status: 'TRIAL' },
        );

        expect(addOnsSaidIn(panel).lines).toEqual([
            'DMS is included in Business, so your add-on ends with this change.',
        ]);
    });

    test('confirming sends the add-ons the preview named, for the server to check', async () => {
        const sent: unknown[][] = [];
        const changePlan = (...args: unknown[]) => {
            sent.push(args);
            return Promise.resolve();
        };
        const shown = await atThePreview(DMS_ENDS_AT_THE_CHANGE, { changePlan });
        await shown.toConfirmation();
        await confirmed(shown.panel);
        closeOpened();

        const named = await atThePreview(IMMEDIATE_UPGRADE, { changePlan });
        await named.toConfirmation();
        [...named.panel.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === i18n.confirmAction)!
            .click();
        await settled();

        expect(sent).toEqual([
            ['pl-2', 'MONTHLY', null, ['booking-DMS']],
            ['pl-2', 'MONTHLY', 'plv-2', []],
        ]);
    });

    test('a server that names no add-ons is sent none', async () => {
        const sent: unknown[][] = [];
        const { panel, toConfirmation } = await atThePreview(DEFERRED_UPGRADE, {
            changePlan: (...args: unknown[]) => {
                sent.push(args);
                return Promise.resolve();
            },
        });
        await toConfirmation();
        await confirmed(panel);

        expect(sent).toEqual([['pl-2', 'MONTHLY', null]]);
    });

    test('refused because the add-ons moved meanwhile: nothing was changed, and the preview is asked again', async () => {
        let asked = 0;
        const refusal = Object.assign(new Error('409'), {
            body: {
                code: 'SUBSCRIPTION_CHANGED',
                message:
                    'This subscription changed while the request was being decided. Reload it.',
            },
        });
        const { panel, toConfirmation } = await atThePreview(DMS_ENDS_AT_THE_CHANGE, {
            previewPlanChange: () =>
                Promise.resolve(asked++ === 0 ? DMS_ENDS_AT_THE_CHANGE : SCHEDULED),
            changePlan: () => Promise.reject(refusal),
        });
        const summary = await toConfirmation();
        expect(addOnsSaidIn(summary).lines).toEqual([DMS_ENDS_ON_THE_DAY]);

        await confirmed(panel);

        expect(asked).toBe(2);
        expect(panel.querySelector('.sp-wizard__error--spaced')?.textContent?.trim()).toBe(
            i18n.subscriptionChanged,
        );
        expect(panel.querySelector('.sp-addon-credits')).toBeNull();
    });
});

// @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
describe('the day an add-on ends on, as the lines write it', () => {
    test('reaches the application’s formatter as the day the server named, and is what the eye lands on', () => {
        const { lines, total } = addOnCredits(
            { addOnsEnding: [endsAtTheChange('DMS')], creditCurrency: null, dueNet: 0 },
            i18n,
            {
                formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
                formatDate: (iso: string) =>
                    iso === dayAsInstant('2027-01-01') ? '1 January 2027' : `not the day: ${iso}`,
            },
            '2027-01-01',
        );
        expect(lines.map((line) => line.parts.filter((p) => p.strong).map((p) => p.text))).toEqual([
            ['1 January 2027'],
        ]);
        expect(total).toBeNull();
    });
});

/** Standard by the month to Business by the year, less 15 of 30 days of the 49 paid. */
const INTO_A_YEAR: PlanChangePreviewShape = {
    ...IMMEDIATE_UPGRADE,
    cycleDirection: 'LONGER',
    proration: IMMEDIATE_UPGRADE.proration && {
        ...IMMEDIATE_UPGRADE.proration,
        basis: 'newPeriod',
        remainderNet: 24.5,
        targetPriceNet: 990,
        prorataDeltaNet: 965.5,
    },
    dueNet: 965.5,
};

// @requirement SC-PRIC-124 — A plan change names what it moves on the contract it leaves
describe('what a change settles on the contract it leaves is said beside what it costs', () => {
    const SETTLED: Array<[string, number, 'de' | undefined, string]> = [
        [
            'what is left of a code, in its favour',
            -107.8,
            undefined,
            'With the change we settle the discounts and price reductions of your current contract: we credit you € 107.80 net, on an invoice of its own.',
        ],
        [
            'the same in German',
            -107.8,
            'de',
            'Rabatte und Preisminderungen aus Ihrem bisherigen Vertrag rechnen wir mit dem Wechsel ab: Wir schreiben Ihnen 107,80 € netto gut, auf einer eigenen Rechnung.',
        ],
        [
            'a reduction owed again',
            14.5,
            undefined,
            'With the change we settle the discounts and price reductions of your current contract: we charge € 14.50 net more, on an invoice of its own.',
        ],
        [
            'the same in German, owed again',
            14.5,
            'de',
            'Rabatte und Preisminderungen aus Ihrem bisherigen Vertrag rechnen wir mit dem Wechsel ab: Wir berechnen 14,50 € netto nach, auf einer eigenen Rechnung.',
        ],
    ];

    for (const [name, earlierContractNet, locale, sentence] of SETTLED) {
        test(`${name}: in the preview and above the confirmation, once each`, async () => {
            const { panel, toConfirmation } = await atThePreview(
                { ...INTO_A_YEAR, earlierContractNet },
                { locale },
            );
            expect(timesSaid(panel.textContent ?? '', sentence)).toBe(1);

            const summary = await toConfirmation();
            expect(timesSaid(summary.textContent ?? '', sentence)).toBe(1);
            expect(summary.textContent).toContain(locale === 'de' ? '965,50 €' : '€ 965.50');
        });
    }

    const NOTHING: Array<[string, Partial<PlanChangePreviewShape>]> = [
        ['a change that moves nothing there', { earlierContractNet: null }],
        ['a server that does not state it', {}],
    ];
    for (const [name, stated] of NOTHING) {
        test(`${name}: nothing is said of it`, async () => {
            const { panel, toConfirmation } = await atThePreview({ ...INTO_A_YEAR, ...stated });
            expect(panel.textContent).not.toContain('discounts and price reductions');

            const summary = await toConfirmation();
            expect(summary.textContent).not.toContain('discounts and price reductions');
        });
    }
});

// What nobody has charged yet of the time before the change is charged with it,
// invoiced separately, and in no other amount shown. So the wizard names it
// wherever the server does, in both rhythms: in the preview, and once more
// above the confirmation. Other charges for the same days can be invoiced
// already, so the sentence speaks of the amount alone.
// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
describe('an upgrade names what it still charges for the time before it', () => {
    const DMS_ENDS: PlanChangePreviewShape = {
        ...IMMEDIATE_UPGRADE,
        addOnsEnding: [addOnEnding('DMS', 5.32)],
        creditCurrency: 'EUR',
        dueNet: 12.42,
    };
    const CASES: Array<[string, PlanChangePreviewShape, 'de' | undefined, string]> = [
        [
            'into a longer rhythm, the whole subscription',
            { ...INTO_A_YEAR, openPeriods: openForDecember(49) },
            undefined,
            'We have not yet charged you € 49.00 net for 2026-12-01 to 2026-12-31. We do so with the change and invoice it separately.',
        ],
        [
            'the same in German',
            { ...INTO_A_YEAR, openPeriods: openForDecember(49) },
            'de',
            'Für die Zeit vom 2026-12-01 bis 2026-12-31 haben wir Ihnen 49,00 € netto noch nicht berechnet. Das holen wir mit dem Wechsel nach und stellen es gesondert in Rechnung.',
        ],
        [
            'in the same rhythm, the add-on it ends',
            { ...DMS_ENDS, openPeriods: openForDecember(15, ['DMS']) },
            undefined,
            'We have not yet charged you € 15.00 net for DMS from 2026-12-01 to 2026-12-31. We do so with the change and invoice it separately.',
        ],
        [
            'two add-ons in German',
            { ...DMS_ENDS, openPeriods: openForDecember(25, ['DMS', 'Kalender']) },
            'de',
            'Für DMS, Kalender haben wir Ihnen 25,00 € netto noch nicht berechnet, für die Zeit vom 2026-12-01 bis 2026-12-31. Das holen wir mit dem Wechsel nach und stellen es gesondert in Rechnung.',
        ],
    ];

    for (const [name, preview, locale, sentence] of CASES) {
        test(`${name}: in the preview and above the confirmation, once each`, async () => {
            const { panel, toConfirmation } = await atThePreview(preview, { locale });
            expect(timesSaid(panel.textContent ?? '', sentence)).toBe(1);

            const summary = await toConfirmation();
            expect(timesSaid(summary.textContent ?? '', sentence)).toBe(1);
        });
    }

    const NOTHING: Array<[string, Partial<PlanChangePreviewShape>]> = [
        ['a change that charges nothing of it', { openPeriods: null }],
        ['a server that does not state it', {}],
    ];
    for (const [name, stated] of NOTHING) {
        test(`${name}: nothing is said of it`, async () => {
            const { panel, toConfirmation } = await atThePreview({ ...INTO_A_YEAR, ...stated });
            expect(panel.textContent).not.toContain('not yet charged you');

            const summary = await toConfirmation();
            expect(summary.textContent).not.toContain('not yet charged you');
        });
    }
});
