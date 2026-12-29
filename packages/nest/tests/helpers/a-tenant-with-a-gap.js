// The tenant of `a-change-through-its-routes.js` on STANDARD at 49 a month with
// Warehouse at 5, for whom a step of the plan or of Warehouse is due on 1
// December 2026, and whose contract runs out while the subscription runs on: how
// each kind of step is announced and made, and what the account then holds. The
// routes, the runs and the account are the platform's own.

import { planPricedFrom } from '@saasicat/core';

import { DECEMBER, WAREHOUSE } from './a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './a-change-through-its-routes.js';
import { addOn } from './covered-add-ons.js';

/** What Warehouse is retired for: 8 a month beside STANDARD. */
export const WAREHOUSE_2 = addOn('bv-warehouse-2', 'Warehouse', ['WAREHOUSE', 'OCR'], 8, {
    bundleId: 'b-bv-warehouse',
    version: 2,
});
const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02'];
export const ON_THE_DATE = '2026-12-01T00:15';

export const at = (moment) => new Date(`${moment}:00.000Z`);
/** Books `version` whatever is due, so what a late run then finds booked is known. */
export const books = (version) => (tenant) => tenant.booksPastWhatIsDue(version);
export const cancels = (version) => (tenant) => tenant.endsAddOn(version);

/** How each kind of step comes due, on 1 December unless told otherwise, and the run that makes it. */
const DUE = {
    'the move': {
        announce: (tenant, on) => tenant.tellsOfTheRetirement('pv-standard', 'pv-business', on),
        run: (tenant) => tenant.runsTheMoves(new Date()),
    },
    'a change they scheduled': {
        announce: (tenant, on) =>
            tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: on }),
        run: (tenant) => tenant.run(new Date()),
    },
    'the move of Warehouse': {
        announce: (tenant, on) => tenant.tellsOfTheAddOns(WAREHOUSE, WAREHOUSE_2, on),
        run: (tenant) => tenant.runsTheMovesOfAddOns(new Date()),
    },
};

/** The contract in force runs out now, and the subscription runs on. */
export async function losesTheContract({ account }) {
    const now = new Date();
    const running = await account.contracts.findActiveByTenantId('t1', new Date(now.getTime() - 1));
    await account.contracts.terminate(running.id, {
        tenantId: 't1',
        effectiveUntil: now,
        status: 'terminated',
    });
}

/**
 * That tenant, with `due` on `dueOn`, made by the runs at `runs`, whose contract
 * runs out at each moment of `lost`; `steps` are taken beside it, and each month
 * is renewed on its first. `options` are those of the tenant.
 */
export async function aTenantWithAGap(
    t,
    {
        due = 'the move',
        dueOn = DECEMBER,
        addOns = [WAREHOUSE],
        lost,
        steps = [],
        runs,
        options = {},
    },
) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: [WAREHOUSE_2, ...addOns],
        ...options,
    });
    await DUE[due].announce(tenant, dueOn);
    const renews = ({ account }) => account.renew(new Date());
    const timeline = [
        ...lost.map((moment) => [moment, losesTheContract]),
        ...steps,
        ...runs.map((moment) => [moment, DUE[due].run]),
        ...MONTHS.slice(1).map((month) => [`${month}-01T03:00`, renews]),
        ['2027-02-28T00:00', renews],
    ].sort(([one], [other]) => one.localeCompare(other));
    for (const [moment, step] of timeline) {
        tenant.at(at(moment));
        await step(tenant);
    }
    return tenant;
}

/** What the account charges for the add-ons, beside `chargedFor` for all of it. */
export const OF_THE_ADD_ONS = ({ source }) => source === 'bundle';

/**
 * What the account holds for each month, by when a period begins in `timeZone`,
 * of the entries `of` takes.
 */
export function chargedFor({ account }, { of = () => true, timeZone = 'UTC' } = {}) {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone });
    return MONTHS.map(
        (month) =>
            account.ledger.rows
                .filter((row) => day.format(row.periodStart).startsWith(month) && of(row))
                .reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0) / 100,
    );
}

/** The day the last contract says its plan is priced from, as its confirmation names it. */
export async function pricedFrom({ account }) {
    const contracts = await account.contracts.list({ tenantId: 't1' });
    const last = contracts.reduce((a, b) => (b.effectiveFrom > a.effectiveFrom ? b : a));
    return (planPricedFrom(last) ?? last.effectiveFrom).toISOString().slice(0, 16);
}
