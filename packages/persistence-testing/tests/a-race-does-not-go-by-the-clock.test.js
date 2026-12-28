// What the contract says of two calls that meet at a lock does not depend on
// how fast the machine is.
//
// A scenario that shows a call going on beside a lock has to stay green on a
// store that is slow, and one that shows a call waiting has to stay red on a
// store without locks, however late that call arrives. Both run here against
// the in-memory harness made slow, lock-free or locking on purpose: PostgreSQL
// is a correct store, and a correct store cannot show that a wrong one is
// refused.

// @requirement SC-COMP-011 — Every data-access implementation is held to the same executable contract

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { runTestFile } from './support/tap.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/contract-on-a-slow-store.js', import.meta.url));

const ANSWER_BEFORE_THE_PAYMENT = 'answer recorded before the payment names the page';
const ONE_TENANT_LOCKED_TWICE =
    'findByTenantIdLocked serializes concurrent transactions on the same tenant';
const BOOKING_THEN_LOCK =
    'a transaction that locks the subscription after a booking was written under the lock reads it';
const LOCK_THEN_BOOKING =
    'a booking asked for while another transaction holds the subscription lands only after it lets go';

/** Far above what a run takes: a scenario that never ends is failed rather than waited for. */
const RUN_LIMIT_MS = 120_000;

/** The scenarios in which a call goes on beside a lock. */
const GOES_ON = [
    ANSWER_BEFORE_THE_PAYMENT,
    'while an account is held, a charge is written to it and another account is free',
    'two tenants locking their subscriptions at once do not wait for each other',
    'a booking that only names a locked subscription is written without waiting for the lock',
    'a promo redemption that only names a locked subscription is recorded without waiting for the lock',
];

/** The scenarios whose second call is asked for only once the first has written. */
const FIRST_COMES_FIRST = [
    'two events confirming one session at once end with one claim',
    'two subscribers confirming one reference at once',
    'a refund waits for one still being recorded, and then finds the credits it took',
];

/** The scenarios in which a call waits for a lock. */
const WAITS = [
    ONE_TENANT_LOCKED_TWICE,
    BOOKING_THEN_LOCK,
    LOCK_THEN_BOOKING,
    'the turn of one account is held until its transaction ends',
    'an attempt is started in the invoice’s turn',
    'a planned attempt is taken up in the invoice’s turn',
    'answer recorded once the payment names the page',
    'a write of the locked subscription itself waits for the lock',
    'a write that read the subscriber before a join waits for it, and is refused',
    'a reduction that begins or closes while a join holds its subscriber waits for the join',
    'a conversion and a release racing for one hold count it once',
    'two corrections at once each record the value the other left behind',
    'two checks of one number recorded at once leave the later-dated one counting',
    'two changes of the country at once each record the value the other left behind',
    'a delivery that meets a claim still open waits for it, and answers by its outcome',
    'a failure still being recorded while the run decides about a lost request is found',
    'of several pages opened for one invoice at once, without its turn, one is',
    'a payment event meeting the cancellation of the replacement settles the invoice that stands',
    'two cancellations of an invoice at the same moment: one is written, the other is refused',
    'of a lift and a beginning that lock one reason, the second sees it lifted',
    'a lift of a reason locked with every reason of its tenant waits, and finds it lifted',
    // Both writes that open a period run these two, so each is named with its own.
    ...[
        'the first period of a booking made without one',
        'the next period of a booking whose period is over',
    ].flatMap((period) => [
        `${period} is not opened beside a transaction that opened it and commits first`,
        `${period} is opened beside a transaction that opened it and rolls back`,
    ]),
    ...FIRST_COMES_FIRST,
];

/** Runs `scenarios` against the store of `shape`; each has to be found. */
function run(shape, scenarios) {
    const result = runTestFile(FIXTURE, {
        args: scenarios.map((title) => `--test-name-pattern=${title}`),
        env: { CONTRACT_STORE: shape },
        timeout: RUN_LIMIT_MS,
    });
    assert.equal(result.pass + result.fail, scenarios.length, result.output);
    assert.equal(result.skip, 0, result.output);
    return result;
}

/** How many lines of `output` hold `text`. */
const linesWith = (output, text) => output.split('\n').filter((line) => line.includes(text)).length;

describe('a call that goes on beside a lock', () => {
    test('is found to go on where it is slow', () => {
        const { fail, output } = run('late', GOES_ON);
        assert.equal(fail, 0, output);
    });

    test('is failed where it lands only once the lock is let go, naming the limit', () => {
        const { fail, output } = run('answerWaits', [ANSWER_BEFORE_THE_PAYMENT]);
        assert.equal(fail, 1, output);
        assert.match(output, /did not land within 2000 ms/);
    });
});

describe('a call that waits for a lock', () => {
    for (const [arrives, shape] of [
        ['at once', 'unlocked'],
        ['late', 'late'],
    ]) {
        test(`is found not to wait on a store without locks, where it arrives ${arrives}`, () => {
            const { fail, output } = run(shape, WAITS);
            assert.equal(fail, WAITS.length, output);
            assert.equal(linesWith(output, 'did not wait: it ended'), WAITS.length, output);
        });
    }

    test('that fails is reported as the failure it is', () => {
        const { fail, output } = run('besideFails', [ONE_TENANT_LOCKED_TWICE]);
        assert.equal(fail, 1, output);
        assert.match(output, /failed instead of waiting: Error: no second connection/);
        assert.doesNotMatch(output, /did not wait: it ended/);
    });

    test('is found to wait on a store that locks its rows, however late it asks', () => {
        const { fail, output } = run('locksRows', [ONE_TENANT_LOCKED_TWICE]);
        assert.equal(fail, 0, output);
    });

    test('is found to wait where the harness cannot say so before the lock is let go', () => {
        const { fail, output } = run('locksRowsAndSaysSoTooLate', [ONE_TENANT_LOCKED_TWICE]);
        assert.equal(fail, 0, output);
    });

    test('ends the hold as soon as the harness says that it waits', () => {
        const { fail, output } = run('locksRowsAndSaysSo', [
            ONE_TENANT_LOCKED_TWICE,
            BOOKING_THEN_LOCK,
            LOCK_THEN_BOOKING,
        ]);
        assert.equal(fail, 0, output);
        // Once a scenario, and twice where it runs two rounds.
        assert.equal(linesWith(output, 'told of a wait'), 4, output);
    });
});

describe('a call asked for once the first has written', () => {
    test('comes second, however late the first writes', () => {
        const { fail, output } = run('firstLate', FIRST_COMES_FIRST);
        assert.equal(fail, 0, output);
    });
});
