// Whether the subscriptions that ended are pilots (`SC-PRIV-030`), read through
// the application's port for everybody who decides on it: the run that deletes
// a tenant, whoever names or announces its deletion day, and the return that
// takes a pilot back after it (`SC-CANC-039`). And, for the run and the
// operator, whether a change of plan is still due on one of them
// (`SC-PRIV-035`): the same row says both, so one read answers both.
//
// A deletion cannot be taken back, and a day once told is relied on. So where
// the application does not answer for a subscription, or has no such
// subscription of the tenant any more, whether it is a pilot is not known, and
// that is never read as that it is none. Whether a change is due on it is not
// known then either, and needs no answer of its own: not knowing whether it is a
// pilot holds the deletion already.

import type { Logger } from '@nestjs/common';
import {
    dayInZone,
    type SubscriptionEnd,
    type SubscriptionUsagePort,
    type TransactionContext,
} from '@saasicat/core';

import { changeWaitedFor } from '../scheduled-change.js';
import { subscriptionsById } from '../subscriptions-by-id.js';
import { DeletionLogThrottle } from './deletion-log-throttle.js';
import { failureCodeOf } from './failure-code.js';

/** An end as far as its subscription has to be found: its own id, and whose and which it is. */
export type EndedSubscription = Pick<SubscriptionEnd, 'id' | 'tenantId' | 'subscriptionId'>;

/** The application's subscriptions, read by their ids across tenants. */
export type SubscriptionsReadById = Pick<SubscriptionUsagePort, 'listByIds'>;

/** The moment a due change of plan is asked for at, and whether a run makes such changes. */
export interface ChangesAsked {
    readonly now: Date;
    /** The installation's zone. */
    readonly timeZone: string;
    readonly areMadeByARun: boolean;
}

/** Whether a subscription is a pilot, or why that is not known, and the change still due on it. */
export interface PilotReading {
    /** Null where it is not known. */
    readonly isPilot: boolean | null;
    /**
     * Since when a change of its plan is due and not made (`changeWaitedFor`);
     * null where none is, or where it is not known.
     */
    readonly changeDueSince: Date | null;
    /** Why it is not known, as a clause of a log's line; null where it is. */
    readonly why: string | null;
    /** What reading it threw; null where the read answered. */
    readonly error: unknown;
}

/**
 * Whether the subscription of each of `ends` is a pilot and what change is due
 * on it, by the end's id, read together inside the caller's RLS bypass. An end
 * is absent where its subscription is not found or says nothing of a pilot, or
 * is another tenant's: the port reads across tenants. `changes` is null for a
 * caller that asks for the pilots alone.
 */
export async function pilotsAmongEnds(
    subscriptions: SubscriptionsReadById,
    ends: readonly EndedSubscription[],
    changes: ChangesAsked | null,
): Promise<Map<string, PilotReading>> {
    const found = await subscriptionsById(
        subscriptions,
        ends.map((end) => end.subscriptionId),
    );
    const pilots = new Map<string, PilotReading>();
    for (const end of ends) {
        const usage = found.get(end.subscriptionId);
        if (usage?.tenantId !== end.tenantId) continue;
        const { subscription } = usage;
        // An application's port may leave the field out, whatever its type says.
        if (subscription.isPilot === undefined) continue;
        pilots.set(end.id, {
            isPilot: subscription.isPilot,
            changeDueSince:
                changes &&
                changeWaitedFor(subscription, changes.now, changes.timeZone, changes.areMadeByARun),
            why: null,
            error: null,
        });
    }
    return pilots;
}

/**
 * Whether the ended subscription `subscriptionId` of `tenantId` is a pilot, read
 * as the tenant's own, on `tx` where one is given: for a request of the tenant,
 * which sees no other tenant's. Null where the tenant has no subscription, or
 * another one than the one that ended, and where the application's port says
 * nothing of it.
 */
export async function ownSubscriptionIsPilot(
    subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>,
    tenantId: string,
    subscriptionId: string,
    tx?: TransactionContext,
): Promise<boolean | null> {
    const subscription = await subscriptions.findForTenant(tenantId, tx);
    if (subscription?.id !== subscriptionId) return null;
    return subscription.isPilot ?? null;
}

/** `pilotsAmongEnds` of `end` alone, as the application answers it now; never throws. */
export async function pilotOf(
    subscriptions: SubscriptionsReadById,
    end: EndedSubscription,
    changes: ChangesAsked | null,
): Promise<PilotReading> {
    try {
        return readingOf(end, await pilotsAmongEnds(subscriptions, [end], changes));
    } catch (error) {
        return {
            isPilot: null,
            changeDueSince: null,
            why:
                'whether its subscription is a pilot cannot be read ' +
                `(${failureCodeOf(error)}; SC-PRIV-030)`,
            error,
        };
    }
}

/**
 * Whether the change of plan `reading` found due holds the deletion of its
 * tenant (`SC-PRIV-035`): where the tenant has a contract or had one
 * (`everContracted`). One without any was never charged, so nothing waits to be,
 * and an application may leave such a change lying for good, until the tenant
 * concludes a contract that never comes.
 */
export function planChangeHolds(
    reading: Pick<PilotReading, 'changeDueSince'> | undefined,
    everContracted: boolean,
): boolean {
    return everContracted && (reading?.changeDueSince ?? null) !== null;
}

/** What a read that answered `pilots` says of `end`. */
function readingOf(
    end: EndedSubscription,
    pilots: ReadonlyMap<string, PilotReading>,
): PilotReading {
    return (
        pilots.get(end.id) ?? {
            isPilot: null,
            changeDueSince: null,
            why: `its subscription ${end.subscriptionId} is not found (SC-PRIV-030)`,
            error: null,
        }
    );
}

/**
 * Reads pilots for whoever names a deletion day, and never throws: where one
 * cannot be told the server log says why, once a day for each tenant, and the
 * caller is answered that it is not known.
 */
export class PilotReader {
    private readonly said = new DeletionLogThrottle();

    constructor(
        private readonly subscriptions: SubscriptionsReadById,
        private readonly logger: Pick<Logger, 'error'>,
    ) {}

    /**
     * Whether the subscription of each of `ends` is a pilot, by the end's id,
     * and null where that is not known. Read together, and each by itself where
     * that fails, so one subscription the application cannot answer for hides
     * the day of no tenant but its own. Read inside the caller's RLS bypass.
     */
    async among(ends: readonly EndedSubscription[]): Promise<Map<string, boolean | null>> {
        const readings = await this.readingsOf(ends, null);
        return new Map([...readings].map(([endId, { isPilot }]) => [endId, isPilot]));
    }

    /**
     * What `among` reads, with the change still due on each subscription as
     * `changes` asks for it: for whoever says what holds a deletion.
     */
    async readingsOf(
        ends: readonly EndedSubscription[],
        changes: ChangesAsked | null,
    ): Promise<Map<string, PilotReading>> {
        const together = await this.together(ends, changes);
        const readings = new Map<string, PilotReading>();
        for (const end of ends) {
            const reading = together
                ? readingOf(end, together)
                : await pilotOf(this.subscriptions, end, changes);
            if (reading.isPilot === null) this.sayNotKnown(end, reading);
            readings.set(end.id, reading);
        }
        return readings;
    }

    private async together(
        ends: readonly EndedSubscription[],
        changes: ChangesAsked | null,
    ): Promise<Map<string, PilotReading> | null> {
        if (ends.length === 0) return new Map();
        try {
            return await pilotsAmongEnds(this.subscriptions, ends, changes);
        } catch {
            // Each is read by itself next, and says itself what it met.
            return null;
        }
    }

    private sayNotKnown(end: EndedSubscription, { why, error }: PilotReading): void {
        // The day only paces the line, so it is read in UTC.
        const today = dayInZone(new Date(), 'UTC');
        if (!this.said.shouldSay(end.tenantId, `${end.subscriptionId} ${why}`, today)) return;
        this.logger.error(
            `Nobody of tenant ${end.tenantId} is told a deletion day, and no run deletes it, while ` +
                `${why}. This is said again when it changes, and otherwise once a day.`,
            error instanceof Error ? error.stack : undefined,
        );
    }
}
