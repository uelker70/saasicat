// The operator joins a returning customer's new subscriber into the one it had,
// through the platform as an application composes it: what the preview shows,
// what the join leaves in both records, what it audits and in which frame it
// reads, where a payment method confirmed on a form opened before it lands —
// and every refusal with its code. That the join asks for the second
// factor is held by `lasting-operator-actions-require-the-second-factor.test.js`,
// which walks every route the platform mounts; that every row moves in one
// transaction, and that a joined subscriber is given nothing afterwards, by the
// persistence contract against PostgreSQL.

// @requirement SC-ADM-027 — An operator joins a returning customer's new tenant to the subscriber it had

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { dayInZone } from '@saasicat/core';

import {
    SubscriberJoinModule,
    SubscriberJoinService,
    SubscriberService,
} from '../dist/subscriber/index.js';
import { FakeSubscriberJoinRepository, FakeSubscriberRepository } from '../dist/testing/index.js';
import { RECORD_ROUTE, LIST_ROUTE, aPlatform } from './helpers/operator-subscriber-platform.js';
import { THIS_INSTALLATION } from './helpers/installation-mark.js';
import { DAY, ENDED_AT, aDatabase, ended, setUp } from './helpers/tenant-deletion.js';
import { APP_ORIGIN, MAIN_ACCOUNT, confirmation, signedCallback } from './helpers/payments.js';

const PREVIEW_ROUTE = 'POST admin/subscribers/:id/join/preview';
const JOIN_ROUTE = 'POST admin/subscribers/:id/join';
const IDENTITY_ROUTE = 'POST admin/subscribers/:id/identity';
const BUSINESS_ROUTE = 'POST admin/subscribers/:id/business-status';

/** The operator's request, as the application's guards leave it. */
const REQUEST = { user: { sub: 'op-1', email: 'anna@ops.example' }, headers: {} };
const ANNA = 'web:anna@ops.example:admin';
const REASON = 'Returning customer, confirmed by phone';

/**
 * The platform keeping joins, with Fabrikam's tenant gone: Fabrikam is the
 * earlier subscriber, and Wien — with its VAT number and the check that counts
 * for it — the one sign-up created for the new tenant.
 */
async function anAdministration(options = {}) {
    const platform = await aPlatform({ joins: true, ...options });
    platform.repo.closeTenantLink(platform.idOf('fabrikam'), new Date('2026-03-31T00:00:00.000Z'));
    return administrationOf(platform);
}

/** The operator's join routes over `platform`, each subscriber named by its tenant's slug. */
function administrationOf(platform) {
    const { idOf, call } = platform;
    return {
        ...platform,
        preview: (from, into) => call(PREVIEW_ROUTE)(idOf(from), { intoSubscriberId: idOf(into) }),
        join: (from, into, body = {}) =>
            call(JOIN_ROUTE)(
                idOf(from),
                { intoSubscriberId: idOf(into), kind: 'same-entity', reason: REASON, ...body },
                REQUEST,
            ),
        record: (slug) => call(RECORD_ROUTE)(idOf(slug)),
        list: () => call(LIST_ROUTE)({}),
        auditedActions: () => platform.seen.audited.map((entry) => entry.action),
    };
}

const refusedWith = (code, params) => (error) => {
    const body = error.getResponse?.();
    assert.equal(body?.code, code, `refused with ${body?.code ?? error.message}`);
    if (params) {
        for (const [name, value] of Object.entries(params)) {
            assert.equal(body.params?.[name], value, `the refusal's ${name}`);
        }
    }
    return true;
};

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe("the operator joins a returning customer's subscriber into the one it had", () => {
    test('the preview puts both side by side and says what moves, is replaced and corrected', async () => {
        const admin = await anAdministration();

        const preview = await admin.preview('wien', 'fabrikam');

        assert.deepEqual(
            [preview.from.subscriber.legalName, preview.into.subscriber.legalName],
            ['Wien GmbH', 'Fabrikam GmbH'],
        );
        assert.deepEqual(
            preview.from.tenants.map((tenant) => [tenant.slug, tenant.unlinkedAt]),
            [['wien', null]],
        );
        assert.deepEqual(
            preview.into.tenants.map((tenant) => [tenant.slug, tenant.unlinkedAt]),
            [['fabrikam', '2026-03-31T00:00:00.000Z']],
        );
        assert.deepEqual(preview.moving, {
            subscriber_tenants: 1,
            subscriber_corrections: 0,
            subscriber_tax_origin_changes: 0,
            subscriber_vat_id_checks: 1,
        });
        assert.deepEqual(
            preview.replaced.map(({ field, previous, next }) => [field, previous, next]),
            [
                ['city', null, 'Hamburg'],
                ['country', 'DE', 'AT'],
                ['business', null, true],
            ],
        );
        assert.deepEqual(preview.corrected, {
            previous: { legalName: 'Fabrikam GmbH', vatId: null },
            corrected: { legalName: 'Wien GmbH', vatId: 'ATU12345678' },
        });
        assert.equal(preview.vatIdCheck, 'adopted');
        assert.match(preview.digest, /^[0-9a-f]{64}$/);
        assert.deepEqual(admin.seen.audited, [], 'a preview was audited');
        assert.ok(
            admin.seen.reads.every((read) => read.bypassed),
            'a read ran in the request frame',
        );
    });

    test('the preview says which payment methods go out of use, and which take over', async () => {
        const admin = await anAdministration();
        // Wien brings one payment method in use, and Fabrikam has two.
        const hold = admin.joinRepo.hold.bind(admin.joinRepo);
        admin.joinRepo.hold = async (...args) => {
            const state = await hold(...args);
            return {
                ...state,
                from: { ...state.from, paymentMethodsInUse: 1 },
                into: { ...state.into, paymentMethodsInUse: 2 },
            };
        };

        const preview = await admin.preview('wien', 'fabrikam');

        assert.deepEqual([preview.paymentMethodsOutOfUse, preview.paymentMethodsTakenOver], [2, 1]);
    });

    test('the join answers the subscriber everything moved to, and both records say so', async () => {
        const admin = await anAdministration();
        const { digest } = await admin.preview('wien', 'fabrikam');

        const { joinedInto } = await admin.join('wien', 'fabrikam', { previewDigest: digest });

        assert.deepEqual(
            [joinedInto.subscriberId, joinedInto.legalName, joinedInto.reason, joinedInto.joinedBy],
            [admin.idOf('fabrikam'), 'Wien GmbH', REASON, ANNA],
        );
        const into = await admin.record('fabrikam');
        assert.deepEqual(
            into.tenants.map((tenant) => [tenant.slug, tenant.unlinkedAt === null]),
            [
                ['wien', true],
                ['fabrikam', false],
            ],
        );
        assert.deepEqual(
            [into.subscriber.legalName, into.subscriber.vatId, into.subscriber.vatIdValidated],
            ['Wien GmbH', 'ATU12345678', true],
        );
        assert.deepEqual(
            into.joins.from.map((note) => [note.subscriberId, note.reason]),
            [[admin.idOf('wien'), REASON]],
        );
        assert.equal(into.joins.into, null);
        const joined = await admin.record('wien');
        assert.deepEqual(joined.tenants, []);
        assert.equal(joined.joins.into?.subscriberId, admin.idOf('fabrikam'));
        assert.deepEqual(joined.joins.from, []);
        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
        const [entry] = admin.seen.audited;
        assert.deepEqual(
            [entry.entityId, entry.changes?.fromSubscriberId, entry.changes?.reason],
            [admin.idOf('fabrikam'), admin.idOf('wien'), REASON],
        );
        assert.ok(
            admin.seen.reads.every((read) => read.bypassed),
            'a read ran in the request frame',
        );
    });

    test('the list marks a subscriber joined with the one it was joined into', async () => {
        const admin = await anAdministration();
        await admin.join('wien', 'fabrikam');

        const { subscribers } = await admin.list();

        const fabrikam = await admin.record('fabrikam');
        assert.deepEqual(subscribers.find((row) => row.id === admin.idOf('wien'))?.joinedInto, {
            subscriberId: admin.idOf('fabrikam'),
            customerNumber: fabrikam.subscriber.customerNumber,
        });
        assert.equal(subscribers.find((row) => row.id === admin.idOf('contoso'))?.joinedInto, null);
    });

    test('is announced and served only where joins are on', async () => {
        const kept = await anAdministration();
        const without = await aPlatform({ keepsJoins: true });

        assert.equal(kept.manifest.capabilities['subscribers.join'], true);
        assert.ok(kept.served(JOIN_ROUTE) && kept.served(PREVIEW_ROUTE));
        assert.equal(without.manifest.capabilities['subscribers.join'], undefined);
        assert.equal(without.served(JOIN_ROUTE), undefined);
        assert.equal(without.served(PREVIEW_ROUTE), undefined);
        assert.equal((await without.call(RECORD_ROUTE)(without.idOf('wien'))).joins, undefined);
    });
});

/**
 * The join's write aborted by the database the first `times` it is asked, as
 * a deadlock with a write holding one of the rows it moves aborts it: nothing
 * written, and the error the driver throws.
 */
const abortedBy = (admin, times) => {
    const join = admin.joinRepo.join.bind(admin.joinRepo);
    const asked = { times: 0 };
    admin.joinRepo.join = async (...args) => {
        asked.times += 1;
        if (asked.times <= times) throw new Error('deadlock detected');
        return join(...args);
    };
    return asked;
};

// @requirement SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards
describe('a join the database aborts', () => {
    test('is tried once more, and recorded once', async () => {
        const admin = await anAdministration();
        const asked = abortedBy(admin, 1);

        const joined = await admin.join('wien', 'fabrikam');

        assert.equal(joined.joinedInto.subscriberId, admin.idOf('fabrikam'));
        assert.equal(asked.times, 2);
        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
    });

    test('a second time, is answered with what aborted it, and nothing is recorded', async () => {
        const admin = await anAdministration();
        const asked = abortedBy(admin, 2);

        await assert.rejects(admin.join('wien', 'fabrikam'), /deadlock detected/);

        assert.equal(asked.times, 2);
        assert.deepEqual(admin.auditedActions(), []);
        assert.deepEqual(await admin.joinRepo.listFor([admin.idOf('wien')]), []);
    });

    test('is not tried again where the platform refuses it', async () => {
        const admin = await anAdministration();
        await admin.join('wien', 'fabrikam');
        const hold = admin.joinRepo.hold.bind(admin.joinRepo);
        let held = 0;
        admin.joinRepo.hold = async (...args) => {
            held += 1;
            return hold(...args);
        };

        await assert.rejects(
            admin.join('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_ALREADY_JOINED'),
        );
        assert.equal(held, 1);
    });
});

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe('a join whose preview changed', () => {
    /** The join asked for under a digest nobody was shown, its transactions counted. */
    async function joinedUnderAnotherPreview(present) {
        const transactions = { run: 0, open: false };
        const admin = await anAdministration({
            runner: {
                async run(work) {
                    transactions.run += 1;
                    transactions.open = true;
                    try {
                        return await work({});
                    } finally {
                        transactions.open = false;
                    }
                },
            },
        });
        const service = admin.moduleRef.get(SubscriberJoinService, { strict: false });
        const joining = service.join(
            admin.idOf('wien'),
            admin.idOf('fabrikam'),
            { kind: 'same-entity', reason: REASON, previewDigest: 'shown-before' },
            ANNA,
            (decision) => present(decision, { admin, transactions }),
        );
        return { admin, transactions, joining };
    }

    test('is shown as it stands once the transaction that refused it is over, still for every tenant', async () => {
        const shown = [];
        const { admin, transactions, joining } = await joinedUnderAnotherPreview(
            async (decision, { admin, transactions }) => {
                await admin.repo.listTenantLinks(decision.state.from.subscriber.id);
                shown.push({ open: transactions.open, ...admin.seen.reads.at(-1) });
                return { digest: decision.digest };
            },
        );

        await assert.rejects(joining, (error) => {
            refusedWith('SUBSCRIBER_JOIN_PREVIEW_CHANGED')(error);
            assert.equal(error.getStatus(), 409);
            assert.notEqual(error.getResponse().params.preview.digest, 'shown-before');
            return true;
        });
        assert.deepEqual(shown, [{ open: false, method: 'listTenantLinks', bypassed: true }]);
        assert.equal(transactions.run, 1);
        assert.deepEqual(await admin.joinRepo.listFor([admin.idOf('wien')]), []);
    });

    test('is not tried again where the new preview cannot be read', async () => {
        const { transactions, joining } = await joinedUnderAnotherPreview(async () => {
            throw new Error('connection lost');
        });

        await assert.rejects(joining, /connection lost/);
        assert.equal(transactions.run, 1);
    });
});

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe('a join is refused', () => {
    // @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
    test('without a reason, before anything about the subscribers is asked', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.join('wien', 'wien', { reason: '   ' }),
            refusedWith('SUBSCRIBER_JOIN_REASON_REQUIRED'),
        );
    });

    test('where the operator declares another legal entity', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.join('wien', 'fabrikam', { kind: 'takeover' }),
            refusedWith('SUBSCRIBER_TAKEOVER_IS_A_TRANSFER'),
        );
    });

    test('into itself', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.preview('wien', 'wien'),
            refusedWith('SUBSCRIBER_JOIN_SAME_SUBSCRIBER'),
        );
    });

    test('into a subscriber that still has a live tenant, naming it', async () => {
        const admin = await anAdministration();
        const contoso = await admin.record('contoso');

        await assert.rejects(
            admin.preview('wien', 'contoso'),
            refusedWith('SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT', {
                customerNumber: contoso.subscriber.customerNumber,
                tenantId: 't-contoso',
            }),
        );
    });

    test('from a subscriber without a live tenant', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.preview('fabrikam', 'wien'),
            refusedWith('SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT'),
        );
    });

    test('for a subscriber joined already, either way', async () => {
        const admin = await anAdministration();
        admin.repo.closeTenantLink(admin.idOf('contoso'));
        await admin.join('wien', 'fabrikam');
        const wien = await admin.record('wien');

        await assert.rejects(
            admin.preview('wien', 'contoso'),
            refusedWith('SUBSCRIBER_JOIN_ALREADY_JOINED', {
                customerNumber: wien.subscriber.customerNumber,
            }),
        );
        await assert.rejects(
            admin.preview('northwind', 'wien'),
            refusedWith('SUBSCRIBER_JOIN_ALREADY_JOINED', {
                customerNumber: wien.subscriber.customerNumber,
            }),
        );
    });

    // @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
    test('as invalid where it keeps written off an invoice of which nothing is, and nothing moves', async () => {
        const admin = await anAdministration();
        const service = admin.moduleRef.get(SubscriberJoinService, { strict: false });

        await assert.rejects(
            service.join(
                admin.idOf('wien'),
                admin.idOf('fabrikam'),
                {
                    kind: 'same-entity',
                    reason: REASON,
                    keepWrittenOff: [{ invoiceId: 'inv-9', reason: 'Discharged' }],
                },
                ANNA,
            ),
            (error) => {
                refusedWith('SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE', { invoiceId: 'inv-9' })(error);
                assert.equal(error.getStatus(), 422);
                return true;
            },
        );
        assert.deepEqual(await admin.joinRepo.listFor([admin.idOf('wien')]), []);
    });

    test('for a subscriber nobody keeps', async () => {
        const admin = await anAdministration();

        await assert.rejects(
            admin.call(PREVIEW_ROUTE)(admin.idOf('wien'), { intoSubscriberId: 'no-such' }),
            refusedWith('SUBSCRIBER_NOT_FOUND', { subscriberId: 'no-such' }),
        );
    });

    test('where what it would do changed since the preview, with the preview as it stands', async () => {
        const admin = await anAdministration();
        const shown = await admin.preview('wien', 'fabrikam');
        await admin.repo.updateContact(
            admin.idOf('wien'),
            { invoiceEmail: 'billing@wien.example' },
            ANNA,
        );

        await assert.rejects(
            admin.join('wien', 'fabrikam', { previewDigest: shown.digest }),
            (error) => {
                refusedWith('SUBSCRIBER_JOIN_PREVIEW_CHANGED')(error);
                const { preview } = error.getResponse().params;
                assert.notEqual(preview.digest, shown.digest);
                assert.deepEqual(
                    preview.replaced.find((each) => each.field === 'invoiceEmail')?.next,
                    'billing@wien.example',
                );
                return true;
            },
        );
        assert.equal((await admin.record('wien')).joins.into, null, 'the join was made anyway');
    });
});

describe('a join while the subscriber to join is being reduced to what its documents need', () => {
    test('is refused, naming it, and nothing moves', async () => {
        const admin = await anAdministration();
        admin.reducing.add(admin.idOf('wien'));
        const wien = await admin.record('wien');

        await assert.rejects(
            admin.join('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY', {
                customerNumber: wien.subscriber.customerNumber,
            }),
        );
        await assert.rejects(
            admin.preview('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY'),
        );
        assert.equal((await admin.record('wien')).joins.into, null, 'the join was written');
        assert.deepEqual(admin.auditedActions(), []);
    });

    test('is made into a subscriber that is being reduced: it gains the tenant, and its reduction is abandoned for it', async () => {
        const admin = await anAdministration();
        admin.reducing.add(admin.idOf('fabrikam'));

        await admin.join('wien', 'fabrikam');

        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
    });
});

/** Begins the deletion of a tenant of the subscriber `slug` names, as the deletion run does. */
function deletionBegun(admin, slug, tenantId = `t-${slug}-old`) {
    return admin.tenantDeletions.begin({
        tenantId,
        subscriberId: admin.idOf(slug),
        subscriptionId: `sub-${tenantId}`,
        subscriptionEndId: `end-${tenantId}`,
        deletesOn: '2026-11-30',
        exportOfferedFrom: new Date('2026-10-31T00:00:00.000Z'),
        exportBlockedBySuspension: false,
        keep: [],
        startedAt: new Date('2026-11-29T23:00:00.000Z'),
        stores: [{ store: 'data', position: 0 }],
    });
}

// @requirement SC-PRIV-018 — A tenant's deletion can safely run again, and is done only once every store confirms
describe("a join while a deletion of either subscriber's tenants is under way", () => {
    test('is refused into a subscriber whose tenant is being deleted, naming it, and nothing moves', async () => {
        const admin = await anAdministration();
        await deletionBegun(admin, 'fabrikam');
        const fabrikam = await admin.record('fabrikam');

        await assert.rejects(
            admin.join('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_DELETION_UNDER_WAY', {
                customerNumber: fabrikam.subscriber.customerNumber,
            }),
        );
        await assert.rejects(
            admin.preview('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_DELETION_UNDER_WAY'),
        );
        assert.equal((await admin.record('wien')).joins.into, null, 'the join was written');
        assert.deepEqual(admin.auditedActions(), []);
    });

    test('is refused from a subscriber whose tenant is being deleted, naming it', async () => {
        const admin = await anAdministration();
        await deletionBegun(admin, 'wien', 't-wien');
        const wien = await admin.record('wien');

        await assert.rejects(
            admin.join('wien', 'fabrikam'),
            refusedWith('SUBSCRIBER_JOIN_DELETION_UNDER_WAY', {
                customerNumber: wien.subscriber.customerNumber,
            }),
        );
    });

    test('is made once that deletion has closed', async () => {
        const admin = await anAdministration();
        const begun = await deletionBegun(admin, 'fabrikam');
        await admin.tenantDeletions.close(begun.id, new Date('2026-11-30T09:00:00.000Z'));

        await admin.join('wien', 'fabrikam');

        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
    });

    test("is made where only an unrelated subscriber's tenant is being deleted", async () => {
        const admin = await anAdministration();
        await deletionBegun(admin, 'northwind');

        await admin.join('wien', 'fabrikam');

        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
    });
});

/**
 * Deletes the tenant `tenantId` on its day through the platform's deletion run,
 * over the administration's subscribers and the record its joins read.
 */
async function deletedByThePlatform(admin, tenantId) {
    const ports = { ...aDatabase(), records: admin.tenantDeletions };
    await ports.marks.markIfUnmarked({
        identifier: THIS_INSTALLATION,
        markedAt: ENDED_AT,
        markedBy: 'cli:ops',
    });
    const run = await setUp({ subscribers: admin.repo, shared: ports });
    await ended(run, tenantId);
    assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 0, failed: 0 });
    return admin.tenantDeletions.deletions.find((deletion) => deletion.tenantId === tenantId);
}

// @requirement SC-PRIV-027 — The deletion of a tenant ends its subscriber's link to it
describe('a returning customer whose earlier tenant the platform deleted', () => {
    test('leaves the subscriber it had without a live tenant, its link ended as the deletion closed', async () => {
        const admin = administrationOf(await aPlatform({ joins: true }));

        const deletion = await deletedByThePlatform(admin, 't-fabrikam');

        const { tenants } = await admin.record('fabrikam');
        assert.deepEqual(
            tenants.map(({ tenantId, unlinkedAt }) => [tenantId, unlinkedAt]),
            [['t-fabrikam', deletion.closedAt.toISOString()]],
        );
        assert.deepEqual(
            (await admin.call(LIST_ROUTE)({ withoutLiveTenant: 'true' })).subscribers.map(
                (subscriber) => subscriber.legalName,
            ),
            ['Fabrikam GmbH'],
        );
    });

    test('is joined into the subscriber it had', async () => {
        const admin = administrationOf(await aPlatform({ joins: true }));
        await deletedByThePlatform(admin, 't-fabrikam');

        await admin.join('wien', 'fabrikam');

        assert.deepEqual(admin.auditedActions(), ['SUBSCRIBER_JOINED']);
        assert.equal((await admin.record('wien')).joins.into?.subscriberId, admin.idOf('fabrikam'));
    });
});

// @requirement SC-ADM-049 — A join is shown before it is made, and held to what was shown
describe('a subscriber joined', () => {
    test('takes no correction of its identity or its business status', async () => {
        const admin = await anAdministration();
        await admin.join('wien', 'fabrikam');
        const wien = admin.idOf('wien');

        await assert.rejects(
            admin.call(IDENTITY_ROUTE)(
                wien,
                { kind: 'correction', legalName: 'Wien Neu GmbH', reason: 'Typo' },
                REQUEST,
            ),
            refusedWith('SUBSCRIBER_JOINED'),
        );
        await assert.rejects(
            admin.call(BUSINESS_ROUTE)(wien, { business: false, reason: 'Is a consumer' }, REQUEST),
            refusedWith('SUBSCRIBER_JOINED'),
        );
    });
});

/** Where the gateway's form sends the person back to. */
const FORM = {
    successUrl: `${APP_ORIGIN}/billing?done`,
    cancelUrl: `${APP_ORIGIN}/billing`,
    fallbackEmail: null,
};

/**
 * Moves the payment methods and their setups of `from` to `into`, as an
 * adapter's join moves every table that names a subscriber — which the
 * persistence contract holds each adapter to. The fake join keeps the
 * subscribers' own tables only.
 */
const movePaymentMethods = (admin, from, into) => {
    for (const row of [...admin.methods.setups, ...admin.methods.rows]) {
        if (row.subscriberId === admin.idOf(from)) row.subscriberId = admin.idOf(into);
    }
};

/** The administration with payment methods, and Wien's tenant having opened the gateway's form: `cs_1`. */
async function aFormOpenedByWien() {
    const admin = await anAdministration({ payments: true });
    await admin.payments.methods.startChange('t-wien', FORM);
    return admin;
}

/** The gateway confirming the card given on the form of `session`, naming the subscriber it was opened for. */
const confirmed = (admin, session, slug, paymentMethodRef) =>
    admin.payments.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            confirmation({
                eventId: `evt_${paymentMethodRef}`,
                sessionRef: session,
                subject: { kind: 'subscriber', subscriberId: admin.idOf(slug) },
                paymentMethodRef,
            }),
        ),
    );

const inUseAt = async (admin, slug) =>
    (await admin.methods.findActive(admin.idOf(slug)))?.paymentMethodRef ?? null;

// @requirement SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards
describe('a payment method confirmed on a form opened before the join', () => {
    test('is recorded for the subscriber it was joined into, and is the one in use there', async () => {
        const admin = await aFormOpenedByWien();
        await admin.join('wien', 'fabrikam');
        movePaymentMethods(admin, 'wien', 'fabrikam');

        assert.equal(await confirmed(admin, 'cs_1', 'wien', 'pm_after_join'), 'handled');

        assert.deepEqual(
            [await inUseAt(admin, 'fabrikam'), await inUseAt(admin, 'wien')],
            ['pm_after_join', null],
        );
        assert.notEqual(admin.methods.setups[0].completedAt, null, 'the setup stayed open');
    });

    test('is recorded there where the join moved the setup while the confirmation waited for it', async () => {
        const admin = await aFormOpenedByWien();
        const complete = admin.methods.completeSetup.bind(admin.methods);
        let joined = false;
        // What a database answers a confirmation that waited for the join's
        // row: the join has committed, and the setup no longer names the
        // subscriber the confirmation asked for.
        admin.methods.completeSetup = async (...args) => {
            if (!joined) {
                joined = true;
                await admin.join('wien', 'fabrikam');
                movePaymentMethods(admin, 'wien', 'fabrikam');
            }
            return complete(...args);
        };

        assert.equal(await confirmed(admin, 'cs_1', 'wien', 'pm_during_join'), 'handled');

        assert.equal(await inUseAt(admin, 'fabrikam'), 'pm_during_join');
    });

    test('follows the earlier subscriber where it was joined in turn into one before it', async () => {
        const admin = await aFormOpenedByWien();
        await admin.join('wien', 'fabrikam');
        movePaymentMethods(admin, 'wien', 'fabrikam');
        admin.repo.closeTenantLink(admin.idOf('contoso'), new Date('2026-04-30T00:00:00.000Z'));
        await admin.join('fabrikam', 'contoso');
        movePaymentMethods(admin, 'fabrikam', 'contoso');

        assert.equal(await confirmed(admin, 'cs_1', 'wien', 'pm_after_two_joins'), 'handled');

        assert.equal(await inUseAt(admin, 'contoso'), 'pm_after_two_joins');
    });

    test("is refused where the session is another subscriber's, joined or not", async () => {
        const admin = await aFormOpenedByWien();
        await admin.payments.methods.startChange('t-northwind', FORM);
        await admin.join('wien', 'fabrikam');
        movePaymentMethods(admin, 'wien', 'fabrikam');

        assert.equal(await confirmed(admin, 'cs_2', 'wien', 'pm_crossed'), 'handled');

        assert.deepEqual(
            [await inUseAt(admin, 'fabrikam'), await inUseAt(admin, 'northwind')],
            [null, null],
        );
        assert.equal(admin.methods.setups[1].completedAt, null, "Northwind's setup was used up");
    });
});

/** Who changes the tenant's own details, as its billing area names its user. */
const TENANT_USER = 'web:owner@wien.example:tenant-self-service';

/**
 * The operator joining Wien into Fabrikam while the next call of `method`
 * waits for Wien's row, as the join's row lock makes it wait: the call then
 * meets the subscriber joined, which the database's guard refuses a change of.
 */
const joinedWhileWaiting = (admin, method) => {
    const write = admin.repo[method].bind(admin.repo);
    let joined = false;
    admin.repo[method] = async (...args) => {
        if (!joined) {
            joined = true;
            await admin.join('wien', 'fabrikam');
        }
        return write(...args);
    };
};

// @requirement SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards
describe('a change of a subscriber that waited for its join', () => {
    for (const [where, options] of [
        ['', undefined],
        [' from a billing area that changes only the city', { changeable: ['city'] }],
    ]) {
        test(`made by the tenant's user${where}, lands at the subscriber it was joined into`, async () => {
            const admin = await anAdministration();
            joinedWhileWaiting(admin, 'updateContact');
            const subscribers = new SubscriberService(admin.repo, {}, null, admin.joinRepo);

            const changed = await subscribers.changeContactOfTenant(
                't-wien',
                { city: 'Graz' },
                TENANT_USER,
                options,
            );

            assert.equal(changed.id, admin.idOf('fabrikam'));
            assert.deepEqual(
                [
                    (await admin.repo.findById(admin.idOf('fabrikam'))).city,
                    (await admin.repo.findById(admin.idOf('wien'))).city,
                ],
                // The subscriber joined keeps no contact: the join emptied it.
                ['Graz', null],
            );
        });
    }

    test('made by the operator, is answered as a change of a joined subscriber is', async () => {
        const admin = await anAdministration();
        joinedWhileWaiting(admin, 'correctIdentity');

        await assert.rejects(
            admin.call(IDENTITY_ROUTE)(
                admin.idOf('wien'),
                { kind: 'correction', legalName: 'Wien Neu GmbH', reason: 'Typo' },
                REQUEST,
            ),
            refusedWith('SUBSCRIBER_JOINED'),
        );
        assert.equal((await admin.repo.findById(admin.idOf('wien'))).legalName, 'Wien GmbH');
    });

    test('that failed for another reason, is passed on as it failed', async () => {
        const admin = await anAdministration();
        const failure = new Error('the connection was reset');
        const attempts = [];
        admin.repo.updateContact = async () => {
            attempts.push('updateContact');
            throw failure;
        };
        admin.repo.correctIdentity = async () => {
            attempts.push('correctIdentity');
            throw failure;
        };
        const subscribers = new SubscriberService(admin.repo, {}, null, admin.joinRepo);

        await assert.rejects(
            subscribers.changeContactOfTenant('t-wien', { city: 'Graz' }, TENANT_USER),
            (error) => error === failure,
        );
        await assert.rejects(
            admin.call(IDENTITY_ROUTE)(
                admin.idOf('wien'),
                { kind: 'correction', legalName: 'Wien Neu GmbH', reason: 'Typo' },
                REQUEST,
            ),
            (error) => error === failure,
        );
        assert.deepEqual(attempts, ['updateContact', 'correctIdentity'], 'a write was tried again');
    });
});

describe('the subscriber a reference kept outside the installation belongs to', () => {
    test('names a cycle no join could write, rather than following it', async () => {
        const joinsOf = (pairs) => {
            let asked = 0;
            return {
                async listFor(ids) {
                    // A cycle followed would ask without end: past this, the
                    // test fails rather than holds the run.
                    asked += 1;
                    if (asked > 10) throw new Error('asked about joins without end');
                    return pairs
                        .filter((pair) => pair.some((id) => ids.includes(id)))
                        .map(([fromSubscriberId, intoSubscriberId]) => ({
                            fromSubscriberId,
                            intoSubscriberId,
                        }));
                },
            };
        };
        const subscribersOver = (pairs) =>
            new SubscriberService(new FakeSubscriberRepository(), {}, null, joinsOf(pairs));

        assert.equal(await subscribersOver([]).currentIdOf('a'), 'a');
        assert.equal(
            await subscribersOver([
                ['a', 'b'],
                ['b', 'c'],
            ]).currentIdOf('a'),
            'c',
        );
        await assert.rejects(
            subscribersOver([
                ['a', 'b'],
                ['b', 'a'],
            ]).currentIdOf('a'),
            /Subscriber a is joined in a cycle, a → b → a/,
        );
    });
});

// @requirement SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards
describe('joining subscribers', () => {
    test('turned on without anywhere to join them, refuses to start, saying so', async () => {
        await assert.rejects(
            aPlatform({ joins: true, keepsJoins: false }),
            /subscriberJoins is on, but there is nowhere to join subscribers/,
        );
    });

    test('refuses to start beside a database that would let a join leave rows behind', async () => {
        const unguarded = {
            protectionProblem: async () => 'subscriber_payments lacks its trigger',
        };

        await assert.rejects(
            Test.createTestingModule({
                imports: [
                    SubscriberJoinModule.forRoot({
                        subscriberJoinRepository: unguarded,
                        subscriberRepository: {},
                        transactionRunner: { run: (fn) => fn({}) },
                    }),
                ],
            })
                .compile()
                .then((moduleRef) => moduleRef.init()),
            /Joining subscribers cannot start:\n- subscriber_payments lacks its trigger/,
        );
    });
});

/**
 * What a join of a returning customer hands its store, on the installation
 * whose zone is `timeZone`: two subscribers of Muster GmbH, the earlier one's
 * tenant gone.
 */
async function aWriteIn(timeZone) {
    const subscribers = new FakeSubscriberRepository();
    const earlier = await subscribers.createForTenant({
        tenantId: 't-old',
        legalName: 'Muster GmbH',
    });
    const returning = await subscribers.createForTenant({
        tenantId: 't-new',
        legalName: 'Muster GmbH',
    });
    subscribers.closeTenantLink(earlier.id, new Date('2026-03-31T00:00:00.000Z'));
    const joins = new FakeSubscriberJoinRepository(subscribers);
    const writes = [];
    const join = joins.join.bind(joins);
    joins.join = (write, tx) => {
        writes.push(write);
        return join(write, tx);
    };
    const service = new SubscriberJoinService(
        joins,
        { run: (work) => work(undefined) },
        subscribers,
        null,
        { timeZone },
    );
    await service.join(returning.id, earlier.id, { kind: 'same-entity', reason: REASON }, ANNA);
    assert.equal(writes.length, 1, 'the join wrote nothing');
    return writes[0];
}

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a join takes a write-off back on a day', () => {
    test('the installation’s, whatever the server’s, at the moment it is made', async () => {
        // A day apart at every moment: fourteen hours ahead of UTC, and twelve behind.
        const ahead = await aWriteIn('Etc/GMT-14');
        const behind = await aWriteIn('Etc/GMT+12');

        assert.equal(ahead.joinedOn, dayInZone(ahead.joinedAt, 'Etc/GMT-14'));
        assert.equal(behind.joinedOn, dayInZone(behind.joinedAt, 'Etc/GMT+12'));
        assert.notEqual(ahead.joinedOn, behind.joinedOn);
    });
});
