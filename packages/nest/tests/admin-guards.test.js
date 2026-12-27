import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_MESSAGES_EN } from '@saasicat/core';

import {
    AdminAuditService,
    MfaGuard,
    MfaService,
    REQUIRE_MFA_KEY,
    RequireMfa,
    SuperAdminGuard,
    storeSecretsInPlainText,
} from '../dist/admin/index.js';

function buildContext({ user, headers = {} }) {
    return {
        switchToHttp: () => ({
            getRequest: () => ({ user, headers }),
        }),
        getHandler: () => ({}),
        getClass: () => ({}),
    };
}

// @requirement SC-ADM-001 — Only a platform administrator reaches the administration surface
// @requirement SC-ADM-014 — An administrator identity may live in the platform's tables or the application's
describe('SuperAdminGuard', () => {
    const guard = new SuperAdminGuard();

    test('accepts SUPER_ADMIN', () => {
        assert.equal(guard.canActivate(buildContext({ user: { role: 'SUPER_ADMIN' } })), true);
    });

    test('rejects TENANT_ADMIN', () => {
        assert.throws(
            () => guard.canActivate(buildContext({ user: { role: 'TENANT_ADMIN' } })),
            /Only administrators of the platform may do this/,
        );
    });

    test('rejects a missing user', () => {
        assert.throws(() => guard.canActivate(buildContext({})), /Not authenticated/);
    });
});

// @requirement SC-ADM-004 — A one-time code is accepted across a small clock difference
// @requirement SC-ADM-018 — A one-time code that was just accepted can currently be accepted again
describe('MfaService — TOTP setup + verify', () => {
    function buildPort() {
        const store = new Map();
        return {
            store,
            port: {
                async getSecret(userId) {
                    return store.get(userId) ?? null;
                },
                async setSecret(userId, secret) {
                    if (secret === null) store.delete(userId);
                    else store.set(userId, secret);
                },
                async isEnabled(userId) {
                    return store.has(userId);
                },
            },
        };
    }

    test('setup() generates secret + otpauth URI and persists via port', async () => {
        const { port, store } = buildPort();
        const svc = new MfaService(port, storeSecretsInPlainText());
        const result = await svc.setup('u1', 'taci@example.com', 'DemoApp');
        assert.ok(result.secret);
        assert.match(result.otpauthUri, /^otpauth:\/\/totp\//);
        assert.equal(store.get('u1'), result.secret);
    });

    test('verify() rejects when no secret exists', async () => {
        const { port } = buildPort();
        const svc = new MfaService(port, storeSecretsInPlainText());
        assert.equal(await svc.verify({ userId: 'u1', code: '123456' }), false);
    });

    test('verify() rejects an invalid code', async () => {
        const { port } = buildPort();
        const svc = new MfaService(port, storeSecretsInPlainText());
        await svc.setup('u1', 'taci@example.com', 'DemoApp');
        assert.equal(await svc.verify({ userId: 'u1', code: '000000' }), false);
    });

    test('disable() deletes the secret', async () => {
        const { port, store } = buildPort();
        const svc = new MfaService(port, storeSecretsInPlainText());
        await svc.setup('u1', 'taci@example.com', 'DemoApp');
        await svc.disable('u1');
        assert.equal(store.has('u1'), false);
    });

    test('isEnabled() reflects port state', async () => {
        const { port } = buildPort();
        const svc = new MfaService(port, storeSecretsInPlainText());
        assert.equal(await svc.isEnabled('u1'), false);
        await svc.setup('u1', 'a', 'X');
        assert.equal(await svc.isEnabled('u1'), true);
    });
});

// @requirement SC-ADM-005 — Actions with lasting consequences need the second factor and an explicit confirmation
describe('MfaGuard — RequireMfa decorator + header check', () => {
    function buildReflector(required) {
        return { getAllAndOverride: () => required };
    }
    function buildMfaService(opts) {
        return {
            isEnabled: async () => opts.enabled ?? false,
            verify: async () => opts.verifyResult ?? false,
        };
    }

    test('SetMetadata decorator sets REQUIRE_MFA_KEY', () => {
        // Smoke: RequireMfa() returns a SetMetadata function
        const dec = RequireMfa();
        assert.equal(typeof dec, 'function');
        assert.ok(REQUIRE_MFA_KEY); // exported
    });

    test('passes through when endpoint is not MFA-required', async () => {
        const guard = new MfaGuard(buildReflector(false), buildMfaService({}));
        assert.equal(await guard.canActivate(buildContext({})), true);
    });

    function expectReason(promise, reason) {
        return assert.rejects(promise, (err) => {
            const r = err?.response?.reason ?? err?.getResponse?.()?.reason;
            return r === reason;
        });
    }

    test('NOT_AUTHENTICATED on missing user', async () => {
        const guard = new MfaGuard(buildReflector(true), buildMfaService({}));
        await expectReason(guard.canActivate(buildContext({})), 'NOT_AUTHENTICATED');
    });

    // @requirement SC-ADM-003 — The administration requires a second factor
    test('MFA_NOT_SET_UP when port enabled=false', async () => {
        const guard = new MfaGuard(buildReflector(true), buildMfaService({ enabled: false }));
        await expectReason(
            guard.canActivate(buildContext({ user: { id: 'u1' } })),
            'MFA_NOT_SET_UP',
        );
    });

    // @requirement SC-ADM-003 — The administration requires a second factor
    test('MFA_REQUIRED when no X-Mfa-Code header', async () => {
        const guard = new MfaGuard(buildReflector(true), buildMfaService({ enabled: true }));
        await expectReason(guard.canActivate(buildContext({ user: { id: 'u1' } })), 'MFA_REQUIRED');
    });

    test('MFA_FAILED on invalid code', async () => {
        const guard = new MfaGuard(
            buildReflector(true),
            buildMfaService({ enabled: true, verifyResult: false }),
        );
        await expectReason(
            guard.canActivate(
                buildContext({
                    user: { id: 'u1' },
                    headers: { 'x-mfa-code': '000000' },
                }),
            ),
            'MFA_FAILED',
        );
    });

    test('a refusal keeps its status and its reason, and says what the interface says', async () => {
        for (const [code, opts, headers] of [
            ['MFA_NOT_SET_UP', { enabled: false }, {}],
            ['MFA_FAILED', { enabled: true, verifyResult: false }, { 'x-mfa-code': '000000' }],
        ]) {
            const guard = new MfaGuard(buildReflector(true), buildMfaService(opts));
            await assert.rejects(
                guard.canActivate(buildContext({ user: { id: 'u1' }, headers })),
                (error) => {
                    assert.equal(error.getStatus(), 401);
                    assert.deepEqual(error.getResponse(), {
                        code,
                        reason: code,
                        message: ERROR_MESSAGES_EN[code],
                    });
                    return true;
                },
            );
        }
    });

    test('a request without a code names the header it goes in', async () => {
        const guard = new MfaGuard(buildReflector(true), buildMfaService({ enabled: true }));
        await assert.rejects(
            guard.canActivate(buildContext({ user: { id: 'u1' } })),
            /X-Mfa-Code header/,
        );
    });

    test('accepts a valid code', async () => {
        const guard = new MfaGuard(
            buildReflector(true),
            buildMfaService({ enabled: true, verifyResult: true }),
        );
        const result = await guard.canActivate(
            buildContext({
                user: { id: 'u1' },
                headers: { 'x-mfa-code': '482159' },
            }),
        );
        assert.equal(result, true);
    });

    // @requirement SC-ADM-012 — Test-only bypasses are ignored in production
    test('bypass with SAAS_PLATFORM_SKIP_MFA=1 in non-prod', async () => {
        const oldSkip = process.env.SAAS_PLATFORM_SKIP_MFA;
        const oldEnv = process.env.NODE_ENV;
        process.env.SAAS_PLATFORM_SKIP_MFA = '1';
        process.env.NODE_ENV = 'development';
        try {
            const guard = new MfaGuard(buildReflector(true), buildMfaService({ enabled: false }));
            assert.equal(await guard.canActivate(buildContext({})), true);
        } finally {
            process.env.SAAS_PLATFORM_SKIP_MFA = oldSkip;
            process.env.NODE_ENV = oldEnv;
        }
    });

    // @requirement SC-ADM-012 — Test-only bypasses are ignored in production
    test('no bypass in production', async () => {
        const oldSkip = process.env.SAAS_PLATFORM_SKIP_MFA;
        const oldEnv = process.env.NODE_ENV;
        process.env.SAAS_PLATFORM_SKIP_MFA = '1';
        process.env.NODE_ENV = 'production';
        try {
            const guard = new MfaGuard(buildReflector(true), buildMfaService({ enabled: false }));
            await expectReason(
                guard.canActivate(buildContext({ user: { id: 'u1' } })),
                'MFA_NOT_SET_UP',
            );
        } finally {
            process.env.SAAS_PLATFORM_SKIP_MFA = oldSkip;
            process.env.NODE_ENV = oldEnv;
        }
    });
});

// @requirement SC-AUD-001 — Every administrative action records who did it, from where, and when
describe('AdminAuditService', () => {
    function buildPort() {
        const calls = [];
        return {
            calls,
            port: {
                async write(input) {
                    calls.push(input);
                },
            },
        };
    }

    test('actorTag formats source:email:context', () => {
        const { port } = buildPort();
        const svc = new AdminAuditService(port);
        assert.equal(
            svc.actorTag({
                userId: 'u1',
                email: 'taci@example.com',
                source: 'cli',
                context: 'laptop',
            }),
            'cli:taci@example.com:laptop',
        );
    });

    test('log() writes through and appends the actor tag to changes', async () => {
        const { port, calls } = buildPort();
        const svc = new AdminAuditService(port);
        await svc.log({
            actor: {
                userId: 'u1',
                email: 'a@b.de',
                source: 'web',
                context: 'sess-1',
            },
            entity: 'PromoCode',
            entityId: 'pc-1',
            action: 'PROMO_CODE_CREATED',
            changes: { code: 'BLACK25' },
        });
        assert.equal(calls.length, 1);
        assert.equal(calls[0].entity, 'PromoCode');
        assert.equal(calls[0].entityId, 'pc-1');
        assert.equal(calls[0].action, 'PROMO_CODE_CREATED');
        assert.equal(calls[0].changes.code, 'BLACK25');
        assert.equal(calls[0].changes.actor, 'web:a@b.de:sess-1');
    });

    test('fromWebRequest builds AdminActor with source=web', () => {
        const { port } = buildPort();
        const svc = new AdminAuditService(port);
        const a = svc.fromWebRequest({ id: 'u1', email: 'a@b.de' }, 'sess-1');
        assert.equal(a.source, 'web');
        assert.equal(a.email, 'a@b.de');
        assert.equal(a.context, 'sess-1');
    });

    test('fromWebRequest falls back to "unknown" when there is no session', () => {
        const { port } = buildPort();
        const svc = new AdminAuditService(port);
        const a = svc.fromWebRequest({ id: 'u1', email: 'a@b.de' });
        assert.equal(a.context, 'unknown');
    });

    test('fromCli builds AdminActor with source=cli + hostname', () => {
        const { port } = buildPort();
        const svc = new AdminAuditService(port);
        const a = svc.fromCli({ id: 'u1', email: 'a@b.de' });
        assert.equal(a.source, 'cli');
        assert.ok(a.context.length > 0);
    });
});
