// A trial that ran out becomes a paid subscription in one call: from when it
// is paid, on which plan, under which contract, what becomes of each add-on
// and what the subscriber is charged. Each case runs the service the platform
// composes and reads what it wrote.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BILLING_ERROR_CODES } from '@saasicat/core';

import { computeNextBundlePeriod } from '../dist/billing/index.js';

import {
    AN_HOUR_LATE,
    NEXT_MONTH,
    NEXT_YEAR,
    PLANS,
    TRIAL_ENDED,
    aTrial,
    agreedAt,
    booked,
    contractOn,
    planLine,
    refusalOf,
    scheduled,
    secondsAfter,
    trialOn,
} from './helpers/a-trial-to-convert.js';
import { discountLine, line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS, RENAMING, addOn } from './helpers/covered-add-ons.js';

const { basic, standard, business, monthly } = PLANS;
const { calendar, dms } = ADD_ONS;
const IN_THE_TRIAL = utc('2026-11-01');
const TWO_WEEKS_LATE = utc('2026-11-30');
const SIX_WEEKS_LATE = utc('2026-12-28');
const [NOT_FOUND, CONFLICT, UNPROCESSABLE] = [404, 409, 422];

/** A promo code redeemed in the trial: 10 % for three months. */
const code = {
    code: 'WELCOME10',
    valueType: 'PERCENT',
    value: 10,
    durationType: 'MONTHS',
    durationValue: 3,
    redeemedAt: IN_THE_TRIAL,
};

const STANDARD_MONTH = ['STANDARD', '2026-11-16', '2026-12-16', 49];
const CALENDAR_MONTH = ['Calendar', '2026-11-16', '2026-12-16', 10];

/** The lines of a contract, each as what it is for and its price. */
const linesOf = (contract) => contract.lineItems.map((one) => [one.titleSnapshot, one.priceNet]);
const agreementOf = ({ termsVersion, cancellationNoticeDays, agreedAt: at }) => ({
    termsVersion,
    cancellationNoticeDays,
    agreedAt: at,
});
const nets = (charges) => charges.map((charge) => charge.at(-1)).sort((a, b) => a - b);

/** The trial `world` describes, converted as `asked` says, with the answer beside it. */
async function converted(t, world, asked = {}) {
    const trial = await aTrial(t, world);
    const answer = await trial.convert(asked);
    return { ...trial, answer, contract: await trial.contractOf(answer) };
}

/** What the trial `world` describes is refused with — with nothing written. */
async function refused(t, world, asked = {}) {
    const trial = await aTrial(t, world);
    const before = await trial.stored();
    const refusal = await refusalOf(trial.convert(asked));
    assert.deepEqual(await trial.stored(), before);
    assert.deepEqual(trial.seen.audited, []);
    return refusal;
}

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('which trials are converted', () => {
    const cancelled = { canceledAt: utc('2026-11-05'), canceledEffectiveAt: TRIAL_ENDED };
    const landed = { canceledAt: utc('2026-12-01'), canceledEffectiveAt: utc('2026-12-16') };
    const now = utc('2027-01-04');
    const refusals = [
        ['no subscription', null, NOT_FOUND, 'SUBSCRIPTION_NOT_FOUND', { tenantId: 't1' }],
        [
            'a trial its tenant cancelled',
            trialOn(standard, cancelled),
            CONFLICT,
            'TRIAL_CANCELLED',
            { canceledEffectiveAt: TRIAL_ENDED.toISOString() },
        ],
        [
            'an active subscription that never was a trial',
            trialOn(standard, { status: 'ACTIVE', trialEndsAt: null }),
            CONFLICT,
            'SUBSCRIPTION_IS_NO_TRIAL',
            undefined,
        ],
        [
            'a subscription that waits for sales',
            trialOn(standard, { status: 'PENDING_SALES' }),
            CONFLICT,
            'SUBSCRIPTION_IS_NO_TRIAL',
            undefined,
        ],
        [
            'a subscription that converted and has ended',
            trialOn(standard, { status: 'ACTIVE', ...landed }),
            CONFLICT,
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: '2026-12-16T00:00:00.000Z' },
        ],
        [
            'a trial the application ended unbought',
            trialOn(standard, { status: 'CANCELED', ...cancelled }),
            CONFLICT,
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: TRIAL_ENDED.toISOString() },
        ],
        [
            'a subscription marked as ended, with no day recorded',
            trialOn(standard, { status: 'CANCELED' }),
            CONFLICT,
            'SUBSCRIPTION_ENDED',
            { canceledEffectiveAt: null },
        ],
        [
            'a trial that records no end',
            trialOn(standard, { trialEndsAt: null }),
            CONFLICT,
            'TRIAL_STILL_RUNNING',
            { trialEndsAt: null },
        ],
    ];
    for (const [what, subscription, status, code, params] of refusals) {
        test(`${what} is refused with ${code}, and nothing is written`, async (t) => {
            assert.equal(BILLING_ERROR_CODES[code], code);
            const bookings = subscription ? [booked(calendar)] : [];
            const refusal = await refused(t, { subscription, bookings }, { now });
            assert.deepEqual(refusal, [status, code, params]);
        });
    }

    test('a trial cancelled while it runs is refused as cancelled, since no later call converts it', async (t) => {
        const subscription = trialOn(standard, cancelled);
        const [, code] = await refused(t, { subscription }, { now: utc('2026-11-10') });
        assert.equal(code, 'TRIAL_CANCELLED');
    });

    test('a second before it ends, a trial is refused', async (t) => {
        const refusal = await refused(t, {}, { now: secondsAfter(TRIAL_ENDED, -1) });
        const trialEndsAt = TRIAL_ENDED.toISOString();
        assert.deepEqual(refusal, [CONFLICT, 'TRIAL_STILL_RUNNING', { trialEndsAt }]);
    });

    for (const [when, seconds] of [
        ['at the moment it ends', 0],
        ['a second after it ended', 1],
    ]) {
        test(`${when}, a trial converts, paid from its end`, async (t) => {
            const { answer, window } = await converted(
                t,
                {},
                { now: secondsAfter(TRIAL_ENDED, seconds) },
            );
            assert.deepEqual(answer.period, { start: TRIAL_ENDED, end: NEXT_MONTH });
            assert.deepEqual(window(), [TRIAL_ENDED, NEXT_MONTH]);
        });
    }

    const before = [
        ['active', {}],
        ['with a payment overdue', { status: 'PAST_DUE' }],
        ['cancelled for a later day', { canceledAt: now, canceledEffectiveAt: utc('2027-01-16') }],
    ];
    const paid = { currentPeriodStart: TRIAL_ENDED, currentPeriodEnd: NEXT_MONTH };
    // Named out of range on purpose: a repeated call is harmless whatever it names.
    const again = { now, from: utc('2026-10-01') };
    for (const [what, columns] of before) {
        test(`a trial converted before, ${what}, is answered with what stands`, async (t) => {
            const subscription = trialOn(standard, { status: 'ACTIVE', ...paid, ...columns });
            const trial = await aTrial(t, { subscription, contracts: [contractOn(standard)] });
            const stored = await trial.stored();
            assert.deepEqual(await trial.convert(again), {
                converted: false,
                period: { start: TRIAL_ENDED, end: NEXT_MONTH },
                contract: { outcome: 'kept', contractId: 'contract-1' },
                charges: [],
                addOnsEnded: [],
            });
            assert.deepEqual(await trial.stored(), stored);
            assert.deepEqual(trial.seen.audited, []);
        });
    }

    test('one converted before without a contract and without a period on record names neither', async (t) => {
        const subscription = trialOn(standard, { status: 'ACTIVE' });
        const { answer } = await converted(t, { subscription, keeps: { contracts: false } }, again);
        assert.equal(answer.period, null);
        assert.deepEqual(answer.contract, { outcome: 'none', contractId: null });
    });

    test('called twice, the second call writes nothing and names the contract and the period of the first', async (t) => {
        const trial = await aTrial(t, { bookings: [booked(calendar)] });
        const first = await trial.convert();
        const stored = await trial.stored();

        const second = await trial.convert({ now: secondsAfter(AN_HOUR_LATE, 60) });

        assert.equal(first.converted, true);
        assert.equal(first.contract.outcome, 'first');
        assert.deepEqual(second, {
            converted: false,
            period: first.period,
            contract: { outcome: 'kept', contractId: first.contract.contractId },
            charges: [],
            addOnsEnded: [],
        });
        assert.deepEqual(await trial.stored(), stored);
        assert.equal(trial.seen.audited.length, 1);
    });

    test('a tenant is converted alone: another’s call finds no subscription, and this one’s trial stands', async (t) => {
        const refusal = await refused(t, {}, { tenantId: 't2' });
        assert.deepEqual(refusal, [NOT_FOUND, 'SUBSCRIPTION_NOT_FOUND', { tenantId: 't2' }]);
    });
});

// @requirement SC-SUB-057 — A converted trial is paid from its end, or from a later start named or agreed
describe('from when a converted trial is paid', () => {
    const now = TWO_WEEKS_LATE;
    const range = { earliest: TRIAL_ENDED.toISOString(), latest: now.toISOString() };
    const named = [
        ['a second before the trial’s end', secondsAfter(TRIAL_ENDED, -1), false],
        ['the trial’s end', TRIAL_ENDED, true],
        ['a second after it', secondsAfter(TRIAL_ENDED, 1), true],
        ['a second before the call', secondsAfter(now, -1), true],
        ['the moment of the call', now, true],
        ['a second after the call', secondsAfter(now, 1), false],
    ];
    for (const [what, from, holds] of named) {
        test(`${what}, named by the application, ${holds ? 'holds' : 'is refused'}`, async (t) => {
            if (holds) {
                const { answer } = await converted(t, {}, { from, now });
                return assert.deepEqual(answer.period.start, from);
            }
            assert.deepEqual(await refused(t, {}, { from, now }), [
                CONFLICT,
                'TRIAL_CONVERSION_START_OUT_OF_RANGE',
                { from: from.toISOString(), ...range },
            ]);
        });
    }

    for (const [what, from, charge] of [
        ['from the trial’s end', undefined, STANDARD_MONTH],
        [
            'from the run where the application names it',
            now,
            ['STANDARD', '2026-11-30', '2026-12-30', 49],
        ],
    ]) {
        test(`two weeks late, it is paid ${what}, and its contract begins with it`, async (t) => {
            const { answer, contract, charged } = await converted(t, {}, { from, now });
            assert.deepEqual(charged(), [charge]);
            assert.deepEqual(contract.effectiveFrom, answer.period.start);
        });
    }

    const begins = utc('2026-11-20');
    const later = { contracts: [contractOn(standard, { effectiveFrom: begins })] };
    test('a contract that begins later holds the conversion back until its first moment', async (t) => {
        assert.deepEqual(await refused(t, later, { now: secondsAfter(begins, -1) }), [
            CONFLICT,
            'TRIAL_CONTRACT_NOT_BEGUN',
            { effectiveFrom: begins.toISOString() },
        ]);
    });
    for (const [when, asked, start] of [
        ['at its first moment', { now: begins }, begins],
        ['a second after it', { now: secondsAfter(begins, 1) }, begins],
        ['with a moment named before it', { now, from: utc('2026-11-18') }, begins],
        ['with a moment named after it', { now, from: utc('2026-11-25') }, utc('2026-11-25')],
    ]) {
        test(`a contract that begins later, converted ${when}, says from when it is paid`, async (t) => {
            const { answer } = await converted(t, later, asked);
            assert.deepEqual(answer.period.start, start);
            assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
        });
    }

    const replacedOn = utc('2026-11-25');
    const successor = contractOn(standard, { effectiveFrom: replacedOn });
    const replaced = { status: 'superseded', effectiveUntil: replacedOn };
    test('a contract that replaced one for the same plan since the trial ended defers nothing', async (t) => {
        const contracts = [contractOn(standard, replaced), successor];
        const { answer, charged } = await converted(t, { contracts }, { now });
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-2' });
        assert.deepEqual(charged(), [STANDARD_MONTH]);
    });

    test('a contract replaced since that was for another plan prices nothing before its successor', async (t) => {
        const contracts = [contractOn(business, replaced), successor];
        const { charged } = await converted(t, { contracts }, { now });
        assert.deepEqual(charged(), [['STANDARD', '2026-11-25', '2026-12-25', 49]]);
    });

    test('a contract replaced before it began agreed to nothing', async (t) => {
        const contracts = [
            contractOn(standard, { status: 'superseded', effectiveUntil: TRIAL_ENDED }),
            contractOn(standard, { effectiveFrom: begins }),
        ];
        const { answer } = await converted(t, { contracts }, { now });
        assert.deepEqual(answer.period.start, begins);
    });

    const endedOn = utc('2026-11-25');
    /** The contract of the trial's end, over at `effectiveUntil` as `status` says. */
    const overAt = (effectiveUntil, status = 'terminated', overrides = {}) =>
        contractOn(standard, { status, effectiveUntil, ...overrides });
    const refusedFrom = (effectiveUntil) => [
        CONFLICT,
        'TRIAL_CONTRACT_ENDED',
        { effectiveUntil: effectiveUntil.toISOString() },
    ];
    const aSecondIn = secondsAfter(TRIAL_ENDED, 1);
    for (const [what, contracts, until] of [
        ['ended by the operator', [overAt(endedOn)], endedOn],
        ['with a fixed end that has passed', [overAt(endedOn, 'active')], endedOn],
        ['over a second after paid time began', [overAt(aSecondIn)], aSecondIn],
        ['over at the moment of the call', [overAt(now, 'active')], now],
        [
            'followed by one that is over too, which names the later end',
            [
                overAt(utc('2026-11-20'), 'superseded'),
                overAt(endedOn, 'active', { effectiveFrom: utc('2026-11-20') }),
            ],
            endedOn,
        ],
        [
            'followed by one that has not begun',
            [overAt(endedOn), contractOn(standard, { effectiveFrom: utc('2026-12-10') })],
            endedOn,
        ],
        [
            'begun since the trial ended and over again',
            [overAt(endedOn, 'active', { effectiveFrom: utc('2026-11-20') })],
            endedOn,
        ],
    ]) {
        test(`a contract ${what} refuses the conversion, and nothing is written`, async (t) => {
            const world = { contracts, bookings: [booked(calendar)] };
            assert.deepEqual(await refused(t, world, { now }), refusedFrom(until));
        });
    }

    for (const [what, contracts, from, start] of [
        [
            'over as paid time begins',
            [overAt(TRIAL_ENDED, 'active', { effectiveFrom: IN_THE_TRIAL })],
        ],
        [
            'over in the trial',
            [overAt(utc('2026-11-12'), 'terminated', { effectiveFrom: IN_THE_TRIAL })],
        ],
        ['that ended, once its end is named as the start', [overAt(endedOn)], endedOn, endedOn],
        [
            'whose fixed end passed, once it is named as the start',
            [overAt(endedOn, 'active')],
            endedOn,
            endedOn,
        ],
    ]) {
        test(`beside a contract ${what}, a first one is written from the start of paid time`, async (t) => {
            const trial = await converted(t, { contracts }, { from, now });
            const { answer, contract } = trial;
            assert.equal(answer.contract.outcome, 'first');
            assert.deepEqual(answer.period.start, start ?? TRIAL_ENDED);
            assert.deepEqual(contract.effectiveFrom, answer.period.start);
            const [before] = await trial.contracts();
            assert.deepEqual(before.effectiveUntil, contracts[0].effectiveUntil);
            assert.deepEqual(nets(trial.charged()), [49]);
        });
    }

    test('a second before the end of its contract is named as the start, it is refused all the same', async (t) => {
        const asked = { now, from: secondsAfter(endedOn, -1) };
        assert.deepEqual(
            await refused(t, { contracts: [overAt(endedOn)] }, asked),
            refusedFrom(endedOn),
        );
    });

    test('a contract with a fixed end that still runs stays', async (t) => {
        const contracts = [overAt(secondsAfter(now, 1), 'active')];
        const { answer } = await converted(t, { contracts }, { now });
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
    });

    test('a contract that ended before the one running now began holds nothing back', async (t) => {
        const contracts = [
            overAt(utc('2026-11-20')),
            contractOn(standard, { effectiveFrom: endedOn }),
        ];
        const { answer } = await converted(t, { contracts }, { now });
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-2' });
    });
});

describe('the first paid period of a converted trial', () => {
    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('without a contract the first is written, and one month is charged', async (t) => {
        const { account, answer, contract, charged } = await converted(t, {});
        assert.deepEqual(answer, {
            converted: true,
            period: { start: TRIAL_ENDED, end: NEXT_MONTH },
            contract: { outcome: 'first', contractId: contract.id },
            charges: account.ledger.rows,
            addOnsEnded: [],
        });
        const { status, plan, billingCycle, billingTimeZone, planVersion } = account.subscription;
        assert.deepEqual(
            [status, plan, billingCycle, billingTimeZone, planVersion.id],
            ['ACTIVE', 'STANDARD', 'MONTHLY', 'UTC', 'pv-standard'],
        );
        assert.deepEqual([contract.effectiveFrom, contract.effectiveUntil], [TRIAL_ENDED, null]);
        assert.equal(contract.originalPlanVersionId, 'pv-standard');
        assert.deepEqual(linesOf(contract), [['Standard', 49]]);
        assert.deepEqual(charged(), [STANDARD_MONTH]);
    });

    const monthEnds = [
        ['UTC', '2027-01-31T00:00:00.000Z', '2027-02-28T00:00:00.000Z'],
        // Half past midnight on the 31st in Berlin, the 30th in UTC.
        ['Europe/Berlin', '2027-01-30T23:30:00.000Z', '2027-02-27T23:30:00.000Z'],
    ];
    for (const [timeZone, endedAt, until] of monthEnds) {
        test(`a trial that ends on 31 January in ${timeZone} is billed to 28 February, its add-on with it`, async (t) => {
            const trialEndsAt = new Date(endedAt);
            const world = {
                subscription: trialOn(standard, { trialEndsAt }),
                bookings: [booked(calendar)],
                timeZone,
            };
            const trial = await converted(t, world, { now: trialEndsAt });
            const days = [trialEndsAt, new Date(until)];
            assert.deepEqual(trial.window(), days);
            assert.equal(trial.account.subscription.billingTimeZone, timeZone);
            assert.deepEqual(trial.periods(), [['booking-bv-calendar', ...days]]);
        });
    }

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('a promo code the offer took runs on under another plan, and is not taken a second time', async (t) => {
        const promoCode = { ...code, resolvedAmountNet: 4.9 };
        const agreed = contractOn(standard, { lines: [discountLine(4.9, { promoCode })] });
        const { contract } = await converted(t, {
            code,
            subscription: trialOn(business),
            contracts: [{ ...agreed, promoCodeSnapshots: [promoCode] }],
        });
        assert.deepEqual(linesOf(contract), [
            ['Business', 89],
            ['WELCOME10', -4.9],
        ]);
        assert.deepEqual(contract.promoCodeSnapshots, [promoCode]);
    });

    // @requirement SC-PROMO-033 — A code redeemed without an offer is in the contracts written after it while it runs
    test('a promo code redeemed in the trial without an offer is taken off the first month', async (t) => {
        const { contract, charged } = await converted(t, { code });
        assert.deepEqual(
            contract.lineItems.map((one) => [one.kind, one.sourceKey, one.priceNet]),
            [
                ['plan', 'STANDARD', 49],
                ['discount', 'WELCOME10', -4.9],
            ],
        );
        assert.deepEqual(nets(charged()), [-4.9, 49]);
    });
});

// @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
describe('the plan a converted trial is paid on', () => {
    test('a contract from an offer stays as agreed, its discount with it', async (t) => {
        const promotions = [{ id: 'p', type: 'intro', value: 2, resolvedAmountNet: 20 }];
        const contracts = [contractOn(standard, { lines: [discountLine(20, { promotions })] })];
        const { answer, charged, contracts: all } = await converted(t, { contracts });
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
        assert.equal((await all()).length, 1);
        assert.deepEqual(nets(charged()), [-20, 49]);
    });

    test('changed in the trial, it is the only one charged, under a successor of the contract', async (t) => {
        const world = { subscription: trialOn(business), contracts: [contractOn(standard)] };
        const { answer, contract, contracts, charged } = await converted(t, world);
        assert.equal(answer.contract.outcome, 'replaced');
        const [previous] = await contracts();
        assert.deepEqual(
            [previous.status, previous.effectiveFrom, previous.effectiveUntil],
            ['superseded', TRIAL_ENDED, TRIAL_ENDED],
        );
        assert.deepEqual(contract.effectiveFrom, TRIAL_ENDED);
        assert.deepEqual(agreementOf(contract), agreementOf(previous));
        assert.deepEqual(linesOf(contract), [['Business', 89]]);
        assert.deepEqual(charged(), [['BUSINESS', '2026-11-16', '2026-12-16', 89]]);
    });

    for (const [when, from] of [
        ['from the trial’s end', TRIAL_ENDED],
        ['from the run an hour later', AN_HOUR_LATE],
    ]) {
        test(`changed in the trial, it keeps the promotion the offer agreed, paid ${when}`, async (t) => {
            const promotions = [{ id: 'p', type: 'intro', value: 2, resolvedAmountNet: 20 }];
            const agreed = contractOn(standard, { lines: [discountLine(20, { promotions })] });
            const world = {
                subscription: trialOn(business),
                contracts: [{ ...agreed, promotionSnapshots: promotions }],
            };
            const { contract, charged } = await converted(t, world, { from });
            assert.deepEqual(nets(charged()), [-20, 89]);
            assert.equal(contract.priceSnapshot.totalNet, 69);
            assert.deepEqual(contract.promotionSnapshots, promotions);
        });
    }

    const promotion = (resolvedAmountNet, appliesTo = [standard.key]) => ({
        id: `promotion-${appliesTo}`,
        type: 'intro',
        value: 2,
        resolvedAmountNet,
        appliesTo,
    });
    const codeOf = (resolvedAmountNet) => ({
        code: 'WELCOME',
        durationType: 'MONTHS',
        durationValue: 3,
        resolvedAmountNet,
    });
    const onCalendar = promotion(10, [calendar.bundleKey]);
    const discounts = [
        ['a cent less than the plan costs', { promotions: [promotion(18.99)] }, [], 18.99, 0.01],
        ['what the plan costs', { promotions: [promotion(19)] }, [], 19, 0],
        ['a cent more than the plan costs', { promotions: [promotion(19.01)] }, [], 19, 0],
        [
            'a promotion and a code',
            { promotions: [promotion(10)], promoCode: codeOf(15) },
            [],
            19,
            0,
        ],
        ['more than the plan, beside an add-on', { promoCode: codeOf(20) }, [calendar], 19, 10],
        [
            'a promotion on the plan and one on the add-on',
            { promotions: [promotion(20), onCalendar] },
            [calendar],
            29,
            0,
        ],
    ];
    for (const [what, agreed, addOns, off, total] of discounts) {
        test(`moved to a plan at 19, its contract takes ${off} off for ${what}`, async (t) => {
            const agreedNet = [...(agreed.promotions ?? []), agreed.promoCode ?? []]
                .flat()
                .reduce((sum, one) => sum + one.resolvedAmountNet, 0);
            const { contract } = await converted(t, {
                subscription: trialOn(basic),
                contracts: [contractOn(standard, { lines: [discountLine(agreedNet, agreed)] })],
                bookings: addOns.map((addOn) => booked(addOn)),
            });
            const { discountNet, totalNet } = contract.priceSnapshot;
            assert.deepEqual([discountNet, totalNet], [off, total]);
            // The account reads each period's discount from what was agreed,
            // which stays whole.
            const { metadata } = contract.lineItems.find((one) => one.kind === 'discount');
            assert.equal(metadata.discountNet, off);
            assert.deepEqual(metadata.promotionSnapshots, agreed.promotions ?? []);
            assert.deepEqual(metadata.promoCodeSnapshot, agreed.promoCode ?? null);
        });
    }

    test('a discount an application wrote itself takes no more than the plan either, and is charged so', async (t) => {
        const own = line('discount', 'goodwill', -20);
        const { contract, charged } = await converted(t, {
            subscription: trialOn(basic),
            contracts: [contractOn(standard, { lines: [own] })],
        });
        assert.equal(contract.priceSnapshot.totalNet, 0);
        assert.deepEqual(nets(charged()), [-19, 19]);
    });

    test('a code redeemed beside a promotion agreed leaves the promotion the rest of the plan', async (t) => {
        const { contract } = await converted(t, {
            subscription: trialOn(basic),
            contracts: [
                contractOn(standard, {
                    lines: [discountLine(18, { promotions: [promotion(18)] })],
                }),
            ],
            code: { ...code, redeemedAt: utc('2026-11-12') },
        });
        assert.deepEqual(
            contract.lineItems.slice(1).map((one) => [one.sourceKey, one.priceNet]),
            [
                ['WELCOME10', -1.9],
                ['promotion-STANDARD', -17.1],
            ],
        );
        assert.equal(contract.priceSnapshot.totalNet, 0);
    });

    const free = discountLine(10, { promotions: [onCalendar] });
    const named = contractOn(standard, { addOns: [calendar], lines: [free] });
    const writtenAgain = contractOn(standard, { lines: [{ ...free, priceNet: 0 }] });
    for (const [what, contracts] of [
        ['the contract it takes the place of', [named]],
        [
            'one before that alone',
            [{ ...named, status: 'superseded', effectiveUntil: named.effectiveFrom }, writtenAgain],
        ],
    ]) {
        test(`a promotion on an add-on that went takes nothing off the plan, where ${what} names it`, async (t) => {
            const { contract, charged } = await converted(t, {
                subscription: trialOn(basic),
                contracts,
            });
            const { discountNet, totalNet } = contract.priceSnapshot;
            assert.deepEqual([discountNet, totalNet], [0, 19]);
            assert.deepEqual(nets(charged()), [19]);
        });
    }

    describe('what was derived from a line of the contract it takes the place of', () => {
        const derived = (sourceKey, net, metadata, overrides = {}) =>
            line('discount', sourceKey, -net, {
                metadata: { generated: true, ...metadata },
                ...overrides,
            });
        const held = (net, heldFor) =>
            derived('retirement-hold:r-1', net, {
                source: 'retirement',
                priceHold: {
                    retirementId: 'r-1',
                    until: NEXT_YEAR.toISOString(),
                    resolvedAmountNet: net,
                    ...heldFor,
                },
            });
        const reduced = (net, key, booking = null, overrides = {}) =>
            derived(
                `feature-withdrawal:w-1:${booking ?? `plan:${key}`}`,
                net,
                {
                    source: 'feature-withdrawal',
                    reduction: {
                        withdrawalId: 'w-1',
                        line: booking ? 'bundle' : 'plan',
                        key,
                        subscriptionBundleId: booking,
                        amountNet: net,
                    },
                },
                overrides,
            );
        const onCalendar = {
            subscriptionBundleId: `booking-${calendar.id}`,
            bundleVersionId: calendar.id,
        };
        const onDms = { ...onCalendar, bundleVersionId: dms.id };
        const earlier = { ...standard, id: 'pv-standard-0' };
        const standardYearly = {
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: TRIAL_ENDED,
        };
        const running = [booked(calendar)];
        const over = [
            booked(calendar, { canceledAt: IN_THE_TRIAL, canceledEffectiveAt: IN_THE_TRIAL }),
        ];
        const ofTheCalendar = reduced(4, calendar.bundleKey, onCalendar.subscriptionBundleId);

        // [what, the line, the plan of the contract, the trial, its bookings, whether it is repeated]
        const cases = [
            [
                'a reduction of the plan left',
                reduced(5, 'STANDARD'),
                standard,
                trialOn(basic),
                [],
                false,
            ],
            [
                'a reduction of the plan, on its next version',
                reduced(5, 'STANDARD'),
                earlier,
                trialOn(),
                [],
                true,
            ],
            [
                'a reduction of the plan by the month, now paid by the year',
                reduced(5, 'STANDARD'),
                standard,
                trialOn(standard, standardYearly),
                [],
                false,
            ],
            [
                'a price held on the plan left',
                held(9, { planVersionId: standard.id }),
                standard,
                trialOn(basic),
                [],
                false,
            ],
            [
                'a price held on the version left',
                held(9, { planVersionId: earlier.id }),
                earlier,
                trialOn(),
                [],
                false,
            ],
            [
                'a price held on the version paid for, in another rhythm',
                held(9, { planVersionId: standard.id }),
                standard,
                trialOn(standard, standardYearly),
                [],
                true,
            ],
            [
                'a price held on an add-on that runs',
                held(3, onCalendar),
                standard,
                trialOn(basic),
                running,
                true,
            ],
            [
                'a price held on an add-on that ended',
                held(3, onCalendar),
                standard,
                trialOn(basic),
                over,
                false,
            ],
            [
                'a price held on another version of an add-on',
                held(3, onDms),
                standard,
                trialOn(basic),
                running,
                false,
            ],
            [
                'a reduction of an add-on that runs',
                ofTheCalendar,
                standard,
                trialOn(basic),
                running,
                true,
            ],
            [
                'a reduction of an add-on that ended',
                ofTheCalendar,
                standard,
                trialOn(basic),
                over,
                false,
            ],
        ];
        for (const [what, given, plan, subscription, bookings, isRepeated] of cases) {
            test(`${what} is ${isRepeated ? '' : 'not '}repeated`, async (t) => {
                const contracts = [contractOn(plan, { lines: [given] })];
                const featureKey = given === ofTheCalendar ? 'CALENDAR' : 'DASH';
                const withdrawn = [{ id: 'w-1', featureKey }];
                const world = { subscription, contracts, bookings, withdrawn };
                const { contract } = await converted(t, world);
                assert.deepEqual(
                    contract.lineItems
                        .filter((one) => one.kind === 'discount')
                        .map((one) => [one.sourceKey, one.priceNet]),
                    isRepeated ? [[given.sourceKey, given.priceNet]] : [],
                );
            });
        }

        test('a price held on an add-on is charged, and comes off the add-on beside a plan that costs nothing', async (t) => {
            const { contract, charged } = await converted(t, {
                subscription: trialOn(basic),
                contracts: [
                    contractOn(standard, {
                        addOns: [calendar],
                        lines: [
                            discountLine(19, { promotions: [promotion(19)] }),
                            held(3, onCalendar),
                        ],
                    }),
                ],
                bookings: running,
            });
            const { discountNet, totalNet } = contract.priceSnapshot;
            assert.deepEqual([discountNet, totalNet], [22, 7]);
            assert.deepEqual(nets(charged()), [-19, -3, 10, 19]);
        });
    });

    test('a yearly discount takes no more than the month its trial converts into', async (t) => {
        const yearly = {
            ...discountLine(100, { promotions: [promotion(100)] }),
            billingCycle: 'yearly',
        };
        const { contract } = await converted(t, {
            contracts: [contractOn(standard, { cycle: 'YEARLY', lines: [yearly] })],
        });
        assert.deepEqual(
            [contract.priceSnapshot.discountNet, contract.priceSnapshot.totalNet],
            [49, 0],
        );
    });

    test('a contract in force since the sign-up is succeeded at the start of paid time', async (t) => {
        const contracts = [contractOn(standard, { effectiveFrom: IN_THE_TRIAL })];
        const asked = { now: TWO_WEEKS_LATE, from: TWO_WEEKS_LATE };
        const trial = await converted(t, { subscription: trialOn(business), contracts }, asked);
        const [previous, next] = await trial.contracts();
        assert.deepEqual(previous.effectiveUntil, TWO_WEEKS_LATE);
        assert.deepEqual([next.id, next.effectiveFrom], [trial.contract.id, TWO_WEEKS_LATE]);
    });

    // @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
    describe('what a contract in force since the sign-up agreed to is taken off', () => {
        const inForce = (lines, overrides = {}) =>
            contractOn(standard, { effectiveFrom: IN_THE_TRIAL, lines, ...overrides });
        const promoted = (net, months = 3, on = [standard.key]) =>
            discountLine(net, { promotions: [{ ...promotion(net, on), value: months }] });
        const heldFor = (net, planVersionId) =>
            line('discount', 'retirement-hold:r-1', -net, {
                metadata: {
                    generated: true,
                    priceHold: {
                        retirementId: 'r-1',
                        planVersionId,
                        until: NEXT_YEAR.toISOString(),
                        resolvedAmountNet: net,
                    },
                },
            });
        const promoCode = codeOf(5);
        const PLAN_OFF = 'promotion-STANDARD';
        const over = { canceledAt: IN_THE_TRIAL, canceledEffectiveAt: IN_THE_TRIAL };

        // [what, the trial and its contracts, what the contract names, its total]
        const cases = [
            [
                'a promotion, on a larger plan',
                { subscription: trialOn(business), contracts: [inForce([promoted(20)])] },
                { [PLAN_OFF]: -20 },
                69,
            ],
            [
                'no more of it than the plan costs',
                { subscription: trialOn(basic), contracts: [inForce([promoted(20)])] },
                { [PLAN_OFF]: -19 },
                0,
            ],
            [
                'a code recorded there, once',
                {
                    subscription: trialOn(business),
                    contracts: [inForce([discountLine(5, { promoCode })])].map((one) => ({
                        ...one,
                        promoCodeSnapshots: [promoCode],
                    })),
                    code: { ...code, code: promoCode.code },
                },
                { WELCOME: -5 },
                84,
            ],
            [
                'a promotion on an add-on that runs',
                {
                    subscription: trialOn(business),
                    contracts: [inForce([promoted(4, 3, [calendar.bundleKey])])],
                    bookings: [booked(calendar)],
                },
                { 'promotion-CALENDAR': -4 },
                95,
            ],
            [
                'none on an add-on that ended',
                {
                    subscription: trialOn(business),
                    contracts: [
                        inForce([promoted(4, 3, [calendar.bundleKey])], { addOns: [calendar] }),
                    ],
                    bookings: [booked(calendar, over)],
                },
                {},
                89,
            ],
            [
                'no price held on the version left',
                {
                    subscription: trialOn(business),
                    contracts: [inForce([heldFor(9, standard.id)])],
                },
                {},
                89,
            ],
            [
                'nothing where it ended in the trial',
                {
                    subscription: trialOn(business),
                    contracts: [
                        inForce([promoted(20)], {
                            status: 'terminated',
                            effectiveUntil: utc('2026-11-11'),
                        }),
                    ],
                },
                {},
                89,
            ],
            [
                'a promotion beside that of an offer concluded for the end of the trial',
                {
                    subscription: trialOn(business),
                    contracts: [
                        inForce([discountLine(5, { promoCode })], {
                            status: 'superseded',
                            effectiveUntil: TRIAL_ENDED,
                        }),
                        contractOn(standard, { lines: [promoted(20)] }),
                    ],
                },
                { WELCOME: -5, [PLAN_OFF]: -20 },
                64,
            ],
            [
                'one that the offer after it repeats, once',
                {
                    subscription: trialOn(business),
                    contracts: [
                        inForce([promoted(20)], {
                            status: 'superseded',
                            effectiveUntil: TRIAL_ENDED,
                        }),
                        contractOn(standard, { lines: [promoted(20)] }),
                    ],
                },
                { [PLAN_OFF]: -20 },
                69,
            ],
        ];
        for (const [what, world, names, total] of cases) {
            test(`${what}: ${total}`, async (t) => {
                const { contract, charged } = await converted(t, world);
                const asked = nets(charged()).reduce((sum, net) => sum + net, 0);
                assert.equal(asked, total, 'the account');
                assert.equal(contract.priceSnapshot.totalNet, total, 'the contract');
                const discounts = contract.lineItems.filter((one) => one.kind === 'discount');
                assert.deepEqual(
                    Object.fromEntries(discounts.map((one) => [one.sourceKey, one.priceNet])),
                    names,
                );
                assert.equal(discounts.length, Object.keys(names).length);
            });
        }
    });

    test('a contract for another version of the plan is succeeded too', async (t) => {
        const contracts = [contractOn({ ...standard, id: 'pv-standard-0', monthlyNet: 39 })];
        const { answer, charged } = await converted(t, { contracts });
        assert.equal(answer.contract.outcome, 'replaced');
        assert.deepEqual(charged(), [STANDARD_MONTH]);
    });

    test('a contract whose plan line names no version stays', async (t) => {
        const contracts = [contractOn(standard, { lineItems: [line('plan', 'STANDARD', 49)] })];
        const { answer } = await converted(t, { contracts });
        assert.equal(answer.contract.outcome, 'kept');
    });

    // Agreed to after the contract, so for the whole of what follows it.
    const pendingAgreement = agreedAt(utc('2026-11-12'));
    const landsOn = [
        ['the trial’s end', TRIAL_ENDED],
        ['a day the trial was shortened from', utc('2026-11-20')],
    ];
    for (const [what, pendingEffectiveAt] of landsOn) {
        test(`a smaller plan scheduled in the trial for ${what} is the only one charged`, async (t) => {
            const { account, contract, charged } = await converted(t, {
                subscription: trialOn(
                    standard,
                    scheduled(basic, { pendingEffectiveAt, pendingAgreement }),
                ),
                contracts: [contractOn(standard)],
            });
            const {
                plan,
                planVersion,
                pendingPlan,
                pendingEffectiveAt: lands,
            } = account.subscription;
            assert.deepEqual(
                [plan, planVersion.id, pendingPlan, lands],
                ['BASIC', 'pv-basic', null, null],
            );
            assert.deepEqual(linesOf(contract), [['Basic', 19]]);
            assert.deepEqual(agreementOf(contract), pendingAgreement);
            assert.deepEqual(charged(), [['BASIC', '2026-11-16', '2026-12-16', 19]]);
        });
    }

    test('a scheduled change that names no version binds the one on sale', async (t) => {
        const change = scheduled(basic, { pendingChangeVersionId: null });
        const { account, contract } = await converted(t, {
            subscription: trialOn(standard, change),
        });
        assert.equal(account.subscription.planVersion.id, 'pv-basic');
        assert.equal(contract.originalPlanVersionId, 'pv-basic');
    });

    test('a scheduled change of rhythm keeps the version bound, and the new rhythm its own days of notice', async (t) => {
        const yearly = {
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: TRIAL_ENDED,
        };
        const { account, contract, charged } = await converted(t, {
            subscription: trialOn(standard, yearly),
            contracts: [contractOn(standard)],
        });
        const { planVersion, billingCycle } = account.subscription;
        assert.deepEqual([planVersion.id, billingCycle], ['pv-standard', 'YEARLY']);
        assert.equal(contract.cancellationNoticeDays, 90);
        assert.deepEqual(charged(), [['STANDARD', '2026-11-16', '2027-11-16', 490]]);
    });
});

describe('the add-ons of a converted trial', () => {
    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('one booked in the trial is in the first contract, and on the invoice of the plan', async (t) => {
        const { account, answer, contract, charged } = await converted(t, {
            bookings: [booked(calendar)],
        });
        assert.equal(answer.contract.outcome, 'first');
        assert.deepEqual(linesOf(contract), [
            ['Standard', 49],
            ['Calendar', 10],
        ]);
        assert.deepEqual(contract.originalBundleVersionIds, ['bv-calendar']);
        assert.deepEqual([...contract.entitlementSnapshot.features].sort(), ['CALENDAR', 'DASH']);
        assert.deepEqual(agreementOf(contract), agreedAt(utc('2026-11-12')));
        assert.deepEqual(charged(), [STANDARD_MONTH, CALENDAR_MONTH]);
        // One invoice is one contract and one moment.
        const invoices = new Set(
            account.ledger.rows.map((row) => `${row.contractId}@${row.bookedAt.toISOString()}`),
        );
        assert.equal(invoices.size, 1);
    });

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('beside a contract with a discount, all three are on one invoice, and the discount runs on', async (t) => {
        const promotions = [{ id: 'p', type: 'intro', value: 6, resolvedAmountNet: 20 }];
        const contracts = [contractOn(standard, { lines: [discountLine(20, { promotions })] })];
        const { answer, contract, charged } = await converted(t, {
            contracts,
            bookings: [booked(calendar)],
        });
        assert.equal(answer.contract.outcome, 'replaced');
        assert.deepEqual(contract.effectiveFrom, TRIAL_ENDED);
        assert.deepEqual(
            contract.lineItems.map((one) => [one.kind, one.priceNet]),
            [
                ['plan', 49],
                ['discount', -20],
                ['bundle', 10],
            ],
        );
        assert.equal(contract.priceSnapshot.totalNet, 39);
        assert.deepEqual(nets(charged()), [-20, 10, 49]);
    });

    const taxed = (contract) => ({
        ...contract,
        priceSnapshot: { ...contract.priceSnapshot, vatRate: 16 },
    });
    for (const [what, effectiveFrom, rate] of [
        ['in force since the sign-up keeps the rate it agreed', IN_THE_TRIAL, 16],
        ['that begins with paid time takes the rate of the file', TRIAL_ENDED, 19],
    ]) {
        test(`a contract ${what}, continued from the start of paid time`, async (t) => {
            const { contract, contracts } = await converted(t, {
                contracts: [taxed(contractOn(standard, { effectiveFrom }))],
                bookings: [booked(calendar)],
            });
            const [previous] = await contracts();
            assert.deepEqual(previous.effectiveUntil, TRIAL_ENDED);
            assert.deepEqual(contract.effectiveFrom, TRIAL_ENDED);
            assert.deepEqual(
                contract.lineItems.map((one) => one.taxRate),
                [rate, rate],
            );
        });
    }

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('one is priced beside the plan paid for, not beside the one the trial was on', async (t) => {
        const cheaper = [{ planId: 'BUSINESS', monthlyNet: '6.00', yearlyNet: null }];
        const { charged } = await converted(t, {
            subscription: trialOn(standard, scheduled(business)),
            bookings: [booked(calendar)],
            versions: [{ ...calendar, pricingOverrides: cheaper }],
        });
        assert.deepEqual(nets(charged()), [6, 89]);
    });

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('a contract that names each of them stays, at the price it agreed whatever the catalogue asks', async (t) => {
        const noLongerPriced = { ...calendar, monthlyNet: null };
        const { answer, charged } = await converted(t, {
            contracts: [contractOn(standard, { addOns: [calendar] })],
            bookings: [booked(calendar)],
            versions: [noLongerPriced],
        });
        assert.equal(answer.contract.outcome, 'kept');
        assert.deepEqual(charged(), [STANDARD_MONTH, CALENDAR_MONTH]);
    });

    test('a contract whose add-on line names no version stays, rather than naming the add-on twice', async (t) => {
        const contracts = [contractOn(standard, { lines: [line('bundle', 'CALENDAR', 10)] })];
        const { answer } = await converted(t, { contracts, bookings: [booked(calendar)] });
        assert.equal(answer.contract.outcome, 'kept');
    });

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('a monthly one beside a yearly plan is billed by the month', async (t) => {
        const { window, periods, charged } = await converted(t, {
            subscription: trialOn(standard, { billingCycle: 'YEARLY' }),
            bookings: [booked(calendar)],
        });
        assert.deepEqual(window(), [TRIAL_ENDED, NEXT_YEAR]);
        assert.deepEqual(periods(), [['booking-bv-calendar', TRIAL_ENDED, NEXT_MONTH]]);
        assert.deepEqual(charged(), [
            ['STANDARD', '2026-11-16', '2027-11-16', 490],
            CALENDAR_MONTH,
        ]);
    });

    test('six weeks late, the first month is charged at once and the second by the renewal, each once', async (t) => {
        const booking = booked(calendar);
        const trial = await converted(t, { bookings: [booking] }, { now: SIX_WEEKS_LATE });
        assert.deepEqual(trial.window(), [TRIAL_ENDED, NEXT_MONTH]);
        const plan = {
            billingCycle: 'MONTHLY',
            billingAnchorDay: 16,
            billingTimeZone: 'UTC',
            endsAt: null,
            currentPeriodStart: TRIAL_ENDED,
            currentPeriodEnd: NEXT_MONTH,
        };
        const joined = computeNextBundlePeriod(booking, plan, TRIAL_ENDED);
        assert.deepEqual(trial.periods(), [
            [booking.id, joined.currentPeriodStart, joined.currentPeriodEnd],
        ]);
        assert.deepEqual(trial.charged(), [STANDARD_MONTH, CALENDAR_MONTH]);

        await trial.account.renew(SIX_WEEKS_LATE);
        await trial.account.renew(SIX_WEEKS_LATE);

        assert.deepEqual(trial.charged(), [
            STANDARD_MONTH,
            CALENDAR_MONTH,
            ['STANDARD', '2026-12-16', '2027-01-16', 49],
            ['Calendar', '2026-12-16', '2027-01-16', 10],
        ]);
    });

    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    test('one booked after the trial ended is paid from its booking, not from before it', async (t) => {
        const startedAt = utc('2026-12-01');
        const { periods, charged } = await converted(
            t,
            { bookings: [booked(calendar, { startedAt })] },
            { now: SIX_WEEKS_LATE },
        );
        assert.deepEqual(periods(), [['booking-bv-calendar', startedAt, NEXT_MONTH]]);
        // Fifteen of the thirty days to the plan's next day.
        assert.deepEqual(charged()[1], ['Calendar', '2026-12-01', '2026-12-16', 5]);
    });

    test('one booked after the plan’s first period ended runs to the plan’s next day', async (t) => {
        const startedAt = utc('2026-12-20');
        const { periods } = await converted(
            t,
            { bookings: [booked(calendar, { startedAt })] },
            { now: SIX_WEEKS_LATE },
        );
        assert.deepEqual(periods(), [['booking-bv-calendar', startedAt, utc('2027-01-16')]]);
    });

    const period = { currentPeriodStart: TRIAL_ENDED, currentPeriodEnd: NEXT_MONTH };
    for (const [what, columns] of [
        ['with a period already', period],
        ['billed with its plan', { billingCycle: null }],
    ]) {
        test(`one ${what} is given none`, async (t) => {
            const { periods } = await converted(t, { bookings: [booked(calendar, columns)] });
            assert.deepEqual(periods(), []);
        });
    }

    test('the first periods are opened in the order of the bookings, however they were read', async (t) => {
        const bookings = [booked(dms, { id: 'b2' }), booked(calendar, { id: 'b1' })];
        const { periods } = await converted(t, { bookings });
        assert.deepEqual(
            periods().map(([id]) => id),
            ['b1', 'b2'],
        );
    });

    test('one a retirement moved in the trial has the move named on its line', async (t) => {
        const trial = await aTrial(t, { bookings: [booked(calendar)] });
        trial.account.toldOfAddOnRetirement('booking-bv-calendar', {
            retired: 'bv-calendar-0',
            replacement: 'bv-calendar',
            effectiveAt: utc('2026-11-13'),
        });
        const contract = await trial.contractOf(await trial.convert());
        const moved = contract.lineItems.find((one) => one.kind === 'bundle');
        assert.match(JSON.stringify(moved.metadata), /bret-1/);
    });
});

// @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
describe('an add-on cancelled in the trial', () => {
    const declared = utc('2026-11-13');
    const cancelledFor = (canceledEffectiveAt) =>
        booked(calendar, { canceledAt: declared, canceledEffectiveAt });

    for (const [when, end] of [
        ['a second before paid time begins', secondsAfter(TRIAL_ENDED, -1)],
        ['as paid time begins', TRIAL_ENDED],
    ]) {
        test(`ending ${when}, it is neither charged nor named`, async (t) => {
            const { contract, periods, answer, charged } = await converted(t, {
                bookings: [cancelledFor(end)],
            });
            assert.deepEqual(linesOf(contract), [['Standard', 49]]);
            assert.deepEqual([periods(), answer.addOnsEnded], [[], []]);
            assert.deepEqual(charged(), [STANDARD_MONTH]);
        });
    }

    test('ending a second after paid time began, it is named and paid until then', async (t) => {
        const end = secondsAfter(TRIAL_ENDED, 1);
        const { account, contract, periods } = await converted(t, {
            bookings: [cancelledFor(end)],
        });
        assert.deepEqual(linesOf(contract).at(-1), ['Calendar', 10]);
        assert.deepEqual(periods(), [['booking-bv-calendar', TRIAL_ENDED, end]]);
        assert.deepEqual(account.bookings[0].canceledEffectiveAt, end);
    });

    for (const [when, end] of [
        ['as paid time begins', TRIAL_ENDED],
        ['days before paid time begins', utc('2026-11-14')],
    ]) {
        test(`a contract that named it leaves it out once it ends ${when}`, async (t) => {
            const { answer, contract } = await converted(t, {
                contracts: [contractOn(standard, { addOns: [calendar] })],
                bookings: [cancelledFor(end)],
            });
            assert.equal(answer.contract.outcome, 'replaced');
            assert.deepEqual(linesOf(contract), [['Standard', 49]]);
        });
    }

    const tenDaysOn = utc('2026-11-26');
    for (const [when, now] of [
        ['on time', AN_HOUR_LATE],
        ['after it had ended', TWO_WEEKS_LATE],
    ]) {
        test(`for ten days into paid time, converted ${when}, it is charged for those ten days`, async (t) => {
            const { contract, charged } = await converted(
                t,
                { bookings: [cancelledFor(tenDaysOn)] },
                { now },
            );
            // Paid for until it ends, and no longer part of what is granted for good.
            assert.deepEqual(linesOf(contract).at(-1), ['Calendar', 10]);
            assert.deepEqual([...contract.entitlementSnapshot.features], ['DASH']);
            const [plan, [name, from, until, net]] = charged();
            assert.deepEqual(plan, STANDARD_MONTH);
            assert.deepEqual([name, from, until], ['Calendar', '2026-11-16', '2026-11-26']);
            // Ten of the thirty days of a month at 10.
            assert.equal(net, 3.33);
        });
    }
});

// @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
describe('an add-on the plan paid for includes whole', () => {
    test('ends as paid time begins, without a refusal and without a charge', async (t) => {
        const { account, answer, contract, periods, charged } = await converted(t, {
            subscription: trialOn(standard, scheduled(business)),
            bookings: [booked(dms)],
        });
        assert.deepEqual(answer.addOnsEnded, [
            { subscriptionBundleId: 'booking-bv-dms', bundleName: 'DMS', coveredBy: 'Business' },
        ]);
        const [booking] = account.bookings;
        assert.deepEqual(
            [booking.canceledAt, booking.canceledEffectiveAt],
            [TRIAL_ENDED, TRIAL_ENDED],
        );
        assert.deepEqual(linesOf(contract), [['Business', 89]]);
        assert.deepEqual(periods(), []);
        assert.deepEqual(charged(), [['BUSINESS', '2026-11-16', '2026-12-16', 89]]);
        // Nothing was paid for it, so nothing is recorded to give back.
        assert.deepEqual(account.told, []);
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('ends where the plan names its feature by the key it had before, and is charged where nothing was replaced', async (t) => {
        const world = {
            subscription: trialOn(standard, scheduled(business)),
            bookings: [booked(RENAMING.new)],
        };

        const renamed = await converted(t, { ...world, replacing: { NEW: 'DMS' } });

        assert.deepEqual(renamed.answer.addOnsEnded, [
            { subscriptionBundleId: 'booking-bv-new', bundleName: 'DMS', coveredBy: 'Business' },
        ]);
        assert.deepEqual(nets(renamed.charged()), [89]);
        t.mock.timers.reset();
        const apart = await converted(t, world);
        assert.deepEqual(apart.answer.addOnsEnded, []);
        assert.deepEqual(nets(apart.charged()), [15, 89]);
    });

    test('its line leaves a contract that stays for the plan', async (t) => {
        const { answer, contract, charged } = await converted(t, {
            subscription: trialOn(business),
            contracts: [contractOn(business, { addOns: [dms] })],
            bookings: [booked(dms)],
        });
        assert.deepEqual([answer.addOnsEnded.length, answer.contract.outcome], [1, 'replaced']);
        assert.deepEqual(linesOf(contract), [['Business', 89]]);
        assert.deepEqual(charged(), [['BUSINESS', '2026-11-16', '2026-12-16', 89]]);
    });

    test('held by the plan and another add-on together, it ends, and the other stays', async (t) => {
        const audit = addOn('bv-audit', 'Audit', ['CALENDAR', 'AUDIT'], 5);
        const { answer, periods } = await converted(t, {
            subscription: trialOn(business),
            bookings: [booked(ADD_ONS.premium), booked(audit)],
            versions: [audit],
        });
        assert.deepEqual(
            answer.addOnsEnded.map((one) => [one.bundleName, one.coveredBy]),
            [['Premium Allround', 'Business, Audit']],
        );
        assert.deepEqual(periods(), [['booking-bv-audit', TRIAL_ENDED, NEXT_MONTH]]);
    });

    test('one that adds to a quota stays, and is charged', async (t) => {
        const { answer, charged } = await converted(t, {
            subscription: trialOn(business),
            bookings: [booked(ADD_ONS.dmsPlus)],
        });
        assert.deepEqual(answer.addOnsEnded, []);
        assert.deepEqual(nets(charged()), [20, 89]);
    });

    const onSwitchesFrom = (columns, retired = []) => ({
        bookings: [booked(dms), booked(ADD_ONS.archive, columns)],
        versions: [archiveWithoutDms],
        retired,
    });
    const archiveWithoutDms = {
        ...LATER_VERSIONS.archive2,
        id: 'bv-archive-without-dms',
        features: ['ARCHIVE_EXPORT'],
    };
    const lands = utc('2027-02-01');
    for (const [what, world, ends] of [
        ['another holds for good', onSwitchesFrom({}), ['DMS']],
        [
            'another gives up with the version it scheduled',
            onSwitchesFrom({
                pendingBundleVersionId: archiveWithoutDms.id,
                pendingVersionEffectiveAt: lands,
            }),
            [],
        ],
        [
            'another was told to lose with a retirement',
            onSwitchesFrom({}, [
                {
                    subscriptionBundleId: 'booking-bv-archive-1',
                    retiredBundleVersionId: 'bv-archive-1',
                    replacementBundleVersionId: archiveWithoutDms.id,
                    effectiveAt: lands.toISOString(),
                },
            ]),
            [],
        ],
    ]) {
        test(`what ${what} ${ends.length > 0 ? 'ends the add-on' : 'does not'}`, async (t) => {
            const { answer } = await converted(t, world);
            assert.deepEqual(
                answer.addOnsEnded.map((one) => one.bundleName),
                ends,
            );
        });
    }

    const switchedOn = utc('2026-11-20');
    const endedThen = { canceledAt: switchedOn, canceledEffectiveAt: switchedOn };
    const followers = [
        [
            'booked again',
            booked(calendar, { id: 'after', startedAt: switchedOn }),
            [['Calendar', 10]],
        ],
        [
            'included by an add-on',
            booked(ADD_ONS.premium, { id: 'after', startedAt: switchedOn }),
            [
                ['Calendar', 10],
                ['Premium Allround', 25],
            ],
        ],
    ];
    for (const [what, follower, addOns] of followers) {
        test(`one ${what} on the day it ended is paid for until then, by a trial converted late`, async (t) => {
            const bookings = [booked(calendar, { id: 'before', ...endedThen }), follower];
            const trial = await converted(t, { bookings }, { now: TWO_WEEKS_LATE });
            assert.deepEqual(trial.answer.addOnsEnded, []);
            // One line for each add-on version, whichever booking it is for.
            assert.deepEqual(linesOf(trial.contract).slice(1).sort(), addOns);
            assert.deepEqual(trial.periods(), [
                ['after', switchedOn, NEXT_MONTH],
                ['before', TRIAL_ENDED, switchedOn],
            ]);
            assert.equal(trial.charged().length, 3);
        });
    }

    for (const [what, end, ending] of [
        ['running on, ends as it began', null, 1],
        ['that ends by itself', utc('2026-11-26'), 0],
    ]) {
        test(`booked after the trial ended, one the scheduled plan includes ${what}, never charged`, async (t) => {
            const columns = { startedAt: switchedOn, canceledAt: end, canceledEffectiveAt: end };
            const world = {
                subscription: trialOn(standard, scheduled(business)),
                bookings: [booked(dms, columns)],
            };
            const trial = await converted(t, world, { now: TWO_WEEKS_LATE });
            assert.equal(trial.answer.addOnsEnded.length, ending);
            assert.deepEqual(trial.account.bookings[0].canceledEffectiveAt, end ?? switchedOn);
            assert.deepEqual(nets(trial.charged()), [89]);
        });
    }

    test('one that ended by itself since has no end left to write, and is not charged either', async (t) => {
        const over = { canceledAt: utc('2026-11-13'), canceledEffectiveAt: utc('2026-11-20') };
        const { answer, contract, charged } = await converted(
            t,
            { subscription: trialOn(business), bookings: [booked(dms, over)] },
            { now: TWO_WEEKS_LATE },
        );
        assert.deepEqual(answer.addOnsEnded, []);
        assert.deepEqual(linesOf(contract), [['Business', 89]]);
        assert.deepEqual(nets(charged()), [89]);
    });
});

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('a plan or an add-on that cannot be contracted as it was booked', () => {
    const yearlyToo = addOn('bv-yearly', 'Yearly', ['X'], 10, { yearlyNet: '100.00' });
    const cases = [
        [
            'one sold beside another plan',
            { subscription: trialOn(basic), bookings: [booked(ADD_ONS.dmsStandardOnly)] },
            'BUNDLE_INCOMPATIBLE_WITH_PLAN',
        ],
        [
            'one with no price in its rhythm',
            { bookings: [booked(calendar)], versions: [{ ...calendar, monthlyNet: null }] },
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
        ],
        [
            'a yearly one beside a monthly plan',
            { bookings: [booked(yearlyToo, { billingCycle: 'YEARLY' })], versions: [yearlyToo] },
            'BUNDLE_CYCLE_EXCEEDS_PLAN',
        ],
    ];
    for (const [what, world, code] of cases) {
        test(`${what} refuses the conversion with ${code}`, async (t) => {
            const [status, refusedWith] = await refused(t, world);
            assert.deepEqual([status, refusedWith], [UNPROCESSABLE, code]);
        });
    }

    test('a scheduled change whose version cannot be read is an error, and nothing is written', async (t) => {
        const change = scheduled(basic, { pendingChangeVersionId: 'pv-gone' });
        const trial = await aTrial(t, { subscription: trialOn(standard, change) });
        const stored = await trial.stored();
        await assert.rejects(trial.convert(), /cannot be read/);
        assert.deepEqual(await trial.stored(), stored);
    });

    test('a plan not sold in the rhythm of the trial refuses the conversion', async (t) => {
        const subscription = trialOn(monthly, { billingCycle: 'YEARLY' });
        const [status, code] = await refused(t, { subscription });
        assert.deepEqual([status, code], [UNPROCESSABLE, 'PLAN_NOT_SOLD_IN_CYCLE']);
    });

    test('an add-on whose version cannot be read is an error, and the trial stands', async (t) => {
        const trial = await aTrial(t, {
            bookings: [booked(calendar, { bundleVersionId: 'bv-gone' })],
        });
        const stored = await trial.stored();
        await assert.rejects(trial.convert(), /'bv-gone' is booked and cannot be read/);
        assert.deepEqual(await trial.stored(), stored);
    });
});

test('an installation that binds no version names none, and compares a contract by plan and rhythm', async (t) => {
    const contracts = [contractOn(standard, { lineItems: [planLine({ ...standard, id: 'v0' })] })];
    const { answer, account } = await converted(t, {
        bindsPlanVersion: false,
        contracts,
        keeps: { contracts: 'read' },
    });
    assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
    assert.equal(account.subscription.planVersion.id, 'pv-standard');
});
