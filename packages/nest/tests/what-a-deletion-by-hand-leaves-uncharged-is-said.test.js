// The operator deletes a tenant with their own hand without its account being
// charged first (`SC-PRIV-033`), and once its subscription is erased nothing can
// be. So the preview says what a charge would write now and nobody has written,
// with its amount (`SC-ADM-077`), and the confirmation is of that amount.
//
// The amount is held against what a charge of the same account really writes:
// the preview has no arithmetic of its own to be right by.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { sumToCents } from '@saasicat/core';

import { utc } from './helpers/charge-journal.js';
import {
    OCTOBER,
    SEPTEMBER,
    TENANT,
    amountsOf,
    anAccountNoRenewalCameTo,
    anAccountThatWaits,
    theChangeIsMade,
} from './helpers/an-ended-tenant-and-its-account.js';
import {
    OPERATOR,
    TENANT as NAMED,
    WEEKS_AFTER,
    WEEKS_BEFORE,
    assertRefused,
    confirming,
    suspend,
} from './helpers/operator-deletion.js';
import {
    DAY,
    accountsOwingNothing,
    anOperatorOver,
    recordOf,
    workedOut,
} from './helpers/tenant-deletion.js';

const eur = (amountNet) => ({ currency: 'EUR', amountNet });
/** What a preview says of an account of which `due` is open and every period opened, unless `given`. */
const uncharged = (due = [], given = {}) => ({
    due,
    awaitingRenewal: [],
    upToPlanChange: false,
    ...given,
});
const DELETED = { deleted: 1, halted: 0, failed: 0 };

/** The operator over the run and the account of `world`, as `./helpers/operator-deletion.js` reads it. */
function operatorOf({ run }) {
    const audit = { entries: [], log: async () => {} };
    return Object.assign(run, { audit, operator: anOperatorOver(run, { audit }).service });
}

/** `anAccountThatWaits` once its change is made: October is open at `price`. */
async function octoberOpen(given = {}, options = {}) {
    const world = await anAccountThatWaits(options);
    await theChangeIsMade(world.account, given);
    return world;
}

const isAPilot = ({ account }) => {
    account.subscription.isPilot = true;
};

/** The account of a tenant that never had a contract, as a pilot has none. */
const withoutAContract = ({ account }) => {
    account.contracts.list = async () => [];
};

/** What `charges` come to per currency, as the test adds them. */
function sumsOf(charges) {
    const codes = [...new Set(charges.map(({ currency }) => currency))].sort();
    return codes.map((currency) => ({
        currency,
        amountNet: sumToCents(
            ...charges
                .filter((charge) => charge.currency === currency)
                .map(({ amountNet }) => amountNet),
        ),
    }));
}

// @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
describe('what is not charged yet of a tenant the operator deletes by hand', () => {
    for (const { what, world, prepare, at = WEEKS_BEFORE, open } of [
        {
            what: 'every period is charged',
            world: octoberOpen,
            prepare: ({ account }) => account.charge(utc('2026-11-02')),
            open: [],
        },
        { what: 'a period is open', world: octoberOpen, open: [eur(9)] },
        {
            what: 'a period is open after the day too',
            world: octoberOpen,
            prepare: ({ run }) => suspend(run),
            at: WEEKS_AFTER,
            open: [eur(9)],
        },
        {
            what: 'two periods are open, their cents added as written',
            world: () => octoberOpen({ price: 0.1 }, { openSeptemberAt: 0.2 }),
            open: [eur(0.3)],
        },
        {
            what: 'two periods are open in two currencies: each by itself, in the order of their codes',
            world: () => octoberOpen({ price: 9, currency: 'CHF' }, { openSeptemberAt: 49.5 }),
            open: [{ currency: 'CHF', amountNet: 9 }, eur(49.5)],
        },
        {
            what: 'it was ended at once and its unused rest is not credited: what is owed to it',
            world: anAccountThatWaits,
            prepare: ({ account }) => {
                account.subscription.pendingPlan = null;
                account.subscription.pendingEffectiveAt = null;
                account.toldOfWithdrawal({
                    id: 'fw-1',
                    featureKey: 'ARCHIVE_SEARCH',
                    effectiveFrom: utc('2026-09-10'),
                    liftedFrom: null,
                    liftedAt: null,
                });
                account.endAtOnce(utc('2026-09-16'));
            },
            open: [eur(-24.5)],
        },
        {
            what: 'it is a pilot no contract was ever written for: nothing is charged for it',
            world: octoberOpen,
            prepare: (world) => {
                isAPilot(world);
                withoutAContract(world);
            },
            open: [],
        },
        {
            what: 'it is a pilot under a contract, which is charged like any other',
            world: octoberOpen,
            prepare: isAPilot,
            at: WEEKS_AFTER,
            open: [eur(9)],
        },
    ]) {
        test(`${what}: ${JSON.stringify(open)}, which is what a charge then writes`, async () => {
            const made = await world();
            await prepare?.(made);
            const { operator } = operatorOf(made);
            const before = amountsOf(made.account);

            const preview = await operator.preview(NAMED, at);

            assert.equal(preview.refusal, null);
            assert.deepEqual(preview.uncharged, uncharged(open));
            assert.deepEqual(amountsOf(made.account), before, 'looking charges nothing');
            assert.deepEqual(sumsOf(await made.account.charge(at)), open);
        });
    }

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('while a change of plan is due and not made: what is open up to its date, beside the hold', async () => {
        const world = await anAccountThatWaits({ openSeptemberAt: 49 });
        const { operator } = operatorOf(world);

        const preview = await operator.preview(NAMED, WEEKS_AFTER);

        assert.deepEqual(preview.heldBy, [{ reason: 'plan-change-due' }]);
        assert.deepEqual(preview.uncharged, uncharged([eur(49)], { upToPlanChange: true }));
        assert.deepEqual(sumsOf(await world.account.charge(WEEKS_AFTER)), [eur(49)]);

        const charged = await operator.preview(NAMED, WEEKS_AFTER);
        assert.deepEqual(
            [charged.heldBy, charged.uncharged],
            [preview.heldBy, uncharged([], { upToPlanChange: true })],
        );
    });

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('where the account cannot be read, no amount is claimed: null beside the hold that says so', async () => {
        const world = await octoberOpen();
        world.account.ledger.listBySubscription = async () => {
            throw new Error('a row nobody knows');
        };

        const preview = await operatorOf(world).operator.preview(NAMED, WEEKS_BEFORE);

        assert.equal(preview.uncharged, null);
        assert.deepEqual(preview.heldBy, [{ reason: 'account-unreadable' }]);
    });

    test('where the installation keeps no accounts, nothing', async () => {
        const world = await octoberOpen();
        const run = { ...world.run, charges: null };

        const preview = await operatorOf({ run }).operator.preview(NAMED, WEEKS_BEFORE);

        assert.deepEqual([preview.uncharged, preview.heldBy], [uncharged(), []]);
    });

    test('charges and credits that come to nothing in a currency say nothing of it', async () => {
        const charges = accountsOwingNothing();
        charges.workOutDueCharges = async () => workedOut({ charges: [eur(12.3), eur(-12.3)] });
        const world = await octoberOpen();
        const { operator } = operatorOf({ run: { ...world.run, charges } });

        assert.deepEqual((await operator.preview(NAMED, WEEKS_BEFORE)).uncharged, uncharged());
    });

    test('is not in the preview of a tenant that cannot be deleted by hand: nothing is lost', async () => {
        const world = await octoberOpen();

        const preview = await operatorOf(world).operator.preview(NAMED, DAY);

        assert.equal(preview.refusal.code, 'TENANT_DELETION_LEFT_TO_THE_RUN');
        assert.equal('uncharged' in preview, false);
    });
});

// @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
describe('what the renewal has not opened yet is said as well, with its amount', () => {
    for (const { what, given, prepare, open, awaitingRenewal } of [
        {
            what: 'the last month is not opened, the one before it charged',
            open: [],
            awaitingRenewal: [eur(49)],
        },
        {
            what: 'the month before is open too: each amount by itself',
            given: { openSeptemberAt: 49.5 },
            open: [eur(49.5)],
            awaitingRenewal: [eur(49.5)],
        },
        {
            what: 'two months are not opened, the end having been declared before them',
            given: { openSeptemberAt: 49 },
            prepare: ({ account }) => {
                account.subscription.canceledAt = utc('2026-08-20');
                account.roll(utc('2026-08-01'), utc('2026-09-01'));
            },
            open: [],
            awaitingRenewal: [eur(98)],
        },
        {
            what: 'the add-on is behind with its plan',
            given: { addOn: true },
            open: [],
            awaitingRenewal: [eur(54)],
        },
        {
            what: 'only the add-on is behind',
            given: { addOn: true },
            prepare: async ({ account }) => {
                account.roll(utc('2026-10-01'), utc('2026-11-01'));
                await account.charge(utc('2026-10-02'));
            },
            open: [],
            awaitingRenewal: [eur(5)],
        },
        {
            what: 'the end was declared once the month on the row was over: no renewal opens more',
            prepare: ({ account }) => {
                account.subscription.canceledAt = utc('2026-10-01');
            },
            open: [],
            awaitingRenewal: [],
        },
        {
            what: 'the end is that of the month on the row',
            prepare: ({ account }) => {
                account.subscription.canceledEffectiveAt = utc('2026-10-01');
            },
            open: [],
            awaitingRenewal: [],
        },
        {
            what: 'no contract was ever written',
            prepare: withoutAContract,
            open: [],
            awaitingRenewal: [],
        },
    ]) {
        test(`${what}: ${JSON.stringify([open, awaitingRenewal])}, which is what the renewal then charges`, async () => {
            const world = await anAccountNoRenewalCameTo(given);
            await prepare?.(world);
            const { account } = world;
            const before = [amountsOf(account), structuredClone(account.bookings)];

            const preview = await operatorOf(world).operator.preview(NAMED, WEEKS_BEFORE);

            assert.deepEqual(preview.uncharged, uncharged(open, { awaitingRenewal }));
            assert.deepEqual([amountsOf(account), account.bookings], before, 'nothing is written');
            const alreadyWritten = account.ledger.rows.length;
            await account.renew(WEEKS_BEFORE);
            assert.deepEqual(
                sumsOf(account.ledger.rows.slice(alreadyWritten)),
                sumsOf([...open, ...awaitingRenewal]),
            );
        });
    }

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('before a change of plan that is due: the month the change will open, charged once it is made', async () => {
        const world = await anAccountThatWaits({ openSeptemberAt: 49 });
        const { account } = world;
        account.roll(utc('2026-08-01'), utc('2026-09-01'));

        const preview = await operatorOf(world).operator.preview(NAMED, WEEKS_AFTER);

        assert.deepEqual(
            preview.uncharged,
            uncharged([], { awaitingRenewal: [eur(49)], upToPlanChange: true }),
        );
        await theChangeIsMade(account);
        await account.charge(WEEKS_AFTER);
        assert.deepEqual(amountsOf(account).slice(1), [SEPTEMBER, OCTOBER]);
    });
});

// @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
// @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
describe('an amount that ends at a change of plan says so, whatever holds the deletion', () => {
    for (const { what, breaks } of [
        {
            what: 'the application does not answer for the subscription',
            breaks: ({ subscriptions }) => {
                subscriptions.listByIds = async () => {
                    throw new Error('the application does not answer');
                };
            },
        },
        {
            what: 'the application does not say whether it is a pilot',
            breaks: ({ subscriptions }) => {
                const listByIds = subscriptions.listByIds.bind(subscriptions);
                subscriptions.listByIds = async (ids) =>
                    (await listByIds(ids)).map((row) => ({
                        ...row,
                        subscription: { ...row.subscription, isPilot: undefined },
                    }));
            },
        },
    ]) {
        test(`${what}: the hold does not name the change, the amount does`, async () => {
            const world = await anAccountThatWaits({ openSeptemberAt: 49 });
            breaks(world.run);

            const preview = await operatorOf(world).operator.preview(NAMED, WEEKS_AFTER);

            assert.deepEqual(preview.heldBy, [{ reason: 'pilot-unknown' }]);
            assert.deepEqual(preview.uncharged, uncharged([eur(49)], { upToPlanChange: true }));
        });
    }

    test('a tenant that never had a contract is charged nothing before or after it', async () => {
        const world = await anAccountThatWaits();
        withoutAContract(world);

        const preview = await operatorOf(world).operator.preview(NAMED, WEEKS_BEFORE);

        assert.deepEqual(preview.uncharged, uncharged());
    });
});

// @requirement SC-ADM-077 — Before a deletion by hand the operator reads how much is not charged yet
describe('the operator confirms the amount they were shown', () => {
    const LATER = new Date(WEEKS_BEFORE.getTime() + 60_000);

    for (const { what, change, open } of [
        {
            what: 'a run has charged it meanwhile',
            change: ({ account }) => account.charge(LATER),
            open: uncharged(),
        },
        {
            what: 'more is open meanwhile, an add-on having been booked for the last month',
            change: ({ account }) =>
                void account.book({
                    subscriptionId: account.subscription.id,
                    startedAt: utc('2026-10-01'),
                    currentPeriodStart: utc('2026-10-01'),
                    currentPeriodEnd: utc('2026-11-01'),
                }),
            open: uncharged([eur(14)]),
        },
        {
            what: 'the row turns out to be behind, a period no renewal opened being lost as well',
            change: ({ account }) => {
                account.roll(utc('2026-09-01'), utc('2026-10-01'));
            },
            open: uncharged([], { awaitingRenewal: [eur(9)] }),
        },
        {
            what: 'nobody can read the account any more',
            change: ({ account }) => {
                account.ledger.listBySubscription = async () => {
                    throw new Error('a row nobody knows');
                };
            },
            open: null,
        },
    ]) {
        test(`${what}: refused with the preview as it stands, which then begins it`, async () => {
            const world = await octoberOpen();
            const tenant = operatorOf(world);
            const shown = await tenant.operator.preview(NAMED, WEEKS_BEFORE);
            assert.deepEqual(shown.uncharged, uncharged([eur(9)]));
            await change(world);

            const { preview } = await assertRefused(
                tenant,
                () => tenant.operator.confirm(NAMED, confirming(shown), OPERATOR, LATER),
                409,
                'TENANT_DELETION_PREVIEW_CHANGED',
            );
            assert.deepEqual(preview.uncharged, open);

            await tenant.operator.confirm(NAMED, confirming(preview), OPERATOR, LATER);
            assert.ok(recordOf(tenant, TENANT));
        });
    }

    // @requirement SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made
    test('and with the same amount it begins, charging nothing first or afterwards', async () => {
        const world = await octoberOpen();
        const tenant = operatorOf(world);
        const before = amountsOf(world.account);
        const shown = await tenant.operator.preview(NAMED, WEEKS_BEFORE);

        await tenant.operator.confirm(NAMED, confirming(shown), OPERATOR, LATER);
        assert.deepEqual(await tenant.service.deleteDue(LATER), DELETED);

        assert.deepEqual(amountsOf(world.account), before);
    });
});
