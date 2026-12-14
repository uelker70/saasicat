// A command line with the platform's `tenants` commands and nothing else, as an
// application puts one together: `CommandFactory` over a module with the
// commands, their flows and `CliContextModule`, and an entry point that ends
// with the exit code a refusal carries. The operator's second factor is the
// platform's own over the secret in `PROGRAM_SECRET`.
//
// `PROGRAM_STATE` picks the tenant it runs over, kept in memory: `ended` before
// its deletion day, or `halted`. As it ends, the last line on stderr says what
// was written, so that a test can tell a refusal that wrote nothing.

import { AsyncLocalStorage } from 'node:async_hooks';
import { Module } from '@nestjs/common';
import {
    AdminModule,
    PLAN_CATALOG_SETTINGS_TOKEN,
    TenantDeletionResumeService,
    TenantOperatorDeletionService,
    storeSecretsInPlainText,
} from '@saasicat/nest';
import { AdminResourcesService } from '@saasicat/nest/platform';
import { CommandFactory } from 'nest-commander';

import {
    CliContextModule,
    CliError,
    TenantDeleteNowCliFlow,
    TenantResumeDeletionCliFlow,
    TenantsCommands,
    TenantsDeleteNowCommand,
    TenantsResumeDeletionCommand,
} from '../../dist/index.js';
import { RESUMED_AT, aHaltedDeletion } from '../../../nest/tests/helpers/halted-deletion.js';
import {
    TENANT,
    WEEKS_BEFORE,
    anInstallation,
} from '../../../nest/tests/helpers/operator-deletion.js';
import { DAY, ZONE } from '../../../nest/tests/helpers/tenant-deletion.js';

const INTERNAL_ERROR_EXIT_CODE = 99;
const OPERATOR_ID = 'user-ops';
const USERS = [
    { id: OPERATOR_ID, email: 'ops@example.com', platformRole: 'SUPER_ADMIN', isActive: true },
    { id: 'user-new', email: 'new@example.com', platformRole: 'SUPER_ADMIN', isActive: true },
    { id: 'user-support', email: 'support@example.com', platformRole: 'SUPPORT', isActive: true },
];
const secrets = new Map([[OPERATOR_ID, process.env.PROGRAM_SECRET]]);

const ended = await anInstallation();
const halted = await aHaltedDeletion();
// The run halts it at the moment it runs, which the preview shows: the same one
// in every process, so that a preview of one is confirmed in the next.
halted.records.deletions[0].lastFailure.at = DAY;
const world = process.env.PROGRAM_STATE === 'halted' ? halted : ended;

/** Row-level security as an application has it: whoever asks outside the bypass is refused. */
const frame = new AsyncLocalStorage();
function acrossTenants() {
    if (frame.getStore() !== 'lifted') throw new Error('asked outside the bypass');
}

// The application's tenants, and the platform's services at a moment of the
// fixture rather than at the test's.
const tenants = {
    async getTenantDetail() {
        acrossTenants();
        return { ...TENANT, contactName: 'Anna Weber' };
    },
};
const deletions = {
    async preview(tenant) {
        acrossTenants();
        return ended.operator.preview(tenant, WEEKS_BEFORE);
    },
    async confirm(tenant, confirmation, actor) {
        acrossTenants();
        return ended.operator.confirm(tenant, confirmation, actor, WEEKS_BEFORE);
    },
};
const resumptions = {
    async preview(tenantId) {
        acrossTenants();
        return halted.operator.preview(tenantId);
    },
    async resume(tenantId, confirmation, actor) {
        acrossTenants();
        return halted.operator.resume(tenantId, confirmation, actor, RESUMED_AT);
    },
};

class Program {}
Reflect.decorate(
    [
        Module({
            imports: [
                AdminModule.forRoot({
                    global: true,
                    mfaPort: {
                        getSecret: async (userId) => secrets.get(userId) ?? null,
                        setSecret: async () => {},
                        isEnabled: async (userId) => secrets.has(userId),
                    },
                    secretSealer: storeSecretsInPlainText(),
                    auditPort: { write: async (entry) => void world.audit.entries.push(entry) },
                    rlsBypassPort: { runWithBypass: (work) => frame.run('lifted', work) },
                }),
                CliContextModule.forRoot({
                    config: {
                        adminEmailEnvVar: 'PROGRAM_ADMIN_EMAIL',
                        mfaSkipEnvVar: 'PROGRAM_SKIP_MFA',
                        isProductionEnvironment: () => process.env.PROGRAM_PRODUCTION === '1',
                    },
                    userPort: {
                        findByEmail: async (email) =>
                            USERS.find((user) => user.email === email) ?? null,
                    },
                }),
            ],
            providers: [
                { provide: TenantOperatorDeletionService, useValue: deletions },
                { provide: TenantDeletionResumeService, useValue: resumptions },
                { provide: AdminResourcesService, useValue: tenants },
                { provide: PLAN_CATALOG_SETTINGS_TOKEN, useValue: ZONE },
                TenantDeleteNowCliFlow,
                TenantResumeDeletionCliFlow,
                TenantsCommands,
                TenantsDeleteNowCommand,
                TenantsResumeDeletionCommand,
            ],
        }),
    ],
    Program,
);

process.on('exit', () => {
    const written = {
        begun: ended.records.deletions.length,
        resumed: halted.records.deletions[0].resumptions.length,
        audited: world.audit.entries.map(({ action, actor }) => [action, actor]),
    };
    process.stderr.write(`${JSON.stringify(written)}\n`);
});

await CommandFactory.run(Program, {
    logger: ['error', 'warn'],
    serviceErrorHandler: (error) => {
        process.stderr.write(`✖ ${error.message}\n`);
        process.exit(error instanceof CliError ? error.exitCode : INTERNAL_ERROR_EXIT_CODE);
    },
});
