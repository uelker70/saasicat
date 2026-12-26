// The audit endpoint filters by the kind of entity and not by which one, so the
// page of a plan asks for all of them and keeps its own.

// @requirement SC-PLAN-031 — A plan's page says what happened to it and to its versions

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from 'vue';

import { SUPER_ADMIN_RESOURCES_KEY, usePlanAudit } from '../dist/index.js';

const PLAN = { id: 'pl-1' };
const VERSIONS = [{ id: 'v-1' }, { id: 'v-2' }];
const entry = (id, entity, entityId, day) => ({
    id,
    entity,
    entityId,
    createdAt: `2026-06-0${day}T08:00:00.000Z`,
});

/** The composable below an application whose audit log answers with `list`. */
function auditOf(list) {
    const app = createApp({});
    app.provide(SUPER_ADMIN_RESOURCES_KEY, { get: () => ({ list }) });
    return app.runWithContext(usePlanAudit);
}

const ids = (audit) => audit.entries.value.map(({ id }) => id);

describe('the audit log of one plan', () => {
    const LOG = [
        entry('plan', 'Plan', 'pl-1', 2),
        entry('other plan', 'Plan', 'pl-2', 3),
        entry('of no entity', 'Plan', null, 3),
        entry('first version', 'PlanVersion', 'v-1', 1),
        entry('second version', 'PlanVersion', 'v-2', 4),
        entry('version of another', 'PlanVersion', 'v-9', 5),
    ];

    test('holds the plan and its versions, the newest first', async () => {
        const audit = auditOf(async ({ entity }) => LOG.filter((row) => row.entity === entity));
        await audit.load(PLAN, VERSIONS);
        assert.deepEqual(ids(audit), ['second version', 'plan', 'first version']);
        assert.equal(audit.loading.value, false);
    });

    test('of a plan that was left meanwhile is not shown at the next one', async () => {
        const waiting = [];
        const audit = auditOf(
            ({ entity }) =>
                new Promise((resolve) => {
                    waiting.push(() => resolve(LOG.filter((row) => row.entity === entity)));
                }),
        );
        const left = audit.load(PLAN, VERSIONS);
        const open = audit.load({ id: 'pl-2' }, []);
        for (const answer of waiting.slice(2)) answer();
        await open;
        for (const answer of waiting.slice(0, 2)) answer();
        await left;
        assert.deepEqual(ids(audit), ['other plan']);

        audit.clear();
        assert.deepEqual(ids(audit), []);
    });

    test('that cannot be read is said to be that, not to be empty', async () => {
        const audit = auditOf(async () => {
            throw new Error('no answer');
        });
        await audit.load(PLAN, VERSIONS);
        assert.deepEqual(ids(audit), []);
        assert.equal(audit.loading.value, false);
        assert.equal(audit.unreadable.value, true);

        audit.clear();
        assert.equal(audit.unreadable.value, false);
    });
});
