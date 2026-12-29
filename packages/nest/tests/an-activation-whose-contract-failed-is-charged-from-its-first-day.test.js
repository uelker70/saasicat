// An activation stands where the store fails to write its contract, and records
// with itself that one is due (`SC-CHG-057`). Whatever charges, books, changes or
// ends the subscription next writes that contract first, once: from the day of
// the activation, with what was agreed then. So the tenant pays the same as with
// a contract written on time, whichever step comes first and however late.
//
// STANDARD costs 49 a month, BUSINESS 99, Warehouse 5 beside the first and 3
// beside the second, Signing 12. Activated on 16 November unless named, the
// period running from the first day of its own month.

import { Logger } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { OnboardingAddOnsService } from '../dist/billing/index.js';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    STORAGE_2,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { askedToRefresh } from './helpers/a-contract-written-again.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import {
    AGREED,
    MONTHS,
    STORE_DOWN,
    TERMS,
    TWENTY_OFF,
    aTenantWithoutAContract,
    agreedIn,
    anActivation,
    contractsOf,
    recordedAsDue,
    refusedWith,
} from './helpers/an-activation-without-its-contract.js';
import { utc } from './helpers/charge-journal.js';

Logger.overrideLogger(false);

const STORAGE = ADD_ONS.storage;
/** The line of a withdrawal that takes 9 a month off STANDARD, as the tenant was told of it. */
const NINE_OFF_STANDARD = {
    line: 'plan',
    key: 'STANDARD',
    label: 'Standard',
    subscriptionBundleId: null,
    billingCycle: 'MONTHLY',
    reductionNet: 9,
};
/** Tells the tenant now that EXPORT is withdrawn from `from` on, `line` reduced for it. */
function tellsOfTheWithdrawal({ account }, from, line) {
    account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey: 'EXPORT',
        effectiveFrom: from,
        announcedAt: new Date(),
        liftedFrom: null,
        liftedAt: null,
    });
    Object.assign(account.told.at(-1).content, { tenantId: 't1', lines: [line] });
}
const LATER = new Date('2026-11-19T10:00:00.000Z');

/**
 * What the tenant asks for, once where nothing is due before it. A contract that
 * is written first holds it up with `code`, once: they asked beside an account
 * that named nothing of the time under it.
 */
async function asks(tenant, act, code = 'SUBSCRIPTION_CHANGED') {
    if (tenant.isLate) await assert.rejects(act, refusedWith(code));
    return act();
}

/** The contract the activation is given alone, before anything that follows it. */
const [ACTIVATED_IN_NOVEMBER, ACTIVATED_ON_THE_16TH] = ['2026-11-01', '2026-11-16'];

/**
 * What a tenant does after activating STANDARD at `at`, what each month from
 * November then costs, and the contracts they are left with.
 */
const STORIES = {
    'the account is brought up to date three days later': {
        at: CHANGE,
        afterwards: async (tenant) => {
            tenant.at(LATER);
            await tenant.account.charge(LATER);
        },
        months: [49, 49, 0],
        contracts: [[ACTIVATED_ON_THE_16TH, null, 'active', [['pv-standard', 49]]]],
    },
    'the renewal a month later is the first to charge': {
        at: CHANGE,
        afterwards: async (tenant) => {
            const renewal = utc('2026-12-16');
            tenant.at(renewal);
            await tenant.account.renew(renewal);
        },
        months: [49, 49, 0],
        contracts: [[ACTIVATED_ON_THE_16TH, null, 'active', [['pv-standard', 49]]]],
    },
    'an add-on is booked three days later': {
        at: CHANGE,
        afterwards: async (tenant) => {
            tenant.at(LATER);
            await asks(tenant, () => tenant.book(WAREHOUSE));
        },
        months: [49 + 4.5, 54, 0],
        contracts: [
            [ACTIVATED_ON_THE_16TH, '2026-11-19', 'superseded', [['pv-standard', 49]]],
            [
                '2026-11-19',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                ],
            ],
        ],
    },
    'the plan is changed after half a month': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            await asks(tenant, () => tenant.change('BUSINESS'));
        },
        months: [74, 99, 99],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-11-16', 'superseded', [['pv-standard', 49]]],
            ['2026-11-16', null, 'active', [['pv-business', 99]]],
        ],
    },
    'the subscription is ended at once after half a month': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            const { endsIt } = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE });
            await asks(tenant, endsIt, 'CANCELLATION_TERMS_CHANGED');
        },
        months: [24.5, 0, 0],
        contracts: [[ACTIVATED_IN_NOVEMBER, '2026-11-16', 'terminated', [['pv-standard', 49]]]],
    },
    'the subscription is cancelled': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            await tenant.cancels();
        },
        months: [49, 0, 0],
        contracts: [[ACTIVATED_IN_NOVEMBER, '2026-12-01', 'active', [['pv-standard', 49]]]],
    },
    'the plan is retired for a dearer one, and the run moves the tenant': {
        at: NOVEMBER,
        options: { keepsRecords: true },
        afterwards: async (tenant) => {
            await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', DECEMBER);
            tenant.at(DECEMBER);
            await tenant.runsTheMoves(DECEMBER);
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard-3');
        },
        months: [49, 52, 52],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-12-01', 'superseded', [['pv-standard', 49]]],
            ['2026-12-01', null, 'active', [['pv-standard-3', 52]]],
        ],
    },
    'a change of plan is scheduled, and the run makes it': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: DECEMBER });
            await tenant.run(DECEMBER);
            assert.equal(tenant.account.subscription.plan, 'ECO');
        },
        months: [49, 29, 29],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-12-01', 'superseded', [['pv-standard', 49]]],
            ['2026-12-01', null, 'active', [['pv-eco', 29]]],
        ],
    },
    'another plan is activated after half a month, which opens a month of its own': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            await asks(tenant, () => tenant.activates('BUSINESS'));
        },
        months: [24.5 + 99, 99, 0],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-11-16', 'superseded', [['pv-standard', 49]]],
            ['2026-11-16', null, 'active', [['pv-business', 99]]],
        ],
    },
    'the newer version of the plan is taken': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            tenant.file.onSale.STANDARD = 'pv-standard-6';
            await asks(tenant, () => tenant.takeTheOffer(), 'VERSION_OFFER_CHANGED');
        },
        months: [52, 55, 55],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-11-16', 'superseded', [['pv-standard', 49]]],
            ['2026-11-16', null, 'active', [['pv-standard-6', 55]]],
        ],
    },
    'the early switch to the replacement of the plan is taken': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', JANUARY);
            await asks(tenant, () => tenant.switchesEarly('pv-standard-3'));
        },
        months: [49, 49, 52],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-11-16', 'superseded', [['pv-standard', 49]]],
            [
                '2026-11-16',
                null,
                'active',
                [
                    ['pv-standard-3', 52],
                    ['discount', -3],
                ],
            ],
        ],
    },
    'the newer version of an add-on is taken': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [STORAGE.id] },
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            tenant.sells(STORAGE_2);
            await asks(tenant, () => tenant.takes(STORAGE, STORAGE_2));
        },
        months: [55.5, 57, 57],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                '2026-11-16',
                'superseded',
                [
                    ['pv-standard', 49],
                    ['bv-storage', 5],
                ],
            ],
            [
                '2026-11-16',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-storage-2', 8],
                ],
            ],
        ],
    },
    'an add-on of the activation is cancelled for the end of its term': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [WAREHOUSE.id] },
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            await tenant.endsAddOn(WAREHOUSE);
        },
        months: [54, 49, 49],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                '2026-11-16',
                'superseded',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                ],
            ],
            [
                '2026-11-16',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                ],
            ],
        ],
    },
    'an add-on of the activation is switched to its new version ahead of its date': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [STORAGE.id] },
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            tenant.tellsOfTheAddOns(STORAGE, STORAGE_2, JANUARY);
            await asks(tenant, () => tenant.movesEarly(STORAGE, STORAGE_2));
        },
        months: [54, 54, 57],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                '2026-11-16',
                'superseded',
                [
                    ['pv-standard', 49],
                    ['bv-storage', 5],
                ],
            ],
            [
                '2026-11-16',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-storage-2', 8],
                    ['discount', -3],
                ],
            ],
        ],
    },
    'an add-on of the activation is moved by the run to its new version': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [STORAGE.id] },
        afterwards: async (tenant) => {
            tenant.tellsOfTheAddOns(STORAGE, STORAGE_2, DECEMBER);
            tenant.at(DECEMBER);
            await tenant.runsTheMovesOfAddOns(DECEMBER);
        },
        months: [54, 57, 57],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                '2026-12-01',
                'superseded',
                [
                    ['pv-standard', 49],
                    ['bv-storage', 5],
                ],
            ],
            [
                '2026-12-01',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-storage-2', 8],
                ],
            ],
        ],
    },
    'an add-on of the activation ends at once': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [WAREHOUSE.id] },
        afterwards: async (tenant) => {
            tenant.at(CHANGE);
            const { endsIt } = endsAtOnceUnder(tenant, {
                featureKey: 'WAREHOUSE',
                endsAddOn: true,
                from: CHANGE,
                reductionNet: null,
            });
            await asks(tenant, endsIt, 'CANCELLATION_TERMS_CHANGED');
        },
        months: [51.5, 49, 49],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                '2026-11-16',
                'superseded',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                ],
            ],
            ['2026-11-16', null, 'active', [['pv-standard', 49]]],
        ],
    },
    'a feature of the plan is withdrawn, with 9 off its price from half a month on': {
        at: NOVEMBER,
        afterwards: async (tenant) => {
            tenant.at(utc('2026-11-10'));
            tellsOfTheWithdrawal(tenant, CHANGE, NINE_OFF_STANDARD);
            tenant.at(LATER);
            await tenant.account.charge(LATER);
        },
        months: [44.5, 40, 40],
        contracts: [
            [ACTIVATED_IN_NOVEMBER, '2026-11-19', 'superseded', [['pv-standard', 49]]],
            [
                '2026-11-19',
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['discount', -9],
                ],
            ],
        ],
        // Written late, the contract records the reduction it was told of by then.
        late: {
            contracts: [
                [
                    ACTIVATED_IN_NOVEMBER,
                    null,
                    'active',
                    [
                        ['pv-standard', 49],
                        ['discount', -4.5],
                    ],
                ],
            ],
        },
    },
    'a code is redeemed with the activation': {
        at: NOVEMBER,
        chosen: { bundleVersionIds: [WAREHOUSE.id], promoCode: 'TWENTY' },
        afterwards: async (tenant) => {
            tenant.at(LATER);
            await tenant.account.charge(LATER);
        },
        months: [37.19, 37.19, 37.19],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                    ['discount', -16.81],
                ],
            ],
        ],
    },
    'a code is redeemed beside the activation': {
        at: NOVEMBER,
        options: { redeemsWithThePlan: false },
        chosen: { bundleVersionIds: [WAREHOUSE.id], promoCode: 'TWENTY' },
        afterwards: async (tenant) => {
            tenant.at(LATER);
            await tenant.account.charge(LATER);
        },
        months: [37.19, 37.19, 37.19],
        contracts: [
            [
                ACTIVATED_IN_NOVEMBER,
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                    ['discount', -16.81],
                ],
            ],
        ],
    },
};

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
// @requirement SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails
describe('an activation whose contract the store failed to write', () => {
    for (const [name, { at, options, chosen, afterwards, late, ...onTime }] of Object.entries(
        STORIES,
    )) {
        for (const isLate of [false, true]) {
            const { months, contracts } = { ...onTime, ...(isLate && late) };
            test(`${name}: ${isLate ? 'its contract written first' : 'on time'}`, async (t) => {
                const tenant = await anActivation(t, { at, isLate, options, chosen });
                assert.equal(contractsOf(tenant).length, isLate ? 0 : 1);

                await afterwards({ ...tenant, isLate });

                assert.deepEqual(await tenant.chargedBy(MONTHS), months);
                assert.deepEqual(contractsOf(tenant), contracts);
                assert.deepEqual(
                    agreedIn(tenant),
                    contracts.map(() => [TERMS.version, AGREED.monthly]),
                );
            });
        }
    }
});

// A tenant on STANDARD since 1 November who activates another plan on the 16th,
// or the same one again: the contract they leave names what they left.
const UNDER_A_CONTRACT = { underAContract: true, charged: true };
const BESIDE_A_CONTRACT = {
    'nothing until the next run': async () => {},
    'an add-on is booked': async (tenant) => {
        tenant.at(LATER);
        await asks(tenant, () => tenant.book(WAREHOUSE));
    },
    'the plan is changed': async (tenant) => {
        tenant.at(LATER);
        await asks(tenant, () => tenant.change('STANDARD'));
    },
    'the subscription is cancelled': async (tenant) => {
        tenant.at(LATER);
        await tenant.cancels();
    },
    'the subscription is ended at once': async (tenant) => {
        tenant.at(LATER);
        const { endsIt } = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: LATER });
        await asks(tenant, endsIt, 'CANCELLATION_TERMS_CHANGED');
    },
};

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('an activation beside a contract, its own not written, costs what it does on time', () => {
    test('they had cancelled before, and activating the plan takes that back', async (t) => {
        const outcome = async (isLate) => {
            const tenant = await aTenantWithoutAContract(t, UNDER_A_CONTRACT);
            tenant.at(utc('2026-11-06'));
            await tenant.cancels();
            assert.equal(contractsOf(tenant)[0][1], '2026-12-01', 'premise: it ends');
            tenant.at(CHANGE);
            tenant.store.isDown = isLate;
            await tenant.activates('BUSINESS');
            tenant.store.isDown = false;
            tenant.at(LATER);
            await asks({ isLate }, () => tenant.change('STANDARD'));
            return [await tenant.chargedBy(MONTHS), contractsOf(tenant)];
        };

        const onTime = await outcome(false);
        t.mock.reset();
        assert.deepEqual(await outcome(true), onTime);
    });

    for (const [name, afterwards] of Object.entries(BESIDE_A_CONTRACT)) {
        test(name, async (t) => {
            const options = UNDER_A_CONTRACT;
            const outcome = async (isLate) => {
                const tenant = await anActivation(t, {
                    at: CHANGE,
                    isLate,
                    options,
                    plan: 'BUSINESS',
                });
                assert.equal(contractsOf(tenant).length, isLate ? 1 : 2);
                await afterwards({ ...tenant, isLate });
                return [await tenant.chargedBy(MONTHS), contractsOf(tenant)];
            };

            const onTime = await outcome(false);
            t.mock.reset();
            assert.deepEqual(await outcome(true), onTime);
            assert.deepEqual(onTime[1][1][3][0], ['pv-business', 99], 'premise: they were on it');
        });
    }

    // Both write a copy of the contract in force, which is the one they left.
    describe('and is not settled by a copy of the one they left', () => {
        const LEFT = [['pv-standard', 49]];
        const activatedBesideTheirs = (t, plan) =>
            anActivation(t, {
                at: CHANGE,
                isLate: true,
                options: UNDER_A_CONTRACT,
                plan,
            });

        test('with the reduction of a withdrawal, which waits for the run', async (t) => {
            const tenant = await activatedBesideTheirs(t, 'BUSINESS');
            tenant.at(LATER);
            const reduced = { ...NINE_OFF_STANDARD, key: 'BUSINESS', label: 'Business' };
            tellsOfTheWithdrawal(tenant, LATER, reduced);

            assert.equal(await tenant.reductions.recordReductions('t1', LATER), 'moved');

            assert.deepEqual(
                contractsOf(tenant).map((contract) => contract[3]),
                [LEFT],
            );
            await tenant.account.charge(LATER);
            assert.deepEqual(contractsOf(tenant)[1].slice(0, 1), [ACTIVATED_ON_THE_16TH]);
        });

        test('with a renamed feature, which the operator carries over once it is written', async (t) => {
            const tenant = await activatedBesideTheirs(t, 'STANDARD');
            tenant.at(LATER);
            const { account, freeze } = tenant;
            // The fixture's contract states no totals, which a copy of it is held to.
            const [left] = account.contracts.byId.values();
            Object.assign(left.priceSnapshot, {
                subtotalNet: 49,
                totalNet: 49,
                totalGross: 58.31,
            });

            const { moved, refusal } = await askedToRefresh(account, { at: LATER, freeze });

            assert.deepEqual([moved, refusal], [true, null]);
            assert.deepEqual(contractsOf(tenant), [
                [ACTIVATED_IN_NOVEMBER, ACTIVATED_ON_THE_16TH, 'superseded', LEFT],
                [ACTIVATED_ON_THE_16TH, null, 'active', LEFT],
            ]);
        });
    });
});

/**
 * A tenant whose store redeems the code after the plan is written, activating
 * STANDARD with TWENTY and Warehouse while `meanwhile` runs, `before` the step
 * named: the code's redemption, or the booking of the add-on.
 */
async function anActivationInterrupted(t, before, meanwhile) {
    let tenant = null;
    const redeem = async () => {
        if (before === 'code') await meanwhile(tenant);
        const redeemedAt = new Date();
        tenant.redeems({ ...TWENTY_OFF, redeemedAt });
        return {
            appliedValueType: TWENTY_OFF.valueType,
            appliedValue: TWENTY_OFF.value,
            appliedDurationType: TWENTY_OFF.durationType,
            appliedDurationValue: TWENTY_OFF.durationValue,
            redeemedAt,
            startsAt: redeemedAt,
            endsAt: null,
        };
    };
    tenant = await aTenantWithoutAContract(t, {
        redeemsWithThePlan: false,
        promoCodes: { redeem },
    });
    tenant.at(CHANGE);
    const { prototype } = OnboardingAddOnsService;
    const book = prototype.book;
    t.mock.method(prototype, 'book', async function (...args) {
        if (before === 'add-on') await meanwhile(tenant);
        return book.apply(this, args);
    });
    const chosen = { promoCode: 'TWENTY', bundleVersionIds: [WAREHOUSE.id] };
    const answer = await tenant.activates('STANDARD', 'MONTHLY', chosen);
    assert.equal(answer.promoRedemption !== null, true, 'premise: answered as redeemed');
    return tenant;
}

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('what comes between an activation and its own contract takes nothing off it', () => {
    const CLICK = [
        'a second click',
        (tenant) =>
            assert.rejects(
                tenant.activates('STANDARD'),
                (error) => error.getStatus() === 409,
                'refused as changed',
            ),
    ];
    const run = (tenant) => tenant.account.charge(new Date());
    for (const [before, [who, meanwhile]] of [
        ['code', CLICK],
        [
            'code',
            [
                'a run of the account',
                (tenant) =>
                    assert.rejects(run(tenant), refusedWith('SUBSCRIPTION_CONTRACT_CHANGED')),
            ],
        ],
        ['add-on', CLICK],
        ['add-on', ['a run of the account', run]],
    ]) {
        test(`${who} before the ${before}`, async (t) => {
            let calls = 0;
            const tenant = await anActivationInterrupted(t, before, async (interrupted) => {
                calls += 1;
                await meanwhile(interrupted);
            });
            assert.equal(calls, 1, 'premise: something came in between');

            assert.deepEqual(await tenant.chargedBy(MONTHS), [37.19, 37.19, 0]);
            const written = contractsOf(tenant);
            assert.deepEqual(written.at(-1), [
                ACTIVATED_ON_THE_16TH,
                null,
                'active',
                [
                    ['pv-standard', 49],
                    ['bv-warehouse', 5],
                    ['discount', -16.81],
                ],
            ]);
            const all = [...tenant.account.contracts.byId.values()];
            assert.deepEqual(all.at(-1).effectiveFrom, CHANGE);
            // Any other was in force on no day.
            for (const one of all.slice(0, -1)) assert.deepEqual(one.effectiveUntil, CHANGE);
        });
    }

    test('an activation that broke off before it redeemed its code holds nobody up for long', async (t) => {
        const options = { redeemsWithThePlan: false, promoCodes: { redeem: () => brokeOff() } };
        const brokeOff = () => {
            throw new Error('the request broke off');
        };
        const tenant = await anActivation(t, {
            at: CHANGE,
            isLate: true,
            options,
            chosen: { promoCode: 'TWENTY' },
        });
        const minutesLater = (minutes) => new Date(CHANGE.getTime() + minutes * 60_000);
        tenant.at(minutesLater(4));
        await assert.rejects(
            tenant.account.charge(minutesLater(4)),
            refusedWith('SUBSCRIPTION_CONTRACT_CHANGED'),
        );
        tenant.at(minutesLater(5));
        await tenant.account.charge(minutesLater(5));

        assert.deepEqual(contractsOf(tenant), [
            [ACTIVATED_ON_THE_16TH, null, 'active', [['pv-standard', 49]]],
        ]);
    });
});

/** The one contract of `tenant`. */
function theContractOf({ account }) {
    const written = [...account.contracts.byId.values()];
    assert.equal(written.length, 1, 'one contract, and no second');
    return written[0];
}

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('what the contract written later says', () => {
    // @requirement SC-AUD-016 — Concluding or changing a contract gives the subscriber a confirmation to keep
    test('the version bound and the terms agreed then, where the catalogue and the file have moved on', async (t) => {
        const tenant = await anActivation(t, { at: CHANGE, isLate: true });
        tenant.file.onSale.STANDARD = 'pv-standard-6';
        tenant.file.terms.version = '2026-12';
        tenant.file.agreedNotice.monthly = 30;
        tenant.at(LATER);
        await tenant.account.charge(LATER);

        const written = theContractOf(tenant);
        assert.deepEqual(
            [written.effectiveFrom, written.originalPlanVersionId],
            [CHANGE, 'pv-standard'],
        );
        assert.deepEqual(
            [written.termsVersion, written.cancellationNoticeDays, written.agreedAt],
            ['2026-11', 14, CHANGE],
        );
        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 49, 0]);
    });

    test('the code redeemed with the activation, from its first day', async (t) => {
        const tenant = await anActivation(t, {
            at: NOVEMBER,
            isLate: true,
            chosen: { promoCode: 'TWENTY' },
        });
        tenant.at(LATER);
        await tenant.account.charge(LATER);

        const discounts = theContractOf(tenant).lineItems.filter(({ kind }) => kind === 'discount');
        assert.deepEqual(
            discounts.map(({ sourceKey, priceNet }) => [sourceKey, priceNet]),
            [['TWENTY', -16.81]],
        );
    });

    test('a code redeemed after an activation without one is not in it, and the next contract records it', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        tenant.at(CHANGE);
        tenant.redeems({ ...TWENTY_OFF, redeemedAt: CHANGE });
        tenant.at(LATER);
        await tenant.account.charge(LATER);
        assert.deepEqual(contractsOf(tenant)[0][3], [['pv-standard', 49]]);

        await tenant.book(WAREHOUSE);

        assert.deepEqual(contractsOf(tenant)[1][3], [
            ['pv-standard', 49],
            ['bv-warehouse', 5],
            ['discount', -16.81],
        ]);
    });
});

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('while the contract still cannot be written', () => {
    test('charging fails, so the renewal moves no window, and asks for both months once it can', async (t) => {
        const tenant = await anActivation(t, { at: CHANGE, isLate: true });
        const window = structuredClone(tenant.account.subscription);
        const renewal = utc('2026-12-16');
        tenant.at(renewal);
        tenant.store.isDown = true;

        await assert.rejects(tenant.account.renew(renewal), STORE_DOWN);

        assert.deepEqual(tenant.account.subscription, window);
        assert.deepEqual(tenant.account.ledger.rows, []);
        tenant.store.isDown = false;
        await tenant.account.renew(renewal);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 49, 0]);
    });

    for (const [what, act] of [
        ['a change of plan', (tenant) => tenant.change('BUSINESS')],
        ['another activation', (tenant) => tenant.activates('BUSINESS')],
    ]) {
        test(`${what} is refused and may be tried again, and nothing is written`, async (t) => {
            const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
            tenant.at(CHANGE);
            tenant.store.isDown = true;
            const before = await tenant.stands();

            await assert.rejects(act(tenant), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN', 503));

            assert.deepEqual(await tenant.stands(), before);
        });
    }

    for (const [what, chosen, act, activated = {}] of [
        [
            'the newer version of the plan',
            [],
            (tenant) => {
                tenant.file.onSale.STANDARD = 'pv-standard-6';
                return tenant.takeTheOffer();
            },
        ],
        [
            'the newer version of an add-on',
            [STORAGE.id],
            (tenant) => {
                tenant.sells(STORAGE_2);
                return tenant.takes(STORAGE, STORAGE_2);
            },
        ],
        [
            'the newer version of the plan, beside the contract they left,',
            [],
            (tenant) => {
                tenant.file.onSale.STANDARD = 'pv-standard-6';
                return tenant.takeTheOffer();
            },
            { at: utc('2026-11-06'), options: UNDER_A_CONTRACT },
        ],
    ]) {
        test(`${what} is not taken in its place where the store comes back in between`, async (t) => {
            const tenant = await anActivation(t, {
                at: NOVEMBER,
                isLate: true,
                chosen: { bundleVersionIds: chosen },
                ...activated,
            });
            tenant.at(CHANGE);
            const before = await tenant.stands();
            tenant.store.isDown = true;
            const { contracts } = tenant.account;
            const create = contracts.create;
            contracts.create = (...args) => {
                contracts.create = create;
                return create(...args).finally(() => (tenant.store.isDown = false));
            };

            await assert.rejects(act(tenant), (error) => error.getStatus() === 503);

            assert.deepEqual(await tenant.stands(), before);
            assert.equal(tenant.store.isDown, false, 'premise: the store was asked and came back');
        });
    }

    test('an add-on is booked all the same, and the contract from the activation comes first later', async (t) => {
        const tenant = await anActivation(t, { at: CHANGE, isLate: true });
        tenant.at(LATER);
        tenant.store.isDown = true;
        await tenant.book(WAREHOUSE);
        assert.deepEqual(contractsOf(tenant), []);
        tenant.store.isDown = false;

        assert.deepEqual(await tenant.chargedBy(MONTHS), [49 + 4.5, 54, 0]);
        assert.deepEqual(contractsOf(tenant)[0], [
            ACTIVATED_ON_THE_16TH,
            // When the account brought the contract into step with the booking.
            '2026-12-07',
            'superseded',
            [['pv-standard', 49]],
        ]);
    });

    // The period it was booked in is over as the store comes back: charged by
    // nobody, as after any booking whose contract could not be written.
    test('an add-on booked meanwhile is not charged for a period that is over by then', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        tenant.at(CHANGE);
        tenant.store.isDown = true;
        await tenant.book(WAREHOUSE);
        tenant.store.isDown = false;

        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 54, 54]);
    });

    test('an add-on booked meanwhile is charged from its booking where a run comes the day after', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        tenant.at(CHANGE);
        tenant.store.isDown = true;
        await tenant.book(WAREHOUSE);
        tenant.store.isDown = false;
        const theDayAfter = utc('2026-11-17');
        tenant.at(theDayAfter);
        await tenant.account.charge(theDayAfter);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [51.5, 54, 54]);
    });

    test('an add-on is not ended at once: refused, to be tried again, and nothing is written', async (t) => {
        const tenant = await anActivation(t, {
            at: NOVEMBER,
            isLate: true,
            chosen: { bundleVersionIds: [WAREHOUSE.id] },
        });
        tenant.at(CHANGE);
        const { endsIt } = endsAtOnceUnder(tenant, {
            featureKey: 'WAREHOUSE',
            endsAddOn: true,
            from: CHANGE,
            reductionNet: null,
        });
        tenant.store.isDown = true;
        const before = await tenant.stands();

        await assert.rejects(
            endsIt(),
            refusedWith('FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN', 503),
        );

        assert.deepEqual(await tenant.stands(), before);
    });

    // @requirement SC-CANC-048 — A cancellation is judged by the notice period the subscriber agreed to
    for (const [name, days] of [
        ['raised', 45],
        ['lowered', 0],
    ]) {
        test(`a cancellation lands by the notice the activation agreed to, the file's ${name} since`, async (t) => {
            const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
            tenant.file.agreedNotice.monthly = days;
            tenant.at(utc('2026-11-20'));
            tenant.store.isDown = true;

            await tenant.cancels();

            // 14 days before the end of November have passed on the 20th.
            assert.deepEqual(tenant.account.subscription.canceledEffectiveAt, JANUARY);
        });
    }

    test('a cancellation is declared all the same, and the contract written later ends with it', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        tenant.at(CHANGE);
        tenant.store.isDown = true;
        await tenant.cancels();
        assert.deepEqual(tenant.account.subscription.canceledEffectiveAt, DECEMBER);
        tenant.store.isDown = false;

        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 0, 0]);
        assert.deepEqual(contractsOf(tenant), [
            [ACTIVATED_IN_NOVEMBER, '2026-12-01', 'active', [['pv-standard', 49]]],
        ]);
    });

    test('a move of a retirement waits for it, and the run makes both the next time', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        await tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', DECEMBER);
        tenant.at(DECEMBER);
        tenant.store.isDown = true;
        await tenant.runsTheMoves(DECEMBER);
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');
        assert.deepEqual(contractsOf(tenant), []);
        tenant.store.isDown = false;
        await tenant.runsTheMoves(DECEMBER);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 52, 52]);
    });
});

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('the contract is written once', () => {
    test('charged twice', async (t) => {
        const tenant = await anActivation(t, { at: CHANGE, isLate: true });
        tenant.at(LATER);

        await tenant.account.charge(LATER);
        await tenant.account.charge(LATER);

        assert.deepEqual(theContractOf(tenant).effectiveFrom, CHANGE);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 49, 0]);
    });

    test('charged between the activation and its own contract: that one stands, and nobody is told of a failure', async (t) => {
        const errors = t.mock.method(Logger.prototype, 'error').mock;
        const tenant = await aTenantWithoutAContract(t);
        tenant.at(CHANGE);
        const { freeze } = tenant;
        const writesItsOwn = freeze.freezeOnPlanChange.bind(freeze);
        t.mock.method(freeze, 'freezeOnPlanChange', async (...args) => {
            await tenant.account.charge(new Date());
            return writesItsOwn(...args);
        });

        await tenant.activates('STANDARD');

        assert.deepEqual(theContractOf(tenant).effectiveFrom, CHANGE);
        assert.equal(errors.callCount(), 0);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 49, 0]);
    });

    // The own contract of the activation is the one the tenant keeps, so it says
    // what the one written on time says: what ends with the plan they left, what
    // the withdrawal takes off, a code that applies to one month alone, and one the
    // contract before it names already.
    for (const [what, story] of [
        [
            'a code for one month',
            { code: { ...TWENTY_OFF, durationType: 'ONCE', durationValue: null } },
        ],
        ['an add-on the plan includes, which ends', { addOns: [ADD_ONS.dms] }],
        ['the reduction of a withdrawal', { reduced: true }],
        ['a code that runs since the plan before', { code: TWENTY_OFF, isCodeOfBefore: true }],
    ]) {
        test(`charged in between beside a contract that runs, it still names ${what}`, async (t) => {
            const told = [];
            for (const isChargedBetween of [false, true]) {
                t.mock.timers.reset();
                const { code, addOns, reduced, isCodeOfBefore = false } = story;
                const redeemed = code && { promoCode: 'TWENTY' };
                const tenant = await aTenantWithoutAContract(t, {
                    underAContract: !isCodeOfBefore,
                    charged: !isCodeOfBefore,
                    addOns,
                    code,
                });
                if (isCodeOfBefore) {
                    tenant.at(NOVEMBER);
                    await tenant.activates('STANDARD', 'MONTHLY', redeemed);
                }
                tenant.at(CHANGE);
                if (reduced) {
                    const nineOff = { ...NINE_OFF_STANDARD, key: 'BUSINESS', label: 'Business' };
                    tellsOfTheWithdrawal(tenant, CHANGE, nineOff);
                }
                const { freeze } = tenant;
                const writesItsOwn = freeze.freezeOnPlanChange.bind(freeze);
                const own = t.mock.method(freeze, 'freezeOnPlanChange', async (...args) => {
                    if (isChargedBetween) await tenant.account.charge(new Date());
                    return writesItsOwn(...args);
                });

                await tenant.activates(
                    'BUSINESS',
                    'MONTHLY',
                    isCodeOfBefore ? undefined : redeemed,
                );

                own.mock.restore();
                const kept = [...tenant.account.contracts.byId.values()].filter(
                    ({ effectiveFrom, status }) =>
                        status === 'active' && +effectiveFrom === +CHANGE,
                );
                assert.equal(kept.length, 1, 'premise: one contract of the activation runs');
                const [{ lineItems, priceSnapshot }] = kept;
                told.push({
                    lines: lineItems.map((line) => [line.kind, line.sourceKey, line.priceNet]),
                    totals: [priceSnapshot.discountNet, priceSnapshot.totalNet],
                    charged: await tenant.chargedBy(MONTHS),
                });
            }

            const [onTime, chargedBetween] = told;
            assert.deepEqual(chargedBetween, onTime);
            assert.ok(onTime.lines.length > 1, 'premise: the contract names it beside the plan');
        });
    }

    test('looking at a change of plan writes nothing', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        tenant.at(CHANGE);
        const before = await tenant.stands();

        await tenant.preview('BUSINESS');
        await tenant.previewOfTheRoute('BUSINESS');
        await tenant.previewOfBooking(WAREHOUSE);

        assert.deepEqual(await tenant.stands(), before);
    });
});

describe('what an activation records', () => {
    // @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
    test('that its contract is due, with the version, the rhythm, the terms and the code it agreed to', async (t) => {
        const tenant = await anActivation(t, {
            at: CHANGE,
            isLate: true,
            chosen: { promoCode: 'TWENTY' },
        });

        const [{ content, ...record }] = tenant.account.told;
        assert.deepEqual(content, {
            kind: 'activation-contract-due',
            tenantId: 't1',
            subscriptionId: 'sub-1',
            activatedAt: '2026-11-16T00:00:00.000Z',
            planKey: 'STANDARD',
            planVersionId: 'pv-standard',
            billingCycle: 'MONTHLY',
            termsVersion: '2026-11',
            cancellationNoticeDays: 14,
            contractLeftEndsAt: null,
            codeRedeemedAt: '2026-11-16T00:00:00.001Z',
            codeRedeemedBeside: null,
        });
        assert.deepEqual([record.kind, record.subject], [content.kind, content.activatedAt]);
    });

    // @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
    test('the code sent with it, as it is stored, where its store redeems it afterwards', async (t) => {
        const tenant = await anActivation(t, {
            at: CHANGE,
            isLate: true,
            options: { redeemsWithThePlan: false },
            chosen: { promoCode: ' twenty ' },
        });

        const [{ content }] = tenant.account.told;
        assert.deepEqual([content.codeRedeemedAt, content.codeRedeemedBeside], [null, 'TWENTY']);
    });

    test('nothing in a trial', async (t) => {
        const options = { subscription: { status: 'TRIAL', trialEndsAt: DECEMBER } };
        const tenant = await anActivation(t, { at: CHANGE, isLate: true, options });
        assert.deepEqual(recordedAsDue(tenant), []);
    });

    test('nothing where it is not written itself', async (t) => {
        const tenant = await aTenantWithoutAContract(t);
        tenant.at(CHANGE);
        tenant.failAt('change', new Error('the store of subscriptions is down'));
        await assert.rejects(tenant.activates('STANDARD'));
        assert.deepEqual(recordedAsDue(tenant), []);
    });

    // An installation that keeps no notices: the days before the first change
    // are charged by nobody, as `SC-CHG-057` says it stops.
    test('nothing where no notices are kept, and the plan is not held up by it', async (t) => {
        const options = { keepsRecords: false };
        const tenant = await anActivation(t, { at: CHANGE, isLate: true, options });
        tenant.at(LATER);
        await tenant.account.charge(LATER);
        assert.deepEqual([contractsOf(tenant), tenant.account.ledger.rows], [[], []]);
    });
});

// @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
test('a subscription without a contract from before is given none, and is charged nothing', async (t) => {
    const tenant = await aTenantWithoutAContract(t);

    assert.deepEqual(await tenant.chargedBy(MONTHS), [0, 0, 0]);
    assert.deepEqual(contractsOf(tenant), []);
});
