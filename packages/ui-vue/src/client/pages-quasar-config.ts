// The Quasar configuration the platform's built pages read.
//
// The pages carry a Quasar of their own (ADR 0011). `app.use(Quasar, …)`
// configures the one the application installs, and that configuration stays in a
// module of that copy: a dialog, a menu or a tooltip a page opens is created by
// the other copy and never sees it. So the build hands the pages' Quasar this
// object in place of its private one (`scripts/pages-quasar-config.mjs`), and
// `createSuperAdminApp` fills it with what it installs.
//
// It stands in this layer because the build puts it into every page and every
// `Admin*` part that opens a dialog, and this entry is the one that asks an
// application for no further package.

/** What Quasar reads from its configuration outside a component. */
export interface PagesQuasarConfig {
    /** The class of every node a dialog, a menu or a tooltip is teleported into. */
    globalNodes?: { class?: string };
}

/**
 * Filled by `createSuperAdminApp`, read by the Quasar inside the platform's
 * pages. Empty in an application that does not call it, whose pages then behave
 * as an unconfigured Quasar does. Not for an application to write to:
 * `quasarOptions.config` is where it configures Quasar.
 *
 * @internal
 */
export const pagesQuasarConfig: PagesQuasarConfig = {};
