// A checkout offer concluded for the tenant of `helpers/subscription-return.js`,
// over the database its return and its deletion run on.

import { buildOfferService, fakeOfferRepo } from './checkout-catalogue.js';
import { ENDED, SUBSCRIPTION, TENANT } from './subscription-return.js';
import { RUN } from './tenant-deletion.js';

/** The offer's contract, in force from the moment the application concludes it. */
export const concludedFor = (at) => ({ tenantId: TENANT, effectiveFrom: at });

/**
 * An offer service over `tenant`'s database, concluding with its subscriber
 * and its contract store, taking it back through its return service and
 * reading its subscription row, and an open offer of `planKey` in
 * `billingCycle`, naming the add-on versions `bundleVersionIds` and
 * `promoCode`; `services` replaces others the offer service is built with. The offer store takes a consume back with
 * the transaction it ran on, and `keptAs` is how the service reaches it.
 */
export async function anOfferFor(
    tenant,
    {
        planKey = 'STANDARD',
        billingCycle = 'monthly',
        bundleVersionIds = [],
        promoCode,
        keptAs = (repo) => repo,
        ...services
    } = {},
) {
    const repo = fakeOfferRepo();
    const consume = repo.consume.bind(repo);
    repo.consume = async (id, tx) => {
        const consumed = await consume(id, tx);
        tx.undo.push(() => Object.assign(repo.rows.get(id), { status: 'open', consumedAt: null }));
        return consumed;
    };
    const { service } = buildOfferService({
        repo: keptAs(repo),
        contracts: tenant.contractService,
        transactions: tenant.transactions,
        subscribers: tenant.subscriber,
        returns: tenant.service,
        subscriptionRows: tenant.subscription,
        ...services,
    });
    const offer = await service.create({
        planKey,
        billingCycle,
        bundleVersionIds,
        promoCode,
    });
    return { offers: service, offer, statusOf: () => repo.rows.get(offer.id).status };
}

/**
 * What the application writes in the conclusion's transaction: its
 * subscription started again from `at`, taken back with the transaction.
 * `ran` counts the times it did.
 */
export function startingTheSubscription(tenant, at, ran = []) {
    return async (tx) => {
        ran.push(at);
        const row = tenant.subscription.row;
        const before = { ...row };
        tx.undo.push(() => Object.assign(row, before));
        Object.assign(row, {
            status: 'ACTIVE',
            currentPeriodStart: at,
            currentPeriodEnd: new Date(at.getTime() + 30 * 24 * 60 * 60 * 1000),
            canceledAt: null,
            canceledEffectiveAt: null,
        });
    };
}

/** Holds the tenant back with an open reason of `kind`. */
export const heldBy = (tenant, kind) =>
    tenant.holds.record({
        tenantId: TENANT,
        kind,
        reference: SUBSCRIPTION,
        note: null,
        since: ENDED,
        recordedBy: kind === 'suspended' ? 'cli:ops' : RUN,
    });
