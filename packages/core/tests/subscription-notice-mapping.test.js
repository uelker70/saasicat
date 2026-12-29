// Reading a subscriber notice back: the record is what a subscriber is later
// shown they were told, so a row nobody can read stops at the read and names
// itself rather than reaching the page as something it is not.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { addOnEndedByChangeSubjectOf, toSubscriptionNoticeRecord } from '../dist/index.js';

const ROW = {
    id: 'n-1',
    tenantId: 't1',
    subscriptionId: 'sub-1',
    kind: 'version-offered',
    subject: 'pv-2',
    content: { kind: 'version-offered' },
    createdAt: new Date('2026-10-15T09:00:00.000Z'),
    claimedAt: null,
    deliveredAt: null,
    recipients: null,
    channel: null,
    recipientCount: null,
    recipientsForgottenAt: null,
};
const DELIVERED = {
    ...ROW,
    deliveredAt: new Date('2026-10-15T09:00:01.000Z'),
    recipients: ['admin@example.com'],
    channel: 'email',
    recipientCount: 1,
};

// @requirement SC-SUB-023 — Every notice to a subscriber is recorded: once, with when and to whom it went
describe('a notice read back', () => {
    test('not yet delivered carries no delivery', () => {
        assert.equal(toSubscriptionNoticeRecord(ROW).delivery, null);
    });

    test('delivered carries to whom and how, and nobody where nobody was told', () => {
        assert.deepEqual(toSubscriptionNoticeRecord(DELIVERED).delivery, {
            recipients: ['admin@example.com'],
            channel: 'email',
        });
        assert.deepEqual(toSubscriptionNoticeRecord({ ...DELIVERED, recipients: [] }).delivery, {
            recipients: [],
            channel: 'email',
        });
    });

    test('whose recipients were forgotten keeps how many it went to, and since when', () => {
        const forgottenAt = new Date('2026-12-01T00:15:00.000Z');
        const record = toSubscriptionNoticeRecord({
            ...DELIVERED,
            recipients: [],
            recipientCount: 2,
            recipientsForgottenAt: forgottenAt,
        });
        assert.deepEqual(record.delivery, { recipients: [], channel: 'email' });
        assert.equal(record.recipientCount, 2);
        assert.equal(record.recipientsForgottenAt, forgottenAt);
        assert.equal(toSubscriptionNoticeRecord(DELIVERED).recipientsForgottenAt, null);
    });

    test('of every kind the platform sends is read back as that kind', () => {
        for (const kind of [
            'version-offered',
            'version-retired',
            'version-retirement-reminder',
            'bundle-version-retired',
            'bundle-version-retirement-reminder',
            'bundle-version-offered',
        ]) {
            assert.equal(toSubscriptionNoticeRecord({ ...ROW, kind }).kind, kind);
        }
    });

    test('that a booking ended by a change is read back as that kind, under the booking and the moment', () => {
        const endedAt = new Date('2026-11-16T00:00:00.000Z');
        const subject = addOnEndedByChangeSubjectOf('sb-dms', endedAt);
        assert.equal(subject, 'sb-dms@2026-11-16T00:00:00.000Z');
        const record = toSubscriptionNoticeRecord({
            ...ROW,
            kind: 'add-on-ended-by-change',
            subject,
        });
        assert.equal(record.kind, 'add-on-ended-by-change');
        assert.equal(record.subject, subject);
    });

    // @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
    test('that the contract of an activation is due is read back as that kind, with what it holds', () => {
        const activatedAt = '2026-11-16T00:00:00.000Z';
        const content = { kind: 'activation-contract-due', activatedAt, planVersionId: null };
        const record = toSubscriptionNoticeRecord({
            ...ROW,
            kind: 'activation-contract-due',
            subject: activatedAt,
            content,
        });
        assert.deepEqual(
            [record.kind, record.subject, record.content],
            ['activation-contract-due', activatedAt, content],
        );
    });

    test('of a kind the platform does not know is refused, naming the row', () => {
        assert.throws(
            () => toSubscriptionNoticeRecord({ ...ROW, kind: 'price-raised' }),
            /subscription_notices row 'n-1' holds kind 'price-raised'/,
        );
    });

    test('delivered without a readable delivery is refused, naming the row', () => {
        for (const broken of [
            { recipients: 'admin@example.com' },
            { recipients: [42] },
            { channel: null },
        ]) {
            assert.throws(
                () => toSubscriptionNoticeRecord({ ...DELIVERED, ...broken }),
                /subscription_notices row 'n-1' is delivered/,
            );
        }
    });
});
