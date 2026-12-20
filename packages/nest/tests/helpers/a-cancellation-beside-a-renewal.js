// A tenant's cancellation beside what else moves the subscription at the same
// moment: the application's renewal, which charges the period that begins, a
// checkout offer concluded, a change of plan, an operator's correction, a
// second cancellation. The cancellation lands by what it finds when it is
// written, and a page that showed another date is asked again (`SC-CANC-040`).
// Run over the in-memory ports here and over both shipped adapters against
// PostgreSQL in theirs, since only a database proves that a renewal waits for
// the lock the cancellation holds.
//
// `installation` is what `a-contract-ends-with-its-subscription.js` names, with
// the subscriptions as the routes read them (`ports.subscriptions`) and the
// account (`ports.ledger`).

import assert from 'node:assert/strict';

import {
    BookingLock,
    SubscriptionCancellationService,
    computeNextPeriod,
} from '../../dist/billing/index.js';
import {
    A_RUNNING_SUBSCRIPTION,
    aContractInForce,
    anInstallationInMemory as anInstallationKeeping,
    freezeOver,
} from './a-contract-ends-with-its-subscription.js';
import { ChargesWrittenAtTheirRun } from './charge-journal.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';
import { ADMIN, TENANT } from './subscription-return.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const at = (day, time = '10:00:00.000') => new Date(`2026-${day}T${time}Z`);

const MAY = at('05-10');
const JUNE = at('06-10');
const JULY = at('07-10');
/** The last second of the period that began in May. */
const JUST_BEFORE_IT_ENDS = at('06-10', '09:59:59.000');
/** Eight days before that period ends. */
const EARLY_JUNE = at('06-02');
/** A year after `EARLY_JUNE`. */
const NEXT_JUNE = new Date('2027-06-02T10:00:00.000Z');

/** A monthly subscription in the period from 10 May to 10 June, for a database to keep. */
export const IN_ITS_MAY_PERIOD = {
    ...A_RUNNING_SUBSCRIPTION,
    startedAt: MAY,
    currentPeriodStart: MAY,
    currentPeriodEnd: JUNE,
    minimumTermUntil: JUNE,
    trialEndsAt: null,
    billingAnchorDay: 10,
    billingTimeZone: 'UTC',
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
};

export const anInstallationInMemory = () => anInstallationKeeping(IN_ITS_MAY_PERIOD);

/** The contract in force since May, which a cancellation may leave without notice. */
const aContractWithoutNotice = (installation) =>
    aContractInForce(installation, MAY, { cancellationNoticeDays: 0 });

/**
 * The cancellation over `installation`, reading contracts through `contracts`,
 * writing through `writes` and recording the deletion day it tells through
 * `subscriptionEnds` where given, with what it audited in `audited`.
 */
function cancellationOver(
    installation,
    {
        contracts = installation.ports.contracts,
        writes = installation.writes,
        subscriptionEnds = null,
    } = {},
) {
    const { ports } = installation;
    const audited = [];
    const service = new SubscriptionCancellationService(
        ports.subscriptions,
        writes,
        undefined,
        freezeOver(installation),
        { log: async (entry) => audited.push(entry) },
        null,
        contracts,
        { timeZone: 'UTC' },
        subscriptionEnds,
        new BookingLock(
            ports.transactions,
            ports.lockedSubscriptions,
            null,
            NOTHING_CACHED,
            ports.contracts,
        ),
    );
    return {
        audited,
        declare: (now, shown = {}) => service.declare(TENANT, shown, ADMIN, now),
    };
}

/** The account's run over `installation`, as the application's job calls it. */
const accountOf = ({ ports, subscribers }) =>
    new ChargesWrittenAtTheirRun(
        ports.ledger,
        ports.contracts,
        subscribers,
        ports.subscriptions,
        null,
        null,
        null,
        null,
        null,
        null,
        ports.transactions,
    );

/**
 * The application's renewal at `now`, as the guide writes it: what the ending
 * window owes is charged, the next window written as it was computed from the
 * row read, and what it opens is charged.
 */
async function renewed(installation, now) {
    const account = accountOf(installation);
    await account.recordDueCharges(TENANT, now);
    const read = await installation.ports.subscriptions.findForTenant(TENANT);
    const next = computeNextPeriod(read, now);
    assert.ok(next, 'premise: the period is over, and the renewal opens the next');
    await installation.updates(next);
    await account.recordDueCharges(TENANT, now);
}

/** The periods the account was charged for, by the day each begins. */
async function chargedFrom({ ports }) {
    const charges = await ports.ledger.listBySubscription(A_RUNNING_SUBSCRIPTION.id);
    return charges.map((charge) => [
        charge.periodStart.toISOString().slice(0, 10),
        charge.amountNet,
    ]);
}

/** What the subscription records of its cancellation, and where its contract ends. */
async function recorded({ ports }, contract) {
    const row = await ports.subscriptions.findForTenant(TENANT);
    const stored = await ports.contracts.findById(contract.id);
    return {
        landsAt: row.canceledEffectiveAt,
        status: row.status,
        contractEndsAt: stored.effectiveUntil,
    };
}

const NOT_CANCELLED = { landsAt: null, status: 'ACTIVE', contractEndsAt: null };

/**
 * Declares a cancellation at `now`, with `meanwhile` run to its end once the
 * cancellation has read what it decides from and before it writes, and answers
 * how it ended.
 */
async function declaredWhile(installation, { now, shown }, meanwhile) {
    const { contracts } = installation.ports;
    let decisions = 0;
    const { outcome } = followed(
        cancellationOver(installation, {
            contracts: {
                // The notice owed is the last a cancellation reads.
                async findActiveByTenantId(...args) {
                    const read = await contracts.findActiveByTenantId(...args);
                    decisions += 1;
                    if (decisions === 1) await meanwhile();
                    return read;
                },
            },
        }).declare(now, shown),
    );
    return outcome;
}

/** Asserts that `error` asks the tenant again, with `effectiveAt` as the date that applies. */
function assertAsksAgainWith(error, effectiveAt) {
    assert.equal(error?.getResponse?.().code, 'CANCELLATION_TERMS_CHANGED', String(error));
    assert.deepEqual(error.getResponse().effectiveAt, effectiveAt);
}

/**
 * The renewal commits while the cancellation is decided, and the page showed
 * the end of the period that is over: the tenant is asked again with the end
 * of the period it was charged for.
 */
export async function assertAPageThatShowedTheOldPeriodIsAskedAgain(installation) {
    const contract = await aContractWithoutNotice(installation);

    const { error } = await declaredWhile(
        installation,
        { now: JUST_BEFORE_IT_ENDS, shown: { expectedEffectiveAt: JUNE.toISOString() } },
        () => renewed(installation, JUNE),
    );

    assertAsksAgainWith(error, JULY);
    assert.deepEqual(await recorded(installation, contract), NOT_CANCELLED);
}

/**
 * The same with no date shown: the cancellation lands at the end of the period
 * the renewal opened, which is the last one charged.
 */
export async function assertACancellationLandsInThePeriodTheRenewalOpened(installation) {
    const contract = await aContractWithoutNotice(installation);

    const { value, error } = await declaredWhile(installation, { now: JUST_BEFORE_IT_ENDS }, () =>
        renewed(installation, JUNE),
    );

    assert.ifError(error);
    assert.deepEqual([value.canceledEffectiveAt, value.alreadyCanceled], [JULY, false]);
    assert.deepEqual(await recorded(installation, contract), {
        landsAt: JULY,
        status: 'ACTIVE',
        contractEndsAt: JULY,
    });
    await accountOf(installation).recordDueCharges(TENANT, at('08-01'));
    assert.deepEqual(await chargedFrom(installation), [
        ['2026-05-10', 49],
        ['2026-06-10', 49],
    ]);
}

/**
 * The cancellation is declared at the very moment the period ends, and has
 * found nothing left to run when the renewal opens the next period: it ends
 * nothing on the spot.
 */
export async function assertAnEndAtTheMomentOfTheRenewalLandsInTheNextPeriod(installation) {
    const contract = await aContractWithoutNotice(installation);

    const { value, error } = await declaredWhile(installation, { now: JUNE }, () =>
        renewed(installation, JUNE),
    );

    assert.ifError(error);
    assert.equal(value.status, 'ACTIVE');
    assert.deepEqual(await recorded(installation, contract), {
        landsAt: JULY,
        status: 'ACTIVE',
        contractEndsAt: JULY,
    });
}

/**
 * The cancellation holds the subscription when the renewal comes to write: the
 * renewal waits, the cancellation lands where the tenant was shown, and
 * nothing from then on is charged, though the renewal wrote its window.
 */
export async function assertARenewalWaitsForTheCancellation(installation) {
    const contract = await aContractWithoutNotice(installation);
    const writing = stoppedBefore(installation.writes, 'cancelSubscription');

    const cancelling = followed(
        cancellationOver(installation, { writes: writing.port }).declare(JUST_BEFORE_IT_ENDS, {
            expectedEffectiveAt: JUNE.toISOString(),
        }),
    );
    await untilStopped(writing, cancelling);
    const renewing = followed(renewed(installation, JUNE));
    // Let through either way, or its transaction would stay open.
    await assertWaits(renewing, 'the renewal').finally(writing.goOn);

    assert.ifError((await cancelling.outcome).error);
    assert.ifError((await renewing.outcome).error);
    assert.deepEqual(await recorded(installation, contract), {
        landsAt: JUNE,
        status: 'ACTIVE',
        contractEndsAt: JUNE,
    });
    assert.deepEqual(await chargedFrom(installation), [['2026-05-10', 49]]);
}

/**
 * A contract with fourteen days of notice is concluded while a cancellation
 * eight days before the end of the period is decided under one without: the
 * cancellation is owed the notice of the contract it finds.
 */
export async function assertTheNoticeOfAContractConcludedMeanwhileCounts(installation) {
    const contract = await aContractWithoutNotice(installation);
    let successor;

    const { value, error } = await declaredWhile(installation, { now: EARLY_JUNE }, async () => {
        await installation.ports.contracts.terminate(contract.id, {
            tenantId: TENANT,
            effectiveUntil: EARLY_JUNE,
            status: 'superseded',
        });
        successor = await aContractInForce(installation, EARLY_JUNE, {
            cancellationNoticeDays: 14,
        });
    });

    assert.ifError(error);
    assert.equal(value.afterNoticeDeadline, true);
    assert.deepEqual(await recorded(installation, successor), {
        landsAt: JULY,
        status: 'ACTIVE',
        contractEndsAt: JULY,
    });
}

/**
 * What else moves the date a cancellation lands on, written while it is
 * decided: the columns, and where the cancellation lands then.
 */
export const MOVED_MEANWHILE = [
    {
        what: 'a change of plan that opens a year',
        columns: {
            billingCycle: 'YEARLY',
            currentPeriodStart: EARLY_JUNE,
            currentPeriodEnd: NEXT_JUNE,
            minimumTermUntil: null,
        },
        landsAt: NEXT_JUNE,
    },
    {
        what: 'a commitment an operator extended',
        columns: { minimumTermUntil: at('09-10') },
        landsAt: at('09-10'),
    },
    {
        what: 'a trial an operator gave a later end',
        before: { status: 'TRIAL', trialEndsAt: at('06-05') },
        columns: { trialEndsAt: at('06-20') },
        landsAt: at('06-20'),
    },
];

/** `moved`, written while the cancellation is decided, decides where it lands. */
export async function assertACancellationLandsByWhatMoved(installation, moved) {
    await aContractWithoutNotice(installation);
    if (moved.before) await installation.updates(moved.before);

    const { value, error } = await declaredWhile(installation, { now: EARLY_JUNE }, () =>
        Promise.resolve(installation.updates(moved.columns)),
    );

    assert.ifError(error);
    assert.deepEqual(value.canceledEffectiveAt, moved.landsAt);
}

/**
 * The record of the deletion days a cancellation tells: each day announced, by
 * whom, in `announced`; the day is the same whenever it is asked for.
 */
function aDeletionRecord() {
    const announced = [];
    const days = { readOnlyDays: 30, readOnlyUntil: '2026-07-09', deletesOn: '2026-07-10' };
    return {
        announced,
        port: {
            deletionFor: () => days,
            announcedFor: async () => announced[0]?.days ?? null,
            async announce(owner, _endsAt, told) {
                announced.push({ by: owner.by, days: told });
                return { days: told, onRecord: false };
            },
        },
    };
}

/**
 * Two cancellations decided beside each other: the second waits for the first,
 * changes nothing, and answers what the first recorded. It tells no deletion
 * day of its own, even before the first has told one.
 */
export async function assertTheSecondOfTwoCancellationsAnswersTheFirst(installation) {
    const contract = await aContractWithoutNotice(installation);
    const writing = stoppedBefore(installation.writes, 'cancelSubscription');
    const record = aDeletionRecord();
    const announcing = stoppedBefore(record.port, 'announce');
    const first = cancellationOver(installation, {
        writes: writing.port,
        subscriptionEnds: announcing.port,
    });
    const second = cancellationOver(installation, { subscriptionEnds: record.port });

    const winning = followed(first.declare(EARLY_JUNE));
    await untilStopped(writing, winning);
    const losing = followed(second.declare(at('06-03')));
    // Let through either way, or its transaction would stay open.
    await assertWaits(losing, 'the second cancellation').finally(writing.goOn);
    // The first has written the cancellation and not yet told its day when
    // the second answers.
    await untilStopped(announcing, winning);
    const lost = await losing.outcome.finally(announcing.goOn);
    const won = await winning.outcome;
    assert.equal(record.announced.length, 1, 'the second told a deletion day of its own');
    assert.ifError(won.error);
    assert.ifError(lost.error);
    assert.deepEqual(
        [won.value, lost.value].map((answer) => [
            answer.alreadyCanceled,
            answer.canceledAt,
            answer.canceledEffectiveAt,
        ]),
        [
            [false, EARLY_JUNE, JUNE],
            [true, EARLY_JUNE, JUNE],
        ],
    );
    assert.deepEqual(
        [first, second].map(({ audited }) => audited.map((entry) => entry.action)),
        [['CANCEL_SUBSCRIPTION'], []],
    );
    assert.equal((await recorded(installation, contract)).contractEndsAt.getTime(), +JUNE);
}

/**
 * A subscription that moves at every decision is not cancelled on any of
 * them: the tenant is told that it changed, and nothing is written.
 */
export async function assertASubscriptionThatNeverHoldsStillIsNotCancelled(installation) {
    const contract = await aContractWithoutNotice(installation);
    let decisions = 0;
    const movingContracts = {
        async findActiveByTenantId(...args) {
            decisions += 1;
            await installation.updates({ minimumTermUntil: at(`09-1${decisions}`) });
            return installation.ports.contracts.findActiveByTenantId(...args);
        },
    };
    const cancellation = cancellationOver(installation, { contracts: movingContracts });

    await assert.rejects(cancellation.declare(EARLY_JUNE), (error) => {
        assert.equal(error.getResponse?.().code, 'SUBSCRIPTION_CHANGED', String(error));
        return true;
    });

    assert.equal(decisions, 3);
    assert.deepEqual(await recorded(installation, contract), NOT_CANCELLED);
    assert.deepEqual(cancellation.audited, []);
}
