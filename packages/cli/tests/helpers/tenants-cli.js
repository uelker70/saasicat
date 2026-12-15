// The `tenants` commands over the platform's own services, which decide
// everything about a deletion, on the in-memory ports `@saasicat/nest` tests
// them with: what the commands asked for and in which order, what they handed
// to the services, and whether they did so across tenants.

import { AsyncLocalStorage } from 'node:async_hooks';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';

import {
    TenantDeleteNowCliFlow,
    TenantResumeDeletionCliFlow,
    TenantsDeleteNowCommand,
    TenantsResumeDeletionCommand,
} from '../../dist/index.js';
import { RESUMED_AT } from '../../../nest/tests/helpers/halted-deletion.js';
import { TENANT, WEEKS_BEFORE } from '../../../nest/tests/helpers/operator-deletion.js';
import { ZONE } from '../../../nest/tests/helpers/tenant-deletion.js';
import { recordingContext, refusing } from './operator-cli.js';

/** Who the operator of `recordingContext` is to the services. */
export const ACTOR = {
    userId: 'user-ops',
    email: 'ops@example.com',
    source: 'cli',
    context: 'deploy-host',
};

/** What the commands ask of the operator before anything is written, in order. */
export const CONFIRMED = [
    'identity',
    'super-admin',
    'second factor of user-ops',
    'confirmed with --yes',
];

/** Each step of `CONFIRMED` that can refuse, by the context's method for it. */
export const STEPS = ['ensureSuperAdmin', 'requireMfa', 'ensureProductionConfirmation'];

/**
 * The tenant as the application answers for it: with more than the command
 * asks for, the person who administers it among it.
 */
export const AS_THE_APPLICATION_HAS_IT = {
    ...TENANT,
    contactName: 'Anna Weber',
    email: 'anna@weber.example',
};

/** Whether `text` names the person who administers the tenant. */
export const namesAPerson = (text) => /Anna|anna@/.test(text);

/** A row-level bypass that knows whether a call was made inside it. */
function aFrame() {
    const frame = new AsyncLocalStorage();
    return {
        runWithBypass: (work) => frame.run('lifted', work),
        lifted: () => frame.getStore() === 'lifted',
    };
}

/**
 * The application's tenants and one of the platform's services, noting each
 * call in `asked` beside what was asked of the operator, and in `calls` with
 * what it was given and whether it was made across tenants.
 */
function setUp({ refuse = null, bound = true, knows = [AS_THE_APPLICATION_HAS_IT] }) {
    const ctx = recordingContext();
    if (refuse) ctx[refuse] = refusing(ctx, refuse);
    const frame = aFrame();
    const calls = [];
    const note = (what, given) => {
        ctx.asked.push(what);
        calls.push({ what, given, lifted: frame.lifted() });
    };
    /** `service` with `methods` noted, each asked at the moment `at` names. */
    const passingOn = (service, methods, at) =>
        Object.fromEntries(
            methods.map((method) => [
                method,
                (...given) => {
                    note(method, given);
                    return service[method](...given, at());
                },
            ]),
        );
    const tenants = {
        async getTenantDetail(slug) {
            note('tenant', [slug]);
            const tenant = knows.find((each) => each.slug === slug);
            if (!tenant) {
                throw new NotFoundException({
                    code: 'TENANT_NOT_FOUND',
                    message: 'There is no such tenant.',
                });
            }
            return tenant;
        },
    };
    return { ctx, calls, tenants, passingOn, rlsBypass: bound ? frame : null };
}

/** `tenants delete-now` over `tenant` (`anInstallation`), in the installation's zone, at `at`. */
export function deletingIn(tenant, { at = WEEKS_BEFORE, ...options } = {}) {
    const { ctx, calls, tenants, passingOn, rlsBypass } = setUp(options);
    const clock = { now: at };
    const flow = new TenantDeleteNowCliFlow(
        ctx,
        tenants,
        passingOn(tenant.operator, ['preview', 'confirm'], () => clock.now),
        ZONE,
        rlsBypass,
    );
    return { ctx, calls, clock, flow, command: new TenantsDeleteNowCommand(flow) };
}

/** `tenants resume-deletion` over `world` (`aHaltedDeletion`), at `at`. */
export function resumingIn(world, { at = RESUMED_AT, ...options } = {}) {
    const { ctx, calls, passingOn, rlsBypass } = setUp(options);
    const flow = new TenantResumeDeletionCliFlow(
        ctx,
        passingOn(world.operator, ['preview', 'resume'], () => at),
        rlsBypass,
    );
    return { ctx, calls, flow, command: new TenantsResumeDeletionCommand(flow) };
}

/** Asserts that `text` carries each of `facts`. */
export function assertSays(text, facts) {
    for (const fact of facts) assert.ok(text.includes(fact), `"${fact}" is missing from:\n${text}`);
}

/** The one line of `text` that is the call to run next, or null where there is none. */
export const nextCallIn = (text) =>
    text
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.startsWith('<app> tenants ')) ?? null;
