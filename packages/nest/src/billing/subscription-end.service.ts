// A subscription that ended is recorded once, with the day its tenant's data
// is deleted on, and its tenant is held to reading until then (`SC-CANC-027`,
// `SC-ADM-062`). Before that, a tenant that ends its subscription is told the
// day, and the day it was told is the one recorded (`SC-CANC-021`).
//
// Nothing marks the moment a cancellation lands: the subscription keeps its
// row, and "ended" is read off its dates wherever it is asked. So a run looks
// for it. Every quarter hour it reads the subscriptions a cancellation was
// declared for, in every tenant, and records an end for each one that has
// landed and has none yet — whichever path declared it: the tenant's own
// cancellation, one the application declared for a trial that ran out, or the
// operator's own path in the application. An end the tenant came back from
// (`SC-CANC-039`) is not one of them, even where the way back left the
// cancellation standing.
//
// The deletion day never moves once a tenant has been told it. Where the
// tenant confirmed its cancellation, or ended its subscription at once, the
// days it was shown are recorded then as an announcement, and the end is
// recorded with that day — whatever the read-only period is by the time the
// end is recorded, and provided the cancellation landed no later than the end
// announced, an end at once that brought it forward included. Otherwise, and
// where none was announced — a cancellation the application declared itself,
// or one whose announcement was not recorded — the day is fixed when the end
// is recorded: counted from the day the subscription ended, or from the day
// the end is recorded where the run learns of it later, so nobody is given
// less than the read-only period's notice.
//
// The add-ons of a subscription end with it: before its end is recorded,
// every booking of it that runs past the end is ended there
// (`bookings-end-with-their-subscription.ts`).
//
// So does its contract (`SC-CANC-046`). Whatever ends a subscription writes the
// end first and ends the contract after it, and an end stands where the
// contract could not be ended (`SC-CANC-019`). A contract left open is one a
// tenant that comes back is refused over, and one its deletion waits for. So it
// is ended here before the end is recorded, and where that fails the end is not
// recorded: a recorded one is not looked at again.
//
// Platform-wide: the subscriptions are read across tenants, through
// `RlsBypassPort`.

import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import {
    announcedDeletionOf,
    deletionAnnouncedFor,
    deletionDayOf,
    endKeepsAnnouncedDay,
    installationZoneOf,
    type AnnouncedDeletion,
    type CalendarDay,
    type CancelledSubscription,
    type EndOfSubscriptionSettings,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriptionEnd,
    type SubscriptionEndAnnouncement,
    type SubscriptionBundleRepository,
    type SubscriptionEndPort,
    type SubscriptionUsagePort,
    type TenantAccessHoldPort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { platformJobActor } from '../admin/admin-audit.service.js';
import { readAcrossTenants } from '../admin/read-across-tenants.js';
import { actorTagOf } from '../core/web-audit.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { TENANT_ACCESS_HOLDS_TOKEN } from '../tenant-access/tenant-access.tokens.js';
import { endBookingsWithTheirSubscription } from './bookings-end-with-their-subscription.js';
import { recordChargesAfter } from './charges/record-charges-after.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    END_OF_SUBSCRIPTION_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/**
 * How many subscriptions one read of the ends, or of the announcements, asks
 * about. Every subscription ever cancelled is read again on every run, and a
 * store binds each id as a parameter of its own: in one statement, years of
 * churn would pass the database's limit on them and stop every run after.
 */
const ENDS_READ_AT_ONCE = 1000;

/** Who records the ends, as the audit log tags a run. */
const SUBSCRIPTION_END_RUN = actorTagOf(platformJobActor('subscription-ends'));

/** A subscription whose cancellation landed at `endsAt`. */
export interface LandedSubscription {
    tenantId: string;
    subscriptionId: string;
    endsAt: Date;
}

/** Whose subscription's end is confirmed, and who confirms it. */
export interface EndConfirmation {
    tenantId: string;
    /** Undefined where the port answers the subscription without its id. */
    subscriptionId: string | undefined;
    /** Who confirms, as the audit log tags an actor. */
    by: string;
}

/**
 * What confirming the end of a subscription tells its tenant of its deletion,
 * and whether it was told that already.
 */
export interface DeletionOnConfirming {
    readonly days: AnnouncedDeletion;
    readonly onRecord: boolean;
}

/** What one run recorded. */
export interface SubscriptionEndRun {
    /** Subscriptions recorded as ended, each with its deletion day. */
    ended: number;
}

@Injectable()
export class SubscriptionEndService implements OnModuleInit {
    private readonly logger = new Logger(SubscriptionEndService.name);
    private listCancelled: (() => Promise<CancelledSubscription[]>) | null = null;
    /** Said once: a port that answers no id answers none for every subscription. */
    private saidWhyNoDayIsAnnounced = false;

    constructor(
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SUBSCRIPTION_END_PORT_TOKEN) private readonly ends: SubscriptionEndPort,
        @Inject(END_OF_SUBSCRIPTION_TOKEN) private readonly period: EndOfSubscriptionSettings,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Absent only where tenant billing is wired by hand without
        // `SaaSiCatModule`: nothing keeps the reasons then, and nothing
        // enforces them, so the end is recorded without one.
        @Optional()
        @Inject(TENANT_ACCESS_HOLDS_TOKEN)
        private readonly holds: TenantAccessHoldPort | null = null,
        // Without the bundle module nothing is booked, so nothing ends with
        // the subscription.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Without contracts there is none to end, and without the journal
        // nothing is charged.
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: ContractFreezePort | null = null,
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: Pick<SubscriberChargeService, 'recordDueCharges'> | null = null,
    ) {}

    /**
     * Refuses a port that cannot list the cancelled subscriptions: an end
     * nobody can find is never recorded, and its tenant is never told when its
     * data goes.
     */
    onModuleInit(): void {
        const listCancelled = this.subscriptions.listCancelled?.bind(this.subscriptions);
        if (!listCancelled) {
            throw new Error(
                'The SubscriptionUsagePort has no `listCancelled`: the platform cannot find the ' +
                    'subscriptions that ended, so it can record no deletion day. Both shipped ' +
                    'adapters have it; a port of your own adds it (SC-CANC-027).',
            );
        }
        this.listCancelled = listCancelled;
    }

    /**
     * Records an end, with its deletion day, for every subscription whose
     * cancellation has landed by `now` and that has none yet, and holds its
     * tenant to reading from the moment it ended.
     *
     * One that cannot be recorded keeps no other from being recorded: it is
     * logged with its tenant, the next call tries it again, and the first
     * failure is thrown once every subscription was tried.
     */
    async recordEnded(now: Date): Promise<SubscriptionEndRun> {
        const listCancelled = this.listCancelled;
        if (!listCancelled) return { ended: 0 };
        return readAcrossTenants(this.rlsBypass, async () => {
            const landed = (await listCancelled()).flatMap((subscription) => {
                const endsAt = cancellationLandsAt(subscription);
                return endsAt !== null && endsAt <= now ? [{ ...subscription, endsAt }] : [];
            });
            if (landed.length === 0) return { ended: 0 };
            const recorded = new Set(
                (
                    await inBatches(
                        landed.map((sub) => sub.subscriptionId),
                        (ids) => this.ends.listFor(ids),
                    )
                ).map((end) => end.subscriptionId),
            );
            const unrecorded = landed.filter((sub) => !recorded.has(sub.subscriptionId));
            const announced = new Map(
                (
                    await inBatches(
                        unrecorded.map((sub) => sub.subscriptionId),
                        (ids) => this.ends.listAnnouncedFor(ids),
                    )
                ).map((announcement) => [announcement.subscriptionId, announcement]),
            );
            let ended = 0;
            const failures: unknown[] = [];
            for (const subscription of unrecorded) {
                const announcement = announced.get(subscription.subscriptionId) ?? null;
                try {
                    // Another instance running at the same moment may record the
                    // end first; the store answers null then, and it is not counted.
                    const recordedNow = await this.recordOne(
                        subscription,
                        announcement,
                        now,
                        SUBSCRIPTION_END_RUN,
                    );
                    if (recordedNow) ended += 1;
                } catch (error) {
                    failures.push(error);
                    this.logger.error(
                        `The end of subscription ${subscription.subscriptionId} of tenant ` +
                            `${subscription.tenantId} is not recorded; the next run tries again: ` +
                            String(error),
                    );
                }
            }
            if (failures.length > 0) throw failures[0];
            return { ended };
        });
    }

    /**
     * Records the end of `subscription` at `now`, as `recordEnded` records each
     * one it finds, and answers it as stored — the one recorded before, where
     * there is one. `recordedBy` is who ended it, as the audit log tags an actor.
     */
    async recordEndOf(
        subscription: LandedSubscription,
        now: Date,
        recordedBy: string,
    ): Promise<SubscriptionEnd> {
        const [announcement] = await this.ends.listAnnouncedFor([subscription.subscriptionId]);
        const recorded = await this.recordOne(subscription, announcement ?? null, now, recordedBy);
        if (recorded) return recorded;
        const [kept] = await this.ends.listFor([subscription.subscriptionId]);
        if (!kept) {
            throw new Error(
                `The store refused the end of subscription ${subscription.subscriptionId} ` +
                    'as recorded already, and answers none for it.',
            );
        }
        return kept;
    }

    /**
     * What a tenant is told when it confirms, at `now`, an end of its
     * subscription that lands at `endsAt`: the days `deletionAnnouncedFor`
     * counts with the read-only period in force. Null where the subscription
     * has no id to record them under: a day that cannot be recorded is not
     * announced, and the end is given its day when it is recorded.
     */
    deletionFor(
        subscriptionId: string | undefined,
        endsAt: Date,
        now: Date,
    ): AnnouncedDeletion | null {
        if (!subscriptionId) {
            this.sayWhyNoDayIsAnnounced();
            return null;
        }
        return deletionAnnouncedFor(
            endsAt,
            now,
            this.period.readOnlyDays,
            installationZoneOf(this.settings),
        );
    }

    /** The days announced for the end of `subscriptionId`; null where none were, or it has no id. */
    async announcedFor(subscriptionId: string | undefined): Promise<AnnouncedDeletion | null> {
        if (!subscriptionId) return null;
        const [announcement] = await this.ends.listAnnouncedFor([subscriptionId]);
        return announcement ? announcedDeletionOf(announcement) : null;
    }

    /**
     * Records `deletion` as what the tenant was told when `confirmation` was
     * given, at `now`, for an end landing at `endsAt`, and answers what is on
     * record: `deletion`, recorded by this call, or the days announced before
     * where there are some, which are left as they were and answered as on
     * record already. Null where the subscription has no id to record them
     * under.
     */
    async announce(
        confirmation: EndConfirmation,
        endsAt: Date,
        deletion: AnnouncedDeletion,
        now: Date,
    ): Promise<DeletionOnConfirming | null> {
        const { tenantId, subscriptionId, by } = confirmation;
        if (!subscriptionId) return null;
        const recorded = await this.ends.announce({
            tenantId,
            subscriptionId,
            endsAt,
            readOnlyDays: deletion.readOnlyDays,
            deletesOn: deletion.deletesOn,
            announcedAt: now,
            announcedBy: by,
        });
        if (recorded) return { days: announcedDeletionOf(recorded), onRecord: false };
        const kept = await this.announcedFor(subscriptionId);
        if (!kept) {
            throw new Error(
                `The store refused the announcement for subscription ${subscriptionId} ` +
                    'as recorded already, and answers none for it.',
            );
        }
        return { days: kept, onRecord: true };
    }

    /**
     * The subscription's bookings first, then its contract, then the reason,
     * then the end, and null where the end was recorded already. Where a
     * booking or the contract cannot be ended, nothing is recorded, and the
     * next call ends what is left and records both. A caller that stops
     * between the reason and the end finds no end next time and records both
     * again, where the store answers the reason already open with null; in the
     * other order one that stopped would leave an end whose tenant nothing
     * holds. The deletion day is the one announced where there is an
     * `announcement` and the end landed no later than the one it was made for,
     * and counted now otherwise.
     *
     * An end its tenant came back from (`SC-CANC-039`) is not recorded again,
     * and holds the tenant no second time: nothing is written for it
     * (`cameBackFrom`). Its tenant may come back between that read and the
     * record, from an end another instance of the run records meanwhile; the
     * store refuses the end then although none of the subscription stands,
     * and the reason held for it here is lifted again, or the tenant that came
     * back would be read-only for an end that no longer holds. That is said
     * before it is lifted: a run that stops in between leaves the tenant
     * read-only, and no run comes back to a subscription whose cancellation
     * was emptied.
     */
    private async recordOne(
        subscription: LandedSubscription,
        announcement: SubscriptionEndAnnouncement | null,
        now: Date,
        recordedBy: string,
    ): Promise<SubscriptionEnd | null> {
        if (await this.cameBackFrom(subscription)) return null;
        if (this.bookings) {
            await endBookingsWithTheirSubscription(
                this.bookings,
                subscription.subscriptionId,
                subscription.endsAt,
            );
        }
        await this.endContractOf(subscription);
        const held = await this.holds?.record({
            tenantId: subscription.tenantId,
            kind: 'ended',
            reference: subscription.subscriptionId,
            note: null,
            since: subscription.endsAt,
            recordedBy,
        });
        const recorded = await this.recordEndOnly(subscription, announcement, now, recordedBy);
        if (recorded || !held) return recorded;
        const [standing] = await this.ends.listFor([subscription.subscriptionId]);
        if (!standing) {
            this.logger.warn(
                `Subscription ${subscription.subscriptionId} of tenant ${subscription.tenantId}: ` +
                    `its tenant came back from the end at ${subscription.endsAt.toISOString()} ` +
                    `while this run recorded it, so the reason ${held.id} it held the tenant in ` +
                    'is lifted again. Should that not finish, the tenant stays read-only for an ' +
                    'end that no longer holds, and no run comes back to it (SC-CANC-039).',
            );
            await this.holds?.lift(held.id, now, recordedBy);
        }
        return null;
    }

    /**
     * Ends the contract of `subscription` where it still runs past the end; one
     * that ends by then is left as it is. What is due is charged first, as a
     * cancellation does it: a run that moved the subscription just before it
     * ended may have written a contract that begins after that end, which prices
     * nothing once it is ended.
     */
    private async endContractOf({ tenantId, endsAt }: LandedSubscription): Promise<void> {
        if (!this.contractFreeze) return;
        await recordChargesAfter(this.charges, tenantId, 'a subscription ended', this.logger);
        await this.contractFreeze.endOnCancellation(tenantId, endsAt);
    }

    /**
     * Whether the tenant of `subscription` came back from this end: an end of
     * the subscription that landed at the same moment stands lifted. Where the
     * subscription, read again, still ends there, the way back left its
     * cancellation standing, and that is said: the platform reads the
     * subscription as ended, grants and charges nothing of it, while its
     * tenant is open. Where it does not, `subscription` was read before the
     * tenant came back, and there is nothing to say.
     */
    private async cameBackFrom(subscription: LandedSubscription): Promise<boolean> {
        const ends = await this.ends.listEndsOfTenant(subscription.tenantId);
        const lifted = ends.some(
            (end) =>
                end.subscriptionId === subscription.subscriptionId &&
                end.liftedAt !== null &&
                end.endsAt.getTime() === subscription.endsAt.getTime(),
        );
        if (!lifted) return false;
        if (await this.stillEndsAt(subscription)) {
            this.logger.error(
                `Subscription ${subscription.subscriptionId} of tenant ${subscription.tenantId} ` +
                    `still ends at ${subscription.endsAt.toISOString()}, an end its tenant came ` +
                    'back from: the way back left its cancellation standing. No end is recorded ' +
                    'and the tenant is not held again, but the platform reads the subscription ' +
                    'as ended and grants and charges nothing of it. Whoever takes a tenant back ' +
                    'empties the cancellation dates, `canceledAt` and `canceledEffectiveAt`, as ' +
                    '`TenantSubscriptionWritePort.startAgain` does (SC-CANC-039).',
            );
        }
        return true;
    }

    /** Whether the subscription of `subscription`'s tenant, as it reads now, ends at its `endsAt`. */
    private async stillEndsAt(subscription: LandedSubscription): Promise<boolean> {
        const current = await this.subscriptions.findForTenant(subscription.tenantId);
        if (!current) return false;
        return cancellationLandsAt(current)?.getTime() === subscription.endsAt.getTime();
    }

    /** The end of `subscription`, with its deletion day; null where the store refuses it. */
    private recordEndOnly(
        subscription: LandedSubscription,
        announcement: SubscriptionEndAnnouncement | null,
        now: Date,
        recordedBy: string,
    ): Promise<SubscriptionEnd | null> {
        return this.ends.record({
            tenantId: subscription.tenantId,
            subscriptionId: subscription.subscriptionId,
            endsAt: subscription.endsAt,
            deletesOn:
                announcement && endKeepsAnnouncedDay(announcement, subscription.endsAt)
                    ? announcement.deletesOn
                    : deletionDayOf(
                          subscription.endsAt,
                          now,
                          this.period.readOnlyDays,
                          installationZoneOf(this.settings),
                      ),
            recordedAt: now,
            recordedBy,
        });
    }

    private sayWhyNoDayIsAnnounced(): void {
        if (this.saidWhyNoDayIsAnnounced) return;
        this.saidWhyNoDayIsAnnounced = true;
        this.logger.warn(
            'The SubscriptionUsagePort answers a subscription without its id, which the deletion ' +
                'day a cancellation announces is recorded under: its tenant is told no day before ' +
                'its subscription ends. Both shipped adapters pass it; a port of your own adds it ' +
                '(SC-CANC-021).',
        );
    }
}

/**
 * Whether confirming after a page showed `shownDeletesOn` would record another
 * deletion day than `deletion` names — or none, where `deletion` is null. A
 * caller that sends no day is not checked: the day is its declaration of what
 * the person agreed to, not a requirement.
 */
export function deletionDayDiffersFromShown(
    shownDeletesOn: CalendarDay | null | undefined,
    deletion: Pick<AnnouncedDeletion, 'deletesOn'> | null,
): boolean {
    return (
        shownDeletesOn !== undefined &&
        shownDeletesOn !== null &&
        shownDeletesOn !== deletion?.deletesOn
    );
}

/** What `read` answers for `subscriptionIds`, asked `ENDS_READ_AT_ONCE` at a time. */
async function inBatches<T>(
    subscriptionIds: readonly string[],
    read: (ids: readonly string[]) => Promise<T[]>,
): Promise<T[]> {
    const found: T[] = [];
    for (let from = 0; from < subscriptionIds.length; from += ENDS_READ_AT_ONCE) {
        found.push(...(await read(subscriptionIds.slice(from, from + ENDS_READ_AT_ONCE))));
    }
    return found;
}
