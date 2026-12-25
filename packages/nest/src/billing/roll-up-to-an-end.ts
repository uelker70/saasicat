/** What a row says about an end that is over, for a roll that comes after it. */
export interface EndToRollUpTo {
    /** When it took effect. */
    readonly endsAt: Date;
    /** When it was declared, or null where the row does not say. */
    readonly declaredAt: Date | null | undefined;
    /** Where the window of the row ends, or null for a row without one. */
    readonly windowEnd: Date | null;
    /** When a scheduled plan change is due, null for none; undefined where nobody said. */
    readonly pendingEffectiveAt: Date | null | undefined;
}

/**
 * The moment whose period a row left before its end is rolled to — the last one
 * before the end — or null where the row stays where it is.
 *
 * It is rolled only where a job on time would have written the same periods:
 *
 * - The end was declared while the window of the row still ran. One declared
 *   later, or made at once, may have a credit reckoned from what was charged by
 *   then, and a period charged afterwards would stand beside it.
 * - No plan change was due before the end. The run that makes it opens the last
 *   period itself, also after the end, and charges those from its date at its
 *   price; rolled meanwhile, they would stand at the price it replaces wherever
 *   the account does not wait for that run.
 *
 * Where nobody says, it stays: a late job may charge less than one on time, and
 * never more.
 *
 * An add-on's own move to another version is no such reason. Where the run that
 * makes it did not come before the end either, the booking is charged at the
 * version it ran on by a job on time as well (`SC-BUN-050`, `SC-BUN-081`), and
 * that run clears what was scheduled, so the row could not say it for long.
 */
export function momentToRollUpTo({
    endsAt,
    declaredAt,
    windowEnd,
    pendingEffectiveAt,
}: EndToRollUpTo): Date | null {
    if (!declaredAt || windowEnd === null || declaredAt >= windowEnd) return null;
    if (pendingEffectiveAt === undefined) return null;
    if (pendingEffectiveAt !== null && pendingEffectiveAt < endsAt) return null;
    return new Date(endsAt.getTime() - 1);
}
