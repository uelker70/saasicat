// The change a tenant scheduled is due, its contract is refused, and with it
// whatever else they choose: the click answers with the reason. So the page they
// choose on names it before they click, with the plan the reason is about, and
// looking writes nothing. A store that is down is no reason anybody could remove
// first, and a page cannot foresee it for the click either: it names none.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { DOWN, INCOMPLETE, answerTo, endsOn } from './helpers/a-choice-beside-a-due-change.js';
import { ACTOR, theReturnOf } from './helpers/a-return-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    byTheYear,
    onStandard,
    schedules,
    throughTheNights,
} from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const INCOMPLETE_ADDRESS = {
    code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
    message: 'The billing address is not complete yet.',
    params: { missing: ['street', 'city'] },
    scheduledChange: { planKey: 'STANDARD' },
};
const REFUSED = '422 SUBSCRIBER_IDENTITY_INCOMPLETE';
const NOT_WRITTEN = '503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN';
const THE_NIGHT_BEFORE = '2026-11-29T22:00';

const TO_THE_MONTH = schedules('STANDARD', 'MONTHLY');
/** The version is replaced from 30 November, one day before the change is due. */
const IS_TOLD = [
    '2026-11-05T09:00',
    (tenant) => tenant.tellsOfTheRetirement('pv-standard', 'pv-standard-3', utc('2026-11-30')),
];
/** Every contract composed from the night before is refused as `refusal()`. */
const refuses = (refusal) => [
    THE_NIGHT_BEFORE,
    (tenant) => {
        const again = () => {
            tenant.beforeItComposes(again);
            throw refusal();
        };
        tenant.beforeItComposes(again);
    },
];
const breaksTheMove = [
    THE_NIGHT_BEFORE,
    (tenant) =>
        void tenant.beforeAMoveLocks(() => {
            throw DOWN();
        }),
];
/** The run finds the store down each night before `until`. */
const runsInVain = (nights) => ({ first: 'renewal', fails: nights });

/** On a year of STANDARD from December 2025, up to the morning of 10 December. */
const onTheTenth = (t, steps, { order = runsInVain(0), until = '2026-12-10', ...more } = {}) =>
    throughTheNights(t, { tenant: byTheYear('2025-12-01', more), steps, order, until });

/** What `looks` answered, asserting that nothing was written by it. */
async function readsWithoutWriting(tenant, looks) {
    const before = await tenant.stands();
    const audited = tenant.audited.length;
    const page = await looks();
    assert.deepEqual(await tenant.stands(), before);
    assert.equal(tenant.audited.length, audited);
    return page;
}

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('the page of a plan change while the change before it is refused', () => {
    for (const [what, steps] of [
        ['its own contract is', [TO_THE_MONTH, refuses(INCOMPLETE)]],
        ['the move before it is', [IS_TOLD, TO_THE_MONTH, refuses(INCOMPLETE)]],
    ]) {
        test(`names the reason and the plan of that change, as the click does: ${what}`, async (t) => {
            const tenant = await onTheTenth(t, steps);

            const { blockers } = await readsWithoutWriting(tenant, () =>
                tenant.previewOfTheRoute('BUSINESS'),
            );

            assert.deepEqual(blockers, [INCOMPLETE_ADDRESS]);
            await assert.rejects(tenant.change('BUSINESS'), (error) => {
                assert.deepEqual(error.getResponse(), INCOMPLETE_ADDRESS);
                return true;
            });
        });
    }

    test('names one cause once, where the contract chosen would be refused for it too', async (t) => {
        const { scheduledChange: _, ...ofTheChoice } = INCOMPLETE_ADDRESS;
        const tenant = await onTheTenth(t, [TO_THE_MONTH, refuses(INCOMPLETE)], {
            subscribers: {
                quotedTaxFor: async () => ({
                    basis: 'undecided',
                    missing: ['street', 'city'],
                    refusal: null,
                }),
                // The address was still complete when the change was scheduled.
                refusalOfQuoted: () => (new Date() < utc('2026-12-01') ? null : ofTheChoice),
                grossOfOneInvoice: () => null,
            },
        });

        const { blockers } = await tenant.previewOfTheRoute('BUSINESS');

        assert.deepEqual(blockers, [INCOMPLETE_ADDRESS]);
    });

    for (const [what, steps, order] of [
        ['the store fails for the change', [TO_THE_MONTH], runsInVain(20)],
        ['the store fails for its contract', [TO_THE_MONTH, refuses(DOWN)]],
        ['the store fails for the move before it', [IS_TOLD, TO_THE_MONTH, breaksTheMove]],
    ]) {
        test(`names nothing where ${what}`, async (t) => {
            const tenant = await onTheTenth(t, steps, { order });

            const { blockers } = await readsWithoutWriting(tenant, () =>
                tenant.previewOfTheRoute('BUSINESS'),
            );

            assert.deepEqual(blockers, []);
        });
    }

    test('leaves the period before a move it looks at uncharged', async (t) => {
        const tenant = await throughTheNights(t, {
            tenant: onStandard({ startedAt: utc('2026-10-15') }),
            steps: [
                [
                    '2026-11-05T09:00',
                    (one) =>
                        one.tellsOfTheRetirement('pv-standard', 'pv-standard-3', utc('2026-12-01')),
                ],
                [
                    '2026-11-10T09:00',
                    (one) => one.schedule({ plan: 'ECO', names: 'pv-eco', at: utc('2026-12-15') }),
                ],
            ],
            order: runsInVain(0),
            until: '2026-11-14',
        });
        // From here on neither a renewal nor a run came: the period from
        // 15 November is open, and the move and the change after it are due.
        tenant.at(utc('2026-12-20'));

        const { blockers } = await readsWithoutWriting(tenant, () =>
            tenant.previewOfTheRoute('BUSINESS'),
        );

        assert.deepEqual(blockers, []);
    });

    test('the click answers for itself where the store fails', async (t) => {
        const tenant = await onTheTenth(t, [TO_THE_MONTH, refuses(DOWN)]);

        assert.equal(await answerTo(() => tenant.change('BUSINESS')), NOT_WRITTEN);
    });

    test('names nothing the day before the change is due', async (t) => {
        const tenant = await onTheTenth(t, [TO_THE_MONTH, refuses(INCOMPLETE)], {
            until: '2026-11-30',
        });

        const { blockers } = await tenant.previewOfTheRoute('BUSINESS');

        assert.deepEqual(blockers, []);
    });

    test('names nothing where no change of theirs is due, whatever refuses the move', async (t) => {
        const tenant = await onTheTenth(t, [IS_TOLD, refuses(INCOMPLETE)]);

        const { blockers } = await tenant.previewOfTheRoute('BUSINESS');

        assert.deepEqual(blockers, []);
    });

    test('names nothing where nobody can make the move, and the click goes through', async (t) => {
        const tenant = await onTheTenth(t, [
            IS_TOLD,
            [
                THE_NIGHT_BEFORE,
                ({ platform: { plans } }) => {
                    const { findVersionById } = plans;
                    plans.findVersionById = async (id) => {
                        const version = await findVersionById(id);
                        return id === 'pv-standard-3' ? { ...version, yearlyNet: null } : version;
                    };
                },
            ],
            TO_THE_MONTH,
        ]);

        const { blockers } = await readsWithoutWriting(tenant, () =>
            tenant.previewOfTheRoute('BUSINESS'),
        );

        assert.deepEqual(blockers, []);
        assert.equal(await answerTo(() => tenant.change('BUSINESS')), 'scheduled');
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('the page of a return while the change before the end is refused', () => {
    const LEFT = [TO_THE_MONTH, endsOn('2026-11-20T09:00', '2027-01-01')];
    const lookingBack = async (tenant) => {
        const { service } = await theReturnOf(tenant);
        const choice = {
            plan: 'BUSINESS',
            billingCycle: 'YEARLY',
            planVersionId: tenant.onSale('BUSINESS'),
        };
        const page = await readsWithoutWriting(tenant, () =>
            service.preview('t1', choice, new Date()),
        );
        const clicks = () =>
            service.takeOut('t1', { ...choice, expectedDueNet: page.dueNet }, ACTOR, new Date());
        return { page, clicks };
    };

    test('names the reason and the plan of that change, as the click does', async (t) => {
        const tenant = await onTheTenth(t, [...LEFT, refuses(INCOMPLETE)], { until: '2027-02-05' });

        const { page, clicks } = await lookingBack(tenant);

        assert.deepEqual(page.blockers, [INCOMPLETE_ADDRESS]);
        assert.equal(await answerTo(clicks), REFUSED);
    });

    test('names nothing where the store fails, and the click answers for itself', async (t) => {
        const tenant = await onTheTenth(t, [...LEFT, refuses(DOWN)], { until: '2027-02-05' });

        const { page, clicks } = await lookingBack(tenant);

        assert.deepEqual(page.blockers, []);
        assert.equal(await answerTo(clicks), NOT_WRITTEN);
    });
});
