// The import of a plan version through this adapter: it supersedes one version
// and writes the next, or does neither.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database: it
// drops and recreates the `public` schema.

// @requirement SC-PLAN-033 — An imported version takes the place of the one on sale whole, or not at all

import { after, before, test } from 'node:test';
import { asc } from 'drizzle-orm';

import { DrizzlePlanCatalogImportSink, saasicatSchema } from '../../dist/index.js';
import { assertAnImportedVersionIsWrittenWhole } from '../../../nest/tests/helpers/an-imported-version-is-written-whole.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

let pool;
let db;
before(async () => {
    ({ pool, db } = await openDisposableDatabase({ max: 2 }));
});
after(() => pool.end());

test('an import supersedes the version on sale and writes the next, or does neither', () => {
    const { planVersions } = saasicatSchema;
    return assertAnImportedVersionIsWrittenWhole(new DrizzlePlanCatalogImportSink(db), () =>
        db.select().from(planVersions).orderBy(asc(planVersions.version)),
    );
});
