// The tenant of `a-change-through-its-routes.js` through the winter in which its
// plan's version is retired: on STANDARD at 49 since November 2026, told in
// November what replaces it and from when. The runs come at a quarter past
// midnight on the first of each month and once more on the 20th of January and
// February, the renewal three hours after them, and what the tenant does falls in between.

import { utc } from './charge-journal.js';
import { DECEMBER, JANUARY } from './a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './a-change-through-its-routes.js';
import { askedAgainWhereItMoved } from './nights-around-a-change.js';

export const FEBRUARY = utc('2027-02-01');
export const at = (moment) => new Date(`${moment}:00.000Z`);

const NIGHTS = ['2026-12-01', '2027-01-01', '2027-01-20', '2027-02-01', '2027-02-20'];
const MINUTE = 60_000;
const NEVER = '9999';

/** What becomes of the retirement's move. */
export const MOVES = {
    'is made on its date': () => {},
    /** The store fails at every attempt before `heals`. */
    'fails each time': (tenant, { heals }) =>
        tenant.beforeAMoveLocks(() => {
            if (new Date().toISOString() < heals) throw new Error('the store is down');
        }),
    /** Nobody can remove this cause: the replacement takes no bookings any more. */
    'finds a replacement nobody can book': ({ ports: { writes } }, { replacement }) => {
        const { changePlanImmediate } = writes;
        writes.changePlanImmediate = async (tenantId, input, tx) =>
            input.quotedPlanVersionId === replacement
                ? { claimed: false }
                : changePlanImmediate(tenantId, input, tx);
    },
};

/** Every run that makes what is due, in the order the host starts them. */
export async function allRuns(tenant) {
    const now = new Date();
    await tenant.runsTheMoves(now);
    await tenant.run(now);
    await tenant.runsTheMovesOfAddOns(now);
    await tenant.runsTheSwitchesOfAddOns(now);
}

/**
 * That tenant after the winter. `replacement` takes the place of its version
 * from `from` on, and `move` says what becomes of it (`MOVES`). `told` are the
 * other steps scheduled in November, and `steps` what the tenant does:
 * `[moment, (tenant) => …]`, asked again a minute later where something moved.
 * `renewsFrom` is the night the renewal job works from, and `runsFrom` the one
 * the platform's runs do.
 */
export async function aWinter(
    t,
    {
        replacement,
        from = DECEMBER,
        move = 'fails each time',
        heals = NEVER,
        addOns = [],
        tenant: options = {},
        told = [],
        steps = [],
        renewsFrom = DECEMBER,
        runsFrom = DECEMBER,
    },
) {
    const tenant = await aTenantChangingItsPlan(t, { addOns, heals: true, ...options });
    MOVES[move](tenant, { heals, replacement });
    tenant.at(at('2026-11-16T00:00'));
    await tenant.tellsOfTheRetirement('pv-standard', replacement, from);
    for (const tells of told) await tells(tenant);

    const moments = [
        ...steps.map(([moment, take]) => [moment, () => asksAgain(tenant, moment, take)]),
        ...NIGHTS.flatMap((night) => [
            ...(utc(night) >= runsFrom ? [[`${night}T00:15`, () => allRuns(tenant)]] : []),
            ...(utc(night) >= renewsFrom
                ? [[`${night}T03:00`, () => tenant.account.renew(new Date())]]
                : []),
        ]),
    ].sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, happens] of moments) {
        tenant.at(at(moment));
        await happens();
    }
    return tenant;
}

function asksAgain(tenant, moment, take) {
    let asked = 0;
    return askedAgainWhereItMoved(tenant, () => {
        tenant.at(new Date(at(moment).getTime() + asked * MINUTE));
        asked += 1;
        return take(tenant);
    });
}

/** What the periods that begin in each of the four months from November on cost. */
export function byMonth({ account: { ledger } }) {
    return ['2026-11', '2026-12', '2027-01', '2027-02'].map((month) => {
        const cents = ledger.rows
            .filter(({ periodStart }) => periodStart.toISOString().startsWith(month))
            .reduce((sum, { amountNet }) => sum + Math.round(Number(amountNet) * 100), 0);
        return cents / 100;
    });
}

/** The day each booking ended on, by its version. */
export const endsOf = ({ account: { bookings } }) =>
    Object.fromEntries(
        bookings
            .filter(({ canceledEffectiveAt }) => canceledEffectiveAt)
            .map(({ bundleVersionId, canceledEffectiveAt }) => [
                bundleVersionId,
                canceledEffectiveAt.toISOString().slice(0, 10),
            ]),
    );

/** Schedules another plan for `on`, as the tenant did in November. */
export const schedulesFor = (on, plan, names, cycle) => (tenant) =>
    tenant.schedule({ plan, names, at: on, cycle });
/** The add-on `from` moves to `to` on `on`, which the tenant chose in November. */
export const switchesTheAddOn = (from, to, on) => (tenant) =>
    void Object.assign(tenant.bookingOn(from), {
        pendingBundleVersionId: to.id,
        pendingVersionEffectiveAt: on,
        pendingAgreement: null,
    });
export { DECEMBER, JANUARY };

/** The subscription ends on 1 February, and what is booked beside it with it, as the end is recorded. */
export const ENDS_IN_FEBRUARY = [
    [
        '2027-01-10T09:00',
        async ({ account, freeze }) => {
            Object.assign(account.subscription, {
                canceledAt: new Date(),
                canceledEffectiveAt: FEBRUARY,
            });
            await freeze.endOnCancellation('t1');
        },
    ],
    [
        '2027-02-01T12:00',
        async ({ account }) => {
            for (const booking of account.bookings.filter((one) => !one.canceledEffectiveAt)) {
                Object.assign(booking, { canceledAt: FEBRUARY, canceledEffectiveAt: FEBRUARY });
            }
        },
    ],
];
