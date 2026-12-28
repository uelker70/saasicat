// What the tenant of `nights-around-a-change.js` does while the change they
// scheduled is due, each as its page asks for it: another plan, a return after
// the end, a checkout offer; what each was answered, and what every month costs.

import { HttpException, UnprocessableEntityException } from '@nestjs/common';
import assert from 'node:assert/strict';

import { ACTOR, theReturnOf } from './a-return-beside-a-due-change.js';
import { anOfferBesideADueChange } from './an-offer-beside-a-due-change.js';
import { utc } from './charge-journal.js';

export const DOWN = () => new Error('the store is down');
export const INCOMPLETE = () =>
    new UnprocessableEntityException({
        code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
        message: 'The billing address is not complete yet.',
        params: { missing: ['street', 'city'] },
    });

/** What `account` charges for the periods that begin in each month of `months`. */
export const byMonth = ({ account }, months) =>
    months.map((month) => {
        const cents = account.ledger.rows
            .filter((row) => row.periodStart.toISOString().startsWith(month))
            .reduce((sum, row) => sum + Math.round(Number(row.amountNet) * 100), 0);
        return cents / 100;
    });
export const WINTER = ['2025-12', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
/** What the audit log holds, each as `[action, reason]`. */
export const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [action, changes.reason ?? null]);

/** What `ask` answered: `'made'`, `'scheduled'`, or the status and code it was refused with. */
export async function answerTo(ask) {
    try {
        const { immediate } = await ask();
        return immediate === false ? 'scheduled' : 'made';
    } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        return `${error.getStatus()} ${error.getResponse().code}`;
    }
}

/**
 * Chooses `plan` at `moment` as its page does, which asks again where something
 * moved, and answers what each click came to. `breaks(tenant)` has something
 * fail for the first of them.
 */
export const chooses = (plan, billingCycle, moment, { breaks = null } = {}) => [
    moment,
    async (tenant) => {
        breaks?.(tenant);
        const answers = [];
        do {
            answers.push(await answerTo(() => tenant.change(plan, billingCycle)));
        } while (answers.at(-1) === '409 SUBSCRIPTION_CHANGED' && answers.length < 3);
        return answers;
    },
];
export const REFUSED = ['503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN'];
export const AFTER_IT = ['409 SUBSCRIPTION_CHANGED', 'made'];

/** Ends the subscription on `day`, declared at `moment`, a day no route names while the change is due. */
export const endsOn = (moment, day) => [
    moment,
    ({ account: { subscription }, freeze }) => {
        Object.assign(subscription, { canceledAt: new Date(), canceledEffectiveAt: utc(day) });
        return freeze.endOnCancellation('t1');
    },
];

/**
 * Comes back to a year of BUSINESS as the page does, once `breaks(tenant)`
 * had something fail; `compares: false` is a page that names no amount.
 */
export const comesBack = (moment, { breaks = null, compares = true } = {}) => [
    moment,
    async (tenant) => {
        const { service, audited } = await theReturnOf(tenant);
        const choice = {
            plan: 'BUSINESS',
            billingCycle: 'YEARLY',
            planVersionId: tenant.onSale('BUSINESS'),
        };
        const { dueNet } = await service.preview('t1', choice, new Date());
        breaks?.(tenant);
        const before = await tenant.stands();
        const shown = compares ? { expectedDueNet: dueNet } : {};
        const answer = await answerTo(() =>
            service.takeOut('t1', { ...choice, ...shown }, ACTOR, new Date()),
        );
        return { answer, untouched: isDeepEqual(await tenant.stands(), before), audited };
    },
];

/** Concludes a new offer of STANDARD by the month, once `breaks(tenant)` had something fail. */
export const concludes = (moment, breaks = null) => [
    moment,
    async (tenant) => {
        const offered = await anOfferBesideADueChange(tenant);
        breaks?.(tenant);
        const before = await tenant.stands();
        const answer = await answerTo(() => offered.concludes());
        const untouched = isDeepEqual(await tenant.stands(), before);
        return { answer, untouched, status: offered.statusOf(), owed: offered.owed };
    },
];

function isDeepEqual(one, other) {
    try {
        assert.deepEqual(one, other);
        return true;
    } catch {
        return false;
    }
}
