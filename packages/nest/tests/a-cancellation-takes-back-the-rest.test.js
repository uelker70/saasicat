// What a cancellation takes back of the unused rest of a period that was
// credited on another invoice (`SC-PRIC-136`): a tenant ends its subscription
// at once while a feature is withdrawn and is credited the rest of its month;
// afterwards the operator cancels the month's invoice, in full or in part. The
// month then costs less, so its rest does, and the difference is taken back.
//
// Every case runs the services that do it in production over one journal
// (`helpers/an-invoiced-account.js`): the journal's run, the invoice run and
// the operator's cancellation. April 2026 costs 49 and is ended on 20 April:
// eleven of its thirty days are left, 49 × 11/30 = 17.97.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoiceCancellationAudit } from '../dist/billing/index.js';
import {
    APRIL,
    MAY,
    anAprilInvoiced,
    archive,
    on,
    standard,
} from './helpers/an-invoiced-account.js';
import { discountLine, line, planReductionLine } from './helpers/charge-journal.js';

const END = on('04-20');
const CANCELLED = on('04-22');
const NEXT_RUN = new Date(CANCELLED.getTime() + 15 * 60_000);
const LATER = on('04-24');

/** A code that takes 9.80 off the month. */
const WELCOME = () =>
    discountLine(9.8, {
        promoCode: {
            code: 'WELCOME20',
            durationType: 'MONTHS',
            durationValue: 12,
            resolvedAmountNet: 9.8,
        },
    });

/** A reduction of 10 a month while EXPORT is missing, from 16 April: 5 for the fifteen days. */
const REDUCED = (by = 10) => [standard(), planReductionLine(by)];

/** April ended at once on the 20th, then its invoice cancelled, owed at `owed`. */
async function endedThenCancelled(owed, options) {
    const world = await anAprilInvoiced(options);
    const [credit] = await world.endedAtOnce(END);
    const cancelled = await world.cancel(world.april, owed, CANCELLED);
    return { ...world, credit, cancelled };
}

/** April's invoice cancelled, owed at `owed`, then the subscription ended at once on the 20th. */
async function cancelledThenEnded(owed, options) {
    const world = await anAprilInvoiced(options);
    await world.cancel(world.april, owed, on('04-18'));
    await world.endedAtOnce(END);
    return world;
}

/**
 * The add-on ended at `at` by a change that holds it whole, whose contract is
 * written at `writtenAt`, and the run that credits its rest: that contract.
 */
async function endedByAChange({ account, run }, { at, writtenAt }) {
    await account.supersede(writtenAt);
    const contract = await account.contract({
        effectiveFrom: writtenAt,
        lineItems: [
            standard(),
            line('discount', `covered-add-on:booking-1:${at.toISOString()}`, 0, {
                metadata: {
                    generated: true,
                    source: 'covered-add-on',
                    subscriptionBundleId: 'booking-1',
                    bundleVersionId: 'bv-archive',
                    endedAt: at.toISOString(),
                },
            }),
        ],
    });
    account.endedByChange(at, 'booking-1');
    await run(writtenAt);
    return contract;
}

/** The invoices the next invoice run issues, each as what its lines say. */
const nextInvoices = async (world, at = NEXT_RUN) =>
    (await world.invoiced(at)).map((invoice) =>
        invoice.lines.map((one) => [one.origin, one.source, one.amountNet]),
    );

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-PRIC-116 — The unused rest of a period is set off once, at what the period still costs
describe('a month ended at once and then cancelled: the rest credited falls with it', () => {
    const cases = [
        {
            name: 'owed at nothing: the 17.97 credited are taken back, and April asks nothing',
            owed: 0,
            takenBack: 17.97,
            april: 0,
        },
        {
            // 29 × 11/30 = 10.63, and 49 and the 20 taken back round to 17.97
            // and 7.33 one by one: 10.64 stays.
            name: 'owed at 29: 7.33 are taken back, 10.64 stay credited',
            owed: 29,
            takenBack: 7.33,
            april: 18.36,
        },
        {
            name: 'a code took 9.80 off, owed at nothing: the 14.38 credited net of it',
            owed: 0,
            options: { lines: [standard(), WELCOME()] },
            takenBack: 14.38,
            april: 0,
        },
        {
            name: 'a code took 9.80 off, owed at 29: the code falls to 5.80 with it, and 5.86 are taken back',
            owed: 29,
            options: { lines: [standard(), WELCOME()] },
            takenBack: 5.86,
            april: 14.68,
        },
    ];
    for (const { name, owed, options, takenBack, april } of cases) {
        test(`ended, then cancelled: ${name}`, async () => {
            const world = await endedThenCancelled(owed, options);

            assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-20', takenBack]]);
            assert.equal(world.asks(), april);
            assert.deepEqual(await nextInvoices(world), [[['restTakenBack', 'plan', takenBack]]]);
            assert.equal(world.documentsSay(), april, 'the documents say what the account says');
        });

        test(`cancelled, then ended, comes to the same: ${name}`, async () => {
            const world = await cancelledThenEnded(owed, options);

            assert.deepEqual(world.of('restTakenBack'), []);
            assert.equal(world.asks(), april);
        });
    }

    test('every charge still owed, only the address corrected: nothing is taken back', async () => {
        const world = await endedThenCancelled(null);

        assert.deepEqual(world.of('restTakenBack'), []);
        assert.equal(world.asks(), 31.03);
    });

    test('a cent less owed on the last day of the month moves no rest: nothing is written', async () => {
        const world = await anAprilInvoiced();
        await world.endedAtOnce(on('04-30'));

        // 0.01 × 1/30 rounds to nothing.
        await world.cancel(world.april, 48.99, on('05-02'));

        assert.deepEqual(world.of('restTakenBack'), []);
    });

    test('the entry stands under the credit’s contract line and names the invoice and the credit', async () => {
        const world = await endedThenCancelled(0);
        const { journal } = world.installation;
        const credit = journal.find((row) => row.origin === 'credit');
        const entry = journal.find((row) => row.origin === 'restTakenBack');

        assert.deepEqual(
            { ...entry, id: null, createdAt: null },
            {
                ...credit,
                id: null,
                createdAt: null,
                origin: 'restTakenBack',
                sourceRef: `${world.april.id}/${credit.id}`,
                amountNet: 17.97,
                bookedAt: CANCELLED,
            },
        );
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
describe('each cancellation takes back what it moves', () => {
    test('owed at 29, then its replacement owed at nothing: 7.33, then the 10.64 left', async () => {
        const world = await endedThenCancelled(29);
        await world.invoiced(NEXT_RUN);

        await world.cancel(world.cancelled.replacement, 0, LATER);

        assert.deepEqual(world.of('restTakenBack'), [
            ['plan', '2026-04-20', 7.33],
            ['plan', '2026-04-20', 10.64],
        ]);
        assert.equal(world.asks(), 0);
        assert.deepEqual(await nextInvoices(world, LATER), [[['restTakenBack', 'plan', 10.64]]]);
        assert.equal(world.documentsSay(), 0);
    });

    test('a take-back the operator says is not owed stays waived', async () => {
        const world = await endedThenCancelled(0);
        const [takenBack] = await world.invoiced(NEXT_RUN);

        await world.cancel(takenBack, 0, LATER);

        assert.deepEqual(await world.invoiced(LATER), [], 'nothing is asked again');
        assert.equal(world.asks(), -17.97, 'the customer keeps what was credited');
    });

    test('waived beside a reduction it was offset by: that reduction is the customer’s again', async () => {
        const world = await endedThenCancelled(0, { lines: REDUCED() });
        const [joint] = await world.invoiced(NEXT_RUN);
        assert.equal(joint.totalNet, 14.3);

        await world.cancel(joint, 0, LATER);

        // The 17.97 stay credited whole: the 3.67 that lowered the invoice to
        // 14.30 are credited again, on an invoice of their own.
        assert.deepEqual(await nextInvoices(world, LATER), [[['credit', 'discount', -3.67]]]);
        assert.equal(world.asks(), -17.97);
        assert.deepEqual(await world.account.charge(LATER), []);
    });

    test('a take-back waived, and the month lowered once more: only what that moves is taken back', async () => {
        const world = await endedThenCancelled(29);
        const [takenBack] = await world.invoiced(NEXT_RUN);
        await world.cancel(takenBack, 0, LATER);

        await world.cancel(world.cancelled.replacement, 0, LATER);

        // The 7.33 waived stay credited, the other 10.64 do not.
        assert.equal(world.of('restTakenBack').at(-1)[2], 10.64);
        assert.equal(world.asks(), -7.33);
    });

    test('never more than the credit holds, where an application credited less itself', async () => {
        const world = await anAprilInvoiced();
        const { journal } = world.installation;
        const [april] = journal;
        await world.ledger.recordCharges([
            {
                ...structuredClone(april),
                origin: 'credit',
                periodStart: END,
                amountNet: -5,
                bookedAt: END,
            },
        ]);

        await world.cancel(world.april, 0, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-20', 5]]);
        assert.equal(world.asks(), 0);
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
describe('the reductions of the month move with the cancellation, and need no later run', () => {
    const cases = [
        {
            name: 'credited on its own invoice, owed at nothing: the rest and the 1.33 of its four days',
            owed: 0,
            options: { lines: REDUCED(), toldLater: true },
            invoice: [
                ['restTakenBack', 'plan', 17.97],
                ['reductionTakenBack', 'discount', 1.33],
            ],
            april: 0,
        },
        {
            name: 'credited on its own invoice, owed at 29: its four days cost more than the 1.33',
            owed: 29,
            options: { lines: REDUCED(), toldLater: true },
            invoice: [['restTakenBack', 'plan', 7.33]],
            april: 17.03,
        },
        {
            // The end gave back 3.67 of the 5 charged with April; April's
            // cancellation takes the whole 5 off, so the 3.67 are the customer's.
            name: 'charged with the month, owed at nothing: one invoice for the rest less the 3.67',
            owed: 0,
            options: { lines: REDUCED() },
            invoice: [
                ['restTakenBack', 'plan', 17.97],
                ['credit', 'discount', -3.67],
            ],
            april: 0,
        },
        {
            name: 'charged with the month, owed at 29: the reduction stays, the rest falls',
            owed: 29,
            options: { lines: REDUCED() },
            invoice: [['restTakenBack', 'plan', 7.33]],
            april: 17.03,
        },
    ];
    for (const { name, owed, options, invoice, april } of cases) {
        test(`a reduction ${name}`, async () => {
            const world = await endedThenCancelled(owed, options);

            assert.equal(world.asks(), april);
            assert.deepEqual(await nextInvoices(world), [invoice]);
            assert.equal(world.documentsSay(), april);
            assert.deepEqual(await world.account.charge(NEXT_RUN), [], 'a run finds nothing left');
            assert.equal(world.asks(), april);
        });
    }

    test('a month still running: what its reduction no longer covers goes back at once', async () => {
        const world = await anAprilInvoiced({ lines: REDUCED(), toldLater: true });

        // At 8 the fifteen days cost 4, so 1 of the 5 goes back.
        await world.cancel(world.april, 8, CANCELLED);

        assert.deepEqual(world.of('reductionTakenBack'), [['discount', '2026-04-16', 1]]);
        assert.equal(world.asks(), 4);
        assert.deepEqual(await world.account.charge(NEXT_RUN), []);
    });

    test('a reduction from a day still to come is left to the run of that day', async () => {
        const world = await anAprilInvoiced({ lines: REDUCED(), withdrawnFrom: on('04-25') });

        // Charged with April: 2 for six days. At 5 those days cost 1.
        await world.cancel(world.april, 5, CANCELLED);

        assert.deepEqual(world.of('reductionTakenBack'), []);
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('an add-on’s rest falls with the add-on’s charge', () => {
    const WITH_ARCHIVE = () => [standard(), archive()];

    test('ended with the subscription, the add-on owed at nothing: its 3.67, and the plan’s rest stays', async () => {
        const world = await endedThenCancelled({ bundle: 0 }, { lines: WITH_ARCHIVE() });

        assert.deepEqual(world.of('restTakenBack'), [['bundle', '2026-04-20', 3.67]]);
        assert.equal(world.asks(), 31.03);
    });

    test('ended by a change that holds it whole: taken back under the contract that credited it', async () => {
        const world = await anAprilInvoiced({ lines: WITH_ARCHIVE() });
        const changed = await endedByAChange(world, { at: on('04-16'), writtenAt: on('04-16') });
        assert.deepEqual(world.of('credit'), [['bundle', '2026-04-16', -5]]);

        await world.cancel(world.april, { bundle: 0 }, CANCELLED);

        assert.deepEqual(world.of('restTakenBack'), [['bundle', '2026-04-16', 5]]);
        const entry = world.installation.journal.find((row) => row.origin === 'restTakenBack');
        assert.equal(entry.contractId, changed.id);
        assert.equal(world.asks(), 49);
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('an add-on at 15 ended at once on the 16th, then from the 1st by a change made late', () => {
    const LATE = on('04-18');
    const WITH_ARCHIVE = () => [standard(), archive(15)];

    /** Ended twice and credited 7.50 each time, `between` the two. */
    async function endedTwice({ between = async () => {} } = {}) {
        const world = await anAprilInvoiced({ lines: WITH_ARCHIVE() });
        world.account.endAtOnce(on('04-16'), 'booking-1');
        await world.run(on('04-16'));
        await between(world);
        await endedByAChange(world, { at: APRIL, writtenAt: LATE });
        return world;
    }

    for (const [owed, takenBack] of [
        // The 16th on was credited at 7.50 and is worth 5.00; so are the days before it.
        [10, [2.5, 2.5]],
        [5, [5, 5]],
        [0, [7.5, 7.5]],
        // Half of the 5.01 not owed rounds to 2.51; the days before the 16th lose what is left of it.
        [9.99, [2.51, 2.5]],
    ]) {
        test(`April cancelled, the add-on owed at ${owed}: each credit gives back what its own days lose`, async () => {
            const world = await endedTwice();
            assert.equal(world.asks(), 49, 'premise: the add-on is credited whole');

            await world.cancel(world.april, { bundle: owed }, CANCELLED);

            assert.deepEqual(world.of('restTakenBack'), [
                ['bundle', '2026-04-16', takenBack[0]],
                ['bundle', '2026-04-01', takenBack[1]],
            ]);
            assert.equal(world.asks(), 49);
            await world.invoiced(NEXT_RUN);
            assert.equal(world.documentsSay(), 49, 'the documents say what the account says');
            assert.deepEqual(await world.account.charge(LATER), [], 'a run finds nothing left');
        });

        test(`April cancelled between the two ends, the add-on owed at ${owed}, comes to the same`, async () => {
            const world = await endedTwice({
                between: ({ april, cancel }) => cancel(april, { bundle: owed }, on('04-17')),
            });

            assert.equal(world.asks(), 49);
        });
    }

    test('cancelled again at less: each cancellation takes back its own part', async () => {
        const world = await endedTwice();
        const { replacement } = await world.cancel(world.april, { bundle: 10 }, CANCELLED);

        await world.cancel(replacement, { bundle: 5 }, LATER);

        assert.deepEqual(
            world.of('restTakenBack').map(([, , amount]) => amount),
            [2.5, 2.5, 2.5, 2.5],
        );
        assert.equal(world.asks(), 49);
    });

    test('a take-back the operator says is not owed stays waived for both', async () => {
        const world = await endedTwice();
        const { replacement } = await world.cancel(world.april, { bundle: 10 }, CANCELLED);
        for (const takenBack of await world.invoiced(NEXT_RUN)) {
            await world.cancel(takenBack, 0, LATER);
        }
        assert.equal(world.asks(), 44, 'premise: the 5.00 stay with the customer');

        await world.cancel(replacement, { bundle: 0 }, LATER);

        assert.equal(world.asks(), 44);
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
describe('what stands beside the month is left as it is', () => {
    test('a month that began after the end, credited whole: all of it is taken back, April’s rest is not', async () => {
        const world = await anAprilInvoiced();
        world.account.roll(MAY, on('06-01'));
        const [may] = await world.run(MAY);
        await world.endedAtOnce(on('04-30'));
        assert.deepEqual(world.of('credit'), [
            ['plan', '2026-04-30', -1.63],
            ['plan', '2026-05-01', -49],
        ]);

        await world.cancel(may, 0, on('05-02'));

        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-05-01', 49]]);
    });

    test('a credit of another subscription for the same days is never read', async () => {
        const world = await anAprilInvoiced();
        await world.endedAtOnce(END);
        const { journal } = world.installation;
        for (const row of journal.slice()) {
            journal.push({
                ...structuredClone(row),
                id: `other-${row.id}`,
                subscriptionId: 'sub-2',
            });
        }
        for (const row of journal.filter((one) => one.subscriptionId === 'sub-2')) {
            if (row.sourceRef === 'sub-1') row.sourceRef = 'sub-2';
        }

        await world.cancel(world.april, 0, CANCELLED);

        assert.deepEqual(
            journal
                .filter((row) => row.origin === 'restTakenBack')
                .map((row) => [row.subscriptionId, row.amountNet]),
            [['sub-1', 17.97]],
        );
    });

    test('the tenant deleted since: the rest is taken back from the journal and the contracts, and invoiced', async () => {
        const world = await anAprilInvoiced();
        await world.endedAtOnce(END);
        world.tenantDeleted();

        await world.cancel(world.april, 0, on('08-03'));

        assert.equal(world.asks(), 0);
        assert.deepEqual(await nextInvoices(world, on('08-03')), [
            [['restTakenBack', 'plan', 17.97]],
        ]);
    });

    test('the tenant deleted since, a reduction on its own invoice: no more than was credited', async () => {
        const world = await anAprilInvoiced({ lines: REDUCED(), toldLater: true });
        await world.endedAtOnce(END);
        world.tenantDeleted();

        await world.cancel(world.april, 0, on('08-03'));

        // How many days the feature was missing went with the tenant: the 1.33
        // of the reduction stay the customer's.
        assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-20', 17.97]]);
        assert.equal(world.asks(), -1.33);
    });
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
describe('a return after an end at once, beside the month cancelled', () => {
    const BACK = on('04-25');
    const DEARER = () => [standard(59, { sourceVersionId: 'pv-standard-3' })];

    for (const [owed, takenBack] of [
        [0, 17.97],
        [29, 7.33],
    ]) {
        test(`owed at ${owed} before the return: the return costs its whole price`, async () => {
            const world = await endedThenCancelled(owed);
            await world.invoiced(NEXT_RUN);

            const [invoice] = await world.opensAPeriod(BACK, on('05-25'), DEARER());

            assert.deepEqual(
                invoice.lines.map((one) => [one.origin, one.amountNet]),
                [['planChange', 59]],
            );
            assert.equal(world.of('restTakenBack')[0][2], takenBack);
        });

        test(`owed at ${owed} after the return: the same is taken back, and the return is left alone`, async () => {
            const world = await anAprilInvoiced();
            await world.endedAtOnce(END);
            await world.opensAPeriod(BACK, on('05-25'), DEARER());

            await world.cancel(world.april, owed, on('04-27'));

            assert.deepEqual(world.of('restTakenBack'), [['plan', '2026-04-20', takenBack]]);
        });
    }
});

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
// @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
describe('what the operator is shown is what is written', () => {
    test('the preview names the entries, writes none, and the cancellation writes those', async () => {
        const world = await anAprilInvoiced({ lines: REDUCED(), toldLater: true });
        await world.endedAtOnce(END);
        const { journal } = world.installation;
        const before = journal.length;

        const shown = await world.preview(world.april, 0, CANCELLED);
        assert.equal(journal.length, before);
        const written = await world.cancel(world.april, 0, CANCELLED, {
            previewDigest: shown.digest,
        });

        assert.deepEqual(shown.accountMoves, [
            {
                title: 'feature-withdrawal:fw-1',
                origin: 'reductionTakenBack',
                source: 'discount',
                periodFrom: '2026-04-16',
                periodUntil: '2026-04-30',
                amountNet: 1.33,
            },
            {
                title: 'STANDARD',
                origin: 'restTakenBack',
                source: 'plan',
                periodFrom: '2026-04-20',
                periodUntil: '2026-04-30',
                amountNet: 17.97,
            },
        ]);
        assert.deepEqual(written.accountMoves, shown.accountMoves);
        assert.deepEqual(
            written.accountEntries.map((entry) => entry.id),
            journal.slice(-2).map((entry) => entry.id),
        );
    });

    test('a minute later it is the same preview; ended in between, it is refused with the new one', async () => {
        const world = await anAprilInvoiced();
        const shown = await world.preview(world.april, 0, CANCELLED);
        const later = new Date(CANCELLED.getTime() + 60_000);
        assert.equal((await world.preview(world.april, 0, later)).digest, shown.digest);
        await world.endedAtOnce(END);

        const refused = await world
            .cancel(world.april, 0, later, { previewDigest: shown.digest })
            .then(
                () => null,
                (error) => error,
            );

        assert.equal(refused?.getStatus(), 409);
        const { code, preview } = refused.getResponse();
        assert.equal(code, 'SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED');
        assert.deepEqual(
            preview.accountMoves.map((entry) => entry.amountNet),
            [17.97],
        );
        assert.deepEqual(world.of('restTakenBack'), []);
    });

    test('a minute later the digest of a preview that moves the account holds', async () => {
        const world = await anAprilInvoiced();
        await world.endedAtOnce(END);
        const shown = await world.preview(world.april, 0, CANCELLED);

        const written = await world.cancel(world.april, 0, new Date(CANCELLED.getTime() + 60_000), {
            previewDigest: shown.digest,
        });

        assert.equal(written.accountMoves.length, 1);
    });

    test('the audit log names each entry', async () => {
        const world = await endedThenCancelled(0);
        const entry = world.installation.journal.at(-1);

        assert.deepEqual(invoiceCancellationAudit(world.cancelled).changes.accountMoves, [
            { id: entry.id, origin: 'restTakenBack', source: 'plan', amountNet: 17.97 },
        ]);
    });
});
