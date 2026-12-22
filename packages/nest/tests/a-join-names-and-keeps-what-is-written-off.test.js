// What the operator is shown of the written-off invoices of a returning
// customer's earlier subscriber, what a join asks of the ones kept written off,
// and what the audit log records of both.
//
// Fabrikam is the earlier subscriber, its tenant gone, with three invoices of
// 59.00, one for each way a write-off can stand: R-2026-00412 written off in full,
// R-2026-00413 paid 20.00 and its rest of 39.00 written off, R-2026-00414 written
// off for 39.00 and opened again by a reversal of 20.00. Wien is the subscriber
// sign-up created, and carries R-2026-00399, kept written off at an earlier
// join. The store's reading is given to the join as a store hands it; what a
// store writes of it is the persistence contract's (`SC-PRIC-125`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { INVOICE_WRITE_OFF_REASON_MAX_LENGTH } from '@saasicat/core';

import { misfitsOf } from './helpers/admin-api-schema.js';
import { aPlatform } from './helpers/operator-subscriber-platform.js';

const PREVIEW_ROUTE = 'POST admin/subscribers/:id/join/preview';
const JOIN_ROUTE = 'POST admin/subscribers/:id/join';
const REQUEST = { user: { sub: 'op-1', email: 'anna@ops.example' }, headers: {} };
const REASON = 'Returning customer, confirmed by phone';
const ANNA = 'web:anna@ops.example:admin';
const DISCHARGE = 'Restschuldbefreiung, AG Köln, 12 IN 345/27';
const FIRST_JOIN = new Date('2027-03-01T09:00:00.000Z');

const writtenOff = (invoiceId, number, amount, over = {}) => ({
    invoiceId,
    number,
    currency: 'EUR',
    amount,
    on: '2026-12-10',
    stillOwed: 0,
    keptBefore: null,
    ...over,
});

/** Fabrikam's three invoices with something written off, in the order a store reads them. */
const FABRIKAM_WRITTEN_OFF = [
    writtenOff('inv-412', 'R-2026-00412', 59),
    writtenOff('inv-413', 'R-2026-00413', 39),
    writtenOff('inv-414', 'R-2026-00414', 39, { stillOwed: 20, on: '2026-12-11' }),
];

/**
 * The platform keeping joins with Fabrikam's tenant gone, its store reading
 * `into` and `from` as written off, and every join's write and every step of
 * its transaction recorded in `steps`.
 */
async function anAdministration({
    into = FABRIKAM_WRITTEN_OFF,
    from = [],
    runner: inner = { run: (work) => work({}) },
} = {}) {
    const steps = [];
    const platform = await aPlatform({
        joins: true,
        runner: {
            async run(work) {
                const done = await inner.run(work);
                steps.push('committed');
                return done;
            },
        },
    });
    platform.repo.closeTenantLink(platform.idOf('fabrikam'), new Date('2026-03-31T00:00:00.000Z'));
    const reading = { into, from };
    const hold = platform.joinRepo.hold.bind(platform.joinRepo);
    platform.joinRepo.hold = async (...args) => ({
        ...(await hold(...args)),
        writtenOff: structuredClone(reading.into),
        writtenOffMoving: structuredClone(reading.from),
    });
    const writes = [];
    const join = platform.joinRepo.join.bind(platform.joinRepo);
    platform.joinRepo.join = async (write, tx) => {
        writes.push(write);
        steps.push('joined');
        return join(write, tx);
    };
    const audit = platform.seen.audited;
    const push = audit.push.bind(audit);
    // Not enumerable, so the log still compares as the entries it holds.
    Object.defineProperty(audit, 'push', {
        value: (entry) => {
            steps.push(entry.action);
            return push(entry);
        },
    });
    const { idOf, call } = platform;
    return {
        ...platform,
        reading,
        writes,
        steps,
        preview: () => call(PREVIEW_ROUTE)(idOf('wien'), { intoSubscriberId: idOf('fabrikam') }),
        join: (body = {}) =>
            call(JOIN_ROUTE)(
                idOf('wien'),
                {
                    intoSubscriberId: idOf('fabrikam'),
                    kind: 'same-entity',
                    reason: REASON,
                    ...body,
                },
                REQUEST,
            ),
        audited: (action) => platform.seen.audited.filter((entry) => entry.action === action),
    };
}

const refusedAs = (status, code, params) => (error) => {
    const body = error.getResponse?.();
    assert.equal(body?.code, code, `refused with ${body?.code ?? error.message}`);
    assert.equal(error.getStatus(), status);
    if (params) assert.deepEqual(body.params, params);
    return true;
};

/** Nothing was written and nothing audited: no join, no entry. */
async function assertNothingWritten(admin) {
    assert.deepEqual(admin.writes, [], 'the join was written');
    assert.deepEqual(admin.seen.audited, [], 'the join was audited');
    assert.deepEqual(await admin.joinRepo.listFor([admin.idOf('wien')]), []);
}

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('the preview of a join names what stands written off', () => {
    test('each invoice of the earlier subscriber with its number, amount, day and what is owed beside it', async () => {
        const admin = await anAdministration();

        const preview = await admin.preview();

        assert.deepEqual(preview.writtenOff, [
            {
                invoiceId: 'inv-412',
                number: 'R-2026-00412',
                currency: 'EUR',
                amount: 59,
                on: '2026-12-10',
                stillOwed: 0,
                keptBefore: null,
            },
            {
                invoiceId: 'inv-413',
                number: 'R-2026-00413',
                currency: 'EUR',
                amount: 39,
                on: '2026-12-10',
                stillOwed: 0,
                keptBefore: null,
            },
            // Both amounts: 39.00 kept or taken back, 20.00 owed either way.
            {
                invoiceId: 'inv-414',
                number: 'R-2026-00414',
                currency: 'EUR',
                amount: 39,
                on: '2026-12-11',
                stillOwed: 20,
                keptBefore: null,
            },
        ]);
        assert.deepEqual(preview.writtenOffMoving, []);
        assert.deepEqual(misfitsOf('AdminSubscriberJoinPreview', preview), []);
    });

    test('nothing where nothing stands written off', async () => {
        const admin = await anAdministration({ into: [] });

        const preview = await admin.preview();

        assert.deepEqual([preview.writtenOff, preview.writtenOffMoving], [[], []]);
        assert.deepEqual(misfitsOf('AdminSubscriberJoinPreview', preview), []);
    });

    test('an invoice kept at an earlier join with the reason given then, for the operator to decide again', async () => {
        const admin = await anAdministration({
            into: [
                writtenOff('inv-412', 'R-2026-00412', 59, {
                    keptBefore: { reason: DISCHARGE, joinedAt: FIRST_JOIN },
                }),
            ],
        });

        const [kept] = (await admin.preview()).writtenOff;

        assert.deepEqual(kept.keptBefore, {
            reason: DISCHARGE,
            joinedAt: FIRST_JOIN.toISOString(),
        });
        assert.deepEqual(misfitsOf('AdminSubscriberJoinPreview', await admin.preview()), []);
    });

    test('the invoice the subscriber joined brings kept written off, which moves with it as it is', async () => {
        const moving = writtenOff('inv-399', 'R-2026-00399', 59, {
            keptBefore: { reason: DISCHARGE, joinedAt: FIRST_JOIN },
        });
        const admin = await anAdministration({ from: [moving] });

        const preview = await admin.preview();

        assert.deepEqual(preview.writtenOffMoving, [
            { ...moving, keptBefore: { reason: DISCHARGE, joinedAt: FIRST_JOIN.toISOString() } },
        ]);
        assert.deepEqual(misfitsOf('AdminSubscriberJoinPreview', preview), []);

        await admin.join({ previewDigest: preview.digest });

        const [write] = admin.writes;
        assert.deepEqual(
            write.plan.takenBack.map(({ invoiceId }) => invoiceId),
            ['inv-412', 'inv-413', 'inv-414'],
            'the moving invoice was taken back',
        );
        assert.deepEqual(write.plan.keptWrittenOff, []);
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('a join of a subscriber with something written off', () => {
    test('takes back every invoice the operator does not keep, an empty list as none', async () => {
        for (const body of [{}, { keepWrittenOff: [] }, { keepWrittenOff: null }]) {
            const admin = await anAdministration();
            const { digest } = await admin.preview();

            await admin.join({ ...body, previewDigest: digest });

            const [write] = admin.writes;
            assert.deepEqual(
                write.plan.takenBack,
                [
                    { invoiceId: 'inv-412', amount: 59 },
                    { invoiceId: 'inv-413', amount: 39 },
                    { invoiceId: 'inv-414', amount: 39 },
                ],
                JSON.stringify(body),
            );
            assert.deepEqual(write.plan.keptWrittenOff, []);
        }
    });

    test('keeps the one the operator keeps, with its reason trimmed, and takes back the others', async () => {
        const admin = await anAdministration();
        const { digest } = await admin.preview();

        await admin.join({
            previewDigest: digest,
            keepWrittenOff: [{ invoiceId: 'inv-414', reason: `  ${DISCHARGE} ` }],
        });

        const [write] = admin.writes;
        assert.deepEqual(write.plan.takenBack, [
            { invoiceId: 'inv-412', amount: 59 },
            { invoiceId: 'inv-413', amount: 39 },
        ]);
        assert.deepEqual(write.plan.keptWrittenOff, [{ invoiceId: 'inv-414', reason: DISCHARGE }]);
    });

    test('keeps every one the operator keeps, and takes back nothing then', async () => {
        const admin = await anAdministration();

        await admin.join({
            keepWrittenOff: [
                { invoiceId: 'inv-413', reason: DISCHARGE },
                { invoiceId: 'inv-412', reason: 'Insolvency plan confirmed' },
                { invoiceId: 'inv-414', reason: DISCHARGE },
            ],
        });

        const [write] = admin.writes;
        assert.deepEqual(write.plan.takenBack, []);
        assert.deepEqual(
            write.plan.keptWrittenOff.map(({ invoiceId }) => invoiceId),
            ['inv-413', 'inv-412', 'inv-414'],
        );
    });

    test('is refused where a write-off moved after the preview, with the preview as it stands, and nothing is written', async () => {
        const admin = await anAdministration({ into: FABRIKAM_WRITTEN_OFF.slice(0, 2) });
        const shown = await admin.preview();
        // R-2026-00414 is written off between the preview and the join.
        admin.reading.into = FABRIKAM_WRITTEN_OFF;

        await assert.rejects(admin.join({ previewDigest: shown.digest }), (error) => {
            refusedAs(409, 'SUBSCRIBER_JOIN_PREVIEW_CHANGED')(error);
            const { preview, params } = error.getResponse();
            assert.equal(params, undefined, 'the sentence names no value');
            assert.notEqual(preview.digest, shown.digest);
            assert.deepEqual(
                preview.writtenOff.map(({ number }) => number),
                ['R-2026-00412', 'R-2026-00413', 'R-2026-00414'],
            );
            return true;
        });
        await assertNothingWritten(admin);
    });

    test('is refused with the preview as it stands where an invoice the operator keeps was paid after the preview', async () => {
        const admin = await anAdministration();
        const shown = await admin.preview();
        // R-2026-00412 is paid in full between the preview and the join.
        admin.reading.into = FABRIKAM_WRITTEN_OFF.slice(1);

        await assert.rejects(
            admin.join({
                previewDigest: shown.digest,
                keepWrittenOff: [{ invoiceId: 'inv-412', reason: DISCHARGE }],
            }),
            (error) => {
                refusedAs(409, 'SUBSCRIBER_JOIN_PREVIEW_CHANGED')(error);
                assert.deepEqual(
                    error.getResponse().preview.writtenOff.map(({ number }) => number),
                    ['R-2026-00413', 'R-2026-00414'],
                );
                return true;
            },
        );
        await assertNothingWritten(admin);
    });

    test('is refused with the preview as it stands before what it keeps is judged, whatever that is', async () => {
        for (const keepWrittenOff of [
            [null],
            'inv-412',
            { invoiceId: 'inv-412', reason: DISCHARGE },
            [{ invoiceId: 'inv-412' }],
        ]) {
            const admin = await anAdministration();

            await assert.rejects(
                admin.join({ previewDigest: 'shown-before', keepWrittenOff }),
                refusedAs(409, 'SUBSCRIBER_JOIN_PREVIEW_CHANGED'),
                JSON.stringify(keepWrittenOff),
            );
            await assertNothingWritten(admin);
        }
    });

    test('is refused for what it keeps where nothing changed since the preview', async () => {
        const admin = await anAdministration();
        const { digest } = await admin.preview();

        await assert.rejects(
            admin.join({
                previewDigest: digest,
                keepWrittenOff: [{ invoiceId: 'inv-9', reason: DISCHARGE }],
            }),
            refusedAs(422, 'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE', { invoiceId: 'inv-9' }),
        );
        await assertNothingWritten(admin);
    });

    test('is refused for its reason and for what the subscribers are before either', async () => {
        const admin = await anAdministration();
        const { digest } = await admin.preview();
        const keepWrittenOff = [{ invoiceId: 'inv-9', reason: DISCHARGE }];

        await assert.rejects(
            admin.join({ previewDigest: 'shown-before', reason: ' ', keepWrittenOff }),
            refusedAs(422, 'SUBSCRIBER_JOIN_REASON_REQUIRED'),
        );
        await admin.join({ previewDigest: digest });

        await assert.rejects(
            admin.join({ previewDigest: digest, keepWrittenOff }),
            refusedAs(409, 'SUBSCRIBER_JOIN_ALREADY_JOINED'),
        );
        assert.equal(admin.writes.length, 1);
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('a join that keeps an invoice written off is refused as invalid, and nothing is written', () => {
    const max = INVOICE_WRITE_OFF_REASON_MAX_LENGTH;
    const cases = [
        [
            'without a reason',
            [{ invoiceId: 'inv-412' }],
            'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
            { number: 'R-2026-00412', max },
        ],
        [
            'with an empty reason',
            [{ invoiceId: 'inv-412', reason: '' }],
            'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
            { number: 'R-2026-00412', max },
        ],
        [
            'with a reason of spaces only',
            [{ invoiceId: 'inv-413', reason: '   ' }],
            'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
            { number: 'R-2026-00413', max },
        ],
        [
            'with a reason of more than one line',
            [{ invoiceId: 'inv-413', reason: 'Discharged\nby the court' }],
            'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
            { number: 'R-2026-00413', max },
        ],
        [
            'with a reason that is no text',
            [{ invoiceId: 'inv-413', reason: 42 }],
            'SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
            { number: 'R-2026-00413', max },
        ],
        [
            'of an invoice of which nothing stands written off',
            [{ invoiceId: 'inv-9', reason: DISCHARGE }],
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: 'inv-9' },
        ],
        [
            'of the invoice the subscriber joined brings, which no join takes back',
            [{ invoiceId: 'inv-399', reason: DISCHARGE }],
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: 'inv-399' },
        ],
        [
            'naming one invoice twice',
            [
                { invoiceId: 'inv-414', reason: DISCHARGE },
                { invoiceId: 'inv-414', reason: 'Another reason' },
            ],
            'SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE',
            { number: 'R-2026-00414' },
        ],
        [
            'naming an entry that is no object',
            [null],
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: 'null' },
        ],
        [
            'given a list that is none',
            'inv-412',
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: 'inv-412' },
        ],
        [
            'given a number for a list',
            7,
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: '7' },
        ],
        [
            'given one keeping, well-formed, for a list',
            { invoiceId: 'inv-412', reason: DISCHARGE },
            'SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE',
            { invoiceId: 'inv-412' },
        ],
    ];
    for (const [where, keepWrittenOff, code, params] of cases) {
        test(where, async () => {
            const moving = writtenOff('inv-399', 'R-2026-00399', 59, {
                keptBefore: { reason: DISCHARGE, joinedAt: FIRST_JOIN },
            });
            const admin = await anAdministration({ from: [moving] });

            await assert.rejects(admin.join({ keepWrittenOff }), refusedAs(422, code, params));
            await assertNothingWritten(admin);
        });
    }

    test('without a join reason that is text, as without one', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.join({ reason: 42 }),
            refusedAs(422, 'SUBSCRIBER_JOIN_REASON_REQUIRED', {}),
        );
        await assertNothingWritten(admin);
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('the audit log of a join with something written off', () => {
    test('records each invoice taken back with its number, amount and day, and the kept one in the join with its reason, once committed', async () => {
        const admin = await anAdministration();

        await admin.join({ keepWrittenOff: [{ invoiceId: 'inv-413', reason: DISCHARGE }] });

        const [write] = admin.writes;
        const [join] = await admin.joinRepo.listFor([admin.idOf('wien')]);
        assert.deepEqual(
            admin.audited('SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK').map((entry) => ({
                entity: entry.entity,
                entityId: entry.entityId,
                changes: entry.changes,
            })),
            [
                ['inv-412', 'R-2026-00412', 59],
                ['inv-414', 'R-2026-00414', 39],
            ].map(([invoiceId, number, amount]) => ({
                entity: 'SubscriptionInvoice',
                entityId: invoiceId,
                changes: {
                    number,
                    amount,
                    currency: 'EUR',
                    day: write.joinedOn,
                    occasion: 'JOINED',
                    joinId: join.id,
                    actor: ANNA,
                },
            })),
        );
        const [joined] = admin.audited('SUBSCRIBER_JOINED');
        assert.deepEqual(joined.changes.keptWrittenOff, [
            { invoiceId: 'inv-413', number: 'R-2026-00413', reason: DISCHARGE },
        ]);
        assert.deepEqual(admin.steps, [
            'joined',
            'committed',
            'SUBSCRIBER_JOINED',
            'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK',
            'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK',
        ]);
    });

    test('names nothing kept and records no taking back where nothing stands written off', async () => {
        const admin = await anAdministration({ into: [] });

        await admin.join();

        assert.deepEqual(
            admin.seen.audited.map((entry) => entry.action),
            ['SUBSCRIBER_JOINED'],
        );
        assert.deepEqual(admin.audited('SUBSCRIBER_JOINED')[0].changes.keptWrittenOff, []);
    });

    test('records nothing where the transaction does not commit', async () => {
        const admin = await anAdministration({
            runner: {
                async run(work) {
                    await work({});
                    throw new Error('could not serialize access');
                },
            },
        });

        // The fake store keeps what the first attempt wrote, so the attempt
        // tried once more is refused as joined already; neither committed.
        await assert.rejects(admin.join());

        assert.equal(admin.writes.length, 1);
        assert.deepEqual(admin.seen.audited, []);
    });
});

/**
 * The join's body as a `ValidationPipe` with `whitelist` and `transform` reads
 * it: into the class the route declares for it.
 */
async function judgedByAPipe(keepWrittenOff) {
    const platform = await aPlatform({ joins: true });
    const handler = platform.served(JOIN_ROUTE);
    const [, bodyType] = Reflect.getMetadata(
        'design:paramtypes',
        handler.controller.prototype,
        handler.name,
    );
    const dto = plainToInstance(bodyType, {
        intoSubscriberId: 'sub-1',
        kind: 'same-entity',
        reason: REASON,
        keepWrittenOff,
    });
    return { dto, errors: await validate(dto, { whitelist: true, forbidNonWhitelisted: true }) };
}

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
describe('the body of a join declares the invoices kept written off', () => {
    test('each with its invoice and reason, which the join judges itself', async () => {
        for (const reason of [DISCHARGE, '', '   ']) {
            const { dto, errors } = await judgedByAPipe([{ invoiceId: 'inv-412', reason }]);

            assert.deepEqual(errors, [], `a pipe refused ${JSON.stringify(reason)}`);
            assert.deepEqual(
                dto.keepWrittenOff.map((kept) => ({ ...kept })),
                [{ invoiceId: 'inv-412', reason }],
            );
        }
    });

    test('as a list of objects, and nothing else under it', async () => {
        assert.notDeepEqual((await judgedByAPipe('inv-412')).errors, []);
        assert.notDeepEqual(
            (await judgedByAPipe([{ invoiceId: 'inv-412', reason: DISCHARGE, amount: 59 }])).errors,
            [],
        );
        assert.deepEqual((await judgedByAPipe(undefined)).errors, []);
    });
});
