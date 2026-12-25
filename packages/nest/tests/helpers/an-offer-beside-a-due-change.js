// A checkout offer concluded for the tenant of `a-change-through-its-routes.js`,
// over the stores its account, its contracts and the run that makes its
// scheduled changes keep: the offer service, its pricing and the return service
// are the platform's own. The application starts the subscription again in
// `within`, and brings the account up to date once the conclusion has committed.

import { initialPeriodWindow } from '../../dist/billing/index.js';
import { startsAgain, theReturnOf } from './a-return-beside-a-due-change.js';
import { CATALOG, buildOfferService, fakeOfferRepo } from './checkout-catalogue.js';
import { chargedFor } from './nights-around-a-change.js';

/**
 * An open offer of `plan` in `billingCycle` for `tenant`, valid until
 * `validUntil`, and `concludes(options)`, which concludes it now: what the
 * account held as the application began to write is then in `owed`. `services`
 * replaces services the offer service is built with.
 */
export async function anOfferBesideADueChange(
    tenant,
    { plan = 'STANDARD', billingCycle = 'monthly', validUntil = null, ...services } = {},
) {
    const { account, contracts, platform, ports, transactions } = tenant;
    const repo = fakeOfferRepo();
    const { service: returns } = await theReturnOf(tenant);
    const { service } = buildOfferService({
        repo,
        catalog: CATALOG,
        plans: {
            ...platform.plans,
            findByKey: async (planKey) => ({ id: `plan-${planKey}`, planKey, label: planKey }),
        },
        bundles: platform.bundles,
        contracts,
        transactions,
        subscribers: platform.subscriberService,
        subscriptionUsage: ports.usage,
        bookings: platform.bookings,
        returns,
        subscriptionRows: { findByTenantIdLocked: async () => ({ ...account.subscription }) },
        ...services,
    });
    const offer = await service.create({ planKey: plan, billingCycle, validUntil });
    const owed = [];
    return {
        offer,
        owed,
        statusOf: () => repo.rows.get(offer.id).status,
        concludes(options = {}) {
            const now = new Date();
            const cycle = billingCycle.toUpperCase();
            const { start: periodStart, end: periodEnd } = initialPeriodWindow(now, cycle, 'UTC');
            return service.conclude(
                offer.id,
                { tenantId: 't1', effectiveFrom: now, ...options },
                async () => {
                    owed.push(chargedFor(account));
                    await startsAgain(account)('t1', {
                        planId: plan,
                        planVersionId: offer.planVersionId,
                        cycle,
                        periodStart,
                        periodEnd,
                        timeZone: 'UTC',
                    });
                },
            );
        },
    };
}
