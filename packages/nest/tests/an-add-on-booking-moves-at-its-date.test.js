// A booking an add-on retirement reached continues on the replacement at its
// date: the run that moves it, what it writes, what it leaves alone, and what
// it does when the contract cannot be written. The lock each move is written
// under is the platform's own, on a transaction that takes back what it wrote.

import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger, UnprocessableEntityException } from '@nestjs/common';
import { SUBSCRIBER_ERROR_CODES } from '@saasicat/core';

import { BundleRetirementMoveService } from '../dist/billing/index.js';
import { BundlesService } from '../dist/catalog/index.js';
import { FakeBundleRepository } from '../dist/testing/index.js';
import {
    ACTOR,
    NOW,
    REPLACEMENT,
    RETIRED,
    addOnVersion,
    bookingOf,
    rejection,
    retiring,
    subscriptionOf,
} from './helpers/add-on-retirement-fixtures.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import { incompleteAddressRefusal, unsupportedTaxCase } from './helpers/tax-adapter.js';
import { sendingPort } from './helpers/version-notices.js';
import { auditLogFailing } from './helpers/audit-log.js';

/** Both bookings, monthly to 1 November and told at `NOW`, move on 1 February 2027. */
const THE_DATE = new Date('2027-02-01T00:00:00.000Z');
const AT_THE_DATE = new Date('2027-02-01T00:15:00.000Z');

// The time a run counts on from the moment it began at stands still.
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: AT_THE_DATE.getTime() }));
afterEach(() => mock.timers.reset());

/** An announcement of v1 onto v2 that reached t1 and t2. */
async function announced(options = {}) {
    const world = retiring(options);
    await world.service.announce(RETIRED.id, REPLACEMENT.id, ['sb-t1', 'sb-t2'], ACTOR, NOW);
    return world;
}

/** Runs work on the rows of `world`, as they were again where it throws. */
const transactionsOver = ({ bookingRepository: { rows } }, beforeTheLock) => ({
    async run(work) {
        await beforeTheLock?.();
        const before = [...rows];
        try {
            return await work({});
        } catch (error) {
            rows.splice(0, rows.length, ...before);
            throw error;
        }
    },
});

const noSubscriber = () =>
    new UnprocessableEntityException({ code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_REQUIRED });

/**
 * The run over `world`, with what it asks of the freeze and writes, invalidates
 * and audits recorded. `noParty` names tenants whose party is missing;
 * `inForceAt` answers whether a contract is in force, one is unless named;
 * `contractsFail` makes every contract fail as it is written; `beforeTheLock`
 * runs each time a move is decided and about to be written; the first
 * `auditFailures` writes to the audit log fail.
 */
function mover(
    world,
    {
        noParty = [],
        untreated = [],
        incomplete = null,
        contractsFail = false,
        beforeTheLock = null,
        inForceAt,
        charges = null,
        auditFailures = 0,
    } = {},
) {
    const invalidated = [];
    const audited = [];
    const { port, calls } = freezeOfAChange({
        inForceAt,
        async check(tenantId, ...asked) {
            const intended = asked.at(-1);
            if (noParty.includes(tenantId)) throw noSubscriber();
            // As a tax adapter that treats this subscriber for no contract.
            if (untreated.includes(tenantId) && intended) throw unsupportedTaxCase();
            // As a subscriber whose invoice address has gaps, where an adapter decides.
            if (incomplete?.tenants.includes(tenantId) && intended) throw incomplete.refusal;
        },
        async write() {
            if (contractsFail) throw new Error('the contract store is down');
        },
    });
    const entitlements = { invalidateTenant: (tenantId) => invalidated.push(tenantId) };
    const service = new BundleRetirementMoveService(
        world.bookingRepository,
        world.usage,
        world.notices,
        entitlements,
        null,
        port,
        charges,
        auditLogFailing(audited, auditFailures),
        null,
        null,
        null,
        null,
        null,
        bookingLockOver({
            subscriptionUsage: world.usage,
            bookings: world.bookingRepository,
            transactions: transactionsOver(world, beforeTheLock),
            entitlements,
        }),
    );
    return { service, written: calls.written, calls, invalidated, audited };
}

/** Changes the booking `id` of `world`, once, as another request does. */
function changingOnce(world, id, change) {
    let changed = false;
    return () => {
        if (changed) return;
        changed = true;
        const { rows } = world.bookingRepository;
        const at = rows.findIndex((row) => row.id === id);
        rows[at] = { ...rows[at], ...change };
    };
}

/** The failed moves the audit log records, as booking and reason. */
const failuresIn = (audited) =>
    audited
        .filter((entry) => entry.action === 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED')
        .map((entry) => [entry.entityId, entry.changes.reason]);

const versionOf = (world, id) =>
    world.bookingRepository.rows.find((row) => row.id === id)?.bundleVersionId;

/** A month past the date: what a run that missed it meets. */
const A_MONTH_LATE = new Date('2027-03-01T00:00:00.000Z');

/** The booking `id` ending a month after its date, cancelled before a run came. */
function endsAMonthLate(world, id = 'sb-t1') {
    const index = world.bookingRepository.rows.findIndex((row) => row.id === id);
    world.bookingRepository.rows[index] = {
        ...world.bookingRepository.rows[index],
        canceledAt: new Date('2027-02-10T00:00:00.000Z'),
        canceledEffectiveAt: A_MONTH_LATE,
    };
}

/** What `work` logs as errors, for as long as it runs. */
async function errorsLoggedBy(work) {
    const logged = [];
    const error = Logger.prototype.error;
    Logger.prototype.error = function (message) {
        logged.push(String(message));
    };
    try {
        await work();
    } finally {
        Logger.prototype.error = error;
    }
    return logged;
}

/** A recorder of the journal's calls, failing the first `failures` of them. */
function journal({ failures = 0 } = {}) {
    const recorded = [];
    let failed = 0;
    return {
        recorded,
        recordDueCharges: async (tenantId) => {
            if (failed < failures) {
                failed += 1;
                throw new Error('the ledger is down');
            }
            recorded.push(tenantId);
        },
    };
}

// @requirement SC-BUN-080 — A booking continues on the replacement at the date it was told
describe('the move at the date', () => {
    // @requirement SC-AUD-021 — An audit entry names the tenant it concerns, so the tenant's deletion takes it along
    test('moves each booking onto the replacement, keeping its period, terms and rhythm', async () => {
        const world = await announced({
            bookings: [
                bookingOf('t1', { minimumTermEndsAt: new Date('2027-06-01T00:00:00.000Z') }),
                bookingOf('t2'),
            ],
        });
        const before = world.bookingRepository.rows.map((row) => ({ ...row }));
        const { service, calls, written, invalidated, audited } = mover(world);

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 2, failed: 0 });
        assert.deepEqual(
            world.bookingRepository.rows,
            before.map((row) => ({ ...row, bundleVersionId: REPLACEMENT.id })),
        );
        assert.deepEqual(invalidated, ['t1', 't2']);
        // Nobody asked for the move, so the contract keeps what was agreed.
        assert.deepEqual(
            written,
            ['t1', 't2'].map((tenantId) => [
                tenantId,
                'STANDARD',
                'YEARLY',
                AT_THE_DATE,
                null,
                'kept',
            ]),
        );
        assert.deepEqual(
            calls.composed.map(([, { addOnMoved, addOnsEnding, onlyAsSuccessor }]) => [
                addOnMoved,
                addOnsEnding,
                onlyAsSuccessor,
            ]),
            ['sb-t1', 'sb-t2'].map((subscriptionBundleId) => [
                { subscriptionBundleId, to: REPLACEMENT.id },
                [],
                true,
            ]),
        );
        const { effectiveAt, retirementId } = audited[0].changes;
        assert.equal(effectiveAt, THE_DATE.toISOString());
        assert.deepEqual(
            calls.composed.map(([, { terms }]) => terms),
            ['sb-t1', 'sb-t2'].map((subscriptionBundleId) => ({
                retirementId,
                kind: 'move',
                addOn: { bundleVersionId: REPLACEMENT.id, subscriptionBundleId },
            })),
        );
        assert.deepEqual(
            audited.map((entry) => [
                entry.action,
                entry.entityId,
                entry.tenantId,
                entry.changes.toBundleVersionId,
            ]),
            [
                ['BUNDLE_VERSION_RETIREMENT_MOVE', 'sb-t1', 't1', REPLACEMENT.id],
                ['BUNDLE_VERSION_RETIREMENT_MOVE', 'sb-t2', 't2', REPLACEMENT.id],
            ],
        );
    });

    test('writes the contract to end where the subscription does', async () => {
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const world = await announced({ subscriptions });
        subscriptions[0] = subscriptionOf('t1', {
            canceledAt: new Date('2027-01-05T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2027-06-01T00:00:00.000Z'),
        });
        const { service, written } = mover(world);

        await service.moveDue(AT_THE_DATE);

        assert.deepEqual(
            written.map(([tenantId, , , , endsAt]) => [tenantId, endsAt]),
            [
                ['t1', new Date('2027-06-01T00:00:00.000Z')],
                ['t2', null],
            ],
        );
    });

    test('moves nothing before the date, and a second run nothing more', async () => {
        const world = await announced();
        const { service, written } = mover(world);

        const early = await service.moveDue(new Date(THE_DATE.getTime() - 1));
        const first = await service.moveDue(AT_THE_DATE);
        const second = await service.moveDue(new Date('2027-02-01T00:30:00.000Z'));

        assert.deepEqual(
            [early, first, second].map((run) => run.moved),
            [0, 2, 0],
        );
        assert.equal(written.length, 2);
    });

    test('moves a booking past its date, the run having missed it', async () => {
        const world = await announced();
        const { service } = mover(world);

        await service.moveDue(new Date('2027-03-15T00:00:00.000Z'));

        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
    });

    test('moves nothing whose notice has reached nobody, however late it is', async () => {
        const world = await announced({ port: sendingPort({ recipients: [], channel: 'email' }) });
        const { service } = mover(world);

        const run = await service.moveDue(new Date('2028-01-01T00:00:00.000Z'));

        assert.equal(run.moved, 0);
        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
    });

    test('leaves a booking that ends by its date, and one whose subscription does', async () => {
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const world = await announced({ subscriptions });
        // After the announcement: t1 cancels without its term to end on the
        // date, and t2's subscription ends the day before it.
        world.bookingRepository.rows[0] = {
            ...world.bookingRepository.rows[0],
            canceledAt: new Date('2027-01-05T00:00:00.000Z'),
            canceledEffectiveAt: THE_DATE,
        };
        subscriptions[1] = subscriptionOf('t2', {
            canceledAt: new Date('2027-01-05T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2027-01-31T00:00:00.000Z'),
        });
        const { service } = mover(world);

        const run = await service.moveDue(AT_THE_DATE);

        assert.equal(run.moved, 0);
        assert.deepEqual(
            [versionOf(world, 'sb-t1'), versionOf(world, 'sb-t2')],
            [RETIRED.id, RETIRED.id],
        );
    });

    test('leaves a booking taken off the version between the decision and the lock where it is', async () => {
        const world = await announced();
        const { service, written, audited } = mover(world, {
            beforeTheLock: changingOnce(world, 'sb-t1', { bundleVersionId: 'bv-another' }),
        });

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 1, failed: 0 });
        assert.equal(versionOf(world, 'sb-t1'), 'bv-another');
        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t2'],
        );
        assert.equal(audited.length, 1);
    });

    test('leaves a booking that moves before every lock to the next run, and says so', async () => {
        const world = await announced();
        const { rows } = world.bookingRepository;
        let writes = 0;
        const { service, written, audited } = mover(world, {
            beforeTheLock: () => {
                if (rows[0].bundleVersionId === RETIRED.id && writes < 3) {
                    writes += 1;
                    rows[0] = { ...rows[0], updatedAt: new Date(writes) };
                }
            },
        });

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(failuresIn(audited), [['sb-t1', 'subscription-moved']]);
        assert.equal(written.length, 1);

        assert.deepEqual(await service.moveDue(AT_THE_DATE), { moved: 1, failed: 0 });
    });

    // @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
    test('takes along a booking cancelled for a later day between the decision and the lock', async () => {
        const world = await announced();
        const cancelled = { canceledAt: AT_THE_DATE, canceledEffectiveAt: A_MONTH_LATE };
        const { service } = mover(world, {
            beforeTheLock: changingOnce(world, 'sb-t1', cancelled),
        });

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 2, failed: 0 });
        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
        const { canceledAt, canceledEffectiveAt } = world.bookingRepository.rows[0];
        assert.deepEqual({ canceledAt, canceledEffectiveAt }, cancelled);
    });

    test('moves a booking in a trial, freezes it no contract, and has the journal look at one that begins later', async () => {
        const world = await announced({
            subscriptions: [subscriptionOf('t1', { status: 'TRIAL' }), subscriptionOf('t2')],
        });
        const charges = journal();
        // t1's tax could not be decided for a contract; a trial is asked none.
        const { service, written, calls } = mover(world, { charges, untreated: ['t1'] });

        await service.moveDue(AT_THE_DATE);

        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t2'],
        );
        // Which charges nothing in a trial.
        assert.deepEqual(charges.recorded, ['t1', 't2']);
        assert.deepEqual(calls.party, [['t1', null]]);
    });

    test('records the charges the move makes due', async () => {
        const recorded = [];
        const world = await announced();
        const { service } = mover(world, {
            charges: { recordDueCharges: async (tenantId) => recorded.push(tenantId) },
        });

        await service.moveDue(AT_THE_DATE);

        assert.deepEqual(recorded, ['t1', 't2']);
    });
});

// @requirement SC-BUN-051 — A retirement keeps its promise, and the add-on stays until its bookings have moved
describe('the replacement the notice promised', () => {
    test('is bound at the date though its sale has ended since', async () => {
        const world = await announced();
        // Superseded since the announcement: its sale ended before the date.
        world.catalogue.seedVersion({ ...REPLACEMENT, validUntil: '2027-01-15T00:00:00.000Z' });
        const { service } = mover(world);

        await service.moveDue(AT_THE_DATE);

        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
    });

    test('keeps the add-on from being deleted while bookings still move onto it, counted', async () => {
        const world = await announced();

        const error = await rejection(world.service.assertMayDelete('b-reports', NOW));

        assert.equal(error.getStatus(), 422);
        assert.equal(error.getResponse().code, 'BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING');
        assert.deepEqual(error.getResponse().params, { count: 2, bundleKey: 'REPORTS' });
    });

    test('and so does a notice still waiting for somebody to tell, and a move past its date', async () => {
        const waiting = await announced({
            port: sendingPort({ recipients: [], channel: 'email' }),
        });
        const overdue = await announced();

        const countOf = async (world, at) =>
            (await rejection(world.service.assertMayDelete('b-reports', at))).getResponse().params
                .count;

        assert.deepEqual(
            [await countOf(waiting, NOW), await countOf(overdue, AT_THE_DATE)],
            [2, 2],
        );
    });

    test('but not once every booking has moved, or ended by its date', async () => {
        const moved = await announced();
        await mover(moved).service.moveDue(AT_THE_DATE);
        const ended = await announced();
        ended.bookingRepository.rows.forEach((row, index) => {
            ended.bookingRepository.rows[index] = {
                ...row,
                canceledAt: new Date('2026-11-01T00:00:00.000Z'),
                canceledEffectiveAt: THE_DATE,
            };
        });

        await moved.service.assertMayDelete('b-reports', AT_THE_DATE);
        await ended.service.assertMayDelete('b-reports', NOW);
    });

    test('nor once a booking past its date has ended before anything moved it', async () => {
        const world = await announced();
        endsAMonthLate(world);
        const late = new Date('2027-03-01T00:15:00.000Z');
        await mover(world).service.moveDue(late);

        await world.service.assertMayDelete('b-reports', late);
    });

    test('nor for a notice that can no longer go out', async () => {
        const world = await announced({ port: sendingPort({ recipients: [], channel: 'email' }) });
        // Neither is told by mid-December, so a notice sent then would set a
        // date in April. t1's booking is cancelled to end on 1 March: after the
        // date it was announced with, before any it could still be given.
        world.bookingRepository.rows[0] = {
            ...world.bookingRepository.rows[0],
            canceledAt: new Date('2026-12-10T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2027-03-01T00:00:00.000Z'),
        };
        const midDecember = new Date('2026-12-15T00:00:00.000Z');

        const [retirement] = await world.service.list(midDecember);
        const error = await rejection(world.service.assertMayDelete('b-reports', midDecember));

        assert.equal(retirement.progress.notToldReasons.noLongerReached, 1);
        assert.equal(error.getResponse().params.count, 1, 'only t2, whose notice can still go out');
    });

    test('and holds back no other add-on, nor reads its retirements', async () => {
        const archive = addOnVersion('bv-archive-1', {
            bundleId: 'b-archive',
            bundleKey: 'ARCHIVE',
            label: 'Archive',
        });
        const archived = addOnVersion('bv-archive-2', {
            bundleId: 'b-archive',
            bundleKey: 'ARCHIVE',
            label: 'Archive',
            version: 2,
            validFrom: '2026-10-01T00:00:00.000Z',
        });
        const world = await announced({
            versions: [
                RETIRED,
                REPLACEMENT,
                { ...archive, validUntil: '2026-09-30T00:00:00.000Z' },
                archived,
            ],
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2'), subscriptionOf('t3')],
            bookings: [
                bookingOf('t1'),
                bookingOf('t2'),
                bookingOf('t3', { bundleVersionId: archive.id }),
            ],
        });
        await world.service.announce(archive.id, archived.id, ['sb-t3'], ACTOR, NOW);
        const read = [];
        const listOfVersion = world.bookingRepository.listOfVersion;
        world.bookingRepository.listOfVersion = async (id) => {
            read.push(id);
            return listOfVersion(id);
        };

        await rejection(world.service.assertMayDelete('b-reports', NOW));
        const asked = [...read];
        read.length = 0;
        const archiveError = await rejection(world.service.assertMayDelete('b-archive', NOW));

        assert.deepEqual(asked, [RETIRED.id], 'only the add-on asked about');
        assert.deepEqual(read, [archive.id]);
        assert.equal(archiveError.getResponse().params.count, 1);
    });

    test('is what the catalogue asks before it deletes an add-on, deleting nothing it is refused', async () => {
        const refusal = new Error('bookings still move onto it');
        const repo = new FakeBundleRepository();
        let asked = null;
        const bundles = new BundlesService(
            repo,
            null,
            { strictModeCheckMode: 'warn-only' },
            null,
            null,
            null,
            null,
            null,
            {
                async assertMayDelete(bundleId) {
                    asked = bundleId;
                    throw refusal;
                },
            },
        );
        const created = await bundles.createBundle({ bundleKey: 'REPORTS', label: 'Reports' });

        await assert.rejects(() => bundles.softDeleteBundle(created.id), refusal);

        assert.equal(asked, created.id);
        assert.equal((await repo.findById(created.id))?.deletedAt, null);
    });
});

/**
 * An announcement whose run reads the subscriptions as they were when it
 * began — t1's as `before` — while t1's has become `changed` by the time its
 * booking is moved.
 */
async function readBeforeT1Changed(changed, before = {}) {
    const subscriptions = [subscriptionOf('t1', before), subscriptionOf('t2')];
    const world = await announced({ subscriptions });
    const asRead = [...subscriptions];
    world.usage.listByIds = async (ids) =>
        asRead.filter(({ subscription }) => ids.includes(subscription.id));
    subscriptions[0] = subscriptionOf('t1', changed);
    return world;
}

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('what changed since the run read the subscription', () => {
    test('a cancellation declared since ends the contract the move writes on its date', async () => {
        const world = await readBeforeT1Changed({
            canceledAt: new Date('2027-01-20T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2027-06-01T00:00:00.000Z'),
        });
        const { service, written } = mover(world);

        await service.moveDue(AT_THE_DATE);

        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
        assert.deepEqual(
            written.map(([tenantId, , , , endsAt]) => [tenantId, endsAt]),
            [
                ['t1', new Date('2027-06-01T00:00:00.000Z')],
                ['t2', null],
            ],
        );
    });

    test('a subscription that ended since leaves the booking where it is, and writes nothing', async () => {
        const world = await readBeforeT1Changed({
            canceledAt: new Date('2027-01-20T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2027-02-01T00:10:00.000Z'),
        });
        const { service, written, audited } = mover(world);

        const run = await service.moveDue(AT_THE_DATE);

        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(run, { moved: 1, failed: 0 });
        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t2'],
        );
        assert.deepEqual(
            audited.map((entry) => entry.entityId),
            ['sb-t2'],
        );
    });

    test('a tenant on another subscription by now leaves the booking where it is', async () => {
        const world = await readBeforeT1Changed({ id: 'sub-t1-again' });
        const { service, written } = mover(world);

        await service.moveDue(AT_THE_DATE);

        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t2'],
        );
    });

    test('a trial converted since gets the contract the move writes', async () => {
        const world = await readBeforeT1Changed({}, { status: 'TRIAL' });
        const { service, written } = mover(world);

        await service.moveDue(AT_THE_DATE);

        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t1', 't2'],
        );
    });
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('a move that cannot be made', () => {
    test('fails without a party to the contract, audited once though every run fails', async () => {
        const world = await announced();
        const { service, audited } = mover(world, { noParty: ['t1'] });

        const first = await service.moveDue(AT_THE_DATE);
        const second = await service.moveDue(new Date('2027-02-01T00:30:00.000Z'));

        assert.deepEqual(
            [first, second],
            [
                { moved: 1, failed: 1 },
                { moved: 0, failed: 1 },
            ],
        );
        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(
            audited
                .filter((entry) => entry.action === 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED')
                .map((entry) => [entry.entityId, entry.changes.reason]),
            [['sb-t1', 'no-party']],
        );
    });

    test('is audited once between two runs at the same moment', async () => {
        const world = await announced();
        const { service, audited } = mover(world, { noParty: ['t1'] });

        await Promise.all([service.moveDue(AT_THE_DATE), service.moveDue(AT_THE_DATE)]);

        assert.deepEqual(failuresIn(audited), [['sb-t1', 'no-party']]);
    });

    test('is audited by the next run where the first write to the audit log failed', async () => {
        const world = await announced();
        const { service, audited } = mover(world, { noParty: ['t1'], auditFailures: 1 });

        await service.moveDue(AT_THE_DATE);
        assert.deepEqual(failuresIn(audited), []);
        await service.moveDue(new Date('2027-02-01T00:30:00.000Z'));
        await service.moveDue(new Date('2027-02-01T00:45:00.000Z'));

        assert.deepEqual(failuresIn(audited), [['sb-t1', 'no-party']]);
    });

    test('asks for the party in the contract it composes, and only there', async () => {
        const world = await announced();
        const { service, calls } = mover(world);

        await service.moveDue(AT_THE_DATE);

        const contract = { effectiveFrom: AT_THE_DATE, cycle: 'YEARLY', endsAt: null };
        assert.deepEqual(
            calls.composed.map(([, , intended]) => intended),
            [contract, contract],
        );
        assert.deepEqual(calls.party, []);
    });

    test('fails for a subscriber the tax adapter supports no treatment for, and says so', async () => {
        const world = await announced();
        const { service, audited } = mover(world, { untreated: ['t1'] });

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(
            audited
                .filter((entry) => entry.action === 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED')
                .map((entry) => [entry.entityId, entry.changes.reason]),
            [['sb-t1', 'tax-not-supported']],
        );
    });

    test('fails for a subscriber whose invoice address is incomplete, and names the empty fields', async () => {
        const world = await announced();
        const refusal = await incompleteAddressRefusal(['postalCode', 'city']);
        const { service, audited } = mover(world, { incomplete: { tenants: ['t1'], refusal } });

        const run = await service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(
            audited
                .filter((entry) => entry.action === 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED')
                .map((entry) => [entry.entityId, entry.changes.reason, entry.changes.missing]),
            [['sb-t1', 'identity-incomplete', ['postalCode', 'city']]],
        );
    });

    test('writes nothing where its contract cannot be written, and the next run makes both', async () => {
        const world = await announced();
        const before = [...world.bookingRepository.rows];
        const failing = mover(world, { contractsFail: true });

        const run = await failing.service.moveDue(AT_THE_DATE);

        assert.deepEqual(run, { moved: 0, failed: 2 });
        assert.deepEqual(world.bookingRepository.rows, before);
        assert.deepEqual(failing.invalidated, [], 'nothing of what they hold has changed');
        assert.deepEqual(
            failing.audited.map(({ action, changes }) => [action, changes.reason, changes.error]),
            ['t1', 't2'].map(() => [
                'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED',
                'contract-not-written',
                'Error: the contract store is down',
            ]),
        );

        const retried = await mover(world).service.moveDue(new Date('2027-02-01T00:30:00.000Z'));

        assert.equal(retried.moved, 2);
        assert.equal(versionOf(world, 'sb-t1'), REPLACEMENT.id);
    });

    test('goes on with the next booking where the store fails one, and says that the next run tries it again', async () => {
        const world = await announced();
        const write = world.bookingRepository.moveToVersion;
        world.bookingRepository.moveToVersion = async (id, ...more) => {
            if (id === 'sb-t1') throw new Error('the database is gone');
            return write(id, ...more);
        };
        const { service, audited } = mover(world);

        let run;
        const logged = await errorsLoggedBy(async () => {
            run = await service.moveDue(AT_THE_DATE);
        });

        assert.deepEqual(run, { moved: 1, failed: 1 });
        assert.equal(versionOf(world, 'sb-t2'), REPLACEMENT.id);
        assert.deepEqual(failuresIn(audited), [['sb-t1', 'failed']]);
        assert.equal(audited[0].changes.error, 'Error: the database is gone');
        assert.equal(logged.length, 1);
        assert.match(logged[0], /the database is gone.*The next run tries again/);
    });
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('a booking that ended before its move came', () => {
    test('is not moved, and the journal is asked once for the periods it ran on', async () => {
        const world = await announced();
        endsAMonthLate(world);
        const charges = journal();
        const { service, written, audited } = mover(world, { charges });

        const first = await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));
        const second = await service.moveDue(new Date('2027-03-01T00:30:00.000Z'));

        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(
            [first, second],
            [
                { moved: 1, failed: 0 },
                { moved: 0, failed: 0 },
            ],
        );
        assert.deepEqual(charges.recorded, ['t1', 't2'], 't1 for its periods, t2 for its move');
        assert.deepEqual(
            written.map(([tenantId]) => tenantId),
            ['t2'],
        );
        assert.deepEqual(
            audited.map((entry) => entry.entityId),
            ['sb-t2'],
        );
    });

    test('nor where the subscription it belongs to ended since', async () => {
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const world = await announced({ subscriptions });
        subscriptions[0] = subscriptionOf('t1', {
            canceledAt: new Date('2027-02-10T00:00:00.000Z'),
            canceledEffectiveAt: A_MONTH_LATE,
        });
        const charges = journal();
        const { service } = mover(world, { charges });

        await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));

        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(charges.recorded, ['t1', 't2']);
    });

    test('asks nothing where nothing waited: an end by the date, or a trial', async () => {
        const world = await announced({
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t2', { status: 'TRIAL' })],
        });
        world.bookingRepository.rows[0] = {
            ...world.bookingRepository.rows[0],
            canceledAt: new Date('2027-01-05T00:00:00.000Z'),
            canceledEffectiveAt: THE_DATE,
        };
        endsAMonthLate(world, 'sb-t2');
        const charges = journal();
        const { service } = mover(world, { charges });

        const run = await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));

        assert.deepEqual(run, { moved: 0, failed: 0 });
        assert.deepEqual(charges.recorded, []);
    });

    test('claims nothing for a booking of a subscription the tenant is no longer on', async () => {
        const world = await readBeforeT1Changed({ id: 'sub-t1-again' });
        endsAMonthLate(world);
        const charges = journal();
        const { service } = mover(world, { charges });

        await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));

        assert.equal(versionOf(world, 'sb-t1'), RETIRED.id);
        assert.deepEqual(charges.recorded, ['t2'], 't2 for its move, and nothing for t1');
    });

    test('asks the journal again where it could not record them', async () => {
        const world = await announced();
        endsAMonthLate(world);
        endsAMonthLate(world, 'sb-t2');
        const charges = journal({ failures: 1 });
        const { service } = mover(world, { charges });

        await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));
        await service.moveDue(new Date('2027-03-01T00:30:00.000Z'));

        assert.deepEqual(charges.recorded, ['t2', 't1']);
    });

    test('goes on with the next booking where the store fails to read whose it is, and asks again', async () => {
        const world = await announced();
        endsAMonthLate(world);
        const charges = journal();
        const { service } = mover(world, { charges });
        const { findForTenant } = world.usage;
        let failures = 1;
        world.usage.findForTenant = async (tenantId) => {
            if (tenantId === 't1' && failures-- > 0) throw new Error('the database is gone');
            return findForTenant(tenantId);
        };

        let first;
        const logged = await errorsLoggedBy(async () => {
            first = await service.moveDue(new Date('2027-03-01T00:15:00.000Z'));
        });
        const second = await service.moveDue(new Date('2027-03-01T00:30:00.000Z'));

        assert.deepEqual(
            [first, second],
            [
                { moved: 1, failed: 0 },
                { moved: 0, failed: 0 },
            ],
        );
        assert.equal(versionOf(world, 'sb-t2'), REPLACEMENT.id);
        assert.deepEqual(charges.recorded, ['t2', 't1']);
        assert.equal(logged.length, 1);
        assert.match(logged[0], /sb-t1.*t1.*the database is gone/);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('the move a tenant’s action has made first', () => {
    const asked = async (world, options, now = AT_THE_DATE) => {
        const { service, audited } = mover(world, options);
        const subscription = await world.usage.findForTenant('t1');
        const [booking] = world.bookingRepository.rows;
        const making = {
            clock: () => now,
            unread: new Map(),
            named: async () => new Set(),
            passesThePlan: true,
            endsAt: null,
        };
        const answer = await service.makeDueMoveOf('t1', subscription, booking, now, { making });
        return [answer, versionOf(world, 'sb-t1'), failuresIn(audited).map(([, why]) => why)];
    };

    test('is made where it is due', async () => {
        assert.deepEqual(await asked(await announced(), {}), ['made', REPLACEMENT.id, []]);
    });

    test('is made too where another request took the booking off the version meanwhile', async () => {
        const world = await announced();
        const beforeTheLock = changingOnce(world, 'sb-t1', { bundleVersionId: 'bv-another' });

        assert.deepEqual(await asked(world, { beforeTheLock }), ['made', 'bv-another', []]);
    });

    test('is none before the date, in a trial, for a booking that is over, and without a contract in force', async () => {
        const none = (failures = []) => ['none-due', RETIRED.id, failures];
        const early = new Date(THE_DATE.getTime() - 1);
        const inATrial = await announced({
            subscriptions: [subscriptionOf('t1', { status: 'TRIAL' }), subscriptionOf('t2')],
        });
        const over = await announced();
        endsAMonthLate(over);

        assert.deepEqual(await asked(await announced(), {}, early), none());
        assert.deepEqual(await asked(inATrial, {}), none());
        assert.deepEqual(await asked(over, {}, A_MONTH_LATE), none());
        assert.deepEqual(
            await asked(await announced(), { inForceAt: () => false }),
            none(['no-contract']),
        );
    });

    test('is not made where it stays due, and nothing is thrown', async () => {
        const unreadable = await announced();
        unreadable.notices.listForSubscription = async () => {
            throw new Error('the notice store is down');
        };

        assert.deepEqual(await asked(await announced(), { contractsFail: true }), [
            'not-made',
            RETIRED.id,
            ['contract-not-written'],
        ]);
        assert.deepEqual(await asked(unreadable, {}), ['not-made', RETIRED.id, []]);
    });
});
