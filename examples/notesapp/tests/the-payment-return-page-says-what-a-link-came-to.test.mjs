// The page of the notes app's web client a payment link leads back to: what it
// says for each state the platform and the payment provider's page send. The
// texts are a file without a framework, read here as the client reads it.

// @requirement SC-COMP-014 — The example application is kept in step with the platform

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { paymentReturnText } from '../web/src/payment-return.ts';

const STATES = ['paid', 'pending', 'not-payable', 'unavailable', 'completed', 'cancelled'];

/** What the page shows for `state`, as one text. */
const saidFor = (state) => Object.values(paymentReturnText(state)).join(' ');

describe('the payment return page', () => {
    const withoutAState = saidFor(undefined);

    test('says something of its own for every state', () => {
        const said = new Set(STATES.map(saidFor));

        assert.equal(said.size, STATES.length);
        assert.ok(!said.has(withoutAState));
    });

    test('says that an invoice is paid only where it is', () => {
        for (const state of STATES) {
            assert.equal(/\bis paid\b/.test(saidFor(state)), state === 'paid', state);
        }
    });

    for (const state of [null, '', 'PAID', 'constructor', ['paid', 'pending']]) {
        test(`sends whoever opens it with ${JSON.stringify(state)} to the link in the mail`, () => {
            assert.equal(saidFor(state), withoutAState);
        });
    }
});
