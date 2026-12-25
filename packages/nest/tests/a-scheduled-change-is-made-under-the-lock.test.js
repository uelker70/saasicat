// The run that makes a scheduled change on its date writes it under the lock
// an add-on booking takes on the tenant's subscription, one tenant at a time.
// It decides the change before the lock, from the add-ons running then, and
// writes the plan and the ends of the add-ons it includes on the lock's
// transaction, while the subscription, its add-ons and its contracts are as
// the decision read them; where they moved in between, it decides again
// against what they are now. Nobody was shown the change at that moment, so
// nobody is refused: where they moved before every attempt, the change stays
// due and the next run makes it. An add-on booked while the run decides does
// not run on beside a plan that includes it, and one moved onto another
// version is ended only where the plan includes that version too.
//
// The tenant is on STANDARD at 49 a month from 1 November 2026, with a change
// to Business, which holds DMS and the calendar, scheduled for 1 December and
// made by the run that morning (`helpers/a-tenant-changing-its-plan.js`); the
// lock is the test's own (`helpers/row-locks.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';

import { BOOKING_ATTEMPTS, BookingLock } from '../dist/billing/index.js';
import { utc } from './helpers/charge-journal.js';
import { ON_THE_DAY, DECEMBER, PLANS, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { ADD_ONS, LATER_VERSIONS, cancellationOf, ends } from './helpers/covered-add-ons.js';
import { assertWaited, race, rowLocks, rowsUnder, runnerOf } from './helpers/row-locks.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';

/** The contract in force once the run made the change. */
const contractInForce = (account) => account.contracts.findActiveByTenantId('t1', new Date());

/** Whether `contract` names the end of `booking` at `at`, which credits it. */
const namesTheEnd = (contract, booking, at) =>
    contract.lineItems.some(
        (item) => item.sourceKey === `covered-add-on:${booking.id}:${at.toISOString()}`,
    );

/** Whether `contract` still bills an add-on of `version`. */
const bills = (contract, version) =>
    contract.lineItems.some(
        (item) => item.kind === 'bundle' && item.sourceVersionId === version.id,
    );

/** The booking of `version`, or of the add-on it is a version of. */
const bookingOf = (account, version) =>
    account.bookings.find((one) => one.bundleVersionId === version.id);

/** Books `version` from now, as a booking committed in another tab writes it. */
const bookNow = (account, version) =>
    account.book({
        bundleVersionId: version.id,
        startedAt: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: utc('2027-01-01'),
        createdAt: new Date(),
    });

/** What an audit entry of a change not made says. */
const failureOf = (entry) => [entry.action, entry.changes.reason];

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('the run decides a scheduled change and writes it under the lock', () => {
    test('DMS ends with the change on its day, the contract names it, and the tenant’s entitlements are dropped once it is written', async (t) => {
        const tenant = await aTenant(t);
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const dms = bookingOf(tenant.account, ADD_ONS.dms);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(dms), [DECEMBER, DECEMBER]);
        assert.deepEqual(ends(tenant.account), [[dms.id, DECEMBER.toISOString()]]);
        const contract = await contractInForce(tenant.account);
        assert.ok(namesTheEnd(contract, dms, DECEMBER), 'the contract does not name the end');
        assert.ok(!bills(contract, ADD_ONS.dms), 'the contract still bills DMS');
        assert.equal(tenant.decisionsOfTheRun(), 1);
        assert.deepEqual(tenant.invalidatedByTheRun, [['t1', 'BUSINESS']]);
    });

    test('an add-on booked while the run decides is read under the lock: the run decides again, and ends it with the change', async (t) => {
        const tenant = await aTenant(t, {
            addOns: [],
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) bookNow(account, ADD_ONS.dms);
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const dms = bookingOf(tenant.account, ADD_ONS.dms);
        // Again for the booking. It started after the change's date, so what is
        // charged before that date says nothing of it.
        assert.equal(tenant.decisionsOfTheRun(), 2);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(dms), [dms.startedAt, dms.startedAt], 'DMS runs on');
        assert.deepEqual(ends(tenant.account), [[dms.id, dms.startedAt.toISOString()]]);
        // Ended when it began, it was never charged: nothing is left to credit.
        assert.ok(
            !bills(await contractInForce(tenant.account), ADD_ONS.dms),
            'the contract bills DMS beside Business',
        );
    });

    test('an add-on moved meanwhile onto a version the plan holds whole ends on that version', async (t) => {
        const tenant = await aTenant(t, {
            addOns: [ADD_ONS.archive],
            whileTheRunDecides: (account, decision) => {
                if (decision === 1)
                    account.bookings[0].bundleVersionId = LATER_VERSIONS.archive2.id;
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const archive = tenant.account.bookings[0];
        assert.equal(tenant.decisionsOfTheRun(), 2);
        assert.deepEqual(cancellationOf(archive), [DECEMBER, DECEMBER]);
        assert.equal(
            tenant.account.told.at(-1).content.bundleVersionId,
            LATER_VERSIONS.archive2.id,
        );
    });

    test('an add-on moved meanwhile onto a version the plan does not hold whole runs on', async (t) => {
        const tenant = await aTenant(t, {
            addOns: [LATER_VERSIONS.archive2],
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) account.bookings[0].bundleVersionId = ADD_ONS.archive.id;
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        const archive = tenant.account.bookings[0];
        assert.equal(tenant.decisionsOfTheRun(), 2);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(archive.bundleVersionId, ADD_ONS.archive.id);
        assert.deepEqual(
            cancellationOf(archive),
            [null, null],
            'Archive ended on a version nobody read',
        );
        assert.deepEqual(ends(tenant.account), []);
    });

    test('a contract written while the run decides is read under the lock: the run decides again, and the contract of the change begins after it', async (t) => {
        const written = new Date('2026-12-01T02:00:00.000Z');
        const tenant = await aTenant(t, {
            whileTheRunDecides: async (account, decision) => {
                if (decision !== 1) return;
                const { lineItems } = await contractInForce(account);
                await account.supersede(written);
                await account.contract({ effectiveFrom: written, lineItems });
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.decisionsOfTheRun(), 2);
        const contract = await contractInForce(tenant.account);
        assert.equal(contract.effectiveFrom.getTime(), ON_THE_DAY.getTime());
        // The add-on ends with the change, on the date it was scheduled for.
        assert.ok(namesTheEnd(contract, bookingOf(tenant.account, ADD_ONS.dms), DECEMBER));
    });
});

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a scheduled change the run cannot write stays due, with nothing of it written', () => {
    test('where the add-ons move before every attempt, the change stays due, recorded as moved, and the next run makes it', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunDecides: (account, decision) => {
                if (decision <= BOOKING_ATTEMPTS) bookNow(account, ADD_ONS.calendar);
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.decisionsOfTheRun(), BOOKING_ATTEMPTS);
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(tenant.writes.calls.changes, [], 'the change was written');
        assert.ok(
            tenant.account.bookings.every((one) => one.canceledAt === null),
            'an add-on ended',
        );
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(failureOf(tenant.audited.at(-1)), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'subscription-moved',
        ]);

        assert.deepEqual(await tenant.run(new Date('2026-12-01T04:35:00.000Z')), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.ok(
            tenant.account.bookings.every((one) => one.canceledAt !== null),
            'an add-on runs on',
        );
    });

    test('where a store fails while the add-ons end, the plan goes back with them, the change stays due, and the failure is recorded', async (t) => {
        const tenant = await aTenant(t, {
            store: { fails: { 'booking-1': new Error('connection reset') } },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(cancellationOf(bookingOf(tenant.account, ADD_ONS.dms)), [null, null]);
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(failureOf(tenant.audited.at(-1)), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'add-ons-not-ended',
        ]);
    });

    // @requirement SC-BUN-090 — A run ends an add-on on a date only on the version and the switch it decided for
    test('where an add-on is moved under the lock by a write that takes none, nothing is written, and the next run decides it afresh', async (t) => {
        let moves = 1;
        const tenant = await aTenant(t, {
            addOns: [LATER_VERSIONS.archive2],
            whileTheRunWrites: (account, beside) => {
                if (moves-- !== 1) return undefined;
                return beside(async () => {
                    account.bookings[0].bundleVersionId = ADD_ONS.archive.id;
                });
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        const archive = tenant.account.bookings[0];
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.equal(archive.bundleVersionId, ADD_ONS.archive.id);
        assert.deepEqual(
            cancellationOf(archive),
            [null, null],
            'Archive ended on a version nobody read',
        );
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(tenant.audited, [], 'an add-on that moved is no failure to record');

        assert.deepEqual(await tenant.run(new Date('2026-12-01T04:35:00.000Z')), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(cancellationOf(archive), [null, null]);
    });

    test('where the write claims nothing, nothing is written and nothing is recorded', async (t) => {
        const tenant = await aTenant(t, { writes: { changeUnclaimed: true } });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(bookingOf(tenant.account, ADD_ONS.dms)), [null, null]);
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(tenant.audited, []);
    });

    test('where the contract cannot be written, the change and the end of DMS roll back with it, and it stays due', async (t) => {
        const tenant = await aTenant(t, { freeze: { fails: 1 } });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.deepEqual(cancellationOf(bookingOf(tenant.account, ADD_ONS.dms)), [null, null]);
        assert.deepEqual(ends(tenant.account), []);
        assert.deepEqual(failureOf(tenant.audited.at(-1)), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'contract-not-written',
        ]);
    });

    test('where a port the decision reads fails, the run logs it, the change stays due, and the entry blames no add-on', async (t) => {
        const logged = t.mock.method(Logger.prototype, 'error', () => {});
        const tenant = await aTenant(t, {
            asTheRunReadsIt: () => {
                throw new Error('the usage store is down');
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        assert.deepEqual(failureOf(tenant.audited.pop()), [
            'SCHEDULED_PLAN_CHANGE_FAILED',
            'failed',
        ]);
        nothingWritten(tenant);
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.match(String(logged.mock.calls.at(-1).arguments[0]), /the usage store is down/);
    });
});

/** Schedules `plan` in `cycle` for 1 December instead, as the subscriber does in another tab. */
const scheduleAnew = (account, plan, cycle = 'MONTHLY', version = null) =>
    Object.assign(account.subscription, {
        pendingPlan: plan,
        pendingBillingCycle: cycle,
        pendingEffectiveAt: DECEMBER,
        pendingChangeVersionId: version,
    });

/** Withdraws the scheduled change, as the subscriber does in another tab. */
const withdraw = (account) =>
    Object.assign(account.subscription, {
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        pendingChangeVersionId: null,
    });

/** Asserts that the run wrote nothing and recorded no failure, the tenant still on Standard. */
const nothingWritten = (tenant) => {
    assert.equal(tenant.account.subscription.plan, 'STANDARD');
    assert.deepEqual(tenant.writes.calls.changes, [], 'the change found was written');
    assert.deepEqual(cancellationOf(tenant.account.bookings[0]), [null, null], 'DMS ended');
    assert.deepEqual(tenant.audited, [], 'a failure was recorded');
};

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a change the subscriber schedules anew while the run makes it', () => {
    const LATER = new Date('2026-12-01T04:35:00.000Z');

    test('scheduled for another plan once the run found it is not made as found; the next run makes the one scheduled now', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunQueries: (account) => scheduleAnew(account, 'STANDARD_PLUS'),
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD_PLUS');

        assert.deepEqual(await tenant.run(LATER), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD_PLUS');
    });

    test('a change left as no longer scheduled as found is said in the log, with what was found and what is scheduled now', async (t) => {
        const logged = t.mock.method(Logger.prototype, 'log', () => {});
        const tenant = await aTenant(t, {
            whileTheRunQueries: (account) => scheduleAnew(account, 'STANDARD_PLUS'),
        });
        tenant.schedule('BUSINESS');

        await tenant.run();

        assert.deepEqual(
            logged.mock.calls.map((call) => String(call.arguments[0])),
            [
                'The scheduled change of tenant t1 is no longer scheduled as the run found it ' +
                    '(plan: found BUSINESS, now STANDARD_PLUS): left for the next run, which ' +
                    'reads it as it is scheduled then.',
            ],
        );
    });

    test('scheduled in another rhythm once the run found it is not made in the rhythm found', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunQueries: (account) => scheduleAnew(account, 'BUSINESS', 'YEARLY'),
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);

        assert.deepEqual(await tenant.run(LATER), { applied: 1 });

        assert.equal(tenant.account.subscription.billingCycle, 'YEARLY');
    });

    test('withdrawn once the run found it is not made, and the next run finds nothing due', async (t) => {
        const tenant = await aTenant(t, { whileTheRunQueries: withdraw });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.account.subscription.pendingPlan, null);
        assert.deepEqual(await tenant.run(LATER), { applied: 0 });
    });

    test('scheduled for another plan while the run decides is read under the lock, and is not made as found', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) scheduleAnew(account, 'STANDARD_PLUS');
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.decisionsOfTheRun(), 1, 'the change found was decided again');
        assert.equal(tenant.account.subscription.pendingPlan, 'STANDARD_PLUS');

        assert.deepEqual(await tenant.run(LATER), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'STANDARD_PLUS');
    });

    test('scheduled in another rhythm while the run decides is read under the lock, and is not made in the rhythm found; the next run makes it', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) scheduleAnew(account, 'BUSINESS', 'YEARLY');
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.decisionsOfTheRun(), 1, 'the change found was decided again');
        assert.equal(tenant.account.subscription.pendingBillingCycle, 'YEARLY');

        assert.deepEqual(await tenant.run(LATER), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(tenant.account.subscription.billingCycle, 'YEARLY');
    });

    test('scheduled onto another version of the plan while the run decides is read under the lock, and is not made on the version found; the next run makes it', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) scheduleAnew(account, 'BUSINESS', 'MONTHLY', 'pv-business-2');
            },
            planVersions: {
                findVersionById: async (id) =>
                    id === 'pv-business-2' ? boundPlanVersion(PLANS.BUSINESS, id) : null,
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.decisionsOfTheRun(), 1, 'the change found was decided again');
        assert.equal(tenant.account.subscription.pendingChangeVersionId, 'pv-business-2');

        assert.deepEqual(await tenant.run(LATER), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(
            tenant.writes.calls.changes.map((change) => change.quotedPlanVersionId),
            ['pv-business-2'],
        );
    });

    test('withdrawn while the run decides is read under the lock, and is not made', async (t) => {
        const tenant = await aTenant(t, {
            whileTheRunDecides: (account, decision) => {
                if (decision === 1) withdraw(account);
            },
        });
        tenant.schedule('BUSINESS');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
        assert.equal(tenant.account.subscription.pendingPlan, null);
    });
});

// @requirement SC-CHG-033 — A scheduled change is made where the usage adapter does not answer its version
describe('a usage adapter that does not answer the version of a scheduled change', () => {
    const withoutTheVersion = ({ pendingChangeVersionId: _left, ...answered }) => answered;
    const planVersions = {
        findVersionById: async (id) =>
            id.startsWith('pv-business-') ? boundPlanVersion(PLANS.BUSINESS, id) : null,
    };
    const versionsWritten = (tenant) =>
        tenant.writes.calls.changes.map((change) => change.quotedPlanVersionId);

    test('a change that names a version is made, on the version the run found', async (t) => {
        const tenant = await aTenant(t, { asTheRunReadsIt: withoutTheVersion, planVersions });
        scheduleAnew(tenant.account, 'BUSINESS', 'MONTHLY', 'pv-business-2');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(versionsWritten(tenant), ['pv-business-2']);
        assert.deepEqual(tenant.audited, []);
    });

    test('scheduled for another plan once the run found it is still not made as found', async (t) => {
        const tenant = await aTenant(t, {
            asTheRunReadsIt: withoutTheVersion,
            planVersions,
            whileTheRunQueries: (account) => scheduleAnew(account, 'STANDARD_PLUS'),
        });
        scheduleAnew(tenant.account, 'BUSINESS', 'MONTHLY', 'pv-business-2');

        assert.deepEqual(await tenant.run(), { applied: 0 });

        nothingWritten(tenant);
    });

    test('scheduled onto another version alone once the run found it is made on the version found', async (t) => {
        const tenant = await aTenant(t, {
            asTheRunReadsIt: withoutTheVersion,
            planVersions,
            whileTheRunQueries: (account) =>
                scheduleAnew(account, 'BUSINESS', 'MONTHLY', 'pv-business-3'),
        });
        scheduleAnew(tenant.account, 'BUSINESS', 'MONTHLY', 'pv-business-2');

        assert.deepEqual(await tenant.run(), { applied: 1 });

        assert.deepEqual(versionsWritten(tenant), ['pv-business-2']);
    });
});

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('the run and a booking for one tenant, one after the other', () => {
    test('a run that asks while a booking holds the lock reads the add-on booked, and ends it with the change', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, { addOns: [], locks, now: ON_THE_DAY });
        tenant.schedule('BUSINESS');

        const [booked, ran] = await race(
            locks,
            { who: 'booking', run: () => tenant.book(ADD_ONS.dms) },
            { who: 'run', run: () => tenant.run() },
        );

        assertWaited(locks, 'run', 'booking');
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.deepEqual(ran.value, { applied: 1 });
        const dms = bookingOf(tenant.account, ADD_ONS.dms);
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.notEqual(dms.canceledAt, null, 'DMS runs on beside Business');
        assert.equal(ends(tenant.account).length, 1);
    });

    test('a booking that asks while the run holds the lock reads the plan it wrote, and is refused where that plan holds the add-on', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, { addOns: [], locks, now: ON_THE_DAY });
        tenant.schedule('BUSINESS');

        const [ran, booked] = await race(
            locks,
            { who: 'run', run: () => tenant.run() },
            { who: 'booking', run: () => tenant.book(ADD_ONS.dms) },
        );

        assertWaited(locks, 'booking', 'run');
        assert.deepEqual(ran.value, { applied: 1 });
        assert.equal(booked.status, 'rejected', 'DMS was booked beside the plan that holds it');
        assert.equal(booked.reason.getResponse().code, 'BUNDLE_ALREADY_COVERED');
        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.deepEqual(tenant.account.bookings, []);
    });
});

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('the run takes one tenant’s lock at a time', () => {
    test('each tenant’s change is its own transaction, and one that fails leaves the next made', async () => {
        const locks = rowLocks();
        const rows = {
            t1: { id: 'sub-1', status: 'ACTIVE' },
            t2: { id: 'sub-2', status: 'ACTIVE' },
        };
        const written = [];
        const run = scheduledChangeRun({
            query: {
                findDuePendingPlanChanges: async () =>
                    ['t1', 't2'].map((tenantId) => ({
                        tenantId,
                        pendingPlan: 'BUSINESS',
                        pendingBillingCycle: 'MONTHLY',
                        pendingEffectiveAt: DECEMBER,
                        canceledAt: null,
                    })),
            },
            writes: {
                async changePlanImmediate(tenantId, input, tx) {
                    if (tenantId === 't1') throw new Error('connection reset');
                    written.push([tenantId, tx.who]);
                    return { plan: input.planId, billingCycle: input.cycle, claimed: true };
                },
            },
            entitlements: { invalidateTenant() {} },
            lock: new BookingLock(
                runnerOf(locks, 'run'),
                rowsUnder(locks, async (tenantId) => ({ ...rows[tenantId] })),
                { listActiveBySubscription: async () => [] },
                { invalidateTenant() {} },
            ),
        });
        run.logger = { log() {}, error() {} };

        assert.deepEqual(await run.materializeDuePlanChanges(ON_THE_DAY), { applied: 1 });

        assert.deepEqual(written, [['t2', 'run']]);
        assert.deepEqual(locks.events, [
            ['asks', 'run', 't1'],
            ['holds', 'run', 't1'],
            ['lets go', 'run', 't1'],
            ['asks', 'run', 't2'],
            ['holds', 'run', 't2'],
            ['lets go', 'run', 't2'],
        ]);
    });
});
