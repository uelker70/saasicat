// The plan version a subscription's scheduled change binds when it lands, and
// its features, read the way the change binds it. Apart from `PlansAhead`,
// which also reads the retirements a subscription was told, so that a reader
// of the scheduled change alone does not depend on them.

import type { PlanRepository } from '@saasicat/core';

import type { PlanCatalogSource } from './plan-catalog-source.js';
import { findPlan } from './plan-helpers.js';
import type { PlansAheadSubject } from './plans-ahead.js';
import { versionOnSale } from './version-on-sale.js';

/** Where the version a scheduled change binds is read: the plan versions, or the catalogue. */
export interface ScheduledChangeSources {
    readonly plans: Pick<PlanRepository, 'findVersionById' | 'findActivePlanVersion'> | null;
    readonly catalogs: PlanCatalogSource | null;
}

/**
 * Whether `subscription`'s scheduled change keeps the version it is bound to:
 * one that keeps the plan and names no version moves the rhythm alone, so it
 * brings no feature and ends no add-on.
 */
export function scheduledChangeKeepsTheVersion(
    subscription: Pick<PlansAheadSubject, 'plan' | 'pendingPlan' | 'pendingChangeVersionId'>,
): boolean {
    return (
        (subscription.pendingChangeVersionId ?? null) === null &&
        subscription.pendingPlan === subscription.plan
    );
}

/** A plan version a scheduled change binds. */
export interface VersionBoundByAChange {
    /** Null where nothing reads versions, and the catalogue's plan says what it holds. */
    readonly id: string | null;
    readonly features: readonly string[];
}

/** The features of the version `versionTheChangeBinds` answers; null where no change is scheduled. */
export async function featuresTheChangeBinds(
    subscription: PlansAheadSubject,
    sources: ScheduledChangeSources,
): Promise<readonly string[] | null> {
    return (await versionTheChangeBinds(subscription, sources))?.features ?? null;
}

/**
 * The plan version `subscription`'s scheduled change binds when it lands, read
 * the way the change binds it: the version it names; where it names none, the
 * version bound, which a change that keeps the plan leaves as it is, or the
 * version of the other plan on sale on the day it lands — the catalogue's plan
 * where nothing reads versions. Null where no change is scheduled.
 *
 * Thrown rather than answered empty where the version cannot be read: an empty
 * plan would hold nothing, and every add-on would look as if nothing else held
 * its features.
 */
export async function versionTheChangeBinds(
    subscription: PlansAheadSubject,
    sources: ScheduledChangeSources,
): Promise<VersionBoundByAChange | null> {
    const { pendingPlan, pendingEffectiveAt } = subscription;
    if (!pendingPlan || !pendingEffectiveAt) return null;
    const named = subscription.pendingChangeVersionId ?? null;
    if (scheduledChangeKeepsTheVersion(subscription)) return subscription.planVersion;
    const version =
        named !== null
            ? await sources.plans?.findVersionById?.(named)
            : await versionOfThePlanOnSale(pendingPlan, pendingEffectiveAt, sources);
    if (!version) {
        throw new Error(
            `The change scheduled for subscription ${subscription.id ?? '(without an id)'} to ` +
                `plan '${pendingPlan}' binds ${named === null ? 'the version on sale' : `version '${named}'`}, ` +
                `and what that version holds cannot be read: ${whatIsMissing(pendingPlan, named, pendingEffectiveAt, sources)}.`,
        );
    }
    return { id: version.id, features: version.features };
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

async function versionOfThePlanOnSale(
    planKey: string,
    asOf: Date,
    sources: ScheduledChangeSources,
): Promise<VersionBoundByAChange | null> {
    const onSale = sources.plans ? await versionOnSale(sources.plans, planKey, asOf) : null;
    if (onSale) return onSale;
    const catalog = await sources.catalogs?.current();
    const plan = catalog && findPlan(catalog, planKey);
    return plan ? { id: null, features: plan.features } : null;
}
