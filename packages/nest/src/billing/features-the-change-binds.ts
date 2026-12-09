// The features of the plan version a subscription's scheduled change binds
// when it lands, read the way the change binds it. Apart from `PlansAhead`,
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
    if (scheduledChangeKeepsTheVersion(subscription)) return subscription.planVersion.features;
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
