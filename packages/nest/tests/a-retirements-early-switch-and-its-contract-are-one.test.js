// A tenant told that their plan version is retired from 1 February 2027 takes
// the early switch to its replacement on 16 November 2026, halfway through a
// month they paid. What they pay goes by the contract the switch writes: the
// replacement at its own price, held at the 49 they paid until the date they
// were told, and none of the add-ons it includes. So the switch, those ends and
// the contract stand together or not at all, whatever else happens beside it.
//
// | beside the switch                                      | November to February |
// | ------------------------------------------------------ | -------------------- |
// | nothing, or a billing run before it, inside it, after  | 56.50 / 49 / 49 / 99 |
// | Signing booked in another tab; switched again          | 62.50 / 61 / 61 / 111 |
// | an add-on at 15 that costs 12 beside the replacement   | from December at 12  |
//
// STANDARD costs 49 and DMS 15; the replacement is BUSINESS at 99, or version 5
// of STANDARD at 52, and includes DMS. Signing costs 12 beside any plan.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    ON_SALE,
    SIGNING,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, refusedWith } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS } = ADD_ONS;
const RETIRED_FROM = utc('2027-02-01');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY, RETIRED_FROM];
const A_MOMENT = 5;

/** The tenant on STANDARD at 49, told that `replacement` takes its place, on 16 November. */
async function aTenantTold(t, replacement, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true, ...options });
    await tenant.tellsOfTheRetirement('pv-standard', replacement, RETIRED_FROM);
    tenant.at(CHANGE);
    return tenant;
}

const aMomentLater = (tenant) => tenant.at(new Date(Date.now() + A_MOMENT));
const isBoundTo = ({ account }) => account.subscription.planVersion.id;

/** The lines of the contract in force now, each as `[key, version, price]`. */
async function linesNow(tenant) {
    const { lineItems } = await tenant.contractAt(new Date());
    return lineItems.map((line) => [line.sourceKey, line.sourceVersionId, Number(line.priceNet)]);
}

const REPLACEMENTS = [
    ['BUSINESS at 99', 'pv-business', 99],
    ['version 5 of STANDARD at 52', 'pv-standard-5', 52],
];

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
// @requirement SC-SUB-059 — A subscriber may switch to the replacement early, at no more than they paid
describe('what the months cost once the switch and its contract are one', () => {
    /** Runs the account while it has read the subscription and not yet the contracts, with `work` in between. */
    const chargedAround = async (tenant, work, now) => {
        const { contracts } = tenant.account;
        const list = contracts.list.bind(contracts);
        let pending = work;
        contracts.list = async (...args) => {
            // The account asks for every contract, the lock for those running.
            const meanwhile = args[0].runningFrom ? null : pending;
            if (meanwhile) pending = null;
            await meanwhile?.();
            return list(...args);
        };
        await tenant.account.charge(now);
        assert.equal(pending, null, 'premise: the run read the contracts after the switch');
    };
    const BILLING_RUNS = {
        'no billing run beside it': (tenant, make) => make(),
        'a billing run before it is written': async (tenant, make) => {
            tenant.beforeTheLock(() => tenant.account.charge(new Date()));
            await make();
        },
        'a billing run after it': async (tenant, make) => {
            await make();
            aMomentLater(tenant);
            await tenant.account.charge(new Date());
        },
        'a billing run that read the subscription before it and the contracts after': (
            tenant,
            make,
        ) => chargedAround(tenant, make, CHANGE),
        'such a run whose time is later than the switch': (tenant, make) =>
            chargedAround(
                tenant,
                async () => {
                    await make();
                    aMomentLater(tenant);
                },
                new Date(CHANGE.getTime() + A_MOMENT),
            ),
    };

    for (const [replacement, id, price] of REPLACEMENTS) {
        for (const [what, runs] of Object.entries(BILLING_RUNS)) {
            test(`onto ${replacement}, ${what}`, async (t) => {
                const tenant = await aTenantTold(t, id);

                await runs(tenant, () => tenant.switchesEarly(id));

                assert.equal(isBoundTo(tenant), id);
                assert.deepEqual(await tenant.chargedBy(MONTHS), [56.5, 49, 49, price]);
            });
        }

        test(`onto ${replacement}, with Signing booked in another tab: refused, and made when it is asked for again`, async (t) => {
            const tenant = await aTenantTold(t, id);
            tenant.beforeTheLock((attempt) => (attempt === 1 ? tenant.book(SIGNING) : null));

            await assert.rejects(tenant.switchesEarly(id), refusedWith('SUBSCRIPTION_CHANGED'));
            assert.equal(isBoundTo(tenant), 'pv-standard');
            aMomentLater(tenant);
            await tenant.switchesEarly(id);

            assert.deepEqual(await tenant.chargedBy(MONTHS), [62.5, 61, 61, price + 12]);
        });
    }

    test('a cheaper replacement costs its own price from the next month, with none held', async (t) => {
        const tenant = await aTenantTold(t, 'pv-standard-2');

        await tenant.switchesEarly('pv-standard-2');

        const held = (await linesNow(tenant)).filter(([key]) => key.startsWith('retirement-hold'));
        assert.deepEqual(held, []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [56.5, 47, 47, 47]);
    });

    test('a month that begins on 31 January is held, and the next one is not', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', {
            addOns: [],
            startedAt: utc('2026-10-31'),
        });

        await tenant.switchesEarly('pv-business');

        // The months of the subscription begin on 30 November, 31 December, 31 January and 28 February.
        assert.deepEqual(
            await tenant.chargedBy([...MONTHS, utc('2027-03-01')]),
            [49, 49, 49, 99, 0],
        );
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('what the contract of the switch names', () => {
    test('the version told of, where another is on sale by now', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', {
            onSale: { ...ON_SALE, BUSINESS: 'pv-business-2' },
        });

        await tenant.switchesEarly('pv-business');

        assert.equal(isBoundTo(tenant), 'pv-business');
        assert.deepEqual((await linesNow(tenant))[0], ['BUSINESS', 'pv-business', 99]);
    });

    test('an add-on at the price its version has beside the replacement, whatever the installation’s own source says', async (t) => {
        const ARCHIVE = addOn('bv-archive', 'Archive', ['ARCHIVE'], 15, {
            pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '12.00', yearlyNet: null }],
        });
        const tenant = await aTenantTold(t, 'pv-business', {
            addOns: [ARCHIVE],
            alsoSold: [ARCHIVE],
            sourcePriceOf: ({ monthlyNet }) => Number(monthlyNet),
        });

        await tenant.switchesEarly('pv-business');

        const archive = (await linesNow(tenant)).find(([key]) => key === 'ARCHIVE');
        assert.deepEqual(archive, ['ARCHIVE', 'bv-archive', 12]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 61, 111]);
    });

    test('the end of a subscription cancelled for later', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', {
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: JANUARY },
        });

        await tenant.switchesEarly('pv-business');

        const { effectiveUntil } = await tenant.contractAt(new Date());
        assert.deepEqual(effectiveUntil, JANUARY);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [56.5, 49, 0, 0]);
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a switch refused before its contract, and one without an account', () => {
    test('beside an add-on without a price there: refused by the add-on’s name before one is composed', async (t) => {
        const BESIDE_STANDARD_ONLY = addOn('bv-trail', 'Trail', ['TRAIL'], 5, {
            monthlyNet: null,
            pricingOverrides: [{ planId: 'STANDARD', monthlyNet: '5.00', yearlyNet: null }],
        });
        const tenant = await aTenantTold(t, 'pv-business', {
            addOns: [BESIDE_STANDARD_ONLY],
            alsoSold: [BESIDE_STANDARD_ONLY],
        });
        const before = await tenant.stands();

        await assert.rejects(
            tenant.switchesEarly('pv-business'),
            refusedWith('RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW'),
        );

        assert.deepEqual(await tenant.stands(), before);
    });

    test('in a trial: refused, with nothing written', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });
        const before = await tenant.stands();

        await assert.rejects(
            tenant.switchesEarly('pv-business'),
            refusedWith('RETIREMENT_SWITCH_IN_TRIAL'),
        );

        assert.deepEqual(await tenant.stands(), before);
    });

    test('without an account: made with its contract all the same', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', { keepsAnAccount: false, heals: false });

        await tenant.switchesEarly('pv-business');

        assert.deepEqual((await linesNow(tenant))[0], ['BUSINESS', 'pv-business', 99]);
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a subscriber whose move changes their tax rate beside the switch', () => {
    test('refused, then agreed at the new rate', async (t) => {
        const tenant = await aTenantTold(t, 'pv-business', { taxAdapter: true });
        const { subscribers } = tenant.platform;
        tenant.beforeTheLock(async (attempt) => {
            if (attempt > 1) return;
            const { id } = await subscribers.findByTenantId('t1');
            await subscribers.updateContact(id, { country: 'DE' }, 'admin@example.com');
        });

        await assert.rejects(
            tenant.switchesEarly('pv-business'),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );
        assert.equal(isBoundTo(tenant), 'pv-standard');
        aMomentLater(tenant);
        await tenant.switchesEarly('pv-business');

        const { priceSnapshot } = await tenant.contractAt(new Date());
        assert.equal(priceSnapshot.vatRate, 19);
    });
});
