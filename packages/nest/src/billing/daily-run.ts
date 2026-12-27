// How long something that is due is left to a run the application makes.

const DAY_MS = 86_400_000;

/**
 * Applications commonly make such a run once a day, so what came due since the
 * last one is no finding; the second day is for a run that failed.
 */
const DAYS_LEFT_TO_A_RUN = 2;

/** Whether a run made once a day should have dealt by `now` with what is due since `since`. */
export function isPastADailyRun(since: Date, now: Date): boolean {
    return now.getTime() - since.getTime() >= DAYS_LEFT_TO_A_RUN * DAY_MS;
}
