// A read-only tenant whose subscription ended may come back until its deletion
// day (`SC-CANC-039`, `SC-ADM-062`): its administrator enters a payment method
// and takes out a new subscription, though no invoice is open. The exception
// is decided where every tenant request is checked — `TenantAccessService` —,
// which asks the return whether the tenant can come back, so on the day it
// cannot the route says why rather than only that the tenant is read-only. A
// suspension and a deletion under way have no such exception.
//
// Fahrschule Weber's subscription ended on 30 September, its data is deleted
// on 30 October, Berlin time (`helpers/subscription-return.js`). Each request
// is the platform's own route, with the mark and guards it carries.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import {
    SubscriptionReturnDto,
    TenantAccessStateController,
    TenantAdminGuard,
    TenantBillingController,
    TenantSubscriptionReturnController,
} from '../dist/billing/index.js';
import { TENANT_ACCESS_MARK_KEY } from '../dist/index.js';
import { TenantPaymentMethodController } from '../dist/payments/index.js';
import {
    DELETES_ON,
    DELETION_DAY,
    ENDED,
    LAST_MOMENT,
    RETURN_AT,
    STANDARD_MONTHLY,
    TENANT,
    V3,
    WEEKS_AFTER_THE_DAY,
    aTenantThatEnded,
    concludedBeforeTheContractsAreRead,
    endsOf,
    requestOf,
    routeOf,
} from './helpers/subscription-return.js';
import { RUN, ZONE, contracted } from './helpers/tenant-deletion.js';

/** The subscription as it runs: never cancelled. */
const RUNNING = { row: { canceledAt: null, canceledEffectiveAt: null }, ended: false };

/** `request` to `handler` of `controller`, as a guard sees it. */
const contextFor = (controller, handler, request = requestOf()) => ({
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => controller.prototype[handler],
    getClass: () => controller,
});

const takingOut = (request) => contextFor(TenantSubscriptionReturnController, 'takeOut', request);
const enteringAPaymentMethod = () => contextFor(TenantPaymentMethodController, 'startSetup');
const cancelling = () => contextFor(TenantBillingController, 'cancelSubscription');

const refusedWith = (type, code) => (error) =>
    error instanceof type && error.getResponse().code === code;

/** Holds the tenant back with an open reason of `kind`. */
const heldBy = (tenant, kind) =>
    tenant.holds.record({
        tenantId: TENANT,
        kind,
        reference: kind === 'overdue' ? 'invoice-2026-09' : null,
        note: null,
        since: ENDED,
        recordedBy: kind === 'suspended' ? 'cli:ops' : RUN,
    });

/**
 * What `GET billing/access` tells the user `request` carries; `beforeThePilotIsRead`
 * runs where it reads whether the tenant is a pilot.
 */
async function accessStateFor(tenant, request, beforeThePilotIsRead = async () => {}) {
    tenant.access.answerEndsFrom({
        exportDeliveredBy: 'platform',
        endsOf: async (tenantId, ids) =>
            (await tenant.ends.listFor(ids)).filter((end) => end.tenantId === tenantId),
        endsWithDownloadsOf: async () => [],
        pilotsOf: async (_tenantId, ids) => {
            await beforeThePilotIsRead();
            return new Map(ids.map((id) => [id, tenant.subscription.row.isPilot]));
        },
    });
    return new TenantAccessStateController(ZONE, null, tenant.access).state(request, null);
}

/** Runs the rest of the test at `now`, as the clock reads. */
const at = (t, now) => t.mock.timers.enable({ apis: ['Date'], now: now.getTime() });

/** The properties `validate` finds fault with in `body`, sent to the route, and what it keeps of it. */
async function validated(body) {
    const dto = plainToInstance(SubscriptionReturnDto, body);
    const errors = await validate(dto, { whitelist: true });
    return { faults: errors.map((error) => error.property), dto };
}

// @requirement SC-ADM-062 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return
// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a read-only tenant entering the payment method it comes back with', () => {
    test('is let through until its deletion day, though no invoice is open', async (t) => {
        at(t, LAST_MOMENT);
        const tenant = await aTenantThatEnded();

        await tenant.access.enforce(enteringAPaymentMethod(), TENANT);
    });

    test('is refused from its deletion day on', async (t) => {
        at(t, DELETION_DAY);
        const tenant = await aTenantThatEnded();

        await assert.rejects(
            tenant.access.enforce(enteringAPaymentMethod(), TENANT),
            refusedWith(ForbiddenException, 'TENANT_READ_ONLY'),
        );
    });

    test('is refused where it cannot come back, though read-only: its subscription runs', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded(RUNNING);
        await heldBy(tenant, 'overdue');

        await assert.rejects(
            tenant.access.enforce(enteringAPaymentMethod(), TENANT),
            refusedWith(ForbiddenException, 'TENANT_READ_ONLY'),
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('coming back through the route', () => {
    test('its administrator comes back, and the check lets the request through', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();
        await tenant.access.enforce(takingOut(), TENANT);

        const returned = await routeOf(tenant).takeOut(requestOf(), {
            ...STANDARD_MONTHLY,
            expectedDeletesOn: DELETES_ON,
        });

        assert.equal(returned.planVersionId, V3.id);
        assert.equal(returned.periodStartDays.from, '2026-10-20');
        assert.equal(tenant.subscription.row.status, 'ACTIVE');
        assert.deepEqual(
            endsOf(tenant).map((end) => end.liftedAt),
            [RETURN_AT],
        );
    });

    test('for the tenant the session names: a tenant in the body is no field of it', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();

        await routeOf(tenant).takeOut(requestOf(), {
            ...STANDARD_MONTHLY,
            tenantId: 'tenant-2',
        });

        assert.equal(tenant.calls.audited[0].tenantId, TENANT);
    });

    test('a user who is not its administrator is refused by the route’s guard', () => {
        const route = TenantSubscriptionReturnController.prototype.takeOut;
        assert.ok((Reflect.getMetadata('__guards__', route) ?? []).includes(TenantAdminGuard));
        assert.throws(
            () => new TenantAdminGuard().canActivate(takingOut(requestOf('USER'))),
            refusedWith(ForbiddenException, 'TENANT_ADMIN_REQUIRED'),
        );
    });

    test('the operator acting as the tenant is refused, and nothing is written', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();
        const asOperator = requestOf();
        await tenant.access.enforce(takingOut(asOperator), TENANT, { actingAsOperator: true });

        await assert.rejects(
            routeOf(tenant).takeOut(asOperator, STANDARD_MONTHLY),
            refusedWith(ForbiddenException, 'TENANT_RETURN_NOT_FOR_OPERATOR'),
        );
        await assert.rejects(
            routeOf(tenant).takeOut(requestOf('SUPER_ADMIN'), STANDARD_MONTHLY),
            refusedWith(ForbiddenException, 'TENANT_RETURN_NOT_FOR_OPERATOR'),
        );
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
    });

    test('a suspended tenant is refused by the check', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();
        await heldBy(tenant, 'suspended');

        await assert.rejects(
            tenant.access.enforce(takingOut(), TENANT),
            refusedWith(ForbiddenException, 'TENANT_SUSPENDED'),
        );
    });

    test('a tenant being deleted is refused by the check', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();
        await heldBy(tenant, 'deleting');

        await assert.rejects(
            tenant.access.enforce(takingOut(), TENANT),
            refusedWith(ForbiddenException, 'TENANT_BEING_DELETED'),
        );
    });

    test('from its deletion day the check says why, naming the day', async (t) => {
        at(t, DELETION_DAY);
        const tenant = await aTenantThatEnded();

        await assert.rejects(tenant.access.enforce(takingOut(), TENANT), (error) => {
            assert.ok(error instanceof ConflictException);
            assert.equal(error.getResponse().code, 'TENANT_RETURN_DELETION_DAY_REACHED');
            assert.deepEqual(error.getResponse().params, { deletesOn: DELETES_ON });
            assert.deepEqual(error.getResponse().dayParams, ['deletesOn']);
            return true;
        });
    });

    test('a tenant whose subscription runs has nothing to come back from', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded(RUNNING);
        await tenant.access.enforce(takingOut(), TENANT);

        await assert.rejects(
            routeOf(tenant).takeOut(requestOf(), STANDARD_MONTHLY),
            refusedWith(ConflictException, 'TENANT_RETURN_NOT_ENDED'),
        );
    });

    test('a page that showed another deletion day is refused with the day that applies, and nothing is written', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();

        await assert.rejects(
            routeOf(tenant).takeOut(requestOf(), {
                ...STANDARD_MONTHLY,
                expectedDeletesOn: '2026-10-31',
            }),
            (error) => {
                assert.ok(error instanceof ConflictException);
                assert.equal(error.getResponse().code, 'TENANT_RETURN_DELETION_DAY_CHANGED');
                assert.deepEqual(error.getResponse().params, { deletesOn: DELETES_ON });
                assert.deepEqual(error.getResponse().dayParams, ['deletesOn']);
                return true;
            },
        );
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
        assert.deepEqual(
            endsOf(tenant).map((end) => end.liftedAt),
            [null],
        );
    });

    test('a plan the catalogue does not sell is refused as the plan route refuses it', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();

        await assert.rejects(
            routeOf(tenant).takeOut(requestOf(), { plan: 'PLATINUM', billingCycle: 'MONTHLY' }),
            refusedWith(NotFoundException, 'PLAN_NOT_IN_CATALOG'),
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('what the route shows before the tenant comes back', () => {
    test('the terms with the days of the first period, and what stands in the way of the plan', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded({ usage: { users: 5 } });

        const standard = await routeOf(tenant).preview(requestOf('USER'), STANDARD_MONTHLY);
        const starter = await routeOf(tenant).preview(requestOf('USER'), {
            plan: 'STARTER',
            billingCycle: 'MONTHLY',
        });

        assert.equal(standard.refusal, null);
        assert.equal(standard.periodEndDays.from, '2026-11-20');
        assert.deepEqual(standard.blockers, []);
        assert.deepEqual(
            starter.blockers.map((blocker) => blocker.code),
            ['QUOTA_OVER_TARGET'],
        );
    });

    test('from the deletion day, why not', async (t) => {
        at(t, DELETION_DAY);
        const tenant = await aTenantThatEnded();

        assert.deepEqual(await routeOf(tenant).preview(requestOf(), STANDARD_MONTHLY), {
            refusal: 'deletion-day-reached',
            deletesOn: DELETES_ON,
        });
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('whom the tenant’s state offers to come back', () => {
    test('its administrator, until the deletion day', async (t) => {
        at(t, LAST_MOMENT);
        const tenant = await aTenantThatEnded();

        assert.equal((await accessStateFor(tenant, requestOf())).mayReturn, true);
    });

    test('nobody else of the tenant, and not the operator', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();

        assert.equal((await accessStateFor(tenant, requestOf('USER'))).mayReturn, false);
        assert.equal((await accessStateFor(tenant, requestOf('SUPER_ADMIN'))).mayReturn, false);
    });

    test('nobody from the deletion day, or while the tenant is suspended', async (t) => {
        at(t, DELETION_DAY);
        const late = await aTenantThatEnded();
        assert.equal((await accessStateFor(late, requestOf())).mayReturn, false);

        t.mock.timers.setTime(RETURN_AT.getTime());
        const suspended = await aTenantThatEnded();
        await heldBy(suspended, 'suspended');
        assert.equal((await accessStateFor(suspended, requestOf())).mayReturn, false);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
// @requirement SC-ADM-062 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return
describe('a pilot whose deletion the platform holds past its day', () => {
    test('enters a payment method and comes back through the route, its page having shown no day', async (t) => {
        at(t, WEEKS_AFTER_THE_DAY);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });

        await tenant.access.enforce(enteringAPaymentMethod(), TENANT);
        await tenant.access.enforce(takingOut(), TENANT);
        const shown = await routeOf(tenant).preview(requestOf(), STANDARD_MONTHLY);
        await routeOf(tenant).takeOut(requestOf(), {
            ...STANDARD_MONTHLY,
            expectedDeletesOn: shown.deletesOn,
        });

        assert.equal(shown.deletesOn, null);
        const { status, isPilot } = tenant.subscription.row;
        assert.deepEqual([status, isPilot], ['ACTIVE', false]);
    });

    test('its page having shown no day, it is refused with the day through the route once it is a pilot no more', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });
        const { deletesOn } = await routeOf(tenant).preview(requestOf(), STANDARD_MONTHLY);
        tenant.subscription.row.isPilot = false;

        await assert.rejects(
            routeOf(tenant).takeOut(requestOf(), {
                ...STANDARD_MONTHLY,
                expectedDeletesOn: deletesOn,
            }),
            (error) => {
                assert.equal(error.getResponse().code, 'TENANT_RETURN_DELETION_DAY_CHANGED');
                assert.deepEqual(error.getResponse().params, { deletesOn: DELETES_ON });
                return true;
            },
        );
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
    });

    test('the operator acting as it is refused, and nothing is written', async (t) => {
        at(t, WEEKS_AFTER_THE_DAY);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });
        const asOperator = requestOf();
        await tenant.access.enforce(takingOut(asOperator), TENANT, { actingAsOperator: true });

        await assert.rejects(
            routeOf(tenant).takeOut(asOperator, STANDARD_MONTHLY),
            refusedWith(ForbiddenException, 'TENANT_RETURN_NOT_FOR_OPERATOR'),
        );
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
    });

    test('its state offers the way back to its administrator alone, and names no day', async (t) => {
        at(t, WEEKS_AFTER_THE_DAY);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });

        const told = await accessStateFor(tenant, requestOf());
        assert.deepEqual([told.mayReturn, 'returnRefusal' in told], [true, false]);
        assert.equal(told.reasons[0].deletesOn, null);
        for (const role of ['USER', 'SUPER_ADMIN']) {
            const other = await accessStateFor(tenant, requestOf(role));
            assert.deepEqual([other.mayReturn, 'returnRefusal' in other], [false, false]);
        }
    });

    test('its state read while it comes back beside it says neither a day nor that the day has come', async (t) => {
        at(t, WEEKS_AFTER_THE_DAY);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });

        const told = await accessStateFor(tenant, requestOf(), () =>
            routeOf(tenant).takeOut(requestOf(), STANDARD_MONTHLY),
        );

        assert.deepEqual([told.mayReturn, 'returnRefusal' in told], [false, false]);
        assert.equal(told.reasons[0].deletesOn, null);
    });

    test('where it cannot be read whether it is one, both requests are refused as read-only from the day on, and let through before it', async (t) => {
        at(t, DELETION_DAY);
        const tenant = await aTenantThatEnded({ row: { isPilot: true } });
        tenant.service.logger.error = () => {};
        tenant.subscription.findForTenant = async () => {
            throw new Error('the connection was closed');
        };

        for (const request of [enteringAPaymentMethod(), takingOut()]) {
            await assert.rejects(
                tenant.access.enforce(request, TENANT),
                refusedWith(ForbiddenException, 'TENANT_READ_ONLY'),
            );
        }
        t.mock.timers.setTime(LAST_MOMENT.getTime());
        await tenant.access.enforce(enteringAPaymentMethod(), TENANT);
        await tenant.access.enforce(takingOut(), TENANT);
    });
});

// @requirement SC-CANC-036 — A tenant that cannot come back because a contract still runs is told so
describe('while a contract of the ended subscription still runs', () => {
    /** The tenant at the return, its contract recorded without an end. */
    async function aTenantStillContracted() {
        const tenant = await aTenantThatEnded();
        await contracted(tenant, TENANT, new Date('2026-01-01T00:00:00.000Z'));
        return tenant;
    }

    test('its administrator is told why in place of the way back, and nobody else is', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantStillContracted();

        const told = await accessStateFor(tenant, requestOf());
        assert.equal(told.mayReturn, false);
        assert.equal(told.returnRefusal, 'contract-still-running');
        for (const role of ['USER', 'SUPER_ADMIN']) {
            assert.equal('returnRefusal' in (await accessStateFor(tenant, requestOf(role))), false);
        }
    });

    test('the check refuses the route with it, and entering a payment method as read-only', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantStillContracted();

        await assert.rejects(
            tenant.access.enforce(takingOut(), TENANT),
            refusedWith(ConflictException, 'TENANT_RETURN_CONTRACT_STILL_RUNNING'),
        );
        await assert.rejects(
            tenant.access.enforce(enteringAPaymentMethod(), TENANT),
            refusedWith(ForbiddenException, 'TENANT_READ_ONLY'),
        );
    });

    test('the state read while a return is concluded beside it names no contract as running', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();
        concludedBeforeTheContractsAreRead(tenant, () =>
            routeOf(tenant).takeOut(requestOf(), {
                ...STANDARD_MONTHLY,
                expectedDeletesOn: DELETES_ON,
            }),
        );

        const told = await accessStateFor(tenant, requestOf());

        assert.equal(told.mayReturn, false);
        assert.equal('returnRefusal' in told, false);
    });

    test('of a tenant whose subscription did not end, its contract is not asked for', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded(RUNNING);
        await heldBy(tenant, 'overdue');
        concludedBeforeTheContractsAreRead(tenant, () => assert.fail('asked for its contracts'));

        assert.equal((await accessStateFor(tenant, requestOf())).mayReturn, false);
    });
});

// @requirement SC-ADM-062 — A suspended tenant cannot act; a read-only one writes only to pay, leave or return
describe('the other exceptions stay as they were', () => {
    test('a route through which the tenant leaves is let through on its deletion day as well', async (t) => {
        at(t, DELETION_DAY);
        const tenant = await aTenantThatEnded();

        await tenant.access.enforce(cancelling(), TENANT);
    });

    test('the route carries the mark of coming back, its preview the mark of writing nothing', () => {
        const route = TenantSubscriptionReturnController.prototype;
        assert.equal(Reflect.getMetadata(TENANT_ACCESS_MARK_KEY, route.takeOut), 'returns');
        assert.equal(Reflect.getMetadata(TENANT_ACCESS_MARK_KEY, route.preview), 'writes-nothing');
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the version the route reads from the body', () => {
    test('the version the preview showed is kept, as a plan change keeps it', async () => {
        const { faults, dto } = await validated(STANDARD_MONTHLY);

        assert.deepEqual(faults, []);
        assert.equal(dto.planVersionId, V3.id);
    });

    test('none at all passes, for the return to say whether it binds one', async () => {
        const { plan, billingCycle } = STANDARD_MONTHLY;

        assert.deepEqual((await validated({ plan, billingCycle })).faults, []);
    });

    for (const [what, planVersionId] of [
        ['an empty one', ''],
        ['a number', 3],
    ]) {
        test(`${what} is refused`, async () => {
            assert.deepEqual((await validated({ ...STANDARD_MONTHLY, planVersionId })).faults, [
                'planVersionId',
            ]);
        });
    }
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('the deletion day the route reads from the body', () => {
    test('that the page showed none is kept as that, and is not the same as saying nothing', async () => {
        const none = await validated({ ...STANDARD_MONTHLY, expectedDeletesOn: null });
        const nothing = await validated(STANDARD_MONTHLY);

        assert.deepEqual([none.faults, none.dto.expectedDeletesOn], [[], null]);
        assert.deepEqual([nothing.faults, nothing.dto.expectedDeletesOn], [[], undefined]);
    });

    for (const [what, expectedDeletesOn] of [
        ['an empty one', ''],
        ['a number', 20261030],
        ['a day no calendar has', '2026-02-30'],
        ['a day written another way', '30.10.2026'],
    ]) {
        test(`${what} is refused`, async () => {
            const { faults } = await validated({ ...STANDARD_MONTHLY, expectedDeletesOn });
            assert.deepEqual(faults, ['expectedDeletesOn']);
        });
    }
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('the amount due the route reads from the body', () => {
    test('is compared with what is due now, and a page that showed another is refused', async (t) => {
        at(t, RETURN_AT);
        const tenant = await aTenantThatEnded();

        await assert.rejects(
            routeOf(tenant).takeOut(requestOf(), { ...STANDARD_MONTHLY, expectedDueNet: 59 }),
            (error) => {
                assert.equal(error.getResponse().code, 'TENANT_RETURN_DUE_CHANGED');
                assert.equal(error.getResponse().preview.dueNet, null);
                return true;
            },
        );
        assert.equal(tenant.subscription.row.canceledEffectiveAt, ENDED);
    });

    test('that the page showed none is kept as that, and is not the same as saying nothing', async () => {
        const none = await validated({ ...STANDARD_MONTHLY, expectedDueNet: null });
        const nothing = await validated(STANDARD_MONTHLY);

        assert.deepEqual([none.faults, none.dto.expectedDueNet], [[], null]);
        assert.deepEqual([nothing.faults, nothing.dto.expectedDueNet], [[], undefined]);
    });

    test('nothing due and cents are amounts', async () => {
        for (const expectedDueNet of [0, 32.13]) {
            const { faults, dto } = await validated({ ...STANDARD_MONTHLY, expectedDueNet });
            assert.deepEqual([faults, dto.expectedDueNet], [[], expectedDueNet]);
        }
    });

    for (const [what, expectedDueNet] of [
        ['text', '32.13'],
        ['a part of a cent', 32.131],
        ['no number', Number.NaN],
    ]) {
        test(`${what} is refused`, async () => {
            const { faults } = await validated({ ...STANDARD_MONTHLY, expectedDueNet });
            assert.deepEqual(faults, ['expectedDueNet']);
        });
    }
});
