// The built pages carry a Quasar of their own, and the build puts the
// configuration `createSuperAdminApp` fills in place of the private one that
// copy would read (`scripts/pages-quasar-config.mjs`). Quasar may move the module
// with any release. The pages would still compile then, and every dialog and menu
// of theirs would open outside the theme, so the build has to stop instead.

// @requirement SC-UI-002 — Mounting a shipped screen costs no wiring

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { pagesReadTheInstalledQuasarConfig } from '../scripts/pages-quasar-config.mjs';
import { PACKAGE } from './support/vue-typescript-program.mjs';

const DIST = join(PACKAGE, 'dist');
const CHUNKS = join(DIST, 'chunks');
const CONFIG_MODULE = createRequire(import.meta.url).resolve(
    'quasar/src/utils/private.config/instance-config.js',
);

/** The plugin at the start of a build, with a context that throws as Rollup's does. */
function startedPlugin(configModulePath) {
    const plugin = pagesReadTheInstalledQuasarConfig(configModulePath);
    const context = {
        error(message) {
            throw new Error(message);
        },
    };
    plugin.buildStart.call(context);
    return {
        load: (id) => plugin.load.call(context, id),
        end: (error) => plugin.buildEnd.call(context, error),
    };
}

describe('the node a page opens a dialog in is configured by the application', () => {
    const chunks = readdirSync(CHUNKS)
        .filter((name) => name.endsWith('.js'))
        .map((name) => ({ name, source: readFileSync(join(CHUNKS, name), 'utf8') }));

    test('every built chunk that reads the class of that node reads the shared configuration', () => {
        const readers = chunks.filter(({ source }) => source.includes('.globalNodes'));
        assert.ok(readers.length > 0, 'no built chunk creates such a node');
        for (const { name, source } of readers) {
            assert.ok(source.includes('pagesQuasarConfig.globalNodes'), name);
        }
    });

    test("the class is all the pages' Quasar reads there", () => {
        // `createSuperAdminApp` hands over nothing else, so a further reading
        // would find an unconfigured Quasar.
        const readings = chunks.flatMap(({ source }) =>
            source
                .split('pagesQuasarConfig')
                .slice(1)
                .filter((rest) => rest.startsWith('.') || rest.startsWith('['))
                .map((rest) => rest.slice(0, '.globalNodes'.length)),
        );
        assert.deepEqual([...new Set(readings)], ['.globalNodes']);
    });
});

/** The packages a file under `dist/` loads, with everything it imports from there. */
function packagesLoadedBy(entry) {
    const { exports } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
    const seen = new Set();
    const packages = new Set();
    const visit = (file) => {
        if (seen.has(file)) return;
        seen.add(file);
        for (const [, specifier] of readFileSync(file, 'utf8').matchAll(
            /^(?:import|export|\}) ?[^'"\n]*["']([^"']+)["'];?$/gm,
        )) {
            const own = exports[specifier.replace('@saasicat/ui-vue', '.')]?.import?.default;
            if (specifier.startsWith('.')) visit(join(dirname(file), specifier));
            else if (own) visit(join(PACKAGE, own));
            else packages.add(specifier);
        }
    };
    visit(join(DIST, entry));
    return [...packages].sort();
}

describe('a part an application mounts by itself', () => {
    test('opens a dialog without asking for the packages of the whole application', () => {
        assert.deepEqual(packagesLoadedBy('ui/overlay/AdminDialog.js'), ['@saasicat/core', 'vue']);
    });

    test('and the reading above sees them where they are loaded', () => {
        const loaded = packagesLoadedBy('quasar/index.js');
        for (const name of ['pinia', 'quasar', 'vue-router']) assert.ok(loaded.includes(name));
    });
});

describe('a build in which Quasar keeps its configuration elsewhere', () => {
    test('fails, and names the module it looked for', () => {
        const build = startedPlugin();
        assert.equal(build.load('/quasar/src/utils/private.config/nodes.js'), null);
        assert.throws(() => build.end(), /private\.config\/instance-config\.js/);
    });

    test('passes once the module was replaced', () => {
        const build = startedPlugin();
        assert.match(build.load(CONFIG_MODULE), /pagesQuasarConfig as globalConfig/);
        assert.doesNotThrow(() => build.end());
    });

    test('is not mistaken for one on Windows, where Node writes the path with backslashes', () => {
        const build = startedPlugin('C:\\saasicat\\quasar\\instance-config.js');
        assert.match(
            build.load('C:/saasicat/quasar/instance-config.js'),
            /pagesQuasarConfig as globalConfig/,
        );
        assert.doesNotThrow(() => build.end());
    });

    test('leaves the failure of a build that broke before standing', () => {
        assert.doesNotThrow(() => startedPlugin().end(new Error('a syntax error')));
    });
});
