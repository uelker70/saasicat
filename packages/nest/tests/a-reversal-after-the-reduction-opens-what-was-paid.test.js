// A payment the bank takes back after its subscriber was reduced to what its
// documents need. What was written off beside the payment stays written off
// with its reason (`SC-PRIC-125`), only what the payment settled is owed again,
// and with the contact data and the payment method gone (`SC-PRIV-032`) nobody
// is written to and nothing is collected: the operator writes it off.
//
// Over the services and the stores in memory the persistence contract holds
// both adapters to.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents } from '@saasicat/core';

import { FIRST_RUN, after, clockAt, clockFrom, quietLog } from './helpers/invoice-collection.js';
import { OPERATOR, REASON, writeOffsOver } from './helpers/invoice-write-offs.js';
import { reversalReported } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';
import { LATER, UNLINKED, aFormerCustomer } from './helpers/subscriber-shrinks.js';

const WRITTEN_OFF_AT = after(UNLINKED, { days: 1 });
const REVERSED_AT = after(LATER, { days: 1 });

/** Writes off `owed` of the former customer's invoice at `at`. */
async function writeOff(installation, owed, at) {
    clockAt(at);
    await writeOffsOver(installation).writeOff(
        installation.invoice.id,
        { reason: REASON, shownOwed: owed },
        OPERATOR,
        at,
    );
}

/**
 * A former customer whose card paid 20 of its invoice, the rest written off,
 * reduced once the payment could not be taken back any more — and the 20
 * taken back by the bank all the same, after that.
 */
async function reducedAndThenReversed() {
    quietLog();
    const installation = await aFormerCustomer({ brings: 20 });
    const { invoice, collections, run } = installation;
    const rest = (toCents(invoice.totalGross) - 2000) / 100;
    await writeOff(installation, rest, WRITTEN_OFF_AT);
    assert.equal((await run()).shrunk, 1, 'the premise: reduced');
    assert.equal((await installation.kept()).invoiceEmail, null, 'the premise: no address');
    clockAt(REVERSED_AT);
    await installation.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            reversalReported('evt_r1', collections.attempts[0].attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents: 2000,
            }),
        ),
    );
    return { ...installation, rest };
}

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a payment taken back after its subscriber was reduced', () => {
    clockFrom(FIRST_RUN);

    test('opens what it settled alone, writes to nobody and collects nothing', async () => {
        const installation = await reducedAndThenReversed();
        const { invoice, payments, gateway, mail, rest } = installation;
        const [toldBefore, collectedBefore] = [mail.told.length, gateway.collections.length];

        for (const days of [1, 2]) {
            await installation.collect(clockAt(after(REVERSED_AT, { days })));
        }

        assert.deepEqual(
            [payments.stillOwes(invoice.id), payments.pursuedBy(invoice.id)],
            [true, 20],
        );
        assert.deepEqual(
            (await payments.listWriteOffs([invoice.id])).map((each) => [
                each.kind,
                each.amount,
                each.reason,
            ]),
            [['WRITE_OFF', rest, REASON]],
        );
        assert.deepEqual(
            [mail.told.length, gateway.collections.length],
            [toldBefore, collectedBefore],
        );
    });

    test('is written off by the operator as an entry of its own beside the earlier one', async () => {
        const installation = await reducedAndThenReversed();
        const { invoice, payments, rest } = installation;

        await writeOff(installation, 20, after(REVERSED_AT, { days: 2 }));

        assert.equal(payments.pursuedBy(invoice.id), 0);
        assert.deepEqual(
            (await payments.listWriteOffs([invoice.id])).map((each) => each.amount),
            [rest, 20],
        );
    });
});
