// The version a tenant is on is being retired, and the plan section says so
// beside the plan: when the subscription moves on, to which version and at what
// price, and until when it may be cancelled without notice — in the
// confirmation of a cancellation too. What it says is the notice the
// subscriber was told, read off the usage the server answers.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { CatalogPlan, HttpClient, RetirementSwitchShape } from '@saasicat/ui-vue';
import {
    ERROR_MESSAGES_DE,
    type AddOnPriceHeld,
    type RetirementSwitchTerms,
    type VersionRetiredNotice,
} from '@saasicat/core';

import TenantPlanSection from '../../src/TenantPlanSection.vue';
import { DEFAULT_I18N_DE, DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import {
    DMS_OVERLAPS,
    DMS_PLUS_KEPT,
    SAID,
    addOnsSaidIn,
    dmsEnds,
    ending,
} from './support/add-ons-of-a-switch.js';
import { openForDecember } from './support/plan-change-previews.js';
import { answeredUsage } from './support/server-days.js';

const i18n = DEFAULT_I18N_DE;

const plan = (id: string, name: string): CatalogPlan => ({
    id,
    name,
    tagline: '',
    monthlyNet: 49,
    yearlyNet: 490,
    popular: false,
    quotas: { users: 5 },
    features: ['DASHBOARD'],
});

const side = (planKey: string, planVersionId: string, version: number, monthlyNet: number) => ({
    planKey,
    planVersionId,
    version,
    features: ['DASHBOARD'],
    quotas: { users: 5 },
    monthlyNet,
    yearlyNet: 490,
    validUntil: null,
    endsAt: null,
});

const RETIREMENT: VersionRetiredNotice = {
    kind: 'version-retired',
    tenantId: 't-1',
    subscriptionId: 'sub-1',
    retirementId: 'r-1',
    retired: side('STANDARD', 'pv-1', 1, 49),
    replacement: side('PRO', 'pv-9', 3, 59),
    changes: [
        { field: 'monthlyNet', oldValue: '49.00', newValue: '59.00', direction: 'REGRESSION' },
    ],
    billingCycle: 'MONTHLY',
    effectiveAt: '2027-02-01T00:00:00.000Z',
    lastDayToCancel: '2027-01-31',
    addOnsEnding: [],
    addOnsOverlapping: [],
    addOnsRepriced: [],
};

function aSubscription(
    retirement: VersionRetiredNotice | null,
    retirementSwitch: RetirementSwitchShape | null = null,
) {
    return answeredUsage({
        plan: 'STANDARD',
        effectivePlan: 'STANDARD',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: null,
        startedAt: '2026-01-01T00:00:00.000Z',
        currentPeriodStart: '2026-10-01T00:00:00.000Z',
        currentPeriodEnd: '2026-11-01T00:00:00.000Z',
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        planVersion: {
            id: 'pv-1',
            planId: 'STANDARD',
            version: 1,
            publishedAt: '2026-01-01T00:00:00.000Z',
            supersededAt: null,
            changeNote: null,
        },
        planPriceNet: 49,
        canceledAt: null,
        canceledEffectiveAt: null,
        cancellation: {
            effectiveAt: '2026-11-01T00:00:00.000Z',
            termEndsAt: '2026-11-01T00:00:00.000Z',
            noticeDeadline: null,
            afterNoticeDeadline: false,
        },
        limits: { plan: 'STANDARD', quotas: { users: 5 }, features: ['DASHBOARD'] },
        usage: { users: 3 },
        packageSnapshot: null,
        retirement,
        retirementSwitch,
        checkoutOfferId: null,
        ...reader,
    });
}

/** What the subscription says of its reader; nothing, as an older server, unless a case sets it. */
let reader: { mayChange?: boolean } = {};

/** Whether the server predates the add-ons a retirement names: its notice carries neither list. */
let olderServer = false;

/** A notice as such a server answers it. */
const withoutTheAddOns = (notice: object) =>
    Object.fromEntries(Object.entries(notice).filter(([key]) => !key.startsWith('addOns')));

/** Every switch the page asked for, by the body it sent. */
const switches: unknown[] = [];
/** What the switch answers instead of switching, where the server refuses it. */
let switchRefusal: { status: number; body: unknown } | null = null;
/** The terms the usage answers once the switch was refused, where they moved meanwhile. */
let termsAfterTheRefusal: RetirementSwitchShape | null = null;

function aServer(
    retirement: VersionRetiredNotice | null,
    retirementSwitch: RetirementSwitchShape | null = null,
): HttpClient {
    const reply = (body: unknown, status = 200) => ({
        status,
        headers: { get: () => 'application/json' },
        json: async () => body,
        text: async () => JSON.stringify(body),
    });
    return async (url, init) => {
        if (url.endsWith('/retirement/switch')) {
            switches.push(JSON.parse(String(init?.body ?? 'null')));
            if (switchRefusal) {
                retirementSwitch = termsAfterTheRefusal ?? retirementSwitch;
                return reply(switchRefusal.body, switchRefusal.status);
            }
            retirement = null;
            retirementSwitch = null;
            return reply({ fromPlanVersionId: 'pv-1', planVersionId: 'pv-9', heldUntilDay: null });
        }
        if (url.endsWith('/usage')) {
            const usage = aSubscription(retirement, retirementSwitch);
            return reply(
                olderServer && usage.retirement
                    ? { ...usage, retirement: withoutTheAddOns(usage.retirement) }
                    : usage,
            );
        }
        if (url.endsWith('/version-offer')) return reply({ offer: null });
        if (url.endsWith('/plans')) {
            return reply([plan('STANDARD', 'Standard'), plan('PRO', 'Professional')]);
        }
        return reply([]);
    };
}

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
    switches.splice(0);
    switchRefusal = null;
    termsAfterTheRefusal = null;
    reader = {};
    olderServer = false;
});

async function aSection(
    retirement: VersionRetiredNotice | null,
    retirementSwitch: RetirementSwitchShape | null = null,
    words = i18n,
) {
    const wrapper = mount(TenantPlanSection, {
        attachTo: document.body,
        props: {
            http: aServer(retirement, retirementSwitch),
            formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
            formatDate: (value: string | Date) => String(value).slice(0, 10),
            i18n: words,
        },
    });
    mounted.push(wrapper as VueWrapper);
    await flushPromises();
    return wrapper;
}

const card = () => document.body.querySelector<HTMLElement>('.sp-version-retired');

// @requirement SC-SUB-030 — A tenant sees the retirement of its version beside its plan
describe('a retired version, beside the plan', () => {
    test('says when the subscription moves on, to which version, and what it costs then', async () => {
        await aSection(RETIREMENT);

        const text = card()?.textContent ?? '';
        expect(text).toContain('Version 1 Ihres Pakets wird eingestellt');
        expect(text).toContain(
            'Ab dem 2027-02-01 läuft Ihr Abonnement auf Professional (Version 3) weiter',
        );
        const rows = [...(card()?.querySelectorAll('tbody tr') ?? [])].map((row) =>
            [...row.children].map((cell) => cell.textContent?.trim()),
        );
        expect(rows[0]).toEqual([i18n.versionOfferPriceMonthly, '€ 49.00', '€ 59.00']);
        expect(text).toContain(
            'Bis einschließlich 2027-01-31 können Sie ohne Kündigungsfrist zum Ende Ihres laufenden Abrechnungszeitraums kündigen.',
        );
    });

    test('is not shown where nothing is being retired', async () => {
        await aSection(null);

        expect(card()).toBeNull();
    });

    test('is said again in the confirmation of a cancellation', async () => {
        const wrapper = await aSection(RETIREMENT);

        const cancel = wrapper
            .findAll('button')
            .find((button) => button.text() === i18n.cancelSubscriptionButton);
        expect(cancel, 'no cancel button').toBeTruthy();
        await cancel!.trigger('click');
        await flushPromises();

        expect(document.body.querySelector('.sp-dialog__panel')?.textContent).toContain(
            'Weil Version 1 Ihres Pakets eingestellt wird, gilt bis einschließlich 2027-01-31 keine Kündigungsfrist.',
        );
    });
});

// @requirement SC-SUB-062 — A retirement names what each add-on costs from its date
describe('what each add-on costs from the date, on the card', () => {
    const repriced = (
        bundleName: string,
        fields: Partial<VersionRetiredNotice['addOnsRepriced'][number]>,
    ): VersionRetiredNotice['addOnsRepriced'][number] => ({
        subscriptionBundleId: `sb-${bundleName}`,
        bundleName,
        billingCycle: 'MONTHLY',
        heldNet: 5,
        priceNet: 3,
        fromDay: '2027-02-01',
        ...fields,
    });
    const REPRICED = {
        ...RETIREMENT,
        addOnsRepriced: [
            repriced('Lager', {}),
            repriced('Archiv', {
                billingCycle: 'YEARLY',
                heldNet: 50,
                priceNet: 120,
                fromDay: '2027-02-16',
            }),
        ],
    };
    const said = () =>
        [...(card()?.querySelectorAll('.sp-version-retired__add-on-price') ?? [])].map((line) =>
            line.textContent?.trim(),
        );

    test('is said for each add-on, dearer and cheaper, in its own rhythm and from its own day', async () => {
        await aSection(REPRICED);

        expect(said()).toEqual([
            'Ihr Zusatzpaket Lager kostet bis dahin weiter € 5.00 netto/Monat, ab dem 2027-02-01 € 3.00 netto/Monat.',
            'Ihr Zusatzpaket Archiv kostet bis dahin weiter € 50.00 netto/Jahr, ab dem 2027-02-16 € 120.00 netto/Jahr.',
        ]);
    });

    test('is said in English', async () => {
        await aSection(REPRICED, null, DEFAULT_I18N_EN);

        expect(said()[0]).toBe(
            'Your add-on Lager keeps costing € 5.00 net/month until then, and € 3.00 net/month from 2027-02-01.',
        );
    });

    test('is not said where no add-on costs another amount, nor by a server that does not state it', async () => {
        await aSection(RETIREMENT);
        expect(said()).toEqual([]);
        for (const wrapper of mounted.splice(0)) wrapper.unmount();

        olderServer = true;
        await aSection(REPRICED);
        expect(card()?.textContent).toContain('Version 1 Ihres Pakets wird eingestellt');
        expect(said()).toEqual([]);
    });
});

/** The replacement costs ten more; the subscriber keeps paying 49 until the date. */
const HELD: RetirementSwitchTerms = {
    priceNet: 59,
    held: { priceNet: 49, amountNet: 10, lastDay: '2027-01-31' },
};

const buttonNamed = (wrapper: VueWrapper, label: string) =>
    wrapper.findAll('button').find((button) => button.text() === label);

async function confirmingTheSwitch(retirementSwitch: RetirementSwitchShape | null, words = i18n) {
    const wrapper = await aSection(RETIREMENT, retirementSwitch, words);
    await buttonNamed(wrapper, words.versionRetiredSwitch)!.trigger('click');
    await flushPromises();
    return wrapper;
}

const dialogText = () => document.body.querySelector('.sp-dialog__panel')?.textContent ?? '';

// @requirement SC-SUB-059 — A subscriber may switch to the replacement early, at no more than they paid
describe('the switch to the replacement, before the date', () => {
    test('is offered where the subscription may take it, and not otherwise', async () => {
        const offered = await aSection(RETIREMENT, HELD);
        expect(buttonNamed(offered, i18n.versionRetiredSwitch)).toBeTruthy();
        offered.unmount();
        mounted.splice(0);

        const notOffered = await aSection(RETIREMENT, null);
        expect(buttonNamed(notOffered, i18n.versionRetiredSwitch)).toBeUndefined();
    });

    test('says what it costs until the date and after it, and that cancelling without notice lapses', async () => {
        await confirmingTheSwitch(HELD);

        expect(dialogText()).toContain(
            'Bis einschließlich 2027-01-31 zahlen Sie weiter € 49.00 netto/Monat, ab 2027-02-01 € 59.00 netto/Monat.',
        );
        expect(dialogText()).toContain(i18n.versionRetiredSwitchCancelLapses);
    });

    test('says a price that is not higher applies from the next period', async () => {
        await confirmingTheSwitch({ priceNet: 45, held: null });

        expect(dialogText()).toContain(
            'Ab Ihrem nächsten Abrechnungszeitraum am 2026-11-01 zahlen Sie € 45.00 netto/Monat.',
        );
    });

    test('switches to the version shown when confirmed, and says so', async () => {
        await confirmingTheSwitch(HELD);

        // The dialog is teleported to the document, outside the wrapper.
        const confirm = [...document.body.querySelectorAll('button')].find(
            (button) => button.textContent?.trim() === i18n.versionRetiredSwitchConfirm,
        );
        expect(confirm, 'no confirm button').toBeTruthy();
        confirm!.click();
        await flushPromises();

        expect(switches).toEqual([{ planVersionId: 'pv-9' }]);
        expect(document.body.textContent).toContain('Sie nutzen jetzt Version 3.');
        expect(card()).toBeNull();
    });

    test('refused for what the replacement would cut, lists each reason under the refusal', async () => {
        switchRefusal = {
            status: 400,
            body: {
                code: 'PLAN_CHANGE_BLOCKED',
                message: 'Plan change is blocked.',
                blockers: [
                    {
                        code: 'QUOTA_OVER_TARGET',
                        message: 'Current usage 6 exceeds the target limit 5 (users).',
                        params: { used: 6, targetMax: 5, quotaKey: 'users', planName: 'Standard' },
                    },
                ],
            },
        };
        await confirmingTheSwitch(HELD);
        [...document.body.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === i18n.versionRetiredSwitchConfirm)!
            .click();
        await flushPromises();

        const alert = document.body.querySelector('[role="alert"]')!;
        expect(alert.querySelector('p')!.textContent!.trim()).toBe(
            ERROR_MESSAGES_DE.PLAN_CHANGE_BLOCKED,
        );
        expect([...alert.querySelectorAll('li')].map((li) => li.textContent!.trim())).toEqual([
            'Das Paket Standard reicht für Ihren jetzigen Verbrauch nicht: Sie nutzen 6, das Limit liegt dort bei 5 (users). Bitte verringern Sie zuerst den Verbrauch.',
        ]);
    });
});

/** Confirms the switch in the open question. */
async function confirmIt(): Promise<void> {
    [...document.body.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === i18n.versionRetiredSwitchConfirm)!
        .click();
    await flushPromises();
}

const confirmation = () => document.body.querySelector('.sp-dialog__panel');

// @requirement SC-CHG-049 — Taking a newer version, or a replacement early, ends each add-on it includes
describe('what switching early does to the add-ons beside the plan, asked before it is confirmed', () => {
    test('names an add-on that ends with what it credits, all of it to the account (Example G)', async () => {
        await confirmingTheSwitch({ ...HELD, ...dmsEnds(7.5) });

        expect(addOnsSaidIn(confirmation())).toEqual({
            lines: [SAID.dmsEnds],
            total: SAID.toAccount('€ 7.50'),
        });
    });

    test('names the last day of one cancelled for later that runs on beside it', async () => {
        await confirmingTheSwitch({ ...HELD, ...DMS_OVERLAPS });

        expect(addOnsSaidIn(confirmation())).toEqual({ lines: [SAID.dmsOverlaps], total: null });
    });

    test('says an add-on that stays for its quota in the words a plan change uses for it', async () => {
        await confirmingTheSwitch({ ...HELD, ...DMS_PLUS_KEPT });

        expect(addOnsSaidIn(confirmation())).toEqual({ lines: [SAID.dmsPlusKept], total: null });
    });

    test('says nothing of add-ons where the switch touches none, or the server names none', async () => {
        await confirmingTheSwitch(HELD);

        expect(confirmation()).not.toBeNull();
        expect(confirmation()!.querySelector('.sp-addon-credits')).toBeNull();
    });

    test('the switch sends the add-ons the question said end, for the server to check', async () => {
        await confirmingTheSwitch({ ...HELD, ...dmsEnds(7.5) });

        await confirmIt();

        expect(switches).toEqual([{ planVersionId: 'pv-9', addOnsEnding: ['booking-dms'] }]);
    });

    test('refused because other add-ons end by now, the page reads the switch again and asks with what it ends now', async () => {
        switchRefusal = {
            status: 409,
            body: {
                code: 'RETIREMENT_SWITCH_CHANGED',
                message: 'The retirement changed since it was shown.',
                params: {},
                retirement: RETIREMENT,
            },
        };
        termsAfterTheRefusal = {
            ...HELD,
            ...dmsEnds(7.5),
            addOnsEnding: [ending('Calendar', 5)],
            creditToAccountNet: 5,
        };
        const wrapper = await confirmingTheSwitch({ ...HELD, ...dmsEnds(7.5) });
        await confirmIt();
        expect(document.body.querySelector('[role="alert"]')!.textContent).toContain(
            ERROR_MESSAGES_DE.RETIREMENT_SWITCH_CHANGED,
        );

        await buttonNamed(wrapper, i18n.versionRetiredSwitch)!.trigger('click');
        await flushPromises();

        expect(addOnsSaidIn(confirmation())).toEqual({
            lines: [
                'Calendar ist in Standard enthalten. Ihr Zusatzpaket endet mit diesem Wechsel, und für die Zeit danach rechnen wir Ihnen € 5.00 an.',
            ],
            total: SAID.toAccount('€ 5.00'),
        });
    });
});

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
describe('what switching early still charges for the time before it, asked before it is confirmed', () => {
    const saidOf = (sentence: string) => (confirmation()?.textContent ?? '').split(sentence).length;
    const ONCE = 2;
    const DMS_AND_DECEMBER: RetirementSwitchShape = {
        ...HELD,
        ...dmsEnds(5.32),
        openPeriods: openForDecember(15, ['DMS']),
    };

    for (const [language, words, sentence] of [
        [
            'German',
            DEFAULT_I18N_DE,
            'Für DMS haben wir Ihnen € 15.00 netto noch nicht berechnet, für die Zeit vom 2026-12-01 bis 2026-12-31. Das holen wir mit dem Wechsel nach und stellen es gesondert in Rechnung.',
        ],
        [
            'English',
            DEFAULT_I18N_EN,
            'We have not yet charged you € 15.00 net for DMS from 2026-12-01 to 2026-12-31. We do so with the change and invoice it separately.',
        ],
    ] as const) {
        test(`names the add-on, the days and the amount beside the credit, in ${language}`, async () => {
            await confirmingTheSwitch(DMS_AND_DECEMBER, words);

            expect(saidOf(sentence)).toBe(ONCE);
        });
    }

    test('beside the credit, which goes to the account whole', async () => {
        await confirmingTheSwitch(DMS_AND_DECEMBER);

        expect(addOnsSaidIn(confirmation()).total).toBe(SAID.toAccount('€ 5.32'));
    });

    for (const [name, terms] of [
        ['nothing is owed', { ...HELD, ...dmsEnds(5.32), openPeriods: null }],
        ['the server does not state it', { ...HELD, ...dmsEnds(5.32) }],
    ] as const) {
        test(`says nothing where ${name}`, async () => {
            await confirmingTheSwitch(terms);

            expect(confirmation()).not.toBeNull();
            expect(confirmation()!.textContent).not.toContain('noch nicht berechnet');
        });
    }
});

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('what switching early holds of the add-ons’ prices, asked before it is confirmed', () => {
    const scanHeld = (
        fields: Partial<AddOnPriceHeld>,
        held: AddOnPriceHeld['held'] = { priceNet: 12, lastDay: '2027-01-31' },
    ): AddOnPriceHeld => ({
        subscriptionBundleId: 'booking-scan',
        bundleName: 'Scan',
        billingCycle: 'MONTHLY',
        held,
        priceNet: 20,
        from: '2027-02-01',
        ...fields,
    });
    const UNTIL_THE_DATE = [scanHeld({})];
    /** Scan moves to a version at 14, 24 beside the replacement, on 1 January. */
    const TWO_STAGES = [
        scanHeld({ priceNet: 14, from: '2027-01-01' }, { priceNet: 12, lastDay: '2026-12-31' }),
        scanHeld({ priceNet: 24 }, { priceNet: 14, lastDay: '2027-01-31' }),
    ];
    const A_YEAR = [
        scanHeld(
            { billingCycle: 'YEARLY', priceNet: 200, from: '2027-12-01' },
            { priceNet: 120, lastDay: '2027-11-30' },
        ),
    ];
    const said = () =>
        [...(confirmation()?.querySelectorAll('.sp-version-retired__add-on-held') ?? [])].map(
            (line) => line.textContent?.trim(),
        );

    for (const [what, words, addOnsHeld, sentences] of [
        [
            'one price in German',
            DEFAULT_I18N_DE,
            UNTIL_THE_DATE,
            [
                'Ihr Zusatzpaket Scan kostet bis einschließlich 2027-01-31 weiter € 12.00 netto/Monat, ab 2027-02-01 € 20.00 netto/Monat.',
            ],
        ],
        [
            'one price in English',
            DEFAULT_I18N_EN,
            UNTIL_THE_DATE,
            [
                'Your add-on Scan keeps costing € 12.00 net/month up to and including 2027-01-31, and € 20.00 net/month from 2027-02-01.',
            ],
        ],
        [
            'both prices of an add-on that moves before the date, in German',
            DEFAULT_I18N_DE,
            TWO_STAGES,
            [
                'Ihr Zusatzpaket Scan kostet bis einschließlich 2026-12-31 weiter € 12.00 netto/Monat, ab 2027-01-01 € 14.00 netto/Monat.',
                'Ihr Zusatzpaket Scan kostet bis einschließlich 2027-01-31 weiter € 14.00 netto/Monat, ab 2027-02-01 € 24.00 netto/Monat.',
            ],
        ],
        [
            'both prices of an add-on that moves before the date, in English',
            DEFAULT_I18N_EN,
            TWO_STAGES,
            [
                'Your add-on Scan keeps costing € 12.00 net/month up to and including 2026-12-31, and € 14.00 net/month from 2027-01-01.',
                'Your add-on Scan keeps costing € 14.00 net/month up to and including 2027-01-31, and € 24.00 net/month from 2027-02-01.',
            ],
        ],
        [
            'a year of an add-on, in its own rhythm',
            DEFAULT_I18N_DE,
            A_YEAR,
            [
                'Ihr Zusatzpaket Scan kostet bis einschließlich 2027-11-30 weiter € 120.00 netto/Jahr, ab 2027-12-01 € 200.00 netto/Jahr.',
            ],
        ],
    ] as const) {
        test(`says ${what}`, async () => {
            await confirmingTheSwitch({ ...HELD, addOnsHeld }, words);

            expect(said()).toEqual(sentences);
        });
    }

    test('writes the name of an add-on as it is, whatever stands in it', async () => {
        await confirmingTheSwitch({ ...HELD, addOnsHeld: [scanHeld({ bundleName: '$& {held}' })] });

        expect(said()[0]).toContain('Ihr Zusatzpaket $& {held} kostet bis einschließlich');
    });

    test('says nothing where none is held, nor by a server that does not state it', async () => {
        await confirmingTheSwitch({ ...HELD, addOnsHeld: [] });
        expect(confirmation()).not.toBeNull();
        expect(said()).toEqual([]);
        for (const wrapper of mounted.splice(0)) wrapper.unmount();

        await confirmingTheSwitch(HELD);
        expect(confirmation()).not.toBeNull();
        expect(said()).toEqual([]);
    });
});

// @requirement SC-ADM-026 — The administrator changes what the tenant pays; billing needs the billing permission
describe('a retired version, read by a user who may not change the subscription', () => {
    test('is told, with neither the switch nor a cancellation offered, and why', async () => {
        reader = { mayChange: false };
        const wrapper = await aSection(RETIREMENT, HELD);

        expect(card()?.textContent).toContain('Version 1 Ihres Pakets wird eingestellt');
        expect(
            buttonNamed(wrapper, i18n.versionRetiredSwitch),
            'a way on to a refusal',
        ).toBeUndefined();
        expect(buttonNamed(wrapper, i18n.cancelSubscriptionButton)).toBeUndefined();
        expect(
            buttonNamed(wrapper, i18n.changePlanButton),
            'the change, which has its preview',
        ).toBeTruthy();
        expect(wrapper.text()).toContain(i18n.subscriptionChangesByAdministration);
    });

    test('read by the administrator, offers both and says nothing of the administration', async () => {
        reader = { mayChange: true };
        const wrapper = await aSection(RETIREMENT, HELD);

        expect(buttonNamed(wrapper, i18n.versionRetiredSwitch)).toBeTruthy();
        expect(buttonNamed(wrapper, i18n.cancelSubscriptionButton)).toBeTruthy();
        expect(wrapper.text()).not.toContain(i18n.subscriptionChangesByAdministration);
    });
});

/** DMS, which Professional includes whole, as the notice names it: it ends on the date. */
const DMS_ENDS_ON_THE_DATE: Pick<VersionRetiredNotice, 'addOnsEnding'> = {
    addOnsEnding: [
        { subscriptionBundleId: 'booking-dms', bundleName: 'DMS', coveredBy: 'Professional' },
    ],
};

/** Archive is cancelled to 15 February, a day the move cannot bring forward. */
const ARCHIVE_RUNS_ON: Pick<VersionRetiredNotice, 'addOnsOverlapping'> = {
    addOnsOverlapping: [
        {
            subscriptionBundleId: 'booking-archive',
            bundleName: 'Archive',
            coveredBy: 'Professional',
            lastDay: '2027-02-15',
        },
    ],
};

const ON_THE_DATE = {
    dmsEnds:
        'DMS ist in Professional enthalten, deshalb endet Ihr Zusatzpaket am 2027-02-01, wenn Ihr Abonnement auf die neue Version übergeht.',
    archiveRunsOn:
        'Archive ist gekündigt und läuft bis 2027-02-15; bis dahin bezahlen Sie seine Funktionen doppelt, einmal in Professional.',
};

// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('what the move on the date does to the add-ons beside the plan, if the tenant does nothing', () => {
    test('names an add-on the replacement includes, with the date it ends on and no amount', async () => {
        await aSection({ ...RETIREMENT, ...DMS_ENDS_ON_THE_DATE });

        expect(addOnsSaidIn(card())).toEqual({ lines: [ON_THE_DATE.dmsEnds], total: null });
        expect(card()!.querySelector('.sp-addon-credits strong')?.textContent).toBe('2027-02-01');
        expect(card()!.textContent!.split(ON_THE_DATE.dmsEnds)).toHaveLength(2);
    });

    test('names the last day of one cancelled for after the date, which runs on to it', async () => {
        await aSection({ ...RETIREMENT, ...ARCHIVE_RUNS_ON });

        expect(addOnsSaidIn(card())).toEqual({ lines: [ON_THE_DATE.archiveRunsOn], total: null });
    });

    test('names both, the one that ends first', async () => {
        await aSection({ ...RETIREMENT, ...DMS_ENDS_ON_THE_DATE, ...ARCHIVE_RUNS_ON });

        expect(addOnsSaidIn(card()).lines).toEqual([
            ON_THE_DATE.dmsEnds,
            ON_THE_DATE.archiveRunsOn,
        ]);
    });

    test('says nothing of add-ons where none ends, from this server and from one that names none', async () => {
        await aSection(RETIREMENT);
        expect(card()!.querySelector('.sp-addon-credits')).toBeNull();
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = '';

        olderServer = true;
        await aSection({ ...RETIREMENT, ...DMS_ENDS_ON_THE_DATE });
        expect(card()?.textContent).toContain('Version 1 Ihres Pakets wird eingestellt');
        expect(card()!.querySelector('.sp-addon-credits')).toBeNull();
    });

    test('in English, as the move, not as the switch the card offers', async () => {
        await aSection({ ...RETIREMENT, ...DMS_ENDS_ON_THE_DATE }, null, DEFAULT_I18N_EN);

        expect(addOnsSaidIn(card()).lines).toEqual([
            'DMS is included in Professional, so your add-on ends on 2027-02-01, when your subscription moves to the new version.',
        ]);
    });

    test('stands apart from what switching now does: on the date by itself on the card, with its credit in the question', async () => {
        const wrapper = await aSection(
            { ...RETIREMENT, ...DMS_ENDS_ON_THE_DATE },
            { ...HELD, ...dmsEnds(7.5) },
        );
        await buttonNamed(wrapper, i18n.versionRetiredSwitch)!.trigger('click');
        await flushPromises();

        expect(addOnsSaidIn(card()).lines).toEqual([ON_THE_DATE.dmsEnds]);
        expect(addOnsSaidIn(confirmation())).toEqual({
            lines: [SAID.dmsEnds],
            total: SAID.toAccount('€ 7.50'),
        });
    });
});
