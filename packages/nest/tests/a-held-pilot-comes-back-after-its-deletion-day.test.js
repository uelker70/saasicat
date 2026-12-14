// A pilot whose deletion the platform holds comes back after its deletion day
// as it would have before it (`SC-CANC-039`): its data is all still there, and
// nobody deletes it. It is a pilot no more then, and its deletion is lifted.
// Everybody else is refused from the day on, and so is a tenant of which nobody
// can tell whether it is a pilot — without being told of a day that has come.
// While the platform holds the deletion no day is named, and what is confirmed
// is compared with what the page showed, that it showed no day included.
//
// Fahrschule Weber is a pilot. Its subscription ended on 30 September, its data
// was to be deleted on 30 October, Berlin time; it comes back on 15 December
// (`helpers/subscription-return.js`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ERROR_MESSAGES_DE, resolveErrorMessage } from '@saasicat/core';

import { TenantAccessService } from '../dist/index.js';
import {
    assertADeletionFirstRefusesTheReturn,
    assertAMarkTakenOffMeanwhileRefusesTheReturn,
    assertAReturnFirstKeepsTheTenant,
} from './helpers/a-return-beside-a-deletion.js';
import { heldBy } from './helpers/offer-for-a-tenant-that-ended.js';
import {
    ADMIN,
    ADMIN_TAG,
    DELETES_ON,
    DELETION_DAY,
    LAST_MOMENT,
    RETURN_AT,
    STANDARD_MONTHLY,
    SubscriptionRow,
    TENANT,
    V2,
    WEEKS_AFTER_THE_DAY,
    aReturnHeldAfterItsChecks,
    aTenantThatEnded,
    contractsOf,
    endsOf,
    reasonsOf,
    refusedWritingNothing,
    whatIsKept,
} from './helpers/subscription-return.js';
import {
    LockingHolds,
    aDatabase,
    aSubscriberForEveryTenant,
    contracted,
} from './helpers/tenant-deletion.js';

const BEFORE_THE_YEAR = new Date('2026-01-01T00:00:00.000Z');
const NOTHING_DUE = { deleted: 0, halted: 0, failed: 0 };

const aHeldPilot = (options = {}) => aTenantThatEnded({ ...options, row: { isPilot: true } });

/** The application takes the mark off, or puts it on. */
const mark = (tenant, isPilot) => Object.assign(tenant.subscription.row, { isPilot });

const comingBack = (tenant, at, choice = {}) =>
    tenant.service.takeOut(TENANT, { ...STANDARD_MONTHLY, ...choice }, ADMIN, at);
const previewed = (tenant, at) => tenant.service.preview(TENANT, STANDARD_MONTHLY, at);

/** What `tenant`'s return logs as errors from now on. */
function errorsOf(tenant) {
    const said = [];
    tenant.service.logger.error = (message) => said.push(message);
    return said;
}

/**
 * The ways it is not known whether the subscription that ended is a pilot: how
 * the application's port answers, and whether the return has to say so.
 */
const NOT_KNOWN = [
    ['has no subscription of the tenant any more', (row) => Object.assign(row, { answer: null })],
    [
        'answers with another subscription, though that one is a pilot',
        (row) => Object.assign(row, { answer: { id: 'subscription-of-another' } }),
    ],
    ['says nothing of it', (row) => Object.assign(row, { answer: { isPilot: undefined } })],
    [
        'does not answer for it',
        (row) => {
            row.fails = Object.assign(new Error('Anna Weber cannot be read'), { code: 'P1001' });
        },
    ],
];

/** `tenant`'s subscription as its port answers it: as it stands unless `answer` or `fails` says otherwise. */
function answering(tenant) {
    const { subscription } = tenant;
    const asItStands = subscription.findForTenant.bind(subscription);
    subscription.findForTenant = async (tenantId, tx) => {
        if (subscription.fails) throw subscription.fails;
        const record = await asItStands(tenantId, tx);
        return subscription.answer === undefined
            ? record
            : subscription.answer && { ...record, ...subscription.answer };
    };
    return subscription;
}

async function aTenantNotKnown(make) {
    const tenant = await aHeldPilot();
    make(answering(tenant));
    return tenant;
}

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a held pilot that comes back after its deletion day', () => {
    for (const [when, at] of [
        ['in the first moment of the day', DELETION_DAY],
        ['six weeks after it', WEEKS_AFTER_THE_DAY],
    ]) {
        test(`${when}: its subscription runs from then, it is a pilot no more, and its deletion is lifted`, async () => {
            const tenant = await aHeldPilot();

            const returned = await comingBack(tenant, at);

            assert.equal(returned.periodStart, at);
            const { status, isPilot, canceledEffectiveAt, currentPeriodStart } =
                tenant.subscription.row;
            assert.deepEqual(
                { status, isPilot, canceledEffectiveAt, currentPeriodStart },
                {
                    status: 'ACTIVE',
                    isPilot: false,
                    canceledEffectiveAt: null,
                    currentPeriodStart: at,
                },
            );
            assert.deepEqual(
                endsOf(tenant).map((end) => end.liftedAt),
                [at],
            );
            assert.deepEqual(
                reasonsOf(tenant).map((reason) => [reason.kind, reason.liftedAt, reason.liftedBy]),
                [['ended', at, ADMIN_TAG]],
            );
            const [contract] = await contractsOf(tenant);
            assert.deepEqual(contract.effectiveFrom, at);
            assert.deepEqual(contract.entitlementSnapshot.features, ['CORE', 'REPORTS']);
            const access = new TenantAccessService(tenant.holds, new Reflector());
            assert.equal((await access.accessOf(TENANT)).state, 'open');
        });
    }

    test('the run that held its deletion deletes nothing once it is back', async () => {
        const tenant = await aHeldPilot();
        assert.deepEqual(await tenant.run.service.deleteDue(DELETION_DAY), {
            ...NOTHING_DUE,
            halted: 1,
        });

        await comingBack(tenant, WEEKS_AFTER_THE_DAY);

        const nextRun = new Date(WEEKS_AFTER_THE_DAY.getTime() + 15 * 60 * 1000);
        assert.deepEqual(await tenant.run.service.deleteDue(nextRun), NOTHING_DUE);
        assert.deepEqual(tenant.records.deletions, []);
    });

    test('a later end has a day of its own and nothing of the first, and on that day it is deleted', async () => {
        const tenant = await aHeldPilot();
        await tenant.run.service.deleteDue(DELETION_DAY);
        await comingBack(tenant, WEEKS_AFTER_THE_DAY);
        const [contract] = await contractsOf(tenant);
        const secondEnd = new Date('2027-03-14T23:00:00.000Z');
        Object.assign(tenant.subscription.row, {
            canceledAt: new Date('2027-02-10T09:00:00.000Z'),
            canceledEffectiveAt: secondEnd,
        });
        await tenant.contracts.terminate(contract.id, {
            tenantId: TENANT,
            effectiveUntil: secondEnd,
            status: 'terminated',
        });

        assert.deepEqual(await tenant.subscriptionEnds.recordEnded(secondEnd), { ended: 1 });

        assert.deepEqual(
            endsOf(tenant).map((end) => [end.deletesOn, end.deletionHeld]),
            [
                [DELETES_ON, { from: DELETION_DAY, by: ['pilot'] }],
                ['2027-04-14', null],
            ],
        );
        const onItsDay = new Date('2027-04-14T08:00:00.000Z');
        assert.deepEqual(await tenant.run.service.deleteDue(onItsDay), {
            ...NOTHING_DUE,
            deleted: 1,
        });
    });

    test('is audited with the day its end named, and the pilot among the special terms that ended', async () => {
        const tenant = await aHeldPilot();

        await comingBack(tenant, WEEKS_AFTER_THE_DAY);

        const [{ action, changes }] = tenant.calls.audited;
        assert.equal(action, 'SUBSCRIPTION_RETURNED');
        assert.equal(changes.deletesOn, DELETES_ON);
        assert.deepEqual(changes.endedSpecialTerms, ['isPilot']);
    });

    test('an invoice still unpaid keeps it read-only for that invoice alone', async () => {
        const tenant = await aHeldPilot();
        await heldBy(tenant, 'overdue');

        await comingBack(tenant, WEEKS_AFTER_THE_DAY);

        const access = await new TenantAccessService(tenant.holds, new Reflector()).accessOf(
            TENANT,
        );
        assert.deepEqual(
            [access.state, access.holds.map((hold) => hold.kind)],
            ['read-only', ['overdue']],
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('after the deletion day whatever else refuses a return refuses a held pilot’s', () => {
    for (const [what, code, holdBack] of [
        ['suspended by the operator', 'TENANT_SUSPENDED', (tenant) => heldBy(tenant, 'suspended')],
        [
            'whose deletion has begun',
            'TENANT_BEING_DELETED',
            (tenant) => heldBy(tenant, 'deleting'),
        ],
        [
            'with a contract that still runs',
            'TENANT_RETURN_CONTRACT_STILL_RUNNING',
            (tenant) => contracted(tenant, TENANT, BEFORE_THE_YEAR),
        ],
    ]) {
        test(`one ${what}`, async () => {
            const tenant = await aHeldPilot();
            await holdBack(tenant);

            await refusedWritingNothing(tenant, comingBack(tenant, WEEKS_AFTER_THE_DAY), code);
        });
    }

    test('one without a payment method where a gateway takes them', async () => {
        const tenant = await aHeldPilot({ gateway: true });

        await refusedWritingNothing(
            tenant,
            comingBack(tenant, WEEKS_AFTER_THE_DAY),
            'TENANT_RETURN_PAYMENT_METHOD_REQUIRED',
        );
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('where nobody can tell whether the subscription is a pilot', () => {
    for (const [what, make] of NOT_KNOWN) {
        test(`because the application ${what}: after the day no way back, and nothing said of the day`, async () => {
            const tenant = await aTenantNotKnown(make);
            errorsOf(tenant);

            const refused = await refusedWritingNothing(
                tenant,
                comingBack(tenant, WEEKS_AFTER_THE_DAY),
                'TENANT_READ_ONLY',
            );

            assert.equal(JSON.stringify(refused).includes(DELETES_ON), false);
            assert.deepEqual(await previewed(tenant, WEEKS_AFTER_THE_DAY), {
                refusal: 'pilot-unknown',
                deletesOn: null,
            });
        });
    }

    test('before the day it comes back as anybody does, its preview naming no day', async () => {
        const tenant = await aTenantNotKnown((row) =>
            Object.assign(row, { answer: { id: 'subscription-of-another' } }),
        );

        const preview = await previewed(tenant, LAST_MOMENT);
        await comingBack(tenant, LAST_MOMENT, { expectedDeletesOn: null });

        assert.deepEqual([preview.refusal, preview.deletesOn], [null, null]);
        assert.equal(tenant.subscription.row.status, 'ACTIVE');
    });

    test('a read that fails is said to the operator by its code, without what it names, and one that answers is not', async () => {
        const [[, notFound]] = NOT_KNOWN;
        const [, failing] = NOT_KNOWN.at(-1);
        const silent = await aTenantNotKnown(notFound);
        const nothing = errorsOf(silent);
        assert.equal(await silent.service.mayComeBack(TENANT, WEEKS_AFTER_THE_DAY), false);
        assert.deepEqual(nothing, []);

        const tenant = await aTenantNotKnown(failing);
        const said = errorsOf(tenant);
        assert.equal(await tenant.service.mayComeBack(TENANT, WEEKS_AFTER_THE_DAY), false);
        assert.equal(await tenant.service.mayComeBack(TENANT, LAST_MOMENT), true);

        assert.equal(said.length, 2, 'each time it was asked');
        assert.ok(said[0].includes(TENANT) && said[0].includes('P1001'), said[0]);
        assert.equal(said[0].includes('Anna Weber'), false);
    });

    test('a read that fails on the transaction fails the return, before the day as well, and nothing stays', async () => {
        const tenant = await aHeldPilot();
        const reading = tenant.subscription.findForTenant.bind(tenant.subscription);
        tenant.subscription.findForTenant = async (tenantId, tx) => {
            if (tx) throw new Error('the connection was closed');
            return reading(tenantId);
        };
        const before = await whatIsKept(tenant);

        for (const at of [RETURN_AT, WEEKS_AFTER_THE_DAY]) {
            await assert.rejects(comingBack(tenant, at), /the connection was closed/);
        }

        assert.deepEqual(await whatIsKept(tenant), before);
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('what a tenant whose deletion the platform holds is shown before it comes back', () => {
    for (const [when, at] of [
        ['before its deletion day', RETURN_AT],
        ['after it', WEEKS_AFTER_THE_DAY],
    ]) {
        test(`a pilot ${when}: the terms, and no deletion day`, async () => {
            const preview = await previewed(await aHeldPilot(), at);

            assert.deepEqual([preview.refusal, preview.deletesOn], [null, null]);
            assert.equal(preview.periodStart, at);
            assert.equal(preview.price.totalNet, 59);
        });
    }

    for (const [what, isPilot, holdBack, shown] of [
        [
            'a suspended tenant, though no pilot: why not, and no day',
            false,
            (tenant) => heldBy(tenant, 'suspended'),
            { refusal: 'suspended', deletesOn: null },
        ],
        [
            'a pilot with a contract that still runs: why not, and no day',
            true,
            (tenant) => contracted(tenant, TENANT, BEFORE_THE_YEAR),
            { refusal: 'contract-still-running', deletesOn: null },
        ],
        [
            'a pilot whose deletion has begun: why not, and its day, since nothing holds it any more',
            true,
            (tenant) => heldBy(tenant, 'deleting'),
            { refusal: 'deletion-begun', deletesOn: DELETES_ON },
        ],
    ]) {
        test(what, async () => {
            const tenant = await aTenantThatEnded({ row: { isPilot } });
            await holdBack(tenant);

            assert.deepEqual(await previewed(tenant, RETURN_AT), shown);
        });
    }
});

/** Asserts that `body` names `deletesOn` and says a whole sentence, in English and in German. */
function assertNamesTheDay(body, deletesOn) {
    assert.deepEqual([body.params, body.dayParams], [{ deletesOn }, ['deletesOn']]);
    for (const sentence of [body.message, resolveErrorMessage(body, ERROR_MESSAGES_DE)]) {
        assert.doesNotMatch(sentence, /[{}]|null/);
    }
}

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a return is confirmed against the day the page showed, or that it showed none', () => {
    test('none shown and the deletion still held: it comes back', async () => {
        for (const at of [RETURN_AT, WEEKS_AFTER_THE_DAY]) {
            const tenant = await aHeldPilot();

            await comingBack(tenant, at, { expectedDeletesOn: null });

            assert.equal(tenant.subscription.row.status, 'ACTIVE');
        }
    });

    test('none shown, and the application took the mark off since: refused with the day that applies now', async () => {
        const tenant = await aHeldPilot();
        assert.equal((await previewed(tenant, RETURN_AT)).deletesOn, null);
        mark(tenant, false);

        const refused = await refusedWritingNothing(
            tenant,
            comingBack(tenant, RETURN_AT, { expectedDeletesOn: null }),
            'TENANT_RETURN_DELETION_DAY_CHANGED',
        );

        assertNamesTheDay(refused, DELETES_ON);
    });

    test('none shown, and the mark taken off since the day has come: refused for the day', async () => {
        const tenant = await aHeldPilot();
        mark(tenant, false);

        const refused = await refusedWritingNothing(
            tenant,
            comingBack(tenant, WEEKS_AFTER_THE_DAY, { expectedDeletesOn: null }),
            'TENANT_RETURN_DELETION_DAY_REACHED',
        );

        assertNamesTheDay(refused, DELETES_ON);
    });

    test('a day shown, and the deletion held since: refused without one, in a sentence that has no hole', async () => {
        const tenant = await aTenantThatEnded();
        const { deletesOn } = await previewed(tenant, RETURN_AT);
        assert.equal(deletesOn, DELETES_ON);
        mark(tenant, true);

        const refused = await refusedWritingNothing(
            tenant,
            comingBack(tenant, RETURN_AT, { expectedDeletesOn: deletesOn }),
            'TENANT_RETURN_DELETION_DAY_CHANGED',
        );

        assertNamesTheDay(refused, null);
    });

    test('it is asked before the plan is: a page that showed neither the day nor the version on sale is told of the day', async () => {
        const tenant = await aTenantThatEnded();

        await refusedWritingNothing(
            tenant,
            comingBack(tenant, RETURN_AT, { planVersionId: V2.id, expectedDeletesOn: null }),
            'TENANT_RETURN_DELETION_DAY_CHANGED',
        );
    });

    test('nothing sent: nothing is compared, whether a day applies or not', async () => {
        for (const isPilot of [true, false]) {
            const tenant = await aTenantThatEnded({ row: { isPilot } });

            await comingBack(tenant, RETURN_AT);

            assert.equal(tenant.subscription.row.status, 'ACTIVE');
        }
    });
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe(
    'what changed between the confirmation and the write is found under the lock',
    { timeout: 5000 },
    () => {
        for (const [what, at, { isPilot, shown }, code, named] of [
            [
                'after the day the mark is taken off: refused for the day',
                WEEKS_AFTER_THE_DAY,
                { isPilot: true, shown: null },
                'TENANT_RETURN_DELETION_DAY_REACHED',
                DELETES_ON,
            ],
            [
                'before the day the mark is taken off and none was shown: refused with the day that applies',
                RETURN_AT,
                { isPilot: true, shown: null },
                'TENANT_RETURN_DELETION_DAY_CHANGED',
                DELETES_ON,
            ],
            [
                'the tenant is marked a pilot and a day was shown: refused without one',
                RETURN_AT,
                { isPilot: false, shown: DELETES_ON },
                'TENANT_RETURN_DELETION_DAY_CHANGED',
                null,
            ],
        ]) {
            test(what, async () => {
                const tenant = await aTenantThatEnded({ row: { isPilot } });
                const held = aReturnHeldAfterItsChecks(tenant);
                const returning = comingBack(tenant, at, { expectedDeletesOn: shown });
                await Promise.race([held.arrived, returning]);
                mark(tenant, !isPilot);
                held.open();

                assertNamesTheDay(await refusedWritingNothing(tenant, returning, code), named);
            });
        }
    },
);

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('a held pilot that comes back in two tabs at once', { timeout: 5000 }, () => {
    test('the second, reading whether it is a pilot once the first is written, finds no end left and not a day that has come', async () => {
        const tenant = await aHeldPilot();
        const { subscription } = tenant;
        const reading = subscription.findForTenant.bind(subscription);
        subscription.findForTenant = async (...asked) => {
            subscription.findForTenant = reading;
            await comingBack(tenant, WEEKS_AFTER_THE_DAY);
            return reading(...asked);
        };

        await assert.rejects(
            comingBack(tenant, WEEKS_AFTER_THE_DAY),
            (error) => error.response?.code === 'TENANT_RETURN_NOT_ENDED',
        );
    });
});

/** One installation in memory, its one subscription a pilot that ended. */
function anInstallation() {
    const subscription = new SubscriptionRow({ isPilot: true });
    return {
        ports: { ...aDatabase(), holds: new LockingHolds(), subscriptions: subscription },
        subscribers: aSubscriberForEveryTenant(),
        writes: subscription,
        takeTheMarkOff: async () => {
            subscription.row.isPilot = false;
        },
    };
}

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe(
    'a held pilot coming back at the moment its deletion could begin',
    { timeout: 5000 },
    () => {
        test('the deletion first: the return waits for it and is refused, as the tenant is being deleted', () =>
            assertADeletionFirstRefusesTheReturn(anInstallation()));

        test('the return first: the deletion waits for it and begins nothing, and the tenant is back', () =>
            assertAReturnFirstKeepsTheTenant(anInstallation()));

        test('the mark taken off while it waits: the return reads the pilot once it has the lock, and is refused', () =>
            assertAMarkTakenOffMeanwhileRefusesTheReturn(anInstallation()));
    },
);
