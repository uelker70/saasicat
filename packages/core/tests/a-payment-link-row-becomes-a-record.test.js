// A payment link between its row and its record: only the digest of its token is
// written, and a row no release writes is not read.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import { invoicePaymentLinkColumns, toInvoicePaymentLinkRecord } from '../dist/index.js';

const TOKEN = Buffer.alloc(32, 0xfb).toString('base64url');
const DIGEST = createHash('sha256').update(TOKEN).digest('hex');
const SENT_AT = new Date('2026-12-15T09:00:00.000Z');

const link = {
    invoiceId: 'invoice-1',
    tokenHash: DIGEST,
    sentAt: SENT_AT,
    usableUntil: new Date('2026-12-29T23:00:00.000Z'),
    sentBy: 'operator-1',
};
const after = (ms) => new Date(SENT_AT.getTime() + ms);

/** What a `tokenHash` may not be, each with what it is. */
const NO_DIGESTS = [
    ['the token', TOKEN],
    ['the address it is mailed in', `https://app.example/public/payment-links/${TOKEN}`],
    ['the digest in upper case', DIGEST.toUpperCase()],
    ['a digest one character short', DIGEST.slice(1)],
    ['a digest one character long', `${DIGEST}0`],
    ['a digest and a line break', `${DIGEST}\n`],
    ['a digest with a letter hex does not have', `g${DIGEST.slice(1)}`],
    ['nothing', ''],
];
/** Ends that are not after the link was sent. */
const NO_ENDS = [
    ['at the moment it was sent', SENT_AT],
    ['before it was sent', after(-1)],
    ['at no moment', new Date(Number.NaN)],
];

/** Whether `read` throws an error that names `named` and repeats nothing of `kept`. */
function refuses(read, named, kept) {
    assert.throws(read, (error) => {
        assert.ok(error.message.includes(named), error.message);
        if (kept) assert.ok(!error.message.includes(kept), 'the refusal repeats the value');
        return true;
    });
}

describe('a payment link as it is written', () => {
    test('holds the digest of its token, its time and who sent it, and nothing given beside them', () => {
        const url = `https://app.example/public/payment-links/${TOKEN}`;
        assert.deepEqual(invoicePaymentLinkColumns({ ...link, token: TOKEN, url }), link);
    });

    for (const [what, tokenHash] of NO_DIGESTS) {
        // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
        test(`takes ${what} for no digest, and does not repeat it`, () => {
            const write = () => invoicePaymentLinkColumns({ ...link, tokenHash });
            refuses(write, 'invoice-1', tokenHash);
        });
    }

    for (const [when, usableUntil] of NO_ENDS) {
        test(`does not end ${when}`, () => {
            refuses(() => invoicePaymentLinkColumns({ ...link, usableUntil }), 'invoice-1');
        });
    }

    test('may end a moment after it was sent', () => {
        const usableUntil = after(1);
        assert.deepEqual(
            invoicePaymentLinkColumns({ ...link, usableUntil }).usableUntil,
            usableUntil,
        );
    });
});

describe('a payment link row', () => {
    const row = { id: 'link-1', ...link };

    test('is read as it was written', () => {
        assert.deepEqual(toInvoicePaymentLinkRecord(row), row);
    });

    for (const [what, tokenHash] of NO_DIGESTS) {
        test(`that holds ${what} stops the read and names itself, not the value`, () => {
            const read = () => toInvoicePaymentLinkRecord({ ...row, tokenHash });
            refuses(read, "row 'link-1'", tokenHash);
        });
    }

    for (const [when, usableUntil] of NO_ENDS) {
        test(`that ends ${when} stops the read and names itself`, () => {
            refuses(() => toInvoicePaymentLinkRecord({ ...row, usableUntil }), "row 'link-1'");
        });
    }
});
