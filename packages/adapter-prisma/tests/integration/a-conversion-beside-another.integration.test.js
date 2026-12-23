// The conversion of a trial that ran out beside another call, a cancellation,
// a booking and a change to a booking made at the same moment, and one the
// database fails halfway through — against PostgreSQL, through this adapter.
// The platform is composed over this adapter's bundle, as an application
// starts it.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import pg from 'pg';

import { prismaPersistence } from '../../dist/index.js';
import {
    assertABookingWaitsForTheConversion,
    assertACancellationWaitsForTheConversion,
    assertAFailedWriteLeavesTheTrial,
    assertAnAddOnCancelledUnderTheLockIsNotPaid,
    assertDecidedAgainOnABooking,
    assertTheConversionWaitsForABooking,
    assertTheConversionWaitsForACancellation,
    assertTheOtherTenantIsUntouched,
    assertTwoConversionsAreOne,
} from '../../../nest/tests/helpers/a-conversion-beside-another.js';
import { emptied } from '../../../nest/tests/helpers/a-trial-in-the-database.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

const PrismaClient = generatedPrismaClient('a-conversion-beside-another');
const prisma = new PrismaClient();
const pool = new pg.Pool({ connectionString: testDatabaseUrl() });
await rebuildFromReferenceSchema(prisma);
after(() => Promise.all([prisma.$disconnect(), pool.end()]));

const installation = { persistence: prismaPersistence({ client: prisma }), pool };

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('a trial converted beside another request of its tenant, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('two calls at once: one converts it, the other waits and answers the same contract', (t) =>
        assertTwoConversionsAreOne(t, installation));

    test('the conversion first: a cancellation waits, and ends the subscription with the month paid', (t) =>
        assertACancellationWaitsForTheConversion(t, installation));

    for (const declared of ['in the last second of the trial', 'after the trial ended']) {
        test(`a cancellation ${declared} first: the conversion waits, and is refused with nothing charged`, (t) =>
            assertTheConversionWaitsForACancellation(t, installation, declared));
    }

    test('the conversion first: an add-on booked waits, is in the contract and is paid once', (t) =>
        assertABookingWaitsForTheConversion(t, installation));

    test('an add-on booked first: the conversion waits, and pays it under its contract, once', (t) =>
        assertTheConversionWaitsForABooking(t, installation));
});

// @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
describe('a trial converted while one of its add-ons changes, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    test('an add-on cancelled meanwhile is neither in the contract nor paid', (t) =>
        assertDecidedAgainOnABooking(t, installation, 'cancelled'));

    test('an add-on whose cancellation was taken back meanwhile is in the contract, and paid', (t) =>
        assertDecidedAgainOnABooking(t, installation, 'uncancelled'));

    test('an add-on moved to its next version meanwhile is paid at the price of that version', (t) =>
        assertDecidedAgainOnABooking(t, installation, 'switched'));

    test('an add-on cancelled as its first period is opened refuses the call, and the next one leaves it out', (t) =>
        assertAnAddOnCancelledUnderTheLockIsNotPaid(t, installation));
});

describe('a trial converted whole or not at all, against PostgreSQL', () => {
    beforeEach(() => emptied(pool));

    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('a contract that cannot be written leaves the trial as it was, and the next call converts it', (t) =>
        assertAFailedWriteLeavesTheTrial(t, installation, 'contract_line_items'));

    // @requirement SC-SUB-056 — A trial that ran out becomes a paid subscription in one call, whole or not at all
    test('a charge that cannot be written leaves the trial as it was, and the next call converts it', (t) =>
        assertAFailedWriteLeavesTheTrial(t, installation, 'subscriber_ledger_entries'));

    test('the subscription, contract, add-ons and account of another tenant stay as they were', (t) =>
        assertTheOtherTenantIsUntouched(t, installation));
});
