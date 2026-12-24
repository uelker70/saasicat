// Converting a trial writes the subscription, its contract, the first periods
// and the first charges together or not at all, decides again where something
// moved since it read, and needs no more than the installation wires.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';

import {
    SubscriberChargeService,
    TenantBillingModule,
    TrialConversionService,
} from '../dist/billing/index.js';

import {
    AN_HOUR_LATE,
    NEXT_MONTH,
    PLANS,
    TRIAL_ENDED,
    aTrial,
    booked,
    contractOn,
    refusalOf,
    scheduled,
    trialOn,
} from './helpers/a-trial-to-convert.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, pricedLine } from './helpers/covered-add-ons.js';
import { TEST_TAX_ADAPTER } from './helpers/tax-adapter.js';

const { basic, standard, business } = PLANS;
const { calendar, dms } = ADD_ONS;
const [CONFLICT, UNPROCESSABLE] = [409, 422];
const OPERATOR = { userId: 'u-1', email: 'ops@example.com', source: 'web', context: 's1' };

const STANDARD_MONTH = ['STANDARD', '2026-11-16', '2026-12-16', 49];
const CALENDAR_MONTH = ['Calendar', '2026-11-16', '2026-12-16', 10];

/** What a store that is down does. */
const down = async () => {
    throw new Error('connection reset');
};

/** `trial`, in which nothing was written by a call that failed or was refused. */
async function writesNothing(trial, converting) {
    const before = await trial.stored();
    const failed = await converting().then(
        () => assert.fail('the trial was converted'),
        (error) => error,
    );
    assert.deepEqual(await trial.stored(), before);
    assert.deepEqual(trial.seen.audited, []);
    return failed;
}

/** Keeps `log` of the platform's logger quiet, and answers what it was told. */
function logged(t, level) {
    return t.mock.method(Logger.prototype, level, () => {}).mock;
}

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('a trial whose conversion cannot be written whole stands as it was', () => {
    // A plan that ends one add-on and keeps another, under a contract that is
    // replaced: every store the conversion writes to is written to.
    const everything = () => ({
        subscription: trialOn(standard, scheduled(business)),
        contracts: [contractOn(standard)],
        bookings: [booked(dms), booked(calendar)],
    });
    const failures = [
        ['the subscription', ({ writes }) => (writes.convertTrial = down)],
        ['the end of an add-on', ({ store }) => (store.cancel = down)],
        ['a first period', ({ store }) => (store.openFirstPeriod = down)],
        ['the contract', ({ account }) => (account.contracts.create = down)],
        ['the first charges', ({ account }) => (account.ledger.recordCharges = down)],
    ];
    for (const [what, fails] of failures) {
        test(`where ${what} cannot be written, nothing is, and a later call converts it whole`, async (t) => {
            const trial = await aTrial(t, everything());
            const { store, writes, account } = trial;
            const stores = [writes, store, account.contracts, account.ledger];
            const working = stores.map((one) => ({ ...one, create: one.create }));
            fails(trial);

            const error = await writesNothing(trial, () => trial.convert());
            assert.match(error.message, /connection reset/);

            stores.forEach((one, index) => Object.assign(one, working[index]));
            const answer = await trial.convert();
            assert.deepEqual([answer.converted, answer.contract.outcome], [true, 'replaced']);
            assert.deepEqual(trial.charged(), [
                ['BUSINESS', '2026-11-16', '2026-12-16', 89],
                CALENDAR_MONTH,
            ]);
        });
    }

    const claims = [
        [
            'the subscription',
            ({ writes }) => (writes.convertTrial = async () => ({ converted: false })),
        ],
        ['a booking', ({ store }) => (store.openFirstPeriod = async () => null)],
        ['the contract', ({ account }) => (account.contracts.supersede = async () => null)],
    ];
    for (const [what, moves] of claims) {
        test(`where ${what} is no longer what was read as it is written, nothing is`, async (t) => {
            const trial = await aTrial(t, everything());
            moves(trial);
            const error = await writesNothing(trial, () => trial.convert());
            assert.equal(error.getStatus(), CONFLICT);
        });
    }
});

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('what refuses the contract refuses the conversion', () => {
    // A consumer there: the tax adapter of the tests treats none.
    const IN_FRANCE = {
        addressLine1: 'Rue de Rivoli 1',
        postalCode: '75001',
        city: 'Paris',
        country: 'FR',
        business: false,
    };
    test('a tenant without a subscriber', async (t) => {
        const trial = await aTrial(t, { customer: null });
        const error = await writesNothing(trial, () => trial.convert());
        assert.equal(error.getResponse().code, 'SUBSCRIBER_REQUIRED');
    });

    for (const [what, contracts] of [
        ['a first contract', []],
        ['a contract continued for its add-ons', [contractOn(standard)]],
        ['a contract replaced for the plan', [contractOn(business)]],
    ]) {
        test(`a tax the installation cannot decide, for ${what}`, async (t) => {
            const trial = await aTrial(t, {
                customer: IN_FRANCE,
                taxAdapter: TEST_TAX_ADAPTER,
                contracts,
                bookings: [booked(calendar)],
            });
            const error = await writesNothing(trial, () => trial.convert());
            assert.equal(error.getStatus(), UNPROCESSABLE);
            assert.equal(error.getResponse().code, 'TAX_TREATMENT_NOT_SUPPORTED');
        });
    }

    test('a plan version the application’s source cannot name is an error, and nothing is written', async (t) => {
        const trial = await aTrial(t, { boundVersion: () => null });
        const error = await writesNothing(trial, () => trial.convert());
        assert.match(error.message, /'STANDARD'.*cannot be read/);
    });
});

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('what moves between the reading and the writing is decided again', () => {
    test('a cancellation: the conversion is refused, and the trial stays cancelled', async (t) => {
        const trial = await aTrial(t, { bookings: [booked(calendar)] });
        trial.seen.meanwhile.push(() => {
            Object.assign(trial.account.subscription, {
                canceledAt: AN_HOUR_LATE,
                canceledEffectiveAt: TRIAL_ENDED,
            });
        });
        const [status, code] = await refusalOf(trial.convert());
        assert.deepEqual([status, code], [CONFLICT, 'TRIAL_CANCELLED']);
        assert.equal(trial.account.subscription.status, 'TRIAL');
        assert.deepEqual([await trial.contracts(), trial.charged()], [[], []]);
    });

    test('a longer trial: it still runs', async (t) => {
        const trial = await aTrial(t);
        trial.seen.meanwhile.push(() => {
            trial.account.subscription.trialEndsAt = NEXT_MONTH;
        });
        const [, code] = await refusalOf(trial.convert());
        assert.equal(code, 'TRIAL_STILL_RUNNING');
    });

    test('a change of plan: the plan it moved to is contracted and charged', async (t) => {
        const trial = await aTrial(t);
        trial.seen.meanwhile.push(() => {
            Object.assign(trial.account.subscription, scheduled(basic));
        });
        const contract = await trial.contractOf(await trial.convert());
        assert.equal(contract.originalPlanVersionId, 'pv-basic');
        assert.deepEqual(trial.charged(), [['BASIC', '2026-11-16', '2026-12-16', 19]]);
    });

    const cancelledForTheStart = {
        canceledAt: utc('2026-11-13'),
        canceledEffectiveAt: TRIAL_ENDED,
    };
    const bookings = [
        ['an add-on booked', [], ({ account }) => account.bookings.push(booked(calendar)), true],
        [
            'an add-on cancelled for the start of paid time',
            [booked(calendar)],
            ({ account }) => Object.assign(account.bookings[0], cancelledForTheStart),
            false,
        ],
        [
            'an add-on whose cancellation was undone',
            [booked(calendar, cancelledForTheStart)],
            ({ account }) =>
                Object.assign(account.bookings[0], { canceledAt: null, canceledEffectiveAt: null }),
            true,
        ],
    ];
    for (const [what, before, moves, isPaid] of bookings) {
        test(`${what}: it is ${isPaid ? 'paid with the plan' : 'left out'}`, async (t) => {
            const trial = await aTrial(t, { bookings: before });
            trial.seen.meanwhile.push(() => moves(trial));
            const contract = await trial.contractOf(await trial.convert());
            assert.equal(contract.lineItems.length, isPaid ? 2 : 1);
            assert.deepEqual(
                trial.charged(),
                isPaid ? [STANDARD_MONTH, CALENDAR_MONTH] : [STANDARD_MONTH],
            );
        });
    }

    test('an add-on moved to another version: that one is named and charged', async (t) => {
        const newer = { ...calendar, id: 'bv-calendar-2', version: 2, monthlyNet: '12.00' };
        const trial = await aTrial(t, { bookings: [booked(calendar)], versions: [newer] });
        trial.seen.meanwhile.push(() => {
            trial.account.bookings[0].bundleVersionId = newer.id;
        });
        await trial.convert();
        assert.deepEqual(trial.charged().at(-1), ['Calendar', '2026-11-16', '2026-12-16', 12]);
    });

    test('a contract concluded: it stands, and none is written beside it', async (t) => {
        const trial = await aTrial(t);
        trial.seen.meanwhile.push(() => trial.account.contracts.create(contractOn(standard)));
        const answer = await trial.convert();
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
        assert.equal((await trial.contracts()).length, 1);
    });

    test('a second conversion of the same trial: one of them converts it, the other finds it done', async (t) => {
        const trial = await aTrial(t, { bookings: [booked(calendar)] });
        let other;
        trial.seen.meanwhile.push(async () => {
            other = await trial.convert();
        });
        const answer = await trial.convert();
        assert.deepEqual([other.converted, answer.converted], [true, false]);
        assert.equal(answer.contract.contractId, other.contract.contractId);
        assert.equal((await trial.contracts()).length, 1);
        assert.deepEqual(trial.charged(), [STANDARD_MONTH, CALENDAR_MONTH]);
        assert.equal(trial.seen.audited.length, 1);
    });

    test('what moves again each time leaves the trial as it is, to be called again', async (t) => {
        const trial = await aTrial(t, { bookings: [booked(calendar)] });
        const [booking] = trial.account.bookings;
        const moves = () => {
            booking.canceledAt = booking.canceledAt ? null : AN_HOUR_LATE;
            booking.canceledEffectiveAt = booking.canceledEffectiveAt ? null : NEXT_MONTH;
        };
        trial.seen.meanwhile.push(moves, moves, moves);
        const [status, code] = await refusalOf(trial.convert());
        assert.deepEqual([status, code], [CONFLICT, 'SUBSCRIPTION_CHANGED']);
        assert.equal(trial.account.subscription.status, 'TRIAL');
        assert.deepEqual([await trial.contracts(), trial.charged()], [[], []]);
        assert.equal((await trial.convert()).converted, true);
    });
});

describe('what an installation does not wire, the conversion goes without', () => {
    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('without contracts it converts and writes none, its add-on with a first period', async (t) => {
        const trial = await aTrial(t, {
            keeps: { contracts: false },
            bookings: [booked(calendar)],
        });
        const answer = await trial.convert();
        assert.deepEqual(answer, {
            converted: true,
            period: { start: TRIAL_ENDED, end: NEXT_MONTH },
            contract: { outcome: 'none', contractId: null },
            charges: [],
            addOnsEnded: [],
        });
        assert.equal(trial.account.subscription.status, 'ACTIVE');
        assert.deepEqual(trial.periods(), [['booking-bv-calendar', TRIAL_ENDED, NEXT_MONTH]]);
        assert.deepEqual(await trial.contracts(), []);
    });

    test('with contracts it writes itself, the one that stands is named, and the platform writes none', async (t) => {
        const trial = await aTrial(t, {
            subscription: trialOn(business),
            keeps: { contracts: 'read' },
            contracts: [contractOn(standard)],
        });
        const answer = await trial.convert();
        assert.deepEqual(answer.contract, { outcome: 'kept', contractId: 'contract-1' });
        assert.equal((await trial.contracts()).length, 1);
    });

    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('without a journal it writes the contract and charges nothing', async (t) => {
        const trial = await aTrial(t, { keeps: { journal: false } });
        const answer = await trial.convert();
        assert.deepEqual([answer.contract.outcome, answer.charges], ['first', []]);
        assert.deepEqual(trial.charged(), []);
    });

    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('without add-ons of the platform’s, the contract names what the application’s source says is booked', async (t) => {
        const trial = await aTrial(t, {
            keeps: { bookings: false },
            sourceLines: [pricedLine(calendar)],
        });
        const contract = await trial.contractOf(await trial.convert());
        assert.deepEqual(
            contract.lineItems.map((one) => one.sourceKey),
            ['STANDARD', 'CALENDAR'],
        );
        assert.deepEqual(trial.charged(), [STANDARD_MONTH]);
    });

    // The conversion then reads no bookings, and what it cannot read it does not
    // take for nothing booked: the tenant pays for the add-on and has it.
    // @requirement SC-SUB-058 — A converted trial is charged for the plan it is on, under a contract that names it
    for (const [onto, subscription, priced] of [
        ['the plan it is on', trialOn(), { STANDARD: 49, CALENDAR: 10 }],
        [
            'the plan scheduled for its end',
            trialOn(standard, scheduled(business)),
            { BUSINESS: 89, CALENDAR: 10 },
        ],
    ]) {
        test(`with add-ons only the entitlements read, onto ${onto}: the contract bills and grants them`, async (t) => {
            const trial = await aTrial(t, {
                subscription,
                bookings: [booked(calendar)],
                keeps: { bookings: 'granted' },
                sourceLines: [pricedLine(calendar)],
            });
            const { lineItems, entitlementSnapshot } = await trial.contractOf(
                await trial.convert(),
            );
            assert.deepEqual(
                Object.fromEntries(lineItems.map((one) => [one.sourceKey, one.priceNet])),
                priced,
            );
            assert.ok(entitlementSnapshot.features.includes('CALENDAR'), 'billed and not granted');
            assert.ok((await trial.limits()).features.has('CALENDAR'));
        });
    }

    test('a contract that leaves an add-on to a booking nobody reads is an error, and nothing is written', async (t) => {
        const entitlementSnapshot = {
            plan: 'STANDARD',
            quotas: {},
            features: ['DASH'],
            leftOutBundleVersionIds: [calendar.id],
        };
        const trial = await aTrial(t, {
            keeps: { bookings: false },
            contracts: [contractOn(standard, { addOns: [calendar], entitlementSnapshot })],
        });
        const error = await writesNothing(trial, () => trial.convert());
        assert.match(error.message, /reads no bookings to continue it from/);
    });

    test('a write port that cannot convert a trial is named, and nothing is written', async (t) => {
        const trial = await aTrial(t, { ports: { convertTrial: undefined } });
        const error = await writesNothing(trial, () => trial.convert());
        assert.match(error.message, /has no `convertTrial`/);
    });

    test('a booking store that opens no first period is named where one is needed, and only there', async (t) => {
        const store = { openFirstPeriod: undefined };
        const trial = await aTrial(t, { store, bookings: [booked(calendar)] });
        const error = await writesNothing(trial, () => trial.convert());
        assert.match(error.message, /has no `openFirstPeriod`/);

        trial.account.bookings.length = 0;
        assert.equal((await trial.convert()).converted, true);
    });

    test('a subscription read without its id is an error, and nothing is written', async (t) => {
        const trial = await aTrial(t, { subscription: trialOn(standard, { id: undefined }) });
        const error = await writesNothing(trial, () => trial.convert());
        assert.match(error.message, /without its id/);
    });

    test('the application is handed the service beside tenant billing', () => {
        const port = {};
        const mounted = TenantBillingModule.forRoot({
            authGuards: [class Guard {}],
            subscriptionUsagePort: port,
            usageSnapshotPort: port,
            subscriptionWritePort: port,
        });
        assert.ok(mounted.exports.includes(TrialConversionService));
    });
});

describe('what follows a conversion that stands', () => {
    test('it is read and written in the frame across tenants, and recorded as its own act', async (t) => {
        const trial = await aTrial(t, {
            subscription: trialOn(standard, scheduled(business)),
            contracts: [contractOn(standard)],
            bookings: [booked(dms)],
        });
        const { contract } = await trial.convert({ by: OPERATOR });
        assert.ok(trial.seen.bypassed > 0);
        assert.deepEqual(trial.seen.audited, [
            {
                actor: OPERATOR,
                entity: 'Subscription',
                entityId: 't1',
                tenantId: 't1',
                action: 'CONVERT_TRIAL',
                changes: {
                    trialEndedAt: TRIAL_ENDED.toISOString(),
                    paidFrom: TRIAL_ENDED.toISOString(),
                    plan: 'BUSINESS',
                    billingCycle: 'MONTHLY',
                    planVersionId: 'pv-business',
                    contract: 'replaced',
                    contractId: contract.contractId,
                    addOnsEnded: ['booking-bv-dms'],
                },
            },
        ]);
    });

    test('where the application names nobody, a job of the platform’s converted it', async (t) => {
        const trial = await aTrial(t);
        await trial.convert();
        const [{ actor }] = trial.seen.audited;
        assert.equal(actor.source, 'job');
        assert.match(JSON.stringify(actor), /trials-converted/);
    });

    // @requirement SC-SPEC-013 — A contract in force applies once the trial, the pilot or the wait on sales ends
    test('what the tenant may use is the plan paid for at once', async (t) => {
        const trial = await aTrial(t, { subscription: trialOn(standard, scheduled(basic)) });
        assert.ok((await trial.limits()).features.has('DASH'));
        await trial.convert();
        assert.ok(!(await trial.limits()).features.has('DASH'));
    });

    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('an audit log that is down is logged, and the conversion answered', async (t) => {
        const errors = logged(t, 'error');
        const trial = await aTrial(t, { auditFails: true });
        const answer = await trial.convert();
        assert.equal(answer.converted, true);
        assert.match(errors.calls[0].arguments[0], /audit entry/);
    });

    test('the journal asked again after it may fail: what the conversion charged stands', async (t) => {
        const errors = logged(t, 'error');
        const asked = t.mock.method(SubscriberChargeService.prototype, 'recordDueCharges', down);
        const trial = await aTrial(t);
        const answer = await trial.convert();
        assert.equal(asked.mock.callCount(), 1);
        assert.equal(answer.charges.length, 1);
        assert.deepEqual(trial.charged(), [STANDARD_MONTH]);
        assert.ok(errors.calls.length > 0);
    });
});
