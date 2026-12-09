// An add-on retirement whose replacement the plan a booking runs beside at its
// date, together with the other add-ons that stay, holds whole already: moved
// onto it, the booking would pay for every feature twice. The preview counts
// such bookings as a blocker of their own, a notice to one waits with a reason
// of its own, and a booking it never reached is not told to book it again.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger, UnprocessableEntityException } from '@nestjs/common';

import {
    ACTOR,
    ARCHIVE_VERSIONS,
    NOW,
    REPLACEMENT,
    RETIRED,
    addOnVersion,
    archiveSwitching,
    bookingOf,
    codesOf,
    rejection,
    retiring,
    subscriptionOf,
    toldOfAPlanRetirement,
} from './helpers/add-on-retirement-fixtures.js';
import { sendingPort } from './helpers/version-notices.js';

/** Another add-on, which holds one feature of its own. */
const EXPORT = addOnVersion('bv-export-1', {
    bundleId: 'b-export',
    bundleKey: 'EXPORT',
    label: 'Export',
    features: ['EXPORT'],
    quotas: {},
});
/** Reports v2 holding the export too: a plan with reports and the export add-on hold it together. */
const WITH_EXPORT = { ...REPLACEMENT, features: ['REPORTS', 'EXPORT'] };
/** A booking of the export add-on on the subscription of `tenantId`. */
const exportOf = (tenantId, overrides = {}) =>
    bookingOf(tenantId, { id: `sb-${tenantId}-export`, bundleVersionId: EXPORT.id, ...overrides });
/** The subscription of `tenantId` on Standard v1, its version holding `features` beside its own. */
const holding = (tenantId, features, overrides = {}) =>
    subscriptionOf(tenantId, {
        planVersion: {
            id: 'pv-standard-1',
            planId: 'STANDARD',
            version: 1,
            features: ['STANDARD_FEATURE', ...features],
        },
        ...overrides,
    });
/** A plan repository reading Business v1, which holds reports, and nothing else. */
const businessHoldingReports = {
    async findVersionById(id) {
        return id === 'pv-business-1'
            ? { id, planId: 'BUSINESS', version: 1, features: ['REPORTS'] }
            : null;
    },
    async findActivePlanVersion() {
        return null;
    },
};
/** A change to Business, scheduled to land on 1 January 2027 — before the bookings' date — binding `version`. */
const movingToBusiness = (version) => ({
    pendingPlan: 'BUSINESS',
    pendingBillingCycle: 'YEARLY',
    pendingEffectiveAt: new Date('2027-01-01T00:00:00.000Z'),
    pendingChangeVersionId: version,
});
const NOBODY = { recipients: [], channel: 'email' };
const ADMIN = { recipients: ['admin@example.com'], channel: 'email' };
const LATER = new Date('2026-10-20T09:00:00.000Z');
/** Archive holding the export, then without it, then holding it again (`ARCHIVE_VERSIONS`). */
const [ARCHIVE_EXPORTING, ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN] = ARCHIVE_VERSIONS;
const coveredCount = (preview) =>
    preview.blockers.find((blocker) => blocker.code === 'BUNDLE_RETIREMENT_REPLACEMENT_COVERED')
        ?.params.count ?? 0;

// @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
describe('an add-on retirement whose replacement a booking’s plan holds already', () => {
    test('is refused, counting those bookings under a blocker of their own', async () => {
        const { service } = retiring({
            subscriptions: [holding('t1', ['REPORTS']), holding('t2', ['REPORTS'])],
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);
        const refused = await rejection(
            service.announce(RETIRED.id, REPLACEMENT.id, ['sb-t1', 'sb-t2'], ACTOR, NOW),
        );

        assert.deepEqual(codesOf(preview), ['BUNDLE_RETIREMENT_REPLACEMENT_COVERED']);
        assert.deepEqual(preview.blockers[0].params, {
            count: 2,
            bundleKey: 'REPORTS',
            version: 2,
        });
        assert.ok(refused instanceof UnprocessableEntityException);
        assert.equal(refused.getResponse().code, 'BUNDLE_RETIREMENT_REPLACEMENT_COVERED');
    });

    test('is not refused for a plan that holds only part of it, nor for one beside a plan that holds nothing of it', async () => {
        const { service } = retiring({
            subscriptions: [holding('t1', ['REPORTS']), subscriptionOf('t2')],
            versions: [RETIRED, WITH_EXPORT],
        });

        const preview = await service.preview(RETIRED.id, WITH_EXPORT.id, NOW);

        assert.deepEqual(codesOf(preview), []);
    });

    test('names the bookings that cannot run on it apart from those that hold it, each counted once', async () => {
        // v2 runs beside Standard only. t1 is on Pro; t2's Standard holds
        // reports; t3 has neither; t4 is on a Pro holding reports, so it
        // cannot run there either, which is what it is counted as.
        const standardOnly = { ...REPLACEMENT, compatibility: { planIds: ['STANDARD'] } };
        const proHoldingReports = {
            plan: 'PRO',
            planVersion: { id: 'pv-pro-1', planId: 'PRO', version: 1, features: ['REPORTS'] },
        };
        const { service } = retiring({
            subscriptions: [
                subscriptionOf('t1', { plan: 'PRO' }),
                holding('t2', ['REPORTS']),
                subscriptionOf('t3'),
                subscriptionOf('t4', proHoldingReports),
            ],
            bookings: ['t1', 't2', 't3', 't4'].map((tenantId) => bookingOf(tenantId)),
            versions: [RETIRED, standardOnly],
        });

        const preview = await service.preview(RETIRED.id, standardOnly.id, NOW);

        assert.deepEqual(
            preview.blockers.map((blocker) => [blocker.code, blocker.params.count]),
            [
                ['BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN', 2],
                ['BUNDLE_RETIREMENT_REPLACEMENT_COVERED', 1],
            ],
        );
    });

    test('counts what the plan and another add-on running hold together, but not one cancelled for later', async () => {
        const { service } = retiring({
            subscriptions: [holding('t1', ['REPORTS']), holding('t2', ['REPORTS'])],
            bookings: [
                bookingOf('t1'),
                exportOf('t1'),
                bookingOf('t2'),
                exportOf('t2', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
                }),
            ],
            versions: [RETIRED, WITH_EXPORT, EXPORT],
        });

        const preview = await service.preview(RETIRED.id, WITH_EXPORT.id, NOW);

        assert.equal(coveredCount(preview), 1);
        assert.deepEqual(
            preview.reached.map((row) => row.subscriptionBundleId),
            ['sb-t1', 'sb-t2'],
        );
    });

    test('never counts a version that holds no feature', async () => {
        const quotaOnly = { ...REPLACEMENT, features: [] };
        const { service } = retiring({
            subscriptions: [holding('t1', ['REPORTS']), subscriptionOf('t2')],
            versions: [RETIRED, quotaOnly],
        });

        const preview = await service.preview(RETIRED.id, quotaOnly.id, NOW);

        assert.deepEqual(codesOf(preview), []);
    });

    test('in a trial, asks of the plan booked', async () => {
        const { service } = retiring({
            subscriptions: [
                holding('t1', ['REPORTS'], {
                    status: 'TRIALING',
                    trialEndsAt: new Date('2026-11-15T00:00:00.000Z'),
                }),
                subscriptionOf('t2'),
            ],
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.equal(coveredCount(preview), 1);
    });

    test('asks of the plan a retirement told moves the subscription to by the date, not after it', async () => {
        // Standard v1 retires onto Standard v2, which holds reports.
        const standardWithReports = {
            planVersionId: 'pv-standard-2',
            planKey: 'STANDARD',
            features: ['STANDARD_FEATURE', 'REPORTS'],
        };
        const previewWith = async (effectiveAt) =>
            retiring({
                notices: await toldOfAPlanRetirement(standardWithReports, effectiveAt),
            }).service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        // The bookings' date is 1 February 2027.
        const before = await previewWith('2027-01-01T00:00:00.000Z');
        const after = await previewWith('2027-03-01T00:00:00.000Z');

        assert.equal(coveredCount(before), 1);
        assert.equal(coveredCount(after), 0);
    });

    test('asks of the plan a retirement moves the subscription to where a change of rhythm alone lands before it', async () => {
        // Standard v1 retires onto Standard v2, which holds reports, on 1 January 2027.
        const standardWithReports = {
            planVersionId: 'pv-standard-2',
            planKey: 'STANDARD',
            features: ['STANDARD_FEATURE', 'REPORTS'],
        };
        // A month earlier the subscription changes its rhythm, and stays on the version retired.
        const rhythmAlone = {
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
            pendingChangeVersionId: null,
        };
        const { service } = retiring({
            subscriptions: [subscriptionOf('t1', rhythmAlone), subscriptionOf('t2')],
            notices: await toldOfAPlanRetirement(standardWithReports),
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.equal(coveredCount(preview), 1);
    });

    test('asks of the version a change binds where it leaves the version a retirement told of, whatever the retirement moves to', async () => {
        // The retirement would move it onto Standard v2 with reports; the change takes it to
        // Business without them a month before, so the retirement no longer reaches it.
        const standardWithReports = {
            planVersionId: 'pv-standard-2',
            planKey: 'STANDARD',
            features: ['STANDARD_FEATURE', 'REPORTS'],
        };
        const businessWithoutReports = {
            async findVersionById(id) {
                return id === 'pv-business-1'
                    ? { id, planId: 'BUSINESS', version: 1, features: ['BUSINESS_FEATURE'] }
                    : null;
            },
            async findActivePlanVersion() {
                return null;
            },
        };
        const { service } = retiring({
            subscriptions: [
                subscriptionOf('t1', {
                    ...movingToBusiness('pv-business-1'),
                    pendingEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
                }),
                subscriptionOf('t2'),
            ],
            notices: await toldOfAPlanRetirement(standardWithReports),
            plans: businessWithoutReports,
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.equal(coveredCount(preview), 0);
    });

    test('asks of the version a change scheduled by the date binds, and leaves out one whose version nothing reads, saying so once', async (t) => {
        const warned = t.mock.method(Logger.prototype, 'warn', () => {});
        const { service } = retiring({
            subscriptions: [
                subscriptionOf('t1', movingToBusiness('pv-business-1')),
                subscriptionOf('t2', movingToBusiness('pv-gone')),
                subscriptionOf('t3', movingToBusiness('pv-gone')),
            ],
            bookings: ['t1', 't2', 't3'].map((tenantId) => bookingOf(tenantId)),
            plans: businessHoldingReports,
        });

        const preview = await service.preview(RETIRED.id, REPLACEMENT.id, NOW);

        assert.equal(coveredCount(preview), 1);
        const lines = warned.mock.calls
            .map((call) => String(call.arguments[0]))
            .filter((line) => line.includes('sub-t2') || line.includes('sub-t3'));
        assert.equal(lines.length, 1, 'one line for the preview');
        assert.match(lines[0], /sub-t2.*sub-t3/);
    });

    test('counts a booking whose add-on beside it switches to a version with the export before the date, not one whose add-on switches away from it', async () => {
        // Archive, beside the booking, switches on 25 October.
        const coveredWith = async (archive) => {
            const { service } = retiring({
                subscriptions: [holding('t1', ['REPORTS'])],
                bookings: [bookingOf('t1'), archive],
                versions: [RETIRED, WITH_EXPORT, ...ARCHIVE_VERSIONS],
            });
            return coveredCount(await service.preview(RETIRED.id, WITH_EXPORT.id, NOW));
        };

        assert.equal(
            await coveredWith(archiveSwitching('t1', ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN)),
            1,
        );
        assert.equal(
            await coveredWith(archiveSwitching('t1', ARCHIVE_EXPORTING, ARCHIVE_ALONE)),
            0,
        );
    });
});

describe('a notice to a booking whose plan and add-ons came to hold the replacement', () => {
    /**
     * Reports v1 retired onto v2 with the export, announced while nobody was
     * reached; t1's Standard holds reports, and t1 books the export once it
     * is announced, so the two hold v2 whole.
     */
    async function announcedThenHeld() {
        let answer = NOBODY;
        const bookings = [bookingOf('t1'), bookingOf('t2')];
        const world = retiring({
            subscriptions: [holding('t1', ['REPORTS']), subscriptionOf('t2')],
            bookings,
            versions: [RETIRED, WITH_EXPORT, EXPORT],
            port: sendingPort(() => answer),
        });
        await world.service.announce(RETIRED.id, WITH_EXPORT.id, ['sb-t1', 'sb-t2'], ACTOR, NOW);
        bookings.push(exportOf('t1', { startedAt: new Date('2026-10-16T00:00:00.000Z') }));
        answer = ADMIN;
        return { ...world, bookings };
    }

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    // @requirement SC-BUN-077 — The operator sees why an add-on retirement's notice still waits
    test('waits, and the operator’s list says why', async () => {
        const { service } = await announcedThenHeld();

        await service.sendUndelivered(LATER);
        const [retirement] = await service.list(LATER);

        assert.equal(await service.pendingForBooking('sub-t1', 'sb-t1', LATER), null);
        assert.ok(await service.pendingForBooking('sub-t2', 'sb-t2', LATER));
        assert.equal(retirement.progress.notTold, 1);
        assert.deepEqual(retirement.progress.notToldReasons, {
            doesNotFit: 0,
            covered: 1,
            twelveMonths: 0,
            noLongerReached: 0,
            nobodyYet: 0,
        });
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('goes out once the add-on that held the rest is cancelled', async () => {
        const { service, bookings } = await announcedThenHeld();
        await service.sendUndelivered(LATER);
        const at = bookings.findIndex((row) => row.id === 'sb-t1-export');
        bookings[at] = {
            ...bookings[at],
            canceledAt: new Date('2026-10-21T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2026-11-16T00:00:00.000Z'),
        };
        const evenLater = new Date('2026-10-22T09:00:00.000Z');

        await service.sendUndelivered(evenLater);

        assert.ok(await service.pendingForBooking('sub-t1', 'sb-t1', evenLater));
    });

    /**
     * Reports v1 retired onto v2 with the export, announced while nobody was
     * reached; t1's Standard holds reports, and t1's Archive is then set as
     * `archive` says.
     */
    async function announcedBesideArchive(archive) {
        let answer = NOBODY;
        const bookings = [bookingOf('t1')];
        const world = retiring({
            subscriptions: [holding('t1', ['REPORTS'])],
            bookings,
            versions: [RETIRED, WITH_EXPORT, ...ARCHIVE_VERSIONS],
            port: sendingPort(() => answer),
        });
        await world.service.announce(RETIRED.id, WITH_EXPORT.id, ['sb-t1'], ACTOR, NOW);
        bookings.push(archive);
        answer = ADMIN;
        await world.service.sendUndelivered(LATER);
        return world.service;
    }

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('waits where the add-on beside it switches before the date to a version with the export', async () => {
        const service = await announcedBesideArchive(
            archiveSwitching('t1', ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN),
        );

        assert.equal(await service.pendingForBooking('sub-t1', 'sb-t1', LATER), null);
        const [retirement] = await service.list(LATER);
        assert.equal(retirement.progress.notToldReasons.covered, 1);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('goes out where the add-on holding the export today switches before the date to a version without it', async () => {
        const service = await announcedBesideArchive(
            archiveSwitching('t1', ARCHIVE_EXPORTING, ARCHIVE_ALONE),
        );

        assert.ok(await service.pendingForBooking('sub-t1', 'sb-t1', LATER));
    });

    // @requirement SC-BUN-051 — A retirement keeps its promise, and the add-on stays until its bookings have moved
    test('keeps the add-on from being deleted, since it still moves once told', async () => {
        const { service } = await announcedThenHeld();
        await service.sendUndelivered(LATER);

        const refused = await rejection(service.assertMayDelete('b-reports', LATER));

        assert.equal(refused.getResponse().code, 'BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING');
        assert.equal(refused.getResponse().params.count, 2);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('waits where what the plan holds at the date cannot be read; the run tells the others, and says so once', async (t) => {
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2'), subscriptionOf('t3')];
        let answer = NOBODY;
        const { service } = retiring({
            subscriptions,
            bookings: ['t1', 't2', 't3'].map((tenantId) => bookingOf(tenantId)),
            port: sendingPort(() => answer),
            plans: businessHoldingReports,
        });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sb-t1', 'sb-t2', 'sb-t3'], ACTOR, NOW);
        subscriptions[0] = subscriptionOf('t1', movingToBusiness('pv-gone'));
        subscriptions[2] = subscriptionOf('t3', movingToBusiness('pv-gone'));
        answer = ADMIN;
        const warned = t.mock.method(Logger.prototype, 'warn', () => {});

        await service.sendUndelivered(LATER);

        assert.equal(await service.pendingForBooking('sub-t1', 'sb-t1', LATER), null);
        assert.ok(await service.pendingForBooking('sub-t2', 'sb-t2', LATER));
        assert.equal(await service.pendingForBooking('sub-t3', 'sb-t3', LATER), null);
        const lines = warned.mock.calls.map((call) => String(call.arguments[0]));
        assert.equal(lines.length, 1, 'one line for the run');
        assert.match(lines[0], /sub-t1.*sub-t3/);
    });

    // @requirement SC-BUN-077 — The operator sees why an add-on retirement's notice still waits
    test('is counted by the first reason that holds it back: after one that cannot run, before another retirement told', async () => {
        // v2 runs beside Standard only. Once announced, t1 is on a Pro that
        // holds reports, so v2 can neither run there nor add anything; t2's
        // Standard holds reports, and t2 was told of a plan retirement on
        // 1 November.
        const standardOnly = { ...REPLACEMENT, compatibility: { planIds: ['STANDARD'] } };
        const subscriptions = [subscriptionOf('t1'), subscriptionOf('t2')];
        const { service, notices } = retiring({
            subscriptions,
            versions: [RETIRED, standardOnly],
            port: sendingPort(NOBODY),
        });
        await service.announce(RETIRED.id, standardOnly.id, ['sb-t1', 'sb-t2'], ACTOR, NOW);
        subscriptions[0] = subscriptionOf('t1', {
            plan: 'PRO',
            planVersion: { id: 'pv-pro-1', planId: 'PRO', version: 1, features: ['REPORTS'] },
        });
        subscriptions[1] = holding('t2', ['REPORTS']);
        const told = new Date('2026-11-01T00:00:00.000Z');
        await notices.record(
            [
                {
                    tenantId: 't2',
                    subscriptionId: 'sub-t2',
                    kind: 'version-retired',
                    subject: 'pv-other',
                    content: {},
                },
            ],
            told,
        );
        for (const row of notices.rows.values()) {
            if (row.kind !== 'version-retired') continue;
            Object.assign(row, { deliveredAt: told, delivery: ADMIN });
        }

        const [retirement] = await service.list(new Date('2026-12-01T00:00:00.000Z'));

        assert.deepEqual(retirement.progress.notToldReasons, {
            doesNotFit: 1,
            covered: 1,
            twelveMonths: 0,
            noLongerReached: 0,
            nobodyYet: 0,
        });
    });

    // @requirement SC-BUN-077 — The operator sees why an add-on retirement's notice still waits
    test('is counted among those nobody has been reached for where what the plan holds at the date cannot be read', async (t) => {
        const subscriptions = [subscriptionOf('t1')];
        const { service } = retiring({
            subscriptions,
            bookings: [bookingOf('t1')],
            port: sendingPort(NOBODY),
            plans: businessHoldingReports,
        });
        await service.announce(RETIRED.id, REPLACEMENT.id, ['sb-t1'], ACTOR, NOW);
        subscriptions[0] = subscriptionOf('t1', movingToBusiness('pv-gone'));
        t.mock.method(Logger.prototype, 'warn', () => {});

        const [retirement] = await service.list(LATER);

        assert.equal(retirement.progress.notTold, 1);
        assert.deepEqual(retirement.progress.notToldReasons, {
            doesNotFit: 0,
            covered: 0,
            twelveMonths: 0,
            noLongerReached: 0,
            nobodyYet: 1,
        });
    });
});

describe('reinstating a booking the retirement did not reach, whose replacement is held already', () => {
    /**
     * t1, on Pro, reached; t2, cancelled to end on 1 November, not; t2's subscription
     * as `t2` says, its other bookings `t2Others`, the replacement `replacement`.
     */
    async function refusalForT2({ t2, t2Others = [], replacement = REPLACEMENT, plans = null }) {
        const { service } = retiring({
            subscriptions: [subscriptionOf('t1', { plan: 'PRO' }), t2],
            bookings: [
                bookingOf('t1'),
                bookingOf('t2', {
                    canceledAt: new Date('2026-10-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
                }),
                ...t2Others,
            ],
            versions: [RETIRED, replacement, EXPORT, ...ARCHIVE_VERSIONS],
            plans,
        });
        await service.announce(RETIRED.id, replacement.id, ['sb-t1'], ACTOR, NOW);
        return { service, refusal: await service.refusalToReinstate('sub-t2', 'sb-t2', NOW) };
    }

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('says the plan and add-ons hold it already, and names no day to book it from', async () => {
        const { refusal } = await refusalForT2({ t2: holding('t2', ['REPORTS']) });

        assert.equal(refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED');
        assert.deepEqual(refusal?.params, {
            bundleKey: 'REPORTS',
            version: 1,
            replacementVersion: 2,
        });
        assert.equal(refusal?.dayParams, undefined);
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('asks of the plan and the add-ons that stay on the day it could be booked', async () => {
        const withExport = await refusalForT2({
            t2: holding('t2', ['REPORTS']),
            t2Others: [exportOf('t2')],
            replacement: WITH_EXPORT,
        });
        const exportCancelled = await refusalForT2({
            t2: holding('t2', ['REPORTS']),
            t2Others: [
                exportOf('t2', {
                    canceledAt: new Date('2026-10-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
                }),
            ],
            replacement: WITH_EXPORT,
        });
        const movingOn = await refusalForT2({
            t2: subscriptionOf('t2', {
                ...movingToBusiness('pv-business-1'),
                pendingEffectiveAt: new Date('2026-11-01T00:00:00.000Z'),
            }),
            plans: businessHoldingReports,
        });

        assert.equal(withExport.refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED');
        assert.equal(exportCancelled.refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REFUSED');
        assert.equal(movingOn.refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED');
    });

    // @requirement SC-BUN-076 — An add-on version already included is not offered, told, switched to or announced
    test('asks of each add-on that stays on the version it runs on the day it could be booked', async () => {
        // t2's Archive switches on 25 October; the replacement could be booked
        // from 1 November.
        const gainsTheExport = await refusalForT2({
            t2: holding('t2', ['REPORTS']),
            t2Others: [archiveSwitching('t2', ARCHIVE_ALONE, ARCHIVE_EXPORTING_AGAIN)],
            replacement: WITH_EXPORT,
        });
        const losesTheExport = await refusalForT2({
            t2: holding('t2', ['REPORTS']),
            t2Others: [archiveSwitching('t2', ARCHIVE_EXPORTING, ARCHIVE_ALONE)],
            replacement: WITH_EXPORT,
        });

        assert.equal(
            gainsTheExport.refusal?.code,
            'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED',
        );
        assert.equal(losesTheExport.refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REFUSED');
        assert.equal(losesTheExport.refusal?.params.bookableFrom, '2026-11-01');
    });

    // @requirement SC-BUN-078 — A booking a retirement did not reach is not reinstated on the retired version
    test('says it cannot run where it cannot, held or not', async () => {
        const { refusal } = await refusalForT2({
            t2: holding('t2', ['REPORTS']),
            replacement: { ...REPLACEMENT, compatibility: { planIds: ['PRO'] } },
        });

        assert.equal(refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN');
    });

    test('weighs nothing for a booking of another subscription', async () => {
        const { service } = await refusalForT2({ t2: holding('t2', ['REPORTS']) });

        // t3 is reached by nothing: its own booking would be weighed.
        assert.equal(await service.refusalToReinstate('sub-t3', 'sb-t2', NOW), null);
    });
});
