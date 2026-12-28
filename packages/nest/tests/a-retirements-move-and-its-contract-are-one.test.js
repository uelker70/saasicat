// A tenant told that their plan version is retired from 1 December 2026 is
// moved to its replacement by the run that comes then, or later. What they pay
// from that day goes by the contract the move writes: the replacement at its
// price, and none of the add-ons it includes. So the move, those ends and the
// contract stand together or not at all, and a run that comes late charges what
// one on time would have.
//
// | the move                                              | November to February   |
// | ----------------------------------------------------- | ---------------------- |
// | on time, six or nine nights late                      | 64 / 99 / 99 / 99      |
// | Signing booked in another tab as it is decided        | 64 / 111 / 111 / 111   |
// | made only after the subscription ended on 1 January   | 49 / 52                |
//
// STANDARD costs 49 and DMS 15; the replacement is BUSINESS at 99, which
// includes DMS, or version 3 of STANDARD at 52. Signing costs 12 beside any plan.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    ON_SALE,
    SIGNING,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { discountLine, utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, cancellationOf, ends } from './helpers/covered-add-ons.js';
import {
    books,
    onStandard,
    sevenOffForThreeMonths,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const { dms: DMS, storage: STORAGE } = ADD_ONS;
const FEBRUARY = utc('2027-02-01');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY];
const DAY = 86_400_000;
const at = (moment) => new Date(`${moment}:00.000Z`);
/** The run a quarter of an hour after the date, and the next one. */
const ON_TIME = at('2026-12-01T00:15');
const NEXT_RUN = at('2026-12-01T00:30');

const MOVED = { moved: 1, failed: 0 };
const FAILED = { moved: 0, failed: 1 };
const NOTHING_DUE = { moved: 0, failed: 0 };

/**
 * The tenant on STANDARD at 49 with DMS, or as `options` say, told that
 * `replacement` takes the place of their version from December.
 */
async function aTenantTold(t, options = {}, replacement = 'pv-business') {
    const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true, ...options });
    await tenant.tellsOfTheRetirement(isBoundTo(tenant), replacement, DECEMBER);
    return tenant;
}

const runs = (tenant, moment) => {
    tenant.at(moment);
    return tenant.runsTheMoves(moment);
};
const isBoundTo = ({ account }) => account.subscription.planVersion.id;
/** What the runs recorded, each as `[action, reason]`. */
const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [
        action.replace('PLAN_VERSION_RETIREMENT_', ''),
        changes.reason ?? null,
    ]);
const linesOf = (contract) =>
    contract.lineItems.map((one) => [one.sourceKey, one.sourceVersionId, Number(one.priceNet)]);
const planLineOf = (contract) => contract.lineItems.find(({ kind }) => kind === 'plan');
const contractsOf = ({ account }) => [...account.contracts.byId.values()];

/** The renewal of the application at `moment`, which opens what has begun and charges it. */
const renews = (tenant, moment) => {
    tenant.at(moment);
    return tenant.account.renew(moment);
};

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
// @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
describe('what the months cost once the move and its contract are one', () => {
    test('on time: DMS ends, and December costs the replacement', async (t) => {
        const tenant = await aTenantTold(t);

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.deepEqual(recorded(tenant), [['MOVE', null]]);
        const [first, second, ...more] = contractsOf(tenant);
        assert.deepEqual(more, []);
        assert.equal(first.effectiveUntil.getTime(), second.effectiveFrom.getTime());
        assert.equal(planLineOf(second).metadata.retirementId, 'ret-1');
        assert.equal(planLineOf(second).metadata.pricedFrom, undefined);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 99, 99, 99]);
    });

    test('Signing booked in another tab as the run decides: moved in the same run, beside it', async (t) => {
        const tenant = await aTenantTold(t);
        tenant.beforeAMoveLocks((attempt) => (attempt === 1 ? tenant.book(SIGNING) : null));

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);
        assert.deepEqual(await runs(tenant, NEXT_RUN), NOTHING_DUE);

        assert.equal(tenant.moveAttempts(), 2);
        assert.deepEqual(recorded(tenant), [['MOVE', null]]);
        const marked = contractsOf(tenant).filter((one) => planLineOf(one).metadata?.retirementId);
        assert.equal(marked.length, 1);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 111, 111, 111]);
    });

    for (const nights of [6, 9]) {
        test(`a run ${nights} nights late charges December once, and gives back the DMS it was charged for`, async (t) => {
            const tenant = await aTenantTold(t);
            await renews(tenant, at('2026-12-01T03:00'));
            const [dms] = tenant.account.bookings;

            assert.deepEqual(await runs(tenant, new Date(ON_TIME.getTime() + nights * DAY)), MOVED);

            assert.deepEqual(cancellationOf(dms), [DECEMBER, DECEMBER]);
            assert.deepEqual(ends(tenant.account), [[dms.id, DECEMBER.toISOString()]]);
            assert.deepEqual(
                tenant.account.entries().filter(([start]) => start === '2026-12-01'),
                [
                    ['2026-12-01', 'bundle', 'renewal', 15],
                    ['2026-12-01', 'bundle', 'credit', -15],
                    ['2026-12-01', 'plan', 'renewal', 99],
                ],
            );
        });
    }

    test('an add-on cancelled for later has ended when the run comes: it is in no contract, and its last month is charged once', async (t) => {
        const tenant = await aTenantTold(
            t,
            { startedAt: JANUARY, addOns: [SIGNING] },
            'pv-business',
        );
        tenant.account.told[0].content.effectiveAt = FEBRUARY.toISOString();
        await renews(tenant, at('2027-02-01T03:00'));
        const [signing] = tenant.account.bookings;
        Object.assign(signing, {
            canceledAt: at('2027-02-02T09:00'),
            canceledEffectiveAt: utc('2027-03-01'),
        });
        await renews(tenant, at('2027-03-01T03:00'));

        assert.deepEqual(await runs(tenant, at('2027-03-12T00:15')), MOVED);

        const contract = await tenant.contractAt(new Date());
        assert.equal(Number(contract.priceSnapshot.totalNet), 99);
        assert.deepEqual(linesOf(contract), [['BUSINESS', 'pv-business', 99]]);
        assert.equal(planLineOf(contract).metadata.pricedFrom, undefined);
        const ofSigning = tenant.account.ledger.rows.filter(
            (row) => row.source === 'bundle' && row.periodStart >= FEBRUARY,
        );
        assert.deepEqual(
            ofSigning.map((row) => [row.origin, row.amountNet]),
            [['renewal', 12]],
        );
    });

    const TEN_PERCENT = () => ({
        ...discountLine(4.9, {
            promoCode: {
                code: 'CODE',
                valueType: 'PERCENT',
                value: 10,
                resolvedAmountNet: 4.9,
                durationType: 'MONTHS',
                durationValue: 3,
            },
        }),
        billingCycle: 'monthly',
    });
    const STORAGE_FROM_FEBRUARY = [books(STORAGE, '2027-02-05T09:00')];
    for (const { what, line, more = [], total } of [
        { what: '7 off for three months', line: sevenOffForThreeMonths, total: 248 },
        {
            what: '7 off for three months, and Storage booked on 5 February',
            line: sevenOffForThreeMonths,
            more: STORAGE_FROM_FEBRUARY,
            total: 267.29,
        },
        { what: '10 per cent off for three months', line: TEN_PERCENT, total: 254.3 },
        {
            what: '10 per cent off for three months, and Storage booked on 5 February',
            line: TEN_PERCENT,
            more: STORAGE_FROM_FEBRUARY,
            total: 273.59,
        },
    ]) {
        for (const run of ['2027-02-01T00:15', '2027-02-20T09:00', '2027-03-13T00:15']) {
            test(`from 49 to 55 on 1 February with ${what}, moved on ${run}: January to May cost ${total}`, async (t) => {
                const { account } = await throughTheNights(t, {
                    tenant: onStandard({ startedAt: JANUARY, lines: [line()] }),
                    steps: [
                        [
                            '2027-01-02T09:00',
                            (tenant) =>
                                tenant.tellsOfTheRetirement(
                                    'pv-standard',
                                    'pv-standard-6',
                                    FEBRUARY,
                                ),
                        ],
                        [run, (tenant) => tenant.runsTheMoves(at(run))],
                        ...more,
                    ].sort(([a], [b]) => a.localeCompare(b)),
                    until: '2027-05-05',
                    order: { first: 'renewal', fails: 0 },
                });

                const cents = account.ledger.rows
                    .map((row) => Math.round(Number(row.amountNet) * 100))
                    .reduce((sum, one) => sum + one, 0);
                assert.equal(cents / 100, total);
            });
        }
    }
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('a move that cannot be written leaves nothing of it, and the next run makes it', () => {
    const REASONS = {
        change: 'failed',
        end: 'add-ons-not-ended',
        record: 'add-ons-not-ended',
        contract: 'contract-not-written',
        commit: 'failed',
    };
    for (const [place, reason] of Object.entries(REASONS)) {
        test(`the store fails at the ${place}`, async (t) => {
            const tenant = await aTenantTold(t);
            tenant.at(ON_TIME);
            const before = await tenant.stands();
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

            assert.deepEqual(await tenant.stands(), before);
            assert.deepEqual(recorded(tenant), [['MOVE_FAILED', reason]]);
            assert.deepEqual(await runs(tenant, NEXT_RUN), MOVED);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 99, 99, 99]);
        });
    }

    test('something booked before every attempt: recorded as moved, and made by the next run', async (t) => {
        const tenant = await aTenantTold(t, { addOns: [] });
        const booked = [SIGNING, STORAGE, ADD_ONS.calendar];
        tenant.beforeAMoveLocks((attempt) =>
            attempt <= booked.length ? tenant.book(booked[attempt - 1]) : null,
        );

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

        assert.equal(isBoundTo(tenant), 'pv-standard');
        assert.deepEqual(recorded(tenant), [['MOVE_FAILED', 'subscription-moved']]);
        assert.deepEqual(await runs(tenant, NEXT_RUN), MOVED);
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('what the contract of the move names', () => {
    test('a code redeemed as the run decides', async (t) => {
        const tenant = await aTenantTold(t);
        const code = {
            code: 'WELCOME',
            valueType: 'ABSOLUTE',
            value: 5,
            durationType: 'MONTHS',
            durationValue: 2,
            redeemedAt: CHANGE,
        };
        tenant.beforeAMoveLocks((attempt) => (attempt === 1 ? tenant.redeems(code) : null));

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(tenant.moveAttempts(), 2);
        assert.deepEqual(recorded(tenant), [['MOVE', null]]);
        // 5 with the tax of 19 % in it, for two months.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 94.8, 94.8, 99]);
    });

    test('the tax decided once the subscriber moved to another country', async (t) => {
        const tenant = await aTenantTold(t, { taxAdapter: true });
        const { subscribers } = tenant.platform;
        tenant.beforeAMoveLocks(async (attempt) => {
            if (attempt > 1) return;
            const { id } = await subscribers.findByTenantId('t1');
            await subscribers.updateContact(id, { country: 'DE' }, 'admin@example.com');
        });

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.deepEqual(recorded(tenant), [['MOVE', null]]);
        assert.equal((await tenant.contractAt(new Date())).priceSnapshot.vatRate, 19);
    });

    test('the notice the subscriber agreed to, whatever the file names today', async (t) => {
        const tenant = await aTenantTold(t, { noticeDays: 30 });

        await runs(tenant, ON_TIME);

        const contract = await tenant.contractAt(new Date());
        assert.equal(planLineOf(contract).sourceVersionId, 'pv-business');
        assert.equal(contract.cancellationNoticeDays, 30);
    });

    test('the end of a subscription cancelled for later', async (t) => {
        const tenant = await aTenantTold(t, {
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: FEBRUARY },
        });

        await runs(tenant, ON_TIME);

        assert.deepEqual((await tenant.contractAt(new Date())).effectiveUntil, FEBRUARY);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 99, 99, 0]);
    });

    test('the version told of, where another is on sale by now', async (t) => {
        const tenant = await aTenantTold(t, {
            onSale: { ...ON_SALE, BUSINESS: 'pv-business-2' },
        });

        await runs(tenant, ON_TIME);

        assert.equal(isBoundTo(tenant), 'pv-business');
        assert.deepEqual(linesOf(await tenant.contractAt(new Date()))[0], [
            'BUSINESS',
            'pv-business',
            99,
        ]);
    });

    test('an add-on at the price its version has beside the replacement, whatever the installation’s own source says', async (t) => {
        const ARCHIVE = addOn('bv-archive', 'Archive', ['ARCHIVE'], 15, {
            pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '12.00', yearlyNet: null }],
        });
        const tenant = await aTenantTold(t, {
            addOns: [ARCHIVE],
            alsoSold: [ARCHIVE],
            sourcePriceOf: ({ monthlyNet }) => Number(monthlyNet),
        });

        await runs(tenant, ON_TIME);

        assert.deepEqual(linesOf(await tenant.contractAt(new Date()))[1], [
            'ARCHIVE',
            'bv-archive',
            12,
        ]);
        // Its December had begun, at the price agreed for it, when the contract did.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 114, 111, 111]);
    });

    const besideStandardOnly = (id, name, feature) =>
        addOn(id, name, [feature], 5, {
            monthlyNet: null,
            pricingOverrides: [{ planId: 'STANDARD', monthlyNet: '5.00', yearlyNet: null }],
        });

    test('no add-on without a price there: the move stays due, and is recorded once for each add-on', async (t) => {
        const TRAIL = besideStandardOnly('bv-trail', 'Trail', 'TRAIL');
        const RADAR = besideStandardOnly('bv-radar', 'Radar', 'RADAR');
        const tenant = await aTenantTold(t, { addOns: [TRAIL, RADAR], alsoSold: [TRAIL, RADAR] });
        tenant.at(ON_TIME);
        const before = await tenant.stands();

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);
        assert.deepEqual(await runs(tenant, NEXT_RUN), FAILED);
        assert.deepEqual(await tenant.stands(), before);
        const first = tenant.audited[0].changes.params.bundleName;
        const putRight = [TRAIL, RADAR].find(({ label }) => label === first);
        putRight.monthlyNet = '5.00';
        assert.deepEqual(await runs(tenant, at('2026-12-01T00:45')), FAILED);

        assert.deepEqual(
            tenant.audited.map(({ action, changes: { reason, code, params } }) => [
                action,
                reason,
                code,
                params.bundleName,
            ]),
            [first, first === 'Trail' ? 'Radar' : 'Trail'].map((name) => [
                'PLAN_VERSION_RETIREMENT_MOVE_FAILED',
                'contract-refused',
                'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                name,
            ]),
        );
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('a run that comes once the subscription has ended', () => {
    /** The tenant at 49, told of 52 from December and cancelled for 1 January, their December begun. */
    async function aTenantLeaving(t, options = {}) {
        const tenant = await aTenantTold(t, { addOns: [], ...options }, 'pv-standard-3');
        Object.assign(tenant.account.subscription, {
            canceledAt: CHANGE,
            canceledEffectiveAt: JANUARY,
        });
        await tenant.freeze.endOnCancellation('t1');
        await renews(tenant, at('2026-12-01T03:00'));
        return tenant;
    }
    const FOUR_DAYS_ON = at('2027-01-05T00:15');

    test('charges the last month at the replacement’s price, under a contract that ends with the subscription', async (t) => {
        const tenant = await aTenantLeaving(t);

        assert.deepEqual(await runs(tenant, FOUR_DAYS_ON), MOVED);
        const written = contractsOf(tenant).length;
        assert.deepEqual(await runs(tenant, at('2027-01-06T00:15')), NOTHING_DUE);

        assert.equal(contractsOf(tenant).length, written);
        const contract = contractsOf(tenant).at(-1);
        assert.ok(contract.effectiveFrom < JANUARY);
        assert.deepEqual(contract.effectiveUntil, JANUARY);
        assert.deepEqual(await tenant.chargedBy([NOVEMBER, DECEMBER, JANUARY]), [49, 52, 0]);
    });

    test('leaves the change scheduled for the day after it to be made next, at that plan’s price', async (t) => {
        const tenant = await aTenantTold(
            t,
            { addOns: [], planVersionId: 'pv-business' },
            'pv-business-2',
        );
        Object.assign(tenant.account.subscription, {
            canceledAt: CHANGE,
            canceledEffectiveAt: JANUARY,
        });
        await tenant.freeze.endOnCancellation('t1');
        tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2026-12-02') });

        assert.deepEqual(await runs(tenant, FOUR_DAYS_ON), MOVED);
        assert.deepEqual(await tenant.run(FOUR_DAYS_ON), { applied: 1 });

        const contract = contractsOf(tenant).at(-1);
        assert.deepEqual(linesOf(contract), [['ECO', 'pv-eco', 29]]);
        assert.deepEqual(contract.effectiveUntil, JANUARY);
        // The month paid when the change came runs on: 94 of the replacement.
        assert.deepEqual(await tenant.chargedBy([NOVEMBER, DECEMBER, JANUARY]), [99, 94, 0]);
    });

    test('is not made for one ended at once, which leaves no contract to succeed', async (t) => {
        const tenant = await aTenantTold(t, { addOns: [] }, 'pv-standard-3');
        await renews(tenant, at('2026-12-01T03:00'));
        tenant.at(at('2026-12-10T09:00'));
        Object.assign(tenant.account.subscription, {
            canceledAt: new Date(),
            canceledEffectiveAt: new Date(),
            status: 'CANCELED',
        });
        await tenant.freeze.endOnCancellation('t1');

        assert.deepEqual(await runs(tenant, FOUR_DAYS_ON), FAILED);

        assert.equal(isBoundTo(tenant), 'pv-standard');
        assert.deepEqual(recorded(tenant), [['MOVE_FAILED', 'no-contract']]);
        assert.deepEqual(await tenant.chargedBy([NOVEMBER, DECEMBER, JANUARY]), [49, 0, 0]);
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('a move that ends in no contract', () => {
    test('in a trial', async (t) => {
        const tenant = await aTenantTold(t, {
            subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
            charged: false,
        });
        const written = contractsOf(tenant).length;

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(isBoundTo(tenant), 'pv-business');
        assert.equal(contractsOf(tenant).length, written);
        assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [DECEMBER, DECEMBER]);
    });

    test('without an account it still ends in one', async (t) => {
        const tenant = await aTenantTold(t, { keepsAnAccount: false, heals: false });

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.deepEqual(linesOf(await tenant.contractAt(new Date()))[0], [
            'BUSINESS',
            'pv-business',
            99,
        ]);
    });
});

// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
test('two runs at once: one move, one contract', async (t) => {
    const tenant = await aTenantTold(t);
    tenant.at(ON_TIME);

    const outcomes = await Promise.all([
        tenant.runsTheMoves(ON_TIME),
        tenant.runsTheMoves(ON_TIME),
    ]);

    assert.equal(
        outcomes.reduce((sum, { moved }) => sum + moved, 0),
        1,
    );
    assert.equal(contractsOf(tenant).length, 2);
    assert.deepEqual(recorded(tenant), [['MOVE', null]]);
    assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 99, 99, 99]);
});
