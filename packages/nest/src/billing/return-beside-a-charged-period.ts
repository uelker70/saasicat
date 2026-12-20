// Where a tenant whose subscription ended may not go yet: the period it was
// last charged for still runs, a rest of it still costs something, and the
// plan or the rhythm chosen is a lower or a shorter one (`SC-PRIC-121`). The
// unused rest is set off against the new period once and the excess is never
// paid out (`SC-PRIC-116`), so a cheaper period begun inside a dearer one
// would lose the customer what it is worth, and give it a way out of a term
// it agreed to that a plan change does not give it.
//
// Which way the change goes is the plan change's own answer
// (`plan-change-direction.ts`): what waits there for the term to end waits
// here for the period charged to end. The same plan in a longer rhythm costs
// no less and waits for nothing. Whether the plan of that period can be taken
// out again at all, without which nothing waits, is the return's own question
// (`SubscriptionReturnService`).

import { ConflictException } from '@nestjs/common';
import {
    TENANT_ACCESS_ERROR_CODES,
    addDaysToDay,
    daysAround,
    type BillingCycle,
    type PlanCatalog,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import type { ChargedPeriodRunning } from './charges/period-set-off.js';
import { cycleDirectionOf, planDirectionOf } from './plan-change-direction.js';

/** The plan and the rhythm a tenant would come back on. */
export interface PlanInARhythm {
    readonly plan: string;
    readonly billingCycle: BillingCycle;
}

/** The refusal, as a blocker of a preview lists it and as the write answers it. */
export type ChargedPeriodRefusal = ReturnType<typeof chargedPeriodRefusal>;

/**
 * Why `chosen` waits while `charged` runs, or null where it does not.
 * The day named is the first on which it waits at no hour.
 */
export function refusalBesideAChargedPeriod(
    charged: ChargedPeriodRunning,
    chosen: PlanInARhythm,
    catalog: PlanCatalog,
    timeZone: string,
): ChargedPeriodRefusal | null {
    const goesLower = planDirectionOf(catalog, charged.plan, chosen.plan) === 'DOWN';
    const goesShorter = cycleDirectionOf(charged.billingCycle, chosen.billingCycle) === 'SHORTER';
    return goesLower || goesShorter ? chargedPeriodRefusal(charged.endsAt, timeZone) : null;
}

function chargedPeriodRefusal(endsAt: Date, timeZone: string) {
    const params = { availableFrom: addDaysToDay(daysAround(endsAt, timeZone).until, 1) };
    const { code, message } = codedError(
        TENANT_ACCESS_ERROR_CODES.TENANT_RETURN_CHARGED_PERIOD_RUNS,
        params,
    );
    return { code, message, params, dayParams: ['availableFrom'] };
}

/** `refusal` as a return and a conclusion are answered with it. */
export function refusedBesideAChargedPeriod(refusal: ChargedPeriodRefusal): ConflictException {
    return new ConflictException(refusal);
}
