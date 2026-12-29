// What the tenant of `a-change-through-its-routes.js` reads before a click and
// what the account takes at it, both in cents, at the same instant. Each click
// that went through is kept on `tenant.clicks`, and what each page named, also
// before a click that was asked again, on `tenant.pages`.

import { ACTOR, theReturnOf } from './a-return-beside-a-due-change.js';
import { endsAtOnceUnder } from './an-end-under-a-withdrawal.js';

const cents = (amount) => Math.round(Number(amount) * 100);
const day = (moment) => new Date(moment).toISOString().slice(0, 10);

/**
 * `take(tenant, page)` once `looks(tenant)` has read its page: what it asks for
 * now, less what it credits, and what it still charges for the time before.
 */
const readThenDone = (looks, take) => async (tenant) => {
    const { rows } = tenant.account.ledger;
    const page = await looks(tenant);
    const { openPeriods, blockers = [] } = page;
    const now =
        cents(page.dueNet ?? 0) +
        cents(page.earlierContractNet ?? 0) -
        cents(page.creditToAccountNet ?? page.creditNet ?? 0);
    const open = cents(openPeriods?.net ?? 0);
    const reads = [now / 100, open / 100];
    tenant.pages ??= [];
    tenant.pages.push(reads);
    const before = rows.length;
    const answer = await take(tenant, page);
    tenant.clicks ??= [];
    tenant.clicks.push({
        blockers,
        shown: now + open,
        booked: rows.slice(before).reduce((sum, { amountNet }) => sum + cents(amountNet), 0),
        reads,
        since: openPeriods && [day(openPeriods.from), day(openPeriods.until)],
        addOns: openPeriods?.addOns ?? null,
    });
    return answer;
};

export const takes = (plan, cycle = 'MONTHLY') =>
    readThenDone(
        (tenant) => tenant.previewOfTheRoute(plan, cycle),
        (tenant) => tenant.change(plan, cycle),
    );

export const takesTheOffer = readThenDone(
    (tenant) => tenant.offer(),
    (tenant) => tenant.takeTheOffer(),
);

/** Ends the subscription, or its first add-on, for a feature withdrawn since 5 December. */
export const endsAtOnce = ({ endsAddOn = false } = {}) =>
    readThenDone(
        (tenant) => {
            tenant.withdrawal ??= endsAtOnceUnder(tenant, {
                featureKey: endsAddOn ? 'DMS' : 'EXPORT',
                endsAddOn,
                from: new Date('2026-12-05T00:00:00.000Z'),
            });
            return tenant.withdrawal.showsIt();
        },
        (tenant) => tenant.withdrawal.endsIt(),
    );

/** Books `version`, at what the booking dialog named. */
export const books = (version) =>
    readThenDone(
        (tenant) => tenant.previewOfBooking(version),
        (tenant) => tenant.book(version),
    );

/** Undoes the cancellation of the booking of `version`, at what its row in the list named. */
export const undoesTheEndOf = (version) =>
    readThenDone(
        (tenant) => tenant.offerToUndoTheEndOf(version),
        (tenant) => tenant.undoesTheEndOf(version),
    );

/** Comes back to `plan`, at the amount its page named. */
export const returnsTo = (plan, billingCycle) => async (tenant) => {
    const { service } = await theReturnOf(tenant);
    const choice = { plan, billingCycle, planVersionId: tenant.onSale(plan) };
    return readThenDone(
        async () => {
            const { dueNet, earlierContractNet, openPeriods, blockers } = await service.preview(
                't1',
                choice,
                new Date(),
            );
            return { dueNet, earlierContractNet, openPeriods, blockers };
        },
        (_tenant, { dueNet }) =>
            service.takeOut('t1', { ...choice, expectedDueNet: dueNet }, ACTOR, new Date()),
    )(tenant);
};
