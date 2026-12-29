// Whoever subscribes again while a feature is missing was shown that it is
// missing, and concluded without the right to end at once because of it. So a
// withdrawal announced before the return is neither listed to the tenant nor
// opens an end, while one announced since then does both, as for everybody.
//
// The return is the platform's own, over one account and its contracts; the
// end at once reads the same stores.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { EndAtOnceService, givenPlanCatalogSource } from '../dist/billing/index.js';
import {
    STANDARD_YEARLY,
    aChargedTenant,
    comesBack,
    endedAtOnce,
    replacedByNoneInForce,
    withdrawal,
} from './helpers/a-return-over-its-account.js';
import { line } from './helpers/charge-journal.js';
import { partiesNamed } from './helpers/contract-parties.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import {
    ADMIN,
    CATALOG,
    RETURN_AT,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    TENANT,
    V3,
} from './helpers/subscription-return.js';

const DAY = 86_400_000;
const daysAfter = (at, days) => new Date(at.getTime() + days * DAY);
const ENDED_ON_THE_10TH = new Date('2026-10-10T08:00:00.000Z');
const BEFORE_THE_END = new Date('2026-10-05T08:00:00.000Z');
const ONCE_BACK = daysAfter(RETURN_AT, 1);
const CONFIRMED = { by: 'web:anna@fahrschule-weber.example:tenant-billing' };
const NOT_REACHED = 'FEATURE_WITHDRAWAL_DOES_NOT_REACH';

/** What an add-on's booking was told: 2 a month off. */
const addOnLine = (booking) => ({
    line: 'bundle',
    key: 'ARCHIVE',
    label: 'Archive',
    subscriptionBundleId: booking.id,
    billingCycle: 'MONTHLY',
    reductionNet: 2,
});

/**
 * The tenant on STANDARD, whose version grants REPORTS, charged for October —
 * in an installation that keeps no contracts where `keepsContracts` is false.
 */
async function aTenant({ cycle = 'MONTHLY', addOn = false, keepsContracts = true } = {}) {
    const world = await aChargedTenant({
        cycle,
        addOn,
        bindsPlanVersion: keepsContracts,
        row: { planVersionId: V3.id },
        lines: [
            line('plan', 'STANDARD', 49, {
                sourceVersionId: V3.id,
                billingCycle: cycle.toLowerCase(),
                featuresSnapshot: ['REPORTS'],
            }),
        ],
    });
    if (keepsContracts) return { ...world, keepsContracts };
    world.tenant.contracts.byId.clear();
    return { ...world, old: null, keepsContracts };
}

/** The subscription ends at once at `end`, and is started again at `back`. */
async function endsAndComesBack(t, world, end, back) {
    const { tenant } = world;
    await endedAtOnce(world, end);
    t.mock.timers.enable({ apis: ['Date'], now: back.getTime() });
    await tenant.service.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, back);
    t.mock.timers.reset();
    // Where the platform's write binds no version, the application binds it.
    tenant.subscription.row.planVersionId ??= V3.id;
    const contracts = await tenant.contracts.list({ tenantId: TENANT });
    return { ...world, old: contracts.find(({ status }) => status === 'active') ?? null };
}

/** Records `withdrawn` and what the subscription was told of it. */
function announce(world, { withdrawn, notice }) {
    world.withdrawals.push(withdrawn);
    world.told.push(notice);
}

/** Writes a contract at the terms of the first one, running on from `effectiveFrom`. */
const concluded = ({ tenant, old }, { effectiveFrom, agreedAt }) =>
    tenant.contracts.create({
        ...old,
        status: 'active',
        effectiveFrom,
        effectiveUntil: null,
        agreedAt,
        parties: partiesNamed('Fahrschule Weber'),
    });

/**
 * The service a tenant ends at once through, over the stores of `world`;
 * `recordsEnds` is false where the installation records no ends.
 */
function endingsOf({ tenant, told, withdrawals, keepsContracts }, { recordsEnds = true } = {}) {
    const { row } = tenant.subscription;
    const recorded = [];
    const service = new EndAtOnceService(
        { list: async () => withdrawals },
        {
            listForSubscription: async (id) => told.filter((one) => one.subscriptionId === id),
            record: async (records) => recorded.push(...records),
        },
        tenant.subscription,
        {
            async cancelSubscription(tenantId, { canceledAt, effectiveAt }) {
                Object.assign(row, {
                    canceledAt,
                    canceledEffectiveAt: effectiveAt,
                    status: 'CANCELED',
                });
                return { canceledAt, canceledEffectiveAt: effectiveAt, alreadyCanceled: false };
            },
        },
        givenPlanCatalogSource(CATALOG),
        tenant.entitlements,
        { tell: async () => true },
        tenant.bookings,
        { findVersionById: async () => ({ features: ['ARCHIVE'] }) },
        null,
        null,
        { timeZone: 'Europe/Berlin' },
        null,
        keepsContracts ? tenant.contractService : null,
        recordsEnds ? tenant.ends : null,
        null,
        null,
        null,
        null,
        bookingLockOver({
            subscriptionUsage: tenant.subscription,
            bookings: tenant.bookings,
            entitlements: tenant.entitlements,
        }),
    );
    return {
        service,
        recorded,
        /** What the tenant's page is told at `at`: each withdrawal, and what it offers. */
        async offeredAt(at) {
            const listed = await service.withdrawalsOf(TENANT, at);
            return listed.map(({ withdrawalId, lines, endable }) => ({
                withdrawalId,
                reduced: lines.map(({ reduced }) => reduced),
                endable,
            }));
        },
    };
}

/** That ending is refused with `code`, shown first or confirmed, and nothing was recorded. */
async function assertRefused(
    { service, recorded },
    code,
    at,
    { id = 'fw-1', booking = null } = {},
) {
    const refusedWith = (error) => error.getResponse?.().code === code;
    await assert.rejects(service.preview(TENANT, id, booking, at), refusedWith, 'shown');
    await assert.rejects(service.end(TENANT, id, booking, at, CONFIRMED), refusedWith, 'confirmed');
    assert.deepEqual(recorded, [], 'nothing recorded');
}

const THE_PLAN = { subscription: true, subscriptionBundleIds: [] };

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('a tenant back while a feature withdrawn before is missing', () => {
    for (const [what, cycle, dates, at] of [
        ['by the month', 'MONTHLY', {}, ONCE_BACK],
        ['by the year', 'YEARLY', {}, ONCE_BACK],
        ['in the moment it is back', 'MONTHLY', {}, RETURN_AT],
        [
            'whose return is known, and lies ahead',
            'MONTHLY',
            { liftedFrom: new Date('2027-01-10T00:00:00.000Z') },
            ONCE_BACK,
        ],
        [
            'announced before the return, and missing only since',
            'MONTHLY',
            { effectiveFrom: daysAfter(RETURN_AT, 5) },
            daysAfter(RETURN_AT, 6),
        ],
    ]) {
        test(`${what}: is offered nothing for it, and may not end at once`, async (t) => {
            const world = await aTenant({ cycle });
            announce(world, withdrawal('fw-1', cycle, 5, dates));
            await endedAtOnce(world, ENDED_ON_THE_10TH);
            const choice = cycle === 'YEARLY' ? STANDARD_YEARLY : STANDARD_MONTHLY;
            await comesBack(t, world, RETURN_AT, choice);
            const endings = endingsOf(world);

            assert.deepEqual(await endings.offeredAt(at), []);
            await assertRefused(endings, NOT_REACHED, at);
        });
    }

    test('nor may the add-on that ended with the subscription', async (t) => {
        const world = await aTenant({ addOn: true });
        const lines = [addOnLine(world.booking)];
        announce(world, withdrawal('fw-1', 'MONTHLY', 2, { featureKey: 'ARCHIVE', lines }));
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        await comesBack(t, world, RETURN_AT);
        const endings = endingsOf(world);

        assert.deepEqual(await endings.offeredAt(ONCE_BACK), []);
        await assertRefused(endings, NOT_REACHED, ONCE_BACK, { booking: world.booking.id });
    });

    test('nor after a contract written a moment after the end, which ended as it began', async (t) => {
        const world = await aTenant();
        announce(world, withdrawal('fw-1', 'MONTHLY', 5));
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        await replacedByNoneInForce(world, new Date(ENDED_ON_THE_10TH.getTime() + 1_000), [[]]);
        await comesBack(t, world, RETURN_AT);
        const endings = endingsOf(world);

        assert.deepEqual(await endings.offeredAt(ONCE_BACK), []);
        await assertRefused(endings, NOT_REACHED, ONCE_BACK);
    });

    test('nor after a trial that wrote no contract, whose end alone is on record', async (t) => {
        const world = await aTenant();
        announce(world, withdrawal('fw-1', 'MONTHLY', 5));
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        world.tenant.contracts.byId.delete(world.old.id);
        await comesBack(t, world, RETURN_AT);
        const endings = endingsOf(world);

        assert.deepEqual(await endings.offeredAt(ONCE_BACK), []);
        await assertRefused(endings, NOT_REACHED, ONCE_BACK);
    });
});

// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('the right to end at once beside an end and a return', () => {
    test('a feature withdrawn once the tenant is back opens it, beside one withdrawn before that does not', async (t) => {
        const world = await aTenant();
        announce(world, withdrawal('fw-1', 'MONTHLY', 5));
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        await comesBack(t, world, RETURN_AT);
        const since = { announcedAt: ONCE_BACK, effectiveFrom: ONCE_BACK };
        announce(world, withdrawal('fw-2', 'MONTHLY', 5, since));
        const at = daysAfter(ONCE_BACK, 1);
        const endings = endingsOf(world);

        assert.deepEqual(await endings.offeredAt(at), [
            { withdrawalId: 'fw-2', reduced: [true], endable: THE_PLAN },
        ]);
        await assertRefused(endings, NOT_REACHED, at);
        const ended = await endings.service.end(TENANT, 'fw-2', null, at, CONFIRMED);
        assert.equal(ended.endsAt, at.toISOString());
        assert.deepEqual(world.tenant.subscription.row.canceledEffectiveAt, at);
    });

    test('so does one that takes away an add-on booked once back, for that booking', async (t) => {
        const world = await aTenant();
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        await comesBack(t, world, RETURN_AT);
        const booking = await world.tenant.bookings.add({
            subscriptionId: SUBSCRIPTION,
            bundleVersionId: 'bv-archive-1',
            startedAt: RETURN_AT,
            billingCycle: 'MONTHLY',
        });
        announce(
            world,
            withdrawal('fw-2', 'MONTHLY', 2, {
                featureKey: 'ARCHIVE',
                lines: [addOnLine(booking)],
                announcedAt: ONCE_BACK,
                effectiveFrom: ONCE_BACK,
            }),
        );

        assert.deepEqual(await endingsOf(world).offeredAt(daysAfter(ONCE_BACK, 1)), [
            {
                withdrawalId: 'fw-2',
                reduced: [true],
                endable: { subscription: false, subscriptionBundleIds: [booking.id] },
            },
        ]);
    });

    test('an end taken back before its day keeps it: the agreement is the same', async () => {
        const world = await aTenant();
        announce(world, withdrawal('fw-1', 'MONTHLY', 5));
        const { contracts } = world.tenant;
        // Cancelled for the end of October, and taken back on the 3rd.
        const takenBack = new Date('2026-10-03T08:00:00.000Z');
        await contracts.terminate(world.old.id, {
            tenantId: TENANT,
            effectiveUntil: takenBack,
            status: 'superseded',
        });
        await concluded(world, { effectiveFrom: takenBack, agreedAt: takenBack });
        const endings = endingsOf(world);

        assert.deepEqual(await endings.offeredAt(BEFORE_THE_END), [
            { withdrawalId: 'fw-1', reduced: [true], endable: THE_PLAN },
        ]);
        await endings.service.preview(TENANT, 'fw-1', null, BEFORE_THE_END);
    });

    test('ended and not back, it is refused as ended rather than as never reached', async () => {
        const world = await aTenant();
        announce(world, withdrawal('fw-1', 'MONTHLY', 5));
        await endedAtOnce(world, ENDED_ON_THE_10TH);
        const endings = endingsOf(world);

        for (const at of [ENDED_ON_THE_10TH, daysAfter(ENDED_ON_THE_10TH, 1)]) {
            assert.deepEqual(await endings.offeredAt(at), [
                {
                    withdrawalId: 'fw-1',
                    reduced: [false],
                    endable: { subscription: false, subscriptionBundleIds: [] },
                },
            ]);
            await assertRefused(endings, 'FEATURE_WITHDRAWAL_ALREADY_ENDED', at);
        }
    });

    for (const [what, agreedAt, offered] of [
        ['concluded a moment before the announcement', '2026-08-20T07:59:59.999Z', true],
        ['concluded in the moment of the announcement', '2026-08-20T08:00:00.000Z', true],
        ['concluded a moment after it', '2026-08-20T08:00:00.001Z', false],
    ]) {
        test(`an offer ${what}, for after the end: ${offered ? 'may' : 'may not'} end at once`, async () => {
            const world = await aTenant();
            announce(world, withdrawal('fw-1', 'MONTHLY', 5));
            await endedAtOnce(world, ENDED_ON_THE_10TH);
            await concluded(world, { effectiveFrom: RETURN_AT, agreedAt: new Date(agreedAt) });
            Object.assign(world.tenant.subscription.row, {
                status: 'ACTIVE',
                canceledAt: null,
                canceledEffectiveAt: null,
            });
            const endings = endingsOf(world);

            assert.equal((await endings.offeredAt(ONCE_BACK)).length, offered ? 1 : 0);
            if (offered) await endings.service.preview(TENANT, 'fw-1', null, ONCE_BACK);
            else await assertRefused(endings, NOT_REACHED, ONCE_BACK);
        });
    }
});

const msAfter = (at, ms) => new Date(at.getTime() + ms);
const ENDED_AGAIN = daysAfter(RETURN_AT, 10);
const BACK_AGAIN = daysAfter(RETURN_AT, 14);

/** The withdrawal `fw-1` announced at `at`, and missing from then on. */
const announcedAt = (at) =>
    withdrawal('fw-1', 'MONTHLY', 5, { announcedAt: at, effectiveFrom: at });

/** Asserts that the withdrawal is listed, shown and ends the subscription at `at`, or none of it. */
async function assertOpens(world, opens, at) {
    const endings = endingsOf(world);
    const offered = [{ withdrawalId: 'fw-1', reduced: [true], endable: THE_PLAN }];
    assert.deepEqual(await endings.offeredAt(at), opens ? offered : [], 'listed');
    if (!opens) return assertRefused(endings, NOT_REACHED, at);
    await endings.service.preview(TENANT, 'fw-1', null, at);
    const ended = await endings.service.end(TENANT, 'fw-1', null, at, CONFIRMED);
    assert.equal(ended.endsAt, at.toISOString());
}

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
// @requirement SC-CANC-024 — While a feature it holds is withdrawn, a subscription may end at once
describe('a withdrawal around a return, with contracts and without', () => {
    const KEEPS = { 'under contracts': true, 'in an installation without contracts': false };

    for (const [where, keepsContracts] of Object.entries(KEEPS)) {
        for (const [when, at, opens] of [
            ['before the end', BEFORE_THE_END, false],
            ['between the end and the return', daysAfter(ENDED_ON_THE_10TH, 1), false],
            ['a moment before the return', msAfter(RETURN_AT, -1), false],
            ['in the moment of the return', RETURN_AT, true],
            ['a moment after the return', msAfter(RETURN_AT, 1), true],
        ]) {
            test(`${where}, announced ${when}: ${opens ? 'opens' : 'does not open'} the end at once`, async (t) => {
                const world = await aTenant({ keepsContracts });
                const back = await endsAndComesBack(t, world, ENDED_ON_THE_10TH, RETURN_AT);
                announce(back, announcedAt(at));

                await assertOpens(back, opens, daysAfter(ONCE_BACK, 1));
            });
        }

        for (const [when, at, opens] of [
            ['once back the first time', ONCE_BACK, false],
            ['between the second end and the second return', daysAfter(ENDED_AGAIN, 1), false],
            ['a moment before the second return', msAfter(BACK_AGAIN, -1), false],
            ['in the moment of the second return', BACK_AGAIN, true],
        ]) {
            test(`${where}, back a second time, announced ${when}: ${opens ? 'opens' : 'does not open'} it`, async (t) => {
                const world = await aTenant({ keepsContracts });
                const once = await endsAndComesBack(t, world, ENDED_ON_THE_10TH, RETURN_AT);
                const twice = await endsAndComesBack(t, once, ENDED_AGAIN, BACK_AGAIN);
                announce(twice, announcedAt(at));

                await assertOpens(twice, opens, daysAfter(BACK_AGAIN, 1));
            });
        }
    }

    test('without contracts, ended and not back, it is refused as ended', async () => {
        const world = await aTenant({ keepsContracts: false });
        announce(world, announcedAt(BEFORE_THE_END));
        await endedAtOnce(world, ENDED_ON_THE_10TH);

        await assertRefused(
            endingsOf(world),
            'FEATURE_WITHDRAWAL_ALREADY_ENDED',
            daysAfter(ENDED_ON_THE_10TH, 1),
        );
    });

    for (const [when, at, opens] of [
        ['a moment before the last end', msAfter(ENDED_AGAIN, -1), false],
        ['in the moment of the last end', ENDED_AGAIN, true],
    ]) {
        test(`without contracts, running on past an end that was never lifted, announced ${when}: ${opens ? 'opens' : 'does not open'} it`, async (t) => {
            const world = await aTenant({ keepsContracts: false });
            const once = await endsAndComesBack(t, world, ENDED_ON_THE_10TH, RETURN_AT);
            const twice = await endsAndComesBack(t, once, ENDED_AGAIN, BACK_AGAIN);
            const { ends } = twice.tenant;
            const listed = ends.listEndsOfTenant.bind(ends);
            ends.listEndsOfTenant = async (tenantId) =>
                (await listed(tenantId)).map((end) =>
                    end.endsAt < ENDED_AGAIN ? end : { ...end, liftedAt: null },
                );
            announce(twice, announcedAt(at));

            await assertOpens(twice, opens, daysAfter(BACK_AGAIN, 1));
        });
    }

    test('without contracts and without ends on record, every withdrawal opens it', async (t) => {
        const world = await aTenant({ keepsContracts: false });
        const back = await endsAndComesBack(t, world, ENDED_ON_THE_10TH, RETURN_AT);
        announce(back, announcedAt(BEFORE_THE_END));
        const endings = endingsOf(back, { recordsEnds: false });

        assert.deepEqual(await endings.offeredAt(ONCE_BACK), [
            { withdrawalId: 'fw-1', reduced: [true], endable: THE_PLAN },
        ]);
        await endings.service.preview(TENANT, 'fw-1', null, ONCE_BACK);
        await endings.service.end(TENANT, 'fw-1', null, ONCE_BACK, CONFIRMED);
    });
});
