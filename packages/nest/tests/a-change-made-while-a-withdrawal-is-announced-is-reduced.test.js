// A scheduled plan change is made at the moment the operator announces that a
// feature is withdrawn: between two of the reads that find who holds it. The
// change was concluded before the withdrawal was shown to anybody, so the plan
// it brings is told of and reduced like the plan it left, whichever read the
// change falls between.
//
// The tenant pays Business at 99 and Warehouse beside it at 3 a month since
// 1 November 2026. A change to Standard, at 49 with Warehouse at 5, is due on
// 1 December and still not made on the 5th, when EXPORT is withdrawn with 9 off
// Business and 4 off Standard a month. By the end of February's renewal:
//
//   plan       99 + 3 × 49                        = 246.00
//   Warehouse   3 + 3 ×  5                        =  18.00
//   reduction   4 × 27/31 (from 5 December) + 4 + 4 =  11.48
//                                                   252.52
//
// The announcement, the reductions it writes, the run that makes the change, the
// contract freeze and the account are the platform's own; the stores are kept in
// memory.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { CHANGE, DECEMBER, JANUARY, WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { reductionsOver, sumOf } from './helpers/a-contract-written-again.js';
import { utc } from './helpers/charge-journal.js';
import {
    ACTOR,
    planVersion,
    withdrawalStore,
    withdrawing,
} from './helpers/feature-withdrawal-fixtures.js';
import { noticeRecord } from './helpers/version-notices.js';

const ANNOUNCED = new Date('2026-12-05T09:30:00.000Z');
const FEBRUARY = utc('2027-02-01');

const ECO = planVersion('pv-eco', { planId: 'ECO', features: ['BASIC'], monthlyNet: '29.00' });
const STANDARD = planVersion('pv-standard', { planId: 'STANDARD', monthlyNet: '49.00' });
const BUSINESS = planVersion('pv-business', { planId: 'BUSINESS', monthlyNet: '99.00' });

const reductionOf = (key, amountNet) => ({ kind: 'plan', key, billingCycle: 'MONTHLY', amountNet });
const NINE_OFF_BUSINESS = reductionOf('BUSINESS', 9);
const FOUR_OFF_STANDARD = reductionOf('STANDARD', 4);

/**
 * A tenant on `from` with Warehouse, its change to `to` due since 1 December,
 * and the withdrawal of EXPORT over the same subscription, contracts and
 * notices. `reads` are the version lists in the order the store hands them out.
 * `makesTheChangeAfter(read)` has the run make the change once the announcement,
 * recorded by then, has read `read`: `contracts`, or the subscriptions of a
 * plan version. Told nothing, it makes it once the announcement is over.
 */
async function aChangeStillDue(t, { from, to, reads }) {
    const tenant = await aTenantChangingItsPlan(t, {
        planVersionId: from.id,
        addOns: [WAREHOUSE],
        heals: true,
    });
    const { account } = tenant;
    tenant.at(CHANGE);
    tenant.schedule({ plan: to.planId, names: to.id, at: DECEMBER });

    const run = { after: null, announced: false, made: false };
    const makeTheChange = async () => {
        run.made = true;
        assert.deepEqual(await tenant.run(ANNOUNCED), { applied: 1 });
    };
    const read = async (name, answer) => {
        const rows = structuredClone(await answer());
        if (run.announced && !run.made && run.after === name) await makeTheChange();
        return rows;
    };

    const kept = withdrawalStore();
    const notices = noticeRecord();
    const recordNotices = notices.record;
    const { service } = withdrawing({
        planVersions: reads,
        addOnVersions: [],
        withdrawals: {
            ...kept,
            async create(data, tx) {
                const recorded = await kept.create(data, tx);
                account.withdrawals.push(recorded);
                run.announced = true;
                return recorded;
            },
        },
        notices: Object.assign(notices, {
            async record(records, now, tx) {
                await account.notices.record(records);
                return recordNotices(records, now, tx);
            },
        }),
        usage: {
            listBoundToVersion: (versionId) =>
                read(versionId, async () =>
                    account.subscription.planVersion.id === versionId
                        ? [{ tenantId: 't1', subscription: account.subscription }]
                        : [],
                ),
            findForTenant: async () => structuredClone(account.subscription),
        },
        listContracts: (filter) => read('contracts', () => account.contracts.list(filter)),
        contractReductions: await reductionsOver(account, account.ledger),
    });

    return {
        account,
        makesTheChangeAfter(name) {
            run.after = name;
        },
        async announce(reductions) {
            tenant.at(ANNOUNCED);
            const { reached } = await service.preview('EXPORT', ANNOUNCED, ANNOUNCED);
            await service.announce(
                {
                    featureKey: 'EXPORT',
                    reason: 'The export service has been switched off.',
                    effectiveFrom: ANNOUNCED,
                    reductions,
                    subscriptionIds: reached.map((row) => row.subscriptionId),
                },
                ACTOR,
                ANNOUNCED,
            );
            assert.equal(
                run.made,
                run.after !== null,
                'premise: the change fell between the reads',
            );
            if (!run.made) await makeTheChange();
        },
        /** The plans and reductions the tenant was told of. */
        told: () =>
            [...notices.rows.values()].flatMap(({ content }) =>
                content.lines.map((line) => [line.key, line.reductionNet]),
            ),
        /** What the account asks from November until February is renewed. */
        async paidThroughFebruary() {
            for (const moment of [ANNOUNCED, JANUARY, FEBRUARY]) {
                tenant.at(moment);
                await account.renew(moment);
            }
            return sumOf(account.ledger.rows);
        },
    };
}

const READS = ['contracts', 'pv-business', 'pv-standard'];
const ORDERS = [
    ['the plan it leaves read first', (from, to) => [from, to]],
    ['the plan it moves to read first', (from, to) => [to, from]],
];

// @requirement SC-SUB-044 — Who a withdrawal reaches is read once it is recorded
describe('a due change made while a withdrawal is announced', () => {
    for (const [order, inOrder] of ORDERS) {
        for (const read of READS) {
            test(`to Standard, after the read of ${read}, ${order}: Standard is reduced by 4, 252.52 in all`, async (t) => {
                const tenant = await aChangeStillDue(t, {
                    from: BUSINESS,
                    to: STANDARD,
                    reads: inOrder(BUSINESS, STANDARD),
                });
                tenant.makesTheChangeAfter(read);

                await tenant.announce([NINE_OFF_BUSINESS, FOUR_OFF_STANDARD]);

                assert.equal(await tenant.paidThroughFebruary(), 252.52);
                assert.ok(tenant.told().some(([key, net]) => key === 'STANDARD' && net === 4));
            });

            // 49 + 3 × 99, Warehouse 5 + 3 × 3, less 9 × 27/31 + 9 + 9 = 25.84.
            test(`to Business, after the read of ${read}, ${order}: Business is reduced by 9, 334.16 in all`, async (t) => {
                const tenant = await aChangeStillDue(t, {
                    from: STANDARD,
                    to: BUSINESS,
                    reads: inOrder(STANDARD, BUSINESS),
                });
                tenant.makesTheChangeAfter(read);

                await tenant.announce([NINE_OFF_BUSINESS, FOUR_OFF_STANDARD]);

                assert.equal(await tenant.paidThroughFebruary(), 334.16);
                assert.ok(tenant.told().some(([key, net]) => key === 'BUSINESS' && net === 9));
            });
        }
    }

    test('and made only after the announcement: both plans are told of, 252.52 in all', async (t) => {
        const tenant = await aChangeStillDue(t, {
            from: BUSINESS,
            to: STANDARD,
            reads: [BUSINESS, STANDARD],
        });

        await tenant.announce([NINE_OFF_BUSINESS, FOUR_OFF_STANDARD]);

        assert.deepEqual(tenant.told(), [
            ['BUSINESS', 9],
            ['STANDARD', 4],
        ]);
        assert.equal(await tenant.paidThroughFebruary(), 252.52);
    });

    // 29 + 3 × 99, Warehouse 5 + 3 × 3, less 25.84.
    for (const read of ['contracts', 'pv-eco', 'pv-business']) {
        test(`from a plan without the feature onto Business, after the read of ${read}: 314.16 in all`, async (t) => {
            const tenant = await aChangeStillDue(t, {
                from: ECO,
                to: BUSINESS,
                reads: [BUSINESS, ECO],
            });
            tenant.makesTheChangeAfter(read);

            await tenant.announce([NINE_OFF_BUSINESS]);

            assert.equal(await tenant.paidThroughFebruary(), 314.16);
            assert.deepEqual(tenant.told(), [['BUSINESS', 9]]);
        });

        // 99 + 3 × 29, Warehouse 3 + 3 × 5: Eco never had the feature.
        test(`from Business onto a plan without the feature, after the read of ${read}: nothing is taken off, 204 in all`, async (t) => {
            const tenant = await aChangeStillDue(t, {
                from: BUSINESS,
                to: ECO,
                reads: [BUSINESS, ECO],
            });
            tenant.makesTheChangeAfter(read);

            await tenant.announce([NINE_OFF_BUSINESS]);

            assert.equal(await tenant.paidThroughFebruary(), 204);
        });
    }
});
