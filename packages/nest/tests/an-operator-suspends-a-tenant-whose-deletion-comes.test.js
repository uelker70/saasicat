// An operator whose suspension is confirmed does not find that the tenant's
// deletion began at the same moment: the suspension and the beginning of the
// deletion lock the same reason first, so one waits for the other and the one
// that comes second sees the first (`SC-PRIV-030`).
//
// Over the in-memory ports, whose `lockOpen` holds a reason until the
// transaction that took it ends. That PostgreSQL holds it so is asked of both
// shipped adapters in `a-suspension-beside-a-deletion.integration.test.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Reflector } from '@nestjs/core';

import { TenantAccessService } from '../dist/index.js';
import {
    assertADeletionFirstRefusesTheSuspension,
    assertASuspensionFirstHoldsTheDeletion,
} from './helpers/a-suspension-beside-a-deletion.js';
import {
    DAY,
    ENDED_AT,
    LockingHolds,
    aDatabase,
    aSubscriberForEveryTenant,
    ended,
    endedAt,
} from './helpers/tenant-deletion.js';

const TENANT = 't1';
const OPERATOR = 'web:ops@example.com:s1';

const lockingPorts = () => ({ ...aDatabase(), holds: new LockingHolds() });

/**
 * The service over `ports`, told of the ends as the platform tells it, and how
 * many transactions it opened; `transactions: null` is an application without
 * billing.
 */
function accessOver(ports, { transactions = ports.transactions, told = true } = {}) {
    const opened = { count: 0 };
    const counting = transactions && {
        run(work) {
            opened.count += 1;
            return transactions.run(work);
        },
    };
    const access = new TenantAccessService(ports.holds, new Reflector(), null, counting);
    if (told) {
        access.answerEndsFrom({
            exportDeliveredBy: 'platform',
            endsOf: async (tenantId, ids) =>
                (await ports.ends.listFor(ids)).filter((end) => end.tenantId === tenantId),
            endsWithDownloadsOf: async () => [],
            pilotsOf: async () => new Map(),
        });
    }
    return { access, opened };
}

const suspend = (access) => access.suspend(TENANT, 'Chargeback', OPERATOR, DAY);
const openKinds = async (ports) =>
    (await ports.holds.listOpen(TENANT)).map((hold) => hold.kind).sort();

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('a suspension at the moment the deletion begins', () => {
    test('that comes first is found by the run, which waited for it and begins nothing', () =>
        assertASuspensionFirstHoldsTheDeletion({
            ports: lockingPorts(),
            subscribers: aSubscriberForEveryTenant(),
        }));

    test('that comes second waits for the beginning and is refused, and none is recorded', () =>
        assertADeletionFirstRefusesTheSuspension({
            ports: lockingPorts(),
            subscribers: aSubscriberForEveryTenant(),
        }));
});

// @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
describe('what a suspension locks', () => {
    test('of two ended subscriptions, the reason of the one that decides the deletion, and no other', async () => {
        const ports = lockingPorts();
        await endedAt(ports, TENANT, {
            subscriptionId: 'earlier',
            endsAt: new Date('2026-09-30T12:00:00.000Z'),
            deletesOn: '2026-11-01',
        });
        await endedAt(ports, TENANT, {
            subscriptionId: 'later',
            endsAt: ENDED_AT,
            deletesOn: '2026-12-01',
        });
        const locked = [];
        const lockOpen = ports.holds.lockOpen.bind(ports.holds);
        ports.holds.lockOpen = async (id, tx) => {
            const hold = await lockOpen(id, tx);
            locked.push(hold.reference);
            return hold;
        };

        assert.ok(await suspend(accessOver(ports).access));
        assert.deepEqual(locked, ['later']);
    });

    test('where the transaction fails, leaves no suspension behind', async () => {
        const ports = lockingPorts();
        await ended(ports, TENANT);
        ports.transactions.failNext = true;

        await assert.rejects(suspend(accessOver(ports).access), /the transaction failed/);
        assert.deepEqual(await openKinds(ports), ['ended']);
    });

    for (const [what, options, opens] of [
        ['a subscription ended and is billed', {}, 1],
        ['the application bills no tenants', { transactions: null, told: false }, 0],
    ]) {
        test(`where ${what}: recorded once, and a second one finds it there`, async () => {
            const ports = lockingPorts();
            await ended(ports, TENANT);
            const { access, opened } = accessOver(ports, options);

            assert.equal((await suspend(access)).kind, 'suspended');
            assert.equal(opened.count, opens);
            assert.equal(await suspend(access), null);
            assert.deepEqual(await openKinds(ports), ['ended', 'suspended']);
        });
    }

    test('where no subscription ended, or its end is not recorded yet: nothing, since no deletion can begin', async () => {
        const ports = lockingPorts();
        const { access, opened } = accessOver(ports);
        assert.ok(await suspend(access));

        const unrecorded = lockingPorts();
        await ended(unrecorded, TENANT);
        unrecorded.ends.ends.length = 0;
        const second = accessOver(unrecorded);
        assert.ok(await suspend(second.access));

        assert.deepEqual([opened.count, second.opened.count], [0, 0]);
    });
});
