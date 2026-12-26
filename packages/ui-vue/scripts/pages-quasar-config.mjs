// Gives the Quasar inside the built pages the configuration the application
// installs (`src/client/pages-quasar-config.ts` says why there are two).
//
// Quasar keeps its configuration in one module, and everything that needs it
// outside a component — the node a dialog, a menu or a tooltip is teleported
// into — reads it from there. That module is private to Quasar, so a release may
// move it: the build then fails here, because the pages would otherwise go on
// compiling and open their dialogs outside the theme.

import { createRequire } from 'node:module';

const QUASAR_CONFIG_MODULE = 'quasar/src/utils/private.config/instance-config.js';

/**
 * The entry the shared configuration is read from. Not the package's main one,
 * which also loads Pinia and the router: a part that opens a dialog would then
 * ask for both in an application that has neither.
 */
const SHARED_CONFIG_ENTRY = '@saasicat/ui-vue/client';

/** Node separates a path with backslashes on Windows, Vite's module ids never do. */
const asModuleId = (path) => path.replaceAll('\\', '/');

/**
 * The Vite plugin of the SFC build that puts the shared configuration in place.
 *
 * @param {string} [configModulePath] where Quasar's module lies on this machine
 * @returns {import('vite').Plugin}
 */
export function pagesReadTheInstalledQuasarConfig(
    configModulePath = createRequire(import.meta.url).resolve(QUASAR_CONFIG_MODULE),
) {
    const configModule = asModuleId(configModulePath);
    let replaced = false;
    return {
        name: 'saasicat:pages-read-the-installed-quasar-config',
        enforce: 'pre',
        buildStart() {
            replaced = false;
        },
        resolveId(source, importer) {
            return source === SHARED_CONFIG_ENTRY && importer === configModule
                ? { id: source, external: true }
                : null;
        },
        load(id) {
            if (id !== configModule) return null;
            replaced = true;
            return `export { pagesQuasarConfig as globalConfig } from '${SHARED_CONFIG_ENTRY}';`;
        },
        buildEnd(error) {
            if (error || replaced) return;
            this.error(
                `The pages no longer read their Quasar configuration from ${QUASAR_CONFIG_MODULE}. ` +
                    'Find the module Quasar keeps `globalConfig` in now and name it here, or every ' +
                    'dialog and menu of a page opens outside the theme.',
            );
        },
    };
}
