// A deletion halted because part of the subscriber's commercial record was gone
// after a store erased (`SC-PRIV-031`). Those are documents that have to be kept
// for years, so no run takes the deletion up again by itself: the operator puts
// them back and resumes it, or accepts exactly the loss they were shown, with a
// written reason the record of the deletion keeps.
//
// Every refusal is asked two things: its code, and that nothing was written. What
// is counted is counted anew as the operator resumes it, and what changed since
// the preview is refused with the preview as it stands.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    DATA,
    FILES,
    REASON,
    RESUMED_AT,
    T1,
    WHOLE,
    aHaltedDeletion,
    accepting,
    anInstallationWhoseStoresTake,
    anOperatorResumingOver,
    nextRun,
    resumeByHand,
    theRecord,
    without,
} from './helpers/halted-deletion.js';
import { THIS_INSTALLATION } from './helpers/installation-mark.js';
import {
    OPERATOR,
    OPERATOR_TAG,
    assertRefused,
    confirming,
    refusalOf,
    stateOf,
} from './helpers/operator-deletion.js';
import {
    DAY,
    DELETES_ON,
    aReaderOf,
    anOperatorOver,
    ended,
    recordOf,
} from './helpers/tenant-deletion.js';

const ONE_INVOICE_LOST = without(WHOLE, { invoices: 1 });
const NEW_PREVIEW = 'TENANT_DELETION_PREVIEW_CHANGED';
const CLOSES = { deleted: 1, halted: 0, failed: 0 };
const HALTS = { deleted: 0, halted: 1, failed: 0 };
const NOTHING_DUE = { deleted: 0, halted: 0, failed: 0 };
const A_WEEK = 7 * 24 * 60 * 60_000;

/** Puts the commercial record back as it was before any store erased. */
const restore = (world) => void (world.counts = { ...WHOLE });

/** Every state in which there is no halted deletion to resume, and the refusal without its sentence. */
const NOTHING_TO_RESUME = [
    {
        what: 'the id names no deletion that has begun',
        tenantId: 'weber',
        status: 404,
        body: { code: 'TENANT_DELETION_NOT_FOUND', params: { tenantId: 'weber' } },
    },
    {
        what: 'the id has a space around it',
        tenantId: ` ${T1}`,
        status: 404,
        body: { code: 'TENANT_DELETION_NOT_FOUND', params: { tenantId: ` ${T1}` } },
    },
    {
        what: 'the id is empty',
        tenantId: '',
        status: 404,
        body: { code: 'TENANT_DELETION_NOT_FOUND', params: { tenantId: '' } },
    },
    {
        what: 'the deletion of the tenant has not begun',
        prepare: (world) => ended(world, 't2'),
        tenantId: 't2',
        status: 404,
        body: { code: 'TENANT_DELETION_NOT_FOUND', params: { tenantId: 't2' } },
    },
    {
        what: 'a run is carrying it on',
        prepare: (world) => {
            const record = recordOf(world, T1);
            Object.assign(record, { halt: null, lastFailure: null, claimedAt: RESUMED_AT });
        },
        status: 409,
        body: { code: 'TENANT_DELETION_NOT_HALTED', params: { tenantId: T1 } },
    },
    {
        what: 'the last run failed at it and the next one tries again',
        prepare: (world) => {
            const record = recordOf(world, T1);
            const failed = { step: 'erase', store: FILES, code: 'ECONNRESET', at: RESUMED_AT };
            Object.assign(record, { halt: null, lastFailure: failed });
        },
        status: 409,
        body: { code: 'TENANT_DELETION_NOT_HALTED', params: { tenantId: T1 } },
    },
    {
        what: 'it was resumed already',
        prepare: (world) => resumeByHand(world, { acceptLoss: true, reason: REASON }),
        status: 409,
        body: { code: 'TENANT_DELETION_NOT_HALTED', params: { tenantId: T1 } },
    },
    {
        what: 'it has closed',
        prepare: async (world) => {
            await resumeByHand(world, { acceptLoss: true, reason: REASON });
            assert.deepEqual(await world.run.deleteDue(DAY), CLOSES);
            // A day in Berlin that is the one before it in UTC.
            recordOf(world, T1).closedAt = new Date('2026-12-04T23:30:00.000Z');
        },
        status: 409,
        body: {
            code: 'TENANT_DELETION_CLOSED',
            params: { tenantId: T1, closedOn: '2026-12-05' },
            dayParams: ['closedOn'],
        },
    },
];

/** How the mark of the database can refuse, and the refusal without its sentence. */
const HELD_BY_THE_MARK = [
    {
        what: 'marked as no installation',
        unmark: (world) => void (world.marks.mark = null),
        body: {
            code: 'TENANT_DELETION_INSTALLATION_UNMARKED',
            params: { expected: THIS_INSTALLATION },
        },
    },
    {
        what: 'marked as another installation',
        unmark: async (world) => {
            const standing = await world.marks.find();
            await world.marks.replace(standing, { ...standing, identifier: 'production' });
        },
        body: {
            code: 'TENANT_DELETION_INSTALLATION_DIFFERS',
            params: { expected: THIS_INSTALLATION, marked: 'production' },
        },
    },
];

const withoutItsSentence = ({ message, ...body }) => {
    assert.ok(message.length > 20, 'the refusal says what to do');
    assert.doesNotMatch(message, /[{}]/, 'every value of the sentence is filled in');
    return body;
};

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('what the operator is shown of a halted deletion', () => {
    test('the store, since when, what is missing and the counts before and now, and nothing is written or erased', async () => {
        const world = await aHaltedDeletion();
        // A day in Berlin that is the one before it in UTC.
        recordOf(world, T1).lastFailure.at = new Date('2026-11-30T23:30:00.000Z');
        const before = await stateOf(world);

        const { digest, ...shown } = await world.operator.preview(T1);

        assert.match(digest, /^[0-9a-f]{64}$/);
        assert.deepEqual(shown, {
            tenantId: T1,
            deletesOn: DELETES_ON,
            halt: 'commercial-record-lost',
            store: DATA,
            haltedAt: '2026-11-30T23:30:00.000Z',
            haltedDays: { until: '2026-12-01', from: '2026-12-01' },
            before: WHOLE,
            now: ONE_INVOICE_LOST,
            lost: ['invoices'],
            refusal: null,
        });
        assert.deepEqual(await stateOf(world), before);
    });

    test('nothing missing once the record is whole again', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        const { before, now, lost, refusal } = await world.operator.preview(T1);
        assert.deepEqual([before, now, lost, refusal], [WHOLE, WHOLE, [], null]);
    });

    test('what stands now and not what the run found, where more went missing since', async () => {
        const world = await aHaltedDeletion();
        world.counts = without(WHOLE, { invoices: 3, payments: 1 });
        const { now, lost } = await world.operator.preview(T1);
        assert.deepEqual([now, lost], [world.counts, ['invoices', 'payments']]);
    });

    test('a record that grew beside what is missing: only what fell is missing', async () => {
        const world = await aHaltedDeletion();
        world.counts.charges += 2;
        assert.deepEqual((await world.operator.preview(T1)).lost, ['invoices']);
    });

    test('one fingerprint for one state, whenever it is asked for', async () => {
        const world = await aHaltedDeletion();
        const first = await world.operator.preview(T1);
        assert.deepEqual(await world.operator.preview(T1), first);
    });

    for (const part of Object.keys(WHOLE)) {
        test(`another fingerprint once the count of ${part} changed`, async () => {
            const world = await aHaltedDeletion();
            const { digest } = await world.operator.preview(T1);
            world.counts[part] += 1;
            assert.notEqual((await world.operator.preview(T1)).digest, digest);
        });
    }

    for (const [what, change] of [
        ['halted again at another moment', { at: new Date('2026-12-08T09:00:00.000Z') }],
        ['halted after another store', { store: FILES }],
    ]) {
        test(`another fingerprint where it was ${what} with the same counts`, async () => {
            const world = await aHaltedDeletion();
            const { digest } = await world.operator.preview(T1);
            Object.assign(recordOf(world, T1).lastFailure, change);
            assert.notEqual((await world.operator.preview(T1)).digest, digest);
        });
    }

    for (const { what, prepare, tenantId = T1, status, body } of NOTHING_TO_RESUME) {
        test(`is refused where there is nothing to resume: ${what}`, async () => {
            const world = await aHaltedDeletion();
            await prepare?.(world);
            const refused = await refusalOf(world.operator.preview(tenantId));
            assert.equal(refused.status, status);
            assert.deepEqual(withoutItsSentence(refused.body), body);
        });
    }

    for (const { what, unmark, body } of HELD_BY_THE_MARK) {
        // @requirement SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own
        test(`why it cannot be resumed beside the counts, and no fingerprint, where the database is ${what}`, async () => {
            const world = await aHaltedDeletion();
            await unmark(world);
            const shown = await world.operator.preview(T1);
            assert.deepEqual(withoutItsSentence(shown.refusal), body);
            assert.deepEqual([shown.now, shown.lost], [ONE_INVOICE_LOST, ['invoices']]);
            assert.ok(!('digest' in shown));
        });
    }

    test('it is all read inside the bypass, and resumed inside it', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        const outside = [];
        let depth = 0;
        const rlsBypass = {
            async runWithBypass(work) {
                depth += 1;
                try {
                    return await work();
                } finally {
                    depth -= 1;
                }
            },
        };
        /** `port`, noting every call made outside the bypass. */
        const watched = (port) =>
            new Proxy(port, {
                get: (target, name) =>
                    typeof target[name] !== 'function'
                        ? target[name]
                        : (...args) => {
                              if (depth === 0) outside.push(name);
                              return target[name](...args);
                          },
            });
        const { service } = anOperatorResumingOver(world, {
            rlsBypass,
            ports: { records: watched(world.records), marks: watched(world.marks) },
        });
        const { digest } = await service.preview(T1);
        await service.resume(T1, { previewDigest: digest }, OPERATOR, RESUMED_AT);
        assert.deepEqual(outside, []);
        assert.equal(theRecord(world).halt, null);
    });
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a halted deletion whose commercial record is whole again', () => {
    test('is taken up by no run until the operator resumes it', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        const halted = theRecord(world);
        for (const at of [DAY, new Date(DAY.getTime() + A_WEEK)]) {
            assert.deepEqual(await nextRun(world, at), { run: NOTHING_DUE, calls: [] });
        }
        assert.deepEqual(theRecord(world), halted);
    });

    test('is resumed with no loss accepted: the halt, its failure and the claim gone, all else as it was', async () => {
        const world = await aHaltedDeletion();
        const halted = theRecord(world);
        restore(world);

        const answer = await resumeByHand(world);

        assert.deepEqual(answer, {
            tenantId: T1,
            at: RESUMED_AT.toISOString(),
            atDays: { until: '2026-12-04', from: '2026-12-04' },
            lossAccepted: null,
        });
        assert.deepEqual(theRecord(world), {
            ...halted,
            halt: null,
            lastFailure: null,
            claimedAt: null,
            resumptions: [{ at: RESUMED_AT, lossAccepted: null }],
        });
        assert.deepEqual(world.calls, [], 'no store was asked anything yet');
    });

    test('goes on with the next store and closes; the store that erased is not asked again', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        await resumeByHand(world);
        assert.deepEqual(await nextRun(world), { run: CLOSES, calls: [`${FILES}.erase:${T1}`] });
        assert.deepEqual(theRecord(world).commercialAfter, WHOLE);
    });

    test('closes without asking a store where the last of them had erased', async () => {
        const world = await aHaltedDeletion({ [FILES]: { payments: 1 } });
        restore(world);
        await resumeByHand(world);
        assert.deepEqual(await nextRun(world), { run: CLOSES, calls: [] });
    });

    test('is counted once more before the next store erases, and halts where it is short again', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        await resumeByHand(world);
        world.counts = without(WHOLE, { payments: 2 });
        assert.deepEqual(await nextRun(world), { run: HALTS, calls: [] });
        assert.equal(theRecord(world).halt, 'commercial-record-lost');
    });

    for (const [what, given] of [
        ['that it is accepted', { acceptLoss: true, reason: REASON }],
        ['that it is accepted, without a reason', { acceptLoss: true }],
        ['a reason alone', { reason: REASON }],
    ]) {
        test(`keeps no loss nobody had: ${what} is refused, and it stays halted`, async () => {
            const world = await aHaltedDeletion();
            restore(world);
            await assertRefused(
                world,
                () => resumeByHand(world, given),
                409,
                'TENANT_DELETION_NO_LOSS_TO_ACCEPT',
            );
        });
    }

    for (const reason of [undefined, null, '', '  \n', 7]) {
        test(`is resumed where ${JSON.stringify(reason)} is given for a reason, which says nothing`, async () => {
            const world = await aHaltedDeletion();
            restore(world);
            await resumeByHand(world, { acceptLoss: false, reason });
            assert.equal(theRecord(world).halt, null);
        });
    }
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a halted deletion whose commercial record is still short', () => {
    for (const acceptLoss of [undefined, null, false, 'true', 1, {}]) {
        test(`is refused where the loss is not accepted (${JSON.stringify(acceptLoss)}), naming what is missing`, async () => {
            const world = await aHaltedDeletion({ [DATA]: { invoices: 2, payments: 1 } });
            const body = await assertRefused(
                world,
                () => resumeByHand(world, { acceptLoss, reason: REASON }),
                409,
                'TENANT_DELETION_RECORD_STILL_SHORT',
            );
            assert.deepEqual(body.params, { lost: ['invoices', 'payments'] });
            assert.match(body.message, /invoices,payments/);
        });
    }

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('goes on once the loss is accepted, its record keeping the counts before, accepted and after, when and why', async () => {
        const world = await aHaltedDeletion();

        const answer = await resumeByHand(world, { acceptLoss: true, reason: REASON });

        const accepted = { reason: REASON, counts: ONE_INVOICE_LOST };
        assert.deepEqual(answer.lossAccepted, accepted);
        // An invoice issued while the deletion goes on.
        world.counts.invoices += 2;
        assert.deepEqual(await nextRun(world), { run: CLOSES, calls: [`${FILES}.erase:${T1}`] });
        const { commercialBefore, resumptions, commercialAfter } = theRecord(world);
        assert.deepEqual(
            { commercialBefore, resumptions, commercialAfter },
            {
                commercialBefore: WHOLE,
                resumptions: [{ at: RESUMED_AT, lossAccepted: accepted }],
                commercialAfter: { ...WHOLE, invoices: WHOLE.invoices + 1 },
            },
        );
    });

    test('halts again at a further loss and at nothing else, until that one is accepted too', async () => {
        const world = await aHaltedDeletion({ [DATA]: { invoices: 1 }, [FILES]: { payments: 1 } });
        await resumeByHand(world, { acceptLoss: true, reason: REASON });

        assert.deepEqual(await nextRun(world), { run: HALTS, calls: [`${FILES}.erase:${T1}`] });

        const [halted] = world.audit.entries.slice(-1);
        assert.deepEqual(
            halted.changes.lost,
            ['payments'],
            'what was accepted is no loss any more',
        );
        assert.match(world.said.error.join('\n'), /\(payments 13 → 12;/);
        const { status } = await aReaderOf(world).ofTenant(T1, RESUMED_AT);
        assert.deepEqual(status.heldBy, [
            { reason: 'commercial-record-lost', store: FILES, lost: ['payments'] },
        ]);
        const { before, now, lost } = await world.operator.preview(T1);
        const bothLost = without(WHOLE, { invoices: 1, payments: 1 });
        assert.deepEqual([before, now, lost], [ONE_INVOICE_LOST, bothLost, ['payments']]);

        const later = new Date(RESUMED_AT.getTime() + A_WEEK);
        await resumeByHand(world, { acceptLoss: true, reason: 'Lost as well' }, later);

        assert.deepEqual(await nextRun(world), { run: CLOSES, calls: [] });
        assert.deepEqual(theRecord(world).resumptions, [
            { at: RESUMED_AT, lossAccepted: { reason: REASON, counts: ONE_INVOICE_LOST } },
            { at: later, lossAccepted: { reason: 'Lost as well', counts: bothLost } },
        ]);
    });

    test('is counted against the accepted loss by a run that had read it before it was halted', async () => {
        const world = await anInstallationWhoseStoresTake({ [DATA]: { invoices: 1 } });
        // Another instance reads the deletion as due and comes to it only now.
        const claim = world.records.claim.bind(world.records);
        let others = 0;
        world.records.claim = async (...args) => {
            others += 1;
            if (others === 1) {
                assert.deepEqual(await world.run.deleteDue(DAY), HALTS);
                await resumeByHand(world, { acceptLoss: true, reason: REASON });
            }
            return claim(...args);
        };
        assert.deepEqual(await world.run.deleteDue(DAY), CLOSES);
    });

    for (const [what, reason, code, params] of [
        ['none', undefined, 'TENANT_DELETION_LOSS_REASON_REQUIRED'],
        ['an empty one', '', 'TENANT_DELETION_LOSS_REASON_REQUIRED'],
        ['nothing but spaces', ' \t\n ', 'TENANT_DELETION_LOSS_REASON_REQUIRED'],
        ['one that is no text', { text: REASON }, 'TENANT_DELETION_LOSS_REASON_REQUIRED'],
        ['501 characters', 'a'.repeat(501), 'TENANT_DELETION_REASON_TOO_LONG', { max: 500 }],
        ['a NUL character', 'a\u0000b', 'TENANT_DELETION_REASON_INVALID_CHARACTER'],
    ]) {
        test(`keeps no loss without a reason that can be kept: ${what}`, async () => {
            const world = await aHaltedDeletion();
            const body = await assertRefused(
                world,
                () => resumeByHand(world, { acceptLoss: true, reason }),
                422,
                code,
            );
            assert.deepEqual(body.params, params);
        });
    }

    for (const [what, reason] of [
        ['one character', 'x'],
        ['500 letters', 'a'.repeat(500)],
        ['500 emoji', '🧾'.repeat(500)],
        ['spaces and lines around it', `  ${REASON}\n`],
    ]) {
        test(`keeps the reason as it was written: ${what}`, async () => {
            const world = await aHaltedDeletion();
            await resumeByHand(world, { acceptLoss: true, reason });
            assert.equal(theRecord(world).resumptions[0].lossAccepted.reason, reason);
        });
    }
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('what the operator resumes is what they were shown', () => {
    for (const previewDigest of [undefined, null, 7, '', 'f'.repeat(64)]) {
        test(`a resumption of ${JSON.stringify(previewDigest)} is refused with the preview, and goes through with that one’s`, async () => {
            const world = await aHaltedDeletion();
            const given = accepting({ digest: previewDigest });
            const body = await assertRefused(
                world,
                () => world.operator.resume(T1, given, OPERATOR, RESUMED_AT),
                409,
                NEW_PREVIEW,
            );
            assert.deepEqual(body.preview, await world.operator.preview(T1));
            await world.operator.resume(T1, accepting(body.preview), OPERATOR, RESUMED_AT);
            assert.equal(theRecord(world).halt, null);
        });
    }

    test('the fingerprint of another tenant’s deletion with the same counts resumes nothing', async () => {
        const world = await aHaltedDeletion();
        const other = { ...theRecord(world), id: 'deletion-2', tenantId: 't2' };
        world.records.deletions.push(other);
        const given = accepting(await world.operator.preview('t2'));
        await assertRefused(
            world,
            () => world.operator.resume(T1, given, OPERATOR, RESUMED_AT),
            409,
            NEW_PREVIEW,
        );
    });

    for (const [what, change] of [
        ['more went missing', (world) => void (world.counts.payments -= 1)],
        ['more of the same went missing', (world) => void (world.counts.invoices -= 1)],
        ['part of it was put back', (world) => void (world.counts.invoices += 1)],
        ['another part grew', (world) => void (world.counts.charges += 1)],
    ]) {
        test(`nobody accepts a loss they were not shown: ${what} since`, async () => {
            const world = await aHaltedDeletion({ [DATA]: { invoices: 2 } });
            const given = accepting(await world.operator.preview(T1));
            await change(world);
            const body = await assertRefused(
                world,
                () => world.operator.resume(T1, given, OPERATOR, RESUMED_AT),
                409,
                NEW_PREVIEW,
            );
            assert.deepEqual(body.preview.now, world.counts);
        });
    }

    test('a record shown as whole and short again since is not resumed', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        const { digest: previewDigest } = await world.operator.preview(T1);
        world.counts.invoices -= 1;
        const body = await assertRefused(
            world,
            () => world.operator.resume(T1, { previewDigest }, OPERATOR, RESUMED_AT),
            409,
            NEW_PREVIEW,
        );
        assert.deepEqual(body.preview.lost, ['invoices']);
    });

    for (const { what, unmark, body } of HELD_BY_THE_MARK) {
        // @requirement SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own
        test(`is refused where the database is ${what} since, whatever else is wrong with it`, async () => {
            const world = await aHaltedDeletion();
            const given = accepting(await world.operator.preview(T1));
            await unmark(world);
            for (const confirmation of [given, {}]) {
                const refused = await assertRefused(
                    world,
                    () => world.operator.resume(T1, confirmation, OPERATOR, RESUMED_AT),
                    409,
                    body.code,
                );
                assert.deepEqual(withoutItsSentence(refused), body);
            }
        });
    }

    for (const { what, prepare, tenantId = T1, status, body } of NOTHING_TO_RESUME) {
        test(`is refused where there is nothing to resume any more: ${what}`, async () => {
            const world = await aHaltedDeletion();
            const given = accepting(await world.operator.preview(T1));
            await prepare?.(world);
            const refused = await assertRefused(
                world,
                () => world.operator.resume(tenantId, given, OPERATOR, RESUMED_AT),
                status,
                body.code,
            );
            assert.deepEqual(withoutItsSentence(refused), body);
        });
    }

    test('a halt kept without the failure it was halted at is neither shown nor resumed, and nothing is written', async () => {
        const world = await aHaltedDeletion();
        const given = accepting(await world.operator.preview(T1));
        recordOf(world, T1).lastFailure = null;
        const before = await stateOf(world);

        const noFailure = /The halted deletion of tenant t1 has no failure that halted it/;
        await assert.rejects(world.operator.preview(T1), noFailure);
        await assert.rejects(world.operator.resume(T1, given, OPERATOR, RESUMED_AT), noFailure);
        assert.deepEqual(await stateOf(world), before);
    });

    test('the preview is asked for before whether the loss is accepted, and that before the reason', async () => {
        const world = await aHaltedDeletion();
        const { digest } = await world.operator.preview(T1);
        const codes = [];
        for (const given of [
            {},
            { previewDigest: digest },
            accepting({ digest }, { reason: '' }),
        ]) {
            const refused = await refusalOf(world.operator.resume(T1, given, OPERATOR, RESUMED_AT));
            codes.push(refused.body.code);
        }
        assert.deepEqual(codes, [
            NEW_PREVIEW,
            'TENANT_DELETION_RECORD_STILL_SHORT',
            'TENANT_DELETION_LOSS_REASON_REQUIRED',
        ]);
    });
});

// @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
describe('a deletion the operator resumed', () => {
    test('two at once: one resumption is kept and audited, and the other is told nothing is halted', async () => {
        const world = await aHaltedDeletion();
        const preview = await world.operator.preview(T1);
        const words = ['The first', 'The second'];
        const outcomes = await Promise.allSettled(
            words.map((reason) =>
                world.operator.resume(T1, accepting(preview, { reason }), OPERATOR, RESUMED_AT),
            ),
        );
        const [taken, refused] = ['fulfilled', 'rejected'].map((status) =>
            outcomes.filter((outcome) => outcome.status === status),
        );
        assert.deepEqual([taken.length, refused.length], [1, 1]);
        assert.equal(refused[0].reason.response.code, 'TENANT_DELETION_NOT_HALTED');
        const won = words[outcomes.indexOf(taken[0])];
        assert.deepEqual(
            theRecord(world).resumptions.map(({ lossAccepted }) => lossAccepted.reason),
            [won],
        );
        assert.equal(world.audit.entries.length, 1);
    });

    /**
     * A deletion the operator of `service` was shown, which another operator and
     * the run after them reach first, after `service` has looked at it once more
     * and before it writes: resumed, and halted again at a further loss.
     * `meanwhile` is called once it is; then the record decides what `service`
     * asks of it. Both operators write to the same audit log.
     */
    async function resumedAndHaltedAgain(meanwhile = async () => {}) {
        const world = await aHaltedDeletion({ [DATA]: { invoices: 1 }, [FILES]: { payments: 1 } });
        // A run halts at the clock's moment; the first halt gets one of its
        // own, so that no clock makes the second fall on it.
        recordOf(world, T1).lastFailure.at = DAY;
        const preview = await world.operator.preview(T1);
        const { service } = anOperatorResumingOver(world, {
            audit: world.audit,
            ports: {
                records: Object.assign(Object.create(world.records), {
                    async resume(...asked) {
                        await resumeByHand(world, { acceptLoss: true, reason: REASON });
                        assert.deepEqual(await world.run.deleteDue(DAY), HALTS);
                        await meanwhile(world);
                        return world.records.resume(...asked);
                    },
                }),
            },
        });
        return { world, preview, service };
    }

    for (const { what, unmark, body } of HELD_BY_THE_MARK) {
        // @requirement SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own
        test(`that another resumed first and a run halted again is refused over the mark where the database is ${what} by then`, async () => {
            const { preview, service } = await resumedAndHaltedAgain(unmark);
            const refused = await refusalOf(
                service.resume(T1, accepting(preview), OPERATOR, RESUMED_AT),
            );
            assert.deepEqual(withoutItsSentence(refused.body), body);
        });
    }

    test('that another resumed first and a run halted again is refused with what is missing now', async () => {
        const { world, preview, service } = await resumedAndHaltedAgain();
        const shownTheFirstHalt = 'Accepted over the first halt';
        const refused = await refusalOf(
            service.resume(
                T1,
                accepting(preview, { reason: shownTheFirstHalt }),
                OPERATOR,
                RESUMED_AT,
            ),
        );
        assert.equal(refused.body.code, NEW_PREVIEW);
        assert.deepEqual(refused.body.preview, await world.operator.preview(T1));
        assert.notEqual(refused.body.preview.haltedAt, preview.haltedAt);
        assert.deepEqual(refused.body.preview.lost, ['payments']);
        const { halt, resumptions } = theRecord(world);
        assert.equal(halt, 'commercial-record-lost');
        assert.deepEqual(
            resumptions.map(({ lossAccepted }) => lossAccepted.reason),
            [REASON],
            'only the resumption that took the first halt away is kept',
        );
        assert.deepEqual(
            world.audit.entries.map(({ action }) => action),
            ['TENANT_DELETION_RESUMED', 'TENANT_DELETION_HALTED'],
            'only that resumption is audited, beside the halt after it',
        );
        // With the preview handed back it goes through.
        await world.operator.resume(T1, accepting(refused.body.preview), OPERATOR, RESUMED_AT);
        assert.equal(theRecord(world).resumptions.length, 2);
    });

    test('stays halted where it cannot be written, with no word of it in the audit log, and can be resumed then', async () => {
        const world = await aHaltedDeletion();
        const before = await stateOf(world);
        const { resume } = world.records;
        world.records.resume = async () => {
            throw new Error('the database is unreachable');
        };
        const given = { acceptLoss: true, reason: REASON };
        await assert.rejects(resumeByHand(world, given), /the database is unreachable/);
        assert.deepEqual(await stateOf(world), before);

        world.records.resume = resume;
        await resumeByHand(world, given);
        assert.equal(theRecord(world).halt, null);
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('names who resumed it in the audit log alone, with the store and what was missing, never the reason', async () => {
        const world = await aHaltedDeletion();
        await resumeByHand(world, { acceptLoss: true, reason: REASON });
        const { id, subscriptionId } = theRecord(world);
        assert.deepEqual(world.audit.entries, [
            {
                actor: OPERATOR,
                entity: 'TenantDeletion',
                entityId: id,
                action: 'TENANT_DELETION_RESUMED',
                changes: {
                    subscriptionId,
                    deletesOn: DELETES_ON,
                    halt: 'commercial-record-lost',
                    store: DATA,
                    lost: ['invoices'],
                },
                tenantId: T1,
            },
        ]);
        const kept = JSON.stringify(theRecord(world));
        for (const named of [OPERATOR.userId, OPERATOR.email, OPERATOR_TAG]) {
            assert.ok(!kept.includes(named), named);
        }
    });

    test('whole again, the audit log says that nothing was missing', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        await resumeByHand(world);
        assert.deepEqual(
            world.audit.entries.map(({ action, changes }) => [action, changes.lost]),
            [['TENANT_DELETION_RESUMED', []]],
        );
    });

    test('stands where the audit log cannot be written, and the log says so', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        world.audit.log = async () => {
            throw new Error('the audit log is unreachable');
        };
        assert.equal((await resumeByHand(world)).at, RESUMED_AT.toISOString());
        assert.equal(theRecord(world).halt, null);
        assert.match(world.operatorSaid.error.join('\n'), /TENANT_DELETION_RESUMED.*t1/);
    });

    test('needs no audit log', async () => {
        const world = await aHaltedDeletion();
        restore(world);
        world.operator = anOperatorResumingOver(world).service;
        await resumeByHand(world);
        assert.equal(theRecord(world).halt, null);
    });

    // @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
    test('is read as under way and not as retried, and once it closed with the resumption on its record', async () => {
        const world = await aHaltedDeletion();
        const reader = aReaderOf(world);
        await resumeByHand(world, { acceptLoss: true, reason: REASON });
        assert.equal((await reader.ofTenant(T1, RESUMED_AT)).status.kind, 'running');
        await nextRun(world);
        const { status, record } = await reader.ofTenant(T1, RESUMED_AT);
        assert.equal(status.kind, 'deleted');
        assert.deepEqual(
            record.resumptions.map(({ at, lossAccepted }) => [at, lossAccepted]),
            [[RESUMED_AT.toISOString(), { reason: REASON, counts: ONE_INVOICE_LOST }]],
        );
    });

    // @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
    test('that the operator had begun keeps their words of then beside those of now', async () => {
        const world = await anInstallationWhoseStoresTake({ [DATA]: { invoices: 1 } });
        const weber = { id: T1, slug: 'weber', name: 'Fahrschule Weber' };
        const at = new Date('2026-11-10T08:00:00.000Z');
        const { service } = anOperatorOver(world);
        const preview = await service.preview(weber, at);
        await service.confirm(weber, confirming(preview), OPERATOR, at);
        assert.deepEqual(await world.run.deleteDue(at), HALTS);
        const { byOperator } = theRecord(world);
        assert.ok(byOperator);

        await resumeByHand(world, { acceptLoss: true, reason: REASON });

        assert.deepEqual(await nextRun(world, at), { run: CLOSES, calls: [] });
        assert.deepEqual(theRecord(world).byOperator, byOperator);
        assert.equal(theRecord(world).resumptions[0].lossAccepted.reason, REASON);
    });
});
