// A feature the subscription holds is withdrawn for a reason outside the
// platform, and the plan section says so beside the plan: why, from when, what
// each line is reduced by, and — while it is missing — that the subscription
// or an add-on may end at once, with what that credits read before the click.
// Wherever the section names the feature as part of what a plan includes, it
// marks it as not available for the time being rather than as not included.

import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import type {
    FeatureWithdrawalMark,
    OpenPeriodsWithDays,
    StepStillDue,
    TenantFeatureWithdrawalAsRead,
} from '@saasicat/core';
import type { HttpClient } from '@saasicat/ui-vue';

import MySubscriptionBundlesPage from '../../src/MySubscriptionBundlesPage.vue';
import TenantPlanSection from '../../src/TenantPlanSection.vue';
import WithdrawnFeatureMark from '../../src/WithdrawnFeatureMark.vue';
import {
    DEFAULT_I18N_DE,
    DEFAULT_I18N_EN,
    type TenantPlanSectionI18n,
} from '../../src/default-i18n.js';
import { provideWithdrawnFeatures } from '../../src/withdrawn-features.js';
import { openForDecember } from './support/plan-change-previews.js';
import { answered, answeredMark, answeredWithdrawal } from './support/server-days.js';

const i18n = DEFAULT_I18N_DE;
const REASON = 'Der Exportdienst wurde abgeschaltet.';

type LineAsRead = TenantFeatureWithdrawalAsRead['lines'][number];

const PLAN_LINE: LineAsRead = {
    line: 'plan',
    key: 'STANDARD',
    label: 'Standard',
    subscriptionBundleId: null,
    billingCycle: 'MONTHLY',
    reductionNet: 5,
    reduced: true,
    fromChange: null,
};

const ADD_ON_LINE: LineAsRead = {
    line: 'bundle',
    key: 'EXPORT_PLUS',
    label: 'Export plus',
    subscriptionBundleId: 'sb-1',
    billingCycle: 'YEARLY',
    reductionNet: null,
    reduced: true,
    fromChange: null,
};

/** A withdrawal as the server reads it; it answers with the days of its moments. */
const WITHDRAWAL: TenantFeatureWithdrawalAsRead = {
    withdrawalId: 'fw-1',
    featureKey: 'EXPORT',
    featureLabel: 'Datenexport',
    reason: REASON,
    effectiveFrom: '2026-07-01T00:00:00.000Z',
    liftedFrom: null,
    inEffect: true,
    lines: [PLAN_LINE, ADD_ON_LINE],
    specialTerms: false,
    endable: { subscription: true, subscriptionBundleIds: ['sb-1'] },
};

function aSubscription() {
    return {
        plan: 'STANDARD',
        effectivePlan: 'STANDARD',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: null,
        startedAt: '2026-01-01T00:00:00.000Z',
        currentPeriodStart: '2026-07-01T00:00:00.000Z',
        currentPeriodEnd: '2026-08-01T00:00:00.000Z',
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        planVersion: null,
        planPriceNet: 49,
        canceledAt: null,
        canceledEffectiveAt: null,
        cancellation: null,
        // The platform grants a withdrawn feature to nobody.
        limits: { plan: 'STANDARD', quotas: {}, features: ['DASHBOARD'] },
        usage: {},
        packageSnapshot: null,
        retirement: null,
        retirementSwitch: null,
        checkoutOfferId: null,
    };
}

const REGISTRY = {
    DASHBOARD: { label: 'Dashboard', description: '', icon: '' },
    EXPORT: {
        label: 'Datenexport',
        description: '',
        icon: '',
        withdrawn: [
            answeredMark({
                reason: REASON,
                effectiveFrom: WITHDRAWAL.effectiveFrom,
                liftedFrom: null,
            }),
        ],
    },
};

interface Server {
    http: HttpClient;
    /** Every request beyond the page's own loading, by method and path. */
    asked: string[];
}

/** What an end at once answers, with the days of when it ends. */
const ENDS = (creditNet: number) =>
    answered({ endsAt: '2026-07-10T09:00:00.000Z', creditNet, currency: 'EUR' }, ['endsAt']);

interface ServerOptions {
    /** The withdrawals the subscription was told of; the route answers them with their days. */
    withdrawals?: readonly TenantFeatureWithdrawalAsRead[];
    /** What the route answers instead of the withdrawals, where it answers something else. */
    listAnswer?: unknown;
    listStatus?: number;
    previewStatus?: number;
    /** Whether the preview says its reader may end; left out, as a server that predates it. */
    mayEnd?: boolean;
    /** What the end still charges for the time before; left out, as a server that predates it. */
    openPeriods?: OpenPeriodsWithDays | null;
    /** The change of the plan still to be made; left out, as a server that predates it. */
    stepStillDue?: StepStillDue | null;
}

function aServer({
    withdrawals = [WITHDRAWAL],
    listAnswer,
    listStatus = 200,
    previewStatus = 200,
    mayEnd,
    openPeriods,
    stepStillDue,
}: ServerOptions = {}): Server {
    const asked: string[] = [];
    const reply = (body: unknown, status = 200) => ({
        status,
        headers: { get: () => 'application/json' },
        json: async () => body,
        text: async () => JSON.stringify(body),
    });
    const http: HttpClient = async (url, init) => {
        const method = init?.method ?? 'GET';
        if (url.includes('/feature-withdrawals/')) asked.push(`${method} ${url}`);
        if (url.endsWith('/end')) {
            const booking = url.includes('/bookings/');
            if (method === 'GET' && previewStatus !== 200) {
                return reply(
                    { code: 'FEATURE_WITHDRAWAL_NOT_IN_EFFECT', params: { featureKey: 'EXPORT' } },
                    previewStatus,
                );
            }
            const answer = { ...ENDS(booking ? 0 : 33.87), openPeriods, stepStillDue };
            return reply(
                method === 'POST'
                    ? {
                          ...answer,
                          withdrawalId: 'fw-1',
                          subscriptionBundleId: booking ? 'sb-1' : null,
                      }
                    : mayEnd === undefined
                      ? answer
                      : { ...answer, mayEnd },
            );
        }
        if (url.endsWith('/feature-withdrawals')) {
            return reply(listAnswer ?? withdrawals.map(answeredWithdrawal), listStatus);
        }
        if (url.endsWith('/usage')) return reply(aSubscription());
        if (url.endsWith('/feature-registry')) return reply(REGISTRY);
        if (url.endsWith('/version-offer')) return reply({ offer: null });
        return reply([]);
    };
    return { http, asked };
}

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

async function aSection(server: Server, words: TenantPlanSectionI18n = i18n) {
    const wrapper = mount(TenantPlanSection, {
        attachTo: document.body,
        props: {
            http: server.http,
            formatCurrency: (value: number) => `€ ${value.toFixed(2)}`,
            formatDate: (value: string | Date) => String(value).slice(0, 10),
            showFeatureMatrix: true,
            i18n: words,
        },
    });
    mounted.push(wrapper as VueWrapper);
    await flushPromises();
    return wrapper;
}

const card = () => document.body.querySelector<HTMLElement>('.sp-feature-withdrawn');
const linesShown = () =>
    [...document.body.querySelectorAll('.sp-feature-withdrawn__lines li')].map((item) =>
        (item.textContent ?? '').trim(),
    );
const dialogText = () => document.body.querySelector('.sp-dialog__panel')?.textContent ?? '';
const buttonNamed = (wrapper: VueWrapper, label: string) =>
    wrapper.findAll('button').find((button) => button.text() === label);
const dialogButtonNamed = (label: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('.sp-dialog__panel button')].find(
        (button) => button.textContent?.trim() === label,
    );

// @requirement SC-SUB-042 — The operator withdraws a feature from everybody who holds it, and tells them at once
describe('a withdrawn feature, beside the plan', () => {
    test('says why, from when, and what each line is reduced by', async () => {
        await aSection(aServer());

        const text = card()?.textContent ?? '';
        expect(text).toContain('Datenexport steht seit dem 2026-07-01 nicht zur Verfügung');
        expect(text).toContain(`Grund: ${REASON}`);
        expect(text).toContain(
            'Standard (Monatlich): Sie zahlen € 5.00 netto/Monat weniger, solange die Funktion fehlt.',
        );
        expect(text).toContain('Export plus (Jährlich): Der Preis bleibt unverändert.');
        expect(text).toContain(i18n.featureWithdrawnEndRight);
    });

    // @requirement SC-SUB-043 — A withdrawal reaches the line a change scheduled before it brings a subscription to
    test('says from when a line a scheduled change brings is reduced, beside the line held', async () => {
        const yearly: LineAsRead = {
            ...PLAN_LINE,
            billingCycle: 'YEARLY',
            reductionNet: 40,
            reduced: false,
            fromChange: '2026-08-01T00:00:00.000Z',
        };
        await aSection(aServer({ withdrawals: [{ ...WITHDRAWAL, lines: [PLAN_LINE, yearly] }] }));

        expect(linesShown()).toEqual([
            'Standard (Monatlich): Sie zahlen € 5.00 netto/Monat weniger, solange die Funktion fehlt.',
            'Standard (Jährlich): Ab Ihrem Wechsel am 2026-08-01 zahlen Sie € 40.00 netto/Jahr weniger, solange die Funktion fehlt.',
        ]);
    });

    test('is not shown where the installation does not withdraw features', async () => {
        await aSection(aServer({ listStatus: 404 }));

        expect(card()).toBeNull();
        expect(document.body.textContent).not.toContain('Error');
    });

    // @requirement SC-UI-020 — A page never takes the whole screen down because data arrived in an unexpected shape
    test('says it could not read them where the route answers something else, and keeps the page', async () => {
        await aSection(aServer({ listAnswer: [{ id: 'sb-1', label: 'Seats' }] }));

        expect(card()).toBeNull();
        expect(document.body.textContent).toContain(i18n.featureWithdrawnLoadFailed);
        expect(document.body.querySelector('.sp-plan-section__card')).not.toBeNull();
    });

    test('is not shown where nothing is withdrawn', async () => {
        await aSection(aServer({ withdrawals: [] }));

        expect(card()).toBeNull();
    });

    test('says from when it will be missing, when it returns, and what a change or special terms mean', async () => {
        await aSection(
            aServer({
                withdrawals: [
                    {
                        ...WITHDRAWAL,
                        effectiveFrom: '2999-01-01T00:00:00.000Z',
                        liftedFrom: '2999-03-01T00:00:00.000Z',
                        inEffect: false,
                        lines: [{ ...PLAN_LINE, reduced: false }],
                        specialTerms: true,
                        endable: { subscription: false, subscriptionBundleIds: [] },
                    },
                ],
            }),
        );

        const text = card()?.textContent ?? '';
        expect(text).toContain('Datenexport steht ab dem 2999-01-01 nicht mehr zur Verfügung');
        expect(text).toContain('Ab dem 2999-03-01 steht die Funktion wieder zur Verfügung.');
        expect(text).toContain('Standard (Monatlich): Die Minderung endete mit Ihrem Wechsel.');
        expect(text).toContain(i18n.featureWithdrawnSpecialTerms);
        expect(text, 'nothing may end at once before the date').not.toContain(
            i18n.featureWithdrawnEndRight,
        );
    });
});

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
describe('a withdrawn feature, where the plan section names it', () => {
    test('marks the feature as not available rather than as not included', async () => {
        await aSection(aServer());

        const matrix = document.body.querySelector('.sp-feature-matrix')?.textContent ?? '';
        expect(matrix).toContain('Nicht verfügbar seit 2026-07-01');
        expect(matrix).toContain(`Grund: ${REASON}`);
        const exportRow = [...document.body.querySelectorAll('.sp-feature-matrix__row')].find(
            (row) => row.textContent?.includes('Datenexport'),
        );
        expect(exportRow?.textContent).not.toContain(i18n.featuresLocked);
    });
});

// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('ending at once while a feature is withdrawn', () => {
    test('names what ends and what is credited before the click, and ends it on confirmation', async () => {
        const server = aServer();
        const wrapper = await aSection(server);

        await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
        await flushPromises();

        expect(dialogText()).toContain(i18n.endAtOnceTitleSubscription);
        expect(dialogText()).toContain(
            'Ihr Abonnement und alle Zusatzpakete enden sofort, am 2026-07-10.',
        );
        expect(dialogText()).toContain(
            'Für die bereits bezahlte Zeit danach werden Ihrem Konto € 33.87 netto gutgeschrieben.',
        );
        expect(server.asked).toEqual(['GET /billing/feature-withdrawals/fw-1/end']);

        dialogButtonNamed(i18n.endAtOnceConfirm)!.click();
        await flushPromises();

        expect(server.asked).toEqual([
            'GET /billing/feature-withdrawals/fw-1/end',
            'POST /billing/feature-withdrawals/fw-1/end',
        ]);
        expect(document.body.querySelector('.sp-dialog__panel')).toBeNull();
    });

    test('ends one add-on by name, and says when nothing is credited', async () => {
        const server = aServer();
        const wrapper = await aSection(server);

        await buttonNamed(wrapper, 'Export plus sofort beenden')!.trigger('click');
        await flushPromises();

        expect(dialogText()).toContain('Export plus sofort beenden?');
        expect(dialogText()).toContain('Export plus endet sofort, am 2026-07-10.');
        expect(dialogText()).toContain(i18n.endAtOnceNoCredit);

        dialogButtonNamed(i18n.endAtOnceConfirm)!.click();
        await flushPromises();

        expect(server.asked.at(-1)).toBe(
            'POST /billing/feature-withdrawals/fw-1/bookings/sb-1/end',
        );
        expect(document.body.textContent).toContain('Export plus ist beendet.');
    });

    // @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
    describe('names what it still charges for the time before', () => {
        const SAID = {
            de: 'Für die Zeit vom 2026-12-01 bis 2026-12-31 haben wir Ihnen € 64.00 netto noch nicht berechnet. Das holen wir mit dem Ende nach und stellen es gesondert in Rechnung.',
            en: 'We have not yet charged you € 64.00 net for 2026-12-01 to 2026-12-31. We do so as it ends and invoice it separately.',
        };
        for (const [language, words] of [
            ['de', DEFAULT_I18N_DE],
            ['en', DEFAULT_I18N_EN],
        ] as const) {
            test(`above the credit, once: ${language}`, async () => {
                const wrapper = await aSection(
                    aServer({ openPeriods: openForDecember(64) }),
                    words,
                );

                await buttonNamed(wrapper, words.featureWithdrawnEndSubscription)!.trigger('click');
                await flushPromises();

                const [before, after] = dialogText().split(SAID[language]);
                expect(dialogText().split(SAID[language])).toHaveLength(2);
                expect(before).not.toContain('€ 33.87');
                expect(after).toContain('€ 33.87');
            });
        }

        test('of an add-on as of the subscription', async () => {
            const wrapper = await aSection(aServer({ openPeriods: openForDecember(64, ['DMS']) }));

            await buttonNamed(wrapper, 'Export plus sofort beenden')!.trigger('click');
            await flushPromises();

            expect(dialogText()).toContain(SAID.de);
        });

        const NOTHING: Array<[string, ServerOptions]> = [
            ['nothing is', { openPeriods: null }],
            ['the server does not state it', {}],
        ];
        for (const [what, stated] of NOTHING) {
            test(`and nothing of it where ${what}`, async () => {
                const wrapper = await aSection(aServer(stated));

                await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
                await flushPromises();

                expect(dialogText()).toContain('€ 33.87');
                expect(dialogText()).not.toContain('noch nicht berechnet');
            });
        }
    });

    // @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
    describe('names a change that is due and charged once it is made', () => {
        const DUE_SINCE_JULY: StepStillDue = {
            since: '2026-07-01T00:00:00.000Z',
            sinceDays: { until: '2026-06-30', from: '2026-07-01' },
        };
        const SAID = {
            de: 'Eine Änderung Ihres Pakets war am 2026-07-01 fällig, ist aber noch nicht vollständig ausgeführt. Sobald das geschehen ist, berechnen wir die Zeit ab dem 2026-07-01 bis zum Ende nach dem neuen Preis.',
            en: 'A change of your plan was due on 2026-07-01 and is not complete yet. Once it is, we charge the time from 2026-07-01 until the end at the new price.',
        };
        for (const [language, words] of [
            ['de', DEFAULT_I18N_DE],
            ['en', DEFAULT_I18N_EN],
        ] as const) {
            for (const ends of ['the subscription', 'an add-on']) {
                test(`before ${ends} ends: ${language}`, async () => {
                    const wrapper = await aSection(
                        aServer({ stepStillDue: DUE_SINCE_JULY }),
                        words,
                    );
                    const button =
                        ends === 'an add-on'
                            ? words.featureWithdrawnEndAddOn.replace('{addOn}', 'Export plus')
                            : words.featureWithdrawnEndSubscription;

                    await buttonNamed(wrapper, button)!.trigger('click');
                    await flushPromises();

                    expect(dialogText()).toContain(SAID[language]);
                    // 33.87 of the subscription, and nothing of the add-on: that nothing was
                    // charged for the days after it is not claimed before the change is made.
                    if (ends === 'the subscription') expect(dialogText()).toContain('€ 33.87');
                    expect(dialogText()).not.toContain(words.endAtOnceNoCredit);
                });
            }
        }

        const NONE: Array<[string, ServerOptions]> = [
            ['none is due', { stepStillDue: null }],
            ['the server does not state it', {}],
        ];
        for (const [what, stated] of NONE) {
            test(`and says nothing of it where ${what}`, async () => {
                const wrapper = await aSection(aServer(stated));

                await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
                await flushPromises();

                expect(dialogText()).toContain('€ 33.87');
                expect(dialogText()).not.toContain('Änderung Ihres Pakets');
            });
        }
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('calls an add-on the withdrawal lists no line for an add-on, never by the number of its booking', async () => {
        const wrapper = await aSection(
            aServer({ withdrawals: [{ ...WITHDRAWAL, lines: [PLAN_LINE] }] }),
        );

        await buttonNamed(wrapper, 'Zusatzpaket sofort beenden')!.trigger('click');
        await flushPromises();

        expect(dialogText()).toContain('Zusatzpaket sofort beenden?');
        expect(document.body.textContent).not.toContain('sb-1');
    });

    // @requirement SC-SUB-043 — A withdrawal reaches the line a change scheduled before it brings a subscription to
    test('keeps each plan line its own when the list is read again after an end', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const yearly: LineAsRead = {
            ...PLAN_LINE,
            billingCycle: 'YEARLY',
            reductionNet: 40,
            reduced: false,
        };
        const withdrawal = { ...WITHDRAWAL, lines: [PLAN_LINE, yearly, ADD_ON_LINE] };
        const wrapper = await aSection(aServer({ withdrawals: [withdrawal] }));
        // Read again after the add-on ends, the lines come the other way round:
        // telling the two plan lines apart is what lets each keep its own place.
        withdrawal.lines = [{ ...ADD_ON_LINE, reduced: false }, yearly, PLAN_LINE];

        await buttonNamed(wrapper, 'Export plus sofort beenden')!.trigger('click');
        await flushPromises();
        dialogButtonNamed(i18n.endAtOnceConfirm)!.click();
        await flushPromises();

        expect(linesShown()).toEqual([
            'Export plus (Jährlich): Der Preis bleibt unverändert.',
            'Standard (Jährlich): Die Minderung endete mit Ihrem Wechsel.',
            'Standard (Monatlich): Sie zahlen € 5.00 netto/Monat weniger, solange die Funktion fehlt.',
        ]);
        expect(warn.mock.calls.flat().join(' ')).not.toContain('Duplicate keys');
        warn.mockRestore();
    });

    test('a refused question says why and offers no confirmation', async () => {
        const server = aServer({ previewStatus: 422 });
        const wrapper = await aSection(server);

        await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
        await flushPromises();

        expect(dialogText()).toContain(
            'Datenexport ist gerade nicht zurückgezogen. Deshalb kann nichts sofort beendet werden.',
        );
        expect(dialogButtonNamed(i18n.endAtOnceConfirm)?.disabled).toBe(true);
        expect(server.asked).toEqual(['GET /billing/feature-withdrawals/fw-1/end']);
    });
});

// @requirement SC-ADM-026 — The administrator changes what the tenant pays; billing needs the billing permission
describe('ending at once, read by a user who may not end', () => {
    test('shows what ending would credit, and says the administration ends it', async () => {
        const server = aServer({ mayEnd: false });
        const wrapper = await aSection(server);

        await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
        await flushPromises();

        expect(dialogText()).toContain(
            'Für die bereits bezahlte Zeit danach werden Ihrem Konto € 33.87 netto gutgeschrieben.',
        );
        expect(dialogText()).toContain(i18n.endAtOnceByAdministration);
        expect(dialogButtonNamed(i18n.endAtOnceConfirm)).toBeUndefined();
    });

    test('where the preview says the reader may end, offers the confirmation', async () => {
        const server = aServer({ mayEnd: true });
        const wrapper = await aSection(server);

        await buttonNamed(wrapper, i18n.featureWithdrawnEndSubscription)!.trigger('click');
        await flushPromises();

        expect(dialogText()).not.toContain(i18n.endAtOnceByAdministration);
        expect(dialogButtonNamed(i18n.endAtOnceConfirm)).toBeTruthy();
    });
});

// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('the page of the tenant’s add-ons', () => {
    test('tells of the withdrawal too, and reads the bookings again once one ended at once', async () => {
        const asked: string[] = [];
        const reply = (body: unknown) => ({
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => body,
            text: async () => JSON.stringify(body),
        });
        const http: HttpClient = async (url, init) => {
            asked.push(`${init?.method ?? 'GET'} ${url}`);
            if (url.endsWith('/feature-withdrawals'))
                return reply([answeredWithdrawal(WITHDRAWAL)]);
            if (url.endsWith('/end')) {
                return reply({ ...ENDS(0), withdrawalId: 'fw-1', subscriptionBundleId: 'sb-1' });
            }
            return reply([]);
        };
        const wrapper = mount(MySubscriptionBundlesPage, {
            attachTo: document.body,
            props: { billingEndpoint: '/api', http },
        });
        mounted.push(wrapper as VueWrapper);
        await flushPromises();

        // Mounted on its own, the page's notices speak the default language.
        expect(card()?.textContent).toContain('Datenexport has not been available since');
        const bookingsRead = () =>
            asked.filter((line) => line === 'GET /api/billing/subscription-bundles').length;
        const before = bookingsRead();

        await buttonNamed(wrapper, 'End Export plus now')!.trigger('click');
        await flushPromises();
        dialogButtonNamed(DEFAULT_I18N_EN.endAtOnceConfirm)!.click();
        await flushPromises();

        expect(asked).toContain('POST /api/billing/feature-withdrawals/fw-1/bookings/sb-1/end');
        expect(bookingsRead()).toBeGreaterThan(before);
    });
});

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
describe('the mark beside a withdrawn feature, mounted on its own and so in the default language', () => {
    type MarkAsRead = Omit<FeatureWithdrawalMark, 'effectiveFromDays' | 'liftedFromDays'>;

    /** The text of the mark beside `EXPORT`, withdrawn as `withdrawn` says — the server's days beside it. */
    function aMark(withdrawn: readonly MarkAsRead[] | undefined) {
        const Host = defineComponent({
            setup() {
                provideWithdrawnFeatures(
                    () => ({
                        EXPORT: {
                            label: 'Datenexport',
                            description: '',
                            icon: '',
                            withdrawn: withdrawn?.map(answeredMark),
                        },
                    }),
                    (iso) => iso.slice(0, 10),
                );
                return () => h(WithdrawnFeatureMark, { featureKey: 'EXPORT' });
            },
        });
        const wrapper = mount(Host);
        mounted.push(wrapper as VueWrapper);
        return wrapper.text();
    }

    test('says from when it is withdrawn ahead, and until when where it is lifted', () => {
        expect(
            aMark([
                {
                    reason: 'Gesetz',
                    effectiveFrom: '2999-01-01T00:00:00.000Z',
                    liftedFrom: null,
                },
            ]),
        ).toContain('Not available from 2999-01-01');
        expect(
            aMark([
                {
                    reason: 'Gesetz',
                    effectiveFrom: '2026-01-01T00:00:00.000Z',
                    liftedFrom: '2999-02-01T00:00:00.000Z',
                },
            ]),
        ).toContain('Not available since 2026-01-01, again from 2999-02-01');
    });

    test('says each withdrawal, where one begins the day another is lifted', () => {
        const text = aMark([
            {
                reason: 'Dienst eingestellt',
                effectiveFrom: '2026-01-01T00:00:00.000Z',
                liftedFrom: '2999-02-01T00:00:00.000Z',
            },
            { reason: 'Gesetz', effectiveFrom: '2999-02-01T00:00:00.000Z', liftedFrom: null },
        ]);
        expect(text).toContain('Not available since 2026-01-01, again from 2999-02-01');
        expect(text).toContain('Reason: Dienst eingestellt');
        expect(text).toContain('Not available from 2999-02-01');
        expect(text).toContain('Reason: Gesetz');
    });

    test('keeps the reason as it was typed', () => {
        expect(
            aMark([
                {
                    reason: 'Kostet $& mehr',
                    effectiveFrom: '2026-01-01T00:00:00.000Z',
                    liftedFrom: null,
                },
            ]),
        ).toContain('Reason: Kostet $& mehr');
    });

    test('says nothing where nothing is withdrawn, or nobody said', () => {
        expect(aMark(undefined)).toBe('');
        const wrapper = mount(WithdrawnFeatureMark, { props: { featureKey: 'EXPORT' } });
        mounted.push(wrapper as VueWrapper);
        expect(wrapper.text()).toBe('');
    });
});
