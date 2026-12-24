// A plan change made now ends the add-ons running beside it that the plan it
// binds includes whole, and credits what is left of the period charged for
// them on the invoice of the change: the preview names each with its credit
// and what is left to pay, the route ends them at the moment it changes the
// plan, the contract it writes names each end, and the journal sets the
// credit against the charge.
//
// Every case runs on a monthly STANDARD at 49 from 1 November 2026 (thirty
// days), with its add-ons booked and charged from that day; a change on
// 16 November leaves 15 of the 30 days (`helpers/a-tenant-changing-its-plan.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled, subscriptionBundleGone } from '@saasicat/core';
import { SubscriptionBundlePreviewService, givenPlanCatalogSource } from '../dist/billing/index.js';
import {
    CATALOG,
    CHANGE,
    DECEMBER,
    NOVEMBER,
    PLANS,
    aTenant,
} from './helpers/a-tenant-changing-its-plan.js';
import { invoiceAt, line, utc } from './helpers/charge-journal.js';
import {
    aRateCutAfter,
    anInvoicedSubscriber,
    invoicingAdapter,
    line as invoicedLine,
} from './helpers/invoice-run.js';
import {
    ADD_ONS,
    addOnHints,
    addOnLine,
    cancellationOf,
    credits,
    endingIn,
    ends,
    LATER_VERSIONS,
    refusedWith,
    versionOf,
} from './helpers/covered-add-ons.js';
import { incompleteAddressRefusal, unsupportedTaxCase } from './helpers/tax-adapter.js';

/**
 * That nothing of the plan change stands: it was written on the transaction
 * that rolled back, so the subscription is on STANDARD with nothing to take
 * back, under the contract it had, and nothing is credited.
 */
async function assertNothingWritten(account, writes) {
    assert.equal(writes.calls.changes.length, 1, 'premise: the change was written');
    assert.deepEqual(writes.calls.takenBack, [], 'the change stood, and was taken back');
    assert.equal(account.subscription.plan, 'STANDARD');
    assert.equal(account.subscription.planVersion?.id, 'pv-standard');
    const contract = await account.contracts.findActiveByTenantId('t1', new Date());
    assert.equal(contract.lineItems[0].sourceKey, 'STANDARD', 'a contract was written');
    await account.charge(CHANGE);
    assert.deepEqual(credits(account), []);
}

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('the preview of a plan change made now names the add-ons it ends, and what each credits', () => {
    test('day 15 of 30: DMS ends with 7.50 credited, and 17.50 of the 25.00 is left to pay (Example A)', async (t) => {
        const { preview, account } = await aTenant(t);

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 7.5]]);
        assert.equal(quoted.addOnsEnding[0].subscriptionBundleId, account.bookings[0].id);
        assert.equal(quoted.addOnsEnding[0].endsAt.getTime(), CHANGE.getTime());
        assert.equal(quoted.proration.prorataDeltaNet, 25);
        assert.equal(quoted.dueNet, 17.5);
        assert.equal(quoted.creditToAccountNet, 0);
        assert.equal(quoted.creditCurrency, 'EUR');
        assert.deepEqual(quoted.addOnsOverlapping, []);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_WITH_CHANGE',
                { bundleName: 'DMS', coveredBy: 'Business', creditNet: '7.50', currency: 'EUR' },
            ],
        ]);
    });

    test('two add-ons end, each with its own credit, and the rest is set off once (Example B)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dms, ADD_ONS.calendar] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [
            ['DMS', 'Business', 7.5],
            ['Calendar', 'Business', 5],
        ]);
        assert.equal(quoted.dueNet, 12.5);
    });

    test('a credit above what the change costs leaves nothing to pay, and the rest is credited (Example C)', async (t) => {
        const { preview } = await aTenant(t);

        const quoted = await preview('STANDARD_PLUS');

        assert.equal(quoted.proration.prorataDeltaNet, 0.5);
        assert.deepEqual(endingIn(quoted), [['DMS', 'Standard Plus', 7.5]]);
        assert.equal(quoted.dueNet, 0);
        assert.equal(quoted.creditToAccountNet, 7);
    });

    test('an add-on held twice before the change ends with it too (Example M)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.premium, ADD_ONS.dms] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [
            ['Premium Allround', 'Business', 12.5],
            ['DMS', 'Business', 7.5],
        ]);
        assert.equal(quoted.dueNet, 5);
    });

    test('of two that hold each other with the plan, the dearer ends and the other stays (Example N)', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.a, ADD_ONS.b] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['A', 'Business, B', 10]]);
        assert.equal(quoted.dueNet, 15);
    });

    test('where the other of the two is cancelled for later, it holds nothing: the dearer stays, and the cancelled one ends', async (t) => {
        // B is gone on 1 December. A, ended because B held its ONLINE, would
        // leave the tenant without ONLINE from then on.
        const tenant = await aTenant(t, { addOns: [ADD_ONS.a, ADD_ONS.b] });
        const b = tenant.account.bookings.find((one) => one.bundleVersionId === ADD_ONS.b.id);
        Object.assign(b, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: DECEMBER });

        const quoted = await tenant.preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['B', 'Business, A', 5]]);
        assert.equal(quoted.dueNet, 20);
    });

    test('one cancelled for later ends now where the store can bring it forward', async (t) => {
        const { preview } = await aTenantCancelledToDecember(t);

        assert.deepEqual(endingIn(await preview('BUSINESS')), [['DMS', 'Business', 7.5]]);
    });

    test('one held by a minimum term still ends with the change', async (t) => {
        const tenant = await aTenant(t);
        tenant.account.bookings[0].minimumTermEndsAt = utc('2027-11-01');

        assert.deepEqual(endingIn(await tenant.preview('BUSINESS')), [['DMS', 'Business', 7.5]]);
    });

    test('on its last day, one day is credited', async (t) => {
        const { preview } = await aTenant(t, { now: utc('2026-11-30') });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0.5]]);
        assert.equal(quoted.dueNet, 1.17);
    });
});

/** A tenant whose DMS was cancelled on 10 November to the end of the month. */
async function aTenantCancelledToDecember(t, options = {}) {
    const tenant = await aTenant(t, options);
    Object.assign(tenant.account.bookings[0], {
        canceledAt: utc('2026-11-10'),
        canceledEffectiveAt: DECEMBER,
    });
    return tenant;
}

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('what a plan change made now leaves running', () => {
    test('an activation on the plan it is on already keeps its version, and ends nothing held twice', async (t) => {
        // A change of rhythm on the route is never made now (the plan does not
        // go up), so the activation is the one way here that keeps the plan
        // and is made now.
        const { onboard, account } = await aTenant(t);
        account.subscription.plan = 'BUSINESS';
        await account.contract({
            effectiveFrom: utc('2026-11-10'),
            lineItems: [
                line('plan', 'BUSINESS', 99, { sourceVersionId: 'pv-business' }),
                addOnLine(ADD_ONS.dms),
            ],
        });

        await onboard('BUSINESS', 'YEARLY');

        assert.equal(account.bookings[0].canceledEffectiveAt, null, 'DMS ended');
        assert.deepEqual(ends(account), []);
    });

    test('a downgrade, which waits for the end of the term, ends nothing', async (t) => {
        const { preview, account } = await aTenant(t);
        account.subscription.plan = 'BUSINESS';

        const quoted = await preview('STANDARD');

        assert.equal(quoted.isImmediate, false);
        assert.deepEqual(endingIn(quoted), []);
    });

    test('an add-on the plan includes only in part stays, with no hint', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.archive] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
        assert.equal(quoted.dueNet, 25);
    });

    /**
     * Premium Allround and Calendar on Standard, Premium Allround switching
     * on 1 December to `later`; Standard Plus brings DMS alone.
     */
    async function besidePremiumSwitching(t, later) {
        const tenant = await aTenant(t, { addOns: [ADD_ONS.premium, ADD_ONS.calendar] });
        Object.assign(tenant.account.bookings[0], {
            pendingBundleVersionId: later.id,
            pendingVersionEffectiveAt: DECEMBER,
        });
        return tenant;
    }

    test('an add-on that gives the calendar up later holds nothing of it: Calendar, which the plan and it would hold, stays', async (t) => {
        const tenant = await besidePremiumSwitching(t, LATER_VERSIONS.premium2);

        assert.deepEqual(endingIn(await tenant.preview('STANDARD_PLUS')), []);
        await tenant.change('STANDARD_PLUS');

        assert.equal(tenant.account.subscription.plan, 'STANDARD_PLUS');
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(cancellationOf(tenant.account.bookings[1]), [null, null]);
    });

    test('one that keeps the calendar on the version it switches to holds it: Calendar ends with the change', async (t) => {
        const tenant = await besidePremiumSwitching(t, LATER_VERSIONS.premium2Sign);
        const calendar = tenant.account.bookings[1];

        assert.deepEqual(endingIn(await tenant.preview('STANDARD_PLUS')), [
            ['Calendar', 'Premium Allround', 5],
        ]);
        await tenant.change('STANDARD_PLUS');

        assert.deepEqual(
            ends(tenant.account).map(([id]) => id),
            [calendar.id],
        );
    });

    test('an add-on that adds to a quota stays; where the plan includes its features, the preview says so', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.storage, ADD_ONS.dmsPlus] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), [
            ['ADD_ON_FEATURES_IN_PLAN', { bundleName: 'DMS plus', coveredBy: 'Business' }],
        ]);
    });

    test('an add-on the target cannot carry refuses the change, and nothing ends', async (t) => {
        const { preview } = await aTenant(t, { addOns: [ADD_ONS.dmsStandardOnly] });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(
            quoted.blockers.map((blocker) => blocker.code),
            ['BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN'],
        );
        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(addOnHints(quoted), []);
    });

    test('one cancelled for later that the store cannot bring forward runs on, paid twice to its last day (Example P)', async (t) => {
        const { preview } = await aTenantCancelledToDecember(t, { store: { endNow: false } });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.deepEqual(
            quoted.addOnsOverlapping.map((one) => [one.bundleName, one.coveredBy, one.lastDay]),
            [['DMS', 'Business', '2026-11-30']],
        );
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_OVERLAPS_UNTIL',
                { bundleName: 'DMS', coveredBy: 'Business', lastDay: '2026-11-30' },
            ],
        ]);
        assert.equal(quoted.dueNet, 25);
    });

    test('in a trial, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);
        assert.equal(quoted.creditCurrency, null);
        assert.equal(quoted.dueNet, 0);
        assert.deepEqual(addOnHints(quoted), [
            [
                'ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT',
                { bundleName: 'DMS', coveredBy: 'Business' },
            ],
        ]);
    });

    test('without the journal, DMS ends and nothing is credited', async (t) => {
        const { preview } = await aTenant(t, { journal: false });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), [['DMS', 'Business', 0]]);
        assert.equal(quoted.dueNet, 25);
    });

    test('without the booking module, no add-on is read and nothing ends', async (t) => {
        const { preview } = await aTenant(t, { bookings: false });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(endingIn(quoted), []);
        assert.equal(quoted.dueNet, 25);
    });
});

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('the route ends the add-ons the plan includes at the moment it changes it', () => {
    test('refuses a change its preview blocks, with the blockers of the preview, and ends nothing', async (t) => {
        const { change, account } = await aTenant(t, { addOns: [ADD_ONS.dmsStandardOnly] });

        await assert.rejects(change('BUSINESS'), (error) => {
            assert.equal(error.response?.code, 'PLAN_CHANGE_BLOCKED');
            assert.deepEqual(
                error.response.blockers.map((blocker) => blocker.code),
                ['BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN'],
            );
            return true;
        });

        assert.equal(account.subscription.plan, 'STANDARD');
        assert.equal(account.bookings[0].canceledEffectiveAt, null);
        assert.deepEqual(ends(account), []);
    });

    test('DMS ends, its end is recorded, the contract names it, and its rest is set off on one invoice (Example A)', async (t) => {
        const { change, account, checked } = await aTenant(t);
        const dms = account.bookings[0];

        await change('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime(), 'DMS did not end');
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        assert.deepEqual(checked[0][3], { endsAddOns: [dms.id] });
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveFrom.getTime(), CHANGE.getTime());
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey]),
            [
                ['plan', 'BUSINESS'],
                ['discount', `covered-add-on:${dms.id}:${CHANGE.toISOString()}`],
            ],
        );
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 25],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 17.5,
        });
    });

    test('into a longer rhythm, the window, the contract and the end are one moment, on one invoice (Example E)', async (t) => {
        const { change, account } = await aTenant(t);

        await change('BUSINESS', 'YEARLY');

        assert.equal(account.subscription.currentPeriodStart.getTime(), CHANGE.getTime());
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 965.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 958,
        });
    });

    test('one cancelled for later is ended now, and credited', async (t) => {
        const { change, account } = await aTenantCancelledToDecember(t);

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.equal(account.bookings[0].canceledAt.getTime(), CHANGE.getTime());
        assert.deepEqual(credits(account), [[account.bookings[0].id, -7.5]]);
    });

    test('one the store cannot bring forward runs on beside the plan, and nothing is credited (Example P)', async (t) => {
        const { change, account } = await aTenantCancelledToDecember(t, {
            store: { endNow: false },
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), DECEMBER.getTime());
        assert.deepEqual(ends(account), []);
        assert.deepEqual(credits(account), []);
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.deepEqual(
            contract.lineItems.map((item) => [item.kind, item.sourceKey]),
            [
                ['plan', 'BUSINESS'],
                ['bundle', 'DMS'],
            ],
        );
    });

    test('where the contract cannot be written, the plan and DMS go back, and nothing is credited', async (t) => {
        const { change, account, writes } = await aTenant(t, { freeze: { fails: Infinity } });
        const dms = account.bookings[0];

        await assert.rejects(change('BUSINESS'), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

        assert.equal(writes.calls.takenBack.length, 1, 'the change was not taken back');
        assert.equal(account.subscription.plan, 'STANDARD');
        assert.equal(dms.canceledAt, null, 'DMS was not put back');
        assert.equal(dms.canceledEffectiveAt, null);
        await account.charge(CHANGE);
        assert.deepEqual(credits(account), []);
    });

    test('where the change cannot be taken back either, DMS stays ended and the journal credits it under the contract it writes', async (t) => {
        // The route's contract write fails; the journal's, after it, goes through.
        const tenant = await aTenant(t, {
            freeze: { fails: 1 },
            writes: { takeBackFails: true },
        });
        const dms = tenant.account.bookings[0];

        await assert.rejects(
            tenant.change('BUSINESS'),
            refusedWith('PLAN_CHANGE_STANDS_WITHOUT_CONTRACT'),
        );

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(tenant.account), [[dms.id, CHANGE.toISOString()]]);
        const contract = await tenant.account.contracts.findActiveByTenantId('t1', new Date());
        assert.ok(
            contract.lineItems.some((item) =>
                item.sourceKey.startsWith(`covered-add-on:${dms.id}`),
            ),
            'the contract the journal wrote does not name the end',
        );
        assert.deepEqual(credits(tenant.account), [[dms.id, -7.5]]);
    });

    test('a booking whose cancellation moved meanwhile ends nothing: nothing of the change is written, and the caller is told to look again', async (t) => {
        // The store's guarded write finds DMS's cancellation moved since it was read.
        const { change, account, writes } = await aTenantCancelledToDecember(t, {
            store: { moved: ['booking-1'] },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), DECEMBER.getTime());
        await assertNothingWritten(account, writes);
    });

    test('a booking another request cancelled first ends nothing: nothing of the change is written, and the caller is told to look again', async (t) => {
        // The store's `cancel` finds DMS cancelled since it was read, and refuses as an adapter does.
        const { change, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertNothingWritten(account, writes);
    });

    test('a booking another request removed ends nothing: nothing of the change is written, and the caller is told to look again', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleGone } },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertNothingWritten(account, writes);
    });

    // @requirement SC-BUN-093 — A tenant's bookings, plan changes, conclusion and runs on a date wait for each other
    test('where the store fails on the second add-on, the first stays uncancelled, nothing of the change is written, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS stayed ended');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        await assertNothingWritten(account, writes);
    });

    test('where the store fails on the second add-on, the first keeps its cancellation for later, and nothing of the change is written', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenantCancelledToDecember(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(
            cancellationOf(dms).map((day) => day?.toISOString()),
            [utc('2026-11-10').toISOString(), DECEMBER.toISOString()],
            'DMS lost its cancellation for later',
        );
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        await assertNothingWritten(account, writes);
    });

    test('where one booking moved and the store fails on the next, the request fails with the error of the store, not as a change to look at again', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: {
                refused: { 'booking-1': subscriptionBundleAlreadyCancelled },
                fails: { 'booking-2': down },
            },
        });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[1]), [null, null], 'Calendar ended');
        await assertNothingWritten(account, writes);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the second add-on moved as it is ended, the first is not ended either, though the store cannot put a booking back, and nothing is recorded', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { restore: false, refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS stayed ended');
        assert.deepEqual(cancellationOf(calendar), [null, null]);
        assert.deepEqual(ends(account), [], 'an end not written is recorded');
        await assertNothingWritten(account, writes);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the store fails on the second add-on, the first is not ended either, though the store cannot put a booking back, and nothing is recorded', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { restore: false, fails: { 'booking-2': down } },
        });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS stayed ended');
        assert.deepEqual(ends(account), [], 'an end not written is recorded');
        await assertNothingWritten(account, writes);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the ends cannot be recorded, nothing ends, nothing of the change is written, and the request fails with that error', async (t) => {
        const down = new Error('the notice store is down');
        const { change, account, writes } = await aTenant(t, { ends: { recordFails: down } });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertNothingWritten(account, writes);
    });

    test('where the bookings cannot be read, nothing ends, nothing of the change is written, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, { ends: { readFails: down } });

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        await assertNothingWritten(account, writes);
    });

    // @requirement SC-BUN-093 — A tenant's bookings, plan changes, conclusion and runs on a date wait for each other
    test('where the store fails, nothing of the change stands, though a change could not be taken back', async (t) => {
        const down = new Error('the booking store is down');
        const { change, account, writes } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
            writes: { takeBackFails: true },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(change('BUSINESS'), (error) => error === down);

        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS ended');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        await assertNothingWritten(account, writes);
    });

    test('on a subscription cancelled to the end of the term, DMS ends and is credited, and the contract ends with it', async (t) => {
        const { change, account } = await aTenant(t, {
            subscription: { canceledAt: utc('2026-11-05'), canceledEffectiveAt: DECEMBER },
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveUntil.getTime(), DECEMBER.getTime());
        assert.deepEqual(invoiceAt(account, contract, CHANGE), {
            charges: [
                ['planChange', 'plan', 25],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 17.5,
        });
    });

    test('in a trial, DMS ends, nothing is recorded, and no contract is written', async (t) => {
        const { change, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await change('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), []);
        assert.deepEqual(await account.contracts.list({ tenantId: 't1' }), []);
    });
});

/** DMS booked in another tab, from the moment the change is being decided. */
const dmsBookedMeanwhile = (account) => {
    account.book({
        bundleVersionId: ADD_ONS.dms.id,
        startedAt: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: DECEMBER,
        createdAt: new Date(),
    });
};

/** That nothing was charged on the account for a plan change. */
async function assertNothingCharged(account) {
    await account.charge(CHANGE);
    assert.deepEqual(
        account.ledger.rows.filter((row) => row.origin === 'planChange'),
        [],
        'a plan change was charged',
    );
}

// @requirement SC-BUN-093 — A tenant's bookings, plan changes, conclusion and runs on a date wait for each other
// A plan change is decided before the lock on the subscription and written
// under it, while the subscription and the add-ons running are as it read
// them; what another tab wrote in between is read there, and the change is
// refused as changed with nothing written. Here the other tab's write commits
// while the change is being decided; that the change waits for a booking that
// holds the lock and then reads it is
// `a-plan-change-and-a-booking-take-one-lock.test.js`'s to prove.
describe('a plan change and what the tenant writes meanwhile in another tab', () => {
    test('DMS booked while the change to BUSINESS was decided: refused as changed, nothing of the change written, DMS runs', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            addOns: [],
            meanwhile: dmsBookedMeanwhile,
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(writes.calls.changes, [], 'the change was written');
        assert.equal(account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(account), []);
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.equal(contract.lineItems[0].sourceKey, 'STANDARD', 'a contract was written');
        await assertNothingCharged(account);
    });

    test('decided again, the change ends DMS with it, records the end, and its contract names no DMS running', async (t) => {
        const { change, account } = await aTenant(t, {
            addOns: [],
            meanwhile: dmsBookedMeanwhile,
        });
        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));
        const dms = account.bookings[0];

        await change('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.notEqual(dms.canceledEffectiveAt, null, 'DMS runs on');
        assert.deepEqual(ends(account), [[dms.id, dms.canceledEffectiveAt.toISOString()]]);
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.deepEqual(
            contract.lineItems.filter((item) => item.kind === 'bundle'),
            [],
            'the contract names DMS running beside BUSINESS',
        );
    });

    test('scheduled: DMS booked while the downgrade was decided refuses it as changed, and nothing is scheduled', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            addOns: [],
            subscription: {
                plan: 'BUSINESS',
                planVersion: { id: 'pv-business', planId: 'BUSINESS' },
            },
            meanwhile: dmsBookedMeanwhile,
        });

        await assert.rejects(change('STANDARD'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(writes.calls.scheduled, [], 'the downgrade was scheduled');
        assert.equal(account.subscription.pendingPlan ?? null, null);
    });

    test('Archive moved onto its version with storage while the change was decided: refused, it runs on that version, nothing ends and nothing is recorded', async (t) => {
        const { change, account, writes } = await aTenant(t, {
            addOns: [LATER_VERSIONS.archive2],
            meanwhile: (moved) => {
                moved.bookings[0].bundleVersionId = LATER_VERSIONS.archive2Storage.id;
            },
        });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        const [archive] = account.bookings;
        assert.equal(archive.bundleVersionId, LATER_VERSIONS.archive2Storage.id);
        assert.deepEqual(cancellationOf(archive), [null, null], 'Archive ended');
        assert.deepEqual(ends(account), []);
        assert.deepEqual(writes.calls.changes, [], 'the change was written');
        assert.equal(account.subscription.plan, 'STANDARD');
    });

    test('Archive moved onto its version with storage once the lock read it, before its end: refused, it runs on that version, nothing ends and nothing is recorded', async (t) => {
        const { change, account, writes, transactions } = await aTenant(t, {
            addOns: [LATER_VERSIONS.archive2],
        });
        const [archive] = account.bookings;
        // A version switch takes no lock: it commits beside the change, after
        // the lock read Archive on version 2 and before its end reads it again.
        const changeNow = writes.changePlanImmediate;
        writes.changePlanImmediate = async (...args) => {
            await transactions.beside(async () => {
                archive.bundleVersionId = LATER_VERSIONS.archive2Storage.id;
            });
            return changeNow(...args);
        };

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(archive.bundleVersionId, LATER_VERSIONS.archive2Storage.id);
        assert.deepEqual(cancellationOf(archive), [null, null], 'Archive ended');
        assert.deepEqual(ends(account), []);
        assert.equal(account.subscription.plan, 'STANDARD');
    });

    test('a change made now is written on the transaction that holds the lock', async (t) => {
        const { change, writes } = await aTenant(t, { addOns: [] });

        await change('BUSINESS');

        assert.equal(writes.calls.changes.length, 1, 'premise: the change was written');
        assert.equal(writes.calls.onTransaction, 1, 'the change went on another connection');
    });

    test('a downgrade is scheduled on the transaction that holds the lock', async (t) => {
        const { change, writes } = await aTenant(t, {
            addOns: [],
            subscription: {
                plan: 'BUSINESS',
                planVersion: { id: 'pv-business', planId: 'BUSINESS' },
            },
        });

        await change('STANDARD');

        assert.equal(writes.calls.scheduled.length, 1, 'premise: the downgrade was scheduled');
        assert.equal(writes.calls.onTransaction, 1, 'the downgrade went on another connection');
    });

    test('a change the store does not claim is refused as changed: nothing ends, nothing is recorded, no contract is written, nothing is charged', async (t) => {
        const { change, account } = await aTenant(t, { writes: { changeUnclaimed: true } });

        await assert.rejects(change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.equal(account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(account), []);
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.equal(contract.lineItems[0].sourceKey, 'STANDARD', 'a contract was written');
        await assertNothingCharged(account);
        assert.deepEqual(credits(account), []);
    });
});

/** Each of onboarding's `warnings` by its code and values. */
const byCode = (warnings) => warnings.map(({ code, params }) => [code, params]);

/** Premium as onboarding's warnings name it. */
const PREMIUM_CHOSEN = {
    bundleVersionId: ADD_ONS.premium.id,
    bundleName: ADD_ONS.premium.label,
};

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('an activation ends the add-ons its plan includes', () => {
    test('outside a trial, DMS ends with the activation, its end is recorded and credited', async (t) => {
        const { onboard, account } = await aTenant(t);
        const dms = account.bookings[0];

        await onboard('BUSINESS');

        assert.equal(dms.canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        const contract = await account.contracts.findActiveByTenantId('t1', CHANGE);
        assert.equal(contract.effectiveFrom.getTime(), CHANGE.getTime());
        assert.ok(
            contract.lineItems.some((item) =>
                item.sourceKey.startsWith(`covered-add-on:${dms.id}`),
            ),
            'the contract does not name the end',
        );
        assert.deepEqual(credits(account), [[dms.id, -7.5]]);
    });

    test('in a trial, DMS ends with nothing recorded', async (t) => {
        const { onboard, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await onboard('BUSINESS');

        assert.equal(account.bookings[0].canceledEffectiveAt.getTime(), CHANGE.getTime());
        assert.deepEqual(ends(account), []);
    });

    // @requirement SC-BUN-093 — A tenant's bookings, plan changes, conclusion and runs on a date wait for each other
    test('where the store fails on the second add-on, nothing of the activation stands: no plan, no end, no record, no contract, and the request fails with that error', async (t) => {
        const down = new Error('the booking store is down');
        const { onboard, account } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { fails: { 'booking-2': down } },
        });
        const [dms, calendar] = account.bookings;

        await assert.rejects(onboard('BUSINESS'), (error) => error === down);

        assert.equal(account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS stayed ended');
        assert.deepEqual(cancellationOf(calendar), [null, null], 'Calendar ended');
        assert.deepEqual(ends(account), [], 'an end rolled back is recorded');
        const contract = await account.contracts.findActiveByTenantId('t1', new Date());
        assert.equal(
            contract.effectiveFrom.getTime(),
            NOVEMBER.getTime(),
            'a contract was written',
        );
        await account.charge(CHANGE);
        assert.deepEqual(credits(account), []);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where one of two add-ons moved as it is ended, the other ends and is recorded, and the one that moved runs on with no record', async (t) => {
        const { onboard, account } = await aTenant(t, {
            addOns: [ADD_ONS.dms, ADD_ONS.calendar],
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });
        const [dms, calendar] = account.bookings;

        const activated = await onboard('BUSINESS');

        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS ended');
        assert.equal(
            calendar.canceledEffectiveAt.getTime(),
            CHANGE.getTime(),
            'Calendar did not end',
        );
        assert.deepEqual(ends(account), [[calendar.id, CHANGE.toISOString()]]);
        assert.deepEqual(byCode(activated.warnings), [
            [
                'ONBOARDING_ADD_ON_RUNS_ON',
                { subscriptionBundleId: 'booking-1', bundleName: ADD_ONS.dms.label },
            ],
        ]);
        assert.deepEqual(credits(account), [[calendar.id, -5]]);
    });

    test('a booking another request cancelled first runs on, and the activation names it', async (t) => {
        const { onboard, account } = await aTenant(t, {
            store: { refused: { 'booking-1': subscriptionBundleAlreadyCancelled } },
        });

        const activated = await onboard('BUSINESS');

        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(byCode(activated.warnings), [
            [
                'ONBOARDING_ADD_ON_RUNS_ON',
                { subscriptionBundleId: 'booking-1', bundleName: ADD_ONS.dms.label },
            ],
        ]);
        assert.deepEqual(credits(account), []);
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('an add-on chosen in onboarding ends the add-ons booked before it that it holds whole', () => {
    test('outside a trial, DMS ends with Premium, its end is recorded and credited on the invoice of the activation', async (t) => {
        const { onboard, account } = await aTenant(t);
        const dms = account.bookings[0];

        const done = await onboard('STANDARD', 'MONTHLY', [ADD_ONS.premium.id]);

        const premium = account.bookings.find((one) => one.bundleVersionId === ADD_ONS.premium.id);
        assert.equal(premium.startedAt.getTime(), CHANGE.getTime());
        assert.deepEqual(cancellationOf(dms), [CHANGE, CHANGE], 'DMS did not end');
        assert.deepEqual(ends(account), [[dms.id, CHANGE.toISOString()]]);
        assert.equal(account.told[0].content.by.kind, 'booking');
        assert.deepEqual(done.warnings ?? [], []);
        assert.deepEqual(credits(account), [[dms.id, -7.5]]);
    });

    test('in a trial, DMS ends with nothing recorded', async (t) => {
        const { onboard, account } = await aTenant(t, {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });

        await onboard('STANDARD', 'MONTHLY', [ADD_ONS.premium.id]);

        assert.deepEqual(cancellationOf(account.bookings[0]), [CHANGE, CHANGE]);
        assert.deepEqual(ends(account), []);
    });

    test('where another request moves DMS onto another version once the lock read it, before its end, Premium is not booked, DMS runs on that version, and onboarding says so', async (t) => {
        const { onboard, account, store, transactions } = await aTenant(t);
        const [dms] = account.bookings;
        const add = store.add;
        // A version switch takes no lock: it commits beside the selection,
        // after the lock read DMS on its version and before its end reads it
        // again.
        store.add = async (...args) => {
            store.add = add;
            await transactions.beside(async () => {
                dms.bundleVersionId = 'bv-dms-2';
            });
            return add(...args);
        };

        const done = await onboard('STANDARD', 'MONTHLY', [ADD_ONS.premium.id]);

        assert.equal(done.bundlesAdded, 0);
        assert.equal(dms.bundleVersionId, 'bv-dms-2');
        assert.deepEqual(cancellationOf(dms), [null, null], 'DMS ended');
        assert.deepEqual(ends(account), []);
        assert.deepEqual(byCode(done.warnings), [
            ['ONBOARDING_ADD_ON_MOVED_MEANWHILE', PREMIUM_CHOSEN],
        ]);
    });

    test('where the store fails on DMS, nothing chosen is booked, DMS runs on, the plan stands, and onboarding says so', async (t) => {
        const down = new Error('the booking store is down');
        const { onboard, account, writes } = await aTenant(t, {
            store: { fails: { 'booking-1': down } },
        });

        const done = await onboard('STANDARD', 'MONTHLY', [ADD_ONS.premium.id]);

        assert.equal(done.bundlesAdded, 0);
        assert.ok(
            !account.bookings.some((one) => one.bundleVersionId === ADD_ONS.premium.id),
            'Premium was booked without DMS ending',
        );
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null]);
        assert.deepEqual(ends(account), []);
        assert.equal(writes.calls.changes.length, 1, 'the plan was not written');
        assert.deepEqual(writes.calls.takenBack, [], 'the plan was taken back');
        assert.deepEqual(byCode(done.warnings), [
            ['ONBOARDING_ADD_ON_NOT_WRITTEN', PREMIUM_CHOSEN],
        ]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a plan is named alike where a change ends an add-on and where a booking is refused', () => {
    test('after the change to BUSINESS, booking DMS is refused naming Business, as the change said (Example A)', async (t) => {
        const tenant = await aTenant(t);
        const said = (await tenant.preview('BUSINESS')).warnings.find(
            (warning) => warning.code === 'ADD_ON_ENDS_WITH_CHANGE',
        );
        await tenant.change('BUSINESS');
        const bookings = new SubscriptionBundlePreviewService(
            tenant.store,
            {
                findVersionById: async (id) => versionOf(id),
                findById: async () => ({ deletedAt: null }),
            },
            null,
            null,
            {},
            null,
            givenPlanCatalogSource(CATALOG),
        );

        const asked = await bookings.previewAdd(
            {
                subscriptionId: 'sub-1',
                currentPlanKey: 'BUSINESS',
                planFeatures: PLANS.BUSINESS.features,
                billingCycle: 'MONTHLY',
                status: 'ACTIVE',
                startedAt: NOVEMBER,
                currentPeriodStart: CHANGE,
                currentPeriodEnd: utc('2026-12-16'),
                parentEndsAt: null,
                planCalendar: { timeZone: 'UTC', anchorDay: 16 },
                plansAhead: [],
            },
            { bundleVersionId: ADD_ONS.dms.id },
            new Date(),
        );

        const refusal = asked.blockers.find((blocker) => blocker.code === 'BUNDLE_ALREADY_COVERED');
        assert.equal(said.params.coveredBy, 'Business');
        assert.equal(refusal?.params.coveredBy, said.params.coveredBy);
    });
});

/**
 * The invoice the run issues for the charge the change booked — the route
 * brings the account up to date as it changes the plan — as the journal
 * derived it.
 */
async function invoiceOfTheChange(account, { invoicing, subscriber }, planKey, priceNet) {
    const charged = account.ledger.rows.filter((row) => row.origin === 'planChange');
    assert.equal(charged.length, 1, 'the change booked one charge');
    const [change] = charged;
    const contract = await invoicing.aContract(subscriber, {
        lineItems: [invoicedLine('plan', planKey, priceNet)],
    });
    invoicing.charge(contract, 'plan', {
        origin: 'planChange',
        periodStart: change.periodStart,
        periodEnd: change.periodEnd,
        amountNet: change.amountNet,
        bookedAt: change.bookedAt,
        createdAt: change.bookedAt,
    });
    assert.deepEqual(await invoicing.run(new Date('2026-11-16T09:00:00.000Z')), {
        issued: 1,
        held: 0,
        failed: 0,
    });
    return invoicing.store.invoices[0];
}

describe('a plan change made now states the tax it is charged at', () => {
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('the gross it states is the gross of the invoice the change is charged on: 0.50 at 19 % is 0.60', async (t) => {
        const tenant = await anInvoicedSubscriber();
        const { preview, change, account } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('STANDARD_PLUS');
        await change('STANDARD_PLUS');
        const invoice = await invoiceOfTheChange(account, tenant, 'STANDARD_PLUS', 50);

        assert.deepEqual(quoted.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.deepEqual([quoted.dueNet, quoted.dueGross], [0.5, 0.6]);
        assert.deepEqual([invoice.totalNet, invoice.totalGross], [quoted.dueNet, quoted.dueGross]);
        assert.deepEqual(
            [invoice.taxTreatment.kind, invoice.taxTreatment.rate],
            [quoted.tax.kind, quoted.tax.rate],
        );
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('its rate is decided over the period the invoice covers, not a month from today', async (t) => {
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-01'));
        const { preview, change, account } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('BUSINESS');
        await change('BUSINESS');
        const invoice = await invoiceOfTheChange(account, tenant, 'BUSINESS', 99);

        assert.equal(quoted.tax.rate, 19);
        assert.deepEqual([quoted.dueNet, quoted.dueGross], [25, 29.75]);
        assert.deepEqual([invoice.totalNet, invoice.totalGross], [quoted.dueNet, quoted.dueGross]);
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('with an add-on credited it states the rate and no gross: the credit is on another invoice', async (t) => {
        const tenant = await anInvoicedSubscriber();
        const { preview } = await aTenant(t, { subscribers: tenant.invoicing.subscribers });

        const quoted = await preview('BUSINESS');

        assert.equal(quoted.addOnsEnding.length, 1);
        assert.deepEqual(quoted.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.equal(quoted.dueGross, null);
    });

    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('a credit on its own is an invoice of its own, negative, with its own rounding and nothing to collect: why a change with a credit states no gross', async () => {
        const tenant = await anInvoicedSubscriber();
        const contract = await tenant.invoicing.aContract(tenant.subscriber, {
            lineItems: [invoicedLine('bundle', 'DMS', 15)],
        });
        tenant.invoicing.charge(contract, 'bundle', {
            origin: 'credit',
            periodStart: utc('2026-11-16'),
            periodEnd: DECEMBER,
            amountNet: -4.01,
            bookedAt: utc('2026-11-16'),
            createdAt: utc('2026-11-16'),
        });

        assert.deepEqual(await tenant.invoicing.run(new Date('2026-11-16T09:00:00.000Z')), {
            issued: 1,
            held: 0,
            failed: 0,
        });
        const [invoice] = tenant.invoicing.store.invoices;

        // 4.01 at 19 % is 0.7619, rounded on this invoice alone.
        assert.deepEqual(
            [invoice.totalNet, invoice.totalTax, invoice.totalGross],
            [-4.01, -0.76, -4.77],
        );
        assert.equal(invoice.payment, null);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('a downgrade, which waits for the end of the term, states the rate of its first period and no gross', async (t) => {
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-01'));
        const { preview } = await aTenant(t, {
            addOns: [],
            subscription: { plan: 'BUSINESS' },
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('STANDARD');

        assert.equal(quoted.isImmediate, false);
        assert.deepEqual(quoted.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.equal(quoted.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('a subscriber the adapter cannot treat: the refusal the contract would meet is a blocker, before confirming', async (t) => {
        const tenant = await anInvoicedSubscriber(invoicingAdapter(), { country: 'FR' });
        const { preview } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(quoted.tax, {
            basis: 'undecided',
            missing: [],
            refusal: 'A consumer outside Germany is not supported.',
        });
        assert.deepEqual(quoted.blockers, [unsupportedTaxCase().getResponse()]);
        assert.equal(quoted.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('a subscriber whose invoice address has gaps: the refusal the contract would meet is a blocker, before confirming', async (t) => {
        const tenant = await anInvoicedSubscriber(invoicingAdapter(), { city: null });
        const { preview } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('BUSINESS');

        assert.deepEqual(quoted.tax, { basis: 'undecided', missing: ['city'], refusal: null });
        assert.deepEqual(quoted.blockers, [
            (await incompleteAddressRefusal(['city'])).getResponse(),
        ]);
        assert.equal(quoted.dueGross, null);
    });

    for (const [subscriber, details, refusal] of [
        ['the adapter cannot treat', { country: 'FR' }, async () => unsupportedTaxCase()],
        [
            'whose invoice address has gaps',
            { city: null },
            () => incompleteAddressRefusal(['city']),
        ],
    ]) {
        // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
        test(`for a subscriber ${subscriber}, the change itself is refused with the blocker the preview named, before anything is written`, async (t) => {
            const tenant = await anInvoicedSubscriber(invoicingAdapter(), details);
            const { change, writes } = await aTenant(t, {
                addOns: [],
                subscribers: tenant.invoicing.subscribers,
            });
            const expected = (await refusal()).getResponse();

            await assert.rejects(
                () => change('BUSINESS'),
                (error) => {
                    const body = error.getResponse();
                    assert.equal(body.code, 'PLAN_CHANGE_BLOCKED');
                    assert.deepEqual(body.blockers, [expected]);
                    return true;
                },
            );
            assert.deepEqual(writes.calls.changes, []);
        });

        // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
        test(`for a subscriber ${subscriber}, a plan chosen in onboarding is refused with the blocker the preview named, before anything is written`, async (t) => {
            const tenant = await anInvoicedSubscriber(invoicingAdapter(), details);
            const { onboard, writes, account } = await aTenant(t, {
                addOns: [],
                subscribers: tenant.invoicing.subscribers,
            });
            const expected = (await refusal()).getResponse();

            await assert.rejects(
                () => onboard('BUSINESS'),
                (error) => {
                    const body = error.getResponse();
                    assert.equal(body.code, 'PLAN_CHANGE_BLOCKED');
                    assert.deepEqual(body.blockers, [expected]);
                    return true;
                },
            );
            assert.deepEqual(writes.calls.changes, []);
            assert.equal(account.subscription.plan, 'STANDARD');
        });
    }

    for (const [subscriber, details] of [
        ['the adapter cannot treat', { country: 'FR' }],
        ['whose invoice address has gaps', { city: null }],
    ]) {
        // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
        test(`in a trial, a plan chosen in onboarding that does not go up is set for a subscriber ${subscriber}: the activation writes no contract`, async (t) => {
            const tenant = await anInvoicedSubscriber(invoicingAdapter(), details);
            const { onboard, account, checked } = await aTenant(t, {
                addOns: [],
                charged: false,
                subscription: { plan: 'BUSINESS', status: 'TRIAL', trialEndsAt: DECEMBER },
                subscribers: tenant.invoicing.subscribers,
            });

            await onboard('STANDARD');

            assert.equal(account.subscription.plan, 'STANDARD');
            assert.deepEqual(checked, [], 'a contract was asked for');
        });
    }

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('an activation onto a plan that does not go up is taxed over the window it opens today, not from the end of the term', async (t) => {
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-20'));
        const { preview, previewOfAnActivation } = await aTenant(t, {
            addOns: [],
            subscription: { plan: 'BUSINESS' },
            subscribers: tenant.invoicing.subscribers,
        });

        const scheduled = await preview('STANDARD');
        const activated = await previewOfAnActivation('STANDARD');

        assert.deepEqual(scheduled.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.deepEqual(activated.tax, { basis: 'decided', kind: 'standard', rate: 19 });
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    // @requirement SC-PRIC-122 — A gross amount due is quoted only where it is the total of its invoice
    test('an activation onto a plan that goes up is taxed over the window it opens today too, and quotes no gross of the difference', async (t) => {
        const tenant = await anInvoicedSubscriber(aRateCutAfter('2026-12-10'));
        const { preview, previewOfAnActivation } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        const changed = await preview('BUSINESS');
        const activated = await previewOfAnActivation('BUSINESS');

        assert.deepEqual(changed.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.equal(changed.dueGross, 29.75);
        assert.deepEqual(activated.tax, { basis: 'decided', kind: 'standard', rate: 16 });
        assert.equal(activated.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('in a trial, which ends in no contract, the refusal is stated and blocks nothing', async (t) => {
        const tenant = await anInvoicedSubscriber(invoicingAdapter(), { country: 'FR' });
        const { preview } = await aTenant(t, {
            addOns: [],
            charged: false,
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            subscribers: tenant.invoicing.subscribers,
        });

        const quoted = await preview('BUSINESS');

        assert.equal(quoted.isImmediate, true);
        assert.equal(quoted.tax.refusal, 'A consumer outside Germany is not supported.');
        assert.deepEqual(quoted.blockers, []);
        assert.equal(quoted.dueGross, null);
    });

    // @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
    test('an adapter that fails, rather than refuses, fails the preview: it never says net alone', async (t) => {
        const failing = {
            ...invoicingAdapter(),
            decide() {
                throw new Error('rate table unreadable');
            },
        };
        const tenant = await anInvoicedSubscriber(failing);
        const { preview } = await aTenant(t, {
            addOns: [],
            subscribers: tenant.invoicing.subscribers,
        });

        await assert.rejects(() => preview('STANDARD_PLUS'), /rate table unreadable/);
    });

    // @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
    test('without a subscriber service it states neither', async (t) => {
        const { preview } = await aTenant(t, { addOns: [] });

        const quoted = await preview('STANDARD_PLUS');

        assert.equal('tax' in quoted, false);
        assert.equal('dueGross' in quoted, false);
    });
});
