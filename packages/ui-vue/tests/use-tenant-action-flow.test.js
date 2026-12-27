// useTenantActionFlow — tests for the action-flow orchestration.
//
// Focus: guarantees that Confirm + MFA run in the correct order before
// handler dispatch, and that aborting at any step stops the flow cleanly
// (no handler call, no notify).
//
// Vue's `app.mount()` needs a full `window`, which we don't want to set up
// here. Instead `app.runWithContext()`, analogous to
// project-page-host.test.js — the composable also works without a mount,
// as long as an inject scope exists.

// @requirement SC-UI-008 — Equivalent actions behave the same everywhere

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, ref } from 'vue';
import {
    useTenantActionFlow,
    createSuperAdminI18n,
    SUPER_ADMIN_ACTIONS_KEY,
    SUPER_ADMIN_I18N_KEY,
    SA_MESSAGES,
    DEFAULT_SA_LOCALE,
} from '../dist/index.js';

function makeManifest(actions) {
    return {
        navigation: { standardPages: {}, projectPages: [] },
        capabilities: {},
        dashboard: { kpiCards: [] },
        tenants: { columns: [], actions: actions ?? [] },
        audit: { actions: [] },
        build: { manifestHash: 'h-1' },
    };
}

function withAppContext(actionsMap, callback, locale = DEFAULT_SA_LOCALE) {
    const app = createApp({ render: () => null });
    app.provide(SUPER_ADMIN_ACTIONS_KEY, actionsMap);
    app.provide(SUPER_ADMIN_I18N_KEY, createSuperAdminI18n({ locale: ref(locale) }));
    let result;
    app.runWithContext(() => {
        result = callback();
    });
    return result;
}

const ROW = { id: '1', slug: 'acme', name: 'Acme', isActive: true };

describe('useTenantActionFlow — empty actions', () => {
    test('actionsForRow returns [] when manifest is null', () => {
        const manifest = ref(null);
        const result = withAppContext({}, () => useTenantActionFlow(manifest));
        assert.deepEqual(result.actionsForRow(ROW), []);
    });

    test('actionsForRow returns [] when tenants.actions is empty', () => {
        const manifest = ref(makeManifest([]));
        const result = withAppContext({}, () => useTenantActionFlow(manifest));
        assert.deepEqual(result.actionsForRow(ROW), []);
    });
});

describe('useTenantActionFlow — flow order', () => {
    test('Confirm → MFA → Handler in correct order', async () => {
        const events = [];
        const manifest = ref(
            makeManifest([
                {
                    id: 'p.t.suspend',
                    label: 'Suspendieren',
                    actionKey: 'tenants.suspend',
                    requiresMfa: true,
                    confirmType: 'simple',
                },
            ]),
        );
        const handlers = {
            'tenants.suspend': async (input) => {
                events.push(['handler', input.row.slug, input.mfaCode, input.reason]);
                return { ok: true };
            },
        };
        const flow = withAppContext(handlers, () =>
            useTenantActionFlow(manifest, {
                confirm: async (def, ctx) => {
                    events.push(['confirm', def.id, ctx.row.slug]);
                    return { ok: true, reason: 'just because' };
                },
                mfa: async (def, ctx) => {
                    events.push(['mfa', def.id, ctx.row.slug]);
                    return '123456';
                },
                notify: (k, m) => events.push(['notify', k, m]),
            }),
        );
        const actions = flow.actionsForRow(ROW);
        const result = await actions[0].invoke(ROW);
        assert.deepEqual(result, { ok: true });
        assert.deepEqual(events, [
            ['confirm', 'p.t.suspend', 'acme'],
            ['mfa', 'p.t.suspend', 'acme'],
            ['handler', 'acme', '123456', 'just because'],
            [
                'notify',
                'positive',
                SA_MESSAGES[DEFAULT_SA_LOCALE].tenants.actions.successNotify.replace(
                    '{action}',
                    'Suspendieren',
                ),
            ],
        ]);
    });

    test('Confirm abort prevents MFA + Handler', async () => {
        const events = [];
        const manifest = ref(
            makeManifest([
                {
                    id: 'x',
                    label: 'X',
                    actionKey: 'k',
                    requiresMfa: true,
                    confirmType: 'simple',
                },
            ]),
        );
        const handlers = {
            k: async () => {
                events.push(['handler']);
            },
        };
        const flow = withAppContext(handlers, () =>
            useTenantActionFlow(manifest, {
                confirm: async () => ({ ok: false }),
                mfa: async () => {
                    events.push(['mfa']);
                    return '0';
                },
            }),
        );
        const result = await flow.actionsForRow(ROW)[0].invoke(ROW);
        assert.equal(result, undefined);
        assert.deepEqual(events, []);
    });

    test('MFA abort prevents Handler', async () => {
        const events = [];
        const manifest = ref(
            makeManifest([
                {
                    id: 'x',
                    label: 'X',
                    actionKey: 'k',
                    requiresMfa: true,
                    confirmType: 'none',
                },
            ]),
        );
        const handlers = {
            k: async () => {
                events.push(['handler']);
            },
        };
        const flow = withAppContext(handlers, () =>
            useTenantActionFlow(manifest, {
                mfa: async () => null,
            }),
        );
        const result = await flow.actionsForRow(ROW)[0].invoke(ROW);
        assert.equal(result, undefined);
        assert.deepEqual(events, []);
    });
});

describe('useTenantActionFlow — capability and handler filter', () => {
    test('hides action when requiredCapability is false in the manifest', () => {
        const manifest = ref({
            navigation: { standardPages: {}, projectPages: [] },
            capabilities: { 'tenants.suspend': false, 'tenants.reactivate': true },
            dashboard: { kpiCards: [] },
            tenants: {
                columns: [],
                actions: [
                    {
                        id: 's',
                        label: 'Suspend',
                        actionKey: 'tenants.suspend',
                        requiredCapability: 'tenants.suspend',
                    },
                    {
                        id: 'r',
                        label: 'Reactivate',
                        actionKey: 'tenants.reactivate',
                        requiredCapability: 'tenants.reactivate',
                    },
                ],
            },
            audit: { actions: [] },
            build: { manifestHash: 'h' },
        });
        const flow = withAppContext(
            { 'tenants.suspend': async () => 'ok', 'tenants.reactivate': async () => 'ok' },
            () => useTenantActionFlow(manifest),
        );
        const ids = flow.actionsForRow(ROW).map((a) => a.def.id);
        assert.deepEqual(ids, ['r']);
    });

    test('hides action when no handler is registered in the actions map', () => {
        const manifest = ref(
            makeManifest([
                { id: 'a', label: 'A', actionKey: 'k1' },
                { id: 'b', label: 'B', actionKey: 'k2' },
            ]),
        );
        const flow = withAppContext({ k1: async () => 'ok' }, () => useTenantActionFlow(manifest));
        const ids = flow.actionsForRow(ROW).map((a) => a.def.id);
        assert.deepEqual(ids, ['a']);
        // orphanedDefs is retained for drift diagnostics.
        assert.deepEqual(flow.orphanedDefs.value, ['k2']);
    });

    test('visibleForRow filters row-specifically by capability+handler', () => {
        const manifest = ref(
            makeManifest([
                { id: 's', label: 'Suspend', actionKey: 'tenants.suspend' },
                { id: 'r', label: 'Reactivate', actionKey: 'tenants.reactivate' },
            ]),
        );
        const flow = withAppContext(
            { 'tenants.suspend': async () => 'ok', 'tenants.reactivate': async () => 'ok' },
            () =>
                useTenantActionFlow(manifest, {
                    visibleForRow: (def, row) => {
                        if (def.actionKey === 'tenants.suspend') return row.isActive;
                        if (def.actionKey === 'tenants.reactivate') return !row.isActive;
                        return true;
                    },
                }),
        );
        const activeIds = flow.actionsForRow({ ...ROW, isActive: true }).map((a) => a.def.id);
        assert.deepEqual(activeIds, ['s']);
        const inactiveIds = flow.actionsForRow({ ...ROW, isActive: false }).map((a) => a.def.id);
        assert.deepEqual(inactiveIds, ['r']);
    });

    test('availableActions is row-independent — Reactivate stays visible despite a sample row with isActive=true', () => {
        // Regression: previously pages used `actionsForRow(sampleRow)` as
        // the base list — when `sampleRow.isActive=true`, `visibleForRow`
        // had already filtered `tenants.reactivate` out of the base and the
        // reactivate button never existed for inactive tenants.
        const manifest = ref(
            makeManifest([
                { id: 's', label: 'Suspend', actionKey: 'tenants.suspend' },
                { id: 'r', label: 'Reactivate', actionKey: 'tenants.reactivate' },
            ]),
        );
        const flow = withAppContext(
            { 'tenants.suspend': async () => 'ok', 'tenants.reactivate': async () => 'ok' },
            () =>
                useTenantActionFlow(manifest, {
                    visibleForRow: (def, row) => {
                        if (def.actionKey === 'tenants.suspend') return row.isActive;
                        if (def.actionKey === 'tenants.reactivate') return !row.isActive;
                        return true;
                    },
                }),
        );
        const baseIds = flow.availableActions.value.map((d) => d.id);
        assert.deepEqual(baseIds, ['s', 'r']);
    });

    test('availableActions statically filters disabled capabilities + orphan handlers', () => {
        const manifest = ref({
            navigation: { standardPages: {}, projectPages: [] },
            capabilities: { 'tenants.suspend': false },
            dashboard: { kpiCards: [] },
            tenants: {
                columns: [],
                actions: [
                    {
                        id: 's',
                        label: 'Suspend',
                        actionKey: 'tenants.suspend',
                        requiredCapability: 'tenants.suspend',
                    },
                    { id: 'r', label: 'Reactivate', actionKey: 'tenants.reactivate' },
                    { id: 'g', label: 'Ghost', actionKey: 'no.handler' },
                ],
            },
            audit: { actions: [] },
            build: { manifestHash: 'h' },
        });
        const flow = withAppContext({ 'tenants.reactivate': async () => 'ok' }, () =>
            useTenantActionFlow(manifest),
        );
        // Suspend is blocked via capability, Ghost is blocked via missing handler.
        assert.deepEqual(
            flow.availableActions.value.map((d) => d.id),
            ['r'],
        );
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
// @requirement SC-LANG-008 — A refusal is identified by a stable code; only its wording may change
describe('useTenantActionFlow — a handler that failed', () => {
    const { errors, shell } = SA_MESSAGES.de;
    const answered = (status, data) => ({ response: { status, data } });
    /** Runs an action whose handler fails with `failure`; what was said, and what was thrown. */
    async function runInto(failure, requiresMfa = false) {
        const said = [];
        const manifest = ref(makeManifest([{ id: 'x', label: 'X', actionKey: 'k', requiresMfa }]));
        const notify = (kind, message) => said.push([kind, message]);
        const mfa = () => Promise.resolve('123456');
        const flow = withAppContext(
            { k: () => Promise.reject(failure) },
            () => useTenantActionFlow(manifest, { notify, mfa }),
            'de',
        );
        const thrown = await flow
            .actionsForRow(ROW)[0]
            .invoke(ROW)
            .then(
                () => assert.fail('the action went through'),
                (err) => err,
            );
        return { said, thrown };
    }

    for (const [what, failure, sentence] of [
        [
            'a code of the platform with its values, whatever the server wrote beside it',
            answered(422, {
                code: 'MAINTENANCE_MESSAGE_TOO_LONG',
                message: 'The message may be at most 500 characters long.',
                params: { max: 500 },
            }),
            errors.codes.MAINTENANCE_MESSAGE_TOO_LONG.replace('{max}', '500'),
        ],
        [
            'a code of the application in the sentence that came with it',
            answered(422, { code: 'OWN_RULE', message: 'Nicht am Sonntag.' }),
            'Nicht am Sonntag.',
        ],
        [
            'a code without a sentence by its status, never as the bare code',
            answered(403, { code: 'OWN_RULE' }),
            errors.forbidden,
        ],
        ['an answer without a code by its status', answered(500, {}), errors.server],
        [
            'a request nothing answered as one',
            Object.assign(new Error('Network Error'), { isAxiosError: true, request: {} }),
            errors.network,
        ],
        [
            'an error the application worded in its own words',
            new Error('Noch 3 offene Rechnungen.'),
            'Noch 3 offene Rechnungen.',
        ],
    ]) {
        test(`says ${what}, and hands the error on`, async () => {
            const { said, thrown } = await runInto(failure);
            assert.deepEqual(said, [['negative', sentence]]);
            assert.equal(thrown, failure);
        });
    }

    // The framework's own answer of a guard, with no code of the platform in it.
    const BARE = { statusCode: 401, message: 'Unauthorized' };
    for (const [what, failure, sentence] of [
        [
            'the refused code where the server names it',
            answered(401, { code: 'MFA_FAILED', message: 'The code is not valid.' }),
            errors.codes.MFA_FAILED,
        ],
        [
            'that the code or the session was refused where it does not',
            answered(401, {}),
            shell.mfa.codeOrSession,
        ],
        ['the same where it says only Unauthorized', answered(401, BARE), shell.mfa.codeOrSession],
        [
            'the same for a code nobody worded',
            answered(401, { code: 'OWN_GUARD' }),
            shell.mfa.codeOrSession,
        ],
        [
            'that nobody is signed in where the server names that',
            answered(401, { code: 'NOT_AUTHENTICATED', message: 'Not authenticated.' }),
            errors.codes.NOT_AUTHENTICATED,
        ],
        ['another refusal as without a second factor', answered(403, {}), errors.forbidden],
    ]) {
        test(`behind the second factor, says ${what}`, async () => {
            const { said, thrown } = await runInto(failure, true);
            assert.deepEqual(said, [['negative', sentence]]);
            assert.equal(thrown, failure);
        });
    }

    test('without a second factor, a 401 that names nothing is the session', async () => {
        const { said } = await runInto(answered(401, {}));
        assert.deepEqual(said, [['negative', errors.unauthorized]]);
    });
});

describe('useTenantActionFlow — provider drift', () => {
    test('throws when an action requires MFA but no mfa provider is set', async () => {
        const manifest = ref(
            makeManifest([
                {
                    id: 'x',
                    label: 'X',
                    actionKey: 'k',
                    requiresMfa: true,
                    confirmType: 'none',
                },
            ]),
        );
        const flow = withAppContext({ k: async () => 'ok' }, () => useTenantActionFlow(manifest));
        await assert.rejects(
            () => flow.actionsForRow(ROW)[0].invoke(ROW),
            /requires MFA, but no .mfa. provider/,
        );
    });

    test('throws when an action requires confirm but no confirm provider is set', async () => {
        const manifest = ref(
            makeManifest([
                {
                    id: 'x',
                    label: 'X',
                    actionKey: 'k',
                    requiresMfa: false,
                    confirmType: 'simple',
                },
            ]),
        );
        const flow = withAppContext({ k: async () => 'ok' }, () => useTenantActionFlow(manifest));
        await assert.rejects(
            () => flow.actionsForRow(ROW)[0].invoke(ROW),
            /requires confirmType="simple", but no .confirm. provider/,
        );
    });

    test('orphanedDefs lists manifest actions without a handler', () => {
        const manifest = ref(
            makeManifest([
                { id: 'x', label: 'X', actionKey: 'k1' },
                { id: 'y', label: 'Y', actionKey: 'k2' },
            ]),
        );
        const flow = withAppContext({ k1: async () => 'ok' }, () => useTenantActionFlow(manifest));
        assert.deepEqual(flow.orphanedDefs.value, ['k2']);
    });
});
