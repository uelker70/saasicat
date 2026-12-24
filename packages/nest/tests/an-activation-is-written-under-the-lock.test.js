// An activation at onboarding — the plan a tenant chooses after sign-up — is
// decided before the lock on its subscription and written under it, as a plan
// change is: an offer concluded or an add-on booked in another tab in between
// is read there, and the activation is refused as changed with nothing
// written; one booked while the activation holds the lock reads the plan it
// wrote. An activation that would set the plan of a subscription concluded
// through an offer is refused before anything is written while that agreement
// runs — the offer's contract, or a successor a booking or a plan change wrote
// over it, in force or beginning later: the contract it writes at the
// catalogue's prices would replace what the offer sold. A return after an end
// begins a new agreement, and an activation over it goes through.
//
// The tenant, on STANDARD at 49 with Business at 99 holding DMS, is
// `helpers/a-tenant-changing-its-plan.js`; the lock in the races is the test's
// own (`helpers/row-locks.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { CHANGE, DECEMBER, NOVEMBER, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { line, utc } from './helpers/charge-journal.js';
import {
    ADD_ONS,
    LATER_VERSIONS,
    cancellationOf,
    ends,
    refusedWith,
} from './helpers/covered-add-ons.js';
import { assertWaited, race, rowLocks } from './helpers/row-locks.js';

const OFFER = 'offer-1';

/**
 * The contract an offer of STANDARD at 39 concluded, from `effectiveFrom`
 * until `until`, or with no end.
 */
const concludedFrom = (account, effectiveFrom, until = null) =>
    account.contract({
        effectiveFrom,
        until,
        offer: OFFER,
        lineItems: [line('plan', 'STANDARD', 39, { sourceVersionId: 'pv-standard' })],
    });

/** That the activation wrote nothing: STANDARD, DMS running, no end recorded, and only the contracts `contracts` there were. */
async function assertNothingActivated({ account, writes }, contracts) {
    assert.deepEqual(writes.calls.changes, [], 'the activation was written');
    assert.equal(account.subscription.plan, 'STANDARD');
    assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
    assert.deepEqual(ends(account), []);
    assert.deepEqual(
        (await account.contracts.list({ tenantId: 't1' })).map((one) => one.id),
        contracts.map((one) => one.id),
        'a contract was written',
    );
}

/**
 * Refused for the agreement concluded from the offer, naming the offer and the
 * first day of the contract it runs on, `running`.
 */
const refusedOver = (running) => (error) => {
    assert.equal(error.getStatus(), 409);
    assert.deepEqual(error.getResponse().code, 'SUBSCRIPTION_CONCLUDED_FROM_OFFER');
    assert.deepEqual(error.getResponse().params, {
        offerId: OFFER,
        effectiveFrom: running.effectiveFrom,
    });
    return true;
};

// @requirement SC-CHG-032 — An activation does not set the plan again while an offer's agreement runs
describe('an activation over a contract concluded from an offer', () => {
    test('in force: refused, and nothing is written — no plan, no end of DMS, no contract at list prices', async (t) => {
        const tenant = await aTenant(t, { charged: false });
        const concluded = await concludedFrom(tenant.account, NOVEMBER);

        await assert.rejects(tenant.onboard('BUSINESS'), refusedOver(concluded));

        await assertNothingActivated(tenant, [concluded]);
    });

    test('beginning when the trial ends: refused, and nothing is written', async (t) => {
        const tenant = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });
        const concluded = await concludedFrom(tenant.account, DECEMBER);

        await assert.rejects(tenant.onboard('BUSINESS'), refusedOver(concluded));

        await assertNothingActivated(tenant, [concluded]);
    });

    test('ending a millisecond after the activation: still in force, and refused', async (t) => {
        const tenant = await aTenant(t, { charged: false });
        const concluded = await concludedFrom(
            tenant.account,
            NOVEMBER,
            new Date(CHANGE.getTime() + 1),
        );

        await assert.rejects(tenant.onboard('BUSINESS'), refusedOver(concluded));
    });

    test('ended at the moment of the activation: it goes through, and ends DMS', async (t) => {
        const tenant = await aTenant(t, { charged: false });
        await concludedFrom(tenant.account, NOVEMBER, CHANGE);

        await tenant.onboard('BUSINESS');

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(ends(tenant.account), [
            [tenant.account.bookings[0].id, CHANGE.toISOString()],
        ]);
    });
});

const OCTOBER = utc('2026-10-01');
const RETURNED = utc('2026-11-05');

/**
 * Writes the tenant's contracts, earliest first: each `{ from, until, status,
 * offer }` — `status` the one it is left with, `offer` whether an offer
 * concluded it.
 */
async function contractsOf(account, history) {
    const written = [];
    for (const { from, until = null, status = 'active', offer = false } of history) {
        const contract = await account.contract({
            effectiveFrom: from,
            offer: offer ? OFFER : null,
            lineItems: [
                line('plan', 'STANDARD', offer ? 39 : 49, { sourceVersionId: 'pv-standard' }),
            ],
        });
        if (until !== null) {
            await account.contracts.terminate(contract.id, {
                tenantId: 't1',
                effectiveUntil: until,
                status: status === 'active' ? null : status,
            });
        }
        written.push(contract);
    }
    return written;
}

// @requirement SC-CHG-032 — An activation does not set the plan again while an offer's agreement runs
describe('an activation over an agreement concluded from an offer, through its successors', () => {
    test('an add-on booked over the offer’s contract: the agreement runs on in the contract the booking wrote, and the activation is refused with nothing written', async (t) => {
        const tenant = await aTenant(t, { charged: false, addOns: [] });
        await concludedFrom(tenant.account, NOVEMBER);
        await tenant.book(ADD_ONS.calendar);
        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        assert.deepEqual(
            contracts.map((one) => [one.status, one.originalOfferId]),
            [
                ['active', null],
                ['superseded', OFFER],
            ],
            'premise: the booking replaced the offer’s contract with one that does not name it',
        );

        await assert.rejects(tenant.onboard('BUSINESS'), refusedOver({ effectiveFrom: CHANGE }));

        assert.deepEqual(tenant.writes.calls.changes, [], 'the activation was written');
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(
            (await tenant.account.contracts.list({ tenantId: 't1' })).map((one) => one.id),
            contracts.map((one) => one.id),
            'a contract was written',
        );
    });

    test('a booking and then a plan change over it, both at one moment: two successors, the first beginning and ending there, and the activation is refused', async (t) => {
        const tenant = await aTenant(t, { charged: false, addOns: [] });
        await concludedFrom(tenant.account, NOVEMBER);
        await tenant.book(ADD_ONS.calendar);
        await tenant.change('BUSINESS');
        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        assert.deepEqual(
            contracts.map((one) => [one.status, one.effectiveFrom, one.effectiveUntil ?? null]),
            [
                ['superseded', CHANGE, CHANGE],
                ['active', CHANGE, null],
                ['superseded', NOVEMBER, CHANGE],
            ],
            'premise: the plan change replaced the booking’s contract the moment it began',
        );

        await assert.rejects(tenant.onboard('STANDARD'), refusedOver({ effectiveFrom: CHANGE }));

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
    });

    for (const { name, history } of [
        {
            name: 'the offer’s contract cancelled to the end of its term, and a return after it',
            history: [{ from: OCTOBER, until: NOVEMBER, offer: true }, { from: RETURNED }],
        },
        {
            name: 'the offer’s contract replaced, its successor cancelled to the end of its term, and a return after it',
            history: [
                { from: OCTOBER, until: utc('2026-10-15'), status: 'superseded', offer: true },
                { from: utc('2026-10-15'), until: NOVEMBER },
                { from: RETURNED },
            ],
        },
        {
            name: 'the offer’s contract terminated, and a new one from that moment',
            history: [
                { from: OCTOBER, until: NOVEMBER, status: 'terminated', offer: true },
                { from: NOVEMBER },
            ],
        },
        {
            name: 'the offer’s contract cancelled to the end of its term, and a return from that very moment',
            history: [{ from: OCTOBER, until: NOVEMBER, offer: true }, { from: NOVEMBER }],
        },
        {
            name: 'no offer among the contracts',
            history: [{ from: OCTOBER, until: NOVEMBER, status: 'superseded' }, { from: NOVEMBER }],
        },
    ]) {
        test(`${name}: the activation goes through`, async (t) => {
            const tenant = await aTenant(t, { charged: false });
            await contractsOf(tenant.account, history);

            await tenant.onboard('BUSINESS');

            assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        });
    }
});

/** An offer of STANDARD at 39 concluded in another tab: the paid month starts, and its contract is written. */
const anOfferConcluded = async (account) => {
    Object.assign(account.subscription, {
        currentPeriodStart: CHANGE,
        currentPeriodEnd: utc('2026-12-16'),
    });
    await concludedFrom(account, CHANGE);
};

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('an activation and what another tab writes meanwhile', () => {
    test('an offer concluded while the activation was decided: refused as changed, and nothing of it is written', async (t) => {
        const tenant = await aTenant(t, { charged: false, meanwhile: anOfferConcluded });

        await assert.rejects(tenant.onboard('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        const contracts = await tenant.account.contracts.list({ tenantId: 't1' });
        assert.deepEqual(
            contracts.map((one) => one.originalOfferId),
            [OFFER],
            'the offer’s contract was replaced',
        );
        await assertNothingActivated(tenant, contracts);
        assert.equal(tenant.account.subscription.currentPeriodStart.getTime(), CHANGE.getTime());
    });

    // @requirement SC-CHG-032 — An activation does not set the plan again while an offer's agreement runs
    test('activated again once the page reads the offer concluded, it is refused for the offer’s contract', async (t) => {
        const tenant = await aTenant(t, { charged: false, meanwhile: anOfferConcluded });
        await assert.rejects(tenant.onboard('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));
        const [concluded] = await tenant.account.contracts.list({ tenantId: 't1' });

        await assert.rejects(tenant.onboard('BUSINESS'), refusedOver(concluded));
    });

    test('an activation that asks while a booking holds the lock reads the add-on booked, is refused as changed, and writes nothing', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, { addOns: [], locks });

        const [booked, activated] = await race(
            locks,
            { who: 'booking', run: () => tenant.book(ADD_ONS.dms) },
            // The plan routes, the activation among them, hold the lock as `change`.
            { who: 'change', run: () => tenant.onboard('BUSINESS') },
        );

        assertWaited(locks, 'change', 'booking');
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.equal(activated.status, 'rejected', 'the activation did not see the booking');
        assert.equal(activated.reason.getResponse().code, 'SUBSCRIPTION_CHANGED');
        assert.deepEqual(tenant.writes.calls.changes, [], 'the activation was written');
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [null, null], 'DMS ended');
    });

    test('a booking that asks while the activation holds the lock reads the plan it activated, and is refused where that plan holds the add-on', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, { addOns: [], locks });

        const [activated, booked] = await race(
            locks,
            { who: 'change', run: () => tenant.onboard('BUSINESS') },
            { who: 'booking', run: () => tenant.book(ADD_ONS.dms) },
        );

        assertWaited(locks, 'booking', 'change');
        assert.equal(activated.status, 'fulfilled', String(activated.reason));
        assert.equal(booked.status, 'rejected', 'DMS was booked beside the plan that holds it');
        assert.equal(booked.reason.getResponse().code, 'BUNDLE_ALREADY_COVERED');
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(tenant.account.bookings, []);
    });

    test('Archive moved onto its version with storage once the lock read it, before its end: it runs on that version, the activation stands and names it, and nothing is recorded for it', async (t) => {
        const { onboard, account, writes, transactions } = await aTenant(t, {
            addOns: [LATER_VERSIONS.archive2],
        });
        const [archive] = account.bookings;
        // A version switch takes no lock: it commits beside the activation,
        // after the lock read Archive on version 2 and before its end reads it
        // again.
        const changeNow = writes.changePlanImmediate;
        writes.changePlanImmediate = async (...args) => {
            await transactions.beside(async () => {
                archive.bundleVersionId = LATER_VERSIONS.archive2Storage.id;
            });
            return changeNow(...args);
        };

        const activated = await onboard('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.equal(archive.bundleVersionId, LATER_VERSIONS.archive2Storage.id);
        assert.deepEqual(cancellationOf(archive), [null, null], 'Archive ended');
        assert.deepEqual(ends(account), []);
        assert.deepEqual(
            activated.warnings.map(({ code, params }) => ({ code, params })),
            [
                {
                    code: 'ONBOARDING_ADD_ON_RUNS_ON',
                    params: { subscriptionBundleId: archive.id, bundleName: 'Archive' },
                },
            ],
        );
    });

    test('the activation is written on the transaction that holds the lock', async (t) => {
        const { onboard, writes } = await aTenant(t, { addOns: [] });

        await onboard('BUSINESS');

        assert.equal(writes.calls.changes.length, 1, 'premise: the activation was written');
        assert.equal(writes.calls.onTransaction, 1, 'the activation went on another connection');
    });
});
