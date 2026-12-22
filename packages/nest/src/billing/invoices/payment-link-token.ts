// The token of a payment link: what is made of random bits, mailed, and kept as
// its digest alone (`SC-SEC-021`).

import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits. */
const TOKEN_BYTES = 32;

/** The characters base64url writes `TOKEN_BYTES` in, without padding. */
const TOKEN_LENGTH = 43;

/** A token nobody can guess, as a path segment of an address writes it. */
export function newPaymentLinkToken(): string {
    return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** All that is kept of a token: its SHA-256, lower-case hex. */
export function paymentLinkDigestOf(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

/** Whether `text` is written as a token is, so that a link may be looked for by it. */
export function isPaymentLinkToken(text: string): boolean {
    return text.length === TOKEN_LENGTH && /^[\w-]+$/.test(text);
}
