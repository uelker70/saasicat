// What a tenant's users are told of an ended subscription: the last day the
// tenant can still read and the day its data is deleted on, every one of them;
// and whether they can take the export, its administrator alone and only where
// the route serves it — read-only, its end recorded, the export wired. While
// the platform holds the deletion, for a pilot or a suspension, they are told
// neither day: it would be a day that does not come.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { tenantAccessOf, tenantAccessViewOf } from '../dist/index.js';

const UTC = 'UTC';

let ids = 0;
const hold = (kind, reference = null) => ({
    id: `hold-${++ids}`,
    tenantId: 't-1',
    kind,
    reference,
    note: null,
    since: new Date('2026-11-01T09:00:00.000Z'),
    recordedBy: 'job:platform:subscription-ends',
    liftedAt: null,
    liftedBy: null,
});

const ENDED = () => hold('ended', 'sub-1');
const DAYS = new Map([['sub-1', '2026-12-31']]);

/** Asked by the tenant's administrator, the export wired and the end's day read. */
const ADMINISTRATOR = {
    timeZone: UTC,
    now: new Date('2026-12-05T10:00:00.000Z'),
    holdsBillingPermission: false,
    mayPay: false,
    isTenantAdministrator: true,
    exportWired: true,
    deletionDays: DAYS,
    pilotSubscriptions: new Map([['sub-1', false]]),
};

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
describe("whether an ended subscription's deletion is due, by the installation's day", () => {
    /** Whether the deletion on 31 December is due at `now`, read in `timeZone`. */
    const dueAt = (now, timeZone = UTC) =>
        tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            timeZone,
            now: new Date(now),
        }).reasons[0].deletionDue;

    test('the day before the deletion day, it is not due', () => {
        assert.equal(dueAt('2026-12-30T23:59:59.999Z'), false);
    });

    test('on the deletion day itself, it is due', () => {
        assert.equal(dueAt('2026-12-31T00:00:00.000Z'), true);
    });

    test('and after it, while nothing has deleted the data, still due', () => {
        assert.equal(dueAt('2027-02-01T12:00:00.000Z'), true);
    });

    test('where the installation is ahead of UTC, it is due on its own day, while UTC is still on the day before', () => {
        assert.equal(dueAt('2026-12-30T23:30:00.000Z', 'Europe/Berlin'), true);
        assert.equal(dueAt('2026-12-30T23:30:00.000Z', UTC), false);
    });

    test('where the installation is behind UTC, it is not due yet, while UTC is on the day already', () => {
        assert.equal(dueAt('2026-12-31T03:00:00.000Z', 'America/New_York'), false);
        assert.equal(dueAt('2026-12-31T03:00:00.000Z', UTC), true);
    });

    test('every other reason, and an end not recorded yet, says nothing of it', () => {
        const view = tenantAccessViewOf(
            tenantAccessOf([hold('overdue', 'inv-1'), hold('suspended'), hold('ended', 'sub-2')]),
            { ...ADMINISTRATOR, now: new Date('2027-02-01T12:00:00.000Z') },
        );
        assert.deepEqual(
            view.reasons.map((reason) => reason.deletionDue),
            [null, null, null],
        );
    });
});

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
describe('an ended subscription names its days to every user', () => {
    test('the last day the tenant can read, and the day its data is deleted on', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            isTenantAdministrator: false,
        });
        assert.deepEqual(
            view.reasons.map(({ kind, readOnlyUntil, deletesOn }) => [
                kind,
                readOnlyUntil,
                deletesOn,
            ]),
            [['ended', '2026-12-30', '2026-12-31']],
        );
    });

    test('the last day before a deletion on the first of a year is the last of the year before', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            deletionDays: new Map([['sub-1', '2027-01-01']]),
        });
        assert.equal(view.reasons[0].readOnlyUntil, '2026-12-31');
    });

    test('every other reason names no days, even where a day is read under its reference', () => {
        const view = tenantAccessViewOf(
            tenantAccessOf([hold('overdue', 'sub-1'), hold('suspended'), hold('deleting')]),
            ADMINISTRATOR,
        );
        assert.deepEqual(
            view.reasons.map(({ readOnlyUntil, deletesOn }) => [readOnlyUntil, deletesOn]),
            [
                [null, null],
                [null, null],
                [null, null],
            ],
        );
    });

    test('an ended subscription whose end is not recorded yet names no days', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            deletionDays: new Map(),
        });
        assert.deepEqual([view.reasons[0].readOnlyUntil, view.reasons[0].deletesOn], [null, null]);
    });
});

// @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
describe('while the platform holds the deletion, its users are told neither day', () => {
    const PILOT = { ...ADMINISTRATOR, pilotSubscriptions: new Map([['sub-1', true]]) };
    /** What the ended reason says of the deletion. */
    const toldOf = (holds, options) => {
        const { readOnlyUntil, deletesOn, deletionDue, deletionHeld } = tenantAccessViewOf(
            tenantAccessOf(holds),
            options,
        ).reasons.find((reason) => reason.kind === 'ended');
        return { readOnlyUntil, deletesOn, deletionDue, deletionHeld };
    };
    const NO_DAY = { readOnlyUntil: null, deletesOn: null, deletionDue: null, deletionHeld: true };
    const ITS_DAYS = {
        readOnlyUntil: '2026-12-30',
        deletesOn: '2026-12-31',
        deletionDue: false,
        deletionHeld: false,
    };

    test('a pilot: held, and no day, before its day and after it', () => {
        assert.deepEqual(toldOf([ENDED()], PILOT), NO_DAY);
        assert.deepEqual(
            toldOf([ENDED()], { ...PILOT, now: new Date('2027-02-01T12:00:00.000Z') }),
            NO_DAY,
        );
    });

    test('a suspended tenant: held, and no day', () => {
        assert.deepEqual(toldOf([ENDED(), hold('suspended')], ADMINISTRATOR), NO_DAY);
    });

    test('a tenant held by neither, also beside an unpaid invoice: its days, and not held', () => {
        assert.deepEqual(toldOf([ENDED()], ADMINISTRATOR), ITS_DAYS);
        assert.deepEqual(toldOf([ENDED(), hold('overdue', 'inv-1')], ADMINISTRATOR), ITS_DAYS);
    });

    test('another subscription being a pilot holds nothing', () => {
        const options = {
            ...ADMINISTRATOR,
            pilotSubscriptions: new Map([
                ['sub-1', false],
                ['sub-2', true],
            ]),
        };
        assert.deepEqual(toldOf([ENDED()], options), ITS_DAYS);
    });

    for (const [what, pilotSubscriptions] of [
        ['could not be told', new Map([['sub-1', null]])],
        ['was answered for another subscription alone', new Map([['sub-2', false]])],
        ['was not asked', undefined],
    ]) {
        test(`where whether it is a pilot ${what}: held, and no day`, () => {
            assert.deepEqual(toldOf([ENDED()], { ...ADMINISTRATOR, pilotSubscriptions }), NO_DAY);
        });
    }

    test('a pilot whose end is not recorded yet is held as well', () => {
        assert.deepEqual(toldOf([ENDED()], { ...PILOT, deletionDays: new Map() }), NO_DAY);
    });

    test('once the deletion has begun, neither a pilot nor a suspension holds it', () => {
        const holds = [ENDED(), hold('suspended'), hold('deleting')];
        assert.deepEqual(toldOf(holds, PILOT), ITS_DAYS);
    });

    test('every other reason says nothing of it', () => {
        const view = tenantAccessViewOf(
            tenantAccessOf([hold('overdue', 'sub-1'), hold('suspended'), hold('deleting')]),
            PILOT,
        );
        assert.deepEqual(
            view.reasons.map((reason) => reason.deletionHeld),
            [null, null, null],
        );
    });
});

// @requirement SC-PRIV-020 — A tenant's administrator takes its full export, from the platform or the application
describe('the export is offered to the administrator only where the route serves it', () => {
    test('read-only for an ended subscription whose end is recorded, the export wired: offered', () => {
        assert.equal(tenantAccessViewOf(tenantAccessOf([ENDED()]), ADMINISTRATOR).mayExport, true);
    });

    test('to the administrator of a pilot, who is told no day: offered once its end is recorded', () => {
        const pilot = { ...ADMINISTRATOR, pilotSubscriptions: new Map([['sub-1', true]]) };
        const offeredOf = (options) =>
            tenantAccessViewOf(tenantAccessOf([ENDED()]), options).mayExport;
        assert.equal(offeredOf(pilot), true);
        assert.equal(offeredOf({ ...pilot, deletionDays: new Map() }), false);
    });

    test('to a user who is not the administrator: not offered', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            isTenantAdministrator: false,
        });
        assert.equal(view.mayExport, false);
    });

    test('where the application wired no export: not offered', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            exportWired: false,
        });
        assert.equal(view.mayExport, false);
    });

    test('while the end is not recorded yet: not offered', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED()]), {
            ...ADMINISTRATOR,
            deletionDays: new Map(),
        });
        assert.equal(view.mayExport, false);
    });

    test('a suspended tenant whose subscription ended: not offered', () => {
        const view = tenantAccessViewOf(
            tenantAccessOf([ENDED(), hold('suspended')]),
            ADMINISTRATOR,
        );
        assert.equal(view.state, 'suspended');
        assert.equal(view.mayExport, false);
    });

    test('a tenant being deleted whose subscription ended: not offered', () => {
        const view = tenantAccessViewOf(tenantAccessOf([ENDED(), hold('deleting')]), ADMINISTRATOR);
        assert.equal(view.mayExport, false);
    });

    test('read-only for an unpaid invoice alone: not offered', () => {
        const view = tenantAccessViewOf(tenantAccessOf([hold('overdue', 'inv-1')]), ADMINISTRATOR);
        assert.equal(view.state, 'read-only');
        assert.equal(view.mayExport, false);
    });

    test('an open tenant: not offered', () => {
        assert.equal(tenantAccessViewOf(tenantAccessOf([]), ADMINISTRATOR).mayExport, false);
    });

    test('asked without saying who asks, as an untyped caller may: not offered', () => {
        const { isTenantAdministrator: _unsaid, ...asked } = ADMINISTRATOR;
        assert.equal(tenantAccessViewOf(tenantAccessOf([ENDED()]), asked).mayExport, false);
    });
});
