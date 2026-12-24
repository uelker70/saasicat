// What counts the discounts of a contract written while its subscription runs,
// over the stores of a test.

import { DiscountsAsCharged } from '../../dist/billing/index.js';

/** Over `account`, or over `ledger` in its place: null where the installation keeps no journal. */
export const discountsOverAccount = (contracts, account, ledger = account.ledger) =>
    new DiscountsAsCharged(contracts, { findForTenant: async () => account.subscription }, ledger, {
        listBySubscription: async () => account.bookings,
    });

/** Where nothing was charged and nothing is booked: each discount counts from the contract. */
export const discountsFromTheContract = (contracts) =>
    new DiscountsAsCharged(contracts, { findForTenant: async () => null });
