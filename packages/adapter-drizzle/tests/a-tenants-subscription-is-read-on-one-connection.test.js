// A tenant's subscription and the version it is bound to are two statements.
// Handed a transaction, both run on it: one beside it would answer from before
// what the transaction wrote, and an installation that confines a request to
// its tenant refuses it. The persistence contract sees only the first, since
// the version it reads is committed long before.

// @requirement SC-COMP-010 — An integrator's own data access translates; it does not decide

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';

import { DrizzleSubscriptionUsageAdapter, saasicatSchema } from '../dist/index.js';

/** A row of `table` as the driver hands it over: `values` by name, the rest empty. */
const rowOf = (table, values) =>
    Object.keys(getTableColumns(table)).map((column) => values[column] ?? null);

test('the subscription and its version are both read on the transaction', async () => {
    const statements = [];
    const tx = drizzle(async (sql) => {
        statements.push(/from "(\w+)"/.exec(sql)?.[1]);
        const row = sql.includes('from "subscriptions"')
            ? rowOf(saasicatSchema.subscriptions, { id: 'sub-1', planVersionId: 'pv-1' })
            : rowOf(saasicatSchema.planVersions, { id: 'pv-1', planId: 'STARTER', features: [] });
        return { rows: [row] };
    });
    // Nothing can be asked of the connection beside the transaction.
    const besideIt = {};

    const usage = await new DrizzleSubscriptionUsageAdapter(besideIt).findForTenant('t1', tx);

    assert.equal(usage?.planVersion?.planId, 'STARTER');
    assert.deepEqual(statements, ['subscriptions', 'plan_versions']);
});
