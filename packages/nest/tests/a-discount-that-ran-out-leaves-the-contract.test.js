// A contract written while a subscription runs — a reduction announced, a
// vocabulary carried over, a booking that moved — repeats the discounts of the
// one it follows. The customer gets it as a confirmation, so it states what is
// left of them: what the first period it prices costs, as the account charges
// that period.
//
// Each total is held against the amount written out beside the case and against
// what the account asks once the period was charged.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { DiscountsAsCharged } from '../dist/billing/index.js';

import {
    START,
    DECEMBER,
    JANUARY,
    FEBRUARY,
    aTenantWithAContractAhead,
} from './helpers/a-contract-ahead.js';
import {
    DMS,
    DMS_BY_THE_YEAR,
    agreed,
    codeFor,
    contractsOver,
    dmsHeld,
    onDms,
    onPlan,
    planHeld,
    promotion,
    reductionLine,
    refreshed,
    sumOf,
    writtenAgain,
} from './helpers/a-contract-written-again.js';
import { discountLine, line, utc } from './helpers/charge-journal.js';
import { promotion as offered } from './helpers/checkout-catalogue.js';
import { ADD_ONS, LATER_VERSIONS } from './helpers/covered-add-ons.js';

const FREE = [agreed(onPlan(49, 3))];

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a contract written while a discount runs out', () => {
    const cases = [
        // The month it is written in is paid for: it prices the next one.
        [
            'three free months, reduced in the first',
            { lines: FREE, reduction: { net: 10 }, at: '2026-01-15' },
            0,
        ],
        ['reduced in the second', { lines: FREE, reduction: { net: 10 }, at: '2026-02-15' }, 0],
        ['reduced in the third', { lines: FREE, reduction: { net: 10 }, at: '2026-03-15' }, 39],
        ['reduced in the fourth', { lines: FREE, reduction: { net: 10 }, at: '2026-04-15' }, 39],
        ['reduced in the fifth', { lines: FREE, reduction: { net: 10 }, at: '2026-05-15' }, 39],
        ['refreshed in the second', { lines: FREE, at: '2026-02-15' }, 0],
        ['refreshed in the third', { lines: FREE, at: '2026-03-15' }, 49],
        ['refreshed in the fourth', { lines: FREE, at: '2026-04-15' }, 49],
        ['refreshed in the fifth', { lines: FREE, at: '2026-05-15' }, 49],
        [
            'a promotion on an add-on is over, the one on the plan runs',
            {
                lines: [agreed(onPlan(20, 12), onDms(5, 3))],
                dms: DMS,
                reduction: { net: 10 },
                at: '2026-05-15',
            },
            34,
        ],
        [
            'the one on the plan is over, the one on the add-on runs',
            {
                lines: [agreed(onPlan(20, 3), onDms(5, 12))],
                dms: DMS,
                reduction: { net: 10 },
                at: '2026-05-15',
            },
            49,
        ],
        [
            'a code for three billing periods, in the second',
            { lines: [codeFor(10, 'BILLING_CYCLES', 3)], reduction: { net: 10 }, at: '2026-02-15' },
            29,
        ],
        [
            'a code for three billing periods, in the fourth',
            { lines: [codeFor(10, 'BILLING_CYCLES', 3)], reduction: { net: 10 }, at: '2026-04-15' },
            39,
        ],
        [
            'a percentage that names no duration, after the first period',
            {
                lines: [agreed(promotion('STANDARD', 9.8, 20, 'percent'))],
                reduction: { net: 10 },
                at: '2026-02-15',
            },
            39,
        ],
        [
            'a line an application wrote itself, after the first period',
            { lines: [line('discount', 'own', -20)], reduction: { net: 10 }, at: '2026-02-15' },
            39,
        ],
        [
            'two months of it left at the start of the year, in its sixth month',
            {
                cycle: 'yearly',
                lines: [agreed(onPlan(20, 2))],
                reduction: { net: 100 },
                at: '2026-06-15',
            },
            390,
        ],
        [
            'fourteen months off an add-on by the month beside a year',
            {
                cycle: 'yearly',
                dms: DMS,
                lines: [agreed(onDms(5, 14))],
                reduction: { net: 100 },
                at: '2026-06-15',
            },
            560,
        ],
        [
            'the same, refreshed',
            { cycle: 'yearly', dms: DMS, lines: [agreed(onDms(5, 14))], at: '2026-06-15' },
            660,
        ],
        [
            'fourteen months off an add-on by the year, which took them at once',
            {
                cycle: 'yearly',
                dms: DMS_BY_THE_YEAR,
                lines: [agreed(onDms(5, 14))],
                reduction: { net: 100 },
                at: '2026-06-15',
            },
            540,
        ],
        [
            'a price held until the period begins',
            {
                dms: DMS,
                lines: [dmsHeld(3, '2026-04-01')],
                reduction: { net: 10 },
                at: '2026-03-15',
            },
            54,
        ],
        [
            'a price held a day longer',
            {
                dms: DMS,
                lines: [dmsHeld(3, '2026-04-02')],
                reduction: { net: 10 },
                at: '2026-03-15',
            },
            51,
        ],
        [
            'a price held until a day long past',
            {
                dms: DMS,
                lines: [dmsHeld(3, '2026-02-01')],
                reduction: { net: 10 },
                at: '2026-05-15',
            },
            54,
        ],
        [
            'the same, DMS booked again on the version it is held on',
            {
                dms: DMS,
                lines: [dmsHeld(3, '2026-12-01')],
                rebookedOn: utc('2026-03-01'),
                reduction: { net: 10 },
                at: '2026-03-15',
            },
            54,
        ],
        [
            'held for the booking that runs, beside one that ended',
            {
                dms: DMS,
                lines: [dmsHeld(3, '2026-12-01', 'booking-2')],
                rebookedOn: utc('2026-03-01'),
                reduction: { net: 10 },
                at: '2026-03-15',
            },
            51,
        ],
        [
            'the plan’s price held until the period begins',
            { lines: [planHeld(4, '2026-04-01')], at: '2026-03-15' },
            49,
        ],
        [
            'the plan’s price held a day longer',
            { lines: [planHeld(4, '2026-04-02')], at: '2026-03-15' },
            45,
        ],
        [
            'the plan’s price held on a version it is not on',
            { lines: [planHeld(4, '2026-12-01', 'pv-replaced')], at: '2026-03-15' },
            49,
        ],
        [
            'the same beside a year',
            {
                cycle: 'yearly',
                lines: [{ ...planHeld(40, '2028-01-01', 'pv-replaced'), billingCycle: 'yearly' }],
                at: '2026-06-15',
            },
            490,
        ],
        [
            'billed on the 31st, written in a month that has no 31st',
            {
                starts: utc('2026-01-31'),
                lines: [agreed(onPlan(20, 3))],
                reduction: { net: 10 },
                at: '2026-03-10',
            },
            19,
        ],
        [
            'billed on the 31st, once it is over',
            {
                starts: utc('2026-01-31'),
                lines: [agreed(onPlan(20, 3))],
                reduction: { net: 10 },
                at: '2026-04-10',
            },
            39,
        ],
        [
            'nothing paid for yet: it counts from the first paid period',
            {
                paidFrom: utc('2026-03-01'),
                lines: [agreed(onPlan(20, 1))],
                reduction: { net: 10 },
                at: '2026-02-15',
            },
            19,
        ],
    ];
    for (const [what, { at, ...world }, costs] of cases) {
        test(`${what}: ${costs}`, async () => {
            const { contract, asked } = await writtenAgain({ ...world, at: utc(at) });
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
        });
    }

    // The cancellation's counter-entry is the last thing the plan was charged.
    const afterACancellation = [
        ['refreshed once it is over', { lines: FREE, at: '2026-05-15' }, 49],
        ['reduced once it is over', { lines: FREE, reduction: { net: 10 }, at: '2026-05-15' }, 39],
        ['refreshed while it runs', { lines: [agreed(onPlan(20, 6))], at: '2026-05-15' }, 29],
        [
            'by the year, reduced once it is over',
            {
                cycle: 'yearly',
                lines: [agreed(onPlan(20, 2))],
                reduction: { net: 100 },
                at: '2026-06-15',
            },
            390,
        ],
    ];
    for (const [what, { at, ...world }, costs] of afterACancellation) {
        test(`the invoice of the period that runs cancelled, ${what}: ${costs}`, async () => {
            const given = { ...world, owing: 25, at: utc(at) };
            const { contract, asked } = await writtenAgain(given);
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
        });
    }

    // One line for the plan and DMS, and then a line each in the offer after it.
    const ON_BOTH = [agreed(onPlan(20, 12), onDms(5, 3))];
    const ofDms = (...promotions) => ({
        ...agreed(...promotions),
        sourceKey: 'promotion-DMS:DMS',
    });
    const ON_EACH = [agreed(onPlan(20, 12)), ofDms(onDms(5, 3))];
    const IN_ONE = 'one line';
    // Each is named on the line it was agreed on first, as the account books it.
    const agreedAgain = [
        ['refreshed in the second month', { at: '2026-02-15' }, 39, [-20, -5]],
        ['reduced in the second', { reduction: { net: 10 }, at: '2026-02-15' }, 29, [-20, -5, -10]],
        ['refreshed once the one on the add-on is over', { at: '2026-05-15' }, 44, [-20]],
    ];
    for (const [what, { at, ...world }, costs, onEach] of agreedAgain) {
        for (const [form, lines] of Object.entries({ [IN_ONE]: ON_BOTH, 'two lines': ON_EACH })) {
            const discounts =
                form === IN_ONE && onEach.length > 1 ? [-25, ...onEach.slice(2)] : onEach;
            test(`agreed in ${form} and again in two, ${what}: ${costs}`, async () => {
                const given = { ...world, lines, again: ON_EACH, dms: DMS, at: utc(at) };
                const { contract, asked } = await writtenAgain(given);
                assert.equal(asked, costs, 'what the account asks');
                assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
                assert.deepEqual(
                    contract.lineItems
                        .filter(({ kind }) => kind === 'discount')
                        .map(({ priceNet }) => priceNet),
                    discounts,
                );
            });
        }
    }

    // The code runs for a year from February, beside a promotion that began in January.
    const CODE = { code: 'CODE', durationType: 'BILLING_CYCLES', durationValue: 12 };
    const besideTheCode = (...promotions) => {
        const without = agreed(...promotions);
        return discountLine(2 - without.priceNet, {
            promoCode: { ...CODE, resolvedAmountNet: 2 },
            promotions,
        });
    };
    const againBesideACode = [
        [
            'refreshed in the second month',
            { lines: [agreed(onPlan(20, 3))], at: '2026-02-15' },
            42,
            [-20, -2],
        ],
        [
            'refreshed as the promotion ends',
            { lines: [agreed(onPlan(20, 3))], at: '2026-03-15' },
            62,
            [-2],
        ],
        [
            'reduced as the promotion ends',
            { lines: [agreed(onPlan(20, 3))], reduction: { net: 10 }, at: '2026-03-15' },
            52,
            [-2, -10],
        ],
        [
            'refreshed as the one on the add-on ends, that on the plan begun with the code',
            {
                lines: [ofDms(onDms(5, 3))],
                again: [besideTheCode(onPlan(20, 3), onDms(5, 3))],
                at: '2026-03-15',
            },
            42,
            [-22],
        ],
    ];
    for (const [what, { at, again, ...world }, costs, discounts] of againBesideACode) {
        test(`agreed again beside a code, ${what}: ${costs}`, async () => {
            const { contract, asked } = await writtenAgain({
                again: again ?? [besideTheCode(onPlan(20, 3))],
                dms: DMS,
                at: utc(at),
                ...world,
            });
            assert.equal(asked, costs, 'what the account asks');
            assert.equal(contract.priceSnapshot.totalNet, costs, 'what the contract states');
            assert.deepEqual(
                contract.lineItems
                    .filter(({ kind }) => kind === 'discount')
                    .map(({ priceNet }) => priceNet),
                discounts,
            );
        });
    }

    test('agreed again in two lines, the rest a year took off an add-on stays taken', async () => {
        const { contract, asked } = await writtenAgain({
            cycle: 'yearly',
            dms: DMS_BY_THE_YEAR,
            lines: [agreed(onPlan(100, 1), onDms(5, 14))],
            again: [agreed(onPlan(100, 1)), ofDms(onDms(5, 14))],
            reduction: { net: 100 },
            at: utc('2026-06-15'),
        });
        assert.equal(asked, 540);
        assert.equal(contract.priceSnapshot.totalNet, 540);
    });

    test('without a charge journal it counts from the contract it was agreed in', async () => {
        const { contract } = await writtenAgain({
            lines: [agreed(onPlan(20, 3))],
            reduction: { net: 10, from: '2026-05-15' },
            at: utc('2026-05-15'),
            keepsAnAccount: false,
        });
        assert.equal(contract.priceSnapshot.totalNet, 39);
    });

    test('reads the account, the bookings and the withdrawals on the transaction of its caller', async () => {
        const { account, contract } = await writtenAgain({
            dms: DMS,
            lines: [dmsHeld(3, '2026-12-01')],
            at: utc('2026-03-15'),
        });
        const tx = {};
        const on = [];
        const recording = (port, method, handle) => ({
            [method]: async (key, given) => {
                on.push([method, given === tx]);
                return handle ? handle(key) : port[method](key);
            },
        });
        const contracts = await contractsOver(account);
        const discounts = new DiscountsAsCharged(
            { installationZone: 'UTC', ...recording(contracts, 'list') },
            recording(null, 'findForTenant', () => account.subscription),
            recording(account.ledger, 'listBySubscriber'),
            recording(null, 'listBySubscription', () => account.bookings),
            {
                list: async (given) => (
                    on.push(['withdrawals', given === tx]),
                    account.withdrawals
                ),
            },
        );
        const lines = [...contract.lineItems, reductionLine({ net: 10 })];
        await discounts.inSuccessorOf(contract, lines, utc('2026-04-15'), tx);
        assert.deepEqual(on, [
            ['list', true],
            ['findForTenant', true],
            ['listBySubscriber', true],
            ['listBySubscription', true],
            ['withdrawals', true],
        ]);
    });

    test('names a discount that is over no longer, and the account books nothing twice', async () => {
        const { account, contract } = await writtenAgain({
            lines: FREE,
            reduction: { net: 10 },
            at: utc('2026-05-15'),
        });
        const discounts = contract.lineItems.filter(({ kind }) => kind === 'discount');
        assert.deepEqual(
            discounts.map(({ priceNet, metadata }) => [priceNet, metadata.reduction.withdrawalId]),
            [[-10, 'fw-1']],
        );
        const booked = account.ledger.rows.length;
        await account.renew(utc('2026-06-20'));
        assert.equal(account.ledger.rows.length, booked);
    });
});

// @requirement SC-ENTL-029 — An operator carries a changed vocabulary into running contracts, and sees it first
describe('a refresh of a contract whose discount ran out', () => {
    test('says that the price it states changes', async () => {
        const { outcome } = await writtenAgain({ lines: FREE, at: utc('2026-05-15') });
        const total = outcome.money.find(({ field }) => field === 'priceSnapshot.totalNet');
        assert.deepEqual([total.after, outcome.features.added], [49, ['EXPORT_ALL']]);
    });

    test('writes nothing where the features are the same', async () => {
        const { account } = await writtenAgain({ lines: FREE, at: utc('2026-05-15') });
        const outcome = await refreshed(account, {
            at: utc('2026-06-15'),
            ledger: account.ledger,
        });
        assert.deepEqual([outcome.changes, outcome.successorId], [false, null]);
    });
});

// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('a contract that follows the bookings', () => {
    const free = offered({ type: 'intro', value: { price: 0, months: 3 } });
    const MARCH = utc('2027-03-16');
    const APRIL = utc('2027-04-16');
    const ofPeriod = ({ account }, start) =>
        sumOf(account.ledger.rows.filter((row) => row.periodStart.getTime() === start.getTime()));

    /** The contract that stands names `discount` as well, as if it had been agreed with the rest. */
    async function alsoAgreed(tenant, discount) {
        const contract = await tenant.standing();
        const off = { ...contract.lineItems[0], ...agreed(discount), id: 'line-off' };
        const lineItems = [...contract.lineItems, off];
        tenant.account.contracts.byId.set(contract.id, { ...contract, lineItems });
    }

    /** Three free months are over, and the fourth is paid for. */
    async function inTheFourthMonth(t, { booked = null } = {}) {
        const versions = [...Object.values(ADD_ONS), LATER_VERSIONS.dms2];
        const tenant = await aTenantWithAContractAhead(t, { promotions: [free], versions });
        const booking = booked && (await tenant.book(booked));
        await tenant.startsPaying();
        await tenant.pays(DECEMBER, JANUARY);
        await tenant.pays(JANUARY, FEBRUARY);
        await tenant.pays(FEBRUARY, MARCH);
        return { tenant, booking };
    }

    test('states no discount that is over where a booking moved on', async (t) => {
        const { tenant, booking } = await inTheFourthMonth(t, { booked: ADD_ONS.dms });
        const now = utc('2027-02-20');
        tenant.at(now);
        tenant.account.bookings.find(({ id }) => id === booking.id).bundleVersionId =
            LATER_VERSIONS.dms2.id;

        await tenant.contractsAhead.keepInStep('t1', 'sub-1', now);

        const contract = await tenant.contracts.findActiveByTenantId('t1', now);
        const version = contract.lineItems.find(({ kind }) => kind === 'bundle');
        assert.deepEqual([contract.effectiveFrom, version.sourceVersionId], [now, 'bv-dms-2']);
        await tenant.pays(MARCH, APRIL);
        assert.equal(contract.priceSnapshot.totalNet, ofPeriod(tenant, MARCH));
        assert.equal(contract.priceSnapshot.totalNet, 49 + version.priceNet);
    });

    test('counts the two months left of fourteen where a booking of a year moved on', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { billingCycle: 'yearly' },
            trial: { billingCycle: 'YEARLY' },
            versions: [...Object.values(ADD_ONS), LATER_VERSIONS.dms2],
        });
        const booking = await tenant.book(ADD_ONS.dms, { billingCycle: 'MONTHLY' });
        await alsoAgreed(tenant, onDms(5, 14));
        await tenant.startsPaying(START, utc('2027-11-16'));
        const now = utc('2027-02-20');
        tenant.at(now);
        tenant.account.bookings.find(({ id }) => id === booking.id).bundleVersionId =
            LATER_VERSIONS.dms2.id;

        await tenant.contractsAhead.keepInStep('t1', 'sub-1', now);

        const contract = await tenant.contracts.findActiveByTenantId('t1', now);
        assert.deepEqual(contract.effectiveFrom, now);
        const { subtotalNet, discountNet, totalNet } = contract.priceSnapshot;
        assert.deepEqual([subtotalNet, discountNet, totalNet], [490 + 12 * 15, 10, 660]);
    });

    test('states none either where an add-on is booked', async (t) => {
        const { tenant } = await inTheFourthMonth(t);
        const now = utc('2027-02-20');
        tenant.at(now);

        await tenant.book(ADD_ONS.dms);

        const contract = await tenant.contracts.findActiveByTenantId('t1', now);
        await tenant.pays(MARCH, APRIL);
        assert.equal(contract.priceSnapshot.totalNet, 64);
        assert.equal(ofPeriod(tenant, MARCH), 64);
    });

    test('begins with all of it where it begins with the first paid month', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { promotions: [free] });
        await tenant.book(ADD_ONS.dms);
        assert.equal((await tenant.standing()).priceSnapshot.totalNet, 15);
        await tenant.startsPaying();
        assert.equal(ofPeriod(tenant, START), 15);
    });

    test('counts two months of a year where an add-on is booked before it begins', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { billingCycle: 'yearly' },
            trial: { billingCycle: 'YEARLY' },
        });
        await alsoAgreed(tenant, onPlan(20, 2));

        await tenant.book(ADD_ONS.dms, { billingCycle: 'MONTHLY' });

        const { subtotalNet, discountNet, totalNet } = (await tenant.standing()).priceSnapshot;
        assert.deepEqual([subtotalNet, discountNet, totalNet], [490 + 12 * 15, 40, 630]);
    });
});
