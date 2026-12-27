// Where a tenant's deletion stands, worded once for the tenant's page and its
// subscriber's record (`SC-ADM-063`), and what the record keeps of it
// (`SC-PRIV-024`). The platform decides the state (`tenantDeletionStatusOf` in
// core); this only words it, in the order it was decided in: every reason that
// holds the deletion in the order the run asks them, and before the day the
// same reasons as the forecast of what the day would bring (`SC-PRIV-021`).
// From the day on, a reason that only the platform holds it for says as well
// what the next run does once that reason is gone: it deletes the tenant, and
// nobody is reminded again.
//
// A reason names what the operator needs to act on it elsewhere — the
// installation's identifiers and the command that marks the database, the
// store, every part of the commercial record that fell and the command that
// resumes the deletion once a person has looked (`SC-PRIV-031`). A failure is named
// by the code it was kept under; one the platform found itself is explained,
// one of the application's stands as it was kept.
//
// Framework-free, so it is tested without a browser.

import {
    COMMERCIAL_RECORD_FIELDS,
    commercialBaselineOf,
    commercialRecordLost,
    deletionDayHasCome,
    isTenantDeletionPlatformFailureCode,
    type AdminTenantDeletion,
    type AdminTenantDeletionFailure,
    type AdminTenantDeletionRecord,
    type AdminTenantDeletionResumption,
    type AdminTenantDeletionStatus,
    type CalendarDay,
    type CommercialRecordCounts,
    type TenantCount,
    type TenantDeletionHaltReason,
} from '@saasicat/core';

import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';

/** The words of where a deletion stands, from `tenants.detail.deletion`. */
export type TenantDeletionMessages = SaMessages['tenants']['detail']['deletion'];

/** The words of what a subscriber's record keeps of a deletion. */
export interface TenantDeletionRecordMessages {
    deletion: TenantDeletionMessages;
    record: SaMessages['subscribers']['record']['deletions'];
}

/** How the page writes a day and a moment. */
export interface TenantDeletionWriters {
    day: (day: CalendarDay) => string;
    /** A moment, ISO 8601. */
    moment: (iso: string) => string;
}

/** How the page writes a day, a moment and the size of a file. */
export interface TenantDeletionRecordWriters extends TenantDeletionWriters {
    /** A size in bytes. */
    size: (bytes: number) => string;
}

/** How the page writes a day, a moment, the size of a file, a number of things and an amount. */
export interface TenantDeletionPageWriters extends TenantDeletionRecordWriters {
    count: (value: number) => string;
    /** `amount` in `currency`, an ISO 4217 code. */
    money: (amount: number, currency: string) => string;
}

/** Where a deletion stands, in words. */
export interface TenantDeletionWording {
    /** The state, for its pill. */
    label: string;
    /** What the state says: its day or moment, how far it got, its last failure. */
    lines: string[];
    /** Every reason that holds it — or, before its day, would — in the order the run asks them. */
    reasons: string[];
}

/** One store's part in a deletion, in words. */
export interface TenantDeletionStoreRow {
    store: string;
    counted: string;
    erased: string;
    /** What it counted, by the application's category keys, as kept. */
    counts: readonly TenantCount[];
}

/** One part of the subscriber's commercial record, before and after the stores erased. */
export interface TenantDeletionCommercialRow {
    part: string;
    /** As it was counted before the first store erased; `null` until then. */
    before: number | null;
    /** What each loss the operator accepted held it to, in the order accepted. */
    accepted: number[];
    after: number | null;
    /**
     * Whether it fell below what it is held to: that count, or a loss the operator accepted
     * since.
     */
    lost: boolean;
}

/** One reminder of the deletion, in words. */
export interface TenantDeletionReminderRow {
    daysBefore: number;
    recorded: string;
    /** When it was delivered, or that it was not. */
    delivered: string;
    /** `null` while it is not delivered. */
    channel: string | null;
    /** How many it reached, or that it reached nobody; `null` while it is not delivered. */
    recipients: string | null;
}

/** One download of the export, in words. */
export interface TenantDeletionDownloadRow {
    at: string;
    size: string;
    /** The role that took it. */
    by: string;
}

/** What a subscriber's record keeps of a deletion, in words. */
export interface TenantDeletionRecordWording {
    /** Since when the export was offered, whether a suspension kept it, whether the day was told. */
    export: string[];
    stores: TenantDeletionStoreRow[];
    /** The heading of each column of `accepted` in `commercial`, in the order accepted. */
    acceptedColumns: string[];
    commercial: TenantDeletionCommercialRow[];
    reminders: TenantDeletionReminderRow[];
    downloads: TenantDeletionDownloadRow[];
}

/** The parts in `fell`, each with its count `before` and `after` where both are counted, joined. */
function fallenPartsText(
    fell: readonly (keyof CommercialRecordCounts)[],
    before: CommercialRecordCounts | null,
    after: CommercialRecordCounts | null,
    messages: TenantDeletionMessages,
): string {
    return fell
        .map((field) =>
            before && after
                ? formatMessage(messages.lostPart, {
                      part: messages.parts[field],
                      before: before[field],
                      after: after[field],
                  })
                : messages.parts[field],
        )
        .join(', ');
}

/**
 * The parts that fell, each with its count before and after. Before is what
 * the record is held to, so a loss the operator accepted (`SC-PRIV-031`) is
 * not named as missing again.
 */
function lostPartsOf(
    lost: readonly (keyof CommercialRecordCounts)[],
    record: AdminTenantDeletionRecord | null,
    messages: TenantDeletionMessages,
): string {
    const before = record && commercialBaselineOf(record);
    return fallenPartsText(lost, before, record?.commercialAfter ?? null, messages);
}

/** One reason that holds the deletion of a tenant, with what it names. */
export function deletionReasonText(
    held: TenantDeletionHaltReason,
    { tenantId, record }: Pick<AdminTenantDeletion, 'tenantId' | 'record'>,
    messages: TenantDeletionMessages,
): string {
    switch (held.reason) {
        case 'installation-unmarked':
            return formatMessage(messages.reasons[held.reason], { expected: held.expected });
        case 'installation-differs':
            return formatMessage(messages.reasons[held.reason], {
                expected: held.expected,
                marked: held.marked,
            });
        case 'no-subscriber':
        case 'contract-runs-past-end':
        case 'pilot':
        case 'pilot-unknown':
        case 'suspended':
        case 'plan-change-due':
        case 'account-unreadable':
            return messages.reasons[held.reason];
        case 'commercial-record-lost': {
            // By its id, as the command takes it: the application may no longer have
            // the tenant, its row among what was erased.
            const lost = lostPartsOf(held.lost, record, messages);
            return held.store === null
                ? formatMessage(messages.commercialRecordLostNoStore, { lost, tenantId })
                : formatMessage(messages.reasons[held.reason], {
                      store: held.store,
                      lost,
                      tenantId,
                  });
        }
    }
}

/**
 * One reason that holds a deletion whose day has come. Once a reason only the
 * platform holds it for is gone, the next run deletes the tenant without
 * another reminder — unless something else holds it, since each reason is a
 * line of its own.
 */
export function deletionReasonPastDayText(
    held: TenantDeletionHaltReason,
    deletion: AdminTenantDeletion,
    messages: TenantDeletionMessages,
): string {
    const reason = deletionReasonText(held, deletion, messages);
    switch (held.reason) {
        case 'pilot':
        case 'pilot-unknown':
        case 'suspended':
        case 'plan-change-due':
        case 'account-unreadable':
            return `${reason} ${messages.onceGone[held.reason]}`;
        default:
            return reason;
    }
}

/** The last failure, by its code, and what it means where the platform found it itself. */
function failureLinesOf(
    failure: AdminTenantDeletionFailure,
    messages: TenantDeletionMessages,
    write: TenantDeletionWriters,
): string[] {
    const named = {
        moment: write.moment(failure.at),
        step: messages.steps[failure.step],
        code: failure.code,
    };
    const line =
        failure.store === null
            ? formatMessage(messages.lastFailureNoStore, named)
            : formatMessage(messages.lastFailure, { ...named, store: failure.store });
    return isTenantDeletionPlatformFailureCode(failure.code)
        ? [line, messages.failures[failure.code]]
        : [line];
}

/** Whether the operator began the deletion and no run has reached it yet. */
function awaitsItsFirstRun(record: AdminTenantDeletionRecord | null): boolean {
    return (
        record?.byOperator != null &&
        record.lastFailure === null &&
        record.stores.every((store) => store.countedAt === null)
    );
}

/** What the state says, apart from its reasons. */
function linesOf(
    status: AdminTenantDeletionStatus,
    record: AdminTenantDeletionRecord | null,
    messages: TenantDeletionMessages,
    write: TenantDeletionWriters,
): string[] {
    const day = write.day(status.deletesOn);
    switch (status.kind) {
        case 'scheduled': {
            const scheduled = formatMessage(messages.scheduled, { day });
            return status.wouldBeHeldBy.length > 0
                ? [scheduled, messages.wouldBeHeld]
                : [scheduled];
        }
        case 'due':
            return [formatMessage(messages.due, { day })];
        case 'halted':
            return [
                record
                    ? formatMessage(messages.haltedBegun, {
                          moment: write.moment(record.startedAt),
                      })
                    : formatMessage(messages.haltedDue, { day }),
            ];
        case 'running':
            if (awaitsItsFirstRun(record)) {
                return [
                    formatMessage(messages.begunByOperator, {
                        moment: write.moment(status.startedAt),
                    }),
                ];
            }
            return [
                formatMessage(messages.running, {
                    moment: write.moment(status.startedAt),
                    erased: status.storesErased,
                    total: status.storesTotal,
                }),
                ...(status.lastFailure ? failureLinesOf(status.lastFailure, messages, write) : []),
            ];
        case 'retrying':
            return [
                formatMessage(messages.retrying, {
                    moment: write.moment(status.startedAt),
                    attempts: status.attempts,
                }),
                ...failureLinesOf(status.lastFailure, messages, write),
            ];
        case 'deleted':
            return [formatMessage(messages.deleted, { moment: write.moment(status.closedAt) })];
    }
}

/** The reasons a state names: those that hold it, or before its day those that would. */
function reasonsNamedBy(deletion: AdminTenantDeletion, messages: TenantDeletionMessages): string[] {
    const { status } = deletion;
    if (status.kind === 'halted') {
        return status.heldBy.map((held) => deletionReasonPastDayText(held, deletion, messages));
    }
    if (status.kind === 'scheduled') {
        return status.wouldBeHeldBy.map((held) => deletionReasonText(held, deletion, messages));
    }
    return [];
}

/** Where `deletion` stands, in the words of `messages`. */
export function tenantDeletionWording(
    deletion: AdminTenantDeletion,
    messages: TenantDeletionMessages,
    write: TenantDeletionWriters,
): TenantDeletionWording {
    const { status, record } = deletion;
    return {
        label: messages.states[status.kind],
        lines: linesOf(status, record, messages, write),
        reasons: reasonsNamedBy(deletion, messages),
    };
}

/** A resumption that accepted a loss, with what it accepted. */
type LossAccepted = AdminTenantDeletionResumption & {
    lossAccepted: NonNullable<AdminTenantDeletionResumption['lossAccepted']>;
};

function lossesAcceptedOf(record: AdminTenantDeletionRecord): LossAccepted[] {
    return record.resumptions.filter(
        (resumption): resumption is LossAccepted => resumption.lossAccepted !== null,
    );
}

function commercialRowsOf(
    record: AdminTenantDeletionRecord,
    messages: TenantDeletionMessages,
): TenantDeletionCommercialRow[] {
    const { commercialBefore: before, commercialAfter: after } = record;
    const baseline = commercialBaselineOf(record);
    const lost = baseline && after ? commercialRecordLost(baseline, after) : [];
    const accepted = lossesAcceptedOf(record);
    return COMMERCIAL_RECORD_FIELDS.map((field) => ({
        part: messages.parts[field],
        before: before?.[field] ?? null,
        accepted: accepted.map(({ lossAccepted }) => lossAccepted.counts[field]),
        after: after?.[field] ?? null,
        lost: lost.includes(field),
    }));
}

function reminderRowsOf(
    record: AdminTenantDeletionRecord,
    messages: TenantDeletionRecordMessages['record'],
    write: TenantDeletionWriters,
): TenantDeletionReminderRow[] {
    return record.reminders.map((reminder) => {
        const recorded = write.moment(reminder.createdAt);
        if (reminder.deliveredAt === null) {
            return {
                daysBefore: reminder.daysBefore,
                recorded,
                delivered: messages.notDelivered,
                channel: null,
                recipients: null,
            };
        }
        return {
            daysBefore: reminder.daysBefore,
            recorded,
            delivered: write.moment(reminder.deliveredAt),
            channel: reminder.channel,
            recipients:
                reminder.recipientCount === 0
                    ? messages.reachedNobody
                    : String(reminder.recipientCount),
        };
    });
}

/** What the subscriber's record keeps of a begun deletion, in the words of `messages`. */
export function tenantDeletionRecordWording(
    record: AdminTenantDeletionRecord,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionRecordWriters,
): TenantDeletionRecordWording {
    const words = messages.record;
    return {
        export: [
            formatMessage(words.exportOffered, { moment: write.moment(record.exportOfferedFrom) }),
            record.exportBlockedBySuspension ? words.exportBlocked : words.exportNotBlocked,
            record.announcedOn === null
                ? words.notAnnounced
                : formatMessage(words.announced, { day: write.day(record.announcedOn) }),
        ],
        stores: record.stores.map((part) => ({
            store: part.store,
            counted:
                part.countedAt === null
                    ? words.notCounted
                    : formatMessage(words.counted, { moment: write.moment(part.countedAt) }),
            erased:
                part.erasedAt === null
                    ? words.notErased
                    : formatMessage(words.erased, { moment: write.moment(part.erasedAt) }),
            counts: part.counts,
        })),
        acceptedColumns: lossesAcceptedOf(record).map(({ atDays }) =>
            formatMessage(words.columnAccepted, { day: write.day(atDays.from) }),
        ),
        commercial: commercialRowsOf(record, messages.deletion),
        reminders: reminderRowsOf(record, words, write),
        downloads: record.downloads.map((download) => ({
            at: write.moment(download.at),
            size: write.size(download.size),
            by: words.roles[download.by],
        })),
    };
}

/** How the deletion was begun: by the operator, before its day or once it had come, or by a run. */
function beginningOf(
    record: AdminTenantDeletionRecord,
    deletesOn: CalendarDay,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionWriters,
): string {
    const words = messages.record;
    const by = record.byOperator;
    if (by === null)
        return formatMessage(words.begunByRun, { moment: write.moment(record.startedAt) });
    const confirmedOn = by.confirmedDays.from;
    return formatMessage(
        deletionDayHasCome({ deletesOn }, confirmedOn)
            ? words.byOperatorPastDay
            : words.byOperatorEarly,
        {
            day: write.day(confirmedOn),
            deletesOn: write.day(deletesOn),
            category: messages.deletion.byOperator.categories[by.category],
            reason: by.reason,
        },
    );
}

/**
 * Each resumption: the commercial record whole again, or the loss accepted,
 * each part counted from what the record was held to until then — before, or
 * the loss accepted last — so that a second loss names only what it added.
 */
function resumptionLinesOf(
    record: AdminTenantDeletionRecord,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionWriters,
): string[] {
    const words = messages.record;
    let heldTo = record.commercialBefore;
    return record.resumptions.map(({ atDays, lossAccepted }) => {
        const day = write.day(atDays.from);
        if (lossAccepted === null) return formatMessage(words.resumedWhole, { day });
        const from = heldTo;
        heldTo = lossAccepted.counts;
        const fell = from ? commercialRecordLost(from, lossAccepted.counts) : [];
        const lost = fallenPartsText(fell, from, lossAccepted.counts, messages.deletion);
        return formatMessage(words.resumedLossAccepted, { day, lost, reason: lossAccepted.reason });
    });
}

/**
 * Who moved a begun deletion, when and why, in the order it happened
 * (`SC-PRIV-029`, `SC-PRIV-031`): what held it on its day or after it, who
 * began it — whether the operator did so before `deletesOn`, the day the end
 * announced, is the platform's own rule — and each resumption after a halt.
 * Roles, never a person; each day the installation's, as the server handed it
 * out beside its moment.
 */
export function tenantDeletionCourse(
    record: AdminTenantDeletionRecord,
    deletesOn: CalendarDay,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionWriters,
): string[] {
    const { heldPastDay } = record;
    const held = heldPastDay
        ? [
              formatMessage(messages.record.heldPastDay, {
                  day: write.day(heldPastDay.fromDays.from),
                  by: heldPastDay.by
                      .map((hold) => messages.deletion.byOperator.heldBy[hold])
                      .join(', '),
              }),
          ]
        : [];
    return [
        ...held,
        beginningOf(record, deletesOn, messages, write),
        ...resumptionLinesOf(record, messages, write),
    ];
}
