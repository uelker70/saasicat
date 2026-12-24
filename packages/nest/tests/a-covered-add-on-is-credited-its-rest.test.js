// What the account credits for an add-on that a change ended because what it
// binds holds every feature of the add-on: the unused rest of the period
// charged for it, under the contract line the change writes for that end, at
// the moment it ended — so that the credit stands on the invoice of the change.
//
// Every case goes through `SubscriberChargeService.recordDueCharges` over a
// monthly subscription on STANDARD at 49 from 1 November 2026 (thirty days),
// with DMS booked at 15 a month, and reads the invoices the account makes with
// `invoiceGroupsOf`. A change on 16 November leaves 15 of the 30 days.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoiceGroupsOf } from '@saasicat/core';

import { anAccount, invoiceAt, line, utc } from './helpers/charge-journal.js';

const DMS = 'booking-1';
const CHANGE = utc('2026-11-16');

const standard = (priceNet = 49, overrides = {}) =>
    line('plan', 'STANDARD', priceNet, { sourceVersionId: 'pv-standard', ...overrides });
const business = (overrides = {}) =>
    line('plan', 'BUSINESS', 99, { sourceVersionId: 'pv-business', ...overrides });
const dms = (priceNet = 15, overrides = {}) =>
    line('bundle', 'DMS', priceNet, {
        sourceVersionId: 'bv-dms',
        featuresSnapshot: ['DMS'],
        ...overrides,
    });
const calendar = () => line('bundle', 'CALENDAR', 10, { sourceVersionId: 'bv-calendar' });

/** The line a change writes into its contract for a booking it ended at `at`. */
const coveredLine = (subscriptionBundleId, at, bundleVersionId = 'bv-dms', overrides = {}) =>
    line('discount', `covered-add-on:${subscriptionBundleId}:${at.toISOString()}`, 0, {
        titleSnapshot:
            'DMS ist jetzt in BUSINESS enthalten: Den nicht genutzten Rest rechnen wir Ihnen an / DMS is now included in BUSINESS: we credit you the unused rest',
        metadata: {
            generated: true,
            source: 'covered-add-on',
            subscriptionBundleId,
            bundleVersionId,
            endedAt: at.toISOString(),
        },
        ...overrides,
    });

/** An account in November on STANDARD with the add-ons `addOns` booked from its first day, charged then. */
async function chargedInNovember({ addOns = [dms()], subscription = {}, lines } = {}) {
    const account = anAccount({
        subscription: {
            startedAt: utc('2026-11-01'),
            currentPeriodStart: utc('2026-11-01'),
            currentPeriodEnd: utc('2026-12-01'),
            ...subscription,
        },
    });
    const first = await account.contract({
        effectiveFrom: utc('2026-11-01'),
        lineItems: lines ?? [standard(), ...addOns],
    });
    for (const addOn of addOns) {
        account.book({
            bundleVersionId: addOn.sourceVersionId,
            startedAt: utc('2026-11-01'),
            currentPeriodStart: utc('2026-11-01'),
            currentPeriodEnd: utc('2026-12-01'),
            createdAt: utc('2026-11-01'),
        });
    }
    await account.charge(utc('2026-11-01'));
    return { account, first };
}

/** The contract a change writes at `at`: the contract before it ends where this begins. */
async function changedAt(account, at, lineItems) {
    await account.supersede(at);
    return account.contract({ effectiveFrom: at, lineItems });
}

/** The credits as `[period start, period end, booking, amount]`. */
const credits = (account) =>
    account.ledger.rows
        .filter((row) => row.origin === 'credit')
        .map((row) => [
            row.periodStart.toISOString().slice(0, 10),
            row.periodEnd.toISOString().slice(0, 10),
            row.sourceRef,
            row.amountNet,
        ]);

describe('an add-on a change ends is credited its rest on the invoice of the change', () => {
    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test('day 15 of 30: 7.50 of DMS is set off against the 25.00 the upgrade costs (Example A)', async () => {
        const { account } = await chargedInNovember();
        const changed = await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.5]]);
        const credit = account.ledger.rows.find((row) => row.origin === 'credit');
        assert.equal(credit.contractId, changed.id);
        assert.equal(credit.contractLineItemId, changed.lineItems[1].id);
        assert.equal(credit.source, 'bundle');
        assert.equal(credit.bookedAt.getTime(), CHANGE.getTime());
        assert.deepEqual(invoiceAt(account, changed, CHANGE), {
            charges: [
                ['planChange', 'plan', 25],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 17.5,
        });
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('two add-ons are credited one entry each, on the one invoice (Example B)', async () => {
        const { account } = await chargedInNovember({ addOns: [dms(), calendar()] });
        const changed = await changedAt(account, CHANGE, [
            business(),
            coveredLine(DMS, CHANGE),
            coveredLine('booking-2', CHANGE, 'bv-calendar'),
        ]);
        account.endedByChange(CHANGE, DMS);
        account.endedByChange(CHANGE, 'booking-2', { bundleName: 'Calendar' });

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), [
            ['2026-11-16', '2026-12-01', DMS, -7.5],
            ['2026-11-16', '2026-12-01', 'booking-2', -5],
        ]);
        assert.equal(invoiceAt(account, changed, CHANGE).totalNet, 12.5);
        assert.equal(invoiceGroupsOf(account.ledger.rows).length, 2, 'November, and the change');
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('a monthly add-on beside a yearly plan is credited the rest of its month', async () => {
        const { account } = await chargedInNovember({
            subscription: { billingCycle: 'YEARLY', currentPeriodEnd: utc('2027-11-01') },
            lines: [standard(490, { billingCycle: 'yearly' }), dms()],
        });
        await changedAt(account, CHANGE, [
            standard(490, { billingCycle: 'yearly' }),
            coveredLine(DMS, CHANGE),
        ]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.5]]);
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('a yearly add-on is credited its rest by the day, and a rest above the change is a credit (Example F)', async () => {
        const account = anAccount({
            subscription: {
                billingCycle: 'YEARLY',
                startedAt: utc('2027-01-01'),
                currentPeriodStart: utc('2027-01-01'),
                currentPeriodEnd: utc('2028-01-01'),
            },
        });
        await account.contract({
            effectiveFrom: utc('2027-01-01'),
            lineItems: [
                standard(490, { billingCycle: 'yearly' }),
                dms(180, { billingCycle: 'yearly' }),
            ],
        });
        account.book({
            bundleVersionId: 'bv-dms',
            billingCycle: 'YEARLY',
            startedAt: utc('2027-01-01'),
            currentPeriodStart: utc('2027-01-01'),
            currentPeriodEnd: utc('2028-01-01'),
        });
        await account.charge(utc('2027-01-01'));
        const taken = utc('2027-03-02');
        const changed = await changedAt(account, taken, [
            standard(520, { billingCycle: 'yearly', sourceVersionId: 'pv-standard-2' }),
            coveredLine(DMS, taken),
        ]);
        account.endedByChange(taken, DMS);

        await account.charge(taken);

        // 305 of 365 days: 180 × 305/365 = 150.41; the version costs 30 × 305/365 = 25.07 more.
        assert.deepEqual(credits(account), [['2027-03-02', '2028-01-01', DMS, -150.41]]);
        assert.deepEqual(invoiceAt(account, changed, taken), {
            charges: [
                ['planChange', 'plan', 25.07],
                ['credit', 'bundle', -150.41],
            ],
            totalNet: -125.34,
        });
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('a short first period is credited its rest as a share of what it was charged', async () => {
        const { account } = await chargedInNovember({ addOns: [] });
        await changedAt(account, utc('2026-11-10'), [standard(), dms()]);
        account.book({
            bundleVersionId: 'bv-dms',
            startedAt: utc('2026-11-10'),
            currentPeriodStart: utc('2026-11-10'),
            currentPeriodEnd: utc('2026-12-01'),
        });
        await account.charge(utc('2026-11-10'));
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        // 21 of 30 days charged: 10.50; 15 of those 21 left: 7.50.
        const first = account.ledger.rows.find((row) => row.origin === 'bundleBooking');
        assert.equal(first.amountNet, 10.5);
        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.5]]);
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('a price held for the add-on is credited at what was charged: (18 − 3) × 15/30 (Example K)', async () => {
        const held = line('discount', 'retirement-hold:bret-1', -3, {
            metadata: {
                generated: true,
                source: 'retirement',
                priceHold: {
                    retirementId: 'bret-1',
                    subscriptionBundleId: DMS,
                    bundleVersionId: 'bv-dms',
                    until: utc('2027-02-01').toISOString(),
                    resolvedAmountNet: 3,
                },
            },
        });
        const { account } = await chargedInNovember({ lines: [standard(), dms(18), held] });
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.5]]);
    });

    // @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
    test('an add-on reduced by a withdrawal is credited its rest net, and the reduction is taken back beside it', async () => {
        const reduction = line('discount', `feature-withdrawal:fw-1:${DMS}`, -5, {
            metadata: {
                generated: true,
                source: 'feature-withdrawal',
                reduction: {
                    withdrawalId: 'fw-1',
                    line: 'bundle',
                    key: 'DMS',
                    subscriptionBundleId: DMS,
                    amountNet: 5,
                },
            },
        });
        const account = anAccount({
            subscription: {
                startedAt: utc('2026-11-01'),
                currentPeriodStart: utc('2026-11-01'),
                currentPeriodEnd: utc('2026-12-01'),
            },
        });
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'DMS',
            effectiveFrom: utc('2026-11-01'),
            liftedFrom: null,
        });
        await account.contract({
            effectiveFrom: utc('2026-11-01'),
            lineItems: [standard(), dms(), reduction],
        });
        account.book({
            bundleVersionId: 'bv-dms',
            startedAt: utc('2026-11-01'),
            currentPeriodStart: utc('2026-11-01'),
            currentPeriodEnd: utc('2026-12-01'),
        });
        await account.charge(utc('2026-11-01'));
        const changed = await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        // Charged 15 − 5; half of it is left: 7.50 credited, 2.50 of the reduction taken back.
        const ended = account.ledger.rows.filter(
            (row) => row.bookedAt.getTime() === CHANGE.getTime() && row.origin !== 'planChange',
        );
        assert.deepEqual(
            ended
                .map((row) => [row.origin, row.amountNet, row.contractId, row.contractLineItemId])
                .sort(),
            [
                ['credit', -7.5, changed.id, changed.lineItems[1].id],
                ['reductionTakenBack', 2.5, changed.id, changed.lineItems[1].id],
            ],
        );
        assert.equal(invoiceAt(account, changed, CHANGE).totalNet, 25 - 5);
    });

    test('a booking that ends what it holds whole: the add-on’s first period and the rest are one invoice (Example L)', async () => {
        const { account } = await chargedInNovember();
        account.book({
            bundleVersionId: 'bv-premium',
            startedAt: CHANGE,
            currentPeriodStart: CHANGE,
            currentPeriodEnd: utc('2026-12-01'),
            createdAt: CHANGE,
        });
        const refrozen = await changedAt(account, CHANGE, [
            standard(),
            line('bundle', 'PREMIUM', 25, { sourceVersionId: 'bv-premium' }),
            coveredLine(DMS, CHANGE),
        ]);
        account.endedByChange(CHANGE, DMS, {
            coveredBy: 'Premium Allround',
            by: { kind: 'booking', bundleKey: 'PREMIUM' },
        });

        await account.charge(CHANGE);

        assert.deepEqual(invoiceAt(account, refrozen, CHANGE), {
            charges: [
                ['bundleBooking', 'bundle', 12.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 5,
        });
    });
});

// @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
describe('where the rest of an add-on a change ended is credited, at the edges', () => {
    test('ended as its period begins, a period already charged is credited whole', async () => {
        const { account } = await chargedInNovember();
        const changed = await changedAt(account, utc('2026-11-01'), [
            business(),
            coveredLine(DMS, utc('2026-11-01')),
        ]);
        account.endedByChange(utc('2026-11-01'), DMS);

        await account.charge(utc('2026-11-01'));

        assert.deepEqual(credits(account), [['2026-11-01', '2026-12-01', DMS, -15]]);
        assert.equal(
            account.ledger.rows.find((row) => row.origin === 'credit').contractId,
            changed.id,
        );
    });

    test('ended on its last day, one day is credited', async () => {
        const { account } = await chargedInNovember();
        const lastDay = utc('2026-11-30');
        await changedAt(account, lastDay, [business(), coveredLine(DMS, lastDay)]);
        account.endedByChange(lastDay, DMS);

        await account.charge(lastDay);

        assert.deepEqual(credits(account), [['2026-11-30', '2026-12-01', DMS, -0.5]]);
    });

    test('ended as its period ends, with nothing charged from then, nothing is credited', async () => {
        const { account } = await chargedInNovember();
        const end = utc('2026-12-01');
        await changedAt(account, end, [business(), coveredLine(DMS, end)]);
        account.endedByChange(end, DMS);

        await account.charge(end);

        assert.deepEqual(credits(account), []);
    });

    test('a half cent of rest is rounded away from zero: 15.01 × 15/30 = 7.505 → 7.51', async () => {
        const { account } = await chargedInNovember({ addOns: [dms(15.01)] });
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.51]]);
    });

    test('the rest never credits more than the period still costs once its reduction is taken back', async () => {
        // DMS at 15.01, reduced by all of it: the period cost nothing. The
        // reduction keeps 7.51 for the days before and takes back 7.50; the
        // rest, rounded alone, would be 7.51 — one cent nobody paid.
        const reduction = line('discount', `feature-withdrawal:fw-1:${DMS}`, -15.01, {
            metadata: {
                generated: true,
                source: 'feature-withdrawal',
                reduction: {
                    withdrawalId: 'fw-1',
                    line: 'bundle',
                    key: 'DMS',
                    subscriptionBundleId: DMS,
                    amountNet: 15.01,
                },
            },
        });
        const { account } = await chargedInNovember({
            lines: [standard(), dms(15.01), reduction],
            addOns: [dms(15.01)],
        });
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'DMS',
            effectiveFrom: utc('2026-11-01'),
            liftedFrom: null,
        });
        await account.charge(utc('2026-11-02'));
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        const ended = account.ledger.rows.filter(
            (row) => row.bookedAt.getTime() === CHANGE.getTime() && row.origin !== 'planChange',
        );
        assert.deepEqual(ended.map((row) => [row.origin, row.amountNet]).sort(), [
            ['credit', -7.5],
            ['reductionTakenBack', 7.5],
        ]);
    });

    test('a rest equal to what the change costs makes an invoice of nothing, which is issued (Example D)', async () => {
        const { account } = await chargedInNovember();
        const changed = await changedAt(account, CHANGE, [
            standard(64, { sourceVersionId: 'pv-standard-2' }),
            coveredLine(DMS, CHANGE),
        ]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.deepEqual(invoiceAt(account, changed, CHANGE), {
            charges: [
                ['planChange', 'plan', 7.5],
                ['credit', 'bundle', -7.5],
            ],
            totalNet: 0,
        });
    });

    test('a rest a cent above what the change costs makes an invoice of −0.01', async () => {
        const { account } = await chargedInNovember();
        const changed = await changedAt(account, CHANGE, [
            standard(63.98, { sourceVersionId: 'pv-standard-2' }),
            coveredLine(DMS, CHANGE),
        ]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        assert.equal(invoiceAt(account, changed, CHANGE).totalNet, -0.01);
    });

    test('in another currency than the period was charged in, it is credited under the contract that charged it', async () => {
        const { account, first } = await chargedInNovember();
        await changedAt(account, CHANGE, [
            business(),
            coveredLine(DMS, CHANGE, 'bv-dms', { currency: 'USD' }),
        ]);
        account.endedByChange(CHANGE, DMS);

        await account.charge(CHANGE);

        const credit = account.ledger.rows.find((row) => row.origin === 'credit');
        assert.equal(credit.amountNet, -7.5);
        assert.equal(credit.currency, 'EUR');
        assert.equal(credit.contractId, first.id);
        assert.equal(credit.bookedAt.getTime(), CHANGE.getTime());
    });
});

// @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
describe('what is not credited, and is credited once', () => {
    test('nothing charged — a trial without a contract — nothing credited', async () => {
        const account = anAccount({ subscription: { status: 'TRIAL' } });
        account.book({ bundleVersionId: 'bv-dms' });
        account.endedByChange(utc('2026-01-25'), DMS);

        assert.deepEqual(await account.charge(utc('2026-01-25')), []);
        assert.deepEqual(account.ledger.rows, []);
    });

    test('an end recorded and taken back — the booking runs on — is not credited', async () => {
        const { account } = await chargedInNovember();
        await changedAt(account, CHANGE, [business(), dms(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS, { ends: false });

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), []);
    });

    test('a contract line for an end nothing recorded credits nothing', async () => {
        const { account } = await chargedInNovember();
        const booking = account.bookings[0];
        booking.canceledAt = CHANGE;
        booking.canceledEffectiveAt = CHANGE;
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);

        await account.charge(CHANGE);

        assert.deepEqual(credits(account), []);
    });

    test('derived again, the credit is not written a second time', async () => {
        const { account } = await chargedInNovember();
        await changedAt(account, CHANGE, [business(), coveredLine(DMS, CHANGE)]);
        account.endedByChange(CHANGE, DMS);
        await account.charge(CHANGE);

        assert.deepEqual(await account.charge(utc('2026-11-20')), []);
        assert.equal(credits(account).length, 1);
    });
});

// @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
describe('an end no contract names yet', () => {
    /** A freeze that writes the contract with the line for the end, as the platform's does. */
    function freezingWithTheLine(accountOf) {
        return {
            calls: [],
            async freezeOnPlanChange(tenantId, plan, cycle, at) {
                this.calls.push({ plan, at });
                const account = accountOf();
                await account.supersede(at);
                await account.contract({
                    effectiveFrom: at,
                    lineItems: [standard(), coveredLine(DMS, CHANGE)],
                });
            },
        };
    }

    test('is written into a contract by the journal and credited there, booked when it ended', async () => {
        let account;
        const freeze = freezingWithTheLine(() => account);
        account = anAccount({
            subscription: {
                startedAt: utc('2026-11-01'),
                currentPeriodStart: utc('2026-11-01'),
                currentPeriodEnd: utc('2026-12-01'),
            },
            freeze,
        });
        await account.contract({
            effectiveFrom: utc('2026-11-01'),
            lineItems: [standard(), dms()],
        });
        account.book({
            bundleVersionId: 'bv-dms',
            startedAt: utc('2026-11-01'),
            currentPeriodStart: utc('2026-11-01'),
            currentPeriodEnd: utc('2026-12-01'),
        });
        await account.charge(utc('2026-11-01'));
        // The change ended DMS; its contract was not written.
        account.endedByChange(CHANGE, DMS);
        const later = utc('2026-11-20');

        await account.charge(later);
        await account.charge(utc('2026-11-21'));

        assert.deepEqual(freeze.calls, [{ plan: 'STANDARD', at: later }], 'written once');
        assert.deepEqual(credits(account), [['2026-11-16', '2026-12-01', DMS, -7.5]]);
        const credit = account.ledger.rows.find((row) => row.origin === 'credit');
        const healed = await account.hasContractInForce(later);
        assert.ok(healed);
        assert.equal(credit.bookedAt.getTime(), CHANGE.getTime(), 'booked when it ended');
        assert.notEqual(
            credit.contractId,
            account.ledger.rows.find((row) => row.origin === 'activation').contractId,
        );
    });

    test('is not written again where a contract from the end on does not name it', async () => {
        let account;
        const freeze = freezingWithTheLine(() => account);
        account = anAccount({ freeze });
        await account.contract({ lineItems: [standard(), dms()] });
        account.book({ bundleVersionId: 'bv-dms' });
        await account.charge(utc('2026-01-22'));
        const ended = utc('2026-01-25');
        await changedAt(account, ended, [business()]);
        account.endedByChange(ended, DMS);

        await account.charge(utc('2026-01-26'));

        assert.deepEqual(freeze.calls, []);
        assert.deepEqual(credits(account), []);
    });

    test('is not written where the end was taken back', async () => {
        let account;
        const freeze = freezingWithTheLine(() => account);
        account = anAccount({ freeze });
        await account.contract({ lineItems: [standard(), dms()] });
        account.book({ bundleVersionId: 'bv-dms' });
        await account.charge(utc('2026-01-22'));
        account.endedByChange(utc('2026-01-25'), DMS, { ends: false });

        await account.charge(utc('2026-01-26'));

        assert.deepEqual(freeze.calls, []);
    });
});

// @requirement SC-CHG-039 — Each add-on a new plan includes ends with the change to it, and its rest is credited
describe('what ending would credit, before anything ends', () => {
    test('is what the end credits: one add-on, several, and the subscription', async () => {
        const { account } = await chargedInNovember({ addOns: [dms(), calendar()] });

        assert.deepEqual(await account.service.creditOfEnding('t1', [DMS], CHANGE), {
            creditNet: 7.5,
            currency: 'EUR',
        });
        assert.deepEqual(await account.service.creditOfEnding('t1', [DMS, 'booking-2'], CHANGE), {
            creditNet: 12.5,
            currency: 'EUR',
        });
        assert.deepEqual(await account.service.creditOfEnding('t1', [], CHANGE), {
            creditNet: 0,
            currency: null,
        });
        assert.deepEqual(
            account.ledger.rows.filter((row) => row.origin === 'credit'),
            [],
            'nothing written',
        );
    });

    test('a period already charged that starts at the end is credited whole', async () => {
        const { account } = await chargedInNovember();

        assert.deepEqual(await account.service.creditOfEnding('t1', [DMS], utc('2026-11-01')), {
            creditNet: 15,
            currency: 'EUR',
        });
    });
});
