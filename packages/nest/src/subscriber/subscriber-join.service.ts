import { createHash } from 'node:crypto';

import {
    ConflictException,
    HttpException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
    type OnModuleInit,
} from '@nestjs/common';
import {
    SUBSCRIBER_ERROR_CODES,
    canonicalJson,
    dayInZone,
    installationZoneOf,
    planSubscriberJoin,
    subscriberJoinDigestInput,
    subscriberJoinRefusal,
    subscriberSearchTermsOf,
    type AdminSubscriberJoinPreviewChanged,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberRecord,
    type SubscriberRepository,
    type SubscriberJoinPlan,
    type SubscriberJoinRecord,
    type SubscriberJoinRefusal,
    type SubscriberJoinRepository,
    type SubscriberJoinRequest,
    type SubscriberJoinState,
    type TransactionRunner,
    type CalendarDay,
    type SubscriberJoinMoves,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../billing/plan-catalog.module.js';
import { codedError } from '../errors/coded-error.js';
import {
    SUBSCRIBER_JOIN_REPOSITORY_TOKEN,
    SUBSCRIBER_JOIN_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIBER_REPOSITORY_TOKEN,
} from './subscriber.tokens.js';

/**
 * How many subscribers a search for one customer number reads: the number
 * itself, and the few a prefix-less search finds under other prefixes.
 */
const SUBSCRIBERS_ONE_NUMBER_MATCHES = 20;

/** What a join would do, decided under the locks it held, and the digest it is shown under. */
export interface SubscriberJoinDecision {
    state: SubscriberJoinState;
    plan: SubscriberJoinPlan;
    digest: string;
}

/** A join made: what was recorded, the installation's day it was made on, and what it was decided from. */
export interface SubscriberJoinOutcome extends SubscriberJoinDecision {
    join: SubscriberJoinRecord;
    joinedOn: CalendarDay;
}

/** One entry of the audit log a join made writes once it committed. */
export type SubscriberJoinAudit =
    | {
          entity: 'Subscriber';
          entityId: string;
          action: 'SUBSCRIBER_JOINED';
          changes: {
              fromSubscriberId: string;
              intoSubscriberId: string;
              reason: string;
              moved: SubscriberJoinMoves;
              keptWrittenOff: { invoiceId: string; number: string; reason: string }[];
          };
      }
    | {
          entity: 'SubscriptionInvoice';
          entityId: string;
          action: 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK';
          changes: {
              number: string;
              amount: number;
              currency: string;
              day: CalendarDay;
              occasion: 'JOINED';
              joinId: string;
          };
      };

/** The answer a refusal is given on the wire: what the operator gave is wrong, or what the subscribers are. */
const REFUSED_AS_INVALID: ReadonlySet<string> = new Set([
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_REASON_REQUIRED,
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_TAKEOVER_IS_A_TRANSFER,
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_SAME_SUBSCRIBER,
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_REASON_INVALID,
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE,
    SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE,
]);

/**
 * Joins a returning customer's new subscriber into the subscriber it had
 * (`SC-ADM-027`): `from` is the one with the live tenant, `into` the earlier
 * one. Both rows are locked for the whole decision, so what is shown, checked
 * and written is one state, and a write that reads either subscriber waits.
 * Runs across tenants: the two subscribers' rows belong to two tenants, and a
 * row a policy hid would be left behind — which the repository refuses.
 */
@Injectable()
export class SubscriberJoinService implements OnModuleInit {
    private readonly logger = new Logger(SubscriberJoinService.name);

    constructor(
        @Inject(SUBSCRIBER_JOIN_REPOSITORY_TOKEN)
        private readonly joins: SubscriberJoinRepository,
        @Inject(SUBSCRIBER_JOIN_TRANSACTION_RUNNER_TOKEN)
        private readonly runner: TransactionRunner,
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly subscribers: SubscriberRepository,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // The installation's zone, for the day a write-off is taken back on;
        // optional where a test builds the service without it, which then
        // counts the platform's default zone.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
    ) {}

    /**
     * Refuses to start beside a database that would let a join leave rows
     * behind: a write that read a subscriber before its join and wrote after
     * it would land at a record nobody looks at, and nothing would say so.
     */
    async onModuleInit(): Promise<void> {
        const problem = await this.joins.protectionProblem();
        if (problem) throw new Error(`Joining subscribers cannot start:\n- ${problem}`);
    }

    /**
     * What joining `fromSubscriberId` into `intoSubscriberId` would do, refused
     * where the two subscribers cannot be joined. Writes nothing.
     */
    preview(fromSubscriberId: string, intoSubscriberId: string): Promise<SubscriberJoinDecision> {
        return readAcrossTenants(this.rlsBypass, () =>
            this.runner.run(async (tx) => {
                const state = await this.held(fromSubscriberId, intoSubscriberId, tx);
                refuse(subscriberJoinRefusal(state));
                return decisionOf(state);
            }),
        );
    }

    /**
     * Joins the two, refused where they cannot be joined or where what the join
     * would do is not what the preview `request.previewDigest` names showed —
     * with the preview as it stands now, as `present` shows it, where it is
     * given, under `preview` beside the code. `joinedBy` is who joins them, as
     * an actor tag the audit log would write.
     */
    join(
        fromSubscriberId: string,
        intoSubscriberId: string,
        request: SubscriberJoinRequest,
        joinedBy: string,
        present?: (decision: SubscriberJoinDecision) => Promise<unknown>,
    ): Promise<SubscriberJoinOutcome> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const outcome = await this.triedOnceMore(() =>
                this.joined(fromSubscriberId, intoSubscriberId, request, joinedBy),
            );
            if ('join' in outcome) return outcome;
            // The transaction that decided it is over: `present` reads the
            // subscribers as the operator is shown them, on connections of its
            // own, and would wait for or be refused beside the locks it held.
            const refusal = codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_PREVIEW_CHANGED);
            if (!present) throw new ConflictException(refusal);
            const changed: AdminSubscriberJoinPreviewChanged<unknown> = {
                ...refusal,
                preview: await present(outcome),
            };
            throw new ConflictException(changed);
        });
    }

    /**
     * `attempt`, tried once more where the database aborted it rather than the
     * platform refusing it. A join holds both subscribers' rows and then
     * changes rows in every table that names one, while a write — a refund
     * holding credits, an invoice run holding an invoice — may hold one of
     * those rows and then wait for the subscriber's: the database ends that by
     * aborting one side, and the side aborted has written nothing. Tried again,
     * the join reads everything anew, its preview included. A refusal is the
     * platform's own answer, and a second failure is thrown as it came.
     */
    private async triedOnceMore<T>(attempt: () => Promise<T>): Promise<T> {
        try {
            return await attempt();
        } catch (error) {
            if (error instanceof HttpException) throw error;
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Joining subscribers was aborted (${reason}); tried once more.`);
            return attempt();
        }
    }

    /**
     * The join made, or — nothing written — what a join would do now, where
     * that is not what the preview `request.previewDigest` names showed. That
     * is asked before what the operator keeps written off is judged: the
     * choice was made on the preview shown, and one of an invoice paid since is
     * answered with the preview as it stands rather than refused as unknown.
     */
    private joined(
        fromSubscriberId: string,
        intoSubscriberId: string,
        request: SubscriberJoinRequest,
        joinedBy: string,
    ): Promise<SubscriberJoinOutcome | SubscriberJoinDecision> {
        return this.runner.run(async (tx) => {
            const state = await this.held(fromSubscriberId, intoSubscriberId, tx);
            const { keepWrittenOff, ...declared } = request;
            refuse(subscriberJoinRefusal(state, declared));
            const standing = decisionOf(state);
            if (request.previewDigest !== undefined && request.previewDigest !== standing.digest) {
                return standing;
            }
            refuse(subscriberJoinRefusal(state, request));
            // Judged by the refusal: a list of keepings, each naming an invoice once.
            const plan = planSubscriberJoin(state, keepWrittenOff ?? []);
            const joinedAt = new Date();
            const joinedOn = dayInZone(joinedAt, installationZoneOf(this.settings));
            const join = await this.joins.join(
                {
                    plan,
                    reason: request.reason.trim(),
                    joinedBy,
                    joinedAt,
                    joinedOn,
                    digest: standing.digest,
                },
                tx,
            );
            return { ...standing, plan, join, joinedOn };
        });
    }

    /**
     * The subscriber the customer number names, whether or not its tenant
     * lives, or `null` where none does: what a support call starts with, and
     * what the command line names both subscribers by.
     */
    subscriberNumbered(customerNumber: string): Promise<SubscriberRecord | null> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const page = await this.subscribers.search({
                terms: subscriberSearchTermsOf(customerNumber),
                withoutLiveTenant: false,
                limit: SUBSCRIBERS_ONE_NUMBER_MATCHES,
            });
            return page.subscribers.find((each) => each.customerNumber === customerNumber) ?? null;
        });
    }

    /** Every join that names one of these subscribers, either way. */
    joinsOf(subscriberIds: readonly string[]): Promise<SubscriberJoinRecord[]> {
        return readAcrossTenants(this.rlsBypass, () => this.joins.listFor(subscriberIds));
    }

    private async held(
        fromSubscriberId: string,
        intoSubscriberId: string,
        tx: Parameters<SubscriberJoinRepository['hold']>[2],
    ): Promise<SubscriberJoinState> {
        const state = await this.joins.hold(fromSubscriberId, intoSubscriberId, tx);
        if (state) return state;
        throw new NotFoundException(
            codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_NOT_FOUND, {
                subscriberId: `${fromSubscriberId}, ${intoSubscriberId}`,
            }),
        );
    }
}

/**
 * What a join of `state` would do that keeps nothing written off, and the
 * digest of the state. The digest holds the join to what the operator was
 * shown and takes in nothing of what they keep, which they choose after
 * seeing it.
 */
function decisionOf(state: SubscriberJoinState): SubscriberJoinDecision {
    const digest = createHash('sha256')
        .update(canonicalJson(subscriberJoinDigestInput(state)))
        .digest('hex');
    return { state, plan: planSubscriberJoin(state), digest };
}

/**
 * What the audit log records of a join made, to be written once it committed,
 * wherever it was asked for: the join, with each invoice it kept written off
 * by its number and the operator's reason, which only the operator reads; and
 * each invoice it took a write-off back of, with the amount and the day of the
 * entry that took it back (`SC-ADM-065`, `SC-PRIC-125`).
 */
export function subscriberJoinAuditsOf(outcome: SubscriberJoinOutcome): SubscriberJoinAudit[] {
    const { join, plan, state, joinedOn } = outcome;
    const keptFor = new Map(
        plan.keptWrittenOff.map(({ invoiceId, reason }) => [invoiceId, reason]),
    );
    const takenBack = new Map(plan.takenBack.map(({ invoiceId, amount }) => [invoiceId, amount]));
    return [
        {
            entity: 'Subscriber',
            entityId: join.intoSubscriberId,
            action: 'SUBSCRIBER_JOINED',
            changes: {
                fromSubscriberId: join.fromSubscriberId,
                intoSubscriberId: join.intoSubscriberId,
                reason: join.reason,
                moved: join.moved,
                keptWrittenOff: state.writtenOff.flatMap(({ invoiceId, number }) => {
                    const reason = keptFor.get(invoiceId);
                    return reason === undefined ? [] : [{ invoiceId, number, reason }];
                }),
            },
        },
        ...state.writtenOff.flatMap(({ invoiceId, number, currency }): SubscriberJoinAudit[] => {
            const amount = takenBack.get(invoiceId);
            if (amount === undefined) return [];
            return [
                {
                    entity: 'SubscriptionInvoice',
                    entityId: invoiceId,
                    action: 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK',
                    changes: {
                        number,
                        amount,
                        currency,
                        day: joinedOn,
                        occasion: 'JOINED',
                        joinId: join.id,
                    },
                },
            ];
        }),
    ];
}

/** Throws the refusal as the answer it is on the wire; nothing where there is none. */
function refuse(refusal: SubscriberJoinRefusal | null): void {
    if (!refusal) return;
    const body = codedError(refusal.code, refusal.params);
    const refused: HttpException = REFUSED_AS_INVALID.has(refusal.code)
        ? new UnprocessableEntityException(body)
        : new ConflictException(body);
    throw refused;
}
