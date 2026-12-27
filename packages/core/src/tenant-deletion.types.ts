// The deletion of a tenant whose subscription ended (`SC-PRIV-022`).
//
// On the day its end names, the platform has the application erase the
// tenant's data and files, store by store, through the erasers it lists
// (`TenantEraser`), and keeps a record of the deletion with the subscriber
// (`SC-PRIV-029`): what each store counted before it erased, when each
// confirmed, what the tenant was told to keep itself, and the subscriber's own
// commercial record counted before the first store and after each — which no
// store may take with it (`SC-PRIV-011`). The record names no person; the rows
// the platform keeps of the tenant beyond the deletion keep the role somebody
// acted in instead (`actorRoleOf`).
//
// Everything an application answers is checked here before it is kept: the
// record outlives the tenant, and a value nobody can read stops the run rather
// than reaching the record as something it is not.

import { actorSourceOf } from './actor-tag.js';
import type { CalendarDay } from './zoned-day.js';

/** The longest store name or category a deletion keeps. */
export const TENANT_DELETION_KEY_MAX_LENGTH = 64;

// One quantifier on one class, asked only of text within the length above, so
// no input can be split across it in more than one way.
const TENANT_DELETION_KEY_PATTERN = /^[a-z][a-z0-9-]*$/;

/**
 * Whether `value` names a store or a category: lower-case letters, digits and
 * dashes, beginning with a letter, at most `TENANT_DELETION_KEY_MAX_LENGTH`
 * long. A record keeps counts under these keys for years, so they are stable
 * keys, not words: the words for a category are its labels.
 */
export function isTenantDeletionKey(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= TENANT_DELETION_KEY_MAX_LENGTH &&
        TENANT_DELETION_KEY_PATTERN.test(value)
    );
}

/** One category of what a store holds for a tenant, and how many. */
export interface TenantCount {
    /** The application's stable key for the category (`isTenantDeletionKey`). */
    readonly category: string;
    readonly count: number;
}

/** A line of what the tenant has to keep for obligations of its own (`SC-PRIV-022`). */
export interface TenantKeepLine {
    /** The application's stable key for the category (`isTenantDeletionKey`). */
    readonly category: string;
    readonly count: number;
    /**
     * The category in the application's words, by locale. `en` is required and
     * is what a reader in a locale the labels do not name is shown.
     */
    readonly labels: Readonly<{ en: string } & Record<string, string>>;
}

/**
 * What a tenant's users are told it keeps, from `GET billing/access/keep`: the
 * lines while a subscription's end holds it to reading, none otherwise, and
 * `null` where the application's report failed, did not answer in time or
 * answered lines that are not lines — then there is nothing to show.
 */
export interface TenantKeepView {
    readonly keep: readonly TenantKeepLine[] | null;
}

/** The longest tenant identifier an eraser is given. */
export const TENANT_ID_MAX_LENGTH = 200;

/** What is wrong with a value given as the one tenant to erase. */
export type TenantIdProblem =
    'missing' | 'not-a-string' | 'blank' | 'surrounding-space' | 'too-long';

/**
 * What is wrong with `value` as the identifier of the one tenant to erase, or
 * `null` where it names one (`SC-PRIV-016`). Nothing is trimmed: an identifier
 * with a space around it is not the tenant without the space.
 */
export function tenantIdProblem(value: unknown): TenantIdProblem | null {
    if (value === undefined || value === null) return 'missing';
    if (typeof value !== 'string') return 'not-a-string';
    if (value.trim() === '') return 'blank';
    if (value.trim() !== value) return 'surrounding-space';
    if (value.length > TENANT_ID_MAX_LENGTH) return 'too-long';
    return null;
}

/**
 * Refuses to erase anything for a value that does not name exactly one
 * tenant. The message names the problem and never the value, which may be
 * anything and is written to a log.
 */
export class TenantIdRefused extends Error {
    constructor(readonly problem: TenantIdProblem) {
        super(
            `Refused to erase a tenant: the tenant identifier given is ${problem}. ` +
                'An eraser is called with exactly one tenant (SC-PRIV-016).',
        );
        this.name = 'TenantIdRefused';
    }
}

/**
 * The first line of every eraser (`SC-PRIV-016`): throws `TenantIdRefused`
 * unless `value` names exactly one tenant. An empty or missing identifier in
 * a query that filters by it reaches every tenant at once. The platform checks
 * the identifier before each call as well; this is the check the
 * application's own code makes, which the platform cannot make for it.
 */
export function assertOneTenant(value: unknown): asserts value is string {
    const problem = tenantIdProblem(value);
    if (problem !== null) throw new TenantIdRefused(problem);
}

/** What is wrong with the counts or the lines an application answered with. */
export type TenantCountProblem = 'not-a-list' | 'category' | 'count' | 'duplicate-category';

/** A record is read by people adding counts up, so a count is exact or refused. */
function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** What a line an application answered with holds, each part as it came. */
function partsOf(line: unknown): { category: unknown; count: unknown; labels: unknown } {
    if (typeof line !== 'object' || line === null) {
        return { category: undefined, count: undefined, labels: undefined };
    }
    return {
        category: 'category' in line ? line.category : undefined,
        count: 'count' in line ? line.count : undefined,
        labels: 'labels' in line ? line.labels : undefined,
    };
}

type LineParts = ReturnType<typeof partsOf>;

/**
 * Holds each entry of a list to a category and a count, each category once,
 * and then to what `rest` asks of it.
 */
function countedLinesProblem<Problem>(
    value: unknown,
    rest: (line: LineParts) => Problem | null,
): TenantCountProblem | Problem | null {
    if (!Array.isArray(value)) return 'not-a-list';
    const seen = new Set<string>();
    for (const line of value) {
        const parts = partsOf(line);
        const { category } = parts;
        if (!isTenantDeletionKey(category)) return 'category';
        if (!isCount(parts.count)) return 'count';
        if (seen.has(category)) return 'duplicate-category';
        seen.add(category);
        const problem = rest(parts);
        if (problem !== null) return problem;
    }
    return null;
}

/** Whether `value` is a label: text with something in it. */
function isLabel(value: unknown): boolean {
    return typeof value === 'string' && value.trim() !== '';
}

/** Whether `value` is a line's labels: an object of labels, `en` among them. */
function areLabels(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return 'en' in value && isLabel(value.en) && Object.values(value).every(isLabel);
}

/**
 * What is wrong with the counts a store answered `count` with, or `null`
 * where they are a list of `TenantCount`, each category once.
 */
export function tenantCountsProblem(value: unknown): TenantCountProblem | null {
    return countedLinesProblem(value, () => null);
}

/**
 * What is wrong with the lines a `TenantKeepReportPort` answered with, or
 * `null` where they are a list of `TenantKeepLine`: held to what counts are
 * held to, and each worded in English at least.
 */
export function keepLinesProblem(value: unknown): TenantCountProblem | 'labels' | null {
    return countedLinesProblem(value, ({ labels }) => (areLabels(labels) ? null : 'labels'));
}

const DELETION_ACTOR_ROLES = ['tenant-admin', 'operator', 'run'] as const;

/** The role a person acted in, which a row keeps once its tenant is deleted (`SC-PRIV-029`). */
export type DeletionActorRole = (typeof DELETION_ACTOR_ROLES)[number];

/** Whether a column naming who acted holds a role, as a deletion leaves it, and no tag. */
export function isDeletionActorRole(value: string): value is DeletionActorRole {
    return DELETION_ACTOR_ROLES.some((role) => role === value);
}

/**
 * A column that names who acted, in a row the platform keeps of a tenant
 * beyond its deletion. It decides the role of a `web:` tag, which does not say
 * whether the operator or the tenant's administrator signed in.
 */
export type ActorColumn =
    | 'hold.recordedBy.suspended'
    | 'hold.recordedBy.other'
    | 'hold.liftedBy'
    | 'hold.liftedBy.ended'
    | 'end.recordedBy'
    | 'announcement.announcedBy'
    | 'download.downloadedBy';

/**
 * The role a `web:` tag in each column acted in. Only the operator suspends a
 * tenant or lifts a reason from the web, but for an ended subscription's
 * reason, which the tenant lifts by coming back with a new subscription
 * (`SC-CANC-039`); the other reasons are recorded by runs; ending a
 * subscription, being told its day, taking the export and coming back happen
 * on the tenant's routes, where an operator acting as the tenant acts in the
 * tenant administrator's role.
 */
const ROLE_OF_COLUMN: Readonly<Record<ActorColumn, DeletionActorRole>> = {
    'hold.recordedBy.suspended': 'operator',
    'hold.recordedBy.other': 'run',
    'hold.liftedBy': 'operator',
    'hold.liftedBy.ended': 'tenant-admin',
    'end.recordedBy': 'tenant-admin',
    'announcement.announcedBy': 'tenant-admin',
    'download.downloadedBy': 'tenant-admin',
};

/**
 * The role the actor tagged `tag` acted in, read in `column`. A platform job
 * (`job:`) is the run and the command line (`cli:`) the operator, wherever
 * they wrote; every other tag — `web:`, or one of no known kind — is the role
 * of its column. The tag itself is never the answer: it may name a person. A
 * row a deletion wrote names the role already, and is read as that role.
 */
export function actorRoleOf(tag: string, column: ActorColumn): DeletionActorRole {
    if (isDeletionActorRole(tag)) return tag;
    const source = actorSourceOf(tag);
    if (source === 'job') return 'run';
    if (source === 'cli') return 'operator';
    return ROLE_OF_COLUMN[column];
}

/** The subscriber's commercial record, counted: what outlives the tenant (`SC-PRIV-011`). */
export interface CommercialRecordCounts {
    readonly subscriber: number;
    readonly contracts: number;
    /** Charges on the ledger, invoiced or not yet: a charge not invoiced is still owed. */
    readonly charges: number;
    readonly invoices: number;
    readonly payments: number;
    readonly credits: number;
}

/** The parts of the commercial record, in the order they are counted and shown in. */
export const COMMERCIAL_RECORD_FIELDS: readonly (keyof CommercialRecordCounts)[] = [
    'subscriber',
    'contracts',
    'charges',
    'invoices',
    'payments',
    'credits',
];

/**
 * The parts of the commercial record that fell between `before` and `after`;
 * empty where nothing was lost. A part that grew lost nothing: the invoicing
 * run may issue an invoice while a deletion erases.
 */
export function commercialRecordLost(
    before: CommercialRecordCounts,
    after: CommercialRecordCounts,
): (keyof CommercialRecordCounts)[] {
    return COMMERCIAL_RECORD_FIELDS.filter((field) => after[field] < before[field]);
}

/**
 * The holds the platform keeps itself, without the application writing
 * anything for them: the tenant's subscription is a pilot, a suspension holds
 * the tenant (`SC-PRIV-030`), or a change of its plan is due and not made, so
 * that what it used since the date of the change is not charged yet
 * (`SC-PRIV-033`). In the order they are asked and named in.
 */
export const PLATFORM_DELETION_HOLDS = ['pilot', 'suspended', 'plan-change-due'] as const;

/** A hold the platform keeps itself. */
export type PlatformDeletionHold = (typeof PLATFORM_DELETION_HOLDS)[number];

/**
 * What the platform cannot tell of a tenant and does not delete it without:
 * whether its subscription is a pilot, and what it still owes. A deletion cannot
 * be taken back, so either holds it as a hold does; but neither is a hold that
 * was found, so neither is ever kept as what held a deletion
 * (`TenantDeletionHeldPastDay`). In the order they are asked and named in.
 */
export const PLATFORM_DELETION_UNKNOWNS = ['pilot-unknown', 'account-unreadable'] as const;

/** Why the platform holds a deletion: one of its holds, or something it cannot tell. */
export type PlatformDeletionHoldReason =
    PlatformDeletionHold | (typeof PLATFORM_DELETION_UNKNOWNS)[number];

/**
 * Why a due deletion does not go on. Every run decides all but the last anew:
 * the installation's two from its mark (`SC-PRIV-021`), which stop a deletion
 * under way as well, and the others only before the deletion begins —
 * `tenant-id-invalid`, `no-subscriber`, `contract-runs-past-end`, a contract of
 * the tenant in force at its end or beginning after it (`SC-PRIV-026`), and
 * what the platform holds itself: `pilot`, `pilot-unknown` and `suspended`
 * (`SC-PRIV-030`), and `plan-change-due` and `account-unreadable`
 * (`SC-PRIV-033`). Only `commercial-record-lost` is the begun deletion's own:
 * its record keeps it halted until the operator acts.
 */
export const TENANT_DELETION_HALTS = [
    'installation-unmarked',
    'installation-differs',
    'tenant-id-invalid',
    'no-subscriber',
    'contract-runs-past-end',
    ...PLATFORM_DELETION_HOLDS,
    ...PLATFORM_DELETION_UNKNOWNS,
    'commercial-record-lost',
] as const;

/** Why a due deletion does not go on (`TENANT_DELETION_HALTS`). */
export type TenantDeletionHalt = (typeof TENANT_DELETION_HALTS)[number];

/**
 * What held a deletion past its day, as it was first found on that day or
 * after it (`SC-PRIV-029`): by a run, or by the operator's own deletion where
 * no run had found it yet.
 */
export interface TenantDeletionHeldPastDay {
    readonly from: Date;
    /** Never empty. */
    readonly by: readonly PlatformDeletionHold[];
}

/**
 * The kinds of reason an operator deletes a tenant for: abuse, an order from
 * an authority, the tenant's own request, another legal reason, or that the
 * deletion was due and only the platform held it — which is a reason from the
 * day on and not before (`operatorDeletionCategoryRefusal`).
 */
export const OPERATOR_DELETION_CATEGORIES = [
    'abuse',
    'authority-order',
    'tenant-request',
    'other-legal',
    'due',
] as const;

/** A kind of reason an operator deletes a tenant for. */
export type OperatorDeletionCategory = (typeof OPERATOR_DELETION_CATEGORIES)[number];

/**
 * The longest reason an operator writes for deleting a tenant, or for accepting
 * a loss: a sentence or two, not a file. Counted in characters of Unicode
 * (`operatorReasonRefusal`).
 */
export const OPERATOR_DELETION_REASON_MAX_LENGTH = 500;

/** The operator's own deletion of a tenant, as its record keeps it (`SC-PRIV-029`). */
export interface TenantDeletionByOperator {
    readonly category: OperatorDeletionCategory;
    /**
     * As the operator wrote it. The platform cannot tell whether it names a
     * person, so whoever asks for it asks to name none.
     */
    readonly reason: string;
    /** When the operator confirmed the deletion against the day its end announced. */
    readonly confirmedAt: Date;
}

/**
 * The loss of part of the subscriber's commercial record that the operator
 * accepted, so that the deletion goes on (`SC-PRIV-031`).
 */
export interface TenantDeletionLossAccepted {
    /** As the operator wrote it, under the same bound as the reason of a deletion. */
    readonly reason: string;
    /** The commercial record as it stood when they accepted it. */
    readonly counts: CommercialRecordCounts;
}

/** The operator's word after a halt, on which the deletion went on (`SC-PRIV-031`). */
export interface TenantDeletionResumption {
    readonly at: Date;
    /** The loss they accepted with it; null where the commercial record was whole again. */
    readonly lossAccepted: TenantDeletionLossAccepted | null;
}

/** A halt a deletion record keeps. */
export type TenantDeletionRecordHalt = Extract<TenantDeletionHalt, 'commercial-record-lost'>;

/** The step of a deletion a failure stopped it at. */
export type TenantDeletionStep = 'count' | 'erase' | 'guard' | 'close';

/**
 * The codes the platform keeps a failure under where it found the fault
 * itself: a store that did not answer in time, counts it could not read,
 * stores other than the deletion began with, a tenant identifier it may not
 * hand over, and an error that carried no code. Any other code is the one a
 * store of the application threw.
 */
export const TENANT_DELETION_PLATFORM_FAILURE_CODES = [
    'timeout',
    'invalid-counts',
    'stores-changed',
    'tenant-id-invalid',
    'unknown',
] as const;

/** A code the platform keeps a failure under for a fault it found itself. */
export type TenantDeletionPlatformFailureCode =
    (typeof TENANT_DELETION_PLATFORM_FAILURE_CODES)[number];

/** Whether `code` is one the platform keeps a failure under, rather than an application's. */
export function isTenantDeletionPlatformFailureCode(
    code: string,
): code is TenantDeletionPlatformFailureCode {
    return TENANT_DELETION_PLATFORM_FAILURE_CODES.some((known) => known === code);
}

/** The last failure a deletion met; the next run goes on from where it stopped. */
export interface TenantDeletionFailure {
    readonly step: TenantDeletionStep;
    /** The store it failed at, where it failed at one. */
    readonly store: string | null;
    /**
     * A code, never a message: the error's own `code`, or its name. An
     * application's message may carry anything, a person included, and the
     * record outlives the tenant.
     */
    readonly code: string;
    readonly at: Date;
}

/** One store's part in a deletion: what it counted and when, and when it confirmed. */
export interface TenantDeletionStore {
    readonly store: string;
    /** Its place in the order the stores are erased in, from 0. */
    readonly position: number;
    readonly countedAt: Date | null;
    /** What it counted, by category, the keys compared character by character. */
    readonly counts: readonly TenantCount[];
    readonly erasedAt: Date | null;
}

/** The deletion of one tenant, kept with its subscriber (`SC-PRIV-029`). It names no person. */
export interface TenantDeletionRecord {
    readonly id: string;
    readonly tenantId: string;
    readonly subscriberId: string;
    readonly subscriptionId: string;
    readonly subscriptionEndId: string;
    /** The installation's day the end named for the deletion. */
    readonly deletesOn: CalendarDay;
    /** When the export was first offered: when the end was recorded (`SC-PRIV-024`). */
    readonly exportOfferedFrom: Date;
    /**
     * Whether a suspension held at some moment between the end and the
     * beginning of the deletion, keeping the export from being taken then
     * (`SC-PRIV-024`).
     */
    readonly exportBlockedBySuspension: boolean;
    /**
     * What held the deletion past its day before it began, as a run first
     * found it on or after that day, or as the operator confirmed it where no
     * run had; null where nothing was found to.
     */
    readonly heldPastDay: TenantDeletionHeldPastDay | null;
    /** The operator's own deletion, before its day or held past it; null where a run began it. */
    readonly byOperator: TenantDeletionByOperator | null;
    /**
     * What the tenant was told to keep itself, as the deletion began, by
     * category, the keys compared character by character rather than by a
     * database's collation: the record keeps no order of the application's.
     */
    readonly keep: readonly TenantKeepLine[];
    /** The subscriber's commercial record before the first store erased. */
    readonly commercialBefore: CommercialRecordCounts | null;
    /**
     * The subscriber's commercial record as the deletion closed, or as it was
     * found short where a store took part of it along.
     */
    readonly commercialAfter: CommercialRecordCounts | null;
    readonly startedAt: Date;
    /** When the run that holds it took it on; null where none holds it. */
    readonly claimedAt: Date | null;
    /** How many times a run failed at it. */
    readonly attempts: number;
    readonly lastFailure: TenantDeletionFailure | null;
    /** Why it does not go on until somebody acts; null while it may. */
    readonly halt: TenantDeletionRecordHalt | null;
    /**
     * Each time the operator resumed it after a halt, the oldest first. None
     * replaces another: every loss accepted stays with the reason written for
     * it, for whoever has to show why part of the commercial record is gone.
     */
    readonly resumptions: readonly TenantDeletionResumption[];
    /** When every store had confirmed and the record was closed; null until then. */
    readonly closedAt: Date | null;
    /** The stores in the order they are erased in. */
    readonly stores: readonly TenantDeletionStore[];
}

/**
 * What the subscriber's commercial record is counted against while a deletion
 * goes on (`SC-PRIV-031`): the counts the operator accepted last, so that a
 * further loss halts it again, or those before the first store erased where
 * they accepted none. A resumption without a loss accepted changes neither.
 * Null where no store has been asked to erase yet.
 */
export function commercialBaselineOf(deletion: {
    readonly commercialBefore: CommercialRecordCounts | null;
    readonly resumptions: readonly Pick<TenantDeletionResumption, 'lossAccepted'>[];
}): CommercialRecordCounts | null {
    const accepted = deletion.resumptions.flatMap(({ lossAccepted }) => lossAccepted ?? []);
    return accepted[accepted.length - 1]?.counts ?? deletion.commercialBefore;
}

/** A deletion to begin: the id is the store's to assign. */
export type NewTenantDeletionRecord = Pick<
    TenantDeletionRecord,
    | 'tenantId'
    | 'subscriberId'
    | 'subscriptionId'
    | 'subscriptionEndId'
    | 'deletesOn'
    | 'exportOfferedFrom'
    | 'exportBlockedBySuspension'
    | 'keep'
    | 'startedAt'
> & {
    /** What held the deletion past its day; left out where nothing was found to. */
    readonly heldPastDay?: TenantDeletionHeldPastDay | null;
    /** The operator's own deletion; left out where a run begins it. */
    readonly byOperator?: TenantDeletionByOperator | null;
    readonly stores: readonly { readonly store: string; readonly position: number }[];
};
