// The operator deletes a tenant with their own hand through the administration:
// the preview and the confirmation as the platform mounts them, over HTTP, on
// both platforms an installation runs Nest on and whether or not the
// application checks bodies with a `ValidationPipe`.
//
// What can be deleted and what a confirmation must carry is decided in
// `TenantOperatorDeletionService` and held by its own suites. Here it is who
// reaches it, what reaches it of a request, and what comes back.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import { TENANT_DELETE_NOW_CAPABILITY, TENANT_DELETION_CAPABILITY } from '@saasicat/core';

import { AdminResourcesService, MfaService } from '../dist/admin/index.js';
import {
    ChangesNotMadeService,
    SubscriberShrinkReadingService,
    SubscriptionEndCron,
    TenantDeletionAdminModule,
    TenantDeletionReadingService,
    TenantDeletionService,
    TenantOperatorDeletionService,
} from '../dist/billing/index.js';
import { RLS_BYPASS_PORT_TOKEN } from '../dist/index.js';
import { AdminManifestService } from '../dist/platform/index.js';
import {
    HeaderAuthGuard,
    OTHER_TENANT,
    PEOPLE,
    PIPES,
    PLATFORMS,
    administrationOver,
} from './helpers/a-deletion-over-http.js';
import { misfitsOf } from './helpers/admin-api-schema.js';
import {
    KEPT,
    NOT_BY_HAND,
    OPERATOR,
    OPERATOR_TAG,
    REASON,
    TENANT,
    WEEKS_AFTER,
    WEEKS_BEFORE,
    anInstallation,
    confirming,
    deleteByHand,
    inState,
    stateOf,
    suspend,
} from './helpers/operator-deletion.js';
import { DELETES_ON, aSubscriberForEveryTenant } from './helpers/tenant-deletion.js';

const DELETED = { deleted: 1, halted: 0, failed: 0 };
const SUBSCRIBER = `subscriber-${TENANT.id}`;
const UNKNOWN = 'nowhere';

/** Sets the clock of the process, which the routes and the second factor read, to `now`. */
const itIs = (t, now) => t.mock.timers.enable({ apis: ['Date'], now });

/** A tenant that ended, its administration over HTTP at `at`, three weeks before its day unless given. */
async function aTenant(t, { at = WEEKS_BEFORE, tenant, ...http } = {}) {
    itIs(t, at);
    const installation = tenant ?? (await anInstallation());
    return { tenant: installation, admin: await administrationOver(t, installation, http) };
}

/** A pilot whose day came two weeks ago. */
async function aHeldPilot(t) {
    const tenant = await anInstallation();
    tenant.subscriptions.pilots.add(`subscription-${TENANT.id}`);
    return aTenant(t, { tenant, at: WEEKS_AFTER });
}

/** Looks, and answers what confirms what was shown, with `given` in place of some of it. */
async function lookedAt(admin, given) {
    const { status, body } = await admin.preview();
    assert.equal(status, 200, JSON.stringify(body));
    return confirming(body, given);
}

/** Asserts that `ask` is answered `status` and `code`, and that nothing was written; answers the body. */
async function assertRefused(tenant, ask, status, code) {
    const before = await stateOf(tenant);
    const refused = await ask();
    assert.deepEqual([refused.status, refused.body.code], [status, code]);
    assert.deepEqual(await stateOf(tenant), before, 'a refusal writes nothing');
    return refused.body;
}

/** Who the administration turns away before anything of a tenant is read. */
const TURNED_AWAY = [
    ['nobody signed in', PEOPLE.nobody, 'NOT_AUTHENTICATED'],
    ['the administrator of that tenant', PEOPLE.itsAdministrator, 'SUPER_ADMIN_REQUIRED'],
    ['the administrator of another tenant', PEOPLE.anotherAdministrator, 'SUPER_ADMIN_REQUIRED'],
    ['somebody of the platform in another role', PEOPLE.support, 'SUPER_ADMIN_REQUIRED'],
];

const MINUTES = 60_000;
/** What the second factor refuses of an operator who reached it. */
const FACTOR_REFUSED = [
    ['without a code', async () => ({ code: '' }), 'MFA_REQUIRED'],
    [
        'with a code that expired',
        async ({ codeFrom }) => ({ code: await codeFrom(10 * MINUTES) }),
        'MFA_FAILED',
    ],
    ['with a code that is none', async () => ({ code: 'abcdef' }), 'MFA_FAILED'],
    [
        'who never set one up',
        async ({ codeFrom }) => ({ as: PEOPLE.operatorWithoutFactor, code: await codeFrom() }),
        'MFA_NOT_SET_UP',
    ],
];

// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-SEC-013 — The platform's own routes with lasting consequences check the second factor themselves
describe('who deletes a tenant through the administration', () => {
    for (const on of PLATFORMS) {
        for (const [who, as, code] of TURNED_AWAY) {
            test(`${on.name}: ${who} is refused both, with a valid code too, and is not told whether there is such a tenant`, async (t) => {
                const { tenant, admin } = await aTenant(t, { on });
                const body = await lookedAt(admin);
                admin.looked.length = 0;

                for (const ask of [
                    (slug) => admin.preview({ as, slug }),
                    (slug) => admin.confirm({ as, slug, body }),
                ]) {
                    const told = await assertRefused(tenant, () => ask(TENANT.slug), 403, code);
                    assert.deepEqual(
                        await assertRefused(tenant, () => ask(UNKNOWN), 403, code),
                        told,
                    );
                }
                assert.deepEqual(admin.looked, [], 'nothing was read');
            });
        }

        for (const [how, sent, code] of FACTOR_REFUSED) {
            test(`${on.name}: an operator ${how} looks and does not delete, and is not told whether there is such a tenant`, async (t) => {
                const { tenant, admin } = await aTenant(t, { on });
                const given = await sent(admin);
                assert.equal((await admin.preview({ as: given.as })).status, 200);
                const body = await lookedAt(admin);
                admin.looked.length = 0;

                const confirm = (slug) => admin.confirm({ slug, body, ...given });
                const told = await assertRefused(tenant, () => confirm(TENANT.slug), 401, code);
                assert.deepEqual(
                    await assertRefused(tenant, () => confirm(UNKNOWN), 401, code),
                    told,
                );
                assert.deepEqual(admin.looked, [], 'nothing was read');
            });
        }

        test(`${on.name}: the operator with a valid code deletes it`, async (t) => {
            const { tenant, admin } = await aTenant(t, { on });

            const { status, body } = await admin.confirm({ body: await lookedAt(admin) });

            assert.equal(status, 200);
            assert.deepEqual(body, {
                tenantId: TENANT.id,
                deletesOn: DELETES_ON,
                startedAt: WEEKS_BEFORE.toISOString(),
            });
            assert.deepEqual(misfitsOf('AdminTenantDeletionBegun', body), []);
            assert.equal(tenant.records.deletions.length, 1);
        });
    }

    test('everything is read across the tenants, outside the policy that keeps them apart', async (t) => {
        const { admin } = await aTenant(t);

        await admin.confirm({ body: await lookedAt(admin) });

        assert.ok(admin.looked.some(([what]) => what === `tenant ${TENANT.slug}`));
        assert.ok(admin.looked.some(([what]) => what === `reasons of ${TENANT.id}`));
        assert.deepEqual(
            admin.looked.filter(([, acrossTenants]) => !acrossTenants),
            [],
        );
    });
});

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('which tenant is deleted', () => {
    test('one the application does not have is answered as not found by both, and nothing more is read', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        admin.looked.length = 0;

        for (const ask of [admin.preview, admin.confirm]) {
            const refused = await assertRefused(
                tenant,
                () => ask({ slug: UNKNOWN, body }),
                404,
                'TENANT_NOT_FOUND',
            );
            assert.deepEqual(refused.params, { slug: UNKNOWN });
        }
        assert.deepEqual(admin.looked, [
            [`tenant ${UNKNOWN}`, true],
            [`tenant ${UNKNOWN}`, true],
        ]);
    });

    for (const { what, body: refusal, ...state } of NOT_BY_HAND) {
        test(`${what}: both say why, ${refusal.code}`, async (t) => {
            const { tenant, at } = await inState(state);
            const { admin } = await aTenant(t, { tenant, at });

            const { status, body } = await admin.preview();

            assert.equal(status, 200);
            const { message, ...said } = body.refusal;
            assert.deepEqual(said, refusal);
            assert.ok(message);
            assert.equal('digest' in body, false);
            assert.deepEqual(misfitsOf('AdminTenantDeletionPreview', body), []);
            const refused = await assertRefused(
                tenant,
                () => admin.confirm({ body: confirming({}) }),
                409,
                refusal.code,
            );
            assert.deepEqual(refused, body.refusal);
        });
    }

    test('one deleted since is not found, as the application has it no longer', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        await admin.confirm({ body });
        assert.deepEqual(await tenant.run.deleteDue(WEEKS_BEFORE), DELETED);
        admin.known.delete(TENANT.slug);

        for (const ask of [admin.preview, admin.confirm]) {
            await assertRefused(tenant, () => ask({ body }), 404, 'TENANT_NOT_FOUND');
        }
    });

    test('one whose subscriber was joined into another since is looked at again, and its record is kept with that one', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        tenant.subscribers.findByTenantId = async () => ({ id: 'subscriber-first' });

        const { preview } = await assertRefused(
            tenant,
            () => admin.confirm({ body }),
            409,
            'TENANT_DELETION_PREVIEW_CHANGED',
        );

        const { status } = await admin.confirm({ body: confirming(preview) });
        assert.equal(status, 200);
        assert.deepEqual(
            tenant.records.deletions.map(({ subscriberId }) => subscriberId),
            ['subscriber-first'],
        );
    });

    test('another tenant’s preview or name confirms nothing', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);

        const elsewhere = { ...body, previewDigest: 'f'.repeat(64) };
        await assertRefused(
            tenant,
            () => admin.confirm({ body: elsewhere }),
            409,
            'TENANT_DELETION_PREVIEW_CHANGED',
        );
        await assertRefused(
            tenant,
            () => admin.confirm({ body: { ...body, typedName: OTHER_TENANT.name } }),
            422,
            'TENANT_DELETION_NAME_NOT_MATCHING',
        );
        // The preview of the one tenant, sent to the other's route.
        await assertRefused(
            tenant,
            () => admin.confirm({ slug: OTHER_TENANT.slug, body }),
            409,
            'TENANT_DELETION_NO_END',
        );
    });
});

/** Bodies that carry no confirmation. `refusedBy` is the platform that takes none of the kind at all. */
const NO_CONFIRMATION = [
    { what: 'no body at all', sent: {} },
    { what: 'an empty object', sent: { raw: '{}' } },
    { what: 'a list', sent: { raw: '[]' } },
    { what: 'null', sent: { raw: 'null' }, refusedBy: 'Express' },
    { what: 'a number', sent: { raw: '5' }, refusedBy: 'Express' },
    { what: 'a text', sent: { raw: '"weber"' }, refusedBy: 'Express' },
    { what: 'true', sent: { raw: 'true' }, refusedBy: 'Express' },
];

/** What stands in a field where a text belongs. */
const NO_TEXT = [
    ['nothing', undefined],
    ['null', null],
    ['a number', 5],
    ['true', true],
    ['an object', { de: 'Missbrauch' }],
    ['a list', ['abuse']],
    ['an empty text', ''],
];

/** How each field of a confirmation is refused where it holds no text. */
const FIELDS = [
    ['previewDigest', 409, 'TENANT_DELETION_PREVIEW_CHANGED'],
    ['typedName', 422, 'TENANT_DELETION_NAME_NOT_MATCHING'],
    ['category', 422, 'TENANT_DELETION_CATEGORY_NOT_KNOWN'],
    ['reason', 422, 'TENANT_DELETION_REASON_REQUIRED'],
];

// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
// @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
describe('what reaches the deletion of a request', () => {
    for (const on of PLATFORMS) {
        for (const { pipe, options } of PIPES) {
            const here = `${on.name}, ${pipe}`;

            test(`${here}: a body that confirms nothing is refused with the preview to confirm, never as a failure`, async (t) => {
                const { tenant, admin } = await aTenant(t, { on, pipe: options });

                for (const { what, sent, refusedBy } of NO_CONFIRMATION) {
                    const before = await stateOf(tenant);
                    const { status, body } = await admin.confirm(sent);

                    if (refusedBy === on.name) {
                        assert.equal(status, 400, what);
                    } else {
                        assert.deepEqual(
                            [status, body.code],
                            [409, 'TENANT_DELETION_PREVIEW_CHANGED'],
                            what,
                        );
                        assert.deepEqual(body.preview.tenant, TENANT, what);
                    }
                    assert.deepEqual(await stateOf(tenant), before, what);
                }
            });

            test(`${here}: a field that holds no text is refused as a missing one, by the deletion’s own code`, async (t) => {
                const { tenant, admin } = await aTenant(t, { on, pipe: options });
                const body = await lookedAt(admin);

                for (const [field, status, code] of FIELDS) {
                    for (const [what, value] of NO_TEXT) {
                        const before = await stateOf(tenant);
                        const refused = await admin.confirm({ body: { ...body, [field]: value } });
                        assert.deepEqual(
                            [refused.status, refused.body.code],
                            [status, code],
                            `${field}: ${what}`,
                        );
                        assert.deepEqual(await stateOf(tenant), before, `${field}: ${what}`);
                    }
                }
            });

            test(`${here}: what is given arrives as it was written, and a field nobody asked for changes nothing`, async (t) => {
                const { tenant, admin } = await aTenant(t, { on, pipe: options });
                const reason = '  2210  ';
                const { status } = await admin.confirm({
                    body: {
                        ...(await lookedAt(admin, { reason })),
                        tenantId: OTHER_TENANT.id,
                        confirmedAt: WEEKS_AFTER.toISOString(),
                        actor: { email: 'anna@example.com' },
                    },
                });

                assert.equal(status, 200);
                const [record] = tenant.records.deletions;
                assert.equal(record.tenantId, TENANT.id);
                assert.deepEqual(record.byOperator, {
                    category: 'authority-order',
                    reason,
                    confirmedAt: WEEKS_BEFORE,
                });
                const [entry] = tenant.audit.entries;
                assert.equal(entry.actor.email, OPERATOR.email);
            });
        }

        test(`${on.name}: the preview asks for nothing, and a body beside it changes nothing`, async (t) => {
            const { admin } = await aTenant(t, { on });
            const asked = await admin.preview();

            assert.equal(asked.status, 200);
            assert.deepEqual(misfitsOf('AdminTenantDeletionPreview', asked.body), []);
            assert.deepEqual(asked.body.tenant, TENANT);
            assert.deepEqual(asked.body.keep, KEPT);
            for (const body of [{}, { previewDigest: 'x', tenantId: OTHER_TENANT.id }, []]) {
                assert.deepEqual(await admin.preview({ body }), asked);
            }
        });
    }
});

// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('a tenant that changed since the operator looked', () => {
    test('is refused with the preview as it stands, which then deletes it without looking again', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        await suspend(tenant);

        const refused = await assertRefused(
            tenant,
            () => admin.confirm({ body }),
            409,
            'TENANT_DELETION_PREVIEW_CHANGED',
        );

        assert.deepEqual(misfitsOf('AdminTenantDeletionPreview', refused.preview), []);
        assert.deepEqual(refused.preview.heldBy, [{ reason: 'suspended' }]);
        assert.deepEqual(refused.preview, (await admin.preview()).body);
        const { previewDigest } = confirming(refused.preview);
        const { status } = await admin.confirm({ body: { ...body, previewDigest } });
        assert.equal(status, 200);
    });

    test('of which the application does not say what it keeps is neither shown nor deleted, and nobody reads its answer', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        tenant.answer = async () => {
            throw new Error('Anna Weber is not reachable');
        };

        for (const ask of [admin.preview, admin.confirm]) {
            const refused = await assertRefused(
                tenant,
                () => ask({ body }),
                503,
                'TENANT_DELETION_KEEP_NOT_ANSWERED',
            );
            assert.equal(JSON.stringify(refused).includes('Anna'), false);
        }
    });
});

/** The operator's own part of the record of a deletion confirmed at `WEEKS_BEFORE`. */
const BY_OPERATOR = {
    category: 'authority-order',
    reason: REASON,
    confirmedAt: WEEKS_BEFORE.toISOString(),
    confirmedDays: { until: '2026-11-10', from: '2026-11-10' },
};

/** Asserts that nothing `answers` carry names the operator. */
function assertNamesNoOperator(answers) {
    const json = JSON.stringify(answers);
    for (const person of [OPERATOR.email, OPERATOR.userId, OPERATOR_TAG, OPERATOR.context]) {
        assert.equal(json.includes(person), false, `${person} in ${json}`);
    }
}

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
// @requirement SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person
describe('what is read of a deletion the operator began', () => {
    test('before its day: under way on the tenant’s page and in its subscriber’s record, with why and when, and by nobody’s name', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const previewed = await admin.preview();
        const begun = await admin.confirm({ body: confirming(previewed.body) });

        const { body: page } = await admin.read();
        const { body: record } = await admin.readOfSubscriber(SUBSCRIBER);

        assert.equal(page.deletion.status.kind, 'running');
        assert.equal(page.deletion.status.deletesOn, DELETES_ON);
        assert.deepEqual(page.deletion.record.byOperator, BY_OPERATOR);
        assert.equal(page.deletion.record.heldPastDay, null);
        assert.deepEqual(page.deletion.record.resumptions, []);
        assert.deepEqual(record.deletions, [page.deletion]);
        assert.deepEqual(misfitsOf('AdminTenantDeletion', page.deletion), []);
        assertNamesNoOperator([previewed, begun, page, record]);
        const [entry] = tenant.audit.entries;
        assert.deepEqual(entry.actor, OPERATOR);
    });

    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    // @requirement SC-ADM-075 — The operator deletes a tenant held past its day, guarded like an early deletion
    // @requirement SC-ADM-048 — Every day the administration shows is a day of the installation
    test('held past its day: the same routes, which say since when and on which day it was found held', async (t) => {
        const { tenant, admin } = await aHeldPilot(t);
        // Half past eleven in the evening in London is the next day in Berlin.
        const found = new Date('2026-12-02T23:30:00.000Z');
        assert.deepEqual(await tenant.run.deleteDue(found), { deleted: 0, halted: 1, failed: 0 });
        const held = {
            from: found.toISOString(),
            fromDays: { until: '2026-12-03', from: '2026-12-03' },
            by: ['pilot'],
        };
        assert.deepEqual(misfitsOf('AdminTenantDeletion', (await admin.read()).body.deletion), []);

        const previewed = await admin.preview();
        assert.deepEqual(misfitsOf('AdminTenantDeletionPreview', previewed.body), []);
        assert.deepEqual(previewed.body.heldPastDay, held);
        const body = confirming(previewed.body, { category: 'due', reason: 'Its day has come' });
        const { status } = await admin.confirm({ body });

        assert.equal(status, 200);
        const { deletion } = (await admin.read()).body;
        assert.equal(deletion.status.kind, 'running');
        assert.deepEqual(deletion.record.heldPastDay, held);
        assert.equal(deletion.record.byOperator.category, 'due');
        assert.deepEqual(misfitsOf('AdminTenantDeletion', deletion), []);
        assert.deepEqual(
            tenant.audit.entries.map(({ action }) => action),
            ['TENANT_DELETION_RELEASED'],
        );
    });

    test('carried out: the subscriber’s record still says all of it, the tenant’s page is gone', async (t) => {
        const { tenant, admin } = await aTenant(t);
        await admin.confirm({ body: await lookedAt(admin) });
        assert.deepEqual(await tenant.run.deleteDue(WEEKS_BEFORE), DELETED);
        admin.known.delete(TENANT.slug);

        assert.equal((await admin.read()).status, 404);
        const { body } = await admin.readOfSubscriber(SUBSCRIBER);
        const [deletion] = body.deletions;
        assert.equal(deletion.status.kind, 'deleted');
        assert.deepEqual(deletion.record.byOperator, BY_OPERATOR);
        assert.deepEqual(misfitsOf('AdminTenantDeletion', deletion), []);
        assertNamesNoOperator(body);
    });

    test('stands where the audit log cannot be written', async (t) => {
        const { tenant, admin } = await aTenant(t);
        const body = await lookedAt(admin);
        tenant.audit.log = async () => {
            throw new Error('the audit log is unreachable');
        };

        assert.equal((await admin.confirm({ body })).status, 200);
        assert.equal((await admin.read()).body.deletion.status.kind, 'running');
    });
});

// @requirement SC-OPS-018 — While the lock holds, neither a tenant's request nor a payment link reaches the application
describe('while the application is locked for maintenance', () => {
    test('the operator begins the deletion, and it is carried out once the lock is gone', async (t) => {
        const tenant = await anInstallation({ subscribers: aSubscriberForEveryTenant() });
        const { admin } = await aTenant(t, { tenant });
        const window = admin.windows.lockBehindTheServicesBack(WEEKS_BEFORE);
        const cron = admin.moduleRef.get(SubscriptionEndCron, { strict: false });

        const { status } = await admin.confirm({ body: await lookedAt(admin) });
        assert.equal(status, 200);
        await cron.recordAndRemind();
        assert.deepEqual(tenant.calls, [], 'no run goes while the lock holds');

        Object.assign(window, { endedAt: WEEKS_BEFORE, endedBy: OPERATOR_TAG });
        // The lock is read at most this often, so the clock passes it.
        t.mock.timers.setTime(WEEKS_BEFORE.getTime() + 15 * MINUTES);
        await cron.recordAndRemind();
        await untilClosed(tenant);
        assert.ok(tenant.calls.includes(`data.erase:${TENANT.id}`));
        assert.equal(admin.known.has(TENANT.slug), false);
    });
});

/** Waits for the deletion the run set off without waiting for it. */
async function untilClosed(tenant) {
    const until = performance.now() + 5_000;
    while (tenant.records.deletions.some((deletion) => deletion.closedAt === null)) {
        assert.ok(performance.now() < until, 'the run closed nothing within five seconds');
        await new Promise((resolve) => setImmediate(resolve));
    }
}

// @requirement SC-COMP-008 — An implementation offers only what it can actually answer
// @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
describe('where the administration offers to delete a tenant', () => {
    const manifestOf = (admin) => admin.moduleRef.get(AdminManifestService).getManifest();

    test('with the tenants and their billing, its manifest announces it beside where a deletion stands', async (t) => {
        const { admin } = await aTenant(t);
        const { capabilities } = await manifestOf(admin);

        assert.equal(TENANT_DELETE_NOW_CAPABILITY, 'deletions.deleteNow');
        assert.equal(capabilities[TENANT_DELETE_NOW_CAPABILITY], true);
        assert.equal(capabilities[TENANT_DELETION_CAPABILITY], true);
    });

    for (const [without, options] of [
        ['the tenants', { adminResources: false }],
        ['their billing', { tenantBilling: false }],
    ]) {
        test(`without ${without}, there is neither the offer nor a route`, async (t) => {
            const { admin } = await aTenant(t, options);
            const { capabilities } = await manifestOf(admin);

            assert.equal(capabilities[TENANT_DELETE_NOW_CAPABILITY], undefined);
            assert.equal((await admin.preview()).status, 404);
            assert.equal((await admin.confirm({ body: confirming({}) })).status, 404);
            assert.deepEqual(admin.looked, []);
        });
    }

    test('every entry a deletion writes to the audit log has a sentence in the manifest', async (t) => {
        const { tenant, admin } = await aHeldPilot(t);
        await admin.confirm({ body: await lookedAt(admin, { category: 'due' }) });
        const run = admin.moduleRef.get(TenantDeletionService, { strict: false });
        assert.deepEqual(await run.deleteDue(WEEKS_AFTER), DELETED);
        const early = await anInstallation();
        await deleteByHand(early);
        const written = [...tenant.audit.entries, ...early.audit.entries].map(
            ({ action }) => action,
        );
        assert.deepEqual(written.sort(), [
            'TENANT_DELETION_BROUGHT_FORWARD',
            'TENANT_DELETION_CLOSED',
            'TENANT_DELETION_RELEASED',
        ]);

        const { audit } = await manifestOf(admin);
        const sentences = new Map(audit.actions.map(({ key, ...said }) => [key, said]));
        for (const key of [...written, 'TENANT_DELETION_RESUMED']) {
            assert.ok(sentences.get(key)?.label, key);
            assert.equal(sentences.get(key).severity, 'high', key);
        }
    });
});

// @requirement SC-SEC-013 — The platform's own routes with lasting consequences check the second factor themselves
describe('mounted by hand', () => {
    /** What stands in for the platform's modules: each of `services` under its token. */
    const provided = (services) => ({
        module: class PlatformServices {},
        providers: [...services].map(([provide, useValue]) => ({ provide, useValue })),
        exports: [...services.keys()],
    });
    const reads = () =>
        new Map([
            [AdminResourcesService, {}],
            [TenantDeletionReadingService, {}],
            [SubscriberShrinkReadingService, {}],
            [ChangesNotMadeService, {}],
            [RLS_BYPASS_PORT_TOKEN, {}],
        ]);
    const starting = (services, guards = []) =>
        Test.createTestingModule({
            imports: [TenantDeletionAdminModule.forRoot({ guards, imports: [provided(services)] })],
        }).compile();

    test('without what deletes a tenant, or without the second factor, it does not start', async () => {
        await assert.rejects(
            () => starting(reads().set(MfaService, {})),
            /TenantOperatorDeletionService/,
        );
        await assert.rejects(
            () => starting(reads().set(TenantOperatorDeletionService, {})),
            /MfaService/,
        );
    });

    test('without the platform around it, it still acts across tenants and knows who confirmed', async (t) => {
        const frame = new AsyncLocalStorage();
        const calls = [];
        const noting = (what) => (given, _confirmation, actor) => {
            calls.push({ what, acrossTenants: frame.getStore() === 'bypass', actor });
            return { ...TENANT, given };
        };
        const services = reads()
            .set(AdminResourcesService, { getTenantDetail: noting('tenant') })
            .set(TenantOperatorDeletionService, {
                preview: noting('preview'),
                confirm: noting('confirm'),
            })
            .set(MfaService, { isEnabled: async () => true, verify: async () => true })
            .set(RLS_BYPASS_PORT_TOKEN, { runWithBypass: (work) => frame.run('bypass', work) });
        const moduleRef = await starting(services, [HeaderAuthGuard]);
        const app = moduleRef.createNestApplication({ logger: false });
        await app.listen(0, '127.0.0.1');
        t.after(() => app.close());
        const url = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/admin/tenants/weber`;
        const headers = { ...PEOPLE.operator, 'x-mfa-code': '123456' };

        for (const route of ['deletion/preview', 'deletion']) {
            const { status } = await fetch(`${url}/${route}`, { method: 'POST', headers });
            assert.equal(status, 200, route);
        }

        assert.deepEqual(
            calls.map(({ what, acrossTenants }) => [what, acrossTenants]),
            [
                ['tenant', true],
                ['preview', true],
                ['tenant', true],
                ['confirm', true],
            ],
        );
        assert.deepEqual(calls.at(-1).actor, OPERATOR);
    });
});
