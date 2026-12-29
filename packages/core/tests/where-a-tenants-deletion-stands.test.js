// Where a tenant's deletion stands, decided once for the run that deletes it
// and for the pages that show it. The operator reads on the page what the run
// will do on the day, or why it did not; a page that phrased the decision a
// second time would one day say "due" for a tenant the run keeps.
//
// The installation's days are read in its zone: `Europe/Berlin` begins
// 1 December at 23:00 UTC on 30 November.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    TENANT_DELETION_CAPABILITY,
    deletionDayHasCome,
    deletionDayIsWithheld,
    deletionGoesOn,
    deletionHeldBy,
    deletionHeldByTheMark,
    deletionHeldByThePlatform,
    isPlatformDeletionHold,
    isTenantDeletionPlatformFailureCode,
    tenantDeletionStatusOf,
} from '../dist/index.js';

const ZONE = 'Europe/Berlin';
const DELETES_ON = '2026-12-01';
const LEASE_MS = 6 * 60 * 60_000;
const NOW = new Date('2026-12-01T10:00:00.000Z');
const STARTED = new Date('2026-11-30T23:15:00.000Z');
const END = { deletesOn: DELETES_ON };

const MATCHES = { kind: 'matches', identifier: 'ahp-prod' };
const UNMARKED = { kind: 'unmarked', expected: 'ahp-prod' };
const DIFFERS = { kind: 'differs', expected: 'ahp-prod', marked: 'ahp-staging' };
const NOTHING_HOLDS = {
    verdict: MATCHES,
    hasSubscriber: true,
    contractRunsPastEnd: false,
    isPilot: false,
    suspended: false,
    planChangeDue: false,
    accountUnreadable: false,
};

const COMMERCIAL = {
    subscriber: 1,
    contracts: 2,
    charges: 5,
    invoices: 3,
    payments: 3,
    credits: 0,
};
const FAILURE = { step: 'erase', store: 'files', code: 'ECONNRESET', at: STARTED };

/** An open deletion of two stores, the first erased, held by no run. */
function record(overrides = {}) {
    return {
        id: 'deletion-1',
        tenantId: 'tenant-1',
        subscriberId: 'subscriber-1',
        subscriptionId: 'subscription-1',
        subscriptionEndId: 'end-1',
        deletesOn: DELETES_ON,
        exportOfferedFrom: new Date('2026-10-31T12:00:00.000Z'),
        exportBlockedBySuspension: false,
        heldPastDay: null,
        byOperator: null,
        keep: [],
        commercialBefore: COMMERCIAL,
        commercialAfter: null,
        startedAt: STARTED,
        claimedAt: null,
        attempts: 0,
        lastFailure: null,
        halt: null,
        resumptions: [],
        closedAt: null,
        stores: [
            { store: 'notes-data', position: 0, countedAt: STARTED, counts: [], erasedAt: STARTED },
            { store: 'files', position: 1, countedAt: STARTED, counts: [], erasedAt: null },
        ],
        ...overrides,
    };
}

function statusOf({ end = END, deletion = null, holds = NOTHING_HOLDS, now = NOW } = {}) {
    return tenantDeletionStatusOf({
        end,
        record: deletion,
        holds,
        now,
        timeZone: ZONE,
        leaseMs: LEASE_MS,
    });
}

/** `at` moved by `ms`. */
function shifted(at, ms) {
    return new Date(at.getTime() + ms);
}

test('the operator view of a deletion is announced as one capability', () => {
    assert.equal(TENANT_DELETION_CAPABILITY, 'deletions.read');
});

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('a deletion not begun waits for its day in the installation', () => {
    for (const { now, kind } of [
        { now: new Date('2026-11-30T22:59:59.999Z'), kind: 'scheduled' },
        { now: new Date('2026-11-30T23:00:00.000Z'), kind: 'due' },
    ]) {
        test(`at ${now.toISOString()} it is ${kind}`, () => {
            assert.equal(statusOf({ now }).kind, kind);
        });
    }

    test('nothing to show for a tenant with neither an end nor a record', () => {
        assert.equal(statusOf({ end: null }), null);
    });

    for (const [today, hasCome] of [
        ['2026-11-30', false],
        ['2026-12-01', true],
        ['2026-12-02', true],
    ]) {
        test(`its day has ${hasCome ? '' : 'not '}come on ${today}`, () => {
            assert.equal(deletionDayHasCome(END, today), hasCome);
        });
    }
});

// @requirement SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own
describe('what holds a due deletion before it begins', () => {
    test('an unmarked database holds it on its day, naming what the process expects', () => {
        assert.deepEqual(statusOf({ holds: { ...NOTHING_HOLDS, verdict: UNMARKED } }), {
            kind: 'halted',
            deletesOn: DELETES_ON,
            heldBy: [{ reason: 'installation-unmarked', expected: 'ahp-prod' }],
        });
    });

    test('a database marked for another installation names both identifiers', () => {
        assert.deepEqual(statusOf({ holds: { ...NOTHING_HOLDS, verdict: DIFFERS } }).heldBy, [
            { reason: 'installation-differs', expected: 'ahp-prod', marked: 'ahp-staging' },
        ]);
    });

    test('before its day it is scheduled, with what would hold it were the day today', () => {
        assert.deepEqual(
            statusOf({
                holds: { ...NOTHING_HOLDS, verdict: UNMARKED },
                now: new Date('2026-11-20T10:00:00.000Z'),
            }),
            {
                kind: 'scheduled',
                deletesOn: DELETES_ON,
                wouldBeHeldBy: [{ reason: 'installation-unmarked', expected: 'ahp-prod' }],
            },
        );
    });

    test('before its day with nothing that would hold it, the forecast is empty', () => {
        assert.deepEqual(statusOf({ now: new Date('2026-11-20T10:00:00.000Z') }), {
            kind: 'scheduled',
            deletesOn: DELETES_ON,
            wouldBeHeldBy: [],
        });
    });

    test('every reason that holds is named, in the order the run asks them', () => {
        assert.deepEqual(
            deletionHeldBy({
                verdict: UNMARKED,
                hasSubscriber: false,
                contractRunsPastEnd: true,
                isPilot: true,
                suspended: true,
                planChangeDue: true,
                accountUnreadable: true,
            }),
            [
                { reason: 'installation-unmarked', expected: 'ahp-prod' },
                { reason: 'no-subscriber' },
                { reason: 'contract-runs-past-end' },
                { reason: 'pilot' },
                { reason: 'suspended' },
                { reason: 'plan-change-due' },
                { reason: 'account-unreadable' },
            ],
        );
    });

    for (const { name, holds, heldBy } of [
        {
            name: 'a tenant without a subscriber',
            holds: { ...NOTHING_HOLDS, hasSubscriber: false },
            heldBy: [{ reason: 'no-subscriber' }],
        },
        {
            name: 'a tenant whose contract runs past the end',
            holds: { ...NOTHING_HOLDS, contractRunsPastEnd: true },
            heldBy: [{ reason: 'contract-runs-past-end' }],
        },
    ]) {
        test(`${name} is held by that alone`, () => {
            assert.deepEqual(statusOf({ holds }), {
                kind: 'halted',
                deletesOn: DELETES_ON,
                heldBy,
            });
        });
    }

    test('a marked database, a subscriber and no contract past the end leave it due', () => {
        assert.deepEqual(statusOf(), { kind: 'due', deletesOn: DELETES_ON });
        assert.deepEqual(deletionHeldBy(NOTHING_HOLDS), []);
    });

    test('the mark alone holds where the database is not the installation’s, and names why', () => {
        assert.equal(deletionHeldByTheMark(MATCHES), null);
        assert.deepEqual(deletionHeldByTheMark(UNMARKED), {
            reason: 'installation-unmarked',
            expected: 'ahp-prod',
        });
        assert.deepEqual(deletionHeldByTheMark(DIFFERS), {
            reason: 'installation-differs',
            expected: 'ahp-prod',
            marked: 'ahp-staging',
        });
    });
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
// @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
describe('the platform itself holds the deletion of a pilot, of a suspended tenant and over a due change', () => {
    for (const { name, held, heldBy } of [
        { name: 'a pilot', held: { isPilot: true }, heldBy: ['pilot'] },
        {
            name: 'a tenant of which it is not known whether it is a pilot',
            held: { isPilot: null },
            heldBy: ['pilot-unknown'],
        },
        { name: 'a suspended tenant', held: { suspended: true }, heldBy: ['suspended'] },
        {
            name: 'a suspended pilot',
            held: { isPilot: true, suspended: true },
            heldBy: ['pilot', 'suspended'],
        },
        {
            name: 'a suspended tenant that may be a pilot',
            held: { isPilot: null, suspended: true },
            heldBy: ['pilot-unknown', 'suspended'],
        },
        {
            name: 'a tenant whose change of plan is due',
            held: { planChangeDue: true },
            heldBy: ['plan-change-due'],
        },
        {
            name: 'a suspended pilot whose change of plan is due',
            held: { isPilot: true, suspended: true, planChangeDue: true },
            heldBy: ['pilot', 'suspended', 'plan-change-due'],
        },
        {
            name: 'a tenant whose account cannot be read',
            held: { accountUnreadable: true },
            heldBy: ['account-unreadable'],
        },
    ]) {
        const holds = { ...NOTHING_HOLDS, ...held };
        const reasons = heldBy.map((reason) => ({ reason }));

        test(`${name}: scheduled until its day, with what would hold it`, () => {
            assert.deepEqual(statusOf({ holds, now: new Date('2026-11-30T22:59:59.999Z') }), {
                kind: 'scheduled',
                deletesOn: DELETES_ON,
                wouldBeHeldBy: reasons,
            });
        });

        test(`${name}: halted from the first moment of its day, and as long as that holds`, () => {
            for (const now of ['2026-11-30T23:00:00.000Z', '2027-02-01T10:00:00.000Z']) {
                assert.deepEqual(
                    statusOf({ holds, now: new Date(now) }),
                    { kind: 'halted', deletesOn: DELETES_ON, heldBy: reasons },
                    now,
                );
            }
        });

        test(`${name}: a deletion that has begun goes on`, () => {
            const deletion = record({ claimedAt: shifted(NOW, -60_000) });
            assert.equal(statusOf({ deletion, holds }).kind, 'running');
        });

        test(`${name}: the platform's own holds are named alone`, () => {
            assert.deepEqual(deletionHeldByThePlatform(holds), heldBy);
        });
    }

    test('neither a pilot nor suspended, with no change due and an account to read, the platform holds nothing', () => {
        assert.deepEqual(deletionHeldByThePlatform(NOTHING_HOLDS), []);
    });

    test('each of them is a hold it found; what it cannot tell, a pilot or the account, is none', () => {
        assert.deepEqual(
            ['pilot', 'pilot-unknown', 'suspended', 'plan-change-due', 'account-unreadable'].filter(
                isPlatformDeletionHold,
            ),
            ['pilot', 'suspended', 'plan-change-due'],
        );
    });
});

// @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
describe('whether a tenant is told its deletion day', () => {
    for (const { name, held, withheld } of [
        { name: 'one nothing holds', held: {}, withheld: false },
        { name: 'a pilot', held: { isPilot: true }, withheld: true },
        { name: 'one that may be a pilot', held: { isPilot: null }, withheld: true },
        { name: 'a suspended one', held: { suspended: true }, withheld: true },
        {
            // The next run deletes it once the change is made, with nobody
            // deciding anything in between.
            name: 'one whose change of plan is due',
            held: { planChangeDue: true },
            withheld: false,
        },
        {
            name: 'one whose account cannot be read',
            held: { accountUnreadable: true },
            withheld: false,
        },
        {
            name: 'a pilot whose change of plan is due',
            held: { isPilot: true, planChangeDue: true },
            withheld: true,
        },
    ]) {
        test(`${name} is ${withheld ? 'told none' : 'told the day'}`, () => {
            assert.equal(deletionDayIsWithheld({ ...NOTHING_HOLDS, ...held }), withheld);
        });
    }
});

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('a begun deletion stands where its record says', () => {
    test('a run holding a fresh claim is erasing, counting the stores done', () => {
        const claimedAt = shifted(NOW, -60_000);
        assert.deepEqual(statusOf({ deletion: record({ claimedAt }) }), {
            kind: 'running',
            deletesOn: DELETES_ON,
            startedAt: STARTED,
            storesErased: 1,
            storesTotal: 2,
            lastFailure: null,
        });
    });

    for (const { name, claimedAt, kind } of [
        {
            name: 'exactly one lease ago is still held',
            claimedAt: shifted(NOW, -LEASE_MS),
            kind: 'running',
        },
        {
            name: 'one millisecond more has gone stale',
            claimedAt: shifted(NOW, -LEASE_MS - 1),
            kind: 'retrying',
        },
        { name: 'none at all after a failure', claimedAt: null, kind: 'retrying' },
    ]) {
        test(`a claim ${name}: ${kind}`, () => {
            const deletion = record({ claimedAt, attempts: 3, lastFailure: FAILURE });
            assert.equal(statusOf({ deletion }).kind, kind);
        });
    }

    test('a deletion retried names its attempts and the failure it met last', () => {
        const deletion = record({ attempts: 3, lastFailure: FAILURE });
        assert.deepEqual(statusOf({ deletion }), {
            kind: 'retrying',
            deletesOn: DELETES_ON,
            startedAt: STARTED,
            attempts: 3,
            lastFailure: FAILURE,
        });
    });

    test('begun, held by no run and failed nowhere, it waits for the next run as under way', () => {
        assert.equal(statusOf({ deletion: record() }).kind, 'running');
    });

    test('a call that timed out keeps its claim, and the deletion is under way with that failure', () => {
        const timedOut = { ...FAILURE, code: 'timeout' };
        const deletion = record({ claimedAt: shifted(NOW, -60_000), lastFailure: timedOut });
        const status = statusOf({ deletion });
        assert.equal(status.kind, 'running');
        assert.deepEqual(status.lastFailure, timedOut);
    });

    test('a store that took the commercial record along halts it, naming the store and the parts', () => {
        const deletion = record({
            claimedAt: shifted(NOW, -60_000),
            commercialAfter: { ...COMMERCIAL, invoices: 2 },
            lastFailure: {
                step: 'guard',
                store: 'notes-data',
                code: 'commercial-record-lost',
                at: STARTED,
            },
            halt: 'commercial-record-lost',
        });
        assert.deepEqual(statusOf({ deletion }), {
            kind: 'halted',
            deletesOn: DELETES_ON,
            heldBy: [{ reason: 'commercial-record-lost', store: 'notes-data', lost: ['invoices'] }],
        });
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a halt after a loss was accepted names what is missing beyond it, not what was accepted', () => {
        const accepted = { ...COMMERCIAL, invoices: COMMERCIAL.invoices - 1 };
        const deletion = record({
            commercialAfter: { ...accepted, payments: accepted.payments - 1 },
            resumptions: [{ at: STARTED, lossAccepted: { reason: 'Agreed', counts: accepted } }],
            lastFailure: {
                step: 'guard',
                store: 'files',
                code: 'commercial-record-lost',
                at: STARTED,
            },
            halt: 'commercial-record-lost',
        });
        assert.deepEqual(statusOf({ deletion }).heldBy, [
            { reason: 'commercial-record-lost', store: 'files', lost: ['payments'] },
        ]);
    });

    test('a kept halt on a database whose mark does not match names the mark first, then the halt', () => {
        const deletion = record({
            claimedAt: shifted(NOW, -60_000),
            commercialAfter: { ...COMMERCIAL, invoices: 2 },
            lastFailure: {
                step: 'guard',
                store: 'notes-data',
                code: 'commercial-record-lost',
                at: STARTED,
            },
            halt: 'commercial-record-lost',
        });
        assert.deepEqual(statusOf({ deletion, holds: { ...NOTHING_HOLDS, verdict: UNMARKED } }), {
            kind: 'halted',
            deletesOn: DELETES_ON,
            heldBy: [
                { reason: 'installation-unmarked', expected: 'ahp-prod' },
                { reason: 'commercial-record-lost', store: 'notes-data', lost: ['invoices'] },
            ],
        });
    });

    test('a mark that does not match holds an open deletion before its next store', () => {
        const deletion = record({ claimedAt: shifted(NOW, -60_000) });
        assert.deepEqual(statusOf({ deletion, holds: { ...NOTHING_HOLDS, verdict: DIFFERS } }), {
            kind: 'halted',
            deletesOn: DELETES_ON,
            heldBy: [
                { reason: 'installation-differs', expected: 'ahp-prod', marked: 'ahp-staging' },
            ],
        });
    });

    test('a subscriber or a contract asked before the beginning holds nothing once it began', () => {
        const deletion = record({ claimedAt: shifted(NOW, -60_000) });
        const holds = { ...NOTHING_HOLDS, hasSubscriber: false, contractRunsPastEnd: true };
        assert.equal(statusOf({ deletion, holds }).kind, 'running');
    });

    test('a closed deletion is done, also once no end holds its tenant any more', () => {
        const closedAt = shifted(STARTED, 26 * 60_000);
        assert.deepEqual(statusOf({ end: null, deletion: record({ closedAt }) }), {
            kind: 'deleted',
            deletesOn: DELETES_ON,
            closedAt,
        });
    });

    for (const [name, overrides, goesOn] of [
        ['an open deletion', {}, true],
        ['a halted one', { halt: 'commercial-record-lost' }, false],
        ['a closed one', { closedAt: NOW }, false],
    ]) {
        test(`a run ${goesOn ? 'goes on with' : 'leaves'} ${name}`, () => {
            assert.equal(deletionGoesOn(record(overrides)), goesOn);
        });
    }
});

describe("a failure's code says whether the platform found the fault itself", () => {
    for (const code of [
        'timeout',
        'invalid-counts',
        'stores-changed',
        'tenant-id-invalid',
        'unknown',
    ]) {
        test(`${code} is the platform's`, () => {
            assert.equal(isTenantDeletionPlatformFailureCode(code), true);
        });
    }

    for (const code of ['ECONNRESET', 'Timeout', 'stores-changed ', '']) {
        test(`${JSON.stringify(code)} is the application's`, () => {
            assert.equal(isTenantDeletionPlatformFailureCode(code), false);
        });
    }
});
