// What the join's dialog does with each invoice written off at the earlier
// subscriber: owed again by default, kept written off with a reason the field
// asks for, kept again by default where an earlier join kept it, and what the
// operator chose carried over a preview shown anew — and the join's
// composable, which shows the preview a refusal carries where it changed.

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ref } from 'vue';
import { INVOICE_WRITE_OFF_REASON_MAX_LENGTH } from '@saasicat/core';

import {
    AdminError,
    SA_MESSAGES,
    changedJoinPreviewOf,
    joinKeepProblemOf,
    joinKeepProblemTextOf,
    joinKeepWrittenOffOf,
    joinWrittenOffChoicesOf,
    joinWrittenOffLinesOf,
    useSubscriberJoin,
} from '../dist/index.js';

const NEVER_KEPT = {
    invoiceId: 'inv-412',
    number: 'R-2026-00412',
    currency: 'EUR',
    amount: 59,
    on: '2026-12-10',
    stillOwed: 0,
    keptBefore: null,
};
const KEPT_BEFORE = {
    invoiceId: 'inv-413',
    number: 'R-2026-00413',
    currency: 'EUR',
    amount: 39,
    on: '2026-11-02',
    stillOwed: 20,
    keptBefore: { reason: 'Discharge granted, AG Köln', joinedAt: '2027-01-01T03:00:00.000Z' },
};

const EN = SA_MESSAGES.en.subscribers.join.writtenOff;
const DE = SA_MESSAGES.de.subscribers.join.writtenOff;

describe('what the dialog chooses for each invoice written off', () => {
    test('none where nothing is written off', () => {
        assert.deepEqual(joinWrittenOffChoicesOf({ writtenOff: [] }), []);
        assert.deepEqual(joinKeepWrittenOffOf([]), []);
    });

    test('one never kept is owed again by default, and the join keeps nothing', () => {
        const choices = joinWrittenOffChoicesOf({ writtenOff: [NEVER_KEPT] });

        assert.deepEqual(choices, [{ invoiceId: 'inv-412', keep: false, reason: '' }]);
        assert.deepEqual(joinKeepWrittenOffOf(choices), []);
    });

    test('one an earlier join kept is kept by default, with the reason given then', () => {
        const choices = joinWrittenOffChoicesOf({ writtenOff: [NEVER_KEPT, KEPT_BEFORE] });

        assert.deepEqual(choices[1], {
            invoiceId: 'inv-413',
            keep: true,
            reason: 'Discharge granted, AG Köln',
        });
        assert.deepEqual(joinKeepWrittenOffOf(choices), [
            { invoiceId: 'inv-413', reason: 'Discharge granted, AG Köln' },
        ]);
    });

    test('a preview shown anew keeps what was chosen for an invoice it still names, drops the rest, and offers a new one by default', () => {
        const chosen = [
            { invoiceId: 'inv-412', keep: true, reason: 'Settled in court' },
            { invoiceId: 'inv-gone', keep: true, reason: 'Paid since' },
        ];

        const anew = joinWrittenOffChoicesOf({ writtenOff: [KEPT_BEFORE, NEVER_KEPT] }, chosen);

        assert.deepEqual(anew, [
            { invoiceId: 'inv-413', keep: true, reason: 'Discharge granted, AG Köln' },
            { invoiceId: 'inv-412', keep: true, reason: 'Settled in court' },
        ]);
        assert.notEqual(anew[1], chosen[0], 'a choice carried over is the same object');
    });
});

describe('an invoice kept written off needs a reason of one line', () => {
    const kept = (reason) => ({ invoiceId: 'inv-412', keep: true, reason });

    for (const [reason, problem] of [
        ['', 'missing'],
        ['   ', 'missing'],
        ['Discharge\tgranted', 'not-one-line'],
        ['x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH + 1), 'too-long'],
    ]) {
        test(`${JSON.stringify(reason.slice(0, 20))}… is ${problem}, and nothing is sent`, () => {
            assert.equal(joinKeepProblemOf(kept(reason)), problem);
            assert.equal(joinKeepWrittenOffOf([kept(reason)]), null);
        });
    }

    test('one of the longest length is sent, trimmed', () => {
        const longest = 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH);

        assert.equal(joinKeepProblemOf(kept(` ${longest} `)), null);
        assert.deepEqual(joinKeepWrittenOffOf([kept(` ${longest} `)]), [
            { invoiceId: 'inv-412', reason: longest },
        ]);
    });

    test('one owed again asks for none, whatever its field held', () => {
        const owedAgain = { invoiceId: 'inv-412', keep: false, reason: '\t' };

        assert.equal(joinKeepProblemOf(owedAgain), null);
        assert.deepEqual(joinKeepWrittenOffOf([owedAgain]), []);
    });

    test('the field says why, in both languages', () => {
        assert.equal(
            joinKeepProblemTextOf('missing', EN),
            'Give a reason to keep the invoice written off.',
        );
        assert.equal(
            joinKeepProblemTextOf('too-long', DE),
            `Der Grund hat höchstens ${INVOICE_WRITE_OFF_REASON_MAX_LENGTH} Zeichen.`,
        );
        assert.equal(joinKeepProblemTextOf(null, EN), null);
    });
});

describe('an invoice written off, in words', () => {
    const write = {
        day: (day) => `[${day}]`,
        dayOfMoment: (iso) => `[day of ${iso}]`,
        money: (amount, currency) => `${amount.toFixed(2)} ${currency}`,
    };

    test('names its number, the amount in its currency and the day', () => {
        assert.deepEqual(joinWrittenOffLinesOf(NEVER_KEPT, EN, write), {
            invoice: 'Invoice R-2026-00412: 59.00 EUR written off on [2026-12-10]',
            stillOwed: null,
            keptBefore: null,
        });
    });

    test('names what it owes beside it and the day and reason an earlier join kept it', () => {
        assert.deepEqual(joinWrittenOffLinesOf(KEPT_BEFORE, DE, write), {
            invoice: 'Rechnung R-2026-00413: 39.00 EUR ausgebucht am [2026-11-02]',
            stillOwed: 'Daneben offen und in jedem Fall geschuldet: 20.00 EUR',
            keptBefore:
                'Bei der Zusammenführung am [day of 2027-01-01T03:00:00.000Z] ausgebucht gelassen: Discharge granted, AG Köln',
        });
    });
});

/** A refusal of the join, as the shell's client throws it. */
const refusal = (code, body) =>
    new AdminError({
        status: 409,
        code,
        body: { code, ...body },
        url: '/api/v1/admin/subscribers/s-new/join',
        method: 'POST',
    });

const CHANGED = { digest: 'b'.repeat(64), writtenOff: [NEVER_KEPT], writtenOffMoving: [] };

describe('a join refused because its preview changed', () => {
    test('carries the preview as it stands now', () => {
        assert.equal(
            changedJoinPreviewOf(refusal('SUBSCRIBER_JOIN_PREVIEW_CHANGED', { preview: CHANGED })),
            CHANGED,
        );
        assert.equal(changedJoinPreviewOf(refusal('SUBSCRIBER_JOIN_PREVIEW_CHANGED', {})), null);
        assert.equal(
            changedJoinPreviewOf(
                refusal('SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT', { preview: CHANGED }),
            ),
            null,
        );
    });

    /** The join of `s-new`, its resource refusing with `error`. */
    function joinRefusedWith(error) {
        const subscribers = {
            list: async () => ({ subscribers: [], next: null }),
            previewJoin: async () => CHANGED,
            join: async () => {
                throw error;
            },
        };
        const ports = {
            notify: () => {},
            mfa: {
                run: async (_title, _invalid, act) => ({ done: true, value: await act('123456') }),
            },
            onJoined: () => {},
        };
        return useSubscriberJoin(ref('s-new'), ref(null), subscribers, ports);
    }

    const INPUT = {
        intoSubscriberId: 's-old',
        reason: 'Returning customer',
        previewDigest: 'a'.repeat(64),
        keepWrittenOff: [],
    };

    test('hands the dialog the preview as it stands now, and says so in words', async () => {
        const join = joinRefusedWith(
            refusal('SUBSCRIBER_JOIN_PREVIEW_CHANGED', { preview: CHANGED }),
        );
        const shown = [];

        await assert.rejects(
            () => join.join(INPUT, (preview) => shown.push(preview)),
            (error) => error.message === SA_MESSAGES.en.subscribers.join.previewChanged,
        );
        assert.deepEqual(shown, [CHANGED]);
    });

    test('passes any other refusal on as it came, and shows nothing anew', async () => {
        const other = refusal('SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT', {});
        const join = joinRefusedWith(other);
        const shown = [];

        await assert.rejects(
            () => join.join(INPUT, (preview) => shown.push(preview)),
            (error) => error === other,
        );
        assert.deepEqual(shown, []);
    });
});
