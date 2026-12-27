// Which changes of a tenant's plan are due and were not made, read over HTTP
// through the platform as an application composes it: only by the platform's
// administrator, only of the tenant the address names, across the tenants'
// row-level policy, and announced exactly where it is served.
//
// What is said of a change is decided in `ChangesNotMadeService` and held by its
// own suite.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { CHANGES_NOT_MADE_CAPABILITY } from '@saasicat/core';

import { AdminManifestService } from '../dist/platform/index.js';
import {
    OTHER_TENANT,
    PEOPLE,
    PLATFORMS,
    administrationOver,
} from './helpers/a-deletion-over-http.js';
import { misfitsOf } from './helpers/admin-api-schema.js';
import { auditLogReadBack } from './helpers/audit-log.js';
import { TENANT, WEEKS_BEFORE, anInstallation } from './helpers/operator-deletion.js';
import { subscriptionOf } from './helpers/retirement-fixtures.js';
import { contracted } from './helpers/tenant-deletion.js';

const HOUR = 3_600_000;
const DUE = new Date(WEEKS_BEFORE.getTime() - HOUR);
const CONTRACTED = new Date('2026-01-01T00:00:00.000Z');

/** The subscription of `tenantId`, moving to `pendingPlan` at `DUE`. */
const movingTo = (tenantId, pendingPlan) =>
    subscriptionOf(tenantId, {
        pendingPlan,
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: DUE,
        pendingChangeVersionId: `pv-${pendingPlan}`,
    });

/** What a run records of the change of `movingTo` it could not make. */
const attempt = (tenantId, toPlan, code) => ({
    tenantId,
    action: 'SCHEDULED_PLAN_CHANGE_FAILED',
    changes: {
        toPlan,
        toCycle: 'MONTHLY',
        toPlanVersionId: `pv-${toPlan}`,
        reason: 'contract-refused',
        code,
        params: { planKey: toPlan },
        error: 'at db-7',
    },
});

/**
 * Both tenants' administration an hour after a change of each came due, both to
 * the same plan and each refused for a reason of its own.
 * Each has a contract, unless `hasContract` is false, and the platform writes
 * them, unless `contractsAreWritten` is.
 */
async function theAdministration(t, { hasContract = true, ...options } = {}) {
    t.mock.timers.enable({ apis: ['Date'], now: WEEKS_BEFORE });
    const auditQuery = auditLogReadBack();
    auditQuery.enter(attempt(TENANT.id, 'STARTER', 'PLAN_NOT_SOLD_IN_CYCLE'), DUE);
    auditQuery.enter(attempt(OTHER_TENANT.id, 'STARTER', 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN'), DUE);
    const subscriptions = new Map(
        [TENANT, OTHER_TENANT].map(({ id }) => [id, movingTo(id, 'STARTER')]),
    );
    const tenant = await anInstallation({ hasEnded: false });
    if (hasContract) {
        for (const { id } of [TENANT, OTHER_TENANT]) await contracted(tenant, id, CONTRACTED);
    }
    const admin = await administrationOver(t, tenant, {
        subscriptions,
        auditQuery,
        scheduledChangesAreMade: true,
        contractsAreWritten: true,
        ...options,
    });
    return { admin, auditQuery, subscriptions };
}

const codesOf = ({ body }) =>
    body.changesNotMade.flatMap(({ reasons }) => reasons.map(({ code }) => code));

// @requirement SC-ADM-076 — The operator is shown a change of plan that is due and was not made
describe('who reads which changes of a tenant’s plan were not made', () => {
    for (const on of PLATFORMS) {
        test(`${on.name}: the operator, with the reason and without the error the log holds`, async (t) => {
            const { admin } = await theAdministration(t, { on });

            const { status, body } = await admin.changesNotMade();

            assert.equal(status, 200);
            assert.deepEqual(body, {
                changesNotMade: [
                    {
                        kind: 'scheduled-change',
                        since: DUE.toISOString(),
                        // The platform keeps no account here, so nothing is said of it.
                        charging: null,
                        subscriptionEnded: false,
                        reasons: [
                            {
                                reason: 'contract-refused',
                                recordedAt: DUE.toISOString(),
                                code: 'PLAN_NOT_SOLD_IN_CYCLE',
                                params: { planKey: 'STARTER' },
                            },
                        ],
                    },
                ],
            });
            assert.deepEqual(misfitsOf('AdminChangesNotMade', body), []);
        });

        for (const [who, as, code] of [
            ['nobody signed in', PEOPLE.nobody, 'NOT_AUTHENTICATED'],
            ['the administrator of that tenant', PEOPLE.itsAdministrator, 'SUPER_ADMIN_REQUIRED'],
            [
                'the administrator of another tenant',
                PEOPLE.anotherAdministrator,
                'SUPER_ADMIN_REQUIRED',
            ],
            ['somebody of the platform in another role', PEOPLE.support, 'SUPER_ADMIN_REQUIRED'],
        ]) {
            test(`${on.name}: ${who} is refused before anything is read`, async (t) => {
                const { admin } = await theAdministration(t, { on });

                const { status, body } = await admin.changesNotMade({ as });

                assert.deepEqual([status, body.code], [403, code]);
                assert.deepEqual(admin.looked, []);
            });
        }
    }

    test('each tenant is told of its own change and its own reason', async (t) => {
        const { admin } = await theAdministration(t);

        assert.deepEqual(codesOf(await admin.changesNotMade()), ['PLAN_NOT_SOLD_IN_CYCLE']);
        assert.deepEqual(codesOf(await admin.changesNotMade({ slug: OTHER_TENANT.slug })), [
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
        ]);
    });

    test('a tenant with nothing due answers an empty list, whatever another one has', async (t) => {
        const { admin, subscriptions } = await theAdministration(t);
        subscriptions.set(TENANT.id, subscriptionOf(TENANT.id));

        assert.deepEqual((await admin.changesNotMade()).body, { changesNotMade: [] });
    });

    test('a tenant the application does not have is not found, and no subscription is read', async (t) => {
        const { admin } = await theAdministration(t);

        const { status, body } = await admin.changesNotMade({ slug: 'nowhere' });

        assert.deepEqual([status, body.code], [404, 'TENANT_NOT_FOUND']);
        assert.deepEqual(admin.looked, [['tenant nowhere', true]]);
    });
});

// @requirement SC-ADM-076 — The operator is shown a change of plan that is due and was not made
describe('how it is read', () => {
    test('the tenant, its subscription and the log past the row-level policy of the tenants', async (t) => {
        const { admin } = await theAdministration(t);
        await admin.changesNotMade();

        assert.deepEqual(admin.looked, [
            [`tenant ${TENANT.slug}`, true],
            [`subscription of ${TENANT.id}`, true],
            [`SCHEDULED_PLAN_CHANGE_FAILED of ${TENANT.id}`, true],
        ]);
    });

    test('while the installation is locked for maintenance it answers', async (t) => {
        const { admin } = await theAdministration(t);
        admin.windows.lockBehindTheServicesBack(DUE);

        assert.equal((await admin.changesNotMade()).status, 200);
    });
});

// @requirement SC-ADM-076 — The operator is shown a change of plan that is due and was not made
// @requirement SC-COMP-008 — An implementation offers only what it can actually answer
describe('where it is announced', () => {
    const announced = async (admin) =>
        (await admin.moduleRef.get(AdminManifestService).getManifest()).capabilities[
            CHANGES_NOT_MADE_CAPABILITY
        ];

    test('with the tenants and their billing, beside the route', async (t) => {
        const { admin } = await theAdministration(t);

        assert.equal(CHANGES_NOT_MADE_CAPABILITY, 'subscriptions.changesNotMade');
        assert.equal(await announced(admin), true);
    });

    for (const [without, options] of [
        ['the tenants', { adminResources: false }],
        ['their billing', { tenantBilling: false }],
    ]) {
        test(`without ${without}, there is neither the announcement nor the route`, async (t) => {
            const { admin } = await theAdministration(t, options);

            assert.equal(await announced(admin), undefined);
            assert.equal((await admin.changesNotMade()).status, 404);
        });
    }

    test('an application that hands over no way to read its log starts, and leaves the change to the run first', async (t) => {
        const { admin } = await theAdministration(t, { auditQuery: null });
        assert.deepEqual((await admin.changesNotMade()).body, { changesNotMade: [] });

        t.mock.timers.setTime(DUE.getTime() + 48 * HOUR);
        const { body } = await admin.changesNotMade();
        assert.deepEqual(
            body.changesNotMade.map(({ reasons }) => reasons.map(({ reason }) => reason)),
            [['log-not-read']],
        );
    });

    for (const { contracts, contractsAreWritten, told, reasons } of [
        {
            contracts: 'writes the contracts',
            contractsAreWritten: true,
            told: 'not told',
            reasons: [],
        },
        {
            contracts: 'is only given the store of the contracts',
            contractsAreWritten: false,
            told: 'told',
            reasons: [['log-not-read']],
        },
    ]) {
        test(`where the platform ${contracts}, a change nobody tried of a tenant that never had one is ${told}`, async (t) => {
            const { admin } = await theAdministration(t, {
                auditQuery: null,
                hasContract: false,
                contractsAreWritten,
            });

            t.mock.timers.setTime(DUE.getTime() + 48 * HOUR);
            const { body } = await admin.changesNotMade();
            assert.deepEqual(
                body.changesNotMade.map((change) => change.reasons.map(({ reason }) => reason)),
                reasons,
            );
        });
    }

    test('an application that lets nothing make scheduled changes is told so, not that no attempt is on record', async (t) => {
        const { admin } = await theAdministration(t, { scheduledChangesAreMade: false });

        t.mock.timers.setTime(DUE.getTime() + 48 * HOUR);
        const { body } = await admin.changesNotMade();
        assert.deepEqual(
            body.changesNotMade.map(({ reasons }) => reasons.map(({ reason }) => reason)),
            [['no-run']],
        );
    });
});
