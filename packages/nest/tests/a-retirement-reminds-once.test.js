// A retirement reminds once: 14 days before its date, a subscription that
// staying put costs something is reminded through the application's notice
// port, once however often the run comes, and the operator sees how many were.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    RetirementReminderService,
    RetirementSwitchService,
    VersionNoticeCron,
} from '../dist/billing/index.js';
import { contractOf, contractsUnderRetirement } from './helpers/contracts-under-retirement.js';
import { NAMES_AS_WRITTEN, namesWhere } from './helpers/features-of-the-code.js';
import {
    DATE,
    REPLACEMENT_SIDE,
    RETIRED_SIDE,
    noticeFor,
    retirementServiceOver,
    subscriptionOf,
    recorded,
    told,
    usageOver,
} from './helpers/retirement-fixtures.js';
import { sendingPort } from './helpers/version-notices.js';

const DAY = 24 * 60 * 60 * 1000;
/** 14 days before 1 July: the day the reminder is due. */
const REMIND_AT = new Date(DATE.getTime() - 14 * DAY);
const QUARTER_HOUR = 15 * 60 * 1000;

/**
 * The switch as the reminder asks it what a switch now would cost: the real
 * rule, over the retirement each subscription was told of.
 */
function switchesOver(subs, notices) {
    const retirements = {
        async pendingFor(subscription, now) {
            const notice = notices.find((told) => told.subscriptionId === subscription.id);
            return notice &&
                subscription.planVersion?.id === notice.retired.planVersionId &&
                new Date(notice.effectiveAt) > now
                ? notice
                : null;
        },
    };
    return new RetirementSwitchService(retirements, usageOver(subs), {});
}

/** The reminder run over `subs`, told `notices`, every part in memory; `names` is what features go by today. */
async function aRun({
    subs = [subscriptionOf('t1')],
    notices = [noticeFor('t1')],
    port = sendingPort(),
    bypass = null,
    switches = switchesOver(subs, notices),
    delivered = true,
    underContract = null,
    names = NAMES_AS_WRITTEN,
    bookings = null,
    addOns = null,
    readsAddOns = true,
} = {}) {
    const record = await (delivered ? told : recorded)(...notices);
    const service = new RetirementReminderService(
        usageOver(subs),
        record,
        port,
        switches,
        bypass,
        null,
        underContract,
        names,
        readsAddOns ? retirementServiceOver({ subs, record, bookings, versions: addOns }) : null,
    );
    return { service, record, port, subs };
}

/** The reminders the record holds, as the record keeps them. */
function remindersIn(record) {
    return [...record.rows.values()].filter((row) => row.kind === 'version-retirement-reminder');
}

// @requirement SC-SUB-034 — Where staying put costs something, a subscription is reminded once
describe('the one reminder of a retirement', () => {
    test('reminds 14 days before the date, as it was told, with what a switch now would cost', async () => {
        const { service, record, port } = await aRun();

        const run = await service.remindDue(REMIND_AT);

        assert.deepEqual(run, { told: 1, failed: 0 });
        assert.deepEqual(port.sent, [
            {
                ...noticeFor('t1'),
                kind: 'version-retirement-reminder',
                billingCycle: 'MONTHLY',
                switchTerms: {
                    priceNet: 52,
                    held: { priceNet: 49, amountNet: 3, lastDay: '2026-06-30' },
                },
            },
        ]);
        const [reminder] = remindersIn(record);
        assert.equal(reminder.subject, 'pv-1', 'once per subscription and retired version');
        assert.deepEqual(reminder.delivery, {
            recipients: ['admin@example.com'],
            channel: 'email',
        });
    });

    test('reminds nothing before its day, and catches up a run that did not happen until the date', async () => {
        const early = await aRun();
        const late = await aRun();
        const atTheDate = await aRun();

        const before = await early.service.remindDue(new Date(REMIND_AT.getTime() - 1));
        const eightDaysLate = await late.service.remindDue(new Date(REMIND_AT.getTime() + 8 * DAY));
        const tooLate = await atTheDate.service.remindDue(DATE);

        assert.deepEqual([before.told, eightDaysLate.told, tooLate.told], [0, 1, 0]);
    });

    test('reminds once, however often the run comes', async () => {
        const { service, port } = await aRun();

        await service.remindDue(REMIND_AT);
        const again = await service.remindDue(new Date(REMIND_AT.getTime() + QUARTER_HOUR));

        assert.deepEqual(again, { told: 0, failed: 0 });
        assert.equal(port.sent.length, 1);
    });

    // @requirement SC-SUB-055 — A retirement reaches nobody who has no contract
    test('reminds nobody whose contract has ended since it was told: it is not moved', async () => {
        const underContract = contractsUnderRetirement([
            contractOf('t1'),
            contractOf('t2', { status: 'terminated', effectiveUntil: REMIND_AT }),
        ]);
        const { service, port } = await aRun({
            subs: [subscriptionOf('t1'), subscriptionOf('t2')],
            notices: [noticeFor('t1'), noticeFor('t2')],
            underContract: underContract.service,
        });

        assert.deepEqual(await service.remindDue(REMIND_AT), { told: 1, failed: 0 });

        assert.deepEqual(
            port.sent.map((notice) => notice.tenantId),
            ['t1'],
        );
        // By the one tenant's id, which every store narrows by.
        assert.deepEqual(
            underContract.reads,
            ['t1', 't2'].map((tenantId) => ({ runningFrom: REMIND_AT, tenantId })),
        );
    });

    test('reminds where staying costs something in the rhythm billed at the date, and only there', async () => {
        // The yearly price rises, the monthly one does not.
        const yearlyOnly = { replacement: { ...REPLACEMENT_SIDE, monthlyNet: 49 } };
        const cheaper = { replacement: { ...REPLACEMENT_SIDE, monthlyNet: 45, yearlyNet: 450 } };
        const { service, port } = await aRun({
            subs: [
                subscriptionOf('monthly'),
                subscriptionOf('yearly', { billingCycle: 'YEARLY' }),
                // A change to yearly lands before the date: yearly is what it pays then.
                subscriptionOf('turns-yearly', {
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'YEARLY',
                    pendingEffectiveAt: new Date('2026-06-20T00:00:00.000Z'),
                }),
                subscriptionOf('cheaper'),
            ],
            notices: [
                noticeFor('monthly', yearlyOnly),
                noticeFor('yearly', { ...yearlyOnly, billingCycle: 'YEARLY' }),
                noticeFor('turns-yearly', yearlyOnly),
                noticeFor('cheaper', cheaper),
            ],
        });

        await service.remindDue(REMIND_AT);

        assert.deepEqual(
            port.sent.map((notice) => [notice.tenantId, notice.billingCycle]),
            [
                ['yearly', 'YEARLY'],
                ['turns-yearly', 'YEARLY'],
            ],
        );
    });

    test('reminds where a feature is taken away, whatever the price', async () => {
        const { service, port } = await aRun({
            notices: [
                noticeFor('t1', {
                    replacement: { ...REPLACEMENT_SIDE, monthlyNet: 45 },
                    changes: [
                        {
                            field: 'features.removed',
                            oldValue: ['exports'],
                            newValue: [],
                            direction: 'REGRESSION',
                        },
                    ],
                }),
            ],
        });

        await service.remindDue(REMIND_AT);

        assert.equal(port.sent.length, 1);
    });

    test('leaves alone a subscription that cancelled, ended, switched or leaves the version by its date', async () => {
        const { service, port } = await aRun({
            subs: [
                // Cancelled with notice, for after the date.
                subscriptionOf('cancelled', {
                    canceledAt: new Date('2026-06-01T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-09-01T00:00:00.000Z'),
                }),
                subscriptionOf('ended', { status: 'CANCELED' }),
                subscriptionOf('switched', { planVersion: { id: 'pv-9', planId: 'PLUS' } }),
                subscriptionOf('leaves', {
                    pendingPlan: 'SMALL',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: DATE,
                }),
                subscriptionOf('leaves-later', {
                    pendingPlan: 'SMALL',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: new Date(DATE.getTime() + 1),
                }),
            ],
            notices: ['cancelled', 'ended', 'switched', 'leaves', 'leaves-later'].map((tenant) =>
                noticeFor(tenant),
            ),
        });

        await service.remindDue(REMIND_AT);

        assert.deepEqual(
            port.sent.map((notice) => [notice.tenantId, notice.switchTerms]),
            // Its own change comes after the date, so it pays the new price
            // first; it cannot switch while that change is scheduled.
            [['leaves-later', null]],
        );
    });

    // @requirement SC-SUB-038 — A retirement waits for its notice to arrive, and a year after the last one told
    test('reminds nobody whose notice has reached nobody: there is no date to remind of', async () => {
        const { service, port } = await aRun({ delivered: false });

        const run = await service.remindDue(REMIND_AT);

        assert.deepEqual(run, { told: 0, failed: 0 });
        assert.deepEqual(port.sent, []);
    });

    test('reminds a trial, which cannot switch before it ends', async () => {
        const { service, port } = await aRun({
            subs: [subscriptionOf('t1', { status: 'TRIAL' })],
        });

        await service.remindDue(REMIND_AT);

        assert.deepEqual(
            port.sent.map((notice) => notice.switchTerms),
            [null],
        );
    });

    test('a reminder the application could not send is sent by the next run', async () => {
        let fails = true;
        const port = sendingPort(() => {
            if (fails) throw new Error('mail server down');
            return { recipients: ['admin@example.com'], channel: 'email' };
        });
        const { service, record } = await aRun({ port });

        const first = await service.remindDue(REMIND_AT);
        fails = false;
        const second = await service.remindDue(new Date(REMIND_AT.getTime() + QUARTER_HOUR));

        assert.deepEqual(
            [first, second],
            [
                { told: 0, failed: 1 },
                { told: 1, failed: 0 },
            ],
        );
        assert.equal(remindersIn(record).length, 1);
    });

    test('a reminder that cannot be put together fails for that subscription alone', async () => {
        const subs = [subscriptionOf('t1'), subscriptionOf('t2')];
        const notices = [noticeFor('t1'), noticeFor('t2')];
        const readable = switchesOver(subs, notices);
        // t1's notices hold a row nobody can read.
        const switches = {
            async openFor(sub, now) {
                if (sub.id === 'sub-t1')
                    throw new Error("subscription_notices row 'n-7' is unreadable");
                return readable.openFor(sub, now);
            },
        };
        const { service, port } = await aRun({ subs, notices, switches });

        const run = await service.remindDue(REMIND_AT);

        assert.deepEqual(run, { told: 1, failed: 1 });
        assert.deepEqual(
            port.sent.map((notice) => notice.tenantId),
            ['t2'],
        );
    });

    test('runs across tenants: the reminder is sent inside the bypass', async () => {
        let inside = false;
        const sentInside = [];
        const port = sendingPort(() => {
            sentInside.push(inside);
            return { recipients: ['admin@example.com'], channel: 'email' };
        });
        const bypass = {
            async runWithBypass(work) {
                inside = true;
                try {
                    return await work();
                } finally {
                    inside = false;
                }
            },
        };
        const { service } = await aRun({ port, bypass });

        await service.remindDue(REMIND_AT);

        assert.deepEqual(sentInside, [true]);
    });

    test('the quarter-hour run reminds after the notices and before the moves, and pauses under maintenance', async () => {
        const calls = [];
        const notices = { sendDue: async () => (calls.push('notices'), { told: 0, failed: 0 }) };
        const retirements = {
            sendUndelivered: async () => (calls.push('retirement notices'), { told: 0, failed: 0 }),
        };
        const moves = { moveDue: async () => (calls.push('moves'), { moved: 0, failed: 0 }) };
        const reminders = {
            remindDue: async () => (calls.push('reminders'), { told: 0, failed: 0 }),
        };
        const running = new VersionNoticeCron(notices, null, retirements, moves, reminders);
        const locked = new VersionNoticeCron(
            notices,
            { isLocked: async () => true },
            retirements,
            moves,
            reminders,
        );

        await running.sendDueNotices();
        await locked.sendDueNotices();

        assert.deepEqual(calls, ['notices', 'retirement notices', 'reminders', 'moves']);
    });

    test('a step of the quarter-hour run that fails holds up none of the others', async () => {
        const order = ['notices', 'retirement notices', 'reminders', 'moves'];
        for (const failing of order) {
            const calls = [];
            const step = (name, result) => async () => {
                calls.push(name);
                if (name === failing) throw new Error(`${name} failed`);
                return result;
            };
            const cron = new VersionNoticeCron(
                { sendDue: step('notices', { told: 0, failed: 0 }) },
                null,
                { sendUndelivered: step('retirement notices', { told: 0, failed: 0 }) },
                { moveDue: step('moves', { moved: 0, failed: 0 }) },
                { remindDue: step('reminders', { told: 0, failed: 0 }) },
            );

            await cron.sendDueNotices();

            assert.deepEqual(calls, order, `where ${failing} fail`);
        }
    });

    test('the operator sees how many were reminded: reminders that reached somebody', async () => {
        const subs = [subscriptionOf('t1'), subscriptionOf('t2'), subscriptionOf('t3')];
        const notices = [noticeFor('t1'), noticeFor('t2'), noticeFor('t3')];
        // t1 is reminded; t2's application knows nobody to tell; t3's could not
        // send it yet.
        const port = sendingPort((notice) => {
            if (notice.tenantId === 't3') throw new Error('mail server down');
            return {
                recipients: notice.tenantId === 't2' ? [] : ['admin@example.com'],
                channel: 'email',
            };
        });
        const { service, record } = await aRun({ subs, notices, port });
        await service.remindDue(REMIND_AT);

        const [retirement] = await retirementServiceOver({ subs, record }).list(REMIND_AT);

        assert.equal(retirement.progress.reminded, 1);
        assert.equal(retirement.progress.waiting, 3, 'beside the states, not instead of one');
    });
});

// @requirement SC-SUB-062 — A retirement names what each add-on costs from its date
describe('a reminder of a retirement, for the add-ons beside the plan', () => {
    /** The replacement costs what the version retired costs, so only an add-on can cost more. */
    const NOTHING_DEARER = { replacement: { ...REPLACEMENT_SIDE, monthlyNet: 49, yearlyNet: 490 } };
    const addOnBesidePlus = (label, monthlyNet) => ({
        label,
        features: [label.toUpperCase()],
        quotas: {},
        compatibility: { planIds: [] },
        monthlyNet: '5.00',
        yearlyNet: '50.00',
        pricingOverrides: [{ planId: 'PLUS', monthlyNet }],
    });
    const ADD_ONS = {
        'bv-signing': addOnBesidePlus('Signing', '12.00'),
        'bv-warehouse': addOnBesidePlus('Warehouse', '3.00'),
    };
    const addOns = {
        findVersionById: async (id) => (ADD_ONS[id] ? { id, ...ADD_ONS[id] } : null),
    };
    /** `t1` holding the add-on versions `ids`, booked after it was told. */
    const holding = (ids, notice = NOTHING_DEARER, options = {}) =>
        aRun({
            ...options,
            notices: [noticeFor('t1', notice)],
            addOns,
            bookings: {
                listActiveBySubscription: async (subscriptionId) =>
                    ids.map((id) => ({
                        id: `sb-${id}`,
                        subscriptionId,
                        bundleVersionId: id,
                        billingCycle: 'MONTHLY',
                        currentPeriodEnd: DATE,
                        canceledAt: null,
                        canceledEffectiveAt: null,
                        pendingBundleVersionId: null,
                        pendingVersionEffectiveAt: null,
                    })),
            },
        });
    const repricedIn = (port) =>
        port.sent.map(({ addOnsRepriced }) =>
            addOnsRepriced.map(({ bundleName, heldNet, priceNet, fromDay }) => [
                bundleName,
                heldNet,
                priceNet,
                fromDay,
            ]),
        );

    test('is sent where only an add-on gets dearer, and names every add-on whose price changes as they stand now', async () => {
        const { service, port } = await holding(['bv-signing', 'bv-warehouse']);

        assert.deepEqual(await service.remindDue(REMIND_AT), { told: 1, failed: 0 });

        assert.deepEqual(repricedIn(port), [
            [
                ['Signing', 5, 12, '2026-07-01'],
                ['Warehouse', 5, 3, '2026-07-01'],
            ],
        ]);
    });

    test('is not sent where an add-on only gets cheaper: staying put costs nothing', async () => {
        const { service, port } = await holding(['bv-warehouse']);

        assert.deepEqual(await service.remindDue(REMIND_AT), { told: 0, failed: 0 });
        assert.deepEqual(port.sent, []);
    });

    test('names the cheaper add-on as well where the plan is what gets dearer', async () => {
        const { service, port } = await holding(['bv-warehouse'], {});

        await service.remindDue(REMIND_AT);

        assert.deepEqual(repricedIn(port), [[['Warehouse', 5, 3, '2026-07-01']]]);
    });

    test('names them where the notice was recorded before it named any', async () => {
        const { service, port } = await holding(['bv-signing'], {
            ...NOTHING_DEARER,
            addOnsRepriced: undefined,
        });

        assert.deepEqual(await service.remindDue(REMIND_AT), { told: 1, failed: 0 });
        assert.deepEqual(repricedIn(port), [[['Signing', 5, 12, '2026-07-01']]]);
    });

    test('is sent for a dearer plan from such a notice, though nothing reads the add-ons anew', async () => {
        const { service, port } = await holding(
            ['bv-signing'],
            { addOnsRepriced: undefined },
            { readsAddOns: false },
        );

        assert.deepEqual(await service.remindDue(REMIND_AT), { told: 1, failed: 0 });
        assert.equal(port.sent.length, 1);
    });
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('a reminder of a retirement told before one of its features was replaced', () => {
    /** Told while `NEW` was another feature: the replacement would have taken `OLD` away. */
    const TOLD_BEFORE = {
        retired: { ...RETIRED_SIDE, features: ['OLD'] },
        replacement: { ...REPLACEMENT_SIDE, features: ['NEW'] },
        changes: [
            {
                field: 'features.removed',
                oldValue: ['OLD'],
                newValue: [],
                direction: 'REGRESSION',
            },
            {
                field: 'features.added',
                oldValue: [],
                newValue: ['NEW'],
                direction: 'IMPROVEMENT',
            },
        ],
    };
    const names = namesWhere({ NEW: 'OLD' });

    test('names the price alone, and the feature by its new key', async () => {
        const { service, record, port } = await aRun({
            notices: [noticeFor('t1', TOLD_BEFORE)],
            names,
        });

        await service.remindDue(REMIND_AT);

        const [reminder] = port.sent;
        assert.deepEqual(
            reminder.changes.map(({ field }) => field),
            ['monthlyNet', 'yearlyNet'],
        );
        assert.deepEqual(
            [reminder.retired.features, reminder.replacement.features],
            [['NEW'], ['NEW']],
        );
        const onRecord = [...record.rows.values()].find((row) => row.kind === 'version-retired');
        assert.deepEqual(onRecord.content.changes, TOLD_BEFORE.changes, 'what was told stands');
    });

    test('is not sent where the price stays: the subscriber loses nothing', async () => {
        const sold = { monthlyNet: 49, yearlyNet: 490 };
        const samePrice = {
            ...TOLD_BEFORE,
            replacement: { ...TOLD_BEFORE.replacement, ...sold },
        };
        const renamed = await aRun({ notices: [noticeFor('t1', samePrice)], names });
        const lost = await aRun({ notices: [noticeFor('t1', samePrice)] });

        assert.deepEqual(await renamed.service.remindDue(REMIND_AT), { told: 0, failed: 0 });
        assert.deepEqual(await lost.service.remindDue(REMIND_AT), { told: 1, failed: 0 });
    });
});

// @requirement SC-SUB-034 — Where staying put costs something, a subscription is reminded once
describe('the day of the reminder', () => {
    test('is counted in the installation’s zone: from midnight in Berlin, 14 days before the day of the date', async () => {
        // The date is 02:00 on 1 July in Berlin, so the reminder is due from
        // midnight on 17 June there, 22:00 on 16 June in UTC.
        const dueInBerlin = new Date('2026-06-16T22:00:00.000Z');
        const inBerlin = async () => {
            const { subs, record, port } = await aRun();
            return new RetirementReminderService(
                usageOver(subs),
                record,
                port,
                switchesOver(subs, [noticeFor('t1')]),
                null,
                { timeZone: 'Europe/Berlin' },
            );
        };

        const before = await (await inBerlin()).remindDue(new Date(dueInBerlin.getTime() - 1));
        const onTheDay = await (await inBerlin()).remindDue(dueInBerlin);

        assert.deepEqual([before.told, onTheDay.told], [0, 1]);
    });
});
