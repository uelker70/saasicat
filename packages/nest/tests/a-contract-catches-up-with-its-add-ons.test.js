// An add-on moves to another version, or ends, without the contract beside it:
// a run moves it in a trial, or the contract could not be written. What the
// subscriber is charged from the contract's first day hangs on that contract,
// so the charge journal has it written again — line for line, so that what the
// offer agreed stays — before it begins, or from now on where it has begun.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
    BOOKED,
    CONCLUDED,
    DECEMBER,
    JANUARY,
    START,
    TRIAL,
    aTenantWithAContractAhead,
    linesOf,
} from './helpers/a-contract-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { START10, promotion } from './helpers/checkout-catalogue.js';
import { ADD_ONS, LATER_VERSIONS } from './helpers/covered-add-ons.js';

const PLAN_LINE = ['plan', 'STANDARD', 49];
const CALENDAR_LINE = ['bundle', 'CALENDAR', 10];
const DMS_LINE = ['bundle', 'DMS', 15];
/** Version 2 of DMS, at 12 a month where version 1 costs 15. */
const DMS_2 = LATER_VERSIONS.dms2AtTwelve;
const DMS_2_LINE = ['bundle', 'DMS', 12];
/** Version 3 of DMS, at the price of version 2, which holds Calendar whole. */
const DMS_WITH_CALENDAR = {
    ...DMS_2,
    id: 'bv-dms-3',
    version: 3,
    features: [...ADD_ONS.dms.features, ...ADD_ONS.calendar.features],
};
/** Version 2 of Calendar, at 12 a month where version 1 costs 10. */
const CALENDAR_2 = { ...ADD_ONS.calendar, id: 'bv-calendar-2', version: 2, monthlyNet: '12.00' };
const CALENDAR_2_LINE = ['bundle', 'CALENDAR', 12];
const VERSIONS = [...Object.values(ADD_ONS), DMS_2, CALENDAR_2];
const ON_ITS_DATE = utc('2026-11-14');
/** The first moment the journal finds a contract that began without what runs. */
const LATE = utc('2026-11-20');

const chargedTo = ({ account }) =>
    account.ledger.rows
        .filter((row) => row.origin !== 'credit')
        .map((row) => [
            row.source,
            row.periodStart.toISOString().slice(0, 10),
            Number(row.amountNet),
        ]);

const versionsNamedBy = (contract) =>
    contract.lineItems.filter((line) => line.kind === 'bundle').map((line) => line.sourceVersionId);

const ended = (contract) => contract.effectiveUntil !== null;

/** The contract in force once the one before it was superseded. */
async function contractInForce(tenant) {
    return (await tenant.running()).find((contract) => !ended(contract));
}

/** No contract can be written while `work` runs. */
async function whileContractsFail(tenant, work) {
    const { contracts } = tenant.account;
    const { create } = contracts;
    contracts.create = () => Promise.reject(new Error('the contract store is down'));
    try {
        return await work();
    } finally {
        contracts.create = create;
    }
}

/** Changes the lines of every contract as the store holds them, as its source would have written them. */
function asItsSourceWrote(tenant, change) {
    for (const contract of tenant.account.contracts.byId.values()) {
        for (const line of contract.lineItems) change(line);
    }
}

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a run moves the add-on to another version in the trial', () => {
    for (const [what, move] of [
        ['a retirement on its date', 'retireOnItsDate'],
        ['a switch on its date', 'switchOnItsDate'],
    ]) {
        test(`${what}: the contract names the new version from its first day, beside what the offer agreed`, async (t) => {
            const tenant = await aTenantWithAContractAhead(t, {
                versions: VERSIONS,
                offer: { promoCode: 'START10' },
                promotions: [promotion()],
                promoCodes: [START10],
            });
            await tenant.book(ADD_ONS.dms);
            const before = await tenant.standing();
            const [booking] = tenant.account.bookings;

            const run = await tenant[move](booking, DMS_2, ON_ITS_DATE);

            assert.equal(run.failed, 0);
            const contract = await tenant.standing();
            assert.notEqual(contract.id, before.id);
            assert.deepEqual(contract.effectiveFrom, START);
            // Nobody was asked: what was agreed stays the booking of the 12th.
            assert.deepEqual(contract.agreedAt, BOOKED);
            assert.deepEqual(versionsNamedBy(contract), [DMS_2.id]);
            assert.deepEqual(
                linesOf(contract).filter(([kind]) => kind !== 'bundle'),
                linesOf(before).filter(([kind]) => kind !== 'bundle'),
            );
            assert.deepEqual(contract.promotionSnapshots, before.promotionSnapshots);

            await tenant.startsPaying();
            await tenant.pays(DECEMBER, JANUARY);
            assert.deepEqual(
                chargedTo(tenant).filter(([source]) => source !== 'discount'),
                [
                    ['plan', '2026-11-16', 49],
                    ['bundle', '2026-11-16', 12],
                    ['plan', '2026-12-16', 49],
                    ['bundle', '2026-12-16', 12],
                ],
            );
        });

        test(`${what}, whose contract cannot be written before it begins: its successor names the version, and the first period is charged once`, async (t) => {
            const tenant = await aTenantWithAContractAhead(t, { versions: VERSIONS });
            await tenant.book(ADD_ONS.dms);
            const concluded = await tenant.standing();
            await whileContractsFail(tenant, async () => {
                await tenant[move](tenant.account.bookings[0], DMS_2, ON_ITS_DATE);
                await tenant.startsPaying();
            });
            assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);

            tenant.at(LATE);
            await tenant.account.charge(LATE);

            const contract = await contractInForce(tenant);
            assert.deepEqual(linesOf(contract), [PLAN_LINE, DMS_2_LINE]);
            assert.deepEqual(contract.effectiveFrom, LATE);
            assert.deepEqual(contract.agreedAt, BOOKED);
            assert.equal(contract.priceSnapshot.totalNet, 61);
            assert.equal(contract.originalOfferId, concluded.originalOfferId);
            assert.deepEqual(contract.subscriber, concluded.subscriber);
            assert.deepEqual(contract.entitlementSnapshot.features, [
                'DASHBOARD',
                'DMS',
                'CALENDAR',
            ]);

            await tenant.account.charge(utc('2026-11-21'));
            await tenant.pays(DECEMBER, JANUARY);
            assert.deepEqual(chargedTo(tenant), [
                ['plan', '2026-11-16', 49],
                ['bundle', '2026-11-16', 12],
                ['plan', '2026-12-16', 49],
                ['bundle', '2026-12-16', 12],
            ]);
            assert.equal((await tenant.running()).length, 2);
            assert.deepEqual(tenant.frozen, []);
        });
    }

    test('a switch scheduled before the offer was concluded: the conclusion names the version booked, and the run on its date has the contract name the new one from its first day', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            versions: VERSIONS,
            beforeTheOffer: ({ account }) => {
                account.book({
                    bundleVersionId: ADD_ONS.dms.id,
                    startedAt: TRIAL,
                    createdAt: TRIAL,
                    pendingBundleVersionId: DMS_2.id,
                    pendingVersionEffectiveAt: ON_ITS_DATE,
                });
            },
        });
        const concluded = await tenant.standing();
        assert.deepEqual(linesOf(concluded), [PLAN_LINE, DMS_LINE]);

        const run = await tenant.switchOnItsDate(tenant.account.bookings[0], DMS_2, ON_ITS_DATE);

        assert.equal(run.failed, 0);
        const contract = await tenant.standing();
        assert.notEqual(contract.id, concluded.id);
        assert.deepEqual(contract.effectiveFrom, START);
        assert.deepEqual(linesOf(contract), [PLAN_LINE, DMS_2_LINE]);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 12],
        ]);
    });

    for (const [first, runsTheMoves] of [
        ['the moves', true],
        ['the switches', false],
    ]) {
        test(`a retirement and a switch both due, the run of ${first} first: the contract names the version switched to, and the first period costs it once`, async (t) => {
            const taken = LATER_VERSIONS.dms3AtSeventeen;
            const tenant = await aTenantWithAContractAhead(t, { versions: [...VERSIONS, taken] });
            await tenant.book(ADD_ONS.dms);
            const [booking] = tenant.account.bookings;
            tenant.tellsOfTheRetirement(booking, DMS_2, ON_ITS_DATE);
            const itsDay = utc('2026-11-15');
            tenant.at(itsDay);
            if (runsTheMoves) {
                assert.deepEqual(await tenant.runsTheMoves(), { moved: 1, failed: 0 });
                assert.deepEqual(versionsNamedBy(await tenant.standing()), [DMS_2.id]);
            }

            const run = await tenant.switchOnItsDate(booking, taken, itsDay);

            assert.deepEqual(run, { switched: 1, failed: 0 });
            assert.deepEqual(await tenant.runsTheMoves(), { moved: 0, failed: 0 });
            assert.equal(booking.bundleVersionId, taken.id);
            const contract = await tenant.standing();
            assert.deepEqual(contract.effectiveFrom, START);
            assert.deepEqual(versionsNamedBy(contract), [taken.id]);
            await tenant.startsPaying();
            assert.deepEqual(chargedTo(tenant), [
                ['plan', '2026-11-16', 49],
                ['bundle', '2026-11-16', 17],
            ]);
        });
    }

    // @requirement SC-MKT-036 — An offer's contract names the add-ons beside it, each on the version it runs on
    test('a switch scheduled before the offer was concluded, onto a version that holds another running add-on whole: that one ends neither with the conclusion nor with the switch, stays in the contract and is charged on', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            versions: [...VERSIONS, DMS_WITH_CALENDAR],
            beforeTheOffer: ({ account }) => {
                account.book({
                    bundleVersionId: ADD_ONS.dms.id,
                    startedAt: TRIAL,
                    createdAt: TRIAL,
                    pendingBundleVersionId: DMS_WITH_CALENDAR.id,
                    pendingVersionEffectiveAt: ON_ITS_DATE,
                });
                account.book({
                    bundleVersionId: ADD_ONS.calendar.id,
                    startedAt: TRIAL,
                    createdAt: TRIAL,
                });
            },
        });
        const [dms, calendar] = tenant.account.bookings;
        const calendarStands = () =>
            assert.deepEqual([calendar.canceledAt, calendar.canceledEffectiveAt], [null, null]);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, DMS_LINE, CALENDAR_LINE]);
        calendarStands();

        const run = await tenant.switchOnItsDate(dms, DMS_WITH_CALENDAR, ON_ITS_DATE);

        assert.equal(run.failed, 0);
        assert.equal(dms.bundleVersionId, DMS_WITH_CALENDAR.id, 'the premise: switched');
        calendarStands();
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE, DMS_2_LINE]);

        await tenant.startsPaying();
        await tenant.pays(DECEMBER, JANUARY);
        calendarStands();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 12],
            ['bundle', '2026-11-16', 10],
            ['plan', '2026-12-16', 49],
            ['bundle', '2026-12-16', 12],
            ['bundle', '2026-12-16', 10],
        ]);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on booked before a contract that never named it is taken in from now on, and its period is charged', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    tenant.account.book({
        bundleVersionId: ADD_ONS.calendar.id,
        startedAt: BOOKED,
        createdAt: BOOKED,
    });
    await whileContractsFail(tenant, () => tenant.startsPaying());

    tenant.at(LATE);
    await tenant.account.charge(LATE);

    assert.deepEqual(linesOf(await contractInForce(tenant)), [PLAN_LINE, CALENDAR_LINE]);
    assert.deepEqual(chargedTo(tenant), [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 10],
    ]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a contract that has begun is left alone', () => {
    /** The contract began on the 16th without the add-on booked on the 12th. */
    const begunWithoutTheAddOn = async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        tenant.account.book({
            bundleVersionId: ADD_ONS.calendar.id,
            startedAt: BOOKED,
            createdAt: BOOKED,
        });
        await whileContractsFail(tenant, () => tenant.startsPaying());
        tenant.at(LATE);
        return tenant;
    };

    test('while the trial lasts', async (t) => {
        const tenant = await begunWithoutTheAddOn(t);
        tenant.account.subscription.status = 'TRIAL';
        await tenant.account.charge(LATE);
        assert.equal((await tenant.all()).length, 1);
    });

    test('once the cancellation of the subscription has landed', async (t) => {
        const tenant = await begunWithoutTheAddOn(t);
        Object.assign(tenant.account.subscription, {
            canceledAt: LATE,
            canceledEffectiveAt: LATE,
        });
        await tenant.account.charge(LATE);
        assert.equal((await tenant.all()).length, 1);
    });

    test('where the add-on ended since', async (t) => {
        const tenant = await begunWithoutTheAddOn(t);
        Object.assign(tenant.account.bookings[0], { canceledAt: LATE, canceledEffectiveAt: LATE });
        await tenant.account.charge(LATE);
        assert.equal((await tenant.all()).length, 1);
    });

    test('where its plan holds every feature of the add-on, which is charged nothing', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        tenant.account.book({ bundleVersionId: ADD_ONS.dms.id, startedAt: BOOKED });
        await whileContractsFail(tenant, () => tenant.startsPaying());
        asItsSourceWrote(tenant, (line) => {
            if (line.kind === 'plan') line.featuresSnapshot = [...line.featuresSnapshot, 'DMS'];
        });
        await tenant.account.charge(LATE);
        assert.equal((await tenant.all()).length, 1);
        assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('a switch taken before a retirement’s date waits for its own contract, and the date takes it in', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, { versions: VERSIONS });
    const { id } = await tenant.book(ADD_ONS.dms);
    await tenant.startsPaying();
    // Switched before the date, and the contract that would hold its price
    // until then was not written.
    tenant.account.toldOfAddOnRetirement(id, {
        retired: ADD_ONS.dms.id,
        replacement: DMS_2.id,
        effectiveAt: DECEMBER,
    });
    await tenant.store.moveToVersion(id, ADD_ONS.dms.id, DMS_2.id);

    tenant.at(LATE);
    await tenant.account.charge(LATE);
    assert.deepEqual(versionsNamedBy(await contractInForce(tenant)), [ADD_ONS.dms.id]);

    await tenant.pays(DECEMBER, JANUARY);
    assert.deepEqual(linesOf(await contractInForce(tenant)), [PLAN_LINE, DMS_2_LINE]);
    assert.deepEqual(
        chargedTo(tenant).filter(([source]) => source === 'bundle'),
        [
            ['bundle', '2026-11-16', 15],
            ['bundle', '2026-12-16', 12],
        ],
    );
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('a contract that names its add-ons without their versions is left as it is, call after call', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    await tenant.book(ADD_ONS.calendar);
    asItsSourceWrote(tenant, (line) => {
        if (line.kind === 'bundle') line.sourceVersionId = null;
    });
    const written = (await tenant.all()).length;

    await tenant.startsPaying();
    for (const day of ['2026-11-17', '2026-11-18', '2026-11-19']) {
        tenant.at(utc(day));
        await tenant.account.charge(utc(day));
    }

    assert.equal((await tenant.all()).length, written);
    assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a cancellation the contract could not follow', () => {
    const cancelledWithoutItsContract = async (t, offer = {}) => {
        const tenant = await aTenantWithAContractAhead(t, { offer });
        const booking = await tenant.book(ADD_ONS.calendar);
        const before = linesOf(await tenant.standing());
        tenant.at(utc('2026-11-13'));
        await whileContractsFail(tenant, () => tenant.cancel(booking));
        assert.deepEqual(linesOf(await tenant.standing()), before);
        assert.deepEqual(before.at(-1), CALENDAR_LINE);
        return tenant;
    };

    test('is taken out before the contract begins', async (t) => {
        const tenant = await cancelledWithoutItsContract(t);

        await tenant.account.charge(ON_ITS_DATE);

        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE]);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
    });

    test('is taken out once, beside an add-on of the offer nobody booked: the next run takes no lock', async (t) => {
        const tenant = await cancelledWithoutItsContract(t, {
            bundleVersionIds: [ADD_ONS.dms.id],
        });
        let locked = 0;
        const { run } = tenant.transactions;
        tenant.transactions.run = (...args) => {
            locked += 1;
            return run.apply(tenant.transactions, args);
        };

        await tenant.account.charge(ON_ITS_DATE);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, DMS_LINE]);
        assert.equal(locked, 1);

        await tenant.account.charge(ON_ITS_DATE);
        assert.equal(locked, 1);
    });

    test('is taken out once it has begun, and nothing was charged for it', async (t) => {
        const tenant = await cancelledWithoutItsContract(t);
        await whileContractsFail(tenant, () => tenant.startsPaying());

        tenant.at(LATE);
        await tenant.account.charge(LATE);

        const contract = await contractInForce(tenant);
        assert.deepEqual(linesOf(contract), [PLAN_LINE]);
        assert.equal(contract.priceSnapshot.totalNet, 49);
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD']);
        assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a cancellation for a day after the start, which the contract could not follow', () => {
    /** Charged with the plan for the month to the 16th of December, when it ends. */
    const CHARGED = [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 10],
        ['plan', '2026-12-16', 49],
    ];
    const cancelledForDecember = async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);
        tenant.account.bookings[0].minimumTermEndsAt = DECEMBER;
        await whileContractsFail(tenant, () => tenant.cancel(booking));
        const { entitlementSnapshot } = await tenant.standing();
        assert.deepEqual(entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
        return tenant;
    };
    /** The add-on is billed until its end and granted by its booking, not by the contract. */
    const assertLeavesItToTheBooking = (contract) => {
        assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
        const { features, leftOutBundleVersionIds } = contract.entitlementSnapshot;
        assert.deepEqual([features, leftOutBundleVersionIds], [['DASHBOARD'], ['bv-calendar']]);
    };

    test('is followed before the contract begins, once', async (t) => {
        const tenant = await cancelledForDecember(t);

        await tenant.account.charge(ON_ITS_DATE);

        assertLeavesItToTheBooking(await tenant.standing());
        const written = (await tenant.all()).length;
        await tenant.startsPaying();
        await tenant.pays(DECEMBER, JANUARY);
        assert.equal((await tenant.all()).length, written);
        assert.deepEqual(chargedTo(tenant), CHARGED);
    });

    test('is followed once it has begun', async (t) => {
        const tenant = await cancelledForDecember(t);
        await whileContractsFail(tenant, () => tenant.startsPaying());

        tenant.at(LATE);
        await tenant.account.charge(LATE);

        assertLeavesItToTheBooking(await contractInForce(tenant));
        await tenant.pays(DECEMBER, JANUARY);
        assert.equal((await tenant.running()).length, 2);
        assert.deepEqual(chargedTo(tenant), CHARGED);
    });

    test('is followed after the add-on ended, and the contract grants it no longer', async (t) => {
        const tenant = await cancelledForDecember(t);
        await whileContractsFail(tenant, () => tenant.startsPaying());

        await tenant.pays(DECEMBER, JANUARY);

        const contract = await contractInForce(tenant);
        assert.deepEqual(linesOf(contract), [PLAN_LINE]);
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD']);
        assert.deepEqual(chargedTo(tenant), CHARGED);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on whose cancellation the contract followed stays gone once it ended, whatever moves the contract next', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        offer: { bundleVersionIds: [ADD_ONS.storage.id] },
    });
    const storage = await tenant.book(ADD_ONS.storage);
    tenant.account.bookings[0].minimumTermEndsAt = DECEMBER;
    await tenant.cancel(storage);
    tenant.at(ON_ITS_DATE);
    const dms = await tenant.book(ADD_ONS.dms);
    tenant.account.bookings[1].minimumTermEndsAt = DECEMBER;
    await whileContractsFail(tenant, () => tenant.cancel(dms));
    await whileContractsFail(tenant, () => tenant.startsPaying());

    await tenant.pays(DECEMBER, JANUARY);

    const contract = await contractInForce(tenant);
    assert.deepEqual(linesOf(contract), [PLAN_LINE]);
    const { features, quotas } = contract.entitlementSnapshot;
    assert.deepEqual([features, quotas.storageGb ?? 0], [['DASHBOARD'], 0]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on cancelled before the offer was concluded is granted until its end by its booking, and the contract stands', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        beforeTheOffer: ({ account }) =>
            account.book({
                bundleVersionId: ADD_ONS.storage.id,
                startedAt: utc('2026-11-04'),
                canceledAt: utc('2026-11-05'),
                canceledEffectiveAt: DECEMBER,
            }),
    });

    await tenant.startsPaying();
    await tenant.pays(DECEMBER, JANUARY);

    const contracts = await tenant.all();
    assert.deepEqual(contracts.map(linesOf), [[PLAN_LINE, ['bundle', 'STORAGE', 5]]]);
    const { quotas, leftOutBundleVersionIds } = contracts[0].entitlementSnapshot;
    assert.deepEqual(
        [quotas, leftOutBundleVersionIds],
        [{ users: 5, storageGb: 0 }, ['bv-storage']],
    );
    assert.deepEqual(chargedTo(tenant), [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 5],
        ['plan', '2026-12-16', 49],
    ]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on taken in that is cancelled for later leaves the one the offer names, which it holds', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        offer: { bundleVersionIds: [ADD_ONS.calendar.id] },
    });
    tenant.account.book({
        bundleVersionId: ADD_ONS.premium.id,
        startedAt: BOOKED,
        canceledAt: BOOKED,
        canceledEffectiveAt: DECEMBER,
    });

    await tenant.account.charge(ON_ITS_DATE);

    const contract = await tenant.standing();
    assert.deepEqual(linesOf(contract), [
        PLAN_LINE,
        CALENDAR_LINE,
        ['bundle', 'PREMIUM_ALLROUND', 25],
    ]);
    assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);

    await tenant.book(ADD_ONS.storage);

    const { features, quotas } = (await tenant.standing()).entitlementSnapshot;
    assert.deepEqual([features, quotas.storageGb], [['DASHBOARD', 'CALENDAR'], 50]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on is taken in beside a cancelled one that holds it: it runs on past that end', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    tenant.account.book({
        bundleVersionId: ADD_ONS.premium.id,
        startedAt: CONCLUDED,
        canceledAt: BOOKED,
        canceledEffectiveAt: DECEMBER,
    });
    tenant.account.book({ bundleVersionId: ADD_ONS.calendar.id, startedAt: BOOKED });

    await tenant.account.charge(ON_ITS_DATE);

    const contract = await tenant.standing();
    assert.deepEqual(linesOf(contract), [
        PLAN_LINE,
        ['bundle', 'PREMIUM_ALLROUND', 25],
        CALENDAR_LINE,
    ]);
    assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('an add-on that adds to a quota is taken in, though the plan holds its features', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    tenant.account.book({ bundleVersionId: ADD_ONS.dmsPlus.id, startedAt: BOOKED });
    asItsSourceWrote(tenant, (line) => {
        if (line.kind === 'plan') line.featuresSnapshot = [...line.featuresSnapshot, 'DMS'];
    });

    await tenant.account.charge(ON_ITS_DATE);

    const contract = await tenant.standing();
    assert.deepEqual(linesOf(contract), [PLAN_LINE, ['bundle', 'DMS_PLUS', 20]]);
    assert.equal(contract.entitlementSnapshot.quotas.storageGb, 10);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a contract that names an add-on whose earlier booking was cancelled', () => {
    /** Concluded with `offer` beside Calendar, booked on the 2nd and cancelled on the 5th for `ends`. */
    const besideCalendarCancelledFor = (t, ends, offer = {}) =>
        aTenantWithAContractAhead(t, {
            offer,
            versions: VERSIONS,
            beforeTheOffer: ({ account }) =>
                account.book({
                    bundleVersionId: ADD_ONS.calendar.id,
                    startedAt: utc('2026-11-02'),
                    canceledAt: utc('2026-11-05'),
                    canceledEffectiveAt: ends,
                }),
        });
    const NAMES_CALENDAR = { bundleVersionIds: [ADD_ONS.calendar.id] };

    test('keeps it as agreed where the offer names it again after the booking ended', async (t) => {
        const tenant = await besideCalendarCancelledFor(t, utc('2026-11-05'), NAMES_CALENDAR);

        await tenant.book(ADD_ONS.dms);
        await tenant.account.charge(ON_ITS_DATE);

        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE, DMS_LINE]);
    });

    test('keeps it as agreed where the offer names it while the booking still runs, before and after that ends', async (t) => {
        const tenant = await besideCalendarCancelledFor(t, DECEMBER, NAMES_CALENDAR);

        const dms = await tenant.book(ADD_ONS.dms);

        const ahead = await tenant.standing();
        assert.deepEqual(linesOf(ahead), [PLAN_LINE, CALENDAR_LINE, DMS_LINE]);
        assert.deepEqual(ahead.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR', 'DMS']);
        assert.equal(ahead.entitlementSnapshot.leftOutBundleVersionIds, undefined);

        // DMS ends with that booking of Calendar, and has the contract written again after it.
        tenant.account.bookings[1].minimumTermEndsAt = DECEMBER;
        await whileContractsFail(tenant, () => tenant.cancel(dms));
        await whileContractsFail(tenant, () => tenant.startsPaying());
        await tenant.pays(DECEMBER, JANUARY);

        const after = await contractInForce(tenant);
        assert.deepEqual(after.effectiveFrom, DECEMBER);
        assert.deepEqual(linesOf(after), [PLAN_LINE, CALENDAR_LINE]);
        assert.deepEqual(after.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
    });

    test('stands as concluded where the application books it anew, which is charged past the end of the other', async (t) => {
        const tenant = await besideCalendarCancelledFor(t, DECEMBER, NAMES_CALENDAR);
        tenant.account.book({ bundleVersionId: ADD_ONS.calendar.id, startedAt: BOOKED });

        await tenant.startsPaying();
        await tenant.pays(DECEMBER, JANUARY);

        assert.equal((await tenant.all()).length, 1);
        const inDecember = chargedTo(tenant).filter(([, from]) => from === '2026-12-16');
        assert.deepEqual(inDecember, [
            ['plan', '2026-12-16', 49],
            ['bundle', '2026-12-16', 10],
        ]);
    });

    test('keeps it as agreed, in the version a retirement moves that booking to, before and after that ends', async (t) => {
        const tenant = await besideCalendarCancelledFor(t, DECEMBER, NAMES_CALENDAR);

        await tenant.retireOnItsDate(tenant.account.bookings[0], CALENDAR_2, ON_ITS_DATE);

        const ahead = await tenant.standing();
        assert.deepEqual(linesOf(ahead), [PLAN_LINE, CALENDAR_2_LINE]);
        assert.deepEqual(ahead.originalBundleVersionIds, [CALENDAR_2.id]);
        assert.deepEqual(ahead.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
        assert.equal(ahead.entitlementSnapshot.leftOutBundleVersionIds, undefined);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 12],
        ]);

        // DMS, whose booking missed the contract, has it written again as that booking ends.
        tenant.account.book({ bundleVersionId: ADD_ONS.dms.id, startedAt: BOOKED });
        await tenant.pays(DECEMBER, JANUARY);

        const after = await contractInForce(tenant);
        assert.deepEqual(linesOf(after), [PLAN_LINE, CALENDAR_2_LINE, DMS_LINE]);
        assert.deepEqual(after.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR', 'DMS']);
    });

    for (const [what, earlier] of [
        ['', []],
        [', beside one that ended before', [utc('2026-11-05')]],
    ]) {
        for (const [missed, cancelled] of [
            ['the move', (tenant, cancel) => cancel()],
            ['the move and the cancellation', whileContractsFail],
        ]) {
            test(`loses it with a booking moved to another version and cancelled, though ${missed} missed the contract${what}`, async (t) => {
                const tenant = await aTenantWithAContractAhead(t, { versions: VERSIONS });
                for (const over of earlier) {
                    tenant.account.book({
                        bundleVersionId: ADD_ONS.calendar.id,
                        startedAt: utc('2026-11-02'),
                        canceledAt: over,
                        canceledEffectiveAt: over,
                    });
                }
                const { id } = await tenant.book(ADD_ONS.calendar);
                const booking = tenant.account.bookings.find((one) => one.id === id);
                await whileContractsFail(tenant, () =>
                    tenant.retireOnItsDate(booking, CALENDAR_2, ON_ITS_DATE),
                );
                tenant.at(utc('2026-11-15'));
                await cancelled(tenant, () => tenant.cancel(booking));

                await tenant.account.charge(new Date('2026-11-15T12:00:00Z'));

                assert.equal(booking.bundleVersionId, CALENDAR_2.id);
                assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE]);
            });
        }
    }

    // As an earlier release concluded it, and as one is that a cancellation declared a moment
    // before was written after.
    for (const [what, ends, lines, leftOut] of [
        ['before it begins', utc('2026-11-15'), [PLAN_LINE], undefined],
        ['after it began', DECEMBER, [PLAN_LINE, CALENDAR_LINE], ['bv-calendar']],
    ]) {
        for (const [since, change, added] of [
            ['as concluded', async () => {}, []],
            ['written again since', (tenant) => tenant.book(ADD_ONS.dms), [DMS_LINE]],
        ]) {
            test(`learns of the end where only a line names it, ${since}, and the booking ends ${what}`, async (t) => {
                const tenant = await aTenantWithAContractAhead(t, {
                    beforeTheOffer: ({ account }) =>
                        account.book({ bundleVersionId: ADD_ONS.calendar.id, startedAt: BOOKED }),
                });
                await change(tenant);
                const { lineItems, agreedAt, entitlementSnapshot } = await tenant.standing();
                assert.deepEqual(linesOf({ lineItems }), [PLAN_LINE, CALENDAR_LINE, ...added]);
                assert.equal(entitlementSnapshot?.leftOutBundleVersionIds, undefined);
                Object.assign(tenant.account.bookings[0], {
                    canceledAt: new Date(agreedAt.getTime() - 1),
                    canceledEffectiveAt: ends,
                });

                await tenant.account.charge(ON_ITS_DATE);

                const contract = await tenant.standing();
                assert.deepEqual(linesOf(contract), [...lines, ...added]);
                assert.ok(!contract.entitlementSnapshot.features.includes('CALENDAR'));
                assert.deepEqual(contract.entitlementSnapshot.leftOutBundleVersionIds, leftOut);
            });
        }
    }

    for (const [what, after, lines] of [
        [
            'keeps it where the booking was over before it was agreed',
            -1,
            [PLAN_LINE, CALENDAR_LINE],
        ],
        ['loses it with the booking that ended as it was agreed', 0, [PLAN_LINE]],
    ]) {
        test(`${what}, where no offer says so`, async (t) => {
            const tenant = await aTenantWithAContractAhead(t, { offer: NAMES_CALENDAR });
            const { id, agreedAt } = await tenant.standing();
            const contracts = tenant.account.contracts.byId;
            contracts.set(id, { ...contracts.get(id), originalOfferId: null });
            tenant.account.book({
                bundleVersionId: ADD_ONS.calendar.id,
                startedAt: utc('2026-11-02'),
                canceledAt: utc('2026-11-05'),
                canceledEffectiveAt: new Date(agreedAt.getTime() + after),
            });

            await tenant.account.charge(ON_ITS_DATE);

            assert.deepEqual(linesOf(await tenant.standing()), lines);
        });
    }
});
