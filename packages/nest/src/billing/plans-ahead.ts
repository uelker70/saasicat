import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    PlanCatalog,
    PlanRepository,
    PlanVersionRow,
    SubscriptionUsageRecord,
    VersionRetiredNotice,
} from '@saasicat/core';

import { PLAN_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { PlanAhead } from './add-on-fits-plan.js';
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

/**
 * `sources` with each version, each plan's version on sale at a moment and the
 * catalogue read once: a run over many subscriptions meets the same few.
 */
export function readOnce(sources: ScheduledChangeSources): ScheduledChangeSources {
    const { plans, catalogs } = sources;
    const findVersionById = plans?.findVersionById?.bind(plans);
    const findActivePlanVersion = plans?.findActivePlanVersion?.bind(plans);
    const byId = new Map<string, Promise<PlanVersionRow | null>>();
    const onSale = new Map<string, Promise<PlanVersionRow | null>>();
    let catalog: Promise<PlanCatalog> | null = null;
    return {
        plans: plans && {
            ...(findVersionById && {
                findVersionById: (versionId: string) =>
                    remembered(byId, versionId, () => findVersionById(versionId)),
            }),
            ...(findActivePlanVersion && {
                findActivePlanVersion: (planKey: string, asOf?: Date) =>
                    remembered(onSale, `${planKey}@${asOf?.toISOString() ?? ''}`, () =>
                        findActivePlanVersion(planKey, asOf),
                    ),
            }),
        },
        catalogs: catalogs && {
            origin: catalogs.origin,
            current: () => (catalog ??= catalogs.current()),
        },
    };
}

function remembered<T>(known: Map<string, T>, key: string, read: () => T): T {
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    const fresh = read();
    known.set(key, fresh);
    return fresh;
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
    of(subscription: PlansAheadSubject): Promise<readonly PlanAhead[]>;
}

/**
 * The plans `subscription` is set to move to, given `told`: the retirements of
 * the version it is on that reached it, and `changeFeatures`: what the version
 * its scheduled change binds holds (`featuresTheChangeBinds`). It gets there in
 * two ways.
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
 */
export function plansAheadOf(
    subscription: PlansAheadSubject,
    told: readonly VersionRetiredNotice[],
    changeFeatures: readonly string[] | null,
): PlanAhead[] {
    const ahead: PlanAhead[] = [];
    if (subscription.pendingPlan && subscription.pendingEffectiveAt) {
        if (changeFeatures === null) {
            throw new Error(
                `The features of the version the change scheduled for subscription ` +
                    `${subscription.id ?? '(without an id)'} binds were not read ` +
                    '(featuresTheChangeBinds).',
            );
        }
        ahead.push({
            planKey: subscription.pendingPlan,
            billingCycle: rhythmTheChangeLandsIn(subscription),
            features: changeFeatures,
            from: subscription.pendingEffectiveAt,
            by: 'change',
        });
    }
    for (const retirement of told) {
        const from = new Date(retirement.effectiveAt);
        ahead.push({
            planKey: retirement.replacement.planKey,
            billingCycle: rhythmAt(subscription, from),
            features: retirement.replacement.features,
            from,
            by: 'retirement',
        });
    }
    return ahead;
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
        const told =
            subscription.id && this.retirements
                ? await this.retirements.toldRetirementsOf({
                      id: subscription.id,
                      planVersion: subscription.planVersion,
                  })
                : [];
        const changeFeatures = await featuresTheChangeBinds(subscription, {
            plans: this.plans,
            catalogs: this.catalogs,
        });
        return plansAheadOf(subscription, told, changeFeatures);
    }
}
