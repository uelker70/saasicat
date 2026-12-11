import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    addOnsABookingEnds,
    addOnsAChangeEnds,
    addOnsADateEnds,
    addOnsAnOfferEnds,
    addOnsAChangeKeepsForTheirQuota,
} from '../dist/index.js';

// Which running add-ons end because something newly holds every feature of
// them: a change of plan, or the booking of another add-on. Each is weighed in
// turn, the dearer first, against what holds features once it has ended.

const BUSINESS = { features: ['DMS', 'CALENDAR', 'AUDIT'] };
const STANDARD = { features: [] };
const BUSINESS_WITHOUT_CALENDAR = { features: ['DMS', 'AUDIT'] };

let bookingNumber = 0;
/** A booking running on the subscription: monthly, started on 1 October, not cancelled, unless said otherwise. */
const running = (label, features, priceNet, overrides = {}) => ({
    subscriptionBundleId: `sb-${label}-${++bookingNumber}`,
    label,
    features,
    quotas: {},
    priceNet,
    billingCycle: 'MONTHLY',
    startedAt: new Date('2026-10-01T00:00:00.000Z'),
    cancelled: false,
    ...overrides,
});

const labels = (endings) => endings.map((ending) => ending.addOn.label);
const holders = (coverage) => [
    ...(coverage.byPlan ? ['plan'] : []),
    ...coverage.byBundles.map((bundle) => bundle.label),
];

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('a change of plan ends the add-ons the new plan holds whole', () => {
    test('an add-on the new plan holds whole ends, named against the plan', () => {
        const dms = running('DMS', ['DMS'], 15);
        const endings = addOnsAChangeEnds({
            target: BUSINESS,
            keepsVersion: false,
            running: [dms],
        });

        assert.deepEqual(labels(endings), ['DMS']);
        assert.equal(endings[0].addOn, dms);
        assert.equal(endings[0].coverage.covered, true);
        assert.deepEqual(holders(endings[0].coverage), ['plan']);
    });

    test('nothing ends where nothing runs', () => {
        assert.deepEqual(
            addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [] }),
            [],
        );
    });

    test('an add-on held twice already before the change ends with it as well', () => {
        // Premium {DMS, CALENDAR, AUDIT} and DMS ran side by side on STANDARD:
        // DMS was held twice. A change to another version ends it (Example M
        // ends both on BUSINESS; on a version that grants nothing, DMS alone).
        const premium = running('Premium', ['DMS', 'CALENDAR', 'AUDIT'], 25);
        const dms = running('DMS', ['DMS'], 15);
        const endings = addOnsAChangeEnds({
            target: STANDARD,
            keepsVersion: false,
            running: [premium, dms],
        });

        assert.deepEqual(labels(endings), ['DMS']);
        assert.deepEqual(holders(endings[0].coverage), ['Premium']);
    });

    test('both end where the new plan holds each whole (Example M)', () => {
        const premium = running('Premium', ['DMS', 'CALENDAR', 'AUDIT'], 25);
        const dms = running('DMS', ['DMS'], 15);
        const endings = addOnsAChangeEnds({
            target: BUSINESS,
            keepsVersion: false,
            running: [dms, premium],
        });

        assert.deepEqual(labels(endings), ['Premium', 'DMS']);
        assert.deepEqual(holders(endings[1].coverage), ['plan']);
    });

    test('a change of rhythm alone, which keeps the version, ends nothing', () => {
        const premium = running('Premium', ['DMS', 'CALENDAR', 'AUDIT'], 25);
        const dms = running('DMS', ['DMS'], 15);
        assert.deepEqual(
            addOnsAChangeEnds({ target: BUSINESS, keepsVersion: true, running: [premium, dms] }),
            [],
        );
    });

    test('of two that hold each other with the plan, the dearer ends and the other stays (Example N)', () => {
        const a = running('A', ['DMS', 'ONLINE'], 20);
        const b = running('B', ['ONLINE', 'CALENDAR'], 10);
        const endings = addOnsAChangeEnds({
            target: BUSINESS,
            keepsVersion: false,
            running: [b, a],
        });

        assert.deepEqual(labels(endings), ['A']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'B']);
    });

    test('where two cost the same per month, the older ends first', () => {
        const older = running('older', ['ONLINE'], 10, {
            startedAt: new Date('2026-09-01T00:00:00.000Z'),
        });
        const newer = running('newer', ['ONLINE'], 10);
        const endings = addOnsAChangeEnds({
            target: STANDARD,
            keepsVersion: false,
            running: [newer, older],
        });

        assert.deepEqual(labels(endings), ['older']);
    });

    test('a yearly price weighs as twelve months: 180 a year against 15 a month is a tie the older wins', () => {
        const yearly = running('yearly', ['ONLINE'], 180, {
            billingCycle: 'YEARLY',
            startedAt: new Date('2026-09-01T00:00:00.000Z'),
        });
        const monthly = running('monthly', ['ONLINE'], 15);
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({
                    target: STANDARD,
                    keepsVersion: false,
                    running: [monthly, yearly],
                }),
            ),
            ['yearly'],
        );

        const dearer = running('monthly', ['ONLINE'], 15.01);
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({
                    target: STANDARD,
                    keepsVersion: false,
                    running: [yearly, dearer],
                }),
            ),
            ['monthly'],
            'a cent more a month outweighs the older',
        );
    });

    test('the same price and the same start: the booking id decides, whatever order they are read in', () => {
        const first = running('first', ['ONLINE'], 10, { subscriptionBundleId: 'sb-a' });
        const second = running('second', ['ONLINE'], 10, { subscriptionBundleId: 'sb-b' });
        for (const order of [
            [first, second],
            [second, first],
        ]) {
            assert.deepEqual(
                labels(
                    addOnsAChangeEnds({ target: STANDARD, keepsVersion: false, running: order }),
                ),
                ['first'],
            );
        }
    });

    test('an add-on held in part stays, and so does one with no features at all', () => {
        const archive = running('Archive v1', ['DMS', 'ARCHIVE_EXPORT'], 12);
        const empty = running('Empty', [], 5);
        assert.deepEqual(
            addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [archive, empty] }),
            [],
        );
    });

    test('an add-on that adds to a quota stays, even where its features are held whole', () => {
        const storage = running('Storage', [], 5, { quotas: { storageGb: 50 } });
        const dmsWithStorage = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        const unlimited = running('DMS unlimited', ['DMS'], 30, { quotas: { users: -1 } });
        const zero = running('DMS zero', ['DMS'], 15, { quotas: { users: 0 } });
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({
                    target: BUSINESS,
                    keepsVersion: false,
                    running: [storage, dmsWithStorage, unlimited, zero],
                }),
            ),
            ['DMS zero'],
            'a quota of nothing adds nothing',
        );
    });

    test('the version a booking runs on by then is the one weighed', () => {
        // Archive moves to v2 {DMS} by the time the change takes effect: the
        // caller hands over v2's features, and BUSINESS holds them whole.
        const archiveOnV2 = running('Archive v2', ['DMS'], 12);
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({
                    target: BUSINESS,
                    keepsVersion: false,
                    running: [archiveOnV2],
                }),
            ),
            ['Archive v2'],
        );
    });
    test('an add-on cancelled for later holds nothing for another: the one it would complete the plan for stays, so no feature is lost', () => {
        // The plan brings DMS. Suite also grants CALENDAR, which Calendar holds
        // only until its cancellation lands.
        const suite = running('Suite', ['DMS', 'CALENDAR'], 15);
        const calendar = running('Calendar', ['CALENDAR'], 10, { cancelled: true });
        const endings = addOnsAChangeEnds({
            target: BUSINESS_WITHOUT_CALENDAR,
            keepsVersion: false,
            running: [suite, calendar],
        });

        // Suite stays and holds CALENDAR, so the cancelled Calendar ends now.
        assert.deepEqual(labels(endings), ['Calendar']);
        assert.deepEqual(holders(endings[0].coverage), ['Suite']);
    });

    test('the same pair with neither cancelled: the dearer ends, held by the plan and the other', () => {
        const suite = running('Suite', ['DMS', 'CALENDAR'], 15);
        const calendar = running('Calendar', ['CALENDAR'], 10);
        const endings = addOnsAChangeEnds({
            target: BUSINESS_WITHOUT_CALENDAR,
            keepsVersion: false,
            running: [suite, calendar],
        });

        assert.deepEqual(labels(endings), ['Suite']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'Calendar']);
    });

    test('an add-on cancelled for later ends like any other where the new plan holds it whole', () => {
        const dms = running('DMS', ['DMS'], 15, { cancelled: true });

        assert.deepEqual(
            labels(addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [dms] })),
            ['DMS'],
        );
    });

    test('two cancelled for later that hold each other with the plan both run to their day', () => {
        const suite = running('Suite', ['DMS', 'CALENDAR'], 15, { cancelled: true });
        const calendar = running('Calendar', ['CALENDAR', 'ARCHIVE'], 10, { cancelled: true });
        const endings = addOnsAChangeEnds({
            target: BUSINESS_WITHOUT_CALENDAR,
            keepsVersion: false,
            running: [suite, calendar],
        });

        assert.deepEqual(labels(endings), []);
    });

    // @requirement SC-BUN-082 — An add-on holds for another only the features it keeps
    test('an add-on holds for another only what it keeps: one that gives DMS up later does not end DMS', () => {
        // Suite brings DMS today, and moves later onto a version without it.
        const dms = running('DMS', ['DMS'], 15);
        const giving = running('Suite', ['DMS', 'CALENDAR'], 20, { keeps: ['CALENDAR'] });
        const keeping = running('Suite', ['DMS', 'CALENDAR'], 20, { keeps: ['DMS', 'CALENDAR'] });
        const change = { target: { features: ['AUDIT'] }, keepsVersion: false };

        assert.deepEqual(labels(addOnsAChangeEnds({ ...change, running: [dms, giving] })), []);
        const endings = addOnsAChangeEnds({ ...change, running: [dms, keeping] });
        assert.deepEqual(labels(endings), ['DMS']);
        assert.deepEqual(holders(endings[0].coverage), ['Suite']);
    });

    // @requirement SC-BUN-082 — An add-on holds for another only the features it keeps
    test('whether one that gives a feature up later is itself held is asked of every feature it brings now', () => {
        const archive = running('Archive', ['DMS'], 12, { keeps: [] });
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [archive] }),
            ),
            ['Archive'],
        );
    });
});

// @requirement SC-CHG-029 — A plan change made now ends each add-on the new plan includes, and credits its rest
describe('a change of plan keeps an add-on for its quota, though the new plan holds its features', () => {
    const keptFor = (running, target = BUSINESS) =>
        addOnsAChangeKeepsForTheirQuota({ target, keepsVersion: false, running });

    test('an add-on whose features the new plan holds whole stays for its quota, named against the plan', () => {
        const dmsPlus = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        const kept = keptFor([dmsPlus]);

        assert.deepEqual(labels(kept), ['DMS plus']);
        assert.equal(kept[0].addOn, dmsPlus);
        assert.equal(kept[0].coverage.covered, true);
        assert.deepEqual(holders(kept[0].coverage), ['plan']);
        assert.deepEqual(
            labels(
                addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [dmsPlus] }),
            ),
            [],
            'it does not end',
        );
    });

    test('one that brings no feature, and one the new plan holds only in part, are not named', () => {
        const storage = running('Storage', [], 5, { quotas: { storageGb: 50 } });
        const archivePlus = running('Archive plus', ['DMS', 'ARCHIVE_EXPORT'], 12, {
            quotas: { storageGb: 5 },
        });
        assert.deepEqual(labels(keptFor([storage, archivePlus])), []);
    });

    test('one whose quota adds nothing ends rather than stays, and is not named', () => {
        const zero = running('DMS zero', ['DMS'], 15, { quotas: { users: 0 } });
        assert.deepEqual(labels(keptFor([zero])), []);
    });

    test('a change of rhythm alone, which keeps the version, names none', () => {
        const dmsPlus = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        assert.deepEqual(
            labels(
                addOnsAChangeKeepsForTheirQuota({
                    target: BUSINESS,
                    keepsVersion: true,
                    running: [dmsPlus],
                }),
            ),
            [],
        );
    });

    test('what holds it is the plan and the add-ons that stay, never one that ends', () => {
        // A {DMS, ONLINE} adds to a quota and stays. B {ONLINE} ends, held by
        // BUSINESS and A. With B gone, ONLINE is A's own, so A is not held whole.
        const a = running('A', ['DMS', 'ONLINE'], 20, { quotas: { storageGb: 10 } });
        const b = running('B', ['ONLINE'], 10);
        assert.deepEqual(
            labels(addOnsAChangeEnds({ target: BUSINESS, keepsVersion: false, running: [a, b] })),
            ['B'],
        );
        assert.deepEqual(labels(keptFor([a, b])), []);

        // C {ONLINE} with a quota stays too, and holds ONLINE for A, as A does for C.
        const c = running('C', ['ONLINE'], 8, { quotas: { storageGb: 1 } });
        const kept = keptFor([a, c]);
        assert.deepEqual(labels(kept), ['A', 'C']);
        assert.deepEqual(holders(kept[0].coverage), ['plan', 'C']);
        assert.deepEqual(holders(kept[1].coverage), ['A']);
    });
    test('an add-on cancelled for later is not what holds the features of one kept for its quota', () => {
        // The plan holds DMS; Calendar, which holds the rest, is gone on its day.
        const seats = running('Suite Seats', ['DMS', 'CALENDAR'], 15, { quotas: { users: 5 } });
        const calendar = running('Calendar', ['CALENDAR', 'ARCHIVE'], 10, { cancelled: true });
        const change = { target: BUSINESS_WITHOUT_CALENDAR, keepsVersion: false };

        assert.deepEqual(
            addOnsAChangeKeepsForTheirQuota({ ...change, running: [seats, calendar] }),
            [],
        );
        const stays = running('Calendar', ['CALENDAR', 'ARCHIVE'], 10);
        assert.deepEqual(
            labels(addOnsAChangeKeepsForTheirQuota({ ...change, running: [seats, stays] })),
            ['Suite Seats'],
        );
    });

    // @requirement SC-BUN-082 — An add-on holds for another only the features it keeps
    test('an add-on that gives a feature up later is not what holds it for one kept for its quota', () => {
        const dmsPlus = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        const giving = running('Suite', ['DMS', 'CALENDAR'], 15, { keeps: ['CALENDAR'] });
        const keeping = running('Suite', ['DMS', 'CALENDAR'], 15, { keeps: ['DMS', 'CALENDAR'] });
        const target = { features: ['AUDIT'] };

        assert.deepEqual(labels(keptFor([dmsPlus, giving], target)), []);
        const kept = keptFor([dmsPlus, keeping], target);
        assert.deepEqual(labels(kept), ['DMS plus']);
        assert.deepEqual(holders(kept[0].coverage), ['Suite']);
    });
});

// @requirement SC-BUN-085 — A booking ends each add-on it holds whole and credits its rest, or writes nothing
describe('a booking ends the running add-ons it comes to hold whole', () => {
    const PREMIUM = { label: 'Premium', features: ['DMS', 'CALENDAR', 'AUDIT'] };

    test('an add-on the new booking holds whole ends, named against it (Example L)', () => {
        const dms = running('DMS', ['DMS'], 15);
        const endings = addOnsABookingEnds({ plan: STANDARD, added: PREMIUM, running: [dms] });

        assert.deepEqual(labels(endings), ['DMS']);
        assert.deepEqual(holders(endings[0].coverage), ['Premium']);
    });

    test('an add-on held twice before the booking, with nothing to do with it, stays', () => {
        const calendarPlus = running('Calendar plus', ['CALENDAR', 'ONLINE'], 20);
        const calendar = running('Calendar', ['CALENDAR'], 10);
        // The booking holds CALENDAR too, but Calendar was held whole before it.
        assert.deepEqual(
            addOnsABookingEnds({
                plan: STANDARD,
                added: PREMIUM,
                running: [calendarPlus, calendar],
            }),
            [],
        );
    });

    test('one the plan and the booking hold whole together ends, and both are named', () => {
        const docs = running('Docs', ['DMS', 'ONLINE'], 15);
        const endings = addOnsABookingEnds({
            plan: { features: ['ONLINE'] },
            added: PREMIUM,
            running: [docs],
        });

        assert.deepEqual(labels(endings), ['Docs']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'Premium']);
    });

    test('undoing a cancellation ends what the booking holds whole, never the booking itself', () => {
        // Premium is cancelled for its term's end and still runs beside DMS;
        // undoing the cancellation keeps it, so DMS ends as on a booking.
        const premiumBooking = running('Premium', PREMIUM.features, 25, {
            subscriptionBundleId: 'sb-premium',
        });
        const dms = running('DMS', ['DMS'], 15);
        const endings = addOnsABookingEnds({
            plan: STANDARD,
            added: { ...PREMIUM, subscriptionBundleId: 'sb-premium' },
            running: [premiumBooking, dms],
        });

        assert.deepEqual(labels(endings), ['DMS']);
        assert.deepEqual(holders(endings[0].coverage), ['Premium']);
    });

    test('an add-on held in part by the booking stays, and so does one that adds to a quota', () => {
        const archive = running('Archive v1', ['CALENDAR', 'ARCHIVE_EXPORT'], 12);
        // Nothing held DMS before the booking, so only the quota keeps DMS plus.
        const dmsPlus = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        assert.deepEqual(
            addOnsABookingEnds({ plan: STANDARD, added: PREMIUM, running: [archive, dmsPlus] }),
            [],
        );
    });

    test('of two the booking holds whole, both end, the dearer first', () => {
        const calendar = running('Calendar', ['CALENDAR'], 10);
        const dms = running('DMS', ['DMS'], 15);
        assert.deepEqual(
            labels(
                addOnsABookingEnds({ plan: STANDARD, added: PREMIUM, running: [calendar, dms] }),
            ),
            ['DMS', 'Calendar'],
        );
    });
    test('an add-on cancelled for later holds nothing for another: one it would complete the booking for stays', () => {
        // The booking brings DMS, and Calendar — cancelled, gone on its day —
        // would be what holds the rest of Suite.
        const suite = running('Suite', ['DMS', 'CALENDAR'], 15);
        const calendar = running('Calendar', ['CALENDAR', 'AUDIT'], 10, { cancelled: true });
        const endings = addOnsABookingEnds({
            plan: STANDARD,
            added: { label: 'DMS Plus', features: ['DMS', 'ARCHIVE'] },
            running: [suite, calendar],
        });

        assert.deepEqual(labels(endings), []);
    });

    test('an add-on only one cancelled for later held before the booking ends with it', () => {
        // Calendar was held twice only until Calendar Old is gone: the booking
        // is what holds it from then on.
        const calendar = running('Calendar', ['CALENDAR'], 10);
        const old = running('Calendar Old', ['CALENDAR', 'AUDIT'], 12, { cancelled: true });
        const endings = addOnsABookingEnds({
            plan: STANDARD,
            added: { label: 'Office', features: ['CALENDAR', 'ARCHIVE'] },
            running: [calendar, old],
        });

        assert.deepEqual(labels(endings), ['Calendar']);
        assert.deepEqual(holders(endings[0].coverage), ['Office']);
    });

    // @requirement SC-BUN-082 — An add-on holds for another only the features it keeps
    test('an add-on holds for another only what it keeps: one that gives DMS up later does not end Archive', () => {
        // The booking brings the export; DMS holds the rest today and moves
        // later onto a version without it.
        const archive = running('Archive', ['DMS', 'ARCHIVE_EXPORT'], 12);
        const added = { label: 'Export', features: ['ARCHIVE_EXPORT'] };
        const giving = running('DMS', ['DMS'], 15, { keeps: [] });
        const keeping = running('DMS', ['DMS'], 15, { keeps: ['DMS'] });

        assert.deepEqual(
            labels(addOnsABookingEnds({ plan: STANDARD, added, running: [archive, giving] })),
            [],
        );
        const endings = addOnsABookingEnds({ plan: STANDARD, added, running: [archive, keeping] });
        assert.deepEqual(labels(endings), ['Archive']);
        assert.deepEqual(holders(endings[0].coverage), ['Export', 'DMS']);
    });
});

// @requirement SC-MKT-033 — An offer's contract names the add-ons beside it; those it includes end as weighed
describe('concluding an offer ends the running add-ons its plan and add-ons hold whole', () => {
    const PREMIUM = { label: 'Premium', features: ['DMS', 'CALENDAR', 'AUDIT'] };

    test('one the offer’s plan holds ends, named against the plan', () => {
        const dms = running('DMS', ['DMS'], 15);
        const [ending] = addOnsAnOfferEnds({ plan: BUSINESS, offered: [], running: [dms] });
        assert.equal(ending.addOn, dms);
        assert.deepEqual(holders(ending.coverage), ['plan']);
    });

    test('one an add-on of the offer holds ends, the offer’s add-on named first', () => {
        const archive = running('Archive', ['DMS', 'ARCHIVE_EXPORT'], 12);
        const exporter = running('Export', ['ARCHIVE_EXPORT'], 5);
        const endings = addOnsAnOfferEnds({
            plan: STANDARD,
            offered: [PREMIUM],
            running: [archive, exporter],
        });
        assert.deepEqual(labels(endings), ['Archive']);
        assert.deepEqual(holders(endings[0].coverage), ['Premium', 'Export']);
    });

    test('one held in part stays, and so does one that adds to a quota', () => {
        const archive = running('Archive', ['DMS', 'ARCHIVE_EXPORT'], 12);
        const dmsPlus = running('DMS plus', ['DMS'], 20, { quotas: { storageGb: 10 } });
        assert.deepEqual(
            addOnsAnOfferEnds({ plan: BUSINESS, offered: [], running: [archive, dmsPlus] }),
            [],
        );
    });

    test('one cancelled for later ends where it is held, and holds nothing for another', () => {
        const archive = running('Archive', ['DMS', 'ARCHIVE_EXPORT'], 12, { cancelled: true });
        const exporter = running('Export', ['ARCHIVE_EXPORT'], 5);
        assert.deepEqual(
            labels(
                addOnsAnOfferEnds({ plan: BUSINESS, offered: [], running: [archive, exporter] }),
            ),
            ['Archive'],
        );
        assert.deepEqual(
            labels(
                addOnsAnOfferEnds({
                    plan: STANDARD,
                    offered: [{ label: 'DMS', features: ['DMS'] }],
                    running: [exporter, archive],
                }),
            ),
            ['Archive'],
        );
    });

    test('of two that hold each other whole with the offer, the dearer ends and the other stays', () => {
        const a = running('A', ['DMS', 'ONLINE'], 20);
        const b = running('B', ['ONLINE', 'CALENDAR'], 10);
        assert.deepEqual(
            labels(addOnsAnOfferEnds({ plan: BUSINESS, offered: [], running: [b, a] })),
            ['A'],
        );
    });
});

// @requirement SC-BUN-079 — An add-on booking ends on its date where the plan already includes its next version
describe('the bookings due to move on one date end where the plan of that day and the others hold them whole', () => {
    // Every booking due is weighed on the version it moves onto; the plan of
    // the day brings DMS.
    const PLAN_OF_THE_DAY = { features: ['DMS'] };

    test('of two due that hold each other with the plan, the dearer ends and the other moves', () => {
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const dms = running('DMS', ['DMS', 'CALENDAR'], 15);
        for (const due of [
            [archive, dms],
            [dms, archive],
        ]) {
            const endings = addOnsADateEnds({ plan: PLAN_OF_THE_DAY, due, staying: [] });

            assert.deepEqual(labels(endings), ['DMS']);
            assert.deepEqual(holders(endings[0].coverage), ['plan', 'Archive']);
        }
    });

    test('where the two cost the same per month, the older ends', () => {
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const older = running('DMS', ['DMS', 'CALENDAR'], 12, {
            startedAt: new Date('2026-09-01T00:00:00.000Z'),
        });
        assert.deepEqual(
            labels(addOnsADateEnds({ plan: PLAN_OF_THE_DAY, due: [archive, older], staying: [] })),
            ['DMS'],
        );
    });

    test('a booking that stays never ends here, though it is held whole, and holds for one due', () => {
        // Calendar, dearer and not due, would be the one to end on a change of
        // plan; on this date only Archive moves, so Archive ends.
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const calendar = running('Calendar', ['CALENDAR'], 20);
        const endings = addOnsADateEnds({
            plan: PLAN_OF_THE_DAY,
            due: [archive],
            staying: [calendar],
        });

        assert.deepEqual(labels(endings), ['Archive']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'Calendar']);
    });

    test('one due that adds to a quota never ends, and holds for another', () => {
        const archive = running('Archive', ['DMS', 'CALENDAR'], 14, { quotas: { storageGb: 10 } });
        const calendar = running('Calendar', ['CALENDAR'], 10);
        assert.deepEqual(
            labels(
                addOnsADateEnds({ plan: PLAN_OF_THE_DAY, due: [archive, calendar], staying: [] }),
            ),
            ['Calendar'],
        );
    });

    test('one cancelled for later holds nothing: the booking due that it would complete moves', () => {
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const calendar = running('Calendar', ['CALENDAR'], 10, { cancelled: true });
        assert.deepEqual(
            addOnsADateEnds({ plan: PLAN_OF_THE_DAY, due: [archive], staying: [calendar] }),
            [],
        );
    });

    test('of three due, where two hold each other and the plan holds the third, the dearer of the two and the third end', () => {
        const suite = running('Suite', ['DMS', 'CALENDAR'], 15);
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const dms = running('DMS', ['DMS'], 5);
        const endings = addOnsADateEnds({
            plan: PLAN_OF_THE_DAY,
            due: [dms, archive, suite],
            staying: [],
        });

        assert.deepEqual(labels(endings), ['Suite', 'DMS']);
        assert.deepEqual(holders(endings[1].coverage), ['plan']);
    });

    test('a booking that stays holds only what it keeps: one that gives the calendar up later leaves the booking due to move', () => {
        const archive = running('Archive', ['DMS', 'CALENDAR'], 12);
        const giving = running('Premium', ['DMS', 'CALENDAR', 'AUDIT'], 25, {
            keeps: ['DMS', 'AUDIT'],
        });
        const keeping = running('Premium', ['DMS', 'CALENDAR', 'AUDIT'], 25, {
            keeps: ['DMS', 'CALENDAR', 'AUDIT'],
        });

        assert.deepEqual(
            addOnsADateEnds({ plan: PLAN_OF_THE_DAY, due: [archive], staying: [giving] }),
            [],
        );
        const endings = addOnsADateEnds({
            plan: PLAN_OF_THE_DAY,
            due: [archive],
            staying: [keeping],
        });
        assert.deepEqual(labels(endings), ['Archive']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'Premium']);
    });

    test('one due holds for another only what it keeps past the date', () => {
        // Archive is dearer and weighed first: DMS, also due, would hold its
        // calendar, but moves on afterwards onto a version without it.
        const archive = running('Archive', ['DMS', 'CALENDAR'], 20);
        const giving = running('DMS', ['DMS', 'CALENDAR'], 15, { keeps: ['DMS'] });
        const endings = addOnsADateEnds({
            plan: PLAN_OF_THE_DAY,
            due: [archive, giving],
            staying: [],
        });

        assert.deepEqual(labels(endings), ['DMS']);
        assert.deepEqual(holders(endings[0].coverage), ['plan', 'Archive']);
    });
});
