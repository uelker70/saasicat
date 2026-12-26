import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { earliestFirstDay, firstDayProblem, onlyFirstDay } from '../dist/client/index.js';

const TODAY = '2026-12-26';
const NOW = new Date(`${TODAY}T12:00:00.000Z`);
/** On sale since 1 January, and followed by a version from 1 February. */
const FOLLOWED = {
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: '2027-01-31T00:00:00.000Z',
};
const OPEN = { ...FOLLOWED, validUntil: null };
const scheduled = (predecessor) => ({ published: true, predecessor, now: NOW });
const draft = (predecessor) => ({ published: false, predecessor, now: NOW });

// @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
describe('the day a version of a plan may start on', () => {
    for (const [what, version, only, earliest] of [
        ['a first draft', draft(null), null, null],
        ['a draft after another version', draft(OPEN), null, '2026-01-02'],
        ['a draft after one with a last day', draft(FOLLOWED), null, '2026-01-02'],
        ['a first version not on sale yet', scheduled(null), null, '2026-12-27'],
        ['one after another version', scheduled(OPEN), null, '2026-12-27'],
        ['one that ended the sale of another', scheduled(FOLLOWED), '2027-02-01', '2026-12-27'],
        [
            'one after a version that is not on sale yet either',
            scheduled({ validFrom: '2027-03-01', validUntil: null }),
            null,
            '2027-03-02',
        ],
    ]) {
        test(`of ${what}: ${only ?? `any from ${earliest ?? 'whenever'}`}`, () => {
            assert.equal(onlyFirstDay(version), only);
            assert.equal(earliestFirstDay(version), earliest);
        });
    }
});

// @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
describe('what is wrong with the day a version is moved to', () => {
    for (const [what, day, stored, version, problem] of [
        ['the day of the version before', '2026-01-01', '', draft(OPEN), 'not-after-previous'],
        ['the day after it', '2026-01-02', '', draft(OPEN), null],
        ['a day gone by, for a first draft', '2020-01-01', '', draft(null), null],
        ['the day it has', '2027-02-01', '2027-02-01', scheduled(FOLLOWED), null],
        ['a day later', '2027-02-02', '2027-02-01', scheduled(FOLLOWED), 'gap'],
        ['a day earlier', '2027-01-31', '2027-02-01', scheduled(FOLLOWED), 'gap'],
        ['the right day, from a gap', '2027-02-01', '2027-03-01', scheduled(FOLLOWED), null],
        ['the gap it has', '2027-03-01', '2027-03-01', scheduled(FOLLOWED), null],
        ['yesterday', '2026-12-25', '2027-02-01', scheduled(null), 'not-future'],
        ['today', TODAY, '2027-02-01', scheduled(null), 'not-future'],
        ['tomorrow', '2026-12-27', '2027-02-01', scheduled(null), null],
    ]) {
        test(`${what}: ${problem ?? 'nothing'}`, () => {
            assert.equal(firstDayProblem(day, stored, version), problem);
        });
    }
});

// @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
describe('the day that is over is the UTC day, as the sale counts it', () => {
    // The morning after in Berlin, and still the evening before in New York.
    for (const [now, day, problem] of [
        ['2026-12-26T23:59:59.999Z', '2026-12-27', null],
        ['2026-12-27T00:00:00.000Z', '2026-12-27', 'not-future'],
        ['2026-12-27T01:00:00.000Z', '2026-12-28', null],
    ]) {
        test(`at ${now}, ${day} is ${problem ? 'on sale already' : 'to come'}`, () => {
            const version = { ...scheduled(null), now: new Date(now) };
            assert.equal(firstDayProblem(day, '2027-02-01', version), problem);
            assert.equal(earliestFirstDay(version) <= day, problem === null);
        });
    }
});
