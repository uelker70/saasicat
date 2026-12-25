// @requirement SC-UI-002 — Mounting a shipped screen costs no wiring

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { PAGES_DIR, standardAdminRoutes } from './support/standard-admin-routes.mjs';

// The plan area is a wizard over three route-mounted pages, and each step
// navigates to the next. The addresses are built in one place, below the one
// the plans page was mounted at, and the routes are written in
// `STANDARD_ADMIN_ROUTES`. Where the two disagree, "next" lands on the
// manifest catch-all; a page that writes an address itself leaves the wizard
// of an application that mounts it elsewhere.
//
// Both sides are read from the source — derived, not listed.

const ADDRESSES = new URL('../src/features/plan/plan-area-context.ts', import.meta.url);

/** The addresses that go on below the plans page, as `planRoutesBelow` writes them. */
function stepAddresses(source, list) {
    const below = '`${list}/';
    return source
        .split(below)
        .slice(1)
        .map((rest) => `${list}/${rest.slice(0, rest.indexOf('`'))}`);
}

/** Every navigation in one file whose target is a text written there. */
function writtenTargets(source) {
    return ['router.push(', 'router.replace(']
        .flatMap((call) => source.split(call).slice(1))
        .filter((rest) => ["'", '"', '`'].includes(rest.trimStart()[0]))
        .map((rest) => rest.slice(0, rest.indexOf(')')));
}

describe('every step of the plan wizard navigates to a registered route', () => {
    const known = standardAdminRoutes();
    const pages = readdirSync(PAGES_DIR).filter((name) => /^Plan.*\.vue$/.test(name));

    test('the addresses of the steps are the routes below the plans page', () => {
        const registered = [...known.keys()].filter((path) => path.startsWith('/admin/plans/'));
        assert.ok(registered.length >= 2, 'the steps were not read out of STANDARD_ADMIN_ROUTES');
        assert.deepEqual(
            stepAddresses(readFileSync(ADDRESSES, 'utf8'), '/admin/plans').sort(),
            registered.sort(),
        );
    });

    test('the plan pages are found, and an address written in one would be too', () => {
        assert.ok(pages.length >= 3, `only ${pages.length} plan pages under src/pages`);
        for (const call of ['push', 'replace'])
            assert.deepEqual(writtenTargets(`void router.${call}('/admin/plans');`), [
                "'/admin/plans'",
            ]);
    });

    for (const page of pages) {
        test(`${page} writes no address itself`, () => {
            const source = readFileSync(join(PAGES_DIR, page), 'utf8');
            assert.ok(source.includes('router.push('), `${page} navigates nowhere`);
            assert.deepEqual(writtenTargets(source), []);
        });
    }
});
