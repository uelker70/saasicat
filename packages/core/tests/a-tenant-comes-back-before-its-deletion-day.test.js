// A tenant whose subscription ended comes back by taking out a new one, until
// the day its end names for its deletion. Whether it may is decided once, by a
// pure rule the access check, the tenant's view and the service that writes
// the return all read: a deletion that has begun refuses it before anything
// else, a suspension next, then a tenant with no recorded end to come back
// from, and then the day in the installation's zone — which refuses no pilot,
// whose deletion the platform holds and whose data is all still there. An
// invoice still overdue does not refuse it — it keeps the tenant read-only
// after it came back.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    downloadBelongsToEnd,
    openEndedHoldOf,
    platformHoldsDeletionOf,
    subscriptionReturnRefusal,
    tenantAccessOf,
    tenantAccessViewOf,
} from '../dist/index.js';

const ZONE = 'Europe/Berlin';
const DELETES_ON = '2026-10-30';
/** The last moment of 29 October in Berlin, and the first of the deletion day. */
const LAST_MOMENT_BEFORE = new Date('2026-10-29T22:59:59.999Z');
const FIRST_MOMENT_OF_THE_DAY = new Date('2026-10-29T23:00:00.000Z');
const IN_THE_PERIOD = new Date('2026-10-20T08:00:00.000Z');
const WEEKS_AFTER_THE_DAY = new Date('2026-12-15T09:00:00.000Z');

let ids = 0;
const hold = (kind, overrides = {}) => ({
    id: `hold-${++ids}`,
    tenantId: 't-1',
    kind,
    reference: kind === 'ended' ? 'sub-1' : kind === 'suspended' ? null : `ref-${ids}`,
    note: null,
    since: new Date('2026-09-30T22:00:00.000Z'),
    recordedBy: 'job:platform:subscription-ends',
    liftedAt: null,
    liftedBy: null,
    ...overrides,
});
const END = { deletesOn: DELETES_ON };

const refusal = (holds, { end = END, now = IN_THE_PERIOD, isPilot = false, ...asked } = {}) =>
    subscriptionReturnRefusal({ holds, end, isPilot, now, timeZone: ZONE, ...asked });

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('whether a tenant whose subscription ended can come back', () => {
    test('in its read-only period it can', () => {
        assert.equal(refusal([hold('ended')]), null);
    });

    test("until the last moment before its deletion day, in the installation's zone", () => {
        assert.equal(refusal([hold('ended')], { now: LAST_MOMENT_BEFORE }), null);
    });

    test('from the first moment of its deletion day on, it cannot', () => {
        assert.equal(
            refusal([hold('ended')], { now: FIRST_MOMENT_OF_THE_DAY }),
            'deletion-day-reached',
        );
        assert.equal(
            refusal([hold('ended')], { now: new Date('2026-12-01T12:00:00.000Z') }),
            'deletion-day-reached',
        );
    });

    test('once its deletion has begun it cannot, even before the day', () => {
        assert.equal(refusal([hold('ended'), hold('deleting')]), 'deletion-begun');
        assert.equal(
            refusal([hold('ended'), hold('deleting'), hold('suspended')], {
                now: FIRST_MOMENT_OF_THE_DAY,
            }),
            'deletion-begun',
        );
    });

    test('a suspended tenant cannot, whatever else holds: the operator lifts a suspension', () => {
        assert.equal(refusal([hold('ended'), hold('suspended')]), 'suspended');
        assert.equal(
            refusal([hold('ended'), hold('suspended')], { now: FIRST_MOMENT_OF_THE_DAY }),
            'suspended',
        );
        assert.equal(refusal([hold('suspended')], { end: null }), 'suspended');
    });

    test('a tenant whose subscription did not end has nothing to come back from', () => {
        assert.equal(refusal([], { end: null }), 'not-ended');
        assert.equal(refusal([hold('overdue')], { end: null }), 'not-ended');
    });

    test('nor has one whose end was lifted already — it came back before', () => {
        const lifted = hold('ended', {
            liftedAt: new Date('2026-10-20T08:00:00.000Z'),
            liftedBy: 'web:admin@weber.example:app',
        });
        assert.equal(refusal([lifted]), 'not-ended');
    });

    test('nor one whose end is not recorded yet', () => {
        assert.equal(refusal([hold('ended')], { end: null }), 'not-ended');
    });

    test('an invoice still overdue does not keep it from coming back', () => {
        assert.equal(refusal([hold('ended'), hold('overdue')]), null);
    });

    test('a suspension the operator lifted holds it back no longer', () => {
        const reactivated = hold('suspended', {
            liftedAt: new Date('2026-10-15T09:00:00.000Z'),
            liftedBy: 'web:ops@provider.example:admin',
        });
        assert.equal(refusal([hold('ended'), reactivated]), null);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('whether a pilot whose subscription ended can come back', () => {
    const asPilot = (holds, asked = {}) => refusal(holds, { isPilot: true, ...asked });
    const onTheDay = { now: FIRST_MOMENT_OF_THE_DAY };

    for (const [when, now] of [
        ['in the last moment before its deletion day', LAST_MOMENT_BEFORE],
        ['in the first moment of the day, on which the platform holds its deletion', onTheDay.now],
        ['weeks after it, as long as its deletion has not begun', WEEKS_AFTER_THE_DAY],
    ]) {
        test(`${when} it can`, () => {
            assert.equal(asPilot([hold('ended')], { now }), null);
        });
    }

    test('after the day whatever else holds it refuses as before, in the same order', () => {
        const ended = hold('ended');
        assert.equal(
            asPilot([ended, hold('suspended'), hold('deleting')], onTheDay),
            'deletion-begun',
        );
        assert.equal(asPilot([ended, hold('suspended')], onTheDay), 'suspended');
        assert.equal(asPilot([ended], { ...onTheDay, end: null }), 'not-ended');
        assert.equal(
            asPilot([{ ...ended, liftedAt: IN_THE_PERIOD }], onTheDay),
            'not-ended',
            'it came back already',
        );
        assert.equal(
            asPilot([ended], { ...onTheDay, contractRuns: true }),
            'contract-still-running',
        );
    });

    test('after the day neither an overdue invoice nor a suspension lifted since keeps it', () => {
        assert.equal(asPilot([hold('ended'), hold('overdue')], onTheDay), null);
        const lifted = hold('suspended', { liftedAt: LAST_MOMENT_BEFORE });
        assert.equal(asPilot([hold('ended'), lifted], onTheDay), null);
    });

    test('where it is not known to be one, the day opens nothing, and is not said to have come', () => {
        const notKnown = (now) => refusal([hold('ended')], { isPilot: null, now });
        assert.equal(notKnown(LAST_MOMENT_BEFORE), null, 'before the day it does not matter');
        assert.equal(notKnown(FIRST_MOMENT_OF_THE_DAY), 'pilot-unknown');
        assert.equal(notKnown(WEEKS_AFTER_THE_DAY), 'pilot-unknown');
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('whether the platform holds the deletion of a tenant held back', () => {
    test('of a pilot, of one it cannot tell is none, and of a suspended tenant', () => {
        assert.equal(platformHoldsDeletionOf([hold('ended')], true), true);
        assert.equal(platformHoldsDeletionOf([hold('ended')], null), true);
        assert.equal(platformHoldsDeletionOf([hold('ended'), hold('suspended')], false), true);
        assert.equal(platformHoldsDeletionOf([hold('ended'), hold('overdue')], false), false);
    });

    test('not once the operator lifted the suspension, nor once the deletion has begun', () => {
        const lifted = hold('suspended', { liftedAt: IN_THE_PERIOD });
        assert.equal(platformHoldsDeletionOf([hold('ended'), lifted], false), false);
        assert.equal(platformHoldsDeletionOf([hold('ended'), hold('deleting')], true), false);
        const begunOnce = hold('deleting', { liftedAt: IN_THE_PERIOD });
        assert.equal(platformHoldsDeletionOf([hold('ended'), begunOnce], true), true);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the reason a return lifts', () => {
    test('of a tenant that came back once and ended again, is the open one', () => {
        const first = hold('ended', {
            liftedAt: new Date('2026-10-20T08:00:00.000Z'),
            liftedBy: 'web:admin@weber.example:app',
        });
        const second = hold('ended');
        assert.equal(openEndedHoldOf([first, second]), second);
        assert.equal(openEndedHoldOf([first]), null);
    });
});

/** Asked by the tenant's administrator, who may take out a subscription. */
const ADMINISTRATOR = {
    timeZone: ZONE,
    now: IN_THE_PERIOD,
    holdsBillingPermission: true,
    mayPay: true,
    isTenantAdministrator: true,
    mayTakeOutSubscription: true,
    exportWired: true,
    deletionDays: new Map([['sub-1', DELETES_ON]]),
    pilotSubscriptions: new Map([['sub-1', false]]),
};
const viewFor = (holds, asked = {}) =>
    tenantAccessViewOf(tenantAccessOf(holds), { ...ADMINISTRATOR, ...asked });
const mayReturn = (holds, asked) => viewFor(holds, asked).mayReturn;

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('whether its view offers the tenant to come back', () => {
    test('to whoever may take out a subscription, while the rule lets it', () => {
        assert.equal(mayReturn([hold('ended')]), true);
        assert.equal(mayReturn([hold('ended'), hold('overdue')]), true);
    });

    test('to nobody else of the tenant', () => {
        assert.equal(mayReturn([hold('ended')], { mayTakeOutSubscription: false }), false);
        assert.equal(mayReturn([hold('ended')], { mayTakeOutSubscription: undefined }), false);
    });

    test('nowhere the rule refuses it', () => {
        assert.equal(mayReturn([hold('ended')], { now: FIRST_MOMENT_OF_THE_DAY }), false);
        assert.equal(mayReturn([hold('ended'), hold('suspended')]), false);
        assert.equal(mayReturn([hold('ended'), hold('deleting')]), false);
        assert.equal(mayReturn([]), false);
        assert.equal(mayReturn([hold('ended')], { deletionDays: new Map() }), false);
    });

    test('to a pilot after its deletion day as well, naming no day', () => {
        const told = viewFor([hold('ended')], {
            pilotSubscriptions: new Map([['sub-1', true]]),
            now: WEEKS_AFTER_THE_DAY,
        });
        assert.equal(told.mayReturn, true);
        assert.equal('returnRefusal' in told, false);
        const [reason] = told.reasons;
        assert.deepEqual([reason.deletesOn, reason.deletionHeld], [null, true]);
    });

    test('to a pilot after the day it names every other refusal, and offers nobody else the way back', () => {
        const asPilot = (holds, asked) =>
            viewFor(holds, {
                pilotSubscriptions: new Map([['sub-1', true]]),
                now: FIRST_MOMENT_OF_THE_DAY,
                ...asked,
            });
        for (const [holds, asked, refusal] of [
            [[hold('ended'), hold('suspended')], {}, 'suspended'],
            [[hold('ended'), hold('deleting')], {}, 'deletion-begun'],
            [[hold('ended')], { contractRuns: true }, 'contract-still-running'],
            [[hold('ended')], { mayTakeOutSubscription: false }, undefined],
        ]) {
            const told = asPilot(holds, asked);
            assert.deepEqual([told.mayReturn, told.returnRefusal], [false, refusal]);
        }
    });

    for (const [what, pilotSubscriptions] of [
        ['the read answered that it cannot tell', new Map([['sub-1', null]])],
        ['nothing answered for the subscription', new Map()],
        ['nothing was asked', undefined],
    ]) {
        test(`where ${what}, from the day on it offers no way back and gives no reason for it`, () => {
            const onTheDay = viewFor([hold('ended')], {
                pilotSubscriptions,
                now: FIRST_MOMENT_OF_THE_DAY,
            });
            assert.equal(onTheDay.mayReturn, false);
            assert.equal('returnRefusal' in onTheDay, false);
            assert.equal(mayReturn([hold('ended')], { pilotSubscriptions }), true, 'before it');
        });
    }
});

// @requirement SC-CANC-036 — A tenant that cannot come back because a contract still runs is told so
describe('a contract that still runs although the subscription ended', () => {
    const running = (holds, options = {}) => refusal(holds, { contractRuns: true, ...options });
    const viewWith = (overrides = {}, holds = [hold('ended')]) =>
        tenantAccessViewOf(tenantAccessOf(holds), {
            timeZone: ZONE,
            now: IN_THE_PERIOD,
            holdsBillingPermission: true,
            mayTakeOutSubscription: true,
            deletionDays: new Map([['sub-1', DELETES_ON]]),
            pilotSubscriptions: new Map([['sub-1', false]]),
            contractRuns: true,
            ...overrides,
        });

    test('keeps the tenant from coming back, and is named last: whatever else holds it says more', () => {
        assert.equal(running([hold('ended')]), 'contract-still-running');
        assert.equal(running([hold('ended')], { contractRuns: false }), null);
        assert.equal(running([hold('ended'), hold('suspended')]), 'suspended');
        assert.equal(running([hold('ended')], { end: null }), 'not-ended');
        assert.equal(
            running([hold('ended')], { now: FIRST_MOMENT_OF_THE_DAY }),
            'deletion-day-reached',
        );
    });

    test('is named to whoever may take out a subscription, in place of the way back', () => {
        const told = viewWith();
        assert.equal(told.mayReturn, false);
        assert.equal(told.returnRefusal, 'contract-still-running');
    });

    test('is left out for anybody else, where the way back is open, and where no end is recorded', () => {
        for (const view of [
            viewWith({ mayTakeOutSubscription: false }),
            viewWith({ contractRuns: false }),
            viewWith({ contractRuns: undefined }),
            viewWith({ deletionDays: new Map() }),
            viewWith({}, [hold('overdue')]),
        ]) {
            assert.equal('returnRefusal' in view, false);
        }
    });

    test('every other refusal is named the same way', () => {
        assert.equal(viewWith({}, [hold('ended'), hold('suspended')]).returnRefusal, 'suspended');
        assert.equal(
            viewWith({ now: FIRST_MOMENT_OF_THE_DAY }).returnRefusal,
            'deletion-day-reached',
        );
    });
});

const RECORDED_AT = new Date('2027-03-31T22:05:00.000Z');

// @requirement SC-PRIV-024 — A tenant is deleted only after its full export was offered in the read-only period
describe('a download of the export belongs to the end it was offered for', () => {
    const download = (downloadedAt) => ({ downloadedAt });

    test('taken the moment the end was recorded, it is that end’s', () => {
        assert.equal(
            downloadBelongsToEnd(download(RECORDED_AT), { recordedAt: RECORDED_AT }),
            true,
        );
    });

    test('taken a moment before, it is not: an earlier end of the subscription offered it', () => {
        const before = new Date(RECORDED_AT.getTime() - 1);
        assert.equal(downloadBelongsToEnd(download(before), { recordedAt: RECORDED_AT }), false);
    });
});
