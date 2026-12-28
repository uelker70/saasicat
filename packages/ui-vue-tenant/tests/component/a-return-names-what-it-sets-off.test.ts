// A tenant comes back while the period its ended subscription was charged for
// still runs: before it confirms, the dialog says what it pays today and why
// that is less than the price — the rest of the old period, with its days —,
// what of that rest lapses, what is settled on the old contract beside it, and
// where a plan has to wait, from which day it is open. Every amount and every
// day is one the server named; the dialog only writes them. A server that
// names none of it leaves the dialog as it is without.

import { afterEach, describe, expect, test } from 'vitest';
import type { OpenPeriodsWithDays } from '@saasicat/core';
import type { ReturnSetOffShape, SubscriptionReturnTermsShape } from '@saasicat/ui-vue';

import { DEFAULT_I18N_DE } from '../../src/default-i18n.js';
import {
    CONFIRM,
    PLANS,
    PREVIEW,
    RETURNED,
    TAKE_OUT,
    TERMS,
    aTenantThatCanComeBack,
    buttonIn,
    click,
    dialog,
    mountBanner,
    openAndChoose,
    unmountAll,
    type Answer,
} from './support/an-ended-tenant.js';

afterEach(unmountAll);

/**
 * 17 of the 31 days of a month at 49.00 are left: 26.87. Its moments fall on
 * days none of its named days is, so a sentence that wrote a moment would show.
 */
const SET_OFF: ReturnSetOffShape = {
    basis: 'newPeriod',
    daysRemainingInPeriod: 17,
    daysInPeriod: 31,
    periodStart: '2026-10-02T12:00:00.000Z',
    periodEnd: '2026-11-03T12:00:00.000Z',
    periodStartDays: { until: '2026-09-30', from: '2026-10-01' },
    periodEndDays: { until: '2026-10-31', from: '2026-11-01' },
    currentPriceNet: 49,
    targetPriceNet: 59,
    prorataDeltaNet: 32.13,
    rawDeltaNet: 32.13,
    isFree: false,
    remainderNet: 26.87,
};
/** Back on 59.00 with 26.87 set off: 32.13 is due, 38.23 with its tax. */
const SETTING_OFF = {
    ...TERMS,
    dueNet: 32.13,
    dueGross: 38.23,
    proration: SET_OFF,
    earlierContractNet: null,
} satisfies SubscriptionReturnTermsShape;
/** Back on 19.00, which 26.87 covers with 7.87 to spare. */
const COVERED = {
    ...SETTING_OFF,
    dueNet: 0,
    dueGross: null,
    proration: {
        ...SET_OFF,
        targetPriceNet: 19,
        prorataDeltaNet: 0,
        rawDeltaNet: -7.87,
        isFree: true,
    },
} satisfies SubscriptionReturnTermsShape;

const answering = (terms: object, extra: Record<string, Answer[]> = {}) =>
    aTenantThatCanComeBack({ [PREVIEW]: [[200, terms]], ...extra });

/** What the dialog says above its button once STANDARD is chosen, line by line. */
async function saidOf(terms: object, locale: 'en' | 'de' = 'en'): Promise<string[]> {
    const banner = await mountBanner(answering(terms).http, locale);
    await (locale === 'de'
        ? openAndChoose(banner, DEFAULT_I18N_DE.returnAction)
        : openAndChoose(banner));
    return linesSaid();
}
const linesSaid = () =>
    [...(dialog()?.querySelectorAll('.sp-dialog__terms p') ?? [])].map(
        (line) => line.textContent?.trim().split(/\s+/).join(' ') ?? '',
    );

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('before confirming, a tenant coming back inside a period charged reads', () => {
    test('the price, the rest set off with its days, what is due today, and that with its tax', async () => {
        expect((await saidOf(SETTING_OFF)).slice(0, 6)).toEqual([
            'Standard (Monthly): 59.00 € net/month',
            'Including VAT: 70.21 € per month',
            'Less the unused rest of your previous subscription to the end of 31.10.2026 (17 of 31 days): 26.87 €',
            'Due today: 32.13 €',
            'Due today including VAT: 38.23 €',
            'All amounts are net, plus 19 % VAT.',
        ]);
    });

    test('the same in German', async () => {
        const said = await saidOf(SETTING_OFF, 'de');

        expect(said).toContain(
            'Abzüglich des nicht genutzten Rests Ihres bisherigen Abonnements bis einschließlich 31.10.2026 (17 von 31 Tagen): 26.87 €',
        );
        expect(said).toContain('Heute fällig: 32.13 €');
        expect(said).toContain('Heute fällig mit Umsatzsteuer: 38.23 €');
    });

    test('that it pays nothing today, and what of the rest lapses, where the rest is more than the price', async () => {
        const said = await saidOf(COVERED);

        expect(said).toContain(
            'You pay nothing today for the first period: the rest of your previous subscription covers it.',
        );
        expect(said).toContain(
            'The rest is 7.87 € more than the price. That amount lapses; it is neither refunded nor credited.',
        );
        expect(said.join(' ')).not.toContain('Due today');
        expect(buttonIn(dialog(), CONFIRM)?.disabled).toBe(false);
    });

    test('the same in German', async () => {
        const said = await saidOf(COVERED, 'de');

        expect(said).toContain(
            'Für den ersten Zeitraum zahlen Sie heute nichts: Der Rest Ihres bisherigen Abonnements deckt ihn.',
        );
        expect(said).toContain(
            'Der Rest ist um 7.87 € höher als der Preis. Dieser Betrag verfällt; er wird weder erstattet noch gutgeschrieben.',
        );
    });

    test('that it pays nothing today and nothing of a loss, where the rest is the price to the cent', async () => {
        const exact = { ...SET_OFF, targetPriceNet: 26.87, prorataDeltaNet: 0, rawDeltaNet: 0 };
        const said = (await saidOf({ ...COVERED, proration: exact })).join(' ');

        expect(said).toContain('You pay nothing today for the first period');
        expect(said).not.toContain('lapses');
    });

    test('the whole price as due today, and nothing set off, where no period charged runs', async () => {
        const said = (
            await saidOf({ ...SETTING_OFF, dueNet: 59, dueGross: 70.21, proration: null })
        ).join(' ');

        expect(said).toContain('Due today: 59.00 €');
        expect(said).not.toContain('Less the unused rest');
        expect(said).not.toContain('lapses');
    });

    test('0 as due today on a plan that costs nothing, and no rest that would cover it', async () => {
        const free = { ...SETTING_OFF, price: 0, dueNet: 0, dueGross: null, proration: null };
        const said = (await saidOf(free)).join(' ');

        expect(said).toContain('Due today: 0.00 €');
        expect(said).not.toContain('You pay nothing today');
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('what is due today without a gross, where the server names none', async () => {
        const said = await saidOf({
            ...SETTING_OFF,
            dueGross: null,
            tax: { basis: 'decided', kind: 'small-business', rate: 0 },
        });

        expect(said).toContain('Due today: 32.13 €');
        expect(said.join(' ')).not.toContain('including VAT');
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('what the return settles on the contract that ended is said beside the amount due', () => {
    const SETTLED: Array<[string, number, 'en' | 'de', string]> = [
        [
            'owed again',
            13.44,
            'en',
            'On an invoice of its own we add 13.44 € net for your previous subscription: a price reduction there ends today.',
        ],
        [
            'owed again, in German',
            13.44,
            'de',
            'Auf einer eigenen Rechnung kommen 13.44 € netto für Ihr bisheriges Abonnement dazu: Eine Preisminderung dort endet heute.',
        ],
        [
            'in its favour',
            -9.8,
            'en',
            'On an invoice of its own we credit you 9.80 € net from your previous subscription.',
        ],
        [
            'in its favour, in German',
            -9.8,
            'de',
            'Auf einer eigenen Rechnung schreiben wir Ihnen 9.80 € netto aus Ihrem bisherigen Abonnement gut.',
        ],
    ];

    for (const [name, earlierContractNet, locale, sentence] of SETTLED) {
        test(`${name}: with its sign in words, and the amount due unchanged`, async () => {
            const said = await saidOf({ ...SETTING_OFF, earlierContractNet }, locale);

            expect(said).toContain(sentence);
            expect(said.join(' ')).toContain('32.13 €');
        });
    }

    for (const earlierContractNet of [null, 0]) {
        test(`nothing is said of ${earlierContractNet}`, async () => {
            const said = (await saidOf({ ...SETTING_OFF, earlierContractNet })).join(' ');

            expect(said).not.toContain('invoice of its own');
        });
    }
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('what nobody charged of the time before the return is said beside the amount due', () => {
    /** November, which no run charged; its moments fall on days none of its named days is. */
    const NOVEMBER: OpenPeriodsWithDays = {
        net: 49,
        from: '2026-11-02T12:00:00.000Z',
        until: '2026-12-03T12:00:00.000Z',
        addOns: null,
        fromDays: { until: '2026-10-31', from: '2026-11-01' },
        untilDays: { until: '2026-11-30', from: '2026-12-01' },
    };
    const OWING = { ...SETTING_OFF, dueNet: 59, proration: null, openPeriods: NOVEMBER };

    for (const [locale, due, sentence] of [
        [
            'en',
            'Due today: 59.00 €',
            'We have not yet charged you 49.00 € net for 1.11.2026 to 30.11.2026. We do so with the new subscription and invoice it separately.',
        ],
        [
            'de',
            'Heute fällig: 59.00 €',
            'Für die Zeit vom 1.11.2026 bis 30.11.2026 haben wir Ihnen 49.00 € netto noch nicht berechnet. Das holen wir mit dem neuen Abonnement nach und stellen es gesondert in Rechnung.',
        ],
    ] as const) {
        test(`with its days and as an invoice of its own, the amount due unchanged (${locale})`, async () => {
            const said = await saidOf(OWING, locale);

            expect(said).toContain(sentence);
            expect(said).toContain(due);
            expect(
                buttonIn(dialog(), locale === 'en' ? CONFIRM : DEFAULT_I18N_DE.returnConfirm)
                    ?.disabled,
            ).toBe(false);
        });
    }

    for (const [what, terms] of [
        ['nothing is still to charge', { ...OWING, openPeriods: null }],
        ['the server does not state it', SETTING_OFF],
    ] as const) {
        test(`is not said where ${what}`, async () => {
            expect((await saidOf(terms)).join(' ')).not.toContain('not yet charged');
        });
    }

    test('a change due before the end made first: says so, where the first invoice asks the same', async () => {
        const { http } = answering(OWING, {
            [TAKE_OUT]: [
                [
                    409,
                    {
                        code: 'TENANT_RETURN_PLAN_CHANGE_MADE',
                        message: '…',
                        preview: { ...OWING, openPeriods: null },
                    },
                ],
            ],
        });
        await openAndChoose(await mountBanner(http));
        expect(linesSaid().join(' ')).toContain('49.00 €');

        await click(buttonIn(dialog(), CONFIRM));

        const said = linesSaid();
        expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain(
            'Your plan has just been changed, because that change was due before your subscription ended. The time from its date to that end is charged at the new price, which this page did not show yet.',
        );
        expect(said).toContain('Due today: 59.00 €');
        expect(said.join(' ')).not.toContain('49.00 €');
    });
});

// @requirement SC-PRIC-121 — No return to a lower plan or a shorter rhythm inside a period charged
describe('a plan that has to wait for the period charged to end', () => {
    const WAITS = {
        code: 'TENANT_RETURN_CHARGED_PERIOD_RUNS',
        message: 'The period this account was last charged for is still running.',
        params: { availableFrom: '2026-11-01' },
        dayParams: ['availableFrom'],
    };
    const WAITING = {
        ...SETTING_OFF,
        blockers: [WAITS],
        price: null,
        dueNet: null,
        dueGross: null,
        proration: null,
    };

    test('is said with the day it is open from, names nothing due, and cannot be confirmed', async () => {
        const said = (await saidOf(WAITING)).join(' ');

        expect(dialog()?.querySelector('.sp-return__blockers')?.textContent).toContain(
            'Until it ends, you can subscribe to the same plan or a higher one, billed at least as long at a time. Every plan is open to you again from 1.11.2026.',
        );
        expect(said).not.toContain('Due today');
        expect(buttonIn(dialog(), CONFIRM)?.disabled).toBe(true);
    });

    test('the same in German', async () => {
        await saidOf(WAITING, 'de');

        expect(dialog()?.querySelector('.sp-return__blockers')?.textContent).toContain(
            'Ab dem 1.11.2026 steht Ihnen wieder jedes Paket offen.',
        );
    });

    test('gives way to the terms of a plan that does not, once that one is chosen', async () => {
        const higher = { ...PLANS[0], id: 'PREMIUM', name: 'Premium', monthlyNet: 99 };
        const { http } = answering(WAITING, {
            'GET /billing/plans': [[200, [...PLANS, higher]]],
            [PREVIEW]: [
                [200, WAITING],
                [200, { ...SETTING_OFF, plan: 'PREMIUM', dueNet: 72.13 }],
            ],
        });
        await openAndChoose(await mountBanner(http));
        const premium = [
            ...(dialog()?.querySelectorAll<HTMLButtonElement>('.sp-model') ?? []),
        ].find((card) => card.textContent?.includes('Premium'));

        await click(premium);

        expect(dialog()?.querySelector('.sp-return__blockers')).toBeNull();
        expect(linesSaid()).toContain('Due today: 72.13 €');
        expect(buttonIn(dialog(), CONFIRM)?.disabled).toBe(false);
    });

    test('found only on confirming: says so with the day, and shows the plan as it stands now', async () => {
        const { http } = answering(SETTING_OFF, {
            [PREVIEW]: [
                [200, SETTING_OFF],
                [200, WAITING],
            ],
            [TAKE_OUT]: [[409, WAITS]],
        });
        await openAndChoose(await mountBanner(http));

        await click(buttonIn(dialog(), CONFIRM));

        expect(dialog()?.querySelector('.sp-return__error')?.textContent).toContain(
            'open to you again from 1.11.2026',
        );
        expect(buttonIn(dialog(), CONFIRM)?.disabled).toBe(true);
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('confirming holds the server to the amount shown', () => {
    /** What confirming `terms` sends of the amount due; `'left out'` where it says nothing. */
    async function amountSent(terms: object): Promise<unknown> {
        const { http, calls } = answering(terms, { [TAKE_OUT]: [[201, RETURNED]] });
        await openAndChoose(await mountBanner(http));
        await click(buttonIn(dialog(), CONFIRM));
        const sent = calls.find((call) => call.key === TAKE_OUT)?.body;
        return typeof sent === 'object' && sent !== null && 'expectedDueNet' in sent
            ? sent.expectedDueNet
            : 'left out';
    }

    test('it sends what is due, net, and 0 where nothing is', async () => {
        expect(await amountSent(SETTING_OFF)).toBe(32.13);
        unmountAll();
        expect(await amountSent(COVERED)).toBe(0);
    });

    test('it sends that no amount was shown, where the installation keeps no account', async () => {
        const unaccounted = { ...SETTING_OFF, dueNet: null, dueGross: null, proration: null };

        expect(await amountSent(unaccounted)).toBeNull();
    });

    test('another amount by then: says so, shows the new one, and asks to confirm that', async () => {
        const overMidnight = {
            ...SETTING_OFF,
            dueNet: 33.71,
            dueGross: 40.11,
            proration: {
                ...SET_OFF,
                daysRemainingInPeriod: 16,
                remainderNet: 25.29,
                prorataDeltaNet: 33.71,
                rawDeltaNet: 33.71,
            },
        };
        const { http, calls } = answering(SETTING_OFF, {
            [TAKE_OUT]: [
                [409, { code: 'TENANT_RETURN_DUE_CHANGED', message: '…', preview: overMidnight }],
                [201, RETURNED],
            ],
        });
        await openAndChoose(await mountBanner(http));

        await click(buttonIn(dialog(), CONFIRM));

        expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain(
            'The amount due has changed since this page showed it. Please look at it again before you subscribe.',
        );
        const said = linesSaid();
        expect(said).toContain('Due today: 33.71 €');
        expect(said.join(' ')).toContain('(16 of 31 days): 25.29 €');
        expect(said.join(' ')).not.toContain('32.13');
        expect(
            calls.filter((call) => call.key === PREVIEW),
            'nothing asked again',
        ).toHaveLength(1);

        await click(buttonIn(dialog(), CONFIRM));
        expect(calls.filter((call) => call.key === TAKE_OUT).map((call) => call.body)).toEqual([
            expect.objectContaining({ expectedDueNet: 32.13 }),
            expect.objectContaining({ expectedDueNet: 33.71 }),
        ]);
        expect(dialog()).toBeNull();
    });
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('a server that names no amount due', () => {
    test('from before the fields: the price and the dates alone, and nothing sent of an amount', async () => {
        const { http, calls } = answering(TERMS, { [TAKE_OUT]: [[201, RETURNED]] });
        await openAndChoose(await mountBanner(http));

        expect(linesSaid()).toEqual([
            'Standard (Monthly): 59.00 € net/month',
            'Including VAT: 70.21 € per month',
            'All amounts are net, plus 19 % VAT.',
            'Starts on 20.10.2026; the first period runs to the end of 19.11.2026.',
            'Can be cancelled to the end of any period.',
            'Your data is then no longer deleted on 30.10.2026. The account can be changed again at once.',
        ]);
        await click(buttonIn(dialog(), CONFIRM));
        expect(calls.find((call) => call.key === TAKE_OUT)?.body).not.toHaveProperty(
            'expectedDueNet',
        );
    });

    test('from an installation that keeps no account: the price, and no figure as due', async () => {
        const said = (
            await saidOf({ ...SETTING_OFF, dueNet: null, dueGross: null, proration: null })
        ).join(' ');

        expect(said).toContain('59.00 € net/month');
        expect(said).not.toContain('Due today');
        expect(said).not.toContain('You pay nothing today');
    });
});
