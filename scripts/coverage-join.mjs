// The one test of a run that joins the shards of a suite (`coverage-shards.mjs`).
//
// Node's test runner counts only the raw coverage its own processes leave in the
// directory it gives them: it makes a new one for each run, so data that was
// there before cannot distort a report. This process is one of them, and leaves
// the data of the shards beside its own.

import { cpSync } from 'node:fs';
import { test } from 'node:test';

test('leaves the coverage of the shards to the run that counts it', () => {
    cpSync(process.env.SAASICAT_COVERAGE_SHARDS, process.env.NODE_V8_COVERAGE, { recursive: true });
});
