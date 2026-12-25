// The route table of the standard pages, read off the barrel's text: `./pages`
// ships as source and has no built artifact a node test could import.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PAGES_DIR = new URL('../../src/pages/', import.meta.url).pathname;

/**
 * `/admin/<path>` → the name of its page, for every entry of
 * `STANDARD_ADMIN_ROUTES` and its children. A `path:` at bracket depth 0 is a
 * route, one at depth 1 a child of the last route — the only two shapes the
 * table has.
 */
export function standardAdminRoutes() {
    const barrel = readFileSync(join(PAGES_DIR, 'index.ts'), 'utf8');
    const start = barrel.indexOf('export const STANDARD_ADMIN_ROUTES');
    assert.notEqual(start, -1, 'STANDARD_ADMIN_ROUTES is not in the barrel');
    const open = barrel.indexOf('= [', start) + 2;
    let depth = 0;
    let close = open;
    for (; close < barrel.length; close += 1) {
        if (barrel[close] === '[') depth += 1;
        if (barrel[close] === ']') {
            depth -= 1;
            if (depth === 0) break;
        }
    }
    const body = barrel.slice(open + 1, close);

    const routes = new Map();
    let parent = null;
    let path = null;
    depth = 0;
    for (const token of body.matchAll(/path: '([^']+)'|page: '([^']+)'|\[|\]/g)) {
        if (token[0] === '[') depth += 1;
        else if (token[0] === ']') depth -= 1;
        else if (token[2]) routes.set(path, token[2]);
        else {
            if (depth === 0) parent = token[1];
            path = depth === 0 ? `/admin/${parent}` : `/admin/${parent}/${token[1]}`;
        }
    }
    return routes;
}
