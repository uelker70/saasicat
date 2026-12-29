// The tenant of `a-change-through-its-routes.js` from November to February, on
// STANDARD by the month with an add-on beside it, while steps of the plan and of
// the add-on fall due: a change or a switch they scheduled, or the move of a
// retired version. The platform's jobs come on the days a test names, in the
// order it names; the renewal comes on the first and the 16th of each month.

import { END_AT_ONCE, aTenantChangingItsPlan } from './a-change-through-its-routes.js';
import { answerTo } from './a-choice-beside-a-due-change.js';
import { utc } from './charge-journal.js';
import { addOn } from './covered-add-ons.js';

const MINUTE = 60_000;

export const STANDARD_3 = 'pv-standard-3';
/** At 52 like the one before, with DMS. */
export const STANDARD_5 = 'pv-standard-5';
export const BUSINESS = 'pv-business';
export const ECO = 'pv-eco';

const dms = (version, net, features = ['DMS']) =>
    addOn(`bv-dms-${version}`, 'DMS', features, net, { bundleId: 'b-dms', version });
export const DMS = dms(1, 15);
export const DMS_10 = dms(2, 10);
export const DMS_20 = dms(3, 20);
export const DMS_20_OCR = dms(4, 20, ['DMS', 'OCR']);
export const DMS_30 = dms(5, 30, ['DMS', 'OCR', 'SIGN']);
/** Holds DMS whole, and more. */
export const PLUS = addOn('bv-plus', 'Plus', ['DMS', 'SIGN'], 25);

const store = (version, net, besideBusiness) =>
    addOn(`bv-store-${version}`, 'Store', ['STORE'], net, {
        bundleId: 'b-store',
        version,
        pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: `${besideBusiness}.00` }],
    });
export const STORE = store(1, 5, 3);
export const STORE_6 = store(2, 6, 4);

const pack = (version, net, features) =>
    addOn(`bv-pack-${version}`, 'Pack', features, net, { bundleId: 'b-pack', version });
export const PACK = pack(1, 10, ['PACK']);
/** Includes DMS, which the version before it does not. */
export const PACK_13 = pack(2, 13, ['PACK', 'DMS']);

const SOLD = [DMS, DMS_10, DMS_20, DMS_20_OCR, DMS_30, PLUS, STORE, STORE_6, PACK, PACK_13];
const PLAN_OF = { [STANDARD_3]: 'STANDARD', [BUSINESS]: 'BUSINESS', [ECO]: 'ECO' };

/** The tenant's own change to `version`, scheduled for `on`. */
export const planChange = (version, on) => ({
    on,
    dueOn: (tenant) => tenant.schedule({ plan: PLAN_OF[version], names: version, at: utc(on) }),
});
/** The move of their retired plan version onto `version`, told for `on`. */
export const planMove = (version, on) => ({
    on,
    dueOn: (tenant) => tenant.tellsOfTheRetirement('pv-standard', version, utc(on)),
});
/** The switch of the add-on `from` to `to` they took for the end of its term, on `on`. */
export const switchOf = (from, to, on) => ({
    on,
    addOn: from,
    dueOn: (tenant) =>
        Object.assign(tenant.bookingOn(from), {
            pendingBundleVersionId: to.id,
            pendingVersionEffectiveAt: utc(on),
            pendingAgreement: null,
        }),
});
/** The move of the add-on `from`, retired for `to`, told for `on`. */
export const moveOf = (from, to, on) => ({
    on,
    addOn: from,
    dueOn: (tenant) => tenant.tellsOfTheAddOns(from, to, utc(on)),
});

const JOBS = {
    'the change': (tenant) => tenant.run(new Date()),
    'the move of the plan': (tenant) => tenant.runsTheMoves(new Date()),
    'the move of the add-on': (tenant) => tenant.runsTheMovesOfAddOns(new Date()),
    'the switch of the add-on': (tenant) => tenant.runsTheSwitchesOfAddOns(new Date()),
};
export const [CHANGE, MOVE, ADD_ON_MOVE, ADD_ON_SWITCH] = Object.keys(JOBS);
/** The orders the jobs are met in; the platform's own comes in between the application's. */
export const ORDERS = {
    'the plan first': [CHANGE, MOVE, ADD_ON_MOVE, ADD_ON_SWITCH],
    'the add-on first': [ADD_ON_SWITCH, ADD_ON_MOVE, MOVE, CHANGE],
    'the platform’s jobs, then the application’s': [MOVE, ADD_ON_MOVE, ADD_ON_SWITCH, CHANGE],
};

/**
 * Has every attempt at `step` fail until it is healed: `'change'`, `'move'`,
 * `'add-on move'` or `'add-on switch'`. An end at once is none of them, and is made.
 */
const FAILS_AT = {
    change: 'beforeTheLock',
    move: 'beforeAMoveLocks',
    'add-on move': 'beforeAnAddOnMoveLocks',
    'add-on switch': 'beforeAnAddOnSwitchLocks',
};
export const failing = (step) => (tenant) =>
    tenant[FAILS_AT[step]]((_attempt, who) => {
        if (who === END_AT_ONCE) return;
        throw new Error('the store is down');
    });
export const healed = (step) => (tenant) => tenant[FAILS_AT[step]](null);

/** Every job of `runs` begun at one moment, as two instances of an application begin them. */
export const runsAtOnce = (runs) => (tenant) => Promise.all(runs.map((job) => JOBS[job](tenant)));

/** Has the account fail the next `times` it is written. */
export const accountFails = (times) => (tenant) => {
    const { ledger } = tenant.account;
    const write = ledger.recordCharges;
    let left = times;
    ledger.recordCharges = async (...charges) => {
        if (left-- > 0) throw new Error('the account cannot be written');
        return write.apply(ledger, charges);
    };
};

/** Every job of the platform and the application, in the order `runs`. */
export async function runsEveryJob(tenant, runs = ORDERS['the plan first']) {
    for (const job of runs) await JOBS[job](tenant);
}

/**
 * That tenant until the end of February, with `due` told or scheduled on 15 and
 * 16 November, the jobs of `runs` on each day of `runsOn`, and `steps` taken at
 * their moments: `[moment, (tenant) => …]`. What each step answered is in
 * `answers`, in their order. `prepare(tenant)` runs before anything is due, and
 * `options` are those of the tenant.
 */
export async function throughFebruary(
    t,
    { due, runsOn = [], runs, steps = [], prepare = () => {}, options = {} },
) {
    const booked = [...new Set(due.flatMap((one) => (one.addOn ? [one.addOn] : [])))];
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        addOns: booked,
        ...options,
        alsoSold: [...SOLD, ...(options.alsoSold ?? [])],
    });
    tenant.versionOn = (booking) => SOLD.find(({ id }) => id === booking.bundleVersionId);
    prepare(tenant);
    tenant.at(utc('2026-11-15'));
    for (const one of due) await one.dueOn(tenant);
    const answers = [];
    const timeline = [
        ...runsOn.flatMap((day) =>
            // What waited for a job that came after its own is made a quarter of an hour later.
            ['00:10', '00:25'].map((time) => [`${day}T${time}`, (one) => runsEveryJob(one, runs)]),
        ),
        ...['2026-12', '2027-01', '2027-02'].flatMap((month) =>
            ['01', '16'].map((day) => [
                `${month}-${day}T03:00`,
                ({ account }) => account.renew(new Date()),
            ]),
        ),
        ...steps.map(([moment, step]) => [
            moment,
            async (one) => void answers.push(await step(one)),
        ]),
    ].sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(new Date(`${moment}:00.000Z`));
        await step(tenant);
    }
    return { ...tenant, answers };
}

/**
 * What `click(tenant)` answered each time it was asked: again a minute later, as
 * whoever read the page anew does, where something moved.
 */
export async function asked(tenant, click) {
    const answers = [];
    do {
        if (answers.length > 0) tenant.at(new Date(Date.now() + MINUTE));
        answers.push(await answerTo(() => click(tenant)));
    } while (answers.at(-1).endsWith('_CHANGED') && answers.length < 4);
    return answers;
}
