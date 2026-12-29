// A retirement's move that is due and not made, because its replacement cannot
// be booked, and the tenant who takes another plan or comes back on one. What
// waited for the move is charged on the transaction that leaves the version:
// that it stands with that change or not at all, once whoever else writes
// beside it, and that nobody waits for each other, only a database shows. So
// these run over both shipped adapters against PostgreSQL in theirs.
//
// The tenant of `a-retirements-move-beside-another.js` pays 49 for STANDARD and
// 10 for Calendar by the month. The replacement at 52 was announced for 16
// December; BUSINESS costs 89.

import assert from 'node:assert/strict';

import {
    PlanChangePreviewService,
    SubscriptionEndService,
    SubscriptionReturnService,
} from '../../dist/billing/index.js';
import {
    CHANGED_MEANWHILE,
    NOT_WRITTEN,
    assertAccountHolds,
    codeOf,
    monthNotCharged,
    monthOf,
    versionBound,
} from './a-plan-change-beside-another.js';
import {
    FIRST_RUN,
    MOVED,
    NOTHING_DUE,
    STANDARD_2,
    aMoveDue,
} from './a-retirements-move-beside-another.js';
import {
    TENANT,
    day,
    planOnSale,
    secondWaitsForFirst,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { standard: STANDARD, business: BUSINESS } = PLANS;
const { calendar: CALENDAR } = ADD_ONS;
const RETIRED_FROM = '2026-12-16';
const TAKEN_ON = '2026-12-26';
const PAID_UNTIL = '2027-01-16';
const BACK_ON = '2027-01-20';
const ACTOR = { userId: 'user-1', email: null, source: 'web', context: 'tenant-billing' };

const PAID_BEFORE = [monthOf('plan', STANDARD), monthOf('bundle', CALENDAR)];
const planFromTheDate = (net) => ['plan', net, RETIRED_FROM, PAID_UNTIL];
const CALENDAR_FROM_THE_DATE = ['bundle', 10, RETIRED_FROM, PAID_UNTIL];
/** 21 of 31 days of the 40 between STANDARD and BUSINESS. */
const TAKEN_WITHOUT_A_MOVE = [
    ...PAID_BEFORE,
    planFromTheDate(49),
    CALENDAR_FROM_THE_DATE,
    ['plan', 27.1, TAKEN_ON, PAID_UNTIL],
];

/** That tenant ten days after the date, the replacement not on sale. */
async function aMoveNobodyCanMake(t, installation) {
    const world = await aMoveDue(t, installation, [CALENDAR], STANDARD_2, FIRST_RUN);
    world.at(utc(TAKEN_ON));
    return {
        ...world,
        /** The replacement goes on sale after all, and the run comes. */
        async runsOnceItIsOnSale() {
            await planOnSale(world.pool, STANDARD_2, utc('2026-11-17'));
            return world.runs();
        },
    };
}

/** What the page names before the change, the month that waited beside it, is what the change writes. */
export async function assertThePageNamesWhatIsWritten(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);
    const previews = world.provided(PlanChangePreviewService);
    const { audit_logs: _before, ...before } = await world.stored();

    const shown = await previews.preview(TENANT, BUSINESS.key, 'MONTHLY', new Date());

    const { audit_logs: _after, ...after } = await world.stored();
    assert.deepEqual(after, before);
    // 59: the plan at 49 and Calendar at 10.
    const { openPeriods } = shown;
    assert.deepEqual([shown.dueNet, openPeriods.net], [27.1, 59]);
    assert.deepEqual(
        [openPeriods.from, openPeriods.until].map((moment) => day(new Date(moment).toISOString())),
        [RETIRED_FROM, PAID_UNTIL],
    );

    assert.equal((await world.change()).immediate, true);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** A plan change the database refuses at its contract leaves nothing it charged; made again it is whole. */
export async function assertARefusedChangeChargesNothing(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);
    const { audit_logs: _before, ...before } = await world.stored();

    const refused = await withEveryRowRefused(world, 'contract_line_items', () =>
        codeOf(followed(world.change())),
    );

    assert.deepEqual(refused, NOT_WRITTEN);
    const { audit_logs: _after, ...after } = await world.stored();
    assert.deepEqual(after, before);

    assert.equal((await world.change()).immediate, true);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** Two changes at once: the second waits, and is refused as changed. What waited is charged once. */
export async function assertTwoChangesChargeWhatWaitedOnce(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        world.change,
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** The change first, what waited written: a run that charges the account waits, and charges nothing of it. */
export async function assertAChargeWaitsForWhatTheChangeWrote(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        world.charge,
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.deepEqual(await valueOf(later), []);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** The run first, writing a month of Calendar: the change waits for the account, and charges the rest. */
export async function assertTheChangeWaitsForARunOfTheAccount(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);
    await monthNotCharged(world);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscriber_ledger_entries',
        world.charge,
        world.change,
    );

    assert.equal((await valueOf(earlier)).length, 1);
    assert.equal((await valueOf(later)).immediate, true);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** The change first: the move, which could be made by then, waits and finds nothing due. */
export async function assertTheMoveFindsTheChangeMade(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        world.runsOnceItIsOnSale,
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.deepEqual(await valueOf(later), NOTHING_DUE);
    assert.equal(await versionBound(world), BUSINESS.id);
    await assertAccountHolds(world, TAKEN_WITHOUT_A_MOVE);
}

/** The move first: the change waits and is refused; made again, it counts from the 52 the move charged. */
export async function assertTheChangeFindsTheMoveMade(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runsOnceItIsOnSale,
        world.change,
    );

    assert.deepEqual(await valueOf(earlier), MOVED);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    world.at(new Date(utc(TAKEN_ON).getTime() + 1_000));
    assert.equal((await world.change()).immediate, true);
    await assertAccountHolds(world, [
        ...PAID_BEFORE,
        planFromTheDate(52),
        CALENDAR_FROM_THE_DATE,
        ['plan', 25.06, TAKEN_ON, PAID_UNTIL],
    ]);
}

/** The subscription ended without the move. A run beside the tenant's return waits, and finds nothing due. */
export async function assertTheMoveFindsTheTenantBack(t, installation) {
    const world = await aMoveNobodyCanMake(t, installation);
    await world.cancel(utc(TAKEN_ON));
    const [cancelled] = await world.rows('subscriptions', TENANT);
    assert.equal(day(cancelled.canceledEffectiveAt), PAID_UNTIL, 'premise: it ends with the month');
    const now = utc(BACK_ON);
    world.at(now);
    await world.provided(SubscriptionEndService).recordEnded(now);
    const chosen = { plan: BUSINESS.key, billingCycle: 'MONTHLY', planVersionId: BUSINESS.id };

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        () => world.provided(SubscriptionReturnService).takeOut(TENANT, chosen, ACTOR, now),
        world.runsOnceItIsOnSale,
    );

    await valueOf(earlier);
    assert.deepEqual(await valueOf(later), NOTHING_DUE);
    await assertAccountHolds(world, [
        ...PAID_BEFORE,
        planFromTheDate(49),
        CALENDAR_FROM_THE_DATE,
        ['plan', 89, BACK_ON, '2027-02-20'],
    ]);
}

/** What the tests are called, in both adapters. */
export const IN_PLACE_OF_A_MOVE = [
    [
        'the page names the month that waited beside the change, and the change writes both',
        assertThePageNamesWhatIsWritten,
    ],
    [
        'a contract the database refuses: what waited is not charged, and the next change charges it',
        assertARefusedChangeChargesNothing,
    ],
    [
        'two changes at once: what waited is charged once, and the other is refused',
        assertTwoChangesChargeWhatWaitedOnce,
    ],
    [
        'a run charging the account beside the change: it waits, and nothing is charged twice',
        assertAChargeWaitsForWhatTheChangeWrote,
    ],
    [
        'the run first: the change waits for the account, and charges the rest of what waited',
        assertTheChangeWaitsForARunOfTheAccount,
    ],
    [
        'the change first, the move made possible meanwhile: the run waits, and finds nothing due',
        assertTheMoveFindsTheChangeMade,
    ],
    [
        'the move first: the change waits, is refused, and made again counts from its price',
        assertTheChangeFindsTheMoveMade,
    ],
    [
        'the tenant comes back: the run beside it waits, and finds nothing due',
        assertTheMoveFindsTheTenantBack,
    ],
];
