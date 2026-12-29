// While a change of a tenant's plan is due and not made, the account waits, and
// nothing else in the administration says so. The operator's page of the tenant
// does: which change, since when, what that means for what is charged, and why
// (`SC-ADM-078`).
//
// Whether a change is due is the runs' own rule, asked here at its boundaries;
// the entries of the audit log are written by the runs themselves wherever the
// question is whether the page recognises them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { UnprocessableEntityException } from '@nestjs/common';

import { ChangesNotMadeService, RetirementMoveService } from '../dist/billing/index.js';
import { auditLogReadBack } from './helpers/audit-log.js';
import { ARCHIVE, anAccount, line, utc } from './helpers/charge-journal.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { DATE, noticeFor, recorded, subscriptionOf, told } from './helpers/retirement-fixtures.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { NOTHING_CACHED, bookingLockOver } from './helpers/subscription-bundle-routes.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const later = (from, ms) => new Date(from.getTime() + ms);

/** When the scheduled change is due: `DATE` too, so both kinds share one clock. */
const DUE = DATE;
const FIVE_MINUTES_ON = later(DUE, 5 * MINUTE);
const TWO_DAYS_ON = later(DUE, 2 * DAY);

const CHANGE_FAILED = 'SCHEDULED_PLAN_CHANGE_FAILED';
const MOVE_FAILED = 'PLAN_VERSION_RETIREMENT_MOVE_FAILED';

/** STANDARD by the month, moving to STARTER at `DUE`. */
const changing = (given = {}) =>
    subscriptionOf('t1', {
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: DUE,
        pendingChangeVersionId: 'pv-starter-2',
        ...given,
    });

/** What the run records of the change `changing` schedules. */
const ATTEMPT = {
    toPlan: 'STARTER',
    toCycle: 'MONTHLY',
    toPlanVersionId: 'pv-starter-2',
    reason: 'contract-refused',
    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
    params: { planKey: 'STARTER' },
};

/** The contract of a tenant from the start of the year until `until`, ended there if at all. */
const contractUntil = (until = null) => ({ from: utc('2026-01-01'), until, status: 'active' });
/** A contract ended with a subscription that was ended at once: over, whenever it is asked for. */
const endedAtOnce = (until) => ({ ...contractUntil(until), status: 'terminated' });
const isInForce = ({ from, until, status }, at) =>
    status === 'active' && from <= at && (until === null || until > at);

/**
 * What the operator is told of `sub`. `notices` are the retirements it was told
 * of, `contracts` those of the tenant, `bookings` its add-ons, `attempts` what the audit log holds —
 * `[action, changes, moment, tenant]` — and `log: null`, `run: false`,
 * `journal: false` and `store: false` an installation without the port, the run,
 * the account or a store of contracts. `reads` is told each read of a contract.
 */
async function asked(
    sub,
    now,
    {
        notices = [],
        contracts = [contractUntil()],
        attempts = [],
        log = auditLogReadBack(),
        run = true,
        journal = true,
        freeze = true,
        store = true,
        bookings = [],
        reads = [],
        record,
    } = {},
) {
    for (const [action, changes, at = DUE, tenantId = 't1'] of attempts) {
        log.enter({ tenantId, action, changes }, at);
    }
    // A port the application wires none of arrives as `undefined`, as Nest hands
    // over what is optional and not provided.
    const service = new ChangesNotMadeService(
        { findForTenant: async (tenantId) => (tenantId === 't1' ? sub : null) },
        { timeZone: 'UTC' },
        record === undefined ? await told(...notices) : (record ?? undefined),
        run ? { findDuePendingPlanChanges: async () => [] } : undefined,
        journal ? {} : undefined,
        freeze
            ? {
                  hasContractInForce: async (_tenant, at) => {
                      reads.push('in-force');
                      return contracts.some((c) => isInForce(c, at));
                  },
              }
            : undefined,
        store
            ? {
                  list: async ({ tenantId }) => {
                      reads.push(`list of ${tenantId}`);
                      return contracts;
                  },
              }
            : undefined,
        log ?? undefined,
        { listBySubscription: async () => bookings },
    );
    return service.ofTenant('t1', now);
}

/** Each entry as `[kind, charging, reasons]`. */
const said = (changes) =>
    changes.map(({ kind, charging, reasons }) => [
        kind,
        charging,
        reasons.map(({ reason }) => reason),
    ]);

const NOT_RECORDED = ['scheduled-change', 'nothing', ['not-recorded']];
const REFUSED = ['scheduled-change', 'nothing', ['contract-refused']];

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('a scheduled change that is due and not made', () => {
    test('is shown with the reason the run recorded, as the contract refused it', async () => {
        const [change, ...more] = await asked(changing(), FIVE_MINUTES_ON, {
            attempts: [[CHANGE_FAILED, ATTEMPT, DUE]],
        });

        assert.deepEqual(more, []);
        assert.deepEqual(change, {
            kind: 'scheduled-change',
            since: DUE.toISOString(),
            charging: 'nothing',
            subscriptionEnded: false,
            reasons: [
                {
                    reason: 'contract-refused',
                    recordedAt: DUE.toISOString(),
                    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                    params: { planKey: 'STARTER' },
                },
            ],
        });
    });

    test('is not shown once it was made, though its entry stays in the log', async () => {
        const made = changing({ plan: 'STARTER', pendingPlan: null, pendingEffectiveAt: null });
        const log = auditLogReadBack();

        const shown = await asked(made, TWO_DAYS_ON, {
            log,
            attempts: [[CHANGE_FAILED, ATTEMPT]],
        });

        assert.deepEqual(shown, []);
        assert.deepEqual(log.asked, [], 'and the log is not asked where nothing is due');
    });

    for (const { what, at, expected } of [
        { what: 'five minutes', at: FIVE_MINUTES_ON, expected: [] },
        { what: 'a millisecond short of two days', at: later(TWO_DAYS_ON, -1), expected: [] },
        { what: 'two days', at: TWO_DAYS_ON, expected: [NOT_RECORDED] },
    ]) {
        test(`without an attempt on record, due for ${what}: ${expected.length ? 'shown' : 'left to the run'}`, async () => {
            assert.deepEqual(said(await asked(changing(), at)), expected);
        });
    }

    const withAttempt = { attempts: [[CHANGE_FAILED, ATTEMPT]] };
    const cancelledFor = (at) => ({ canceledAt: utc('2026-06-01'), canceledEffectiveAt: at });
    for (const { what, given, now = DUE, expected } of [
        {
            what: 'due a millisecond from now',
            given: { pendingEffectiveAt: later(DUE, 1) },
            expected: [],
        },
        { what: 'due this very moment', given: {}, expected: [REFUSED] },
        { what: 'in a trial, whose change the conversion makes', given: { status: 'TRIAL' } },
        { what: 'cancelled for its date', given: cancelledFor(DUE) },
        {
            what: 'cancelled for the moment after its date',
            given: cancelledFor(later(DUE, 1)),
            expected: [REFUSED],
        },
        {
            what: 'long ended, until the tenant is deleted',
            given: cancelledFor(utc('2026-08-01')),
            now: utc('2026-08-30'),
            expected: [REFUSED],
        },
        {
            what: 'moving to a year and cancelled within it',
            given: { ...cancelledFor(utc('2027-06-30')), pendingBillingCycle: 'YEARLY' },
        },
    ]) {
        test(`${what}: ${expected?.length ? 'shown' : 'not shown'}`, async () => {
            assert.deepEqual(said(await asked(changing(given), now, withAttempt)), expected ?? []);
        });
    }

    test('of a tenant without a subscription: nothing', async () => {
        assert.deepEqual(await asked(null, TWO_DAYS_ON), []);
    });
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('which entries of the audit log are the reason', () => {
    for (const { what, changes, at = DUE, action = CHANGE_FAILED, tenant, sub, counts } of [
        { what: 'one written before the change was due', changes: ATTEMPT, at: later(DUE, -1) },
        { what: 'one of another plan', changes: { ...ATTEMPT, toPlan: 'PLUS' } },
        {
            what: 'one of another version',
            changes: { ...ATTEMPT, toPlanVersionId: 'pv-starter-1' },
        },
        { what: 'one that names no version', changes: { ...ATTEMPT, toPlanVersionId: null } },
        { what: 'one in another rhythm', changes: { ...ATTEMPT, toCycle: 'YEARLY' } },
        { what: 'one without anything it changed', changes: null },
        { what: 'one of a move', changes: ATTEMPT, action: MOVE_FAILED },
        { what: 'one of another tenant', changes: ATTEMPT, tenant: 't2' },
        {
            what: 'one of a change scheduled without a rhythm, which lands monthly',
            changes: ATTEMPT,
            sub: { pendingBillingCycle: null },
            counts: true,
        },
        {
            what: 'one whose version the subscription does not answer',
            changes: ATTEMPT,
            sub: { pendingChangeVersionId: undefined },
            counts: true,
        },
    ]) {
        test(`${what} ${counts ? 'counts' : 'does not count'}`, async () => {
            const shown = await asked(changing(sub), FIVE_MINUTES_ON, {
                attempts: [[action, changes, at, tenant]],
            });

            assert.deepEqual(said(shown), counts ? [REFUSED] : []);
        });
    }

    for (const [what, named] of [
        ['no rhythm', { toCycle: 'MONTHLY' }],
        ['another plan', { toPlan: 'PLUS' }],
        ['another version', { toPlanVersionId: 'pv-starter-1' }],
    ]) {
        test(`the application’s query names ${what}: that is the reason, though the entry names another change`, async () => {
            const yearly = changing({ pendingBillingCycle: 'YEARLY' });
            const entry = { ...ATTEMPT, toCycle: 'YEARLY', ...named, reason: 'query-disagrees' };

            const shown = await asked(yearly, FIVE_MINUTES_ON, {
                attempts: [[CHANGE_FAILED, entry]],
            });

            assert.deepEqual(said(shown), [['scheduled-change', 'nothing', ['query-disagrees']]]);
        });
    }

    test('the log is asked for that tenant, that action and since that day alone', async () => {
        const log = auditLogReadBack();
        const changesLater = utc('2026-07-10');
        await asked(changing({ pendingEffectiveAt: changesLater }), utc('2026-07-15'), {
            log,
            notices: [noticeFor('t1')],
        });

        assert.deepEqual(
            log.asked.map(({ tenantId, action, from }) => [tenantId, action, from]),
            [
                ['t1', CHANGE_FAILED, changesLater.toISOString()],
                ['t1', MOVE_FAILED, DATE.toISOString()],
            ],
        );
    });

    test('a port of the application’s own that answers for another tenant as well tells nothing of that one', async () => {
        const log = auditLogReadBack();
        log.enter({ tenantId: 't2', action: CHANGE_FAILED, changes: ATTEMPT }, DUE);
        const everything = { list: async () => log.entries };

        assert.deepEqual(await asked(changing(), FIVE_MINUTES_ON, { log: everything }), []);
    });

    test('several: each once, the newest first, a refusal by its code', async () => {
        const at = (minutes) => later(DUE, minutes * MINUTE);
        const [{ reasons }] = await asked(changing(), at(60), {
            attempts: [
                [CHANGE_FAILED, { ...ATTEMPT, reason: 'subscription-moved' }, at(0)],
                [CHANGE_FAILED, ATTEMPT, at(15)],
                [CHANGE_FAILED, { ...ATTEMPT, code: 'PLAN_NOT_SOLD_IN_CYCLE' }, at(30)],
                [CHANGE_FAILED, { ...ATTEMPT, reason: 'subscription-moved' }, at(45)],
            ],
        });

        assert.deepEqual(
            reasons.map(({ reason, code, recordedAt }) => [reason, code, recordedAt]),
            [
                ['subscription-moved', null, at(45).toISOString()],
                ['contract-refused', 'PLAN_NOT_SOLD_IN_CYCLE', at(30).toISOString()],
                ['contract-refused', ATTEMPT.code, at(15).toISOString()],
            ],
        );
    });

    test('refused for one add-on after the other: each of them, a second time not again', async () => {
        const at = (minutes) => later(DUE, minutes * MINUTE);
        const refusedFor = (bundleName) => ({ ...ATTEMPT, params: { bundleName } });
        const [{ reasons }] = await asked(changing(), at(60), {
            attempts: [
                [CHANGE_FAILED, refusedFor('Archive'), at(0)],
                [CHANGE_FAILED, refusedFor('Archive'), at(15)],
                [CHANGE_FAILED, refusedFor('Interface'), at(30)],
            ],
        });

        assert.deepEqual(
            reasons.map(({ params, recordedAt }) => [params.bundleName, recordedAt]),
            [
                ['Interface', at(30).toISOString()],
                ['Archive', at(15).toISOString()],
            ],
        );
    });

    for (const [code, params, reason] of [
        ['SUBSCRIBER_REQUIRED', { tenantId: 't1' }, 'no-party'],
        ['SUBSCRIBER_IDENTITY_INCOMPLETE', { missing: ['city'] }, 'identity-incomplete'],
        [
            'TAX_TREATMENT_NOT_SUPPORTED',
            { adapter: 'tax-de', reason: 'Whether the subscriber is a business is not stated.' },
            'tax-not-supported',
        ],
    ]) {
        test(`a contract refused with ${code}: what is wrong with the party, as a move says it, without its values`, async () => {
            const [{ reasons }] = await asked(changing(), FIVE_MINUTES_ON, {
                attempts: [[CHANGE_FAILED, { ...ATTEMPT, code, params }]],
            });

            assert.deepEqual(reasons, [
                { reason, recordedAt: DUE.toISOString(), code: null, params: null },
            ]);
        });
    }

    test('a reason this version does not know is a failure, and the error an entry holds is in no answer', async () => {
        const shown = await asked(changing(), FIVE_MINUTES_ON, {
            attempts: [
                [CHANGE_FAILED, { ...ATTEMPT, reason: 'solar-flare', error: 'secret at db-7' }],
            ],
        });

        assert.deepEqual(shown[0].reasons, [
            { reason: 'failed', recordedAt: DUE.toISOString(), code: null, params: null },
        ]);
        assert.equal(JSON.stringify(shown).includes('db-7'), false);
    });

    test('a contract refused without a code is told as refused, without one', async () => {
        const [{ reasons }] = await asked(changing(), FIVE_MINUTES_ON, {
            attempts: [[CHANGE_FAILED, { ...ATTEMPT, code: null, params: 'none' }]],
        });

        assert.deepEqual([reasons[0].code, reasons[0].params], [null, null]);
    });

    for (const [what, at, expected] of [
        ['an hour on: left to the run', later(DUE, 60 * MINUTE), []],
        ['three days on: it says that it cannot name the reason', later(DUE, 3 * DAY), true],
    ]) {
        test(`the installation hands over no way to read its log, ${what}`, async () => {
            const shown = await asked(changing(), at, { log: null });
            assert.deepEqual(
                said(shown),
                expected === true ? [['scheduled-change', 'nothing', ['log-not-read']]] : [],
            );
        });
    }
});

/** The run that makes the change of `sub`, writing to `log`; its contract is refused by `check`. */
function theRunOver(sub, log, { check, names = {} } = {}) {
    const run = scheduledChangeRun({
        query: {
            findDuePendingPlanChanges: async () => [
                {
                    tenantId: 't1',
                    pendingPlan: sub.pendingPlan,
                    pendingBillingCycle: sub.pendingBillingCycle,
                    pendingEffectiveAt: sub.pendingEffectiveAt,
                    pendingChangeVersionId: sub.pendingChangeVersionId,
                    canceledAt: sub.canceledAt,
                    canceledEffectiveAt: sub.canceledEffectiveAt,
                    ...names,
                },
            ],
        },
        writes: { changePlanImmediate: async () => ({ claimed: true }) },
        entitlements: NOTHING_CACHED,
        contractFreeze: freezeOfAChange({ check }).port,
        usage: { findForTenant: async () => sub },
        audit: log,
    });
    run.logger = { error() {}, log() {} };
    return run;
}

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('what the runs write is what the page reads', () => {
    test('a contract refused: with its code and the values it named', async () => {
        const log = auditLogReadBack(() => DUE);
        const params = { bundleName: 'Archive', planName: 'Starter' };
        const sub = changing();
        const run = theRunOver(sub, log, {
            check: () => {
                throw new UnprocessableEntityException({
                    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                    message: 'No price.',
                    params,
                });
            },
        });

        assert.deepEqual(await run.materializeDuePlanChanges(DUE), { applied: 0 });
        const [{ reasons }] = await asked(sub, FIVE_MINUTES_ON, { log });

        assert.deepEqual(reasons, [
            {
                reason: 'contract-refused',
                recordedAt: DUE.toISOString(),
                code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                params,
            },
        ]);
    });

    // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
    test('refused for one add-on and, once that is put right, for the next: both are recorded, each once', async () => {
        const log = auditLogReadBack(() => DUE);
        const sub = changing();
        const refusedFor = ['Archive', 'Archive', 'Interface', 'Interface'];
        const run = theRunOver(sub, log, {
            check: () => {
                throw new UnprocessableEntityException({
                    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
                    message: 'No price.',
                    params: { bundleName: refusedFor[0], planKey: 'STARTER' },
                });
            },
        });

        while (refusedFor.length > 0) {
            assert.deepEqual(await run.materializeDuePlanChanges(DUE), { applied: 0 });
            refusedFor.shift();
        }

        assert.deepEqual(log.entries.map(({ changes }) => changes.params.bundleName).sort(), [
            'Archive',
            'Interface',
        ]);
    });

    for (const [what, names] of [
        ['leaves out the rhythm', { pendingBillingCycle: null }],
        ['names another plan', { pendingPlan: 'PLUS' }],
        ['names another version', { pendingChangeVersionId: 'pv-starter-1' }],
    ]) {
        test(`the application’s query ${what}: the page says that it disagrees`, async () => {
            const log = auditLogReadBack(() => DUE);
            const sub = changing({ pendingBillingCycle: 'YEARLY' });
            await theRunOver(sub, log, { names }).materializeDuePlanChanges(DUE);

            const shown = await asked(sub, FIVE_MINUTES_ON, { log });

            assert.deepEqual(said(shown), [['scheduled-change', 'nothing', ['query-disagrees']]]);
        });
    }

    test('a move whose tenant has no subscriber: by the retirement it belongs to', async () => {
        const log = auditLogReadBack(() => DATE);
        const sub = subscriptionOf('t1');
        const usage = {
            findForTenant: async () => sub,
            listBoundToVersion: async () => [{ tenantId: 't1', subscription: sub }],
        };
        const { port: noParty } = freezeOfAChange({
            check: async () => {
                throw new UnprocessableEntityException({ code: 'SUBSCRIBER_REQUIRED' });
            },
        });
        const moves = new RetirementMoveService(
            usage,
            await told(noticeFor('t1')),
            {},
            null,
            noParty,
            null,
            log,
            null,
            null,
            null,
            bookingLockOver({ subscriptionUsage: usage }),
        );
        moves.logger = { error() {}, log() {} };
        assert.deepEqual(await moves.moveDue(DATE), { moved: 0, failed: 1 });

        const shown = await asked(sub, FIVE_MINUTES_ON, { log, notices: [noticeFor('t1')] });

        assert.deepEqual(said(shown), [['retirement-move', 'nothing', ['no-party']]]);
    });
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('what a scheduled change not made means for what is charged', () => {
    const attempts = [[CHANGE_FAILED, ATTEMPT]];
    const ENDED_AT = later(DUE, 31 * DAY);
    const ended = { canceledAt: utc('2026-06-20'), canceledEffectiveAt: ENDED_AT };
    const WEEKS_AFTER_THE_END = later(ENDED_AT, 29 * DAY);
    const none = [];

    for (const { what, sub, now = TWO_DAYS_ON, options, expected } of [
        { what: 'a run is still to make it', expected: 'nothing' },
        {
            what: 'the subscription ended a month after, and its contract with it',
            sub: ended,
            now: WEEKS_AFTER_THE_END,
            options: { contracts: [contractUntil(ENDED_AT)] },
            expected: 'nothing',
        },
        {
            what: 'and none recorded an attempt',
            sub: ended,
            now: WEEKS_AFTER_THE_END,
            options: { contracts: [contractUntil(ENDED_AT)], attempts: [] },
            expected: 'nothing',
        },
        {
            what: 'it runs without a contract and no attempt is on record',
            options: { contracts: [contractUntil(utc('2026-06-01'))], attempts: [] },
            expected: 'no-contract',
        },
        {
            what: 'it runs without a contract and a run tried: that run writes one',
            options: { contracts: [contractUntil(utc('2026-06-01'))] },
            expected: 'nothing',
        },
        {
            what: 'the tenant never had a contract and a run tried',
            options: { contracts: none },
            expected: 'never-charged',
        },
        {
            what: 'the tenant never had a contract, its subscription ended and a run tried',
            sub: ended,
            now: WEEKS_AFTER_THE_END,
            options: { contracts: none },
            expected: 'never-charged',
        },
        { what: 'the installation keeps no account', options: { journal: false }, expected: null },
        {
            what: 'nothing makes such changes, and a contract is in force',
            options: { run: false },
            expected: 'old-price',
        },
        {
            what: 'nothing makes such changes, and none is in force',
            options: { run: false, contracts: none },
            expected: 'no-contract',
        },
        {
            what: 'nothing makes such changes, and the subscription ended',
            sub: ended,
            now: WEEKS_AFTER_THE_END,
            options: { run: false, contracts: [contractUntil(ENDED_AT)] },
            expected: null,
        },
    ]) {
        test(`${what}: ${expected}`, async () => {
            const [change] = await asked(changing(sub), now, { attempts, ...options });
            assert.equal(change.charging, expected);
        });
    }

    test('nothing makes scheduled changes here: said after two days, and never from the log', async () => {
        const log = auditLogReadBack();
        const options = { run: false, log, attempts };

        assert.deepEqual(await asked(changing(), later(DUE, 60 * MINUTE), options), []);
        const shown = await asked(changing(), later(DUE, 3 * DAY), options);

        assert.deepEqual(said(shown), [['scheduled-change', 'old-price', ['no-run']]]);
        assert.deepEqual(log.asked, []);
    });

    test('the account says the same: from that day on nothing is charged, the add-on included', async () => {
        const account = anAccount({
            subscription: {
                currentPeriodStart: DUE,
                currentPeriodEnd: utc('2026-08-01'),
                pendingPlan: 'STARTER',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: DUE,
            },
        });
        await account.contract({ lineItems: [line('plan', 'STANDARD', 49), ARCHIVE()] });

        assert.deepEqual(await account.service.recordDueCharges('t1', TWO_DAYS_ON), []);
    });
});

// Where the platform writes the contracts, a change that is made writes the first
// one of a tenant without any. An application may leave it lying until that
// tenant concludes one: no attempt is on record then, and nothing is wrong.
// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('a scheduled change nobody tried, by the contracts of its tenant', () => {
    const ENDED_AT = later(DUE, 31 * DAY);
    const RUNNING = { state: 'its subscription runs', now: TWO_DAYS_ON };
    const ENDED = {
        state: 'its subscription ended',
        given: { canceledAt: utc('2026-06-20'), canceledEffectiveAt: ENDED_AT },
        now: later(ENDED_AT, 29 * DAY),
    };
    const attempts = [[CHANGE_FAILED, ATTEMPT]];
    /** Replaced after the date of the change, as by an add-on booked while it waits. */
    const superseded = { ...contractUntil(later(DUE, DAY)), status: 'superseded' };
    const successor = { from: later(DUE, DAY), until: null, status: 'active' };
    const notRecorded = ['not-recorded'];

    for (const { what, options, expected } of [
        { what: 'it never had one', options: { contracts: [] }, expected: null },
        {
            what: 'it never had one, and nobody can read the log',
            options: { contracts: [], log: null },
            expected: null,
        },
        {
            what: 'it never had one, and no account is kept',
            options: { contracts: [], journal: false },
            expected: null,
        },
        {
            what: 'it never had one, and a run tried',
            options: { contracts: [], attempts },
            expected: ['contract-refused'],
        },
        {
            what: 'it never had one, and nothing makes such changes',
            options: { contracts: [], run: false },
            expected: ['no-run'],
        },
        { what: 'one is in force', options: {}, expected: notRecorded },
        {
            what: 'one is in force, and nobody can read the log',
            options: { log: null },
            expected: ['log-not-read'],
        },
        {
            what: 'the one of that day was superseded since',
            options: { contracts: [superseded, successor] },
            expected: notRecorded,
        },
        {
            what: 'its last one ended',
            options: { contracts: [contractUntil(DUE)] },
            expected: notRecorded,
        },
        {
            what: 'the platform writes none, though it is given the store of them',
            options: { contracts: [], freeze: false, journal: false },
            expected: notRecorded,
        },
        {
            what: 'the installation keeps none, so nobody knows',
            options: { contracts: [], store: false, journal: false },
            expected: notRecorded,
        },
    ]) {
        for (const { state, given, now } of [RUNNING, ENDED]) {
            test(`${what}, and ${state}: ${expected ? expected[0] : 'not shown'}`, async () => {
                const shown = await asked(changing(given), now, options);

                assert.deepEqual(
                    shown.map(({ reasons }) => reasons.map(({ reason }) => reason)),
                    expected ? [expected] : [],
                );
            });
        }
    }

    test('a move due beside it is shown as ever, though the tenant never had a contract', async () => {
        const shown = await asked(
            changing({ pendingEffectiveAt: utc('2026-08-01') }),
            utc('2026-08-04'),
            { notices: [noticeFor('t1')], contracts: [] },
        );

        assert.deepEqual(said(shown), [['retirement-move', 'no-contract', ['not-recorded']]]);
    });

    const bothDue = { pendingEffectiveAt: utc('2026-08-01') };
    const notInForce = [contractUntil(utc('2026-06-01'))];
    for (const { what, given, now, options, expected } of [
        { what: 'while the run is still to come', now: later(TWO_DAYS_ON, -1), expected: [] },
        {
            what: 'where a run tried and no account is kept',
            now: TWO_DAYS_ON,
            options: { attempts, journal: false },
            expected: [],
        },
        {
            what: 'where a move and a change are both told',
            given: bothDue,
            now: utc('2026-08-04'),
            options: { notices: [noticeFor('t1')], contracts: notInForce },
            expected: ['in-force', 'list of t1'],
        },
    ]) {
        test(`${what}, its contracts are read ${expected.length ? 'once' : 'not at all'}`, async () => {
            const reads = [];
            await asked(changing(given), now, { ...options, reads });

            assert.deepEqual(reads, expected);
        });
    }
});

/** The notices of `t1`, with what the audit log says of the move they announced. */
const theMove = (reason = 'replacement-not-bookable') => ({
    notices: [noticeFor('t1')],
    attempts: [[MOVE_FAILED, { retirementId: 'ret-1', reason }]],
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('the move of a retirement that is due and not made', () => {
    /** The period that began on the date and is waited with. */
    const waiting = (given = {}) =>
        subscriptionOf('t1', {
            currentPeriodStart: DATE,
            currentPeriodEnd: utc('2026-08-01'),
            ...given,
        });

    test('is shown with its reason, and says that nothing is charged', async () => {
        const shown = await asked(waiting(), FIVE_MINUTES_ON, theMove());

        assert.deepEqual(said(shown), [
            ['retirement-move', 'nothing', ['replacement-not-bookable']],
        ]);
        assert.equal(shown[0].since, DATE.toISOString());
    });

    test('the account says the same: from its day on neither the plan nor the add-on is charged', async () => {
        const account = anAccount({
            subscription: { currentPeriodStart: DATE, currentPeriodEnd: utc('2026-08-01') },
        });
        const [notice] = await told(noticeFor('t1', { subscriptionId: 'sub-1' })).then((record) =>
            record.listForSubscription('sub-1'),
        );
        notice.content = {
            ...notice.content,
            retired: { ...notice.content.retired, planVersionId: 'pv-standard' },
        };
        account.told.push(notice);
        await account.contract({
            lineItems: [
                line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
                ARCHIVE(),
            ],
        });
        account.bookings.push({
            id: 'booking-1',
            bundleVersionId: 'bv-archive',
            billingCycle: 'MONTHLY',
            startedAt: utc('2026-01-01'),
            currentPeriodStart: DATE,
            currentPeriodEnd: utc('2026-08-01'),
            canceledAt: null,
            canceledEffectiveAt: null,
        });

        const charged = await account.service.recordDueCharges('t1', TWO_DAYS_ON);

        assert.deepEqual(
            charged.filter(({ periodStart }) => periodStart >= DATE),
            [],
        );
    });

    const undone = { currentPeriodStart: utc('2026-06-01'), currentPeriodEnd: DATE };
    for (const { what, notices, given = {}, delivered = true } of [
        { what: 'its notice reached nobody', delivered: false },
        { what: 'it is on the new version', given: { planVersion: { id: 'pv-9' } } },
        {
            what: 'a change of its own takes it off the version on that day',
            given: { pendingPlan: 'SMALL', pendingEffectiveAt: DATE },
        },
        { what: 'it was cancelled for that day', given: { canceledEffectiveAt: DATE } },
        {
            what: 'its day is a millisecond away',
            notices: [noticeFor('t1', { effectiveAt: later(FIVE_MINUTES_ON, 1).toISOString() })],
        },
    ]) {
        test(`is not shown where ${what}`, async () => {
            const options = theMove();
            const record = await (delivered ? told : recorded)(...(notices ?? options.notices));
            const shown = await asked(waiting({ ...undone, ...given }), FIVE_MINUTES_ON, {
                ...options,
                record,
            });
            assert.deepEqual(
                shown.filter(({ kind }) => kind === 'retirement-move'),
                [],
            );
        });
    }

    // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
    test('is shown beside the change that waits for it, each with its own reason', async () => {
        const { notices, attempts } = theMove();
        const itsDay = later(DATE, DAY);
        const waits = [
            CHANGE_FAILED,
            { ...ATTEMPT, reason: 'retirement-move-not-made' },
            later(itsDay, 15 * MINUTE),
        ];
        const sub = changing({ pendingEffectiveAt: itsDay });

        const shown = await asked(sub, later(DATE, 2 * DAY), {
            notices,
            attempts: [...attempts, waits],
        });

        assert.deepEqual(
            shown.map(({ kind, reasons }) => [kind, reasons.map(({ reason }) => reason)]),
            [
                ['retirement-move', ['replacement-not-bookable']],
                ['scheduled-change', ['retirement-move-not-made']],
            ],
        );
    });

    describe('told for a day after that of a scheduled change', () => {
        const A_WEEK_BEFORE = later(DATE, -7 * DAY);
        /** The change of the rhythm alone, which leaves the subscription on the version retired. */
        const askedOf = (options, given) =>
            asked(
                changing({
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'YEARLY',
                    pendingChangeVersionId: null,
                    pendingEffectiveAt: A_WEEK_BEFORE,
                    ...given,
                }),
                later(DATE, 3 * DAY),
                { notices: [noticeFor('t1')], ...options },
            );

        // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
        test('it waits for the change: the change alone is shown, and nothing is charged from its day', async () => {
            const toTheYear = { toPlan: 'STANDARD', toCycle: 'YEARLY', toPlanVersionId: null };
            const attempts = [[CHANGE_FAILED, { ...ATTEMPT, ...toTheYear }, A_WEEK_BEFORE]];
            const shown = await askedOf({ attempts });

            assert.deepEqual(said(shown), [['scheduled-change', 'nothing', ['contract-refused']]]);
            assert.equal(shown[0].since, A_WEEK_BEFORE.toISOString());
        });

        // @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
        test('without any attempt on record, the change is the one no run came for', async () => {
            assert.deepEqual(said(await askedOf()), [
                ['scheduled-change', 'nothing', ['not-recorded']],
            ]);
        });

        test('an attempt at the move that failed is shown beside it', async () => {
            const { attempts } = theMove();
            assert.deepEqual(
                (await askedOf({ attempts })).map(({ kind }) => kind),
                ['scheduled-change', 'retirement-move'],
            );
        });

        test('where nothing makes the change, the move waits for nothing and is shown', async () => {
            assert.deepEqual(
                (await askedOf({ run: false })).map(({ kind }) => kind),
                ['scheduled-change', 'retirement-move'],
            );
        });

        test('nor on the day of the change itself', async () => {
            assert.deepEqual(
                (await askedOf({}, { pendingEffectiveAt: DATE })).map(({ kind }) => kind),
                ['retirement-move', 'scheduled-change'],
            );
        });
    });

    test('an application without notices has no move to show, and its changes are shown', async () => {
        const shown = await asked(changing(), FIVE_MINUTES_ON, {
            record: null,
            attempts: [[CHANGE_FAILED, ATTEMPT]],
        });
        assert.deepEqual(said(shown), [REFUSED]);
    });

    const ENDED_AT = utc('2026-08-15');
    const ended = { canceledAt: DATE, canceledEffectiveAt: ENDED_AT };
    const AFTER_THE_END = utc('2026-09-01');
    const paidAcross = (until) => ({
        billingCycle: 'YEARLY',
        currentPeriodStart: utc('2026-05-01'),
        currentPeriodEnd: until,
    });
    /** An add-on booked by the month, in its period from `from`. */
    const bookedFor = (from) => ({
        id: 'booking-1',
        currentPeriodStart: from,
        currentPeriodEnd: later(from, 31 * DAY),
        canceledAt: null,
        canceledEffectiveAt: null,
    });
    for (const { what, given, now = TWO_DAYS_ON, contracts, options, expected } of [
        { what: 'in a trial', given: { status: 'TRIAL' }, expected: [null] },
        { what: 'without an account', options: { journal: false }, expected: [null] },
        {
            what: 'within a year already paid',
            given: paidAcross(utc('2027-05-01')),
            expected: [null],
        },
        ...Object.entries({
            'whose period began before and runs on': [bookedFor(utc('2026-06-15')), null],
            'whose month begins on its day': [bookedFor(DATE), 'nothing'],
            'whose month ends as it is asked': [
                { ...bookedFor(utc('2026-06-15')), currentPeriodEnd: TWO_DAYS_ON },
                'nothing',
            ],
            'that ended before its day': [
                {
                    ...bookedFor(utc('2026-06-15')),
                    currentPeriodEnd: later(DATE, -DAY),
                    canceledAt: utc('2026-06-20'),
                    canceledEffectiveAt: later(DATE, -DAY),
                },
                null,
            ],
        }).map(([which, [booking, charging]]) => ({
            what: `within a year already paid, beside an add-on ${which}`,
            given: paidAcross(utc('2027-05-01')),
            options: { bookings: [booking] },
            expected: [charging],
        })),
        {
            what: 'as the period paid ends',
            given: paidAcross(TWO_DAYS_ON),
            expected: ['nothing'],
        },
        { what: 'while it runs without a contract', contracts: [], expected: ['no-contract'] },
        {
            what: 'once it ended while its contract is still open',
            given: ended,
            now: AFTER_THE_END,
            expected: ['nothing'],
        },
        {
            what: 'once it ended with its contract, up to which a run still charges it',
            given: ended,
            now: AFTER_THE_END,
            contracts: [contractUntil(ENDED_AT)],
            expected: ['nothing'],
        },
        {
            what: 'once it ended with its contract, paid to the end',
            given: { ...ended, ...paidAcross(ENDED_AT) },
            now: AFTER_THE_END,
            contracts: [contractUntil(ENDED_AT)],
            expected: [null],
        },
        {
            what: 'once it ended, paid to the moment before the end',
            given: { ...ended, ...paidAcross(later(ENDED_AT, -1)) },
            now: AFTER_THE_END,
            contracts: [contractUntil(ENDED_AT)],
            expected: ['nothing'],
        },
        {
            what: 'once it was ended at once, so no run makes it and the end charged what waited',
            given: ended,
            now: AFTER_THE_END,
            contracts: [endedAtOnce(ENDED_AT)],
            expected: [],
        },
        {
            what: 'once it was ended at once, paid to that end',
            given: { ...ended, ...paidAcross(ENDED_AT) },
            now: AFTER_THE_END,
            contracts: [endedAtOnce(ENDED_AT)],
            expected: [],
        },
        {
            what: 'once it ended and never had a contract, so nothing was ever owed',
            given: ended,
            now: AFTER_THE_END,
            contracts: [],
            expected: [],
        },
        {
            what: 'once it was ended at once, without an account',
            given: ended,
            now: AFTER_THE_END,
            contracts: [endedAtOnce(ENDED_AT)],
            options: { journal: false },
            expected: [],
        },
        {
            what: 'once it ended where no contracts are frozen, and a run still makes it',
            given: ended,
            now: AFTER_THE_END,
            options: { journal: false, freeze: false },
            expected: [null],
        },
    ]) {
        test(`${what}: ${expected.length ? expected[0] : 'not shown'}`, async () => {
            const shown = await asked(waiting(given), now, {
                ...theMove(),
                ...(contracts && { contracts }),
                ...options,
            });
            assert.deepEqual(
                shown.map(({ charging }) => charging),
                expected,
            );
        });
    }
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('whether the subscription has ended is said with the change', () => {
    const NOW = utc('2026-08-15');
    for (const { what, endsAt, subscriptionEnded } of [
        { what: 'never cancelled', endsAt: null, subscriptionEnded: false },
        { what: 'ending the next moment', endsAt: later(NOW, 1), subscriptionEnded: false },
        { what: 'ended this very moment', endsAt: NOW, subscriptionEnded: true },
    ]) {
        const cancelled = { canceledAt: endsAt && DATE, canceledEffectiveAt: endsAt };
        test(`${what}: ${subscriptionEnded}, for a scheduled change and a move alike`, async () => {
            const [change] = await asked(changing(cancelled), NOW);
            const [move] = await asked(subscriptionOf('t1', cancelled), NOW, {
                notices: [noticeFor('t1')],
            });

            assert.deepEqual(
                [change, move].map((shown) => [shown.kind, shown.subscriptionEnded]),
                [
                    ['scheduled-change', subscriptionEnded],
                    ['retirement-move', subscriptionEnded],
                ],
            );
        });
    }
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('a move and a scheduled change that are both due', () => {
    const attempts = [
        [CHANGE_FAILED, ATTEMPT, utc('2026-08-01')],
        [CHANGE_FAILED, { ...ATTEMPT, toPlan: 'STANDARD', toCycle: 'YEARLY' }, DATE],
        [MOVE_FAILED, { retirementId: 'ret-1', reason: 'no-party' }, DATE],
    ];
    for (const [what, given] of [
        ['a change made after it', { pendingEffectiveAt: utc('2026-08-01') }],
        [
            'a change of the rhythm alone, on the same day',
            {
                pendingPlan: 'STANDARD',
                pendingBillingCycle: 'YEARLY',
                pendingChangeVersionId: null,
            },
        ],
    ]) {
        test(`${what}: both are shown, the move first`, async () => {
            const both = attempts.map(([action, changes, at]) => [
                action,
                given.pendingChangeVersionId === null && action === CHANGE_FAILED
                    ? { ...changes, toPlanVersionId: null }
                    : changes,
                at,
            ]);
            const shown = await asked(changing(given), utc('2026-08-02'), {
                notices: [noticeFor('t1')],
                attempts: both,
            });

            assert.deepEqual(
                shown.map(({ kind, reasons }) => [kind, reasons.map(({ reason }) => reason)]),
                [
                    ['retirement-move', ['no-party']],
                    ['scheduled-change', ['contract-refused']],
                ],
            );
        });
    }

    const inAPeriodFrom = (from, until) => ({
        currentPeriodStart: from,
        currentPeriodEnd: until,
    });
    const rhythmAlone = {
        pendingPlan: 'STANDARD',
        pendingBillingCycle: 'YEARLY',
        pendingChangeVersionId: null,
    };
    const DAY_AFTER = later(DATE, DAY);
    for (const { what, given, now, effectiveAt = DATE, contracts, expected } of [
        {
            what: 'the plan waits for the move, so the previous one is not said to be charged',
            given: {
                pendingEffectiveAt: utc('2026-08-01'),
                ...inAPeriodFrom(utc('2026-08-01'), utc('2026-09-01')),
            },
            now: utc('2026-08-04'),
            expected: [
                ['retirement-move', 'nothing', ['not-recorded']],
                ['scheduled-change', null, ['no-run']],
            ],
        },
        {
            what: 'nor while the move is still left to the run and not shown',
            given: { ...rhythmAlone, ...inAPeriodFrom(DAY_AFTER, utc('2026-08-02')) },
            now: TWO_DAYS_ON,
            effectiveAt: DAY_AFTER,
            expected: [['scheduled-change', null, ['no-run']]],
        },
        {
            what: 'the year paid across the move is one of the previous plan',
            given: {
                pendingEffectiveAt: utc('2026-08-01'),
                billingCycle: 'YEARLY',
                ...inAPeriodFrom(utc('2026-05-01'), utc('2027-05-01')),
            },
            now: utc('2026-08-04'),
            expected: [
                ['retirement-move', null, ['not-recorded']],
                ['scheduled-change', 'old-price', ['no-run']],
            ],
        },
        {
            what: 'without a contract, neither is charged',
            given: { pendingEffectiveAt: utc('2026-08-01') },
            now: utc('2026-08-04'),
            contracts: [],
            expected: [
                ['retirement-move', 'no-contract', ['not-recorded']],
                ['scheduled-change', 'no-contract', ['no-run']],
            ],
        },
    ]) {
        test(`where nothing makes scheduled changes: ${what}`, async () => {
            const shown = await asked(changing(given), now, {
                run: false,
                notices: [noticeFor('t1', { effectiveAt: effectiveAt.toISOString() })],
                ...(contracts && { contracts }),
            });

            assert.deepEqual(said(shown), expected);
        });
    }
});
