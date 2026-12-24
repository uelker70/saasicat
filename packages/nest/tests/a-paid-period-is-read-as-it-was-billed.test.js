// DMS is not available for some days of a month the tenant has paid for, and
// that month costs it less. Then the plan changes: it is paid by the year from
// now on, or billed on another day. The month is over or paid, and what it
// costs stays as it was: the account reads it in the rhythm it was charged in
// and on the day the plan was billed on then.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { HOUR, at, subscribed } from './helpers/an-add-on-beside-a-plan-that-moves.js';

const SIX = { net: 6 };

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a period of an add-on paid before its plan changed', () => {
    // [what, the subscription, the withdrawal, the change, the period, what comes off it, what it costs]
    const CASES = [
        [
            'billed with the plan, which goes over to a year inside it',
            { since: '2026-10-01', dmsCycle: null },
            { told: '2026-10-20', from: '2026-11-05', ...SIX },
            ['2026-11-16'],
            ['2026-11-01', -5.2, 9.8],
        ],
        [
            'in a rhythm the application rewrites with the plan’s',
            { since: '2026-10-01' },
            { told: '2026-10-20', from: '2026-11-05', ...SIX },
            ['2026-11-16', 'YEARLY', { dms: 'YEARLY' }],
            ['2026-11-01', -5.2, 9.8],
        ],
        [
            'in a rhythm of its own, which it keeps',
            { since: '2026-10-01' },
            { told: '2026-10-20', from: '2026-11-05', ...SIX },
            ['2026-11-16'],
            ['2026-11-01', -5.2, 9.8],
        ],
        [
            'a year, whose plan goes over to months at its end',
            { since: '2025-11-01', cycle: 'YEARLY', dmsCycle: null },
            { told: '2026-10-20', from: '2026-11-01', net: 60 },
            ['2027-11-01', 'MONTHLY'],
            ['2026-11-01', -60, 90],
        ],
        [
            'a February, whose plan is billed on the 28th from its end on and not on the 31st',
            { since: '2026-12-31' },
            { told: '2027-01-20', from: '2027-01-31', ...SIX },
            ['2027-02-28', 'MONTHLY'],
            ['2027-01-31', -6, 9],
        ],
        [
            'the same, billed with the plan, which goes over to a year then',
            { since: '2026-12-31', dmsCycle: null },
            { told: '2027-01-20', from: '2027-01-31', ...SIX },
            ['2027-02-28'],
            ['2027-01-31', -6, 9],
        ],
        [
            'a June, whose plan is billed on the 30th from its end on and not on the 31st',
            { since: '2027-03-31' },
            { told: '2027-05-20', from: '2027-05-31', ...SIX },
            ['2027-06-30', 'MONTHLY'],
            ['2027-05-31', -6, 9],
        ],
    ];

    for (const [what, subscription, { told, ...withdrawn }, change, period] of CASES) {
        const [begins, off, costs] = period;
        test(`${what}: it costs ${costs} before and after`, async () => {
            const tenant = await subscribed(subscription);
            const { contractSays } = await tenant.announces(told, withdrawn);
            const [day] = change;
            await tenant.runsTo(day);
            assert.equal(contractSays, off, 'what the contract takes off');
            assert.equal(tenant.costsFrom(begins), costs, 'before the change');

            await tenant.changes(...change);
            await tenant.account.renew(new Date(at(day).getTime() + HOUR));
            assert.equal(tenant.costsFrom(begins), costs, 'after it');

            const { length } = tenant.account.ledger.rows;
            await tenant.account.renew(new Date(at(day).getTime() + 2 * HOUR));
            assert.equal(tenant.account.ledger.rows.length, length, 'nothing is written twice');
        });
    }
});

// A year begins and ends on the same day of one month, which may be too short to
// tell the 30th from the 31st.
// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
describe('months of an add-on beside a year of its plan, once the plan is billed on the 31st', () => {
    for (const [what, since, changes] of [
        ['since 30 September, opened anew on 31 October', '2026-09-30', [['2026-10-31']]],
        ['since 28 February, opened anew on 31 May', '2026-02-28', [['2026-05-31']]],
        [
            'since 30 September, by the month from its end, by the year again on 31 October',
            '2025-09-30',
            [['2026-09-30', 'MONTHLY'], ['2026-10-31']],
        ],
        [
            'since 28 February, by the month from its end, by the year again on 31 March',
            '2026-02-28',
            [['2027-02-28', 'MONTHLY'], ['2027-03-31']],
        ],
    ]) {
        test(`${what}: a month paid before stays as it was`, async () => {
            const tenant = await subscribed({ since, cycle: 'YEARLY' });
            await tenant.announces(`${since}T02:00`, { from: since, ...SIX });
            const { account } = tenant;
            for (const change of changes) await tenant.changes(...change);
            const changed = at(changes.at(-1)[0]);
            await account.renew(new Date(changed.getTime() + HOUR));
            const paid = tenant.charged('bundle').filter(([begins]) => at(begins) < changed);
            assert.ok(paid.length > 0);
            for (const [begins] of paid) assert.equal(tenant.costsFrom(begins), 9, begins);
        });
    }
});

// @requirement SC-PRIC-074 — A reduction for days the feature turned out not to miss is taken back
describe('a month of an add-on, once its plan went over to a year inside it', () => {
    /** DMS billed with the plan, missing from 5 November, the plan paid by the year from the 16th. */
    async function reducedInNovember() {
        const tenant = await subscribed({ since: '2026-10-01', dmsCycle: null });
        const { withdrawal } = await tenant.announces('2026-10-20', { from: '2026-11-05', ...SIX });
        await tenant.changes('2026-11-16');
        return { tenant, withdrawal };
    }

    test('gives back a feature that returns by the days of the month', async () => {
        const { tenant, withdrawal } = await reducedInNovember();
        Object.assign(withdrawal, { liftedFrom: at('2026-11-21'), liftedAt: at('2026-11-20') });
        await tenant.runsTo('2026-11-22');
        // It was missing for 16 days, at 6 a month of 30.
        assert.equal(tenant.costsFrom('2026-11-01'), 15 - 3.2);
    });

    test('is credited its rest by the days of the month where DMS ends at once', async () => {
        const { tenant } = await reducedInNovember();
        await tenant.runsTo('2026-11-21');
        tenant.account.endAtOnce(at('2026-11-21'), 'booking-1');
        await tenant.account.charge(at('2026-11-21'));
        // Paid for 20 of the 30 days, and reduced for the 16 of them without DMS.
        assert.equal(tenant.costsFrom('2026-11-01'), 10 - 3.2);
    });
});

test('the last days of an add-on that ended keep their share of the month they lay in', async () => {
    const tenant = await subscribed({ since: '2026-11-01' });
    await tenant.announces('2026-11-20', { from: '2026-12-01', ...SIX });
    Object.assign(tenant.booking, {
        canceledAt: at('2026-11-20'),
        canceledEffectiveAt: at('2026-12-11'),
    });
    await tenant.runsTo('2026-12-05');
    // Ten of the 31 days to 1 January: 4.84 of the 15, and 1.94 of the 6 off it.
    assert.equal(tenant.costsFrom('2026-12-01'), 2.9);
    // From 5 December the plan's months have 30 days, counted from the 5th of November.
    await tenant.changes('2026-12-05');
    await tenant.runsTo('2026-12-12');
    assert.equal(tenant.costsFrom('2026-12-01'), 2.9);
});

test('a month beside which the account holds no period of the plan is read by its own length', async () => {
    const tenant = await subscribed({ since: '2026-10-01' });
    await tenant.announces('2026-10-20', { from: '2026-11-05', ...SIX });
    await tenant.changes('2026-11-16');
    const { rows } = tenant.account.ledger;
    const isTheMonth = ({ source, periodStart }) =>
        source === 'plan' && +periodStart === +at('2026-11-01');
    rows.splice(rows.findIndex(isTheMonth), 1);
    await tenant.runsTo('2026-11-20');
    assert.equal(tenant.costsFrom('2026-11-01'), 9.8);
});

// A run that fails leaves a period of DMS uncharged, and the next one that
// succeeds finds it, after the plan changed.
// @requirement SC-BUN-097 — Where a plan's billing day moves, its add-on pays each day once
describe('periods of an add-on charged for the first time after its plan changed', () => {
    /** `subscription` changed on 16 November, with no charge of DMS from `missing` on. */
    async function changedWithoutChargesFrom(missing, subscription) {
        const tenant = await subscribed(subscription);
        await tenant.announces('2026-10-20', { from: '2026-11-05', ...SIX });
        await tenant.changes('2026-11-16');
        const { ledger } = tenant.account;
        const isKept = ({ source, periodStart }) => source === 'plan' || periodStart < at(missing);
        ledger.rows.splice(0, Infinity, ...ledger.rows.filter(isKept));
        return tenant;
    }
    const WHOLE = ['2026-11-01', '2026-12-01', 15];

    for (const [what, day, expected] of [
        ['while it runs', '2026-11-20', [WHOLE]],
        ['after it', '2026-12-03', [WHOLE, ['2026-12-01', '2027-11-16', 143.84]]],
    ]) {
        test(`a month whose add-on then follows the plan into a year, ${what}: 15, less 5.20`, async () => {
            const tenant = await changedWithoutChargesFrom('2026-11-01', {
                since: '2026-10-01',
                dmsCycle: null,
            });
            await tenant.account.renew(at(day));
            assert.deepEqual(tenant.charged('bundle', '2026-11-01'), expected);
            assert.equal(tenant.costsFrom('2026-11-01'), 9.8);
        });
    }

    test('a month the renewal had opened on the day of the change, a few hours before it: a month', async () => {
        const tenant = await subscribed({ since: '2026-11-01T10:37', dmsCycle: null });
        await tenant.changes('2026-12-01T12:00');
        const { account } = tenant;
        const { rows } = account.ledger;
        const isDecembers = (row) =>
            row.source === 'bundle' && +row.periodStart > +at('2026-12-01');
        rows.splice(rows.findIndex(isDecembers), 1);
        await account.charge(at('2026-12-02'));
        assert.deepEqual(tenant.charged('bundle', '2026-12-01'), [
            ['2026-12-01T10:37', '2027-01-01T10:37', 15],
        ]);
    });

    test('two months of one that follows the plan into a year, each a month', async () => {
        const tenant = await changedWithoutChargesFrom('2026-10-01', {
            since: '2026-09-01',
            dmsCycle: null,
        });
        await tenant.account.renew(at('2026-12-03'));
        assert.deepEqual(tenant.charged('bundle', '2026-10-01'), [
            ['2026-10-01', '2026-11-01', 15],
            WHOLE,
            ['2026-12-01', '2027-11-16', 143.84],
        ]);
    });

    for (const [what, missing, first] of [
        ['two months of it', '2026-10-01', []],
        ['every one since its booking', '2026-09-01', [['2026-09-01', '2026-10-01', 15]]],
    ]) {
        test(`${what}, each to the day the plan was billed on then`, async () => {
            const tenant = await changedWithoutChargesFrom(missing, { since: '2026-09-01' });
            await tenant.account.renew(at('2026-12-03'));
            assert.deepEqual(tenant.charged('bundle', missing), [
                ...first,
                ['2026-10-01', '2026-11-01', 15],
                WHOLE,
                ['2026-12-01', '2026-12-16', 7.5],
            ]);
            assert.equal(tenant.costsFrom('2026-11-01'), 9.8);
        });
    }

    test('whose window no job had moved since October: November to the day of the change, then a month', async () => {
        const tenant = await changedWithoutChargesFrom('2026-11-01', { since: '2026-10-01' });
        Object.assign(tenant.booking, {
            currentPeriodStart: at('2026-10-01'),
            currentPeriodEnd: at('2026-11-01'),
        });
        await tenant.account.renew(at('2026-12-03'));
        assert.deepEqual(tenant.charged('bundle', '2026-11-01'), [
            ['2026-11-01', '2026-11-16', 7.5],
            ['2026-11-16', '2026-12-16', 15],
        ]);
    });
});

test('a year charged after its plan went over to months at its end is charged as a year', async () => {
    const tenant = await subscribed({ since: '2025-11-01', cycle: 'YEARLY', dmsCycle: null });
    await tenant.changes('2026-11-01', 'MONTHLY');
    await tenant.runsTo('2026-11-02');
    const { rows } = tenant.account.ledger;
    rows.splice(0, Infinity, ...rows.filter(({ source }) => source === 'plan'));
    await tenant.account.renew(at('2026-12-03'));
    assert.deepEqual(tenant.charged('bundle'), [
        ['2025-11-01', '2026-11-01', 150],
        ['2026-11-01', '2026-12-01', 15],
        ['2026-12-01', '2027-01-01', 15],
    ]);
});

test('a February charged after its plan moved from the 31st to the 28th costs a whole month', async () => {
    const tenant = await subscribed({ since: '2026-12-31' });
    await tenant.changes('2027-02-28', 'MONTHLY');
    await tenant.runsTo('2027-03-01');
    const { rows } = tenant.account.ledger;
    const inFebruary = tenant.charged('bundle', '2027-01-31');
    rows.splice(0, Infinity, ...rows.filter(({ source }) => source === 'plan'));
    await tenant.account.renew(at('2027-03-01'));
    assert.deepEqual(tenant.charged('bundle', '2027-01-31'), inFebruary);
    assert.deepEqual(inFebruary[0], ['2027-01-31', '2027-02-28', 15]);
});

test('months charged late beside a plan by the year since 29 February end on the 29th', async () => {
    const tenant = await subscribed({ since: '2028-02-29', cycle: 'YEARLY' });
    await tenant.runsTo('2029-06-10');
    const { rows } = tenant.account.ledger;
    const isKept = ({ source, periodStart }) => source === 'plan' || periodStart < at('2029-03-29');
    rows.splice(0, Infinity, ...rows.filter(isKept));
    await tenant.account.renew(at('2029-06-10'));
    // The year it is in begins and ends on a 28 February.
    assert.deepEqual(tenant.charged('bundle', '2029-02-28'), [
        ['2029-02-28', '2029-03-29', 15],
        ['2029-03-29', '2029-04-29', 15],
        ['2029-04-29', '2029-05-29', 15],
        ['2029-05-29', '2029-06-29', 15],
    ]);
});
