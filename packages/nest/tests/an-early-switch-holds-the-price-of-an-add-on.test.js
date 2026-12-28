// A tenant pays 49 a month for STANDARD and was told that BUSINESS at 99
// replaces it from 1 February 2027. Scan runs on beside it: 12 a month beside
// STANDARD, 20 beside BUSINESS. On 16 November 2026 they take the early switch,
// and pay for the plan and for Scan what they paid until that date.
//
// | with                       | Nov | Dec | Jan | Feb | Mar |
// | -------------------------- | --- | --- | --- | --- | --- |
// | the early switch           | 61  | 61  | 61  | 119 | 119 |
// | the move on the date alone | 61  | 61  | 61  | 119 | 119 |
//
// The routes, the runs and the account are the platform's own; the stores are
// kept in memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { BILLING_RUNS } from './helpers/billing-runs-beside-a-change.js';
import { discountLine, utc } from './helpers/charge-journal.js';
import { addOn, refusedWith } from './helpers/covered-add-ons.js';
import { askedAgainWhereItMoved } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const FEBRUARY = utc('2027-02-01');
const MARCH = utc('2027-03-01');
const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const STANDARD = 'pv-standard';
const BUSINESS = 'pv-business';

/** An add-on at `standard` a month beside STANDARD and `business` beside BUSINESS, ten months a year. */
const dearer = (id, label, standard, business, extra = {}) =>
    addOn(id, label, [label.toUpperCase()], standard, {
        validFrom: '2025-01-01T00:00:00.000Z',
        yearlyNet: (standard * 10).toFixed(2),
        pricingOverrides: [
            {
                planId: 'BUSINESS',
                monthlyNet: business.toFixed(2),
                yearlyNet: (business * 10).toFixed(2),
            },
        ],
        ...extra,
    });
const nextScan = (id, standard, business, extra = {}) =>
    dearer(id, 'Scan', standard, business, { bundleId: 'b-bv-scan', version: 2, ...extra });
const SCAN = dearer('bv-scan', 'Scan', 12, 20);
const SCAN_2 = nextScan('bv-scan-2', 14, 24);
const SCAN_SAME = nextScan('bv-scan-same', 12, 20);
const TEXT = dearer('bv-text', 'Text', 7, 9);
const SCAN_ALIKE = nextScan('bv-scan-alike', 24, 24);
const SCAN_CHEAPER = nextScan('bv-scan-cheaper', 10, 24);
const SOLD = [SCAN, SCAN_2, SCAN_SAME, SCAN_ALIKE, SCAN_CHEAPER, TEXT];

const at = (moment) => new Date(`${moment}:00.000Z`);
const switches = (tenant) => tenant.switchesEarly(BUSINESS);

/**
 * The tenant with `addOns`, told of BUSINESS from `date`, who switches early on
 * `switchedAt`, or never where it is null and the run moves them on the date.
 * Renewed at 03:00 on the first of each month up to `until`; the run of an
 * add-on's moves and of its switches comes at 00:15 on each of those days.
 * `steps` are taken beside it, each at its moment, and `theSwitch` in its place.
 */
async function aTenantOfScan(
    t,
    {
        addOns = [SCAN],
        date = FEBRUARY,
        switchedAt = '2026-11-16T09:00',
        first = null,
        before = [],
        steps = [],
        until = '2027-03-07T00:00',
        renewedAt = '03:00',
        theSwitch = switches,
        ...options
    } = {},
) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: SOLD,
        ...options,
    });
    await tenant.tellsOfTheRetirement(STANDARD, BUSINESS, date);
    await first?.(tenant);
    const day = (month) => (moment, step) => [`${month}-01T${moment}`, step];
    const runs = MONTHS.slice(1).flatMap((month) => {
        const on = day(month);
        return [
            on('00:15', (one) => one.runsTheMovesOfAddOns(new Date())),
            on('00:16', (one) => one.runsTheSwitchesOfAddOns(new Date())),
            on(renewedAt, ({ account }) => account.renew(new Date())),
        ];
    });
    const moved = `${date.toISOString().slice(0, 10)}T00:14`;
    const timeline = [
        ...before.map((step) => ['2026-11-02T09:00', step]),
        switchedAt ? [switchedAt, theSwitch] : [moved, (one) => one.runsTheMoves(new Date())],
        ...steps,
        ...runs,
    ]
        .filter(([moment]) => moment <= until)
        .sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(at(moment));
        await step(tenant);
    }
    return tenant;
}

const inCents = (rows) =>
    rows.reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);
/** What the account holds for each month, by when a period begins. */
const chargedFor = ({ account }, count = MONTHS.length) =>
    MONTHS.slice(0, count).map(
        (month) =>
            inCents(
                account.ledger.rows.filter((row) =>
                    row.periodStart.toISOString().startsWith(month),
                ),
            ) / 100,
    );

/** What the contract in force now holds of add-on prices: the version, the amount and until when. */
const heldNow = async (tenant) => {
    const { lineItems } = await tenant.contractAt(new Date());
    return lineItems
        .filter(({ metadata }) => metadata?.priceHold?.subscriptionBundleId)
        .map(({ metadata: { priceHold }, priceNet }) => [
            priceHold.bundleVersionId,
            Number(priceNet),
            priceHold.until,
        ]);
};

const tellsOfScan2 = (to, on) => (tenant) => tenant.tellsOfTheAddOns(SCAN, to, on);
const schedulesScan = (to, on) => (tenant) =>
    Object.assign(tenant.bookingOn(SCAN), {
        pendingBundleVersionId: to.id,
        pendingVersionEffectiveAt: on,
    });
const schedulesScan2 = schedulesScan(SCAN_2, JANUARY);
const MID_DECEMBER = utc('2026-12-16');
/** Scan switches itself to `to` in the middle of a month: at the end of a minimum term of its own. */
const switchesInDecember = (to, madeAt = '2026-12-16T00:16') => ({
    before: [schedulesScan(to, MID_DECEMBER)],
    steps: [[madeAt, (one) => one.runsTheSwitchesOfAddOns(new Date())]],
});
const sixOffScan = {
    ...discountLine(6, {
        promotions: [
            {
                id: 'welcome',
                type: 'intro',
                value: { price: 6, months: 12 },
                appliesTo: ['SCAN'],
                resolvedAmountNet: 6,
                label: 'Welcome',
            },
        ],
    }),
    billingCycle: 'monthly',
};

/** What each case costs, with the early switch and without it. */
const COSTS = {
    'Scan at 12, 20 there': { charged: [61, 61, 61, 119, 119] },
    'Warehouse at 5, 3 there': {
        given: { addOns: [WAREHOUSE] },
        charged: [54, 52, 52, 102, 102],
        without: [54, 54, 54, 102, 102],
    },
    'Scan and Text at 7, 9 there': {
        given: { addOns: [SCAN, TEXT] },
        charged: [68, 68, 68, 128, 128],
    },
    'Scan cancelled for the end of December': {
        given: { steps: [['2026-12-20T09:00', (one) => one.endsAddOn(SCAN)]] },
        charged: [61, 61, 49, 99, 99],
    },
    'Scan at 6 less': {
        given: { lines: [sixOffScan] },
        charged: [55, 55, 55, 113, 113],
    },
    'Scan, told on 20 November that it moves to 14, 24 there on 1 January': {
        given: { steps: [['2026-11-20T09:00', tellsOfScan2(SCAN_2, JANUARY)]] },
        charged: [61, 61, 63, 123, 123],
    },
    'Scan, told on 20 November that it moves to a version at the same price': {
        given: { steps: [['2026-11-20T09:00', tellsOfScan2(SCAN_SAME, JANUARY)]] },
        charged: [61, 61, 61, 119, 119],
    },
    'Scan, told before that it moves to 14, 24 there on 1 January': {
        given: { before: [tellsOfScan2(SCAN_2, JANUARY)] },
        charged: [61, 61, 63, 123, 123],
    },
    'Scan, which switches itself to 14, 24 there on 1 January': {
        given: { before: [schedulesScan2] },
        charged: [61, 61, 63, 123, 123],
    },
    // The rest of December, 16 of 31 days, costs the difference to the price it paid.
    'Scan, which switches itself to 14, 24 there on 16 December': {
        given: switchesInDecember(SCAN_2),
        charged: [61, 62.03, 63, 123, 123],
    },
    'Scan, which switches itself to 14, 24 there on 16 December, made on the 20th': {
        given: switchesInDecember(SCAN_2, '2026-12-20T00:16'),
        charged: [61, 62.03, 63, 123, 123],
    },
    // The contract Text's booking writes in January holds no price: no period begins before the date.
    'Scan, which switches itself to 14, 24 there on 16 January, after a booking of the 10th': {
        given: {
            before: [schedulesScan(SCAN_2, utc('2027-01-16'))],
            steps: [
                ['2027-01-10T09:00', (one) => one.book(TEXT)],
                ['2027-01-16T00:16', (one) => one.runsTheSwitchesOfAddOns(new Date())],
            ],
        },
        // Text as booked, 9 a month beside BUSINESS and 7 beside STANDARD, from the 10th.
        charged: [61, 61, 61 + 6.39 + 1.03, 132, 132],
        without: [61, 61, 61 + 4.97 + 1.03, 132, 132],
    },
    'Scan, whose switch of 10 November no run made before the early one': {
        given: {
            before: [schedulesScan(SCAN_2, utc('2026-11-10'))],
            theSwitch: (one) =>
                askedAgainWhereItMoved(one, (moved) => {
                    if (moved) one.at(at('2026-11-16T09:01'));
                    return switches(one);
                }),
        },
        charged: [62.4, 63, 63, 123, 123],
    },
    'Scan, which switches itself to 24 beside either plan on 16 December': {
        given: switchesInDecember(SCAN_ALIKE),
        charged: [61, 67.19, 73, 123, 123],
    },
    'Scan, which switches itself to 10, 24 there on 16 December': {
        given: switchesInDecember(SCAN_CHEAPER),
        charged: [61, 61, 59, 123, 123],
    },
};

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('what an add-on costs that is dearer beside the replacement', () => {
    for (const [what, { given = {}, charged, without = charged }] of Object.entries(COSTS)) {
        test(`${what}: ${charged.join(' / ')} switched early`, async (t) => {
            assert.deepEqual(chargedFor(await aTenantOfScan(t, given)), charged);
        });

        test(`${what}: ${without.join(' / ')} moved on the date`, async (t) => {
            const tenant = await aTenantOfScan(t, { ...given, switchedAt: null });

            assert.deepEqual(chargedFor(tenant), without);
        });
    }

    test('followed by a change to ECO on 5 December, Scan costs 12 beside it and nothing is held', async (t) => {
        const tenant = await aTenantOfScan(t, {
            steps: [
                [
                    '2026-12-05T09:00',
                    (one) => one.schedule({ plan: 'ECO', names: 'pv-eco', at: JANUARY }),
                ],
                ['2027-01-01T00:20', (one) => one.run(new Date())],
            ],
        });

        assert.deepEqual(chargedFor(tenant), [61, 61, 41, 41, 41]);
        assert.deepEqual(await heldNow(tenant), []);
    });

    for (const [what, runs] of Object.entries(BILLING_RUNS)) {
        test(`${what}: charged the same`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, {
                addOns: [SCAN],
                heals: true,
                alsoSold: SOLD,
            });
            await tenant.tellsOfTheRetirement(STANDARD, BUSINESS, FEBRUARY);
            tenant.at(CHANGE);

            await runs(tenant, () => switches(tenant));

            assert.deepEqual(
                await tenant.chargedBy([NOVEMBER, DECEMBER, JANUARY, FEBRUARY]),
                [61, 61, 61, 119],
            );
        });
    }
});

/** STANDARD and Scan by the year since 1 December 2025: 490 and 120, beside BUSINESS 990 and 200. */
const BY_THE_YEAR = {
    addOns: [],
    cycle: 'YEARLY',
    startedAt: utc('2025-12-01'),
};
/** Scan booked by the year, or by the month, on the first day of the year. */
const withScanByThe = (billingCycle) => ({
    ...BY_THE_YEAR,
    first: (tenant) => {
        tenant.at(at('2025-12-01T09:00'));
        return tenant.book(SCAN, billingCycle);
    },
});

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('an add-on in a rhythm of its own, or of the plan', () => {
    for (const switchedAt of ['2026-11-16T09:00', null]) {
        const how = switchedAt ? 'switched early' : 'moved on the date';

        test(`Scan by the year, whose year begins before the date, costs 120: ${how}`, async (t) => {
            const tenant = await aTenantOfScan(t, { ...withScanByThe('YEARLY'), switchedAt });

            assert.deepEqual(chargedFor(tenant), [0, 610, 0, 0, 0]);
        });
    }

    for (const [when, date, december] of [
        ['the day before the date', '2026-12-02', 490 + 120],
        ['on the date', '2026-12-01', 990 + 200],
        ['the day after it', '2026-11-30', 990 + 200],
    ]) {
        test(`a year of Scan that begins ${when}: ${december}`, async (t) => {
            const tenant = await aTenantOfScan(t, {
                ...withScanByThe('YEARLY'),
                date: utc(date),
            });

            assert.equal(chargedFor(tenant)[1], december);
        });
    }

    test('a date in the middle of a month holds the month it falls in', async (t) => {
        const tenant = await aTenantOfScan(t, { date: utc('2026-12-16') });

        assert.deepEqual(chargedFor(tenant), [61, 61, 119, 119, 119]);
    });

    // From 1 December the plan runs by the year: BUSINESS at 990 less the two
    // months of 50 the contract still held, or STANDARD at 490.
    for (const [what, cycle, switched, moved] of [
        ['Scan by the month keeps its price', 'MONTHLY', [890 + 12, 12, 20, 20], [502, 12, 20, 20]],
        ['Scan billed with the plan costs its year', null, [890 + 200, 0, 0, 0], [610, 0, 0, 0]],
    ]) {
        for (const [how, switchedAt, plan, charged] of [
            ['switched early', '2026-11-16T09:00', 'BUSINESS', switched],
            ['moved on the date', null, 'STANDARD', moved],
        ]) {
            test(`the plan by the year from 1 December, ${what}: ${charged.join(' / ')} ${how}`, async (t) => {
                const tenant = await aTenantOfScan(t, {
                    switchedAt,
                    prepare: ({ bookings }) => (bookings[0].billingCycle = cycle),
                    steps: [
                        [
                            '2026-11-20T09:00',
                            (one) =>
                                one.schedule({
                                    plan,
                                    names: plan === 'BUSINESS' ? BUSINESS : STANDARD,
                                    cycle: 'YEARLY',
                                    at: DECEMBER,
                                }),
                        ],
                        ['2026-12-01T00:20', (one) => one.run(new Date())],
                    ],
                });

                assert.deepEqual(chargedFor(tenant), [61, ...charged]);
            });
        }
    }
});

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('what is held, and for which booking', () => {
    test('the contract of the switch names each price on a line of its own, and a run writes none again', async (t) => {
        const tenant = await aTenantOfScan(t, {
            addOns: [SCAN, TEXT],
            until: '2026-11-17T00:00',
        });
        const until = FEBRUARY.toISOString();
        const { lineItems } = await tenant.contractAt(new Date());

        assert.deepEqual(await heldNow(tenant), [
            [SCAN.id, -8, until],
            [TEXT.id, -2, until],
        ]);
        assert.deepEqual(
            lineItems.filter(({ kind }) => kind === 'discount').map(({ sourceKey }) => sourceKey),
            [
                'retirement-hold:ret-1',
                'retirement-hold:ret-1:booking-1:bv-scan',
                'retirement-hold:ret-1:booking-2:bv-text',
            ],
        );

        tenant.at(at('2026-12-01T03:00'));
        await tenant.account.renew(new Date());
        const written = structuredClone(tenant.account.ledger.rows);
        await tenant.account.charge(new Date());
        assert.deepEqual(tenant.account.ledger.rows, written);
        assert.deepEqual(chargedFor(tenant, 2), [68, 68]);
    });

    test('a contract written beside the switch, for an add-on booked since, holds it on', async (t) => {
        const tenant = await aTenantOfScan(t, {
            steps: [['2026-12-01T09:00', (one) => one.book(TEXT)]],
        });

        // Text costs what its booking showed, 9 a month beside BUSINESS.
        assert.deepEqual(chargedFor(tenant), [61, 70, 70, 128, 128]);
    });

    for (const [when, cancelledAt] of [
        ['before the switch', '2026-11-10T09:00'],
        ['after it', '2026-11-20T09:00'],
    ]) {
        test(`Scan cancelled ${when}, and kept after all, costs 12 until the date`, async (t) => {
            const tenant = await aTenantOfScan(t, {
                steps: [
                    [cancelledAt, (one) => one.endsAddOn(SCAN)],
                    ['2026-11-25T09:00', (one) => one.undoesTheEndOf(SCAN)],
                ],
            });

            assert.deepEqual(chargedFor(tenant), [61, 61, 61, 119, 119]);
        });
    }

    test('Scan booked again after it ended costs what the booking shows: 20', async (t) => {
        const tenant = await aTenantOfScan(t, {
            steps: [
                ['2026-11-20T09:00', (one) => one.endsAddOn(SCAN)],
                ['2026-12-01T09:00', (one) => one.book(SCAN)],
            ],
        });

        assert.deepEqual(chargedFor(tenant), [61, 69, 69, 119, 119]);
    });

    test('a version the tenant takes themselves costs what it was offered at, and nothing is held on', async (t) => {
        const tenant = await aTenantOfScan(t, {
            steps: [['2026-12-01T09:00', (one) => one.takes(SCAN, SCAN_2)]],
        });

        assert.deepEqual(await heldNow(tenant), []);
        // The plan is held at 49 in January, and Scan costs 24.
        assert.deepEqual(chargedFor(tenant).slice(2), [49 + 24, 123, 123]);
    });

    // Offered as costing nothing more, at once: 20 beside BUSINESS, as the version booked.
    for (const [what, standard, business, charged] of [
        ['the same beside either plan', 12, 20, [61, 119]],
        ['more beside the plan left', 15, 20, [61, 119]],
        ['less beside either plan', 10, 18, [59, 117]],
        ['the same beside both, where the version booked cost less', 20, 20, [61, 119]],
        ['less than what is held', 11, 11, [60, 110]],
    ]) {
        test(`a newer version that costs ${what}, taken on 5 December, keeps the price held`, async (t) => {
            const better = nextScan('bv-scan-better', standard, business, {
                version: 9,
                features: ['SCAN', 'OCR'],
            });
            const tenant = await aTenantOfScan(t, {
                steps: [
                    [
                        '2026-12-05T09:00',
                        async (one) => {
                            one.sells(better);
                            assert.equal((await one.offerOf(SCAN)).class, 'improvement');
                            await one.takes(SCAN, better);
                        },
                    ],
                ],
            });

            assert.deepEqual(chargedFor(tenant), [61, 61, charged[0], charged[1], charged[1]]);
        });
    }

    test('a month due before the switch and charged after it costs what it cost then', async (t) => {
        const tenant = await aTenantOfScan(t, {
            switchedAt: '2026-12-05T09:00',
            until: '2026-12-05T09:00',
            renewedAt: '23:00',
            steps: [],
        });
        // The renewal of 1 December never ran.
        assert.deepEqual(chargedFor(tenant, 2), [61, 61]);
    });
});

/** What the card says of the add-ons: the price kept, its last day, and what follows it from when. */
const saidBy = ({ addOnsHeld }) =>
    addOnsHeld.map(({ bundleName, billingCycle, held, priceNet, from }) => [
        bundleName,
        billingCycle,
        held.priceNet,
        held.lastDay,
        priceNet,
        from,
    ]);

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('what the subscriber is told before they switch', () => {
    const UNTIL_THE_DATE = ['Scan', 'MONTHLY', 12, '2027-01-31', 20, '2027-02-01'];
    const TWO_STAGES = [
        ['Scan', 'MONTHLY', 12, '2026-12-31', 14, '2027-01-01'],
        ['Scan', 'MONTHLY', 14, '2027-01-31', 24, '2027-02-01'],
    ];
    for (const [what, given, said] of [
        ['Scan at 12, 20 there', {}, [UNTIL_THE_DATE]],
        ['Warehouse at 5, 3 there', { addOns: [WAREHOUSE] }, []],
        [
            'Scan and Text',
            { addOns: [SCAN, TEXT] },
            [UNTIL_THE_DATE, ['Text', 'MONTHLY', 7, '2027-01-31', 9, '2027-02-01']],
        ],
        [
            'a date in the middle of a month',
            { date: utc('2026-12-16') },
            [['Scan', 'MONTHLY', 12, '2026-12-31', 20, '2027-01-01']],
        ],
        [
            'a year that begins before the date',
            withScanByThe('YEARLY'),
            [['Scan', 'YEARLY', 120, '2027-11-30', 200, '2027-12-01']],
        ],
        ['Scan told to move on 1 January', { before: [tellsOfScan2(SCAN_2, JANUARY)] }, TWO_STAGES],
        ['Scan that switches itself on 1 January', { before: [schedulesScan2] }, TWO_STAGES],
        [
            'Scan told to move to a version at the same price',
            { before: [tellsOfScan2(SCAN_SAME, JANUARY)] },
            [UNTIL_THE_DATE],
        ],
        [
            'Scan told to move on the date itself',
            { before: [tellsOfScan2(SCAN_2, FEBRUARY)] },
            [['Scan', 'MONTHLY', 12, '2027-01-31', 24, '2027-02-01']],
        ],
        [
            'a month from the 15th, and Scan told to move on 1 January',
            { startedAt: utc('2026-10-15'), before: [tellsOfScan2(SCAN_2, JANUARY)] },
            [
                ['Scan', 'MONTHLY', 12, '2027-01-14', 14, '2027-01-15'],
                ['Scan', 'MONTHLY', 14, '2027-02-14', 24, '2027-02-15'],
            ],
        ],
        [
            'a year of Scan that is told to move while it runs',
            { ...withScanByThe('YEARLY'), before: [tellsOfScan2(SCAN_2, JANUARY)] },
            [['Scan', 'YEARLY', 120, '2027-11-30', 240, '2027-12-01']],
        ],
        [
            'Scan that switches itself to a dearer version on 16 December',
            { before: [schedulesScan(SCAN_2, MID_DECEMBER)] },
            [
                ['Scan', 'MONTHLY', 12, '2026-12-15', 14, '2026-12-16'],
                ['Scan', 'MONTHLY', 14, '2027-01-31', 24, '2027-02-01'],
            ],
        ],
        [
            'Scan that switches itself to a cheaper version on 16 December',
            { before: [schedulesScan(SCAN_CHEAPER, MID_DECEMBER)] },
            [
                ['Scan', 'MONTHLY', 12, '2026-12-31', 10, '2027-01-01'],
                ['Scan', 'MONTHLY', 10, '2027-01-31', 24, '2027-02-01'],
            ],
        ],
        ['Scan cancelled for the end of November', { before: [(one) => one.endsAddOn(SCAN)] }, []],
    ]) {
        test(`${what}: ${JSON.stringify(said)}`, async (t) => {
            const tenant = await aTenantOfScan(t, { ...given, until: '2026-11-16T08:00' });

            assert.deepEqual(saidBy(await tenant.cardOfTheRetirement()), said);
        });
    }

    test('a replacement of the same plan holds no price of an add-on', async (t) => {
        const tenant = await aTenantOfScan(t, { until: '2026-11-02T00:00' });
        tenant.account.told.length = 0;
        await tenant.tellsOfTheRetirement(STANDARD, 'pv-standard-3', FEBRUARY);

        assert.deepEqual(saidBy(await tenant.cardOfTheRetirement()), []);
    });

    test('the refusal of a switch that ends other add-ons names the prices as they stand', async (t) => {
        const tenant = await aTenantOfScan(t, { until: '2026-11-16T08:00' });

        await assert.rejects(
            tenant.switchesEarly(BUSINESS, ['booking-9']),
            (error) =>
                refusedWith('RETIREMENT_SWITCH_CHANGED')(error) &&
                assert.deepEqual(saidBy(error.getResponse().terms), [UNTIL_THE_DATE]) === undefined,
        );
    });
});

// One price is held against one other plan or version. While the plan's early
// switch holds the price of Scan, the early switch of Scan would hold it again,
// and the other way round.
// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
describe('the other early switch, while one holds the price of an add-on', () => {
    const scanMovesOn = (on) => ({ before: [tellsOfScan2(SCAN_2, on)] });
    const movesScan = (tenant) => tenant.movesEarly(SCAN, SCAN_2);

    test('that of Scan is closed until the date, and open from it', async (t) => {
        const tenant = await aTenantOfScan(t, { ...scanMovesOn(MARCH), until: '2027-01-31T00:00' });

        assert.equal(await tenant.cardOfTheAddOn(SCAN), null);
        await assert.rejects(
            movesScan(tenant),
            refusedWith('BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES'),
        );
        tenant.at(at('2027-02-01T09:00'));
        assert.equal((await tenant.cardOfTheAddOn(SCAN)).held.priceNet, 20);
    });

    test('that of Warehouse, whose price it does not hold, stays open', async (t) => {
        const WAREHOUSE_2 = addOn('bv-warehouse-2', 'Warehouse', ['WAREHOUSE', 'OCR'], 9, {
            bundleId: 'b-bv-warehouse',
            version: 2,
        });
        const tenant = await aTenantOfScan(t, {
            addOns: [SCAN, WAREHOUSE],
            alsoSold: [...SOLD, WAREHOUSE_2],
            before: [(one) => one.tellsOfTheAddOns(WAREHOUSE, WAREHOUSE_2, MARCH)],
            until: '2026-11-17T00:00',
        });

        assert.equal((await tenant.cardOfTheAddOn(WAREHOUSE)).held.priceNet, 3);
    });

    test('that of the plan is closed while Scan keeps its price by its own', async (t) => {
        const tenant = await aTenantOfScan(t, {
            ...scanMovesOn(FEBRUARY),
            until: '2026-11-03T00:00',
        });
        await movesScan(tenant);

        assert.equal(await tenant.cardOfTheRetirement(), null);
        await assert.rejects(switches(tenant), refusedWith('RETIREMENT_SWITCH_NOT_OPEN'));
        assert.equal(tenant.account.subscription.planVersion.id, STANDARD);
    });

    test('that of a replacement of the same plan stays open: 61 until the date, 66 from it', async (t) => {
        const tenant = await aTenantOfScan(t, {
            first: async (one) => {
                one.account.told.length = 0;
                await one.tellsOfTheRetirement(STANDARD, 'pv-standard-3', FEBRUARY);
            },
            ...scanMovesOn(FEBRUARY),
            switchedAt: '2026-11-03T09:00',
            steps: [['2026-11-04T09:00', (one) => one.switchesEarly('pv-standard-3')]],
            theSwitch: movesScan,
        });

        assert.deepEqual(chargedFor(tenant), [61, 61, 61, 66, 66]);
    });

    test('that of the plan is open again once Scan has ended', async (t) => {
        const tenant = await aTenantOfScan(t, {
            ...scanMovesOn(FEBRUARY),
            until: '2026-11-03T00:00',
        });
        await movesScan(tenant);
        await tenant.endsAddOn(SCAN_2);
        tenant.at(at('2026-12-02T09:00'));

        assert.notEqual(await tenant.cardOfTheRetirement(), null);
    });
});
