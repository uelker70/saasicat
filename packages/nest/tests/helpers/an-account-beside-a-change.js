// The account brought up to date beside a change that writes its contract at
// the same moment, and beside another run that finds the same contract missing:
// one contract is written for what runs, and the month costs what it costs
// without the run (`SC-PRIC-157`). That the run waits for the lock another
// session holds, and that nobody waits for themselves, only a database shows,
// so these run over both shipped adapters against PostgreSQL in theirs, on the
// tenants of `a-plan-change-beside-another.js` and `an-early-switch-beside-another.js`.

import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';

import { SubscriberChargeService, VersionSwitchService } from '../../dist/billing/index.js';
import {
    CHANGED_MEANWHILE,
    aPaidMonth,
    assertAccountHolds,
    codeOf,
    monthOf,
} from './a-plan-change-beside-another.js';
import {
    TENANT,
    bookingOf,
    contractsOf,
    day,
    inserted,
    planOnSale,
    secondWaitsForFirst,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { aTenantTold } from './an-early-switch-beside-another.js';
import { followed, untilStopped, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const STANDARD_AT_47 = { ...STANDARD, id: 'pv-standard-47', version: 2, monthlyNet: '47.00' };
const CHANGED_ON = '2026-12-01';
const PAID_UNTIL = '2026-12-16';
const PAID = [monthOf('plan', STANDARD), monthOf('bundle', CALENDAR)];
/** DMS at 15 a month, for the half of it that is left on 1 December. */
const HALF_OF_DMS = ['bundle', 7.5, CHANGED_ON, PAID_UNTIL];

const errorsLogged = (t) => t.mock.method(Logger.prototype, 'error', () => {}).mock;

/** What the contracts bill, each as `[status, versions]`, the earliest first. */
async function billedBy(world) {
    const contracts = await contractsOf(world);
    return contracts
        .toSorted((one, other) => one.from.localeCompare(other.from))
        .map(({ status, names }) => [
            status,
            names.map(([versionId]) => versionId).filter((id) => id !== null),
        ]);
}

const secondsAfterTheBooking = (t, seconds) =>
    t.mock.timers.setTime(utc(CHANGED_ON).getTime() + seconds * 1_000);

const versions = (...sold) => sold.map(({ id }) => id).sort();
const CONCLUDED = ['superseded', versions(STANDARD, CALENDAR)];

/** DMS booked on 1 December in the rows alone, as a booking is whose contract the database refused. */
async function dmsWithoutItsContract(t, installation) {
    const world = await aPaidMonth(t, installation);
    const [{ id: subscriptionId }] = await world.rows('subscriptions', TENANT);
    await inserted(world.pool, 'subscription_bundles', {
        id: bookingOf(DMS),
        subscriptionId,
        bundleVersionId: DMS.id,
        startedAt: utc(CHANGED_ON),
        currentPeriodStart: utc(CHANGED_ON),
        currentPeriodEnd: utc(PAID_UNTIL),
        billingCycle: 'MONTHLY',
        createdAt: utc(CHANGED_ON),
        updatedAt: utc(CHANGED_ON),
    });
    return world;
}

/** Two runs that find the same contract missing: the second waits, and writes none beside it. */
export async function assertTwoRunsWriteOneContract(t, installation) {
    const errors = errorsLogged(t);
    const world = await dmsWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.charge,
        world.charge,
    );

    const written = [...(await valueOf(earlier)), ...(await valueOf(later))];
    assert.equal(written.length, 1);
    assert.deepEqual(await billedBy(world), [
        CONCLUDED,
        ['active', versions(STANDARD, CALENDAR, DMS)],
    ]);
    assert.equal(errors.callCount(), 0);
    await assertAccountHolds(world, [...PAID, HALF_OF_DMS]);
}

/**
 * The run first, its contract half written: a change into the year waits, is
 * refused as changed once, and made again takes the place of that contract.
 */
export async function assertAChangeWaitsForTheRunsContract(t, installation) {
    const errors = errorsLogged(t);
    const world = await dmsWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.charge,
        () => world.change('YEARLY'),
    );

    await valueOf(earlier);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    secondsAfterTheBooking(t, 2);
    assert.equal((await world.change('YEARLY')).immediate, true);
    const contracts = await world.rows('subscription_contracts', TENANT);
    assert.deepEqual(contracts.map(({ status }) => status).sort(), [
        'active',
        'superseded',
        'superseded',
    ]);
    assert.equal(errors.callCount(), 0);
}

/** A change that finds the contract missing itself: refused once, for it was written first, and nobody waits. */
export async function assertAChangeWritesWhatIsMissingFirst(t, installation) {
    const world = await dmsWithoutItsContract(t, installation);
    secondsAfterTheBooking(t, 1);

    assert.deepEqual(await codeOf(followed(world.change('YEARLY'))), CHANGED_MEANWHILE);

    assert.deepEqual(await billedBy(world), [
        CONCLUDED,
        ['active', versions(STANDARD, CALENDAR, DMS)],
    ]);
    secondsAfterTheBooking(t, 2);
    assert.equal((await world.change('YEARLY')).immediate, true);
}

/** The ways onto another version of the plan, and what the tenant is bound to by each. */
const TAKEN = {
    'a newer version of the plan taken': {
        binds: STANDARD_AT_47,
        async tenant(t, installation) {
            const world = await aPaidMonth(t, installation);
            await planOnSale(world.pool, STANDARD_AT_47, utc('2026-11-20'));
            const switches = world.provided(VersionSwitchService);
            return { ...world, take: () => switches.take(TENANT, STANDARD_AT_47.id, new Date()) };
        },
    },
    'the early switch to the replacement of a retired version': {
        binds: BUSINESS,
        mark: 'retirement-1',
        async tenant(t, installation) {
            const world = await aTenantTold(t, installation, [CALENDAR]);
            return { ...world, take: world.switchesEarly };
        },
    },
};
export const TAKEN_BESIDE_A_RUN = Object.keys(TAKEN);

/** The first question for every contract of the tenant from now on, stopped until it is let go. */
function stoppedAtTheContracts(t, { persistence }) {
    const contracts = persistence.entitlement.subscriptionContractRepository;
    const list = contracts.list.bind(contracts);
    const reached = Promise.withResolvers();
    const released = Promise.withResolvers();
    let isStopped = false;
    const listing = t.mock.method(contracts, 'list', async (...args) => {
        // The account asks for every contract, the lock for those running.
        if (!isStopped && !args[0].runningFrom) {
            isStopped = true;
            reached.resolve();
            await released.promise;
        }
        return list(...args);
    });
    return {
        reached: reached.promise,
        goOn: released.resolve,
        restore: () => listing.mock.restore(),
    };
}

/**
 * A run that has read the subscription when the version is `way`, and reads the
 * contracts once that is committed; its time is `later` milliseconds after it.
 * No contract is written over the one of the change, and the month stays paid.
 */
export async function assertARunLeavesTheContractOfTheChange(t, installation, way, later) {
    const errors = errorsLogged(t);
    const { binds, mark = null, tenant } = TAKEN[way];
    const world = await tenant(t, installation);
    const charges = world.provided(SubscriberChargeService);
    const stopped = stoppedAtTheContracts(t, installation);

    const run = followed(
        charges.recordDueCharges(TENANT, new Date(utc(CHANGED_ON).getTime() + later)),
    );
    try {
        await untilStopped(stopped, run);
        await world.take();
    } finally {
        stopped.goOn();
        await run.outcome;
        stopped.restore();
    }

    assert.deepEqual(await valueOf(run), []);
    assert.deepEqual(await billedBy(world), [CONCLUDED, ['active', versions(binds, CALENDAR)]]);
    const contracts = await world.rows('subscription_contracts', TENANT);
    const { id, effectiveFrom } = contracts.find(({ status }) => status === 'active');
    assert.equal(day(effectiveFrom), CHANGED_ON);
    const lines = await world.rows('contract_line_items', TENANT);
    const plan = lines.find((line) => line.contractId === id && line.kind === 'plan');
    assert.equal(plan.metadata?.retirementId ?? null, mark);
    assert.equal(errors.callCount(), 0);
    await assertAccountHolds(world, PAID);
}
