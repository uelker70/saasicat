import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { anAccount, line, utc } from './helpers/charge-journal.js';
import {
    failingFor,
    onBusiness,
    schedules,
    throughTheNights,
    writesTheContractAgain,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

/** A contract from `from` whose plan costs `price`, which says it prices from `pricedFrom`. */
const contractFrom = (from, price, { pricedFrom, until, status } = {}) => ({
    from: utc(from),
    price,
    until: until ? utc(until) : null,
    status,
    metadata: pricedFrom === undefined ? null : { pricedFrom },
});
const instant = (day) => utc(day).toISOString();

const OLD = contractFrom('2026-01-01', 99);
const LATE = contractFrom('2026-02-10', 49, { pricedFrom: instant('2026-02-01') });

/** What February and March cost under `contracts`, both charged on 20 March. */
async function februaryAndMarchUnder(contracts) {
    const account = anAccount({
        subscription: {
            currentPeriodStart: utc('2026-02-01'),
            currentPeriodEnd: utc('2026-03-01'),
        },
    });
    for (const { from, price, until, status, metadata } of contracts) {
        const contract = await account.contract({
            effectiveFrom: from,
            until,
            lineItems: [line('plan', 'STANDARD', price, { metadata })],
        });
        if (status) account.contracts.byId.get(contract.id).status = status;
    }
    await account.renew(utc('2026-03-20'));
    const priceFrom = (day) =>
        account.ledger.rows
            .filter((row) => row.periodStart.getTime() === utc(day).getTime())
            .map((row) => Number(row.amountNet));
    return [...priceFrom('2026-02-01'), ...priceFrom('2026-03-01')];
}

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('which contract prices a period where one says it prices from before it began', () => {
    for (const [what, contracts, february, march] of [
        ['one contract that says nothing', [OLD], 99, 99],
        [
            'a later one that says nothing prices from where it begins',
            [OLD, contractFrom('2026-02-10', 49)],
            99,
            49,
        ],
        ['one that names an earlier date prices from there', [OLD, LATE], 49, 49],
        [
            'the one before it, ended on that date, prices nothing after it',
            [contractFrom('2026-01-01', 99, { until: '2026-02-01', status: 'superseded' }), LATE],
            49,
            49,
        ],
        [
            'one begun in between prices nothing',
            [OLD, contractFrom('2026-02-05', 70), LATE],
            49,
            49,
        ],
        [
            'one begun on the date itself is in between too',
            [OLD, contractFrom('2026-02-01', 70), LATE],
            49,
            49,
        ],
        [
            'a successor that carries the date on prices from where it begins',
            [OLD, LATE, contractFrom('2026-02-15', 52, { pricedFrom: instant('2026-02-01') })],
            49,
            52,
        ],
        [
            'two changes made late each price from their own date',
            [OLD, LATE, contractFrom('2026-03-10', 29, { pricedFrom: instant('2026-03-01') })],
            49,
            29,
        ],
        [
            'one in force on no day prices nothing',
            [
                OLD,
                contractFrom('2026-02-10', 49, {
                    pricedFrom: instant('2026-02-01'),
                    until: '2026-02-10',
                    status: 'superseded',
                }),
            ],
            99,
            99,
        ],
        [
            'one still scheduled prices nothing',
            [
                OLD,
                contractFrom('2026-02-10', 49, {
                    pricedFrom: instant('2026-02-01'),
                    status: 'scheduled',
                }),
            ],
            99,
            99,
        ],
        [
            'a date the contract begins on changes nothing',
            [OLD, contractFrom('2026-02-10', 49, { pricedFrom: instant('2026-02-10') })],
            99,
            49,
        ],
        [
            'a date after it begins changes nothing',
            [OLD, contractFrom('2026-02-10', 49, { pricedFrom: instant('2026-02-20') })],
            99,
            49,
        ],
        [
            'a date nobody can read changes nothing',
            [OLD, contractFrom('2026-02-10', 49, { pricedFrom: 'the first' })],
            99,
            49,
        ],
        [
            'nor does one that is no text',
            [OLD, contractFrom('2026-02-10', 49, { pricedFrom: 1 })],
            99,
            49,
        ],
    ]) {
        test(`${what}: February ${february}, March ${march}`, async () => {
            assert.deepEqual(await februaryAndMarchUnder(contracts), [february, march]);
        });
    }
});

// @requirement SC-CHG-028 — A scheduled change takes effect when it was scheduled for, however late it is made
describe('the plan a charged period is said to be of', () => {
    for (const [name, order] of Object.entries(failingFor(9))) {
        test(`it is the one of the change made late, not of a contract written in between: ${name}`, async (t) => {
            const { account } = await throughTheNights(t, {
                tenant: onBusiness(),
                steps: [
                    schedules('STANDARD', 'MONTHLY'),
                    writesTheContractAgain('2026-12-05T09:00'),
                ],
                until: '2026-12-15',
                order,
            });
            assert.deepEqual(await account.service.chargedPeriodAt('t1', utc('2026-12-20')), {
                plan: 'STANDARD',
                billingCycle: 'MONTHLY',
                endsAt: utc('2027-01-01'),
            });
        });
    }
});
