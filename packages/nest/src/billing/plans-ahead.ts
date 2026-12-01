import { Inject, Injectable, Optional } from '@nestjs/common';
import type { PlanRepository, SubscriptionUsageRecord, VersionRetiredNotice } from '@saasicat/core';

import { PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { PlanAhead, PlanInRhythmAhead } from './add-on-fits-plan.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import { findPlan } from './plan-helpers.js';
import { rhythmAt } from './retirement-reach.js';
import { rhythmTheChangeLandsIn } from './scheduled-change.js';
import { versionOnSale } from './version-on-sale.js';
import { VersionRetirementService } from './version-retirement.service.js';

/** What `PlansAhead` reads a subscription by. */
export type PlansAheadSubject = Pick<
    SubscriptionUsageRecord,
    | 'id'
    | 'plan'
    | 'billingCycle'
    | 'pendingPlan'
    | 'pendingBillingCycle'
    | 'pendingEffectiveAt'
    | 'pendingChangeVersionId'
    | 'planVersion'
>;

/** Where the version a scheduled change binds is read: the plan versions, or the catalogue. */
export interface ScheduledChangeSources {
    readonly plans: Pick<PlanRepository, 'findVersionById' | 'findActivePlanVersion'> | null;
    readonly catalogs: PlanCatalogSource | null;
}

/**
 * The features of the plan version `subscription`'s scheduled change binds
 * when it lands, read the way the change binds it: the version it names; where
 * it names none, the version bound, which a change that keeps the plan leaves
 * as it is, or the version of the other plan on sale on the day it lands — the
 * catalogue's plan where nothing reads versions. Null where no change is
 * scheduled.
 *
 * Thrown rather than answered empty where the version cannot be read: an empty
 * plan would hold nothing, and every add-on would look as if nothing else held
 * its features.
 */
export async function featuresTheChangeBinds(
    subscription: PlansAheadSubject,
    sources: ScheduledChangeSources,
): Promise<readonly string[] | null> {
    const { pendingPlan, pendingEffectiveAt } = subscription;
    if (!pendingPlan || !pendingEffectiveAt) return null;
    const named = subscription.pendingChangeVersionId ?? null;
    if (named === null && pendingPlan === subscription.plan) {
        return subscription.planVersion.features;
    }
    const features =
        named !== null
            ? (await sources.plans?.findVersionById?.(named))?.features
            : await featuresOnSale(pendingPlan, pendingEffectiveAt, sources);
    if (features === undefined) {
        throw new Error(
            `The change scheduled for subscription ${subscription.id ?? '(without an id)'} to ` +
                `plan '${pendingPlan}' binds ${named === null ? 'the version on sale' : `version '${named}'`}, ` +
                `and what that version holds cannot be read: ${whatIsMissing(pendingPlan, named, pendingEffectiveAt, sources)}.`,
        );
    }
    return features;
}

/** Why the version a scheduled change binds could not be read, as the end of a sentence. */
function whatIsMissing(
    planKey: string,
    named: string | null,
    asOf: Date,
    sources: ScheduledChangeSources,
): string {
    const noRepository = 'no plan repository is bound (PLAN_REPOSITORY_TOKEN)';
    if (named !== null) {
        return sources.plans?.findVersionById
            ? `the plan repository has no version '${named}'`
            : noRepository;
    }
    const onSale = sources.plans?.findActivePlanVersion
        ? `no version of plan '${planKey}' is on sale on ${asOf.toISOString()}`
        : noRepository;
    const catalogue = sources.catalogs
        ? `the plan catalogue has no plan '${planKey}'`
        : 'no plan catalogue is bound (PLAN_CATALOG_SOURCE_TOKEN)';
    return `${onSale}, and ${catalogue}`;
}

async function featuresOnSale(
    planKey: string,
    asOf: Date,
    sources: ScheduledChangeSources,
): Promise<readonly string[] | undefined> {
    const onSale = sources.plans ? await versionOnSale(sources.plans, planKey, asOf) : null;
    if (onSale) return onSale.features;
    const catalog = await sources.catalogs?.current();
    return catalog ? findPlan(catalog, planKey)?.features : undefined;
}

/** The plans a subscription is already set to move to, and from when. */
export interface PlansAhead {
    /**
     * Each with what it holds, at the version the move binds: for a path that
     * judges whether a plan covers an add-on (a booking, its preview, the
     * reinstatement of a cancelled one). Throws where a version a scheduled
     * change binds cannot be read (`featuresTheChangeBinds`).
     */
    of(subscription: PlansAheadSubject): Promise<readonly PlanAhead[]>;
    /**
     * Each as its key and the rhythm it is billed in, reading no plan version:
     * for a path that asks only whether an add-on runs beside them, which a
     * version nothing can read any more must not stop.
     */
    inRhythmOf(subscription: PlansAheadSubject): Promise<readonly PlanInRhythmAhead[]>;
}

/**
 * The plans `subscription` is set to move to, in the rhythm each is billed in,
 * given `told`: the retirements of the version it is on that reached it. It
 * gets there in two ways.
 *
 * - A change it scheduled itself, from the day that change lands, in the
 *   rhythm it lands in. A change of rhythm alone is one too: the same plan in
 *   another rhythm, which a yearly add-on cannot run beside once it is monthly.
 * - The retirement of the version it is on, from the date it was told, in the
 *   rhythm billed then, for as long as the subscription is on that version —
 *   the date passing does not end it, only the move does. Before its notice
 *   reached the subscription a retirement moves nothing (`SC-SUB-038`), so it
 *   sets no plan ahead either. It counts even where a scheduled change would
 *   take the subscription off the version first, since that change can still
 *   be withdrawn, and the retirement would then move it after all.
 *
 * Enough to ask whether an add-on runs beside them (`addOnMisfits`); what they
 * hold is `plansAheadOf`.
 */
export function plansInRhythmAheadOf(
    subscription: PlansAheadSubject,
    told: readonly VersionRetiredNotice[],
): PlanInRhythmAhead[] {
    const change = scheduledChangeAhead(subscription);
    return [
        ...(change ? [change] : []),
        ...told.map((retirement) => retirementAhead(subscription, retirement)),
    ];
}

/**
 * The plans `subscription` is set to move to (`plansInRhythmAheadOf`), each
 * with what it holds: the version its scheduled change binds holds
 * `changeFeatures` (`featuresTheChangeBinds`), and a retirement's plan what
 * its replacement holds.
 */
export function plansAheadOf(
    subscription: PlansAheadSubject,
    told: readonly VersionRetiredNotice[],
    changeFeatures: readonly string[] | null,
): PlanAhead[] {
    const ahead: PlanAhead[] = [];
    const change = scheduledChangeAhead(subscription);
    if (change) {
        if (changeFeatures === null) {
            throw new Error(
                `The features of the version the change scheduled for subscription ` +
                    `${subscription.id ?? '(without an id)'} binds were not read ` +
                    '(featuresTheChangeBinds).',
            );
        }
        ahead.push({ ...change, features: changeFeatures });
    }
    for (const retirement of told) {
        ahead.push({
            ...retirementAhead(subscription, retirement),
            features: retirement.replacement.features,
        });
    }
    return ahead;
}

function scheduledChangeAhead(subscription: PlansAheadSubject): PlanInRhythmAhead | null {
    if (!subscription.pendingPlan || !subscription.pendingEffectiveAt) return null;
    return {
        planKey: subscription.pendingPlan,
        billingCycle: rhythmTheChangeLandsIn(subscription),
        from: subscription.pendingEffectiveAt,
        by: 'change',
    };
}

function retirementAhead(
    subscription: PlansAheadSubject,
    retirement: VersionRetiredNotice,
): PlanInRhythmAhead {
    const from = new Date(retirement.effectiveAt);
    return {
        planKey: retirement.replacement.planKey,
        billingCycle: rhythmAt(subscription, from),
        from,
        by: 'retirement',
    };
}

/** The plans a subscription is set to move to (`plansAheadOf`), its retirements read where they are configured. */
@Injectable()
export class PlansAheadService implements PlansAhead {
    constructor(
        // Only where retirements are configured; without them a scheduled
        // change is the only way a subscription moves.
        @Optional()
        @Inject(VersionRetirementService)
        private readonly retirements: VersionRetirementService | null = null,
        // Where the version a scheduled change binds is read
        // (`featuresTheChangeBinds`). Optional as everywhere else the plan
        // versions are read; a scheduled change that needs one of them throws
        // without.
        @Optional()
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly plans: PlanRepository | null = null,
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly catalogs: PlanCatalogSource | null = null,
    ) {}

    async of(subscription: PlansAheadSubject): Promise<readonly PlanAhead[]> {
        const told = await this.toldOf(subscription);
        const changeFeatures = await featuresTheChangeBinds(subscription, {
            plans: this.plans,
            catalogs: this.catalogs,
        });
        return plansAheadOf(subscription, told, changeFeatures);
    }

    async inRhythmOf(subscription: PlansAheadSubject): Promise<readonly PlanInRhythmAhead[]> {
        return plansInRhythmAheadOf(subscription, await this.toldOf(subscription));
    }

    /** The retirements of the version `subscription` is on that reached it. */
    private async toldOf(subscription: PlansAheadSubject): Promise<VersionRetiredNotice[]> {
        if (!subscription.id || !this.retirements) return [];
        return this.retirements.toldRetirementsOf({
            id: subscription.id,
            planVersion: subscription.planVersion,
        });
    }
}
