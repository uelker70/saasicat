// The add-ons and days of the step a run makes of an add-on on its date — a
// retirement's move, or the switch its tenant took for the end of its term —,
// and what each leaves behind.

import { DECEMBER, JANUARY, NOVEMBER, SIGNING } from './a-change-composed-ahead.js';
import { utc } from './charge-journal.js';
import { ADD_ONS, addOn } from './covered-add-ons.js';

/** The next version of `of`, with `features` at `price` a month. */
export const nextOf = (of, features, price, fields = {}) =>
    addOn(`${of.id}-next`, of.label, features, price, {
        bundleId: of.bundleId,
        version: 2,
        ...fields,
    });
export const DMS_2 = nextOf(ADD_ONS.dms, ['DMS', 'OCR'], 12);
export const SIGNING_2 = nextOf(SIGNING, ['SIGN', 'SEAL'], 8);
export const SCAN = addOn('bv-scan', 'Scan', ['SCAN', 'FAX'], 15);
/** Whole in `ARCHIVE`, as `SCAN` is not. */
export const SCAN_2 = nextOf(SCAN, ['SCAN'], 14);
export const ARCHIVE = addOn('bv-scan-archive', 'Archive', ['SCAN', 'STORE'], 12);
/** All of them, for the catalogue beside the tenant's own. */
export const STEPPED_ON = [DMS_2, SIGNING_2, SCAN, SCAN_2, ARCHIVE];

export const FEBRUARY = utc('2027-02-01');
export const MONTHS = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY];
export const at = (moment) => new Date(`${moment}:00.000Z`);
/** The run a quarter of an hour after the date, the next one, and one nine nights later. */
export const ON_TIME = at('2026-12-01T00:15');
export const NEXT_RUN = at('2026-12-01T00:30');
export const NINE_NIGHTS_LATE = at('2026-12-10T00:15');
/** When a run comes: on time, or nine nights late, with December begun and charged. */
export const COMING = [
    ['on time', ON_TIME],
    ['nine nights late', NINE_NIGHTS_LATE],
];

/** The renewal of the application at `moment`, which opens what has begun and charges it. */
export const renews = (tenant, moment) => {
    tenant.at(moment);
    return tenant.account.renew(moment);
};
/** `tenant` as the run of `moment` finds it, December begun and charged where that is late. */
export async function broughtTo(tenant, moment) {
    if (moment === NINE_NIGHTS_LATE) await renews(tenant, at('2026-12-01T03:00'));
    return tenant;
}
export const cancelled = (booking, canceledEffectiveAt) =>
    Object.assign(booking, { canceledAt: new Date(), canceledEffectiveAt });

export const contractsOf = ({ account }) => [...account.contracts.byId.values()];
export const addOnLinesOf = (contract) =>
    contract.lineItems
        .filter(({ kind }) => kind === 'bundle')
        .map((line) => [line.sourceVersionId, Number(line.priceNet)]);
export const planLineOf = (contract) => contract.lineItems.find(({ kind }) => kind === 'plan');
