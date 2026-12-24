// @requirement SC-PRIC-145 — No plan period is charged while the contract names another plan version or rhythm

// A plan written without its contract leaves the subscription bound to one
// version, or billed in one rhythm, while the contract in force names another:
// an onboarding whose store failed after the write, or a flow of the
// application's own that writes none. The contract is what the journal prices
// from, so it would charge the plan the tenant left, or find no price for the
// period at all. No plan period is charged while that holds, and the journal
// writes the missing contract the way the change would have: a late invoice,
// never a wrong one.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { anAccount, line, utc } from './helpers/charge-journal.js';

const STANDARD = () => line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' });
const STARTER = () => line('plan', 'STARTER', 19, { sourceVersionId: 'pv-starter' });

/** Bound to STARTER from the window opened on `windowStart`, under a contract still naming STANDARD. */
function anAccountLeftOnStandard({ windowStart = utc('2026-03-10'), freeze = null } = {}) {
    const end = new Date(windowStart);
    end.setUTCMonth(end.getUTCMonth() + 1);
    return anAccount({
        subscription: {
            plan: 'STARTER',
            planVersion: { id: 'pv-starter', planId: 'STARTER' },
            currentPeriodStart: windowStart,
            currentPeriodEnd: end,
            billingAnchorDay: windowStart.getUTCDate(),
        },
        freeze,
    });
}

/** A freeze that writes the contract with `named` as its plan line, recording what it was asked. */
function freezeOf(accountRef, asked, named = STARTER) {
    return {
        async freezeOnPlanChange(tenantId, plan, cycle, effectiveFrom, endsAt, terms) {
            asked.push({ tenantId, plan, cycle, effectiveFrom, endsAt, terms });
            const account = accountRef();
            await account.supersede(effectiveFrom);
            await account.contract({ effectiveFrom, lineItems: [named()] });
        },
    };
}

const planCharges = (account) => account.ledger.rows.filter((row) => row.source === 'plan');

describe('a plan period under a contract naming another version than the one bound', () => {
    test('is not charged', async () => {
        const account = anAccountLeftOnStandard();
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.charge(utc('2026-03-12'));

        assert.deepEqual(planCharges(account), []);
    });

    test('is charged once the contract in force names the version bound', async () => {
        const account = anAccountLeftOnStandard();
        await account.contract({ effectiveFrom: utc('2026-03-10'), lineItems: [STARTER()] });

        await account.charge(utc('2026-03-12'));

        assert.deepEqual(
            planCharges(account).map(({ amountNet }) => amountNet),
            [19],
        );
    });

    test('is charged where the contract’s plan line names no version: there is nothing to compare', async () => {
        const account = anAccountLeftOnStandard();
        await account.contract({
            effectiveFrom: utc('2026-03-10'),
            lineItems: [line('plan', 'STARTER', 19)],
        });

        await account.charge(utc('2026-03-12'));

        assert.equal(planCharges(account).length, 1);
    });

    test('waits for a contract naming the version bound that takes effect a moment after now', async () => {
        const account = anAccountLeftOnStandard();
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            until: new Date(utc('2026-03-12').getTime() + 1),
            lineItems: [STANDARD()],
            binds: false,
        });
        await account.contract({
            effectiveFrom: new Date(utc('2026-03-12').getTime() + 1),
            lineItems: [STARTER()],
        });

        await account.charge(utc('2026-03-12'));

        assert.deepEqual(planCharges(account), [], 'the contract in force now names STANDARD');
    });

    test('is charged where that contract takes effect at the very moment', async () => {
        const account = anAccountLeftOnStandard();
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            until: utc('2026-03-12'),
            lineItems: [STANDARD()],
            binds: false,
        });
        await account.contract({ effectiveFrom: utc('2026-03-12'), lineItems: [STARTER()] });

        await account.charge(utc('2026-03-12'));

        assert.equal(planCharges(account).length, 1);
    });
});

describe('the contract the journal writes for the version bound', () => {
    test('takes effect then also where the renewal comes months late, for it charges before it moves the window', async () => {
        const asked = [];
        let account;
        account = anAccountLeftOnStandard({ freeze: freezeOf(() => account, asked) });
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.renew(utc('2026-06-20'));

        assert.deepEqual(
            asked.map(({ effectiveFrom }) => effectiveFrom),
            [utc('2026-03-10')],
        );
        assert.deepEqual(
            planCharges(account).map(({ periodStart, amountNet }) => [periodStart, amountNet]),
            ['2026-03-10', '2026-04-10', '2026-05-10', '2026-06-10'].map((day) => [utc(day), 19]),
        );
    });

    test('takes effect when the window the change opened began, and its period is charged at its price', async () => {
        const asked = [];
        let account;
        account = anAccountLeftOnStandard({ freeze: freezeOf(() => account, asked) });
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.charge(utc('2026-03-12'));

        assert.deepEqual(asked, [
            {
                tenantId: 't1',
                plan: 'STARTER',
                cycle: 'MONTHLY',
                effectiveFrom: utc('2026-03-10'),
                endsAt: null,
                // Written in nobody's place, it succeeds the contract in
                // force or is not written.
                terms: { onlyAsSuccessor: true },
            },
        ]);
        assert.deepEqual(
            planCharges(account).map(({ periodStart, amountNet }) => [periodStart, amountNet]),
            [[utc('2026-03-10'), 19]],
        );
    });

    test('takes effect now where the window began before the contract in force', async () => {
        const asked = [];
        let account;
        account = anAccountLeftOnStandard({
            windowStart: utc('2026-01-01'),
            freeze: freezeOf(() => account, asked),
        });
        await account.contract({
            effectiveFrom: utc('2026-01-05'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.charge(utc('2026-01-12'));

        assert.deepEqual(
            asked.map(({ effectiveFrom }) => effectiveFrom),
            [utc('2026-01-12')],
        );
    });

    test('is tried again by the next call where it is refused, and nothing is charged meanwhile', async () => {
        let attempts = 0;
        const account = anAccountLeftOnStandard({
            freeze: {
                async freezeOnPlanChange() {
                    attempts += 1;
                    throw new Error('the subscriber’s address is incomplete');
                },
            },
        });
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.charge(utc('2026-03-12'));
        await account.charge(utc('2026-03-13'));

        assert.equal(attempts, 2);
        assert.deepEqual(planCharges(account), []);
    });

    test('is not written in a trial, which commits to no period', async () => {
        let attempts = 0;
        const account = anAccount({
            subscription: {
                status: 'TRIAL',
                plan: 'STARTER',
                planVersion: { id: 'pv-starter', planId: 'STARTER' },
            },
            freeze: {
                async freezeOnPlanChange() {
                    attempts += 1;
                },
            },
        });
        await account.contract({
            effectiveFrom: utc('2026-01-01'),
            lineItems: [STANDARD()],
            binds: false,
        });

        await account.charge(utc('2026-01-12'));

        assert.equal(attempts, 0);
    });
});

describe('a rhythm changed without its contract, on the version bound', () => {
    const STANDARD_YEARLY = () =>
        line('plan', 'STANDARD', 490, { sourceVersionId: 'pv-standard', billingCycle: 'yearly' });
    const JANUARY = utc('2026-01-01');
    const FEBRUARY = utc('2026-02-01');
    const INTO_A_YEAR = { billingCycle: 'YEARLY', currentPeriodEnd: utc('2027-02-01') };
    const INTO_MONTHS = { billingCycle: 'MONTHLY', currentPeriodEnd: utc('2026-03-01') };

    /** On STANDARD, `paid` for the period from January, then left in `row` from `opens` on. */
    async function anAccountLeftInItsRhythm({ paid, row, opens, writes, freezes = true }) {
        const asked = [];
        let account;
        account = anAccount({ freeze: freezes ? freezeOf(() => account, asked, writes) : null });
        const isYearly = paid().billingCycle === 'yearly';
        Object.assign(account.subscription, {
            billingCycle: isYearly ? 'YEARLY' : 'MONTHLY',
            currentPeriodEnd: isYearly ? opens : FEBRUARY,
        });
        await account.contract({ effectiveFrom: JANUARY, lineItems: [paid()] });
        await account.charge(JANUARY);
        Object.assign(account.subscription, { ...row, currentPeriodStart: opens });
        return { account, asked };
    }
    const chargedFrom = (account) =>
        planCharges(account).map(({ periodStart, amountNet }) => [periodStart, amountNet]);

    test('into a year: the journal writes the contract, once, and charges the year', async () => {
        const { account, asked } = await anAccountLeftInItsRhythm({
            paid: STANDARD,
            row: INTO_A_YEAR,
            opens: FEBRUARY,
            writes: STANDARD_YEARLY,
        });

        await account.charge(utc('2026-02-03'));
        await account.charge(utc('2026-02-04'));

        assert.deepEqual(
            asked.map(({ plan, cycle, effectiveFrom }) => [plan, cycle, effectiveFrom]),
            [['STANDARD', 'YEARLY', FEBRUARY]],
        );
        assert.deepEqual(chargedFrom(account), [
            [JANUARY, 49],
            [FEBRUARY, 490],
        ]);
    });

    test('into a year opened inside a month paid: less the rest of the month', async () => {
        const opens = utc('2026-01-18');
        const { account } = await anAccountLeftInItsRhythm({
            paid: STANDARD,
            row: { billingCycle: 'YEARLY', currentPeriodEnd: utc('2027-01-18') },
            opens,
            writes: STANDARD_YEARLY,
        });

        await account.charge(utc('2026-01-20'));

        // 14 of 31 days of 49 are left: 22.13.
        assert.deepEqual(chargedFrom(account), [
            [JANUARY, 49],
            [opens, 467.87],
        ]);
    });

    test('into months: each month at its price', async () => {
        const opens = utc('2027-01-01');
        const { account } = await anAccountLeftInItsRhythm({
            paid: STANDARD_YEARLY,
            row: { ...INTO_MONTHS, currentPeriodEnd: utc('2027-02-01') },
            opens,
            writes: STANDARD,
        });

        await account.renew(utc('2027-02-03'));

        assert.deepEqual(chargedFrom(account), [
            [JANUARY, 490],
            [opens, 49],
            [utc('2027-02-01'), 49],
        ]);
    });

    test('nothing is charged while no contract names the rhythm', async () => {
        const { account } = await anAccountLeftInItsRhythm({
            paid: STANDARD,
            row: INTO_A_YEAR,
            opens: FEBRUARY,
            freezes: false,
        });

        await account.charge(utc('2026-02-03'));

        assert.deepEqual(chargedFrom(account), [[JANUARY, 49]]);
    });

    test('a contract that names version and rhythm is left as it is', async () => {
        const { account, asked } = await anAccountLeftInItsRhythm({
            paid: STANDARD,
            row: { ...INTO_MONTHS },
            opens: FEBRUARY,
            writes: STANDARD,
        });

        await account.charge(utc('2026-02-03'));

        assert.deepEqual(asked, []);
        assert.deepEqual(chargedFrom(account), [
            [JANUARY, 49],
            [FEBRUARY, 49],
        ]);
    });
});
