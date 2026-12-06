import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    dayInZone,
    deletionHeldByTheMark,
    installationZoneOf,
    type GatewayCustomerToForget,
    type PaymentGateway,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberRepository,
    type SubscriberShrinkAbandonedBecause,
    type SubscriberShrinkRecord,
    type SubscriberShrinkRepository,
    type SubscriberShrinkVerdict,
    type SubscriptionNoticeRepository,
    type TenantDeletionMarkHalt,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService, platformJobActor } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { TimeoutError, withTimeout } from '../../core/with-timeout.js';
import { PaymentGatewayRegistry } from '../../payments/payment-gateway-registry.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import {
    SUBSCRIBER_SHRINK_REPOSITORY_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    TENANT_DELETION_SUBSCRIBERS_TOKEN,
    TENANT_DELETION_TRANSACTION_RUNNER_TOKEN,
} from '../tenant-billing.tokens.js';
import { DeletionLogThrottle } from './deletion-log-throttle.js';
import { failureCodeOf } from './failure-code.js';
import { InstallationMarkService } from './installation-mark.service.js';
import { SubscriberClaimsReadingService } from './subscriber-claims-reading.service.js';
import { whyTheMarkHolds } from './why-the-mark-holds.js';

/**
 * How long a run holds a reduction before another may take it on: longer than
 * the gateway calls of one subscriber take, so a run still at work is not
 * joined by a second, and short enough that one that died is followed up
 * within the hour.
 */
export const SHRINK_CLAIM_LEASE_MS = 15 * 60_000;

/** How long a gateway is waited for when it is asked to forget one customer. */
export const SHRINK_GATEWAY_TIMEOUT_MS = 60_000;

/** How many subscribers a run reads at a time. */
const SUBSCRIBERS_PER_PAGE = 100;

/** What the audit log names a reduction under. */
const AUDITED_ENTITY = 'SubscriberShrink';

/** What a line about held reductions ends with, so that its reader knows why it does not repeat. */
const SAID_AGAIN = 'This is said again when it changes, and otherwise once a day.';

/** What a run made of the subscribers it found. */
export interface SubscriberShrinkRun {
    /** Reduced to what their documents need. */
    shrunk: number;
    /** Kept as they are: a claim is left, or a gateway account is no longer configured. */
    held: number;
    /** Not touched, or stopped: the installation's mark holds every reduction. */
    halted: number;
    /** To go on with at the next run: a gateway or a store failed. */
    failed: number;
    /** Closed without reducing: a tenant was linked or a claim arose meanwhile. */
    abandoned: number;
}

/** What became of one subscriber in a run; `null` where the run had nothing to do for it. */
type Outcome = keyof SubscriberShrinkRun | null;

/**
 * Thrown inside the closing transaction where a tenant was linked between the
 * verdict and the subscriber's lock: the recipients forgotten in it must not
 * stay forgotten, and only a transaction that fails takes them back.
 */
class LinkedSinceTheVerdict extends Error {}

/** Every subscriber a store lists, read a page at a time. */
async function everyPage(
    list: (page: { limit: number; after?: string }) => Promise<string[]>,
): Promise<string[]> {
    const found: string[] = [];
    for (;;) {
        const page = await list({ limit: SUBSCRIBERS_PER_PAGE, after: found.at(-1) });
        found.push(...page);
        if (page.length < SUBSCRIBERS_PER_PAGE) return found;
    }
}

/** Why a reduction under way is not carried on, read off the subscriber's verdict now. */
function overtakenBy(
    verdict: SubscriberShrinkVerdict['kind'] | undefined,
): SubscriberShrinkAbandonedBecause | null {
    if (verdict === 'live') return 'tenant-linked';
    if (verdict === 'held') return 'claim-arose';
    return null;
}

/**
 * Reduces every subscriber with whom nothing is left to what its documents
 * need: its customers at the gateways first, then its contact data, its
 * payment methods and the recipients of the notices it was sent.
 *
 * At the gateway first, and nothing in a transaction while a gateway is
 * asked: a reduction begins with the customers to forget written down, each
 * is marked once the gateway confirmed it gone, and only then the platform's
 * own side is forgotten — so a run that stops halfway leaves a customer at
 * the gateway that the next run still knows of, never one nobody remembers.
 */
@Injectable()
export class SubscriberShrinkService {
    private readonly logger = new Logger('SaaSiCat.SubscriberShrink');
    private readonly heldSaid = new DeletionLogThrottle();

    constructor(
        @Inject(SUBSCRIBER_SHRINK_REPOSITORY_TOKEN)
        private readonly shrinks: SubscriberShrinkRepository,
        @Inject(SubscriberClaimsReadingService)
        private readonly claims: SubscriberClaimsReadingService,
        @Inject(TENANT_DELETION_SUBSCRIBERS_TOKEN)
        private readonly subscribers: Pick<SubscriberRepository, 'listTenantLinks'>,
        @Inject(TENANT_DELETION_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: Pick<SubscriptionNoticeRepository, 'forgetRecipients'>,
        @Inject(InstallationMarkService) private readonly marks: InstallationMarkService,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Absent where the installation takes no payment methods: a subscriber
        // has no customer at a gateway then, and none is asked.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: Pick<PaymentGatewayRegistry, 'account'> | null = null,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
    ) {}

    /**
     * Reduces every subscriber due at `now`, one at a time, and goes on with
     * every reduction that began and has not closed. A subscriber one run
     * cannot finish is left as it stands, and the next run finds it again.
     */
    async shrinkDue(now: Date): Promise<SubscriberShrinkRun> {
        const run: SubscriberShrinkRun = { shrunk: 0, held: 0, halted: 0, failed: 0, abandoned: 0 };
        return readAcrossTenants(this.rlsBypass, async () => {
            const waiting = await this.waiting();
            if (waiting.length === 0) return run;
            const mark = deletionHeldByTheMark(await this.marks.verdict());
            if (mark) {
                this.sayHeldByTheMark(mark, waiting.length, now);
                return { ...run, halted: waiting.length };
            }
            for (const subscriberId of waiting) {
                const outcome = await this.shrinkOne(subscriberId, now);
                if (outcome) run[outcome] += 1;
            }
            return run;
        });
    }

    /**
     * Every subscriber the run has something to do for: those whose reduction
     * is under way first, then the candidates. The two are asked apart,
     * because a subscriber a tenant was linked to since its reduction began is
     * no candidate any more, and its reduction still has to be closed.
     */
    private async waiting(): Promise<string[]> {
        const underWay = await everyPage((page) => this.shrinks.listUnderWay(page));
        const candidates = await everyPage((page) => this.shrinks.listCandidates(page));
        return [...new Set([...underWay, ...candidates])];
    }

    /** Says once a day, and when it changes, that the mark holds every reduction. */
    private sayHeldByTheMark(mark: TenantDeletionMarkHalt, held: number, now: Date): void {
        const today = dayInZone(now, installationZoneOf(this.settings));
        const said = `${JSON.stringify(mark)} ${held}`;
        if (!this.heldSaid.shouldSay('installation-mark', said, today)) return;
        this.logger.warn(
            `${held} subscriber(s) wait for their contact data and payment methods to be ` +
                `forgotten, none reduced: ${whyTheMarkHolds(mark)} ${SAID_AGAIN}`,
        );
    }

    /**
     * One subscriber: what a failure of any step leaves is the next run's to go
     * on with. The verdict is read before a gateway is asked, for a reduction
     * under way as for one to begin: a reduction a tenant or a claim overtook
     * between two runs deletes no further customer.
     */
    private async shrinkOne(subscriberId: string, now: Date): Promise<Outcome> {
        try {
            const verdict = (await this.claims.read(subscriberId, now))?.verdict.kind;
            const underWay = await this.shrinks.findOpen(subscriberId);
            if (underWay) return await this.carryOn(underWay, overtakenBy(verdict));
            if (verdict === 'held') return 'held';
            if (verdict !== 'due') return null;
            const begun = await this.begin(subscriberId, now);
            return begun ? await this.carryOn(begun, null) : null;
        } catch (error) {
            this.logger.error(
                `The reduction of subscriber ${subscriberId} could not go on ` +
                    `(${failureCodeOf(error)}); the next run goes on with it.`,
                error instanceof Error ? error.stack : undefined,
            );
            return 'failed';
        }
    }

    /**
     * Begins the reduction of a subscriber that is due, with its gateway
     * customers read in the transaction that writes them down. `null` where
     * the store begins none: a tenant is linked by now, or another run began
     * it.
     */
    private async begin(subscriberId: string, now: Date): Promise<SubscriberShrinkRecord | null> {
        const begun = await this.transactions.run(async (tx) =>
            this.shrinks.begin(
                subscriberId,
                await this.shrinks.gatewayCustomersOf(subscriberId, tx),
                now,
                tx,
            ),
        );
        return typeof begun === 'string' ? null : begun;
    }

    /**
     * Takes an open reduction on and, unless something overtook it, forgets
     * what is left at the gateways and closes it.
     *
     * The claim is taken at the moment the subscriber's turn comes, not at the
     * moment the run began: a run works through its subscribers one after the
     * other, and a claim dated to its beginning would have run out before the
     * gateway of a late one is asked.
     */
    private async carryOn(
        open: SubscriberShrinkRecord,
        overtaken: SubscriberShrinkAbandonedBecause | null,
    ): Promise<Outcome> {
        const takenAt = new Date();
        const claimed = await this.shrinks.claim(
            open.id,
            takenAt,
            new Date(takenAt.getTime() - SHRINK_CLAIM_LEASE_MS),
        );
        // Another run holds it, or closed it since it was read.
        if (!claimed) return null;
        if (overtaken) return this.abandon(claimed, overtaken);
        const stopped = await this.forgetAtTheGateways(claimed, claimed.claimedAt ?? takenAt);
        if (stopped) return stopped;
        return this.close(claimed);
    }

    /**
     * Asks each gateway to forget its customer, one after the other, and marks
     * each confirmed gone. Returns why it stopped before the last, or `null`
     * once none is left.
     */
    private async forgetAtTheGateways(
        claimed: SubscriberShrinkRecord,
        heldSince: Date,
    ): Promise<Outcome> {
        const letGo = () => this.shrinks.release(claimed.id, heldSince);
        for (const customer of claimed.customers) {
            if (customer.forgottenAt !== null) continue;
            // Asked again before every call: a database copied since the run
            // began must not delete a customer at the gateway of the original.
            if (deletionHeldByTheMark(await this.marks.verdict())) {
                await letGo();
                return 'halted';
            }
            const account = this.gateways?.account(customer.gatewayAccount) ?? null;
            if (!account) {
                await this.shrinks.recordFailure(claimed.id, {
                    code: 'gateway-account-unconfigured',
                    at: new Date(),
                });
                await letGo();
                return 'held';
            }
            const failure = await this.forgetOne(claimed, customer, account.gateway);
            if (failure) {
                await this.shrinks.recordFailure(claimed.id, {
                    code: failure.code,
                    at: new Date(),
                });
                // An unanswered call may still arrive: the claim stays until
                // its lease runs out, so no other run asks beside it.
                if (!failure.unanswered) await letGo();
                return 'failed';
            }
        }
        return null;
    }

    /** One customer at one gateway; the failure as a code where it was not confirmed gone. */
    private async forgetOne(
        claimed: SubscriberShrinkRecord,
        customer: GatewayCustomerToForget,
        gateway: Pick<PaymentGateway, 'forgetCustomer'>,
    ): Promise<{ code: string; unanswered: boolean } | null> {
        try {
            await withTimeout(
                () =>
                    gateway.forgetCustomer({
                        customerRef: customer.customerRef,
                        paymentMethodRefs: customer.paymentMethodRefs,
                    }),
                SHRINK_GATEWAY_TIMEOUT_MS,
            );
        } catch (error) {
            const unanswered = error instanceof TimeoutError;
            this.logger.error(
                `The gateway account '${customer.gatewayAccount}' did not forget a customer of ` +
                    `subscriber ${claimed.subscriberId} (${unanswered ? 'timeout' : failureCodeOf(error)}).`,
            );
            return { code: unanswered ? 'timeout' : failureCodeOf(error), unanswered };
        }
        await this.shrinks.markCustomerForgotten(
            claimed.id,
            customer.gatewayAccount,
            customer.customerRef,
            new Date(),
        );
        return null;
    }

    /**
     * Closes a reduction whose gateway customers are all gone, in one
     * transaction that decides anew whether the subscriber is still to be
     * reduced: a tenant linked or a claim arisen since it began abandons it,
     * and the contact stays.
     */
    private async close(claimed: SubscriberShrinkRecord): Promise<Outcome> {
        const subscriberId = claimed.subscriberId;
        // Read before the transaction: the tenants it was linked to do not
        // change, and one linked since is seen by the verdict inside.
        const formerTenants = (await this.subscribers.listTenantLinks(subscriberId))
            .filter((link) => link.unlinkedAt !== null)
            .map((link) => link.tenantId);
        try {
            const closed = await this.transactions.run(async (tx) => {
                const at = new Date();
                const abandon = (because: SubscriberShrinkAbandonedBecause) =>
                    this.shrinks.close(claimed.id, { outcome: 'abandoned', because }, at, tx);
                const reading = await this.claims.read(subscriberId, at, tx);
                if (reading?.verdict.kind === 'live') return abandon('tenant-linked');
                if (reading?.verdict.kind === 'held') return abandon('claim-arose');
                let notices = 0;
                for (const tenantId of new Set(formerTenants)) {
                    notices += await this.notices.forgetRecipients(tenantId, at, tx);
                }
                const shrunk = await this.shrinks.close(
                    claimed.id,
                    { outcome: 'shrunk', notices },
                    at,
                    tx,
                );
                if (shrunk === 'tenant-linked') throw new LinkedSinceTheVerdict();
                return shrunk;
            });
            return await this.reported(closed);
        } catch (error) {
            if (!(error instanceof LinkedSinceTheVerdict)) throw error;
            return this.abandon(claimed, 'tenant-linked');
        }
    }

    /**
     * Closes a reduction that something overtook before its gateways were
     * asked: the customers already gone stay forgotten, the rest is kept.
     */
    private async abandon(
        claimed: SubscriberShrinkRecord,
        because: SubscriberShrinkAbandonedBecause,
    ): Promise<Outcome> {
        const closed = await this.transactions.run((tx) =>
            this.shrinks.close(claimed.id, { outcome: 'abandoned', because }, new Date(), tx),
        );
        return this.reported(closed);
    }

    /** What the run counts for a reduction it closed, once its audit entry is written. */
    private async reported(
        closed: SubscriberShrinkRecord | 'tenant-linked' | null,
    ): Promise<Outcome> {
        // Closed by another run meanwhile: that run reported it.
        if (!closed || typeof closed === 'string') return null;
        await this.record(closed);
        return closed.outcome === 'shrunk' ? 'shrunk' : 'abandoned';
    }

    /** The audit entry of a closed reduction, after its transaction: numbers, and no person. */
    private async record(closed: SubscriberShrinkRecord): Promise<void> {
        const action =
            closed.outcome === 'shrunk' ? 'SUBSCRIBER_SHRUNK' : 'SUBSCRIBER_SHRINK_ABANDONED';
        this.logger.log(
            closed.outcome === 'shrunk'
                ? `Subscriber ${closed.subscriberId} was reduced to what its documents need.`
                : `The reduction of subscriber ${closed.subscriberId} was abandoned ` +
                      `(${closed.abandonedBecause ?? 'unknown'}).`,
        );
        if (!this.audit) return;
        try {
            await this.audit.log({
                actor: platformJobActor('subscriber-shrinks'),
                entity: AUDITED_ENTITY,
                entityId: closed.id,
                action,
                changes: {
                    subscriberId: closed.subscriberId,
                    abandonedBecause: closed.abandonedBecause,
                    forgotten: closed.forgotten,
                },
            });
        } catch (error) {
            this.logger.error(
                `The audit record of ${action} for subscriber ${closed.subscriberId} could not be written.`,
                error instanceof Error ? error.stack : undefined,
            );
        }
    }
}
