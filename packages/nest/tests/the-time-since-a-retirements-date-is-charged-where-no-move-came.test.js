// A plan version is retired, its replacement announced for a date, and the move
// to it is not made by then. Once the tenant takes another plan, ends the
// subscription or comes back to another one, no move comes any more. The time
// since the date then costs, line by line, the lower of what they paid and what
// was announced, for each period in which they were under a contract; an add-on
// the replacement includes ends on the date.
//
// STANDARD costs 49 a month and 490 a year, BUSINESS 99 and 990, ECO 29. Of
// STANDARD's replacements `pv-standard-2` costs 47, `pv-standard-3` 52, and
// `pv-standard-5` 52 with DMS included, as BUSINESS includes it. Unless a case
// says otherwise, version 3 is also the newer one offered.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    DECEMBER,
    ENDS_IN_FEBRUARY,
    FEBRUARY,
    JANUARY,
    aWinter,
    allRuns,
    at,
    byMonth,
    endsOf,
    schedulesFor,
    switchesTheAddOn,
} from './helpers/a-winter-without-the-move.js';
import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { END_AT_ONCE } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { discountLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS, addOn } from './helpers/covered-add-ons.js';
import { sevenOffForThreeMonths } from './helpers/nights-around-a-change.js';
import {
    books,
    endsAtOnce,
    returnsTo,
    takes,
    takesTheOffer,
    undoesTheEndOf,
} from './helpers/what-a-click-shows-and-books.js';

Logger.overrideLogger(false);

const DMS = ADD_ONS.dms;
/** Premium Allround at 25, which includes DMS. */
const PREMIUM = ADD_ONS.premium;
/** Office at 25, which includes DMS and the calendar, and what BUSINESS does not hold. */
const OFFICE = addOn('bv-office', 'Office', ['DMS', 'CALENDAR', 'SIGN'], 25);
const { dmsByTheYear: DMS_BY_THE_YEAR } = LATER_VERSIONS;
const DMS_AT_10 = addOn('dms-10', 'DMS', ['DMS'], 10, { bundleId: DMS.bundleId, version: 3 });
/** Sold for 10, and in `pv-standard-3` but not in BUSINESS. */
const PACK = addOn('bv-pack', 'Pack', ['NEW'], 10);
const WAREHOUSE_AT_8 = addOn('warehouse-8', 'Warehouse', WAREHOUSE.features, 8, {
    bundleId: WAREHOUSE.bundleId,
    version: 2,
    pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '4.00', yearlyNet: '40.00' }],
});
const MID_DECEMBER = utc('2026-12-16');
/** A job that works from then on stands still through the winter. */
const NO_WINTER_NIGHT = utc('2027-03-01');
/** Its price was paid for all of December, 16 of whose 31 days follow the date. */
const DMS_MOVED_IN = { replacement: 'pv-standard-5', from: MID_DECEMBER, addOns: [DMS] };
const PACK_MOVED_IN = {
    replacement: 'pv-standard-3',
    from: MID_DECEMBER,
    addOns: [PACK],
    tenant: { alsoSold: [PACK] },
};
const NEWER_AT_55 = { ECO: 'pv-eco', STANDARD: 'pv-standard-6', BUSINESS: 'pv-business' };
const NOT_BOOKABLE = 'finds a replacement nobody can book';

/** A booking that stands though its contract failed, which the account writes later. */
const booksWithoutAContract = (tenant, { id }) =>
    void tenant.account.book({
        bundleVersionId: id,
        startedAt: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: JANUARY,
        createdAt: new Date(),
    });
const activates = (plan) => (tenant) => tenant.activates(plan);

/**
 * What each click read before it is what it booked, and `reads` where named: now,
 * and for before. `readsFirst` is what the page named before it asked again.
 */
function assertBookedAsShown({ clicks = [], pages = [] }, reads, readsFirst = reads) {
    assert.deepEqual(
        clicks.map(({ shown }) => shown),
        clicks.map(({ booked }) => booked),
    );
    if (!reads) return;
    assert.deepEqual(clicks.at(-1).reads, reads);
    assert.deepEqual(pages[0], readsFirst);
}

// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('a tenant takes another plan while the move that was due has not been made', () => {
    for (const { what, costs, reads, readsFirst, ends = {}, ...winter } of [
        {
            what: 'to BUSINESS by the month: December costs 49, not 52, and the change counts from 49',
            replacement: 'pv-standard-3',
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [49, 84.48, 99, 99],
            reads: [35.48, 49],
        },
        {
            what: 'to BUSINESS by the year, whose window opens on that day',
            replacement: 'pv-standard-3',
            steps: [['2026-12-10T09:00', takes('BUSINESS', 'YEARLY')]],
            costs: [49, 1004.23, 0, 0],
            reads: [955.23, 49],
        },
        {
            what: 'in the second period since the date',
            replacement: 'pv-standard-3',
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
            costs: [49, 49, 84.48, 99],
            reads: [35.48, 98],
        },
        {
            what: 'where the replacement costs less: 47 from the date, as was announced',
            replacement: 'pv-standard-2',
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
            costs: [49, 47, 83.9, 99],
            reads: [36.9, 94],
        },
        {
            what: 'on the night of the date, before the renewal opened December',
            replacement: 'pv-standard-3',
            steps: [['2026-12-01T02:00', takes('BUSINESS')]],
            costs: [49, 99, 99, 99],
            reads: [50, 49],
        },
        {
            what: 'in the very moment of the date: what began before it is named and charged as well',
            replacement: 'pv-standard-3',
            from: MID_DECEMBER,
            renewsFrom: JANUARY,
            steps: [['2026-12-16T00:00', takes('BUSINESS')]],
            costs: [49, 74.81, 99, 99],
            reads: [25.81, 49],
        },
        {
            what: 'where the renewal job has opened nothing since',
            replacement: 'pv-standard-3',
            addOns: [DMS],
            renewsFrom: JANUARY,
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [64, 88.83, 99, 99],
            ends: { 'bv-dms': '2026-12-10' },
        },
        {
            what: 'with a date in the middle of a period, which keeps its price; the change counts from the price announced',
            replacement: 'pv-standard-3',
            from: utc('2026-12-16'),
            addOns: [WAREHOUSE],
            steps: [['2026-12-20T09:00', takes('BUSINESS')]],
            costs: [54, 72.19, 102, 102],
        },
        {
            what: 'with a date in the middle of a period, in the next one',
            replacement: 'pv-standard-3',
            from: utc('2026-12-16'),
            addOns: [WAREHOUSE],
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
            costs: [54, 54, 89.48, 102],
        },
        {
            what: 'with an add-on only the new plan includes: it ends with the change',
            replacement: 'pv-standard-3',
            addOns: [DMS],
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [64, 88.83, 99, 99],
            ends: { 'bv-dms': '2026-12-10' },
        },
        {
            what: 'with an add-on the replacement includes: it ends on the date',
            replacement: 'pv-standard-5',
            addOns: [DMS],
            steps: [['2026-12-10T09:00', takes('BUSINESS', 'YEARLY')]],
            costs: [64, 1004.23, 0, 0],
            ends: { 'bv-dms': '2026-12-01' },
        },
        {
            what: 'with an add-on the replacement includes and the new plan does not: it ends on the date all the same',
            replacement: 'pv-standard-3',
            addOns: [PACK],
            tenant: { alsoSold: [PACK] },
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [59, 84.48, 99, 99],
            ends: { 'bv-pack': '2026-12-01' },
        },
        {
            what: 'with an add-on that costs 3 beside the replacement in place of 5',
            replacement: 'pv-business',
            addOns: [WAREHOUSE],
            steps: [['2026-12-10T09:00', takes('BUSINESS', 'YEARLY')]],
            costs: [54, 1007.23, 3.87, 3],
        },
        ...[
            ['booked since the date', (tenant) => tenant.book(WAREHOUSE)],
            [
                'booked since the date, whose contract could not be written',
                (tenant) => booksWithoutAContract(tenant, WAREHOUSE),
            ],
        ].map(([booked, books]) => ({
            what: `with an add-on ${booked}: at 5 until the change`,
            replacement: 'pv-standard-3',
            steps: [
                ['2026-12-05T09:00', books],
                ['2026-12-10T09:00', takes('BUSINESS', 'YEARLY')],
            ],
            costs: [49, 1008.58, 3.87, 3],
        })),
        {
            what: 'with an add-on booked since the date, whose contract names the same plan at the same price: no change of it',
            replacement: 'pv-standard-2',
            steps: [
                ['2026-12-05T09:00', (tenant) => tenant.book(WAREHOUSE)],
                ['2026-12-10T09:00', takes('BUSINESS')],
            ],
            costs: [49, 88.25, 102, 102],
        },
        {
            what: 'with an add-on that moves to a cheaper version on the same date',
            replacement: 'pv-standard-3',
            addOns: [DMS],
            tenant: { alsoSold: [DMS_AT_10] },
            told: [switchesTheAddOn(DMS, DMS_AT_10, DECEMBER)],
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [64, 87.38, 99, 99],
            ends: { 'dms-10': '2026-12-10' },
        },
        {
            what: 'with an add-on whose own price is held to a later date: 8 less 3 beside the old plan, 4 less 3 beside the new',
            replacement: 'pv-standard-3',
            addOns: [WAREHOUSE],
            tenant: { alsoSold: [WAREHOUSE_AT_8] },
            told: [
                (tenant) => tenant.tellsOfTheAddOns(WAREHOUSE, WAREHOUSE_AT_8, FEBRUARY),
                (tenant) => tenant.movesEarly(WAREHOUSE, WAREHOUSE_AT_8),
            ],
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [54, 89.48, 100, 103],
        },
        {
            what: 'with a code that takes 7 off for three months: each month is counted once',
            replacement: 'pv-standard-3',
            tenant: { lines: [sevenOffForThreeMonths()] },
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
            costs: [42, 77.48, 92, 99],
        },
        {
            what: 'with two months free: the second is December, and nothing of it is owed',
            replacement: 'pv-standard-3',
            tenant: {
                lines: [
                    discountLine(49, {
                        promoCode: {
                            code: 'FREE',
                            valueType: 'ABSOLUTE',
                            value: 49,
                            resolvedAmountNet: 49,
                            durationType: 'MONTHS',
                            durationValue: 2,
                        },
                    }),
                ],
            },
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
            costs: [0, 0, 84.48, 99],
        },
        {
            what: 'by the activation of a plan',
            replacement: 'pv-standard-3',
            steps: [['2026-12-10T09:00', activates('BUSINESS')]],
            costs: [49, 113.23, 99, 99],
        },
        {
            what: 'by the activation of a plan, with an add-on the replacement includes and one the plan does',
            replacement: 'pv-standard-3',
            addOns: [PACK, DMS],
            tenant: { alsoSold: [PACK] },
            steps: [['2026-12-10T09:00', activates('BUSINESS')]],
            costs: [74, 117.58, 99, 99],
            ends: { 'bv-pack': '2026-12-01', 'bv-dms': '2026-12-10' },
        },
        {
            what: 'by taking the newer version of the plan at 52, where the replacement costs 47',
            replacement: 'pv-standard-2',
            steps: [['2026-12-10T09:00', takesTheOffer]],
            costs: [49, 50.55, 52, 52],
            reads: [3.55, 47],
        },
        {
            ...DMS_MOVED_IN,
            what: 'inside a period paid for an add-on the replacement includes: it is credited from the date',
            steps: [['2026-12-20T09:00', takes('BUSINESS')]],
            costs: [64, 74.45, 99, 99],
            ends: { 'bv-dms': '2026-12-16' },
            reads: [10.45, 0],
        },
        {
            ...DMS_MOVED_IN,
            what: 'by the newer version, which lacks the add-on the replacement includes: credited from the date',
            steps: [['2026-12-20T09:00', takesTheOffer]],
            costs: [64, 56.26, 52, 52],
            ends: { 'bv-dms': '2026-12-16' },
            reads: [-7.74, 0],
        },
        {
            ...DMS_MOVED_IN,
            what: 'by the newer version in the period after, with an add-on the replacement includes',
            steps: [['2027-01-10T09:00', takesTheOffer]],
            costs: [64, 56.26, 51.13, 52],
            ends: { 'bv-dms': '2026-12-16' },
            reads: [-5.61, 49],
        },
        {
            ...PACK_MOVED_IN,
            what: 'by the newer version, with an add-on both it and the replacement include',
            tenant: { alsoSold: [PACK], onSale: NEWER_AT_55 },
            steps: [['2026-12-20T09:00', takesTheOffer]],
            costs: [59, 55, 55, 55],
            ends: { 'bv-pack': '2026-12-16' },
            reads: [-4, 0],
        },
        {
            ...PACK_MOVED_IN,
            what: 'by the newer version, with an add-on it alone includes: that one ends with the switch',
            replacement: 'pv-standard-5',
            steps: [['2026-12-20T09:00', takesTheOffer]],
            costs: [59, 55.13, 52, 52],
            ends: { 'bv-pack': '2026-12-20' },
            reads: [-3.87, 0],
        },
        // The click tries the move once more, which charges what began before its
        // date, and the page then asks again.
        ...[
            ['to BUSINESS by the month', takes('BUSINESS'), [64, 74.45, 0, 0], 10.45],
            ['to BUSINESS by the year', takes('BUSINESS', 'YEARLY'), [64, 1027.29, 0, 0], 963.29],
            ['by the newer version', takesTheOffer, [64, 56.26, 0, 0], -7.74],
        ].map(([how, take, costs, now]) => ({
            ...DMS_MOVED_IN,
            what: `${how}, where no renewal opened the period the date falls in: the add-on is named for it as well`,
            renewsFrom: NO_WINTER_NIGHT,
            steps: [['2026-12-20T09:00', take]],
            costs,
            ends: { 'bv-dms': '2026-12-16' },
            readsFirst: [now, 64],
            reads: [now, 0],
        })),
        ...[
            ['by the month', takes('BUSINESS'), [64, 56.26, 84.48, 99], [35.48, 41.26]],
            ['by the year', takes('BUSINESS', 'YEARLY'), [64, 56.26, 1004.23, 0], [955.23, 41.26]],
        ].map(([how, take, costs, reads]) => ({
            ...DMS_MOVED_IN,
            what: `to BUSINESS ${how}, with an add-on cancelled to a day after the date: credited from the date all the same`,
            steps: [
                ['2026-12-05T09:00', (tenant) => tenant.endsAddOn(DMS)],
                ['2027-01-10T09:00', take],
            ],
            costs,
            ends: { 'bv-dms': '2027-01-01' },
            reads,
        })),
    ]) {
        test(what, async (t) => {
            const tenant = await aWinter(t, winter);

            assert.deepEqual(byMonth(tenant), costs);
            assert.deepEqual(endsOf(tenant), ends);
            assertBookedAsShown(tenant, reads, readsFirst);
        });
    }

    test('names every period that waited, for the whole subscription', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-3',
            addOns: [DMS],
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
        });

        const [{ reads, since, addOns }] = tenant.clicks;
        assert.equal(reads[1], 128);
        assert.deepEqual(since, ['2026-12-01', '2027-02-01']);
        assert.equal(addOns, null);
        assertBookedAsShown(tenant);
    });

    test('by the year, the newer version credits what is left of the year of an add-on from the date', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-5',
            tenant: { cycle: 'YEARLY', alsoSold: [DMS_BY_THE_YEAR] },
            steps: [
                ['2026-11-16T09:00', (one) => one.booksPastWhatIsDue(DMS_BY_THE_YEAR, 'YEARLY')],
                ['2026-12-10T09:00', takesTheOffer],
            ],
        });

        // 335 of the 350 days charged with 143.84 follow the date.
        assert.deepEqual(byMonth(tenant), [633.84, -137.68, 0, 0]);
        assert.deepEqual(endsOf(tenant), { [DMS_BY_THE_YEAR.id]: '2026-12-01' });
        assertBookedAsShown(tenant, [-137.68, 0]);
    });

    test('says of an add-on the replacement alone includes that it ended on the date, and that its feature goes', async (t) => {
        const reads = async (tenant) => {
            const { addOnsEnding, featuresLost, warnings } =
                await tenant.previewOfTheRoute('BUSINESS');
            const { addOnsEnding: ofTheOffer } = await tenant.offer();
            tenant.read = { addOnsEnding, featuresLost, warnings, ofTheOffer };
        };

        const { read } = await aWinter(t, {
            ...PACK_MOVED_IN,
            addOns: [PACK, DMS],
            steps: [['2026-12-20T09:00', reads]],
        });

        const days = (endings) => endings.map((one) => [one.bundleName, one.endedOn ?? null]);
        assert.deepEqual(days(read.addOnsEnding), [
            ['Pack', '2026-12-16'],
            ['DMS', null],
        ]);
        assert.deepEqual(days(read.ofTheOffer), [['Pack', '2026-12-16']]);
        assert.deepEqual(read.featuresLost, ['NEW']);
        assert.deepEqual(
            read.warnings.map(({ code, params }) => [code, params.date ?? null]),
            [
                ['FEATURE_LOST', null],
                ['ADD_ON_ENDED_AT_RETIREMENT', '2026-12-16'],
                ['ADD_ON_ENDS_WITH_CHANGE', null],
            ],
        );
    });

    test('says without an amount that an add-on ended on the date, where nothing was paid past it', async (t) => {
        const reads = async (tenant) => {
            tenant.read = (await tenant.previewOfTheRoute('BUSINESS')).warnings;
        };

        const { read } = await aWinter(t, {
            replacement: 'pv-standard-5',
            addOns: [DMS],
            steps: [['2026-12-10T09:00', reads]],
        });

        assert.deepEqual(
            read.map(({ code }) => code),
            ['ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT'],
        );
    });

    test('costs the same where nobody can remove what keeps the move from being made', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-5',
            move: NOT_BOOKABLE,
            addOns: [DMS],
            steps: [['2026-12-10T09:00', takes('BUSINESS')]],
        });

        assert.deepEqual(byMonth(tenant), [64, 84.48, 99, 99]);
        assert.deepEqual(endsOf(tenant), { 'bv-dms': '2026-12-01' });
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a change of the tenant’s own is due behind a move nobody can make any more', () => {
    for (const { what, costs, ends = {}, ...winter } of [
        {
            what: 'to ECO by the month, then BUSINESS',
            told: [schedulesFor(JANUARY, 'ECO', 'pv-eco')],
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
            costs: [49, 49, 78.68, 99],
        },
        {
            what: 'to ECO by the year, then BUSINESS by the year, beside DMS',
            addOns: [DMS],
            told: [schedulesFor(JANUARY, 'ECO', 'pv-eco', 'YEARLY')],
            steps: [['2027-01-10T09:00', takes('BUSINESS', 'YEARLY')]],
            costs: [64, 64, 977.09, 0],
            ends: { 'bv-dms': '2027-01-10' },
        },
    ]) {
        test(`is made as the tenant acts, and the time before it charged: ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                move: NOT_BOOKABLE,
                ...winter,
            });

            assert.deepEqual(byMonth(tenant), costs);
            assert.deepEqual(endsOf(tenant), ends);
            assertBookedAsShown(tenant);
        });
    }

    for (const [what, told] of [
        ['to ECO', schedulesFor(JANUARY, 'ECO', 'pv-eco')],
        ['to the year of the same plan', schedulesFor(JANUARY, 'STANDARD', null, 'YEARLY')],
    ]) {
        test(`waits with the move while the tenant does nothing: ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                move: NOT_BOOKABLE,
                told: [told],
            });

            assert.deepEqual(byMonth(tenant), [49, 0, 0, 0]);
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');
        });
    }
});

// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('a change of the tenant’s own is due before the move, and nobody makes it', () => {
    /** The host's query names no change that is due. */
    const unnamed = { onSale: NEWER_AT_55, names: () => [] };
    /** The host has no such query, and nothing makes a scheduled change. */
    const withoutTheQuery = { onSale: NEWER_AT_55, scheduledChangesAreMade: false };
    const neverMade = (tenant) => {
        tenant.run = async () => {};
    };

    for (const { what, costs, ends = { 'bv-dms': '2026-12-01' }, reads, ...winter } of [
        {
            what: 'to BUSINESS by the month: the add-on ends on the date, and December costs 49 until then',
            costs: [64, 84.48, 99, 99],
            reads: [35.48, 49],
        },
        {
            what: 'to BUSINESS by the year',
            take: takes('BUSINESS', 'YEARLY'),
            costs: [64, 1004.23, 0, 0],
            reads: [955.23, 49],
        },
        {
            what: 'to BUSINESS, where the renewals are late',
            renewsFrom: JANUARY,
            costs: [64, 84.48, 99, 99],
            reads: [35.48, 49],
        },
        {
            what: 'to BUSINESS, where the host names no change at all: December was charged on time',
            tenant: withoutTheQuery,
            told: [neverMade],
            costs: [64, 84.48, 99, 99],
            reads: [35.48, 0],
        },
        {
            what: 'to BUSINESS, with an add-on the replacement leaves out: it is paid for until the change',
            replacement: 'pv-standard-3',
            costs: [64, 88.83, 99, 99],
            ends: { 'bv-dms': '2026-12-10' },
            reads: [24.83, 64],
        },
        {
            what: 'to BUSINESS, with the date in the middle of a period',
            from: MID_DECEMBER,
            take: takes('BUSINESS'),
            on: '2026-12-20T09:00',
            costs: [64, 74.45, 99, 99],
            ends: { 'bv-dms': '2026-12-16' },
            reads: [10.45, 64],
        },
        {
            what: 'by an activation of BUSINESS',
            take: activates('BUSINESS'),
            costs: [64, 113.23, 99, 99],
        },
        {
            what: 'by an activation of the version on sale of the same plan',
            take: activates('STANDARD'),
            costs: [64, 69.23, 55, 55],
        },
        {
            what: 'by the end of that add-on alone, which charges it no day past the date',
            tenant: withoutTheQuery,
            told: [neverMade],
            take: endsAtOnce({ endsAddOn: true }),
            costs: [64, 49, 49, 49],
            ends: { 'bv-dms': '2026-12-10' },
            reads: [0, 0],
        },
        {
            what: 'by the end of that add-on alone, paid for past the date: credited from the date',
            tenant: withoutTheQuery,
            told: [neverMade],
            from: MID_DECEMBER,
            take: endsAtOnce({ endsAddOn: true }),
            on: '2026-12-20T09:00',
            costs: [64, 56.26, 49, 49],
            ends: { 'bv-dms': '2026-12-20' },
            reads: [-7.74, 0],
        },
    ]) {
        test(what, async (t) => {
            const {
                take = takes('BUSINESS'),
                on = '2026-12-10T09:00',
                told = [],
                ...rest
            } = winter;
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-5',
                addOns: [DMS],
                tenant: unnamed,
                ...rest,
                told: [schedulesFor(DECEMBER, 'ECO', 'pv-eco'), ...told],
                steps: [[on, take]],
            });

            assert.deepEqual(byMonth(tenant), costs);
            assert.deepEqual(endsOf(tenant), ends);
            assertBookedAsShown(tenant, reads);
        });
    }

    /** Its cancellation, declared in November, lands at the end of January. */
    const cancelledForFebruary = (version) => (tenant) =>
        void Object.assign(tenant.bookingOn(version), {
            canceledAt: new Date(),
            canceledEffectiveAt: FEBRUARY,
        });

    for (const { what, costs, reads, ends = { 'bv-dms': '2026-12-20' }, ...winter } of [
        {
            what: 'booking an add-on that includes it',
            steps: [['2026-12-20T09:00', books(PREMIUM)]],
            costs: [64, 65.94, 74, 74],
            reads: [1.94, 0],
        },
        {
            what: 'booking one that includes it, a month after the date',
            steps: [['2027-01-10T09:00', books(PREMIUM)]],
            costs: [64, 56.26, 66.74, 74],
            ends: { 'bv-dms': '2027-01-10' },
            reads: [10, 0],
        },
        {
            what: 'booking one that includes it, where it had been cancelled for later',
            told: [cancelledForFebruary(DMS)],
            steps: [['2026-12-20T09:00', books(PREMIUM)]],
            costs: [64, 65.94, 74, 74],
            reads: [1.94, 0],
        },
        {
            what: 'booking one that includes both the replacement does',
            replacement: 'pv-business',
            addOns: [DMS, ADD_ONS.calendar],
            tenant: { ...withoutTheQuery, alsoSold: [OFFICE] },
            steps: [['2026-12-20T09:00', books(OFFICE)]],
            costs: [74, 70.78, 74, 74],
            ends: { 'bv-dms': '2026-12-20', 'bv-calendar': '2026-12-20' },
            reads: [-3.22, 0],
        },
        {
            what: 'undoing the cancellation of one that includes it',
            addOns: [DMS, PREMIUM],
            told: [cancelledForFebruary(PREMIUM)],
            steps: [['2026-12-20T09:00', undoesTheEndOf(PREMIUM)]],
            costs: [89, 81.26, 74, 74],
            reads: [-7.74, 0],
        },
    ]) {
        test(`the add-on, paid for past the date, is credited from the date as shown: ${what}`, async (t) => {
            const { told = [], ...rest } = winter;
            const tenant = await aWinter(t, {
                ...DMS_MOVED_IN,
                tenant: withoutTheQuery,
                ...rest,
                told: [schedulesFor(DECEMBER, 'ECO', 'pv-eco'), neverMade, ...told],
            });

            assert.deepEqual(byMonth(tenant), costs);
            assert.deepEqual(endsOf(tenant), ends);
            assertBookedAsShown(tenant, reads);
        });
    }

    test('what the next run credits for another add-on is not named beside the one that ends', async (t) => {
        const { calendar } = ADD_ONS;
        const theCalendarIsOver = (tenant) =>
            void Object.assign(tenant.bookingOn(calendar), {
                canceledAt: utc('2026-11-20'),
                canceledEffectiveAt: utc('2026-12-20'),
            });
        let ending;
        await aWinter(t, {
            replacement: 'pv-business',
            from: MID_DECEMBER,
            addOns: [DMS, calendar],
            tenant: { ...withoutTheQuery, alsoSold: [OFFICE] },
            told: [schedulesFor(DECEMBER, 'ECO', 'pv-eco'), neverMade],
            steps: [
                [
                    '2026-12-20T09:00',
                    async (tenant) => {
                        theCalendarIsOver(tenant);
                        ({ addOnsEnding: ending } = await tenant.previewOfBooking(OFFICE));
                    },
                ],
            ],
        });

        assert.deepEqual(
            ending.map(({ bundleName, creditNet }) => [bundleName, creditNet]),
            [['DMS', 7.74]],
        );
    });

    test('one made on the date of the move leaves nothing behind: the add-on runs on beside it', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-5',
            addOns: [DMS],
            told: [schedulesFor(DECEMBER, 'ECO', 'pv-eco')],
        });

        assert.deepEqual(byMonth(tenant), [64, 44, 44, 44]);
        assert.deepEqual(endsOf(tenant), {});
    });
});

// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('the subscription ends while the move that was due has not been made', () => {
    for (const [what, replacement, costs, reads] of [
        [
            'with DMS running on: 49 and 15 less their rest',
            'pv-standard-3',
            [64, 18.58, 0, 0],
            [-45.42, 64],
        ],
        [
            'with DMS in the replacement: 49 less its rest',
            'pv-standard-5',
            [64, 14.23, 0, 0],
            [-34.77, 49],
        ],
    ]) {
        test(`at once, ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement,
                addOns: [DMS],
                steps: [['2026-12-10T09:00', endsAtOnce()]],
            });

            assert.deepEqual(byMonth(tenant), costs);
            assertBookedAsShown(tenant, reads);
        });
    }

    for (const [when, costs, reads] of [
        ['2026-12-20T09:00', [64, 37.29, 0, 0], [-26.71, 0]],
        ['2027-01-10T09:00', [64, 56.26, 14.23, 0], [-34.77, 41.26]],
    ]) {
        test(`at once on ${when.slice(0, 10)}, with DMS paid for past the date: its credit is named with the rest`, async (t) => {
            const tenant = await aWinter(t, { ...DMS_MOVED_IN, steps: [[when, endsAtOnce()]] });

            assert.deepEqual(byMonth(tenant), costs);
            assertBookedAsShown(tenant, reads);
        });
    }

    test('an add-on ended at once charges nothing that waits for the move, and names nothing', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-3',
            addOns: [DMS],
            steps: [['2026-12-10T09:00', endsAtOnce({ endsAddOn: true })]],
        });

        assert.deepEqual(byMonth(tenant), [64, 0, 0, 0]);
        assertBookedAsShown(tenant, [0, 0]);
    });

    for (const [what, endsAddOn, costs, now] of [
        ['the subscription', false, [64, 39.22, 0, 0], -24.78],
        ['an add-on alone', true, [64, 58.19, 0, 0], -5.81],
    ]) {
        test(`${what} at once, where the move tried first charged what came before its date: the page asks again`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                from: MID_DECEMBER,
                addOns: [DMS],
                renewsFrom: NO_WINTER_NIGHT,
                steps: [['2026-12-20T09:00', endsAtOnce({ endsAddOn })]],
            });

            assert.deepEqual(byMonth(tenant), costs);
            assertBookedAsShown(tenant, [now, 0], [0, 0]);
        });
    }

    for (const { what, back, costs, reads, ...winter } of [
        {
            what: 'on ECO',
            replacement: 'pv-standard-3',
            back: ['ECO', 'MONTHLY'],
            costs: [49, 49, 49, 29],
        },
        {
            what: 'on ECO, where the replacement included DMS',
            replacement: 'pv-standard-5',
            addOns: [DMS],
            back: ['ECO', 'MONTHLY'],
            costs: [64, 49, 49, 29],
        },
        {
            what: 'on BUSINESS by the year, where DMS ran to the end',
            replacement: 'pv-standard-3',
            addOns: [DMS],
            back: ['BUSINESS', 'YEARLY'],
            costs: [64, 64, 64, 990],
        },
        {
            ...DMS_MOVED_IN,
            what: 'on ECO, where DMS was paid for past the date: its credit is taken off January',
            back: ['ECO', 'MONTHLY'],
            costs: [64, 56.26, 49, 29],
            reads: [29, 41.26],
        },
        {
            ...DMS_MOVED_IN,
            what: 'on ECO, where DMS was paid for past the date and nothing is left to charge: its credit is named',
            from: utc('2027-01-16'),
            back: ['ECO', 'MONTHLY'],
            costs: [64, 64, 56.26, 29],
            reads: [21.26, 0],
        },
        {
            ...DMS_MOVED_IN,
            what: 'on ECO, where neither a renewal nor a run came since November: DMS is named up to the date',
            renewsFrom: NO_WINTER_NIGHT,
            runsFrom: NO_WINTER_NIGHT,
            back: ['ECO', 'MONTHLY'],
            costs: [64, 56.26, 49, 29],
            reads: [29, 105.26],
        },
    ]) {
        test(`and the tenant comes back ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                ...winter,
                steps: [...ENDS_IN_FEBRUARY, ['2027-02-05T10:00', returnsTo(...back)]],
            });

            assert.deepEqual(byMonth(tenant), costs);
            assertBookedAsShown(tenant, reads);
        });
    }
});

/** The notice names `replacement` in place of the version the tenant left with. */
const wasToldOf = (replacement) => async (tenant) => {
    const { told } = tenant.account;
    told.splice(
        told.findIndex(({ kind }) => kind === 'version-retired'),
        1,
    );
    await tenant.tellsOfTheRetirement('pv-standard', replacement, DECEMBER);
};

// Such an account comes from a release that neither charged this time as the
// tenant left the version nor ended there what the replacement includes.
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('the tenant left the version, and nothing was charged or credited since the date', () => {
    test('the first run charges December and credits DMS from the date, the second nothing', async (t) => {
        const runs = [];
        await aWinter(t, {
            replacement: 'pv-standard-3',
            addOns: [DMS],
            steps: [
                ['2026-12-10T09:00', (tenant) => tenant.change('BUSINESS')],
                ['2026-12-10T10:00', wasToldOf('pv-standard-5')],
                [
                    '2026-12-20T09:00',
                    async ({ account }) => {
                        const { rows } = account.ledger;
                        const isLeftOut = ({ source, periodStart }) =>
                            source === 'plan' && periodStart >= DECEMBER;
                        rows.splice(0, rows.length, ...rows.filter((row) => !isLeftOut(row)));
                        for (let run = 0; run < 2; run += 1) {
                            const booked = await account.charge(new Date());
                            runs.push(
                                booked.map(({ source, amountNet }) => [source, Number(amountNet)]),
                            );
                        }
                    },
                ],
            ],
        });

        assert.deepEqual(runs, [
            [
                ['plan', 49],
                ['plan', 35.48],
                ['bundle', -4.35],
            ],
            [],
        ]);
    });

    for (const [how, steps, costs] of [
        ['on 1 February', ENDS_IN_FEBRUARY, [64, 66.13, 67, 0]],
        ['at once', [['2027-01-10T09:00', endsAtOnce()]], [64, 66.13, 19.45, 0]],
    ]) {
        test(`an add-on that ran on past the change is not credited as the subscription ends ${how}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                addOns: [DMS],
                steps: [
                    ['2026-12-10T09:00', (one) => one.takeTheOffer()],
                    ['2026-12-10T10:00', wasToldOf('pv-standard-5')],
                    ...steps,
                ],
            });
            tenant.at(at('2027-03-05T10:00'));
            await tenant.account.service.recordChargesBeforeErasing('t1', new Date());

            assert.deepEqual(byMonth(tenant), costs);
            assertBookedAsShown(tenant);
        });
    }
});

// The add-on outlived the change off the first version, as one left with a
// release before could. A store lists the notice of the second first.
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('the version the tenant left for is retired in turn, and that move is not made either', () => {
    /** On to version 3 in December, retired from January on for version 5, which holds DMS. */
    const RETIRED_TWICE = [
        ['2026-12-10T09:00', (tenant) => tenant.takeTheOffer()],
        ['2026-12-10T10:00', wasToldOf('pv-standard-5')],
        [
            '2026-12-10T11:00',
            (tenant) => tenant.tellsOfTheRetirement('pv-standard-3', 'pv-standard-5', JANUARY),
        ],
    ];

    for (const { what, steps, costs, reads, ends } of [
        {
            what: 'the subscription ends on 1 February',
            steps: ENDS_IN_FEBRUARY,
            costs: [64, 66.13, 52, 0],
        },
        {
            what: 'the subscription ends at once',
            steps: [['2027-01-25T09:00', endsAtOnce()]],
            costs: [64, 66.13, 40.26, 0],
        },
        {
            what: 'the tenant takes another plan',
            steps: [['2027-01-25T09:00', takes('BUSINESS')]],
            costs: [64, 66.13, 62.61, 99],
            reads: [10.61, 52],
            ends: { [DMS.id]: '2027-01-01' },
        },
    ]) {
        test(`an add-on it includes ends on the second date and not on the first: ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                addOns: [DMS],
                steps: [...RETIRED_TWICE, ...steps],
            });
            tenant.at(at('2027-03-05T10:00'));
            await tenant.account.service.recordChargesBeforeErasing('t1', new Date());

            assert.deepEqual(byMonth(tenant), costs);
            if (ends) assert.deepEqual(endsOf(tenant), ends);
            assertBookedAsShown(tenant, reads);
        });
    }

    test('what is left of an add-on paid by the year is credited from the second date', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-3',
            tenant: { cycle: 'YEARLY', alsoSold: [DMS_BY_THE_YEAR] },
            steps: [
                ['2026-11-16T09:00', (one) => one.booksPastWhatIsDue(DMS_BY_THE_YEAR, 'YEARLY')],
                ...RETIRED_TWICE,
                ['2027-01-25T09:00', endsAtOnce()],
            ],
        });

        // 124.94 for the 304 days of the add-on from 1 January, and 375.89 for
        // the 280 of the plan from the day it ended.
        assert.deepEqual(byMonth(tenant), [633.84, 0, -500.83, 0]);
        assertBookedAsShown(tenant);
    });
});

// STANDARD with DMS at 15, which the replacement of 16 December includes, and
// ECO chosen for the 2nd: that change leaves the version before the move, also
// where the run makes it weeks later.
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('a change of the tenant’s own is due before the move, and a run still makes it', () => {
    const DECEMBER_2 = utc('2026-12-02');
    const onItsDate = ['2026-12-02T00:15', allRuns];
    const cancelledFor = (version, on) => (tenant) =>
        void Object.assign(tenant.bookingOn(version), {
            canceledAt: new Date(),
            canceledEffectiveAt: on,
        });
    /** The store fails at every attempt to make the change before `heals`. */
    const failsUntil = (heals) => (tenant) =>
        tenant.beforeTheLock((_attempt, who) => {
            if (who !== END_AT_ONCE && new Date() < at(heals)) throw new Error('the store is down');
        });
    /** What the tenant paid in all for the booking of `version`. */
    const paidFor = ({ account }, { id }) => {
        const booking = account.bookings.find((one) => one.bundleVersionId === id);
        return (
            account.ledger.rows
                .filter(({ sourceRef }) => sourceRef === booking.id)
                .reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0) / 100
        );
    };
    const inWinter = (t, { told = [], ...winter }) =>
        aWinter(t, {
            ...DMS_MOVED_IN,
            tenant: { onSale: NEWER_AT_55, alsoSold: [WAREHOUSE] },
            told: [schedulesFor(DECEMBER_2, 'ECO', 'pv-eco'), ...told],
            ...winter,
        });

    for (const { what, costs, told = [], steps = [] } of [
        {
            what: 'DMS, cancelled for January, costs all of December',
            costs: 30,
            told: [cancelledFor(DMS, JANUARY)],
        },
        {
            what: 'DMS, over on the 20th, costs its days to there',
            costs: 24.19,
            told: [cancelledFor(DMS, utc('2026-12-20'))],
        },
        {
            what: 'DMS, ended by an add-on booked on the 20th, costs its days to there',
            costs: 24.19,
            steps: [['2026-12-20T09:00', books(PREMIUM)]],
        },
        {
            what: 'DMS costs all of December, also with a contract written in between',
            costs: 30,
            told: [cancelledFor(DMS, JANUARY)],
            steps: [['2026-12-20T09:00', (tenant) => tenant.book(WAREHOUSE)]],
        },
    ]) {
        for (const [when, made] of [
            ['on its date', { told, steps: [onItsDate, ...steps] }],
            ['on 20 January', { told: [...told, failsUntil('2027-01-10T00:00')], steps }],
        ]) {
            test(`${what}: the change made ${when}`, async (t) => {
                const tenant = await inWinter(t, made);

                assert.equal(tenant.account.subscription.plan, 'ECO', 'premise: it was made');
                assert.equal(paidFor(tenant, DMS), costs);
            });
        }
    }

    // @requirement SC-ADM-080 — Before a deletion by hand the operator reads how much is not charged yet
    test('the operator reads no credit from the date once the subscription is over, and none is booked', async (t) => {
        const isOver = ({ account }) =>
            void Object.assign(account.subscription, {
                canceledAt: new Date(),
                canceledEffectiveAt: JANUARY,
            });
        let named;
        const tenant = await inWinter(t, {
            told: [isOver, failsUntil('2027-01-10T00:00')],
            steps: [
                [
                    '2027-01-05T09:00',
                    async ({ account: { service } }) => {
                        named = await service.workOutDueCharges('t1', new Date());
                    },
                ],
            ],
        });

        assert.deepEqual(named.changeDueSince, DECEMBER_2, 'premise: the change is waited for');
        assert.deepEqual(named.charges, []);
        assert.equal(paidFor(tenant, DMS), 30);
    });

    test('the tenant takes BUSINESS in its place: DMS is credited from the date, once and as shown', async (t) => {
        const tenant = await inWinter(t, {
            // The application's query never names the change.
            tenant: { onSale: NEWER_AT_55, names: () => [] },
            told: [cancelledFor(DMS, JANUARY)],
            steps: [['2027-01-10T09:00', takes('BUSINESS')]],
        });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS', 'premise: they took it');
        assert.equal(paidFor(tenant, DMS), 22.26);
        assertBookedAsShown(tenant);
    });

    // A run makes the change after the end as well, so DMS is credited from the
    // 20th at 5.81 and not from the date. A year nobody would stay for is never
    // begun, and no change stands before the move: 7.74 from the date.
    for (const { what, cycle, reads } of [
        { what: 'which is made after the end', cycle: 'MONTHLY', reads: [-24.78, 0] },
        { what: 'into a year, which the end settles', cycle: 'YEARLY', reads: [-26.71, 0] },
    ]) {
        // @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
        test(`the tenant ends the subscription at once beside a change ${what}: credited as shown`, async (t) => {
            const tenant = await inWinter(t, {
                told: [
                    schedulesFor(DECEMBER_2, 'ECO', 'pv-eco', cycle),
                    failsUntil('2028-01-01T00:00'),
                ],
                steps: [['2026-12-20T09:00', endsAtOnce()]],
            });

            assertBookedAsShown(tenant, reads);
        });
    }

    // At 49 until the end on the 10th, after which no move prices those days any
    // more: whatever brings the tenant back takes the change's place.
    describe('the tenant ended the subscription at once and comes back', () => {
        const endedAtOnce = (t, comesBack) =>
            aWinter(t, {
                replacement: 'pv-standard-3',
                tenant: { onSale: NEWER_AT_55, names: () => [] },
                told: [schedulesFor(DECEMBER, 'ECO', 'pv-eco')],
                steps: [
                    ['2026-12-10T09:00', endsAtOnce()],
                    ['2026-12-20T09:00', comesBack],
                ],
            });

        test('on BUSINESS: the days until the end are charged as shown', async (t) => {
            const tenant = await endedAtOnce(t, returnsTo('BUSINESS', 'MONTHLY'));

            assertBookedAsShown(tenant, [99, 14.23], [0, 0]);
            assert.equal(byMonth(tenant)[1], 113.23);
        });

        test('through a checkout offer: the days until the end are charged', async (t) => {
            const tenant = await endedAtOnce(t, async (one) => {
                const offer = await anOfferBesideADueChange(one);
                await offer.concludes();
            });

            assert.equal(byMonth(tenant)[1], 69.23);
        });
    });
});

// The platform is told to make no such moves any more, so nobody charges the
// time since the date later: a change of the rhythm alone leaves no version.
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('no run makes moves of retirements, and the tenant takes the year', () => {
    for (const { what, steps, told, costs } of [
        {
            what: 'at once',
            steps: [['2026-12-10T09:00', takes('STANDARD', 'YEARLY')]],
            costs: [49, 49, 490, 0],
        },
        {
            what: 'from January on, as they had scheduled',
            told: [schedulesFor(JANUARY, 'STANDARD', null, 'YEARLY')],
            costs: [49, 49, 490, 0],
        },
    ]) {
        test(`December is charged before the year begins, ${what}`, async (t) => {
            const tenant = await aWinter(t, {
                replacement: 'pv-standard-3',
                tenant: { versionsAreRetired: false, onSale: NEWER_AT_55 },
                renewsFrom: NO_WINTER_NIGHT,
                told,
                steps,
            });

            assert.deepEqual(byMonth(tenant), costs);
        });
    }
});

// The notice stands, and the installation makes no such move any more.
// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
test('no run makes moves of retirements, and the tenant books an add-on that includes theirs: the credit from the date is shown', async (t) => {
    const tenant = await aWinter(t, {
        ...DMS_MOVED_IN,
        tenant: { versionsAreRetired: false, onSale: NEWER_AT_55 },
        steps: [['2026-12-20T09:00', books(PREMIUM)]],
    });

    assert.deepEqual(byMonth(tenant), [64, 65.94, 74, 74]);
    assertBookedAsShown(tenant, [1.94, 0]);
});

// @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
describe('the tenant is deleted while the move that was due has not been made', () => {
    const cents = (rows) =>
        rows.reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0);

    for (const { what, replacement, addOns, owed } of [
        { what: 'on the plan alone', replacement: 'pv-standard-3', addOns: [], owed: 98 },
        { what: 'with Warehouse', replacement: 'pv-standard-3', addOns: [WAREHOUSE], owed: 108 },
        { what: 'with DMS beside', replacement: 'pv-standard-3', addOns: [DMS], owed: 128 },
        {
            what: 'with DMS in the replacement',
            replacement: 'pv-standard-5',
            addOns: [DMS],
            owed: 98,
        },
    ]) {
        test(`what is named is what is charged, ${what}: ${owed}`, async (t) => {
            const tenant = await aWinter(t, { replacement, addOns, steps: ENDS_IN_FEBRUARY });
            const { service, ledger } = tenant.account;
            const before = cents(ledger.rows);
            tenant.at(at('2027-03-05T10:00'));

            const named = await service.workOutDueCharges('t1', new Date());
            await service.recordChargesBeforeErasing('t1', new Date());

            assert.equal(named.changeDueSince, null);
            assert.equal(cents([...named.charges, ...named.awaitingRenewal]), owed * 100);
            assert.equal(cents(ledger.rows) - before, owed * 100);
        });
    }
});

// @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
describe('a move that is made after all', () => {
    test('costs the replacement from the date, where the click before it was refused', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-3',
            heals: '2027-01-19',
            addOns: [DMS],
            steps: [
                [
                    '2026-12-10T09:00',
                    async (one) => {
                        const before = await one.stands();
                        one.failAt('commit', new Error('nothing was committed'));

                        await assert.rejects(one.change('BUSINESS', 'YEARLY'));

                        assert.deepEqual(await one.stands(), before);
                    },
                ],
            ],
        });

        assert.deepEqual(byMonth(tenant), [64, 67, 67, 67]);
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-3');
    });

    for (const [ends, says, since] of [
        ['an add-on', 'since when the move is due', '2026-12-01'],
        ['the subscription', 'nothing of a move, since none comes any more', null],
    ]) {
        test(`${ends} ended at once in between: the question says ${says}`, async (t) => {
            const shown = [];
            await aWinter(t, {
                replacement: 'pv-standard-3',
                addOns: [DMS],
                steps: [
                    [
                        '2026-12-10T09:00',
                        async (one) => {
                            const endsAddOn = since !== null;
                            const question = endsAtOnceUnder(one, {
                                featureKey: endsAddOn ? 'DMS' : 'EXPORT',
                                endsAddOn,
                                from: utc('2026-12-05'),
                            });
                            shown.push((await question.showsIt()).stepStillDue);
                        },
                    ],
                ],
            });

            assert.equal(shown[0]?.sinceDays.from ?? null, since);
        });
    }

    test('costs the replacement from the date, where an add-on was ended at once in between', async (t) => {
        const tenant = await aWinter(t, {
            replacement: 'pv-standard-3',
            heals: '2027-01-19',
            addOns: [DMS],
            steps: [
                [
                    '2026-12-10T09:00',
                    (one) =>
                        endsAtOnceUnder(one, {
                            featureKey: 'DMS',
                            endsAddOn: true,
                            from: utc('2026-12-05'),
                        }).endsIt(),
                ],
            ],
        });

        assert.deepEqual(byMonth(tenant), [64, 56.35, 52, 52]);
    });

    test('waits, uncharged, while the tenant does nothing', async (t) => {
        const tenant = await aWinter(t, { replacement: 'pv-standard-3', addOns: [DMS] });

        assert.deepEqual(byMonth(tenant), [64, 0, 0, 0]);
    });
});

// @requirement SC-BUN-116 — An early switch of the plan holds the price of an add-on that costs more beside it
test('an early switch leaves no move to come: another plan before the date costs what it would have', async (t) => {
    const tenant = await aWinter(t, {
        replacement: 'pv-standard-5',
        addOns: [DMS],
        steps: [
            ['2026-11-20T09:00', (one) => one.switchesEarly('pv-standard-5')],
            ['2026-11-25T09:00', takes('BUSINESS')],
        ],
    });

    assert.deepEqual(byMonth(tenant), [67.9, 99, 99, 99]);
});
