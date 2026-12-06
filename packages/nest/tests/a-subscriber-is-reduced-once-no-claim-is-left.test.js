// A subscriber whose tenants are all deleted keeps its contact data and its
// payment methods while something is left between it and the operator, and
// loses them once nothing is: its customers at the gateways first, then, on
// the platform's own side, its contact but the country, its payment methods
// and the recipients of the notices it was sent. The run that does it comes
// every quarter of an hour after the deletions, in the installation's own
// database only, goes on where an earlier run stopped, and leaves a record and
// an audit entry that say in numbers what was forgotten.

import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { SHRINK_CLAIM_LEASE_MS, SHRINK_GATEWAY_TIMEOUT_MS } from '../dist/billing/index.js';
import { FakeTransactionRunner } from '../dist/testing/index.js';
import { FIRST_RUN, after, clockAt, clockFrom } from './helpers/invoice-collection.js';
import { MAIN_ACCOUNT } from './helpers/payments.js';
import { paidASecondTime, refundOfAll } from './helpers/subscriber-payments.js';
import { LATER, OLD_ACCOUNT, UNLINKED, aFormerCustomer } from './helpers/subscriber-shrinks.js';

const NOTHING = { shrunk: 0, held: 0, halted: 0, failed: 0, abandoned: 0 };

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a subscriber with whom nothing is left', () => {
    clockFrom(FIRST_RUN);

    test('is reduced by one run: at the gateway first, then its contact, its payment methods and the recipients of its notices', async () => {
        const customer = await aFormerCustomer();
        const [method] = customer.methods();
        assert.ok((await customer.kept()).invoiceEmail, 'the premise: it has an invoice email');

        const run = await customer.run();

        assert.deepEqual(run, { ...NOTHING, shrunk: 1 });
        assert.deepEqual(customer.asked, [
            [MAIN_ACCOUNT, method.customerRef, [method.paymentMethodRef]],
        ]);
        const kept = await customer.kept();
        assert.deepEqual(
            [kept.invoiceEmail, kept.addressLine1, kept.city, kept.legalName === null],
            [null, null, null, false],
        );
        assert.deepEqual(customer.methods(), []);
        const [notice] = [...customer.notices.rows.values()];
        assert.deepEqual(
            [notice.delivery.recipients, notice.recipientCount, notice.recipientsForgottenAt],
            [[], 2, LATER],
        );
        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.closedAt, reduction.customers, reduction.claimedAt],
            ['shrunk', LATER, [], null],
        );
        assert.deepEqual(reduction.forgotten.gatewayCustomers, [
            { gatewayAccount: MAIN_ACCOUNT, count: 1 },
        ]);
        assert.deepEqual([reduction.forgotten.paymentMethods, reduction.forgotten.notices], [1, 1]);
    });

    test('is recorded in the audit log once, by the run, in numbers and with no person', async () => {
        const customer = await aFormerCustomer();

        await customer.run();

        const [reduction] = await customer.reductions();
        assert.equal(customer.audits.length, 1);
        const [entry] = customer.audits;
        assert.deepEqual(
            [entry.action, entry.entity, entry.entityId, entry.actor.source, entry.actor.context],
            ['SUBSCRIBER_SHRUNK', 'SubscriberShrink', reduction.id, 'job', 'subscriber-shrinks'],
        );
        assert.deepEqual(entry.changes, {
            subscriberId: customer.id,
            abandonedBecause: null,
            forgotten: reduction.forgotten,
        });
        const written = JSON.stringify(entry);
        for (const personal of ['@', 'cus_', 'pm_']) {
            assert.ok(!written.includes(personal), `the entry names ${personal}`);
        }
    });

    test('is left alone by the next run: nothing is asked, begun or recorded again', async () => {
        const customer = await aFormerCustomer();
        await customer.run();

        const again = await customer.run(after(LATER, { minutes: 15 }));

        assert.deepEqual(again, NOTHING);
        assert.equal(customer.asked.length, 1);
        assert.equal((await customer.reductions()).length, 1);
        assert.equal(customer.audits.length, 1);
    });

    test('with no customer at any gateway is reduced without one being asked', async () => {
        const customer = await aFormerCustomer();
        customer.paymentMethods.rows = [];

        assert.deepEqual(await customer.run(), { ...NOTHING, shrunk: 1 });

        assert.deepEqual(customer.asked, []);
        assert.equal((await customer.kept()).invoiceEmail, null);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a subscriber something is still left with', () => {
    clockFrom(FIRST_RUN);

    test('keeps everything to the last moment its payment can be reversed, and is reduced at the end of it', async () => {
        const customer = await aFormerCustomer();
        const end = customer.payment.reversibleUntil;

        assert.deepEqual(await customer.run(new Date(end.getTime() - 1)), { ...NOTHING, held: 1 });
        assert.deepEqual(customer.asked, []);
        assert.deepEqual(await customer.reductions(), []);
        assert.ok((await customer.kept()).invoiceEmail);

        assert.deepEqual(await customer.run(end), { ...NOTHING, shrunk: 1 });
    });

    test('keeps everything while its invoice still owes, whatever the day', async () => {
        const customer = await aFormerCustomer({ paid: false });

        assert.deepEqual(await customer.run(), { ...NOTHING, held: 1 });

        assert.deepEqual(customer.asked, []);
        assert.equal(customer.methods().length, 1);
        assert.deepEqual(customer.audits, []);
    });

    test('keeps everything while a refund of its credit is not settled at the gateway, and is reduced once it succeeded', async () => {
        const customer = await aFormerCustomer();
        // All of the second payment is a credit, refunded at the gateway:
        // reported pending first.
        const twice = await paidASecondTime(customer, customer, after(FIRST_RUN, { minutes: 45 }));
        const refund = (status, at) =>
            customer.payments.recordRefund(refundOfAll(twice, status, at));
        await refund('PENDING', after(FIRST_RUN, { hours: 1 }));

        assert.deepEqual(await customer.run(), { ...NOTHING, held: 1 });
        assert.deepEqual(customer.asked, []);
        assert.ok((await customer.kept()).invoiceEmail);

        await refund('SUCCEEDED', after(FIRST_RUN, { days: 3 }));
        assert.deepEqual(await customer.run(after(LATER, { minutes: 15 })), {
            ...NOTHING,
            shrunk: 1,
        });
    });

    test('is no candidate while a tenant is linked to it', async () => {
        const customer = await aFormerCustomer();
        customer.subscriberRepository.linkTenant(customer.id, 't1-again', UNLINKED);

        assert.deepEqual(await customer.run(), NOTHING);
        assert.deepEqual(await customer.reductions(), []);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe("the installation's mark", () => {
    clockFrom(FIRST_RUN);

    test('holds every reduction in a database that is not marked: nothing is begun, no gateway is asked, and the log says so once a day', async () => {
        const customer = await aFormerCustomer({ marked: false });

        assert.deepEqual(await customer.run(), { ...NOTHING, halted: 1 });
        assert.deepEqual(await customer.run(after(LATER, { minutes: 15 })), {
            ...NOTHING,
            halted: 1,
        });

        assert.deepEqual(customer.asked, []);
        assert.deepEqual(await customer.reductions(), []);
        assert.equal(customer.said.warn.length, 1, customer.said.warn.join('\n'));
        assert.match(customer.said.warn[0], /1 subscriber\(s\) .* none reduced/);
        assert.match(customer.said.warn[0], /installation mark probe/);

        await customer.run(after(LATER, { days: 1 }));
        assert.equal(customer.said.warn.length, 2, 'the next day it is said again');
    });

    test('holds them in a database marked as another installation', async () => {
        const customer = await aFormerCustomer({ marked: false });
        await customer.marks.markIfUnmarked({
            identifier: 'production',
            markedAt: UNLINKED,
            markedBy: 'cli:ops',
        });

        assert.deepEqual(await customer.run(), { ...NOTHING, halted: 1 });
        assert.deepEqual(customer.asked, []);
    });

    test('changed between two customers stops before the second: the reduction stays open, let go for the next run', async () => {
        let customer = null;
        customer = await aFormerCustomer({
            answers: {
                // The database is copied and marked anew while the first is asked.
                [MAIN_ACCOUNT]: async () => {
                    const current = await customer.marks.find();
                    await customer.marks.replace(current, { ...current, identifier: 'copy' });
                },
            },
        });
        await customer.anOlderMethod();

        assert.deepEqual(await customer.run(), { ...NOTHING, halted: 1 });

        assert.deepEqual(
            customer.asked.map(([account]) => account),
            [MAIN_ACCOUNT],
        );
        const [open] = await customer.reductions();
        assert.deepEqual(
            [
                open.closedAt,
                open.claimedAt,
                open.customers.map((each) => each.forgottenAt !== null),
            ],
            [null, null, [true, false]],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a gateway that does not confirm', () => {
    clockFrom(FIRST_RUN);

    test('leaves the platform side as it is: the failure is kept as a code, and the next run asks only what is left', async () => {
        let failing = true;
        const customer = await aFormerCustomer({
            answers: {
                [OLD_ACCOUNT]: async () => {
                    if (!failing) return;
                    throw Object.assign(
                        new Error('No such customer: cus_old for jane@example.com'),
                        {
                            code: 'api_connection_error',
                        },
                    );
                },
            },
        });
        await customer.anOlderMethod();

        assert.deepEqual(await customer.run(), { ...NOTHING, failed: 1 });

        const [open] = await customer.reductions();
        assert.deepEqual(
            [open.closedAt, open.claimedAt, open.attempts, open.lastFailure.code],
            [null, null, 1, 'api_connection_error'],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
        assert.equal(customer.methods().length, 2);
        assert.ok(
            !JSON.stringify([open, customer.said.error]).includes('jane@example.com'),
            'the message of the gateway was kept',
        );

        failing = false;
        assert.deepEqual(await customer.run(after(LATER, { minutes: 15 })), {
            ...NOTHING,
            shrunk: 1,
        });
        assert.deepEqual(
            customer.asked.map(([account]) => account),
            [MAIN_ACCOUNT, OLD_ACCOUNT, OLD_ACCOUNT],
        );
        assert.deepEqual(customer.methods(), []);
    });

    test('in time keeps the claim until its lease runs out, so no second run asks beside the call', async () => {
        // Only the first call is never answered, so a second instance that asked
        // beside it would be seen asking rather than waiting for ever.
        let unanswered = true;
        const customer = await aFormerCustomer({
            answers: {
                [MAIN_ACCOUNT]: () => {
                    if (!unanswered) return Promise.resolve();
                    unanswered = false;
                    return new Promise(() => {});
                },
            },
        });
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: LATER });

        const running = customer.service.shrinkDue(LATER);
        for (let turn = 0; turn < 20; turn += 1)
            await new Promise((resolve) => setImmediate(resolve));
        mock.timers.tick(SHRINK_GATEWAY_TIMEOUT_MS);

        assert.deepEqual(await running, { ...NOTHING, failed: 1 });
        const [open] = await customer.reductions();
        assert.deepEqual([open.lastFailure.code, open.claimedAt], ['timeout', LATER]);

        // A second instance inside the lease finds it held.
        const second = customer.anInstance();
        assert.deepEqual(await second.shrinkDue(new Date(LATER.getTime() + 61_000)), NOTHING);
        assert.equal(customer.asked.length, 1);
    });

    test('is waited for under a claim taken when the subscriber’s turn came, not when the run began: a second run inside the lease finds it held', async () => {
        let unanswered = true;
        const customer = await aFormerCustomer({
            answers: {
                [MAIN_ACCOUNT]: () => {
                    if (!unanswered) return Promise.resolve();
                    unanswered = false;
                    return new Promise(() => {});
                },
            },
        });
        // The run began twenty minutes ago and reaches this subscriber only now.
        const turn = new Date(LATER.getTime() + 20 * 60_000);
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: turn });

        const running = customer.service.shrinkDue(LATER);
        for (let wait = 0; wait < 20; wait += 1)
            await new Promise((resolve) => setImmediate(resolve));

        const [held] = await customer.reductions();
        assert.deepEqual(held.claimedAt, turn);
        // A second instance a minute later is inside the lease of that claim.
        mock.timers.tick(60_000);
        const second = customer.anInstance();
        assert.deepEqual(await second.shrinkDue(new Date(turn.getTime() + 60_000)), NOTHING);
        assert.equal(customer.asked.length, 1);

        mock.timers.tick(SHRINK_GATEWAY_TIMEOUT_MS);
        assert.deepEqual(await running, { ...NOTHING, failed: 1 });
    });

    test('lets go of the claim it took where it fails in a run that began long before', async () => {
        const customer = await aFormerCustomer({
            answers: {
                [MAIN_ACCOUNT]: async () => {
                    throw Object.assign(new Error('unreachable'), { code: 'api_connection_error' });
                },
            },
        });
        clockAt(new Date(LATER.getTime() + 20 * 60_000));

        assert.deepEqual(await customer.service.shrinkDue(LATER), { ...NOTHING, failed: 1 });

        const [open] = await customer.reductions();
        assert.deepEqual([open.closedAt, open.claimedAt], [null, null]);
    });

    test('because its account is no longer configured holds the subscriber, and nothing of it is forgotten', async () => {
        const customer = await aFormerCustomer({ accounts: [OLD_ACCOUNT] });

        assert.deepEqual(await customer.run(), { ...NOTHING, held: 1 });

        const [open] = await customer.reductions();
        assert.deepEqual(
            [open.closedAt, open.claimedAt, open.lastFailure.code],
            [null, null, 'gateway-account-unconfigured'],
        );
        assert.deepEqual(customer.asked, []);
        assert.equal(customer.methods().length, 1);
        assert.ok((await customer.kept()).invoiceEmail);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what changed while the gateways were asked', () => {
    clockFrom(FIRST_RUN);

    test('a tenant linked meanwhile abandons the reduction: the contact stays, and the audit log says why', async () => {
        let customer = null;
        customer = await aFormerCustomer({
            answers: {
                [MAIN_ACCOUNT]: async () =>
                    customer.subscriberRepository.linkTenant(customer.id, 't1-again', LATER),
            },
        });

        assert.deepEqual(await customer.run(), { ...NOTHING, abandoned: 1 });

        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.abandonedBecause, reduction.forgotten.contact],
            ['abandoned', 'tenant-linked', []],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
        // Its customer at the gateway is gone, so the payment method that was its is too.
        assert.deepEqual(customer.methods(), []);
        const [notice] = [...customer.notices.rows.values()];
        assert.deepEqual(
            notice.delivery.recipients,
            ['owner@t1.example', 'billing@t1.example'],
            'the recipients were forgotten',
        );
        assert.deepEqual(
            customer.audits.map((entry) => [entry.action, entry.changes.abandonedBecause]),
            [['SUBSCRIBER_SHRINK_ABANDONED', 'tenant-linked']],
        );
    });

    test('a tenant linked between the last reading and the close keeps the recipients of its notices', async () => {
        const customer = await aFormerCustomer();
        // The tenant is back, with a notice of its own, and the reading the
        // close makes does not see it yet.
        customer.subscriberRepository.linkTenant(customer.id, 't1-again', LATER);
        const key = {
            tenantId: 't1-again',
            subscriptionId: 'sub-t1-again',
            kind: 'version-offered',
            subject: 'v2',
        };
        const told = await customer.notices.claim(key, {}, LATER, LATER);
        await customer.notices.confirm(
            told.id,
            told.claimedAt,
            { recipients: ['owner@t1-again.example'], channel: 'email' },
            LATER,
        );
        const begun = await customer.shrinks.begin(customer.id, [], LATER);
        // Begun before the link, as the store would have refused it after.
        assert.equal(begun, 'tenant-linked', 'the premise: the store knows the tenant is linked');
        customer.shrinks.reductions.push({
            id: 'shrink-begun-before',
            subscriberId: customer.id,
            startedAt: LATER,
            closedAt: null,
            outcome: null,
            abandonedBecause: null,
            customers: [],
            forgotten: null,
            attempts: 0,
            claimedAt: null,
            lastFailure: null,
        });
        // What became of each transaction, as a database would have it.
        const transactions = [];
        const recording = {
            async run(fn) {
                try {
                    const result = await fn(FakeTransactionRunner.TX_SENTINEL);
                    transactions.push('committed');
                    return result;
                } catch (error) {
                    transactions.push('rolled back');
                    throw error;
                }
            },
        };
        const unaware = customer.anInstance(
            { read: async () => ({ verdict: { kind: 'due' }, claims: [] }) },
            recording,
        );

        assert.deepEqual(await unaware.shrinkDue(clockAt(LATER)), { ...NOTHING, abandoned: 1 });

        const again = [...customer.notices.rows.values()].find(
            (notice) => notice.tenantId === 't1-again',
        );
        assert.deepEqual(again.delivery.recipients, ['owner@t1-again.example']);
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
        // The transaction that forgot the recipients of the tenant from before
        // failed, so they are kept as well; a second one abandoned the reduction.
        assert.deepEqual(transactions, ['rolled back', 'committed']);
        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.abandonedBecause],
            ['abandoned', 'tenant-linked'],
        );
    });

    test('a claim that arose meanwhile abandons it: the contact stays', async () => {
        let customer = null;
        customer = await aFormerCustomer({
            answers: {
                // A charge booked while the gateway is asked: an invoice will name it.
                [MAIN_ACCOUNT]: async () => {
                    const [charged] = customer.journal;
                    customer.journal.push({
                        ...structuredClone(charged),
                        id: 'charge-booked-meanwhile',
                        bookedAt: LATER,
                        periodStart: new Date('2026-03-01T00:00:00.000Z'),
                    });
                },
            },
        });

        assert.deepEqual(await customer.run(), { ...NOTHING, abandoned: 1 });

        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.abandonedBecause],
            ['abandoned', 'claim-arose'],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what changed between two runs', () => {
    clockFrom(FIRST_RUN);

    /** A former customer whose first run stopped at the account from before. */
    async function aReductionUnderWay() {
        const customer = await aFormerCustomer({
            answers: {
                [OLD_ACCOUNT]: async () => {
                    throw Object.assign(new Error('unreachable'), { code: 'api_connection_error' });
                },
            },
        });
        await customer.anOlderMethod();
        assert.deepEqual(await customer.run(), { ...NOTHING, failed: 1 });
        return customer;
    }

    test('a tenant linked since abandons the reduction under way: no gateway is asked again, and what it held is kept', async () => {
        const customer = await aReductionUnderWay();
        const askedBefore = customer.asked.length;
        customer.subscriberRepository.linkTenant(customer.id, 't1-again', LATER);

        assert.deepEqual(await customer.run(after(LATER, { minutes: 15 })), {
            ...NOTHING,
            abandoned: 1,
        });

        assert.equal(customer.asked.length, askedBefore, 'a gateway was asked again');
        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.abandonedBecause],
            ['abandoned', 'tenant-linked'],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
        // The customer the first run saw gone is forgotten, the other is kept.
        assert.deepEqual(
            customer.methods().map((method) => method.gatewayAccount),
            [OLD_ACCOUNT],
        );
        assert.deepEqual(
            customer.audits.map((entry) => [entry.action, entry.changes.abandonedBecause]),
            [['SUBSCRIBER_SHRINK_ABANDONED', 'tenant-linked']],
        );
        // Closed, so the next run finds nothing under way.
        assert.deepEqual(await customer.run(after(LATER, { minutes: 30 })), NOTHING);
    });

    test('a claim arisen since abandons it the same way, and the subscriber is held from then on', async () => {
        const customer = await aReductionUnderWay();
        const askedBefore = customer.asked.length;
        const [charged] = customer.journal;
        customer.journal.push({
            ...structuredClone(charged),
            id: 'charge-booked-between-the-runs',
            bookedAt: LATER,
            periodStart: new Date('2026-03-01T00:00:00.000Z'),
        });

        assert.deepEqual(await customer.run(after(LATER, { minutes: 15 })), {
            ...NOTHING,
            abandoned: 1,
        });

        assert.equal(customer.asked.length, askedBefore, 'a gateway was asked again');
        const [reduction] = await customer.reductions();
        assert.deepEqual(
            [reduction.outcome, reduction.abandonedBecause],
            ['abandoned', 'claim-arose'],
        );
        assert.ok((await customer.kept()).invoiceEmail, 'the contact was forgotten');
        assert.deepEqual(await customer.run(after(LATER, { minutes: 30 })), {
            ...NOTHING,
            held: 1,
        });
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('several runs', () => {
    clockFrom(FIRST_RUN);

    test('at once reduce a subscriber once: each gateway customer is asked once, and one of them closes', async () => {
        const customer = await aFormerCustomer();
        await customer.anOlderMethod();
        const second = customer.anInstance();

        const runs = await Promise.all([customer.run(), second.shrinkDue(LATER)]);

        assert.deepEqual(runs.map((run) => run.shrunk).sort(), [0, 1]);
        assert.deepEqual(customer.asked.map(([account]) => account).sort(), [
            MAIN_ACCOUNT,
            OLD_ACCOUNT,
        ]);
        assert.equal((await customer.reductions()).length, 1);
        assert.equal(customer.audits.length, 1);
    });

    test('take over a reduction a run died with once its claim is older than the lease, and not at the lease itself', async () => {
        const customer = await aFormerCustomer();
        const begun = await customer.shrinks.begin(
            customer.id,
            await customer.shrinks.gatewayCustomersOf(customer.id),
            LATER,
        );
        await customer.shrinks.claim(begun.id, LATER, new Date(0));

        const atTheLease = new Date(LATER.getTime() + SHRINK_CLAIM_LEASE_MS);
        assert.deepEqual(await customer.run(atTheLease), NOTHING);
        assert.deepEqual(customer.asked, []);

        assert.deepEqual(await customer.run(new Date(atTheLease.getTime() + 1)), {
            ...NOTHING,
            shrunk: 1,
        });
    });

    test('go on with the other subscribers where one cannot be read', async () => {
        const customer = await aFormerCustomer();
        const other = await customer.aSubscriber('t2', { invoiceEmail: 'billing@t2.example' });
        await customer.subscriberRepository.unlinkTenant('t2', UNLINKED);
        const failing = customer.anInstance({
            read: (subscriberId, now, tx) => {
                if (subscriberId === customer.id) throw new Error('the invoices cannot be read');
                return customer.claims.read(subscriberId, now, tx);
            },
        });

        assert.deepEqual(await failing.shrinkDue(clockAt(LATER)), {
            ...NOTHING,
            shrunk: 1,
            failed: 1,
        });

        assert.equal((await customer.subscriberRepository.findById(other.id)).invoiceEmail, null);
        assert.ok((await customer.kept()).invoiceEmail);
    });
});
