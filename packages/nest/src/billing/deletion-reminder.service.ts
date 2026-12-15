// The reminders a tenant's administrators are sent before its data is deleted
// (`SC-CANC-038`).
//
// Once a subscription has ended its tenant may only read, and its users stop
// signing in: a notice is the only way its administrators learn when the data
// goes. So the quarter-hourly run that records the ends reminds after it. Every
// end whose deletion day is still to come is asked which lead time of
// `config/saas.yaml` is due today (`deletionReminderDue`), and the one due is
// handed to the application's notice port and recorded — once, however many
// instances run, since the record's unique key is the end and the lead time;
// and of instances that decide on different lead times for one end at once, at
// most one sends, since each checks again after its claim.
//
// The lead times are the ones the file named when the application started,
// not at the end's recording: after a restart with other lead times, one added
// is reminded of on its day, also to ends recorded before, and a reminder told
// for one the file no longer names still covers what it covered.
//
// An end is reminded of while it holds its tenant to reading and decides its
// deletion — the end `TenantDeletionService` finds the deletion due by, the
// one that ended last where several hold the tenant. An end whose reason was
// lifted, or that a later one overtook, is reminded of nothing, since its
// tenant is not deleted on its day, and neither is a tenant whose deletion is
// under way: once `deleting` holds it there is nothing left to warn of.
//
// Nor is a tenant the deletion run holds, since it would be warned of a day
// that does not come: one whose subscription is a pilot, or may be one because
// the application does not answer for it, and one the operator has suspended
// (`SC-PRIV-030`), asked through the function the run asks
// (`deletionHeldByThePlatform`); and one with a contract running past the end
// that decides it (`SC-PRIV-026`), whose contracts are read once a lead time is
// due, as the deletion reads them, through `contractRunningPast`. Nothing is
// recorded for it, so where the hold is lifted before the day, the next run
// sends the reminder due, as for a lead time that passed between two runs.
//
// Where nothing keeps the reasons — tenant billing wired by hand without
// `SaaSiCatModule` — no end holds its tenant, none is deleted, and none is
// reminded.
//
// Every reminder carries what the tenant has to keep for obligations of its
// own, as the application's `TenantKeepReportPort` reports it when the
// reminder is put together (`SC-PRIV-022`): the read-only period is the time
// to take those records along. A report that fails, answers lines it may not,
// or does not answer in time fails the reminder of that end alone, as a notice
// the application cannot send does, and the next run tries again.
//
// Platform-wide: the ends and the reminders are read across tenants, through
// `RlsBypassPort` (`SC-SEC-020`).

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    addDaysToDay,
    dayInZone,
    deletionHeldByThePlatform,
    deletionReminderDue,
    deletionReminderSubjectIn,
    deletionReminderSubjectOf,
    installationZoneOf,
    tenantsBeingDeleted,
    tenantsSuspended,
    type CalendarDay,
    type DeletionReminderNotice,
    type EndOfSubscriptionSettings,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriptionContractRepository,
    type SubscriptionEnd,
    type SubscriptionEndPort,
    type SubscriptionNoticePort,
    type SubscriptionNoticeRecord,
    type SubscriptionNoticeRepository,
    type SubscriptionUsagePort,
    type TenantAccessHoldPort,
    type TenantKeepLine,
    type TenantKeepReportPort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { contractRunningPast } from '../subscription-contract/contract-runs-from.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { referencesOf } from '../tenant-access/hold-references.js';
import { TENANT_ACCESS_HOLDS_TOKEN } from '../tenant-access/tenant-access.tokens.js';
import { decidingEnds } from './deciding-end.js';
import { whatATenantKeeps } from './deletion/keep-report.js';
import { PilotReader } from './deletion/pilots-among-ends.js';
import {
    NOTICE_CLAIM_LEASE_MS,
    NOTICE_DELIVERY_TIMEOUT_MS,
    NoticeSender,
    type NoticeOutcome,
} from './notice-sender.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import {
    END_OF_SUBSCRIPTION_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    TENANT_KEEP_REPORT_PORT_TOKEN,
} from './tenant-billing.tokens.js';

const KIND = 'deletion-reminder';

/**
 * How much earlier than the first of the ends was recorded the run reads the
 * reminders. A reminder is recorded after its end, but by whichever instance
 * claims it and on that instance's clock: an hour's margin keeps a clock
 * running behind the one that recorded the end from hiding a reminder.
 */
const CLOCKS_MAY_DIFFER_BY_MS = 60 * 60_000;

/** What one run sent. */
export interface DeletionReminderRun {
    /** Reminders delivered — to somebody, or recorded as told to nobody. */
    told: number;
    /** Reminders that could not be put together or sent; the next run tries them again. */
    failed: number;
}

/** An end its tenant's deletion waits for, and whether the platform holds that deletion. */
interface AwaitedDeletion {
    readonly end: SubscriptionEnd;
    readonly held: boolean;
}

/** What the record holds of one end's reminders. */
interface RemindersOfAnEnd {
    /** The lead times reminders were delivered for, to somebody or to nobody. */
    readonly told: number[];
    /** Whether a run holds a claim on one of them that has not gone stale. */
    held: boolean;
}

@Injectable()
export class DeletionReminderService {
    private readonly logger = new Logger(DeletionReminderService.name);
    private readonly sender: NoticeSender;
    private readonly pilots: PilotReader;

    constructor(
        @Inject(SUBSCRIPTION_END_PORT_TOKEN) private readonly ends: SubscriptionEndPort,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_NOTICE_PORT_TOKEN) port: SubscriptionNoticePort,
        @Inject(END_OF_SUBSCRIPTION_TOKEN) private readonly period: EndOfSubscriptionSettings,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        @Inject(TENANT_KEEP_REPORT_PORT_TOKEN) private readonly keep: TenantKeepReportPort,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Absent only where tenant billing is wired by hand without
        // `SaaSiCatModule`: nothing keeps the reasons then, so no end holds
        // its tenant, no tenant is deleted, and none is reminded.
        @Optional()
        @Inject(TENANT_ACCESS_HOLDS_TOKEN)
        private readonly holds: TenantAccessHoldPort | null = null,
        // Absent where the installation keeps no contracts, as for the
        // deletion run, which no contract then holds either.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
    ) {
        // A reminder told to nobody is not tried again: a read-only tenant
        // cannot add an administrator, so a retry would reach nobody again.
        this.sender = new NoticeSender(notices, port, { retriesNobody: false });
        this.pilots = new PilotReader(subscriptions, this.logger);
    }

    /**
     * Sends each end whose deletion day is after the installation's day at
     * `now` the reminder due today, where one is — at most one per end: for the
     * smallest lead time due that no reminder told covers.
     *
     * An end one of whose reminders another run holds, claimed and not yet
     * delivered, is left alone by this run: that reminder may still go out,
     * and one sent beside it would reach the administrator alongside it, the
     * nearer lead time possibly first. Once it is delivered it covers what a
     * reminder told covers, and a smaller lead time due goes by a later run;
     * once it is let go, or its claim goes stale, it covers nothing.
     *
     * A reminder of a larger lead time that was never delivered is not sent
     * once a smaller one is due: the smaller one says the same, nearer the day.
     *
     * Two runs at once that decide on different lead times for one end send
     * one of them at most (`stillTheOneToSend`).
     */
    async remindDue(now: Date): Promise<DeletionReminderRun> {
        const today = dayInZone(now, installationZoneOf(this.settings));
        return readAcrossTenants(this.rlsBypass, async () => {
            const awaited = await this.awaitingDeletion(await this.ends.listDeletingAfter(today));
            const ends = awaited.flatMap(({ end, held }) => (held ? [] : [end]));
            if (ends.length === 0) return { told: 0, failed: 0 };
            const reminders = await this.remindersOf(ends, now);
            let told = 0;
            let failed = 0;
            for (const end of ends) {
                const outcome = await this.remind(end, reminders.get(end.id), today, now);
                if (outcome === 'told') told += 1;
                if (outcome === 'failed') failed += 1;
            }
            return { told, failed };
        });
    }

    /**
     * Those of `ends` that decide their tenant's deletion and whose tenant's
     * deletion has not begun, in one read of the reasons and one of the ends
     * they name: the ends a deletion still waits for. An end that another,
     * later one holding the same tenant overtook is reminded of nothing, since
     * its tenant is not deleted on its day (`decidingEnds`). Each is told
     * whether the platform holds that deletion now, its subscriptions read
     * once for all.
     */
    private async awaitingDeletion(ends: SubscriptionEnd[]): Promise<AwaitedDeletion[]> {
        if (!this.holds || ends.length === 0) return [];
        const open = await this.holds.listOpenFor([...new Set(ends.map((end) => end.tenantId))]);
        const deleting = tenantsBeingDeleted(open);
        const deciding = decidingEnds(open, await this.ends.listFor(referencesOf(open, 'ended')));
        const awaited = ends.filter(
            (end) => !deleting.has(end.tenantId) && deciding.get(end.tenantId)?.end.id === end.id,
        );
        const pilots = await this.pilots.among(awaited);
        const suspended = tenantsSuspended(open);
        return awaited.map((end) => ({
            end,
            held:
                deletionHeldByThePlatform({
                    isPilot: pilots.get(end.id) ?? null,
                    suspended: suspended.has(end.tenantId),
                }).length > 0,
        }));
    }

    /**
     * The reminders of `ends` in one read: every one recorded since the first
     * of them was recorded, less the margin for clocks, by end.
     */
    private async remindersOf(
        ends: readonly SubscriptionEnd[],
        now: Date,
    ): Promise<Map<string, RemindersOfAnEnd>> {
        const firstRecorded = ends.reduce(
            (first, end) => Math.min(first, end.recordedAt.getTime()),
            Number.POSITIVE_INFINITY,
        );
        const records = await this.notices.listOfKindSince(
            KIND,
            new Date(firstRecorded - CLOCKS_MAY_DIFFER_BY_MS),
        );
        return remindersByEnd(records, now);
    }

    /**
     * Sends `end` the reminder due today. One that cannot be put together —
     * the read of the tenant's contracts and the application's report of what
     * it keeps included — fails for this end alone, as one the application
     * could not send does, and the next run tries again.
     */
    private async remind(
        end: SubscriptionEnd,
        reminders: RemindersOfAnEnd | undefined,
        today: CalendarDay,
        now: Date,
    ): Promise<NoticeOutcome> {
        if (reminders?.held) return null;
        let reminder: DeletionReminderNotice | null;
        try {
            reminder = await this.reminderOf(end, reminders?.told ?? [], today);
        } catch (error) {
            this.logger.error(
                `The reminder of the deletion of tenant ${end.tenantId} on ${end.deletesOn} could ` +
                    'not be put together; the next run tries again.',
                error instanceof Error ? error.stack : String(error),
            );
            return 'failed';
        }
        if (!reminder) return null;
        const decidedOn = reminders?.told ?? [];
        return this.sender.tell(
            reminder,
            deletionReminderSubjectOf(reminder),
            NOTICE_DELIVERY_TIMEOUT_MS,
            (claimed) => this.stillTheOneToSend(end, decidedOn, claimed.id, now),
        );
    }

    /**
     * Whether the reminder this run has just claimed for `end` is still the
     * one to send, read afresh: no other reminder of the end is held, and the
     * lead times told are still the ones the run decided on, `decidedOn`.
     *
     * Two instances can decide on the same record and still decide
     * differently — lead times changed by a restart one has had and the other
     * not, or clocks on either side of the installation's midnight — and then
     * each claims a reminder of another lead time, under another key, so
     * neither claim stops the other. Each claims before it reads here, so of
     * two such runs at least one sees the other's reminder, held or already
     * told: where one sees it, that one lets its claim go and the other
     * sends; where both see each other, both let go and nothing goes this
     * run, and the next run decides again on what the record then holds. One
     * reminder at most, never two from one decision. Two instances that keep
     * running with different lead times — a canary, or a second slot kept
     * warm — reach the end at the same moment every run, so they can keep
     * letting go of the lead times they disagree on until one both name is
     * due: breaking the tie would need an order the database stamps, since
     * each claim's moment comes from its instance's own clock.
     *
     * A reminder told since the run decided is reason enough to let go, even
     * where the lead time decided on would still be due beside it: under
     * other lead times a 10-day reminder does not cover a 7-day one, and the
     * administrator would get both at once. The next run decides with the
     * reminder told, as any later run does.
     */
    private async stillTheOneToSend(
        end: SubscriptionEnd,
        decidedOn: readonly number[],
        claimedId: string,
        now: Date,
    ): Promise<boolean> {
        const records = await this.notices.listForSubscription(end.subscriptionId);
        const others = records.filter((record) => record.kind === KIND && record.id !== claimedId);
        const fresh = remindersByEnd(others, now).get(end.id) ?? { told: [], held: false };
        if (fresh.held) return false;
        return sameLeadTimes(fresh.told, decidedOn);
    }

    /**
     * The reminder due for `end` today, or null where none is. The
     * application is asked what the tenant keeps only once one is due.
     */
    private async reminderOf(
        end: SubscriptionEnd,
        toldDaysBefore: readonly number[],
        today: CalendarDay,
    ): Promise<DeletionReminderNotice | null> {
        const daysBefore = deletionReminderDue({
            deletesOn: end.deletesOn,
            reminderDaysBefore: this.period.reminderDaysBefore,
            toldDaysBefore,
            today,
        });
        if (daysBefore === null) return null;
        // The deletion run holds a tenant whose contract runs past its end
        // (`SC-PRIV-026`); a reminder would tell it of a day it is not deleted on.
        if (await contractRunningPast(this.contracts, end)) return null;
        const keep = await this.keptBy(end.tenantId);
        return {
            kind: KIND,
            tenantId: end.tenantId,
            subscriptionId: end.subscriptionId,
            subscriptionEndId: end.id,
            daysBefore,
            readOnlyUntil: addDaysToDay(end.deletesOn, -1),
            deletesOn: end.deletesOn,
            keep,
        };
    }

    /**
     * What `tenantId` has to keep, as the application reports it, checked.
     * Bounded as the delivery is: the run that records the ends waits for
     * the reminders, and must not wait on a report that never answers.
     */
    private async keptBy(tenantId: string): Promise<readonly TenantKeepLine[]> {
        return whatATenantKeeps(this.keep, tenantId, NOTICE_DELIVERY_TIMEOUT_MS);
    }
}

/**
 * The reminders `records` hold, by end: the lead times told — delivered, to
 * somebody or to nobody — and whether a run holds one, claimed within the
 * lease before `now` and not delivered. One definition for the run's snapshot
 * and for the check before sending.
 */
function remindersByEnd(
    records: readonly SubscriptionNoticeRecord[],
    now: Date,
): Map<string, RemindersOfAnEnd> {
    const freshFrom = now.getTime() - NOTICE_CLAIM_LEASE_MS;
    const byEnd = new Map<string, RemindersOfAnEnd>();
    for (const record of records) {
        // Only this run writes the kind; a subject it did not write names no end of its own.
        const subject = deletionReminderSubjectIn(record.subject);
        if (!subject) continue;
        const of = byEnd.get(subject.subscriptionEndId) ?? { told: [], held: false };
        if (record.deliveredAt) of.told.push(subject.daysBefore);
        else if (record.claimedAt && record.claimedAt.getTime() >= freshFrom) of.held = true;
        byEnd.set(subject.subscriptionEndId, of);
    }
    return byEnd;
}

/** Whether `a` and `b` name the same lead times, in whatever order. */
function sameLeadTimes(a: readonly number[], b: readonly number[]): boolean {
    const set = new Set(a);
    return set.size === new Set(b).size && b.every((daysBefore) => set.has(daysBefore));
}
