// A checkout offer concluded for a subscription that already exists writes its
// contract under the lock on the subscription, and may leave the subscription
// row and the bookings as they were: in the trial, for the plan the tenant is
// already on. What a booking, a change of plan or an activation stands on
// therefore includes the tenant's contracts running — in force at the moment
// it was decided for, or beginning after it — and a conclusion between the
// decision and the lock moves it: a change or an activation is refused as
// changed with nothing written, a booking is decided again against the new
// contract. The history of contracts — superseded, terminated, ended by its
// date — moves nothing, and neither does the clock: both reads are taken at
// the decision's moment.
//
// The routes run over the tenant of `helpers/a-tenant-changing-its-plan.js`,
// on STANDARD at 49 with Business at 99 holding DMS. The conclusion there is
// the contract `CheckoutOfferService.conclude` leaves, written into the
// tenant's contract store while the write is being decided; the offer service
// itself does not run. The lock itself is the platform's `BookingLock`, over
// stores the tests hold.

import { isDeepStrictEqual } from 'node:util';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { BOOKING_ATTEMPTS, BookingLock } from '../dist/billing/index.js';

import { CHANGE, DECEMBER, NOVEMBER, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, cancellationOf, ends, refusedWith } from './helpers/covered-add-ons.js';
import { NOTHING_CACHED } from './helpers/subscription-bundle-routes.js';

const OFFER = 'offer-1';

/** The contract an offer of STANDARD at 39 concluded, from `effectiveFrom` on. */
const concludedFrom = (account, effectiveFrom) =>
    account.contract({
        effectiveFrom,
        offer: OFFER,
        lineItems: [line('plan', 'STANDARD', 39, { sourceVersionId: 'pv-standard' })],
    });

/**
 * An offer of the plan the tenant is on concluded in another tab, from
 * `effectiveFrom` on, and the subscription and its bookings as they read just
 * before and just after it, in `seen`: the premise that the conclusion moved
 * neither.
 */
const anOfferConcludedAlone = (effectiveFrom, seen) => async (account) => {
    const read = () => structuredClone({ sub: account.subscription, bookings: account.bookings });
    const before = read();
    await concludedFrom(account, effectiveFrom);
    seen.push({ before, after: read() });
};

/** That the conclusion left the subscription row and the bookings as they were. */
function assertConcludedAlone(seen) {
    assert.equal(seen.length, 1, 'premise: the offer was concluded while the write was decided');
    assert.ok(
        isDeepStrictEqual(seen[0].before, seen[0].after),
        'premise: the conclusion moved the subscription row or a booking',
    );
}

/** The offers the tenant's contracts were concluded from, newest first; null for one that was not. */
const offersOf = async (account) =>
    (await account.contracts.list({ tenantId: 't1' })).map((one) => one.originalOfferId);

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('an offer concluded while a write is decided, moving neither the subscription row nor a booking', () => {
    test('an activation: refused as changed, and nothing of it is written — no plan, no end of DMS, no contract of its own', async (t) => {
        const seen = [];
        const tenant = await aTenant(t, {
            charged: false,
            meanwhile: anOfferConcludedAlone(CHANGE, seen),
        });

        await assert.rejects(tenant.onboard('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assertConcludedAlone(seen);
        assert.deepEqual(tenant.writes.calls.changes, [], 'the activation was written');
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(await offersOf(tenant.account), [OFFER], 'only the offer’s contract');
    });

    // @requirement SC-CHG-032 — An activation does not set the plan again while an offer's agreement runs
    test('an activation asked again once the page reads it: refused for the offer’s contract', async (t) => {
        const seen = [];
        const tenant = await aTenant(t, {
            charged: false,
            meanwhile: anOfferConcludedAlone(CHANGE, seen),
        });
        await assert.rejects(tenant.onboard('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        await assert.rejects(
            tenant.onboard('BUSINESS'),
            refusedWith('SUBSCRIPTION_CONCLUDED_FROM_OFFER'),
        );

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(await offersOf(tenant.account), [OFFER]);
    });

    test('a change of plan, the offer’s contract beginning only next month: refused as changed, and nothing of it is written', async (t) => {
        const seen = [];
        const tenant = await aTenant(t, {
            charged: false,
            meanwhile: anOfferConcludedAlone(DECEMBER, seen),
        });

        await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assertConcludedAlone(seen);
        assert.deepEqual(tenant.writes.calls.changes, [], 'the change was written');
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(await offersOf(tenant.account), [OFFER], 'only the offer’s contract');
    });

    test('a booking in the trial: decided again against the offer’s contract, which then names the add-on', async (t) => {
        const seen = [];
        const tenant = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
            addOns: [],
            whileBooking: anOfferConcludedAlone(CHANGE, seen),
        });

        await tenant.book(ADD_ONS.dms);

        assertConcludedAlone(seen);
        assert.equal(tenant.account.bookings.length, 1, 'DMS is booked once');
        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        const running = contracts.find((one) => one.status === 'active');
        assert.deepEqual(
            // Both begin at the booking's moment, in no order of their own.
            contracts.map((one) => [one.status, one.originalOfferId]).sort(),
            [
                ['active', null],
                ['superseded', OFFER],
            ],
            'the booking was written beside the offer’s contract without re-freezing it',
        );
        assert.ok(
            running.lineItems.some((item) => item.sourceVersionId === ADD_ONS.dms.id),
            'the contract after the booking does not name DMS',
        );
    });
});

const AT = new Date('2026-11-16T10:00:00.000Z');
const SUBSCRIPTION = { id: 'sub-1', tenantId: 't1', status: 'ACTIVE' };

/** A contract of the tenant, as the lock reads one. */
const aContract = (id, effectiveFrom, { status = 'active', until = null, offer = null } = {}) => ({
    id,
    tenantId: 't1',
    status,
    effectiveFrom,
    effectiveUntil: until,
    originalOfferId: offer,
    lineItems: [],
});

/** Whether `row` runs from `at` on, as `runningFrom` selects: a running status, and no end or one after `at`. */
const runsFrom = (row, at) =>
    ['active', 'scheduled'].includes(row.status) &&
    (row.effectiveUntil === null || row.effectiveUntil > at);

/**
 * The tenant's contracts in `rows`, listed whole, newest first — or, where
 * `narrows`, only those `runningFrom` selects; where `reorders`, oldest first
 * every other time, as a store that names no order may hand them out. Each
 * list is recorded in `reads` with the transaction it was read on.
 */
function contractStore(rows, { reorders = false, narrows = false } = {}) {
    const reads = [];
    return {
        rows,
        reads,
        async list(filter, tx) {
            reads.push({ filter, tx });
            const listed = rows
                .filter((row) => row.tenantId === filter.tenantId)
                .filter(
                    (row) => !narrows || !filter.runningFrom || runsFrom(row, filter.runningFrom),
                )
                .sort((a, b) => b.effectiveFrom - a.effectiveFrom)
                .map((row) => structuredClone(row));
            return reorders && reads.length % 2 === 0 ? listed.reverse() : listed;
        },
    };
}

/** The lock over the tenant's subscription, no bookings, and `contracts`, on a runner whose transaction is `tx`. */
const aLockOn = (contracts, tx = { on: 'the lock' }) =>
    new BookingLock(
        { run: (work) => work(tx) },
        {
            findByTenantId: async () => SUBSCRIPTION,
            findByTenantIdLocked: async () => SUBSCRIPTION,
        },
        { listActiveBySubscription: async () => [] },
        NOTHING_CACHED,
        contracts,
    );

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('the contracts a write stands on', () => {
    test('a contract concluded at every decision of a booking: refused as changed after BOOKING_ATTEMPTS, nothing written', async () => {
        const contracts = contractStore([]);
        let decisions = 0;
        let written = 0;

        await assert.rejects(
            aLockOn(contracts).book(
                't1',
                async (at) => {
                    decisions += 1;
                    contracts.rows.push(aContract(`c-${decisions}`, at, { offer: OFFER }));
                },
                async () => (written += 1),
            ),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );

        assert.equal(decisions, BOOKING_ATTEMPTS);
        assert.equal(written, 0, 'a booking was written beside a contract it did not read');
    });

    test('a history of contracts and one beginning later, none moving, read in another order under the lock: written as decided', async () => {
        const contracts = contractStore(
            [
                aContract('c-superseded', utc('2026-01-01'), {
                    status: 'superseded',
                    until: utc('2026-06-01'),
                }),
                aContract('c-terminated', utc('2026-06-01'), {
                    status: 'terminated',
                    until: utc('2026-08-01'),
                }),
                aContract('c-ended', utc('2026-08-01'), { until: NOVEMBER }),
                aContract('c-in-force', NOVEMBER, { until: DECEMBER }),
                aContract('c-later', DECEMBER, { offer: OFFER }),
            ],
            { reorders: true },
        );

        const { written } = await aLockOn(contracts).writeAsDecided(
            't1',
            AT,
            async () => 'decided',
            async () => 'written',
        );

        assert.equal(written, 'written');
    });

    test('a contract that ends by its date between the decision and the lock: the clock alone moves nothing, and it is written as decided', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: AT.getTime() });
        const endsJustAfter = new Date(AT.getTime() + 1);
        const contracts = contractStore([
            aContract('c-ending', NOVEMBER, { until: endsJustAfter }),
        ]);

        const { written } = await aLockOn(contracts).writeAsDecided(
            't1',
            AT,
            async () => {
                t.mock.timers.setTime(endsJustAfter.getTime() + 1);
            },
            async () => 'written',
        );

        assert.equal(written, 'written');
        assert.ok(
            new Date() > endsJustAfter,
            'premise: the contract had ended when the lock read it',
        );
    });

    test('under the lock, the contracts are read on its transaction, and before it beside any', async () => {
        const contracts = contractStore([aContract('c-in-force', NOVEMBER)]);
        const tx = { on: 'the lock' };
        let writtenOn = null;

        await aLockOn(contracts, tx).writeAsDecided(
            't1',
            AT,
            async () => 'decided',
            async (decided, onTx) => {
                writtenOn = onTx;
            },
        );

        assert.equal(writtenOn, tx, 'premise: the write went on the lock’s transaction');
        assert.deepEqual(
            contracts.reads.map((read) => [read.filter, read.tx]),
            [
                [{ tenantId: 't1', runningFrom: AT }, undefined],
                [{ tenantId: 't1', runningFrom: AT }, tx],
            ],
            'the contracts were not read as those running from the write’s moment, under the lock on its transaction',
        );
    });

    test('a store that ignores runningFrom and hands out the whole history, a contract ended before the moment written meanwhile: written as decided, as over a store that honours it', async () => {
        const history = () => [
            aContract('c-superseded', utc('2026-01-01'), {
                status: 'superseded',
                until: utc('2026-06-01'),
            }),
            aContract('c-in-force', NOVEMBER),
        ];
        const endedMeanwhile = aContract('c-ended-meanwhile', utc('2026-08-01'), {
            status: 'terminated',
            until: NOVEMBER,
        });

        for (const narrows of [false, true]) {
            const contracts = contractStore(history(), { narrows });
            const { written } = await aLockOn(contracts).writeAsDecided(
                't1',
                AT,
                async () => {
                    contracts.rows.push(structuredClone(endedMeanwhile));
                },
                async () => 'written',
            );

            assert.equal(
                written,
                'written',
                narrows ? 'over a store that narrows' : 'over a store that lists whole',
            );
        }
    });

    test('an installation that keeps no contracts: what the decision stands on is the subscription and its bookings, as written', async () => {
        const elsewhere = contractStore([]);

        const { written } = await aLockOn(null).writeAsDecided(
            't1',
            AT,
            async (at) => {
                elsewhere.rows.push(aContract('c-elsewhere', at, { offer: OFFER }));
            },
            async () => 'written',
        );

        assert.equal(written, 'written');
    });
});
