// Which add-ons a scheduled change of plan, or a retirement's move, ends, and
// when each of them does. A run may make it days after its date, and the
// tenant may have booked in between: beside the plan they were still on, though
// from the date the new one counts. So the add-ons are weighed in the order
// they came: first those that ran on the date, against the new plan, and then
// each booking made since, in its turn and at its own moment. An add-on booked
// later holds nothing before it began: until then the tenant had only the other
// one, and owes it for those days. From then on it holds what it includes, and
// that ends then, or it would be paid for twice.
//
// Where another step is due after this one that takes the subscription onto a
// version of its own, a booking made from its date on counts beside that
// version. This step leaves it alone, and the later one weighs it, at its own
// target (`until`).
//
// One thing is read as it stands at the run: an add-on cancelled or ended since
// the date holds nothing, though it did on the date. Another that only it held
// then runs on, or ends with a later booking. Ended from the date after all, the
// tenant would be left without either once the first is gone.

import type { AddOnEnding } from '@saasicat/core';

import {
    runningAt,
    type PricedBeside,
    type Running,
    type RunningAtSources,
} from './add-ons-running-at.js';
import { compareBookingIds } from './booking-id-order.js';
import {
    addOnsABookingEnds,
    addOnsAChangeEnds,
    addOnsADateEnds,
} from './coverage-by-todays-names.js';

/** An add-on the change ends, what holds it, and when it ends. */
export interface AddOnEndingAt extends AddOnEnding<Running> {
    readonly endsAt: Date;
}

/** A change as it takes effect at `at`, with the bookings that run then or began since. */
export interface ScheduledChangeWeighed {
    readonly subscription: PricedBeside;
    readonly target: { readonly features: readonly string[] };
    /** A change of rhythm alone keeps the version, and ends nothing. */
    readonly keepsVersion: boolean;
    readonly at: Date;
    /**
     * The date of the next step that is due and leads to another version, which
     * weighs the bookings made from then on itself; null or left out where none is.
     */
    readonly until?: Date | null;
    readonly running: readonly Running[];
}

/**
 * The add-ons `change` ends, in the order they end: at its moment those the
 * target and the add-ons that ran then hold whole (`addOnsAChangeEnds`), and at
 * the moment of each booking made since, before `until`, what that booking ends
 * (`endedByABooking`). Weighed before its moment, or at it, no booking was made
 * since, and it is the first alone.
 */
export async function addOnsAScheduledChangeEnds(
    sources: RunningAtSources,
    { subscription, target, keepsVersion, at, until = null, running }: ScheduledChangeWeighed,
): Promise<AddOnEndingAt[]> {
    if (keepsVersion) return [];
    const ranThen = running.filter(({ startedAt }) => startedAt <= at);
    const endings: AddOnEndingAt[] = addOnsAChangeEnds(sources.standingNames, {
        target,
        keepsVersion,
        running: ranThen,
    }).map((ending) => ({ ...ending, endsAt: at }));
    const begun = new Set(ranThen.map(idOf));
    const ended = new Set(endings.map(({ addOn }) => idOf(addOn)));
    const bookedSince = running
        .filter((one) => !begun.has(idOf(one)) && (until === null || one.startedAt < until))
        .sort(inTheOrderBooked);
    for (const { subscriptionBundleId: id, startedAt } of bookedSince) {
        const runningThen = await runningAt(sources, { subscription, at: startedAt });
        const booked = runningThen.find((one) => idOf(one) === id);
        begun.add(id);
        if (!booked) continue;
        const beside = runningThen.filter(
            (one) => one !== booked && begun.has(idOf(one)) && !ended.has(idOf(one)),
        );
        for (const ending of endedByABooking(sources, target, booked, beside)) {
            ended.add(idOf(ending.addOn));
            endings.push({ ...ending, endsAt: startedAt });
        }
    }
    return endings;
}

/**
 * What `booked`, made beside the add-ons `beside`, ends where the plan was
 * `target` already: itself, where that plan and those add-ons hold it whole,
 * since it would have been refused; else those it is the occasion to hold whole
 * (`addOnsABookingEnds`). One cancelled since ends none: it is gone on a day of
 * its own, and what ended because of it would be missing from then.
 */
function endedByABooking(
    { standingNames }: RunningAtSources,
    target: ScheduledChangeWeighed['target'],
    booked: Running,
    beside: readonly Running[],
): AddOnEnding<Running>[] {
    const itself = addOnsADateEnds(standingNames, { plan: target, due: [booked], staying: beside });
    if (itself.length > 0 || booked.cancelled) return itself;
    return addOnsABookingEnds(standingNames, { plan: target, added: booked, running: beside });
}

const idOf = ({ subscriptionBundleId }: Running): string => subscriptionBundleId;

function inTheOrderBooked(a: Running, b: Running): number {
    return a.startedAt.getTime() - b.startedAt.getTime() || compareBookingIds(idOf(a), idOf(b));
}
