// What counts the discounts of a contract written while its subscription runs,
// over the stores of a test.

import { DiscountsAsCharged } from '../../dist/billing/index.js';

/** Over `account`, or over `ledger` in its place: null where the installation keeps no journal. */
export const discountsOverAccount = (contracts, account, ledger = account.ledger) =>
    new DiscountsAsCharged(
        contracts,
        { findForTenant: async () => account.subscription },
        ledger,
        { listBySubscription: async () => account.bookings },
        { list: async () => account.withdrawals },
    );

/**
 * Where nothing was charged and nothing is booked: each discount counts from
 * the contract, and each reduction for one of `withdrawals` from the first
 * period of `subscription` where that is ahead.
 */
export const discountsFromTheContract = (
    contracts,
    { withdrawals = [], subscription = null } = {},
) =>
    new DiscountsAsCharged(contracts, { findForTenant: async () => subscription }, null, null, {
        list: async () => withdrawals,
    });
