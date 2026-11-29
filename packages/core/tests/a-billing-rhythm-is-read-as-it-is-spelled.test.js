// @requirement SC-PRIC-106 — A contract is priced only in `MONTHLY` or `YEARLY`, spelled exactly so

// A rhythm is `MONTHLY` or `YEARLY`, spelled so. The rules that price one ask
// whether it is `YEARLY` and answer anything else as a month, so a value outside
// the two is refused rather than priced as either.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BILLING_CYCLES, assertBillingCycle } from '../dist/index.js';

const SUBJECT = 'The contract for tenant t1';

describe('a billing rhythm is read only as it is spelled', () => {
    test('MONTHLY and YEARLY are the rhythms there are, and each is read', () => {
        assert.deepEqual(BILLING_CYCLES, ['MONTHLY', 'YEARLY']);
        for (const cycle of BILLING_CYCLES) {
            assert.doesNotThrow(() => assertBillingCycle(cycle, SUBJECT), cycle);
        }
    });

    for (const [label, value, shown] of [
        ['in lower case', 'yearly', "'yearly'"],
        ['in mixed case', 'Monthly', "'Monthly'"],
        ['empty', '', "''"],
        ['unknown', 'WEEKLY', "'WEEKLY'"],
        ['missing', undefined, 'undefined'],
        ['not a text', 12, '12'],
    ]) {
        test(`a rhythm ${label} is refused, naming what it was asked for in`, () => {
            assert.throws(
                () => assertBillingCycle(value, SUBJECT),
                (error) => {
                    assert.ok(error instanceof RangeError, String(error));
                    assert.equal(
                        error.message,
                        `${SUBJECT} names the billing rhythm ${shown}, which is none of MONTHLY, YEARLY.`,
                    );
                    return true;
                },
            );
        });
    }
});
