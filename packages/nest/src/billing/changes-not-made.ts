// What a change of plan that is due and was not made comes down to for the
// operator (`SC-ADM-078`): which entries of the audit log say why, from when it
// is shown, and what it means for what is charged.
//
// Whether a change is due is never read here, nor from the audit log: an entry
// stays in the log once the change is made. The rules the runs decide by say it
// (`dueChangeOf`, `dueRetirementMovesOf`).

import {
    RECORDED_CHANGE_FAILURES,
    type AdminChangeNotMadeReason,
    type AuditEntry,
    type ChangeNotMadeCharging,
    type RecordedChangeFailure,
    type SubscriptionBundleRecord,
    type SubscriptionUsageRecord,
    type VersionRetiredNotice,
} from '@saasicat/core';

import { subscriptionHasEnded } from '../entitlement/landed-cancellation.js';
import { lastMomentRunning } from './a-change-a-run-makes.js';
import { addOnNamedIn } from './add-on-fits-plan.js';
import { isRecord } from './charges/charge-entries.js';
import { isPastADailyRun } from './daily-run.js';
import { partyRefusalByCode } from './party-refusal.js';
import { rhythmTheChangeLandsIn } from './scheduled-change.js';

/** What an entry of a failed attempt says of the change that failed. */
type RecordedChanges = Readonly<NonNullable<AuditEntry['changes']>>;

/**
 * Whether an entry is about the change scheduled on `sub`: the plan, the version
 * and the rhythm are the ones it schedules. One that says the application's
 * query describes the change otherwise names it as that query does, so it is
 * about the change whatever it names. The version is compared only where `sub`
 * answers it: an application's port may leave it out.
 */
export function namesTheScheduledChange(
    changes: RecordedChanges,
    sub: Pick<
        SubscriptionUsageRecord,
        'pendingPlan' | 'pendingBillingCycle' | 'pendingChangeVersionId'
    >,
): boolean {
    if (changes.reason === 'query-disagrees') return true;
    return (
        changes.toPlan === sub.pendingPlan &&
        changes.toCycle === rhythmTheChangeLandsIn(sub) &&
        (sub.pendingChangeVersionId === undefined ||
            (changes.toPlanVersionId ?? null) === sub.pendingChangeVersionId)
    );
}

/** Whether an entry is about the move `notice` announced. */
export function namesTheMove(
    changes: RecordedChanges,
    notice: Pick<VersionRetiredNotice, 'retirementId'>,
): boolean {
    return changes.retirementId === notice.retirementId;
}

/**
 * The reasons `entries` recorded for the change `isAboutIt` recognises, each
 * once, the newest first: a run records a reason once until the server restarts,
 * and then once more. A contract refused with another code, or for another
 * add-on, is another reason.
 */
export function reasonsOnRecord(
    entries: readonly AuditEntry[],
    isAboutIt: (changes: RecordedChanges) => boolean,
): AdminChangeNotMadeReason[] {
    const newestFirst = [...entries].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    const reasons = new Map<string, AdminChangeNotMadeReason>();
    for (const { changes, createdAt } of newestFirst) {
        if (!changes || !isAboutIt(changes)) continue;
        const why = reasonNamedBy(changes);
        const key = JSON.stringify([why.reason, why.code, addOnNamedIn(why.params)]);
        if (!reasons.has(key)) reasons.set(key, { ...why, recordedAt: createdAt });
    }
    return [...reasons.values()];
}

/**
 * The reason an entry names. A contract refused for its party is told by what
 * is wrong with that party, as a move names it: the values of such a refusal
 * are the tenant's id or a sentence of the tax adapter, neither of them for the
 * operator. What an entry holds of the error it met is never handed on; it is
 * for the log.
 */
function reasonNamedBy({
    reason: named,
    code,
    params,
}: RecordedChanges): Omit<AdminChangeNotMadeReason, 'recordedAt'> {
    const reason = failureNamed(named);
    if (reason !== 'contract-refused') return { reason, code: null, params: null };
    const refusedWith = typeof code === 'string' ? code : null;
    const ofTheParty = refusedWith === null ? null : partyRefusalByCode(refusedWith);
    if (ofTheParty) return { reason: ofTheParty, code: null, params: null };
    return { reason, code: refusedWith, params: isRecord(params) ? params : null };
}

/** `reason` where a run of this version writes it, and `failed` for any other. */
function failureNamed(reason: unknown): RecordedChangeFailure {
    return RECORDED_CHANGE_FAILURES.find((known) => known === reason) ?? 'failed';
}

/** What a reason nobody recorded is answered with. */
type ReasonUnrecorded = Exclude<AdminChangeNotMadeReason['reason'], RecordedChangeFailure>;

/**
 * What is shown of a change due since `since`: the reasons on record at once,
 * and where there is none, `otherwise` as soon as a run made once a day should
 * have come. Null while that run may still be to come.
 */
export function reasonsToShow(
    recorded: readonly AdminChangeNotMadeReason[],
    otherwise: ReasonUnrecorded,
    since: Date,
    now: Date,
): readonly AdminChangeNotMadeReason[] | null {
    if (recorded.length > 0) return recorded;
    if (!isPastADailyRun(since, now)) return null;
    return [{ reason: otherwise, recordedAt: null, code: null, params: null }];
}

/** The contracts of a tenant, as far as they say what is charged. */
export interface ContractsOfTheTenant {
    /**
     * Whether one is in force, or was at the last moment the subscription ran
     * where it has ended: the one a move that is still due would succeed
     * (`hasContractToSucceed`).
     */
    readonly inForce: boolean;
    /** Whether the tenant has a contract or had one: without any, nothing was ever charged. */
    readonly ever: boolean;
}

/**
 * What a scheduled change that is due and not made means for what `sub` is
 * charged, where the installation keeps its account. `isMadeByARun` is whether
 * a run makes such changes, which the account then waits for whether or not a
 * contract is in force: the run writes the contract of the change from its date,
 * also once the subscription has ended. `attempted` is whether one recorded why
 * it could not. Where no run makes it, the plan it leaves goes on being charged,
 * unless the account waits for the move of a retirement as well
 * (`waitsForAMove`).
 */
export function chargingBesideAScheduledChange(
    sub: SubscriptionUsageRecord,
    now: Date,
    contracts: ContractsOfTheTenant,
    {
        isMadeByARun,
        attempted,
        waitsForAMove,
    }: {
        readonly isMadeByARun: boolean;
        readonly attempted: boolean;
        readonly waitsForAMove: boolean;
    },
): ChangeNotMadeCharging | null {
    const hasEnded = subscriptionHasEnded(sub, now);
    if (!isMadeByARun) {
        if (hasEnded) return null;
        if (!contracts.inForce) return 'no-contract';
        return waitsForAMove ? null : 'old-price';
    }
    if (!hasEnded && !attempted && !contracts.inForce) return 'no-contract';
    return contracts.ever ? 'nothing' : 'never-charged';
}

/**
 * What the move of a retirement that is due since `since` and not made means for
 * what `sub` and its `bookings` are charged, where the installation keeps its
 * account. Null in a trial, which is charged nothing, and while the periods paid
 * before that day all run on past it, to the end of the subscription where it
 * has ended: nothing is missing then. After that end a run still makes the move
 * and the account then charges what waited, except where it was ended at once:
 * with no contract left to succeed, no run does (`never`), and the plan stays
 * uncharged.
 */
export function chargingBesideAMove(
    { sub, bookings }: SubscriptionWithItsBookings,
    since: Date,
    now: Date,
    contracts: ContractsOfTheTenant,
): ChangeNotMadeCharging | null {
    if (sub.status === 'TRIAL') return null;
    const until = lastMomentRunning(sub, now);
    const isPaid = isPaidAcross(sub, since, until);
    if (contracts.inForce) {
        const waits =
            !isPaid || bookings.some((booking) => hasAPeriodThatWaits(booking, since, until));
        return waits ? 'nothing' : null;
    }
    if (!subscriptionHasEnded(sub, now)) return 'no-contract';
    return contracts.ever && !isPaid ? 'never' : null;
}

/** A subscription and what is booked beside its plan, ended bookings included. */
export interface SubscriptionWithItsBookings {
    readonly sub: SubscriptionUsageRecord;
    readonly bookings: readonly SubscriptionBundleRecord[];
}

type PeriodRunning = Pick<SubscriptionUsageRecord, 'currentPeriodStart' | 'currentPeriodEnd'>;

/** Whether the period the row names began before `since` and is paid past `until`. */
function isPaidAcross(
    { currentPeriodStart: from, currentPeriodEnd: to }: PeriodRunning,
    since: Date,
    until: Date,
): boolean {
    return from !== null && from < since && to !== null && to > until;
}

/** Whether a period of `booking` that begins from `since` on has begun by `until`, or by its end. */
function hasAPeriodThatWaits(booking: SubscriptionBundleRecord, since: Date, until: Date): boolean {
    if (booking.currentPeriodStart === null) return false;
    return !isPaidAcross(booking, since, lastMomentRunning(booking, until));
}
