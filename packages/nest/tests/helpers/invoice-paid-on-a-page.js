// An invoice somebody can pay on a page at the gateway, over the collecting
// installation in memory: the page as the use of a payment link leaves it, and
// what the gateway reports of it.

import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { Logger } from '@nestjs/common';

import { anInvoiceToCollect } from './invoice-collection.js';
import { collectionReported } from './money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './payments.js';

/** How long the scripted gateway lets a page be paid on. */
const PAYABLE_MS = 24 * 60 * 60_000;

/** Where every page of these tests is; no log line and no audit entry may name it. */
export const PAGE_URL = 'https://gateway.example/pay';

/** What the gateway says of a payment made by card on a page. */
export const paidByCard = (paymentRef, amountCents) => ({
    status: 'succeeded',
    paymentRef,
    amountCents,
    currency: 'EUR',
    paymentMethodType: 'card',
});

/**
 * Opens a page for `invoice` now, and brings it into `status` as the platform
 * does. The payment of one that is pending or paid is `pi_page`.
 */
export async function aPageOf({ pages }, invoice, status = 'OPEN') {
    const now = new Date();
    const opening = await pages.openPage({
        invoiceId: invoice.id,
        gatewayAccount: MAIN_ACCOUNT,
        provider: 'stripe',
        amount: invoice.totalGross,
        currency: invoice.currency,
        at: now,
    });
    assert.ok(opening, 'the premise: no other page of the invoice is live');
    const { id } = opening;
    const paid = { paymentRef: 'pi_page', paymentMethodType: 'card' };
    if (status === 'FAILED') {
        await pages.recordFailed(id, now);
    } else if (status !== 'OPENING') {
        await pages.recordOpened(id, {
            pageRef: `cs_${id}`,
            url: `${PAGE_URL}/${id}`,
            payableUntil: new Date(now.getTime() + PAYABLE_MS),
        });
        if (status === 'ENDED') await pages.resolvePage(id, { status, paymentRef: null }, now);
        else if (status !== 'OPEN') await pages.resolvePage(id, { status, ...paid }, now);
    }
    const page = await pages.findPageByKey(opening.attemptKey);
    assert.equal(page.status, status, 'the premise: the page stands there');
    return page;
}

/**
 * An invoice mailed to a subscriber paying by `method`, with a page of it in
 * `status`, and `reported(outcome)`, which delivers what the gateway says of
 * the page to the callback route.
 */
export async function anInvoiceWithAPage({
    method = 'card',
    status = 'OPEN',
    holds,
    paymentMethodChanges,
} = {}) {
    const installation = await anInvoiceToCollect(method, {
        holds,
        keepsPages: true,
        paymentMethodChanges,
    });
    const page = await aPageOf(installation, installation.invoice, status);
    let events = 0;
    const deliver = (event, account = MAIN_ACCOUNT) =>
        installation.callbacks.handle(account, signedCallback(event));
    return {
        ...installation,
        page,
        deliver,
        reported(outcome, attemptKey = page.attemptKey) {
            events += 1;
            return deliver(collectionReported(`evt_page_${events}`, attemptKey, outcome));
        },
        /** The page as it stands now. */
        async pageNow() {
            return installation.pages.findPageByKey(page.attemptKey);
        },
    };
}

/** Everything handed to a logger from here on in this test, stacks included, in place of the output. */
export function anyLineLogged() {
    const logged = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal']) {
        mock.method(Logger.prototype, level, (...handed) => logged.push(handed.map(String)));
    }
    return logged;
}

/** Every line logged from here on in this test, in place of the output. */
export function recordedLog() {
    const lines = [];
    for (const level of ['log', 'warn', 'error']) {
        mock.method(Logger.prototype, level, (line) => lines.push(`${level}: ${line}`));
    }
    return lines;
}
