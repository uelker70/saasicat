// Diff classification for plan/bundle versions — pure functions.
//
// Regression rule (ROADMAP §2 no. 2): as soon as AT LEAST ONE individual
// change has `direction = 'REGRESSION'`, the entire version counts as
// regressive (`nonRegressive = false`) — even for mixed changes with
// positive parts. This is implemented here via the `Array.some` check in
// `buildResult()`.
//
// These functions are **NestJS-free** and can be used both in the backend
// (`@saasicat/nest/billing` re-exports them) and in the
// frontend (`@saasicat/ui-vue` consumer wrappers). Anyone who previously
// imported from `@saasicat/nest/billing` can keep doing so — the
// re-export remains.

import { namesAsWritten, type StandingNames } from './feature-names.js';
import { readQuotaValue } from './quota-value.js';
import type { FeatureKey, QuotaKey } from './plan-catalog.types.js';
import type { VersionChange, VersionChangeDirection } from './subscription.types.js';

export type { VersionChange, VersionChangeDirection };

/** Alias for historical compatibility — equivalent to VersionChangeDirection. */
export type ChangeDirection = VersionChangeDirection;

export interface DiffResult {
    nonRegressive: boolean;
    changes: VersionChange[];
}

/**
 * `Decimal | string | number` — the three forms in which prices appear
 * in the platform. `Decimal` is the Prisma class (with
 * `.toNumber()`), which is not imported directly in order to keep the
 * platform Prisma-free — a structural view suffices.
 */
type DecimalLike = number | string | { toNumber(): number };

export interface PlanVersionFields {
    features: FeatureKey[];
    /**
     * Quotas of the version. -1 = unlimited; missing key = 0.
     *
     * Every key either side carries is compared. Which keys exist is the
     * installation's decision — they come from `@DefinesQuota` — so a fixed
     * set here would have compared the three the platform happened to know by
     * name and let every other one be lowered without the confirmation
     * publishing a regression asks for.
     */
    quotas: Record<QuotaKey, number>;
    monthlyNet: DecimalLike;
    yearlyNet: DecimalLike;
}

export interface BundleVersionFields {
    features: FeatureKey[];
    /** Quota contributions of the bundle. -1 = unlimited; missing key = 0. */
    quotas: Record<QuotaKey, number>;
    /** Default pricing; null = only override pricing possible. */
    monthlyNet: DecimalLike | null;
    yearlyNet: DecimalLike | null;
}

/** Features both versions hold, written with other keys in the newer one. */
export interface FeatureRename {
    /** The keys the older version wrote them with. */
    from: FeatureKey[];
    /** The keys the newer one writes them with. */
    to: FeatureKey[];
}

/** What a version holds of features beside the one before it. */
export interface FeatureComparison {
    /** What only the newer version holds, by the names of today. */
    added: FeatureKey[];
    /** What only the older version holds, by the names of today. */
    removed: FeatureKey[];
    renamed: FeatureRename[];
}

/**
 * Compares the features of two versions by the names they go by today, so that
 * a version which only writes a feature with the key that replaced the old one
 * neither takes it away nor adds it. That it is written differently is said in
 * `renamed`: a split names every successor, a merge every key it came from.
 *
 * A key that is in `removed` or `added` is not renamed as well. That happens
 * where a feature was split and one part is not built yet: the old key then
 * still stands for that part, beside the one that is built.
 */
export function compareFeatures(
    oldFeatures: readonly FeatureKey[],
    newFeatures: readonly FeatureKey[],
    standingNames: StandingNames = namesAsWritten,
): FeatureComparison {
    const before = standingNames(oldFeatures);
    const after = standingNames(newFeatures);
    const held = new Set(before);
    const holds = new Set(after);
    const removed = before.filter((name) => !holds.has(name));
    const added = after.filter((name) => !held.has(name));

    const writtenBefore = keysByName(oldFeatures, removed, standingNames);
    const writtenAfter = keysByName(newFeatures, added, standingNames);
    const renames = new Map<string, { from: FeatureKey[]; to: Set<FeatureKey> }>();
    for (const name of new Set(before)) {
        const from = writtenBefore.get(name);
        const to = writtenAfter.get(name);
        if (!from || !to || sameKeys(from, to)) continue;
        const keys = JSON.stringify([...from].sort());
        const rename = renames.get(keys) ?? { from, to: new Set<FeatureKey>() };
        for (const key of to) rename.to.add(key);
        renames.set(keys, rename);
    }
    return {
        added,
        removed,
        renamed: [...renames.values()].map(({ from, to }) => ({ from, to: [...to] })),
    };
}

/** The keys of `features` each name of today was written with, `leftOut` aside. */
function keysByName(
    features: readonly FeatureKey[],
    leftOut: readonly FeatureKey[],
    standingNames: StandingNames,
): ReadonlyMap<string, FeatureKey[]> {
    const keys = new Map<string, FeatureKey[]>();
    for (const key of new Set(features)) {
        if (leftOut.includes(key)) continue;
        for (const name of standingNames([key])) {
            keys.set(name, [...(keys.get(name) ?? []), key]);
        }
    }
    return keys;
}

function sameKeys(a: readonly FeatureKey[], b: readonly FeatureKey[]): boolean {
    return a.length === b.length && a.every((key) => b.includes(key));
}

/**
 * Classification of a PlanVersion diff for contract protection.
 *
 * `standingNames` are the names features go by today (`compareFeatures`).
 * Without them the features are compared as they were written, which is also
 * right for a caller that hands in lists read by those names already.
 */
export function classifyPlanDiff(
    oldV: PlanVersionFields,
    newV: PlanVersionFields,
    standingNames: StandingNames = namesAsWritten,
): DiffResult {
    const changes: VersionChange[] = [];

    appendFeatureChanges(changes, compareFeatures(oldV.features, newV.features, standingNames));
    appendQuotaChanges(changes, oldV.quotas, newV.quotas);
    appendDecimalChange(changes, 'monthlyNet', oldV.monthlyNet, newV.monthlyNet, 'lowerIsBetter');
    appendDecimalChange(changes, 'yearlyNet', oldV.yearlyNet, newV.yearlyNet, 'lowerIsBetter');

    return buildResult(changes);
}

/**
 * Classification of a BundleVersion diff for contract protection.
 *
 * Features and quotas are compared exactly as they are for a plan.
 *
 * Pricing can be `null` (the bundle only has override pricing); a switch
 * from value ↔ null is classified as REGRESSION (value dropped) or IMPROVEMENT
 * (value added, lowerIsBetter inverted). Both null
 * stay NEUTRAL.
 */
export function classifyBundleVersionDiff(
    oldV: BundleVersionFields,
    newV: BundleVersionFields,
    standingNames: StandingNames = namesAsWritten,
): DiffResult {
    const changes: VersionChange[] = [];

    appendFeatureChanges(changes, compareFeatures(oldV.features, newV.features, standingNames));
    appendQuotaChanges(changes, oldV.quotas, newV.quotas);
    appendNullableDecimalChange(
        changes,
        'monthlyNet',
        oldV.monthlyNet,
        newV.monthlyNet,
        'lowerIsBetter',
    );
    appendNullableDecimalChange(
        changes,
        'yearlyNet',
        oldV.yearlyNet,
        newV.yearlyNet,
        'lowerIsBetter',
    );

    return buildResult(changes);
}

// ---------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------

type Polarity = 'higherIsBetter' | 'lowerIsBetter';

function appendFeatureChanges(
    out: VersionChange[],
    { removed, added, renamed }: FeatureComparison,
): void {
    if (removed.length > 0) {
        out.push({
            field: 'features.removed',
            oldValue: removed,
            newValue: [],
            direction: 'REGRESSION',
        });
    }
    if (added.length > 0) {
        out.push({
            field: 'features.added',
            oldValue: [],
            newValue: added,
            direction: 'IMPROVEMENT',
        });
    }
    for (const { from, to } of renamed) {
        out.push({
            field: 'features.renamed',
            oldValue: from,
            newValue: to,
            direction: 'NEUTRAL',
        });
    }
}

function appendDecimalChange(
    out: VersionChange[],
    field: string,
    oldValue: DecimalLike,
    newValue: DecimalLike,
    polarity: Polarity,
): void {
    const oldNum = toNumber(oldValue);
    const newNum = toNumber(newValue);
    if (oldNum === newNum) return;
    const direction = directionFromCmp(newNum - oldNum, polarity);
    out.push({
        field,
        oldValue: oldNum.toFixed(2),
        newValue: newNum.toFixed(2),
        direction,
    });
}

function directionFromCmp(delta: number, polarity: Polarity): VersionChangeDirection {
    if (delta === 0) return 'NEUTRAL';
    const positiveDelta = delta > 0;
    if (polarity === 'higherIsBetter') {
        return positiveDelta ? 'IMPROVEMENT' : 'REGRESSION';
    }
    return positiveDelta ? 'REGRESSION' : 'IMPROVEMENT';
}

function toNumber(v: DecimalLike): number {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return Number(v);
    return v.toNumber();
}

function buildResult(changes: VersionChange[]): DiffResult {
    const nonRegressive = !changes.some((c) => c.direction === 'REGRESSION');
    return { nonRegressive, changes };
}

/**
 * Every key either side carries, compared under one rule.
 *
 * `-1` (unlimited) beats any finite number in both directions; otherwise
 * higher is better. A key missing from one side counts as 0, which is what
 * makes dropping a quota a regression rather than a change nobody sees.
 *
 * "Missing" means the record does not have the key itself. An installation
 * names its own quotas, and nothing stops one being called `constructor` or
 * `toString`: a plain index read answers those from `Object.prototype`, so the
 * side without the quota would compare a *function* against a number — every
 * such addition classified as a regression, and a function written into the
 * persisted `publishedChanges`.
 */
function appendQuotaChanges(
    out: VersionChange[],
    oldQuotas: Record<string, number>,
    newQuotas: Record<string, number>,
): void {
    const at = (quotas: Record<string, number>, key: string): unknown =>
        Object.hasOwn(quotas, key) ? quotas[key] : 0;
    const allKeys = new Set([...Object.keys(oldQuotas), ...Object.keys(newQuotas)]);
    for (const key of allKeys) {
        const oldRaw = at(oldQuotas, key);
        const newRaw = at(newQuotas, key);
        // Identical, whatever shape they are in: no change to report.
        if (oldRaw === newRaw) continue;
        const oldValue = toQuotaNumber(oldRaw);
        const newValue = toQuotaNumber(newRaw);
        // `"100"` against `100` is the same allowance written twice.
        if (oldValue === newValue) continue;
        out.push({
            field: `quotas.${key}`,
            oldValue: reportableQuota(oldRaw, oldValue),
            newValue: reportableQuota(newRaw, newValue),
            direction: directionFromQuotaCmp(oldValue, newValue),
        });
    }
}

/**
 * A quota as a number, whatever shape it arrived in.
 *
 * The type says `number` and the boundary now insists on one, but rows written
 * before it did are still in the database: `quotas` is a JSON column, and the
 * DTO validated only the container. Compared as they stood, `"50"` against
 * `"100"` is a *string* comparison — `'5' > '1'` — so halving an allowance read
 * as an improvement and published with nothing asked. Everything that is not a
 * number is read as one here; what cannot be read is `NaN`, and `"1e999"` reads
 * as `Infinity`. Neither is a number the direction below will call an
 * improvement, and neither may reach the change record — see `reportableQuota`.
 */
function toQuotaNumber(value: unknown): number {
    return readQuotaValue(value) ?? Number.NaN;
}

/**
 * What the change record carries: the number, or the value as it stood.
 *
 * `publishedChanges` is persisted to a JSON column and read back by an
 * operator asking what a version took away. `NaN` and `Infinity` are not JSON
 * values — `JSON.stringify` turns both into `null` — so normalising into the
 * record would have replaced the evidence with nothing, on exactly the rows
 * where somebody needs to see what was really there. The reading is used for
 * the direction; the record keeps the original.
 */
function reportableQuota(raw: unknown, asNumber: number): number | string {
    return Number.isFinite(asNumber) ? asNumber : String(raw);
}

function directionFromQuotaCmp(oldValue: number, newValue: number): VersionChangeDirection {
    // A value that is not a finite number is not evidence of an improvement,
    // and the confirmation an operator has to give is the safe side of not
    // knowing. `Number.isFinite` rather than `!Number.isNaN`, because `"1e999"`
    // reads as `Infinity` and would otherwise beat every allowance there is.
    if (!Number.isFinite(oldValue) || !Number.isFinite(newValue)) return 'REGRESSION';
    if (oldValue === -1 && newValue !== -1) return 'REGRESSION';
    if (newValue === -1 && oldValue !== -1) return 'IMPROVEMENT';
    return newValue > oldValue ? 'IMPROVEMENT' : 'REGRESSION';
}

function appendNullableDecimalChange(
    out: VersionChange[],
    field: string,
    oldValue: DecimalLike | null,
    newValue: DecimalLike | null,
    polarity: Polarity,
): void {
    if (oldValue === null && newValue === null) return;
    if (oldValue === null && newValue !== null) {
        out.push({
            field,
            oldValue: null,
            newValue: toNumber(newValue).toFixed(2),
            direction: polarity === 'lowerIsBetter' ? 'IMPROVEMENT' : 'REGRESSION',
        });
        return;
    }
    if (oldValue !== null && newValue === null) {
        out.push({
            field,
            oldValue: toNumber(oldValue).toFixed(2),
            newValue: null,
            direction: polarity === 'lowerIsBetter' ? 'REGRESSION' : 'IMPROVEMENT',
        });
        return;
    }
    appendDecimalChange(out, field, oldValue as DecimalLike, newValue as DecimalLike, polarity);
}
