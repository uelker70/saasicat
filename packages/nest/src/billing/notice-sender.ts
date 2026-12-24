// Telling a subscriber one notice, once: claim it, have the application send
// it, and record to whom (`SC-SUB-023`). Shared by every kind of notice, so a
// notice is once however many instances run, whatever it is about.

import { Logger } from '@nestjs/common';
import type {
    SubscriptionNotice,
    SubscriptionNoticeDelivery,
    SubscriptionNoticeKind,
    SubscriptionNoticeRecord,
    SubscriptionNoticeRepository,
} from '@saasicat/core';

import { TimeoutError, withTimeout } from '../core/with-timeout.js';

/**
 * How long a run's claim on a notice holds. Longer than an attempt may take,
 * so a second instance does not take a notice on while the first still waits
 * for the application to answer.
 */
export const NOTICE_CLAIM_LEASE_MS = 15 * 60_000;

/** How long the application may take to send one notice before the attempt counts as failed. */
export const NOTICE_DELIVERY_TIMEOUT_MS = 60_000;

/** How often a notice the application keeps telling nobody of is said in the log. */
const NOBODY_WARNING_INTERVAL_MS = 24 * 60 * 60_000;

/**
 * The refusal of a start without the application's notice port, naming
 * `option` as the application writes it. Required wherever tenants are
 * served: a tenant whose subscription ended is reminded before its data is
 * deleted, and once nobody signs in any more a notice is the only way its
 * administrators learn the day.
 */
export function noticesNotWired(option: string): string {
    return (
        `${option} is missing: wherever tenants are served, the application sends the notices ` +
        "the platform decides are due through a SubscriptionNoticePort, and a tenant's " +
        'administrators learn the day its data is deleted from them once nobody signs in any ' +
        'more (SC-CANC-038).'
    );
}

/** The refusal of a start with nowhere to record a notice, naming `option` as the application writes it. */
export function noticeRecordNotWired(option: string): string {
    return (
        `${option} is missing: every notice is recorded before it is sent and confirmed after, so ` +
        'it goes out once however many instances run, and the record shows when it went out, to ' +
        'whom and how (SC-SUB-023).'
    );
}

/** A notice option tenant billing no longer reads, and the one it reads in its place. */
interface MovedNoticeOption {
    /** Where it was given, below tenant billing's options. */
    readonly was: readonly string[];
    /** Where it is read, below the same options. */
    readonly now: string;
    /** What the option read in its place is, as the refusal says it. */
    readonly what: string;
}

const MOVED_NOTICE_OPTIONS: readonly MovedNoticeOption[] = [
    {
        was: ['versionNotices', 'port'],
        now: 'notices.port',
        what: 'the one port every notice goes through',
    },
    {
        was: ['versionNotices', 'notices'],
        now: 'notices.record',
        what: 'the one record every notice is kept in',
    },
    {
        was: ['chargeJournal', 'invoices', 'notices'],
        now: 'notices.record',
        what: 'the one record every notice is kept in, those of a collection included,',
    },
];

/** The member `key` of `value`, where `value` is an object that has it as its own; otherwise undefined. */
function memberOf(value: unknown, key: string): unknown {
    if (typeof value !== 'object' || value === null) return undefined;
    return Object.getOwnPropertyDescriptor(value, key)?.value;
}

/**
 * The refusals of the notice options tenant billing's `options` still give
 * where they no longer are read, one sentence each, naming the option and the
 * one read in its place as `written` writes an option's path; empty where
 * there is none. Refused rather than ignored: from code the compiler did not
 * check, an ignored port or record leaves notices going somewhere other than
 * where the application named them. A value counts, not a key: a spread that
 * sets one to `undefined` named nothing.
 */
export function movedNoticeOptionsIn(options: object, written: (path: string) => string): string[] {
    return MOVED_NOTICE_OPTIONS.filter(
        (moved) => moved.was.reduce<unknown>(memberOf, options) !== undefined,
    ).map((moved) => refusalOf(moved, written));
}

/** The refusal of every notice option tenant billing no longer reads, for the page that lists them. */
export function everyMovedNoticeOption(written: (path: string) => string): string[] {
    return MOVED_NOTICE_OPTIONS.map((moved) => refusalOf(moved, written));
}

function refusalOf(moved: MovedNoticeOption, written: (path: string) => string): string {
    return (
        `${written(moved.was.join('.'))} is not read any more: ${moved.what} is ` +
        `${written(moved.now)}. Move it there.`
    );
}

/**
 * What an attempt came to: told; failed, for the next run to try again;
 * `untold` where the application named nobody and the notice waits for
 * somebody to tell (`retriesNobody`); null where another run holds it or it
 * went out meanwhile.
 */
export type NoticeOutcome = 'told' | 'failed' | 'untold' | null;

/** What a notice is, as the record of it is keyed. */
export interface KeyedNotice {
    readonly kind: SubscriptionNoticeKind;
    readonly tenantId: string;
    readonly subscriptionId: string;
}

/** Sends a notice and says to whom: the application's port, or one the platform builds on another. */
export interface NoticeDeliveryPort<N extends KeyedNotice> {
    deliver(notice: N): Promise<SubscriptionNoticeDelivery>;
}

export interface NoticeSenderOptions<N extends KeyedNotice = SubscriptionNotice> {
    /**
     * Whether a notice the application tells nobody of is tried again, rather
     * than recorded as sent to no one. A retirement's notice is: the date it
     * names counts from its reaching somebody (`SC-SUB-038`).
     */
    readonly retriesNobody?: boolean;
    /**
     * Whether a run sends a notice that failed again, as it does unless this
     * is `false`. Only what the log says of a failure depends on it: a notice
     * nothing sends again must not be left to a run that never comes.
     */
    readonly sentAgainByARun?: boolean;
    /**
     * Why nobody was told of `notice`, as the log says it, for a sender that
     * decides so itself. Without it the log says the application told nobody.
     */
    readonly whyNobody?: (notice: N) => string;
}

export class NoticeSender<N extends KeyedNotice = SubscriptionNotice> {
    private readonly logger = new Logger(NoticeSender.name);
    private readonly retriesNobody: boolean;
    private readonly sentAgainByARun: boolean;
    private readonly whyNobody: ((notice: N) => string) | null;
    /** What becomes of a notice that failed, as the log says it. */
    private readonly followUp: string;
    /** When each notice told nobody was last said in the log, so it is said once a day. */
    private readonly nobodyWarnedAt = new Map<string, number>();

    constructor(
        private readonly notices: SubscriptionNoticeRepository,
        private readonly port: NoticeDeliveryPort<N>,
        options: NoticeSenderOptions<N> = {},
    ) {
        this.retriesNobody = options.retriesNobody ?? false;
        this.sentAgainByARun = options.sentAgainByARun ?? true;
        this.whyNobody = options.whyNobody ?? null;
        this.followUp = this.sentAgainByARun
            ? 'the next run tries again'
            : 'nothing sends it again by itself';
    }

    /**
     * Claims the notice about `subject`, has the application send it, and
     * records to whom. Null where another run holds it or it went out meanwhile.
     *
     * Where `stillToSend` is given it is asked once the claim is taken and
     * before the application is: answering false lets the claim go and sends
     * nothing, answering null, and a check that throws lets it go as a failure.
     */
    async tell(
        notice: N,
        subject: string,
        deliveryTimeoutMs: number,
        stillToSend?: (claimed: SubscriptionNoticeRecord) => Promise<boolean>,
    ): Promise<NoticeOutcome> {
        // Stamped with the moment it is taken, not with the start of the run: a
        // run that takes longer than the lease would otherwise take claims that
        // every other instance already reads as abandoned.
        const takenAt = new Date();
        const what = `${notice.kind} ${subject} to subscription ${notice.subscriptionId}`;
        let claimed: Awaited<ReturnType<SubscriptionNoticeRepository['claim']>>;
        try {
            claimed = await this.notices.claim(
                {
                    tenantId: notice.tenantId,
                    subscriptionId: notice.subscriptionId,
                    kind: notice.kind,
                    subject,
                },
                notice,
                takenAt,
                new Date(takenAt.getTime() - NOTICE_CLAIM_LEASE_MS),
            );
        } catch (error) {
            // Nothing was taken on, so nothing is held: the next run finds the
            // notice as it was, and this one goes on to the next subscriber.
            this.logger.error(
                `The notice ${what} could not be taken on; ${this.followUp}.`,
                error instanceof Error ? error.stack : String(error),
            );
            return 'failed';
        }
        if (!claimed) return null;
        const claimedAt = claimed.claimedAt ?? takenAt;
        if (stillToSend) {
            let toSend: boolean;
            try {
                toSend = await stillToSend(claimed);
            } catch (error) {
                this.logger.error(
                    `Whether the notice ${what} is still to be sent could not be read; ` +
                        `${this.followUp}.`,
                    error instanceof Error ? error.stack : String(error),
                );
                await this.letGo(claimed.id, claimedAt);
                return 'failed';
            }
            if (!toSend) {
                await this.letGo(claimed.id, claimedAt);
                return null;
            }
        }

        // A port that throws before it returns a promise fails like one that
        // rejects, rather than escaping the run with its claim still held.
        const sending = new Promise<SubscriptionNoticeDelivery>((resolve) =>
            resolve(this.port.deliver(notice)),
        );
        let delivery: SubscriptionNoticeDelivery;
        try {
            delivery = await withTimeout(() => sending, deliveryTimeoutMs);
        } catch (error) {
            if (error instanceof TimeoutError) {
                this.settleLate(sending, claimed.id, claimedAt, deliveryTimeoutMs);
            } else {
                this.logger.error(
                    `The notice ${what} was not sent; ${this.followUp}.`,
                    error instanceof Error ? error.stack : String(error),
                );
                await this.letGo(claimed.id, claimedAt);
            }
            return 'failed';
        }
        if (delivery.recipients.length === 0) {
            if (this.retriesNobody) {
                this.warnOfNobody(claimed.id, what);
                await this.letGo(claimed.id, claimedAt);
                return 'untold';
            }
            const why =
                this.whyNobody?.(notice) ?? `The application told nobody of the notice ${what}`;
            this.logger.warn(`${why}; it is recorded as sent to no one and is not tried again.`);
        }
        await this.recordSent(claimed.id, claimedAt, delivery);
        return 'told';
    }

    /** Says once a day that a notice still reaches nobody, rather than on every run. */
    private warnOfNobody(id: string, what: string): void {
        const now = Date.now();
        const last = this.nobodyWarnedAt.get(id);
        if (last !== undefined && now - last < NOBODY_WARNING_INTERVAL_MS) return;
        this.nobodyWarnedAt.set(id, now);
        this.logger.warn(
            `The application told nobody of the notice ${what}; it is tried again until ` +
                'somebody is told.',
        );
    }

    /**
     * An application that has not answered in time may still send the notice,
     * so its claim is not let go: no other run takes it on while the answer is
     * awaited. A late success is recorded as sent, and a late failure lets the
     * claim go for the next run — as does a late answer naming nobody, where
     * nobody is not told (`retriesNobody`). An answer that takes longer than
     * the lease comes after another run may have sent the notice again.
     */
    private settleLate(
        sending: Promise<SubscriptionNoticeDelivery>,
        id: string,
        claimedAt: Date,
        deliveryTimeoutMs: number,
    ): void {
        this.logger.warn(
            `The application did not answer within ${deliveryTimeoutMs} ms for the notice ` +
                `${id}; it stays held while the answer is awaited.`,
        );
        void sending.then(
            async (delivery) => {
                if (this.retriesNobody && delivery.recipients.length === 0) {
                    this.warnOfNobody(id, id);
                    await this.letGo(id, claimedAt);
                    return;
                }
                await this.recordSent(id, claimedAt, delivery);
            },
            async (error: unknown) => {
                this.logger.error(
                    `The notice ${id} was not sent; ${this.followUp}.`,
                    error instanceof Error ? error.stack : String(error),
                );
                await this.letGo(id, claimedAt);
            },
        );
    }

    /**
     * Lets a claim go for the next run. A claim that cannot be let go is not
     * lost — it goes stale and is taken on then — so the failure is logged, not
     * thrown into a run that has other subscribers to tell.
     */
    private async letGo(id: string, claimedAt: Date): Promise<void> {
        try {
            await this.notices.release(id, claimedAt);
        } catch (error) {
            this.logger.error(
                `The notice ${id} could not be let go; ` +
                    `${this.sentAgainByARun ? 'it is tried again once its claim goes stale' : this.followUp}.`,
                error instanceof Error ? error.stack : String(error),
            );
        }
    }

    /**
     * Records a notice the application has sent. It went out whatever happens
     * here, so a failure to record it is not released for another attempt: it
     * is logged, and the run goes on to the next subscriber rather than
     * stopping theirs over one row.
     */
    private async recordSent(
        id: string,
        claimedAt: Date,
        delivery: SubscriptionNoticeDelivery,
    ): Promise<void> {
        try {
            if (!(await this.notices.confirm(id, claimedAt, delivery, new Date()))) {
                this.logger.warn(
                    `The notice ${id} was sent, but its claim had gone stale and another run ` +
                        'took it on; the subscriber may hear of it twice.',
                );
            }
        } catch (error) {
            this.logger.error(
                `The notice ${id} was sent, but recording it failed; ` +
                    (this.sentAgainByARun
                        ? 'once its claim goes stale the subscriber may hear of it again.'
                        : 'its record says it was not.'),
                error instanceof Error ? error.stack : String(error),
            );
        }
    }
}
