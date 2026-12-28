import { Module } from '@nestjs/common';
import {
    CliContextModule,
    DoctorCommands,
    InstallationCliFlow,
    InstallationCommands,
    InstallationMarkCommand,
    InstallationStatusCommand,
    SubscriberJoinCliFlow,
    SubscribersCommands,
    SubscribersJoinCommand,
    TenantDeleteNowCliFlow,
    TenantResumeDeletionCliFlow,
    TenantsCommands,
    TenantsDeleteNowCommand,
    TenantsResumeDeletionCommand,
} from '@saasicat/cli';
import { SaaSiCatModule } from '@saasicat/nest/platform';

import { NotesModule } from '../notes/notes.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { NotesAdminModule } from '../saas/notesapp-admin.module';
import { NOTES_SAASICAT_CONFIG } from '../saasicat.config';
import { NotesOperators } from './notes-operators';

/**
 * The notes app's command line: what an operator needs to let a tenant's data
 * be deleted (`installation status`, `installation mark <identifier>`), to
 * delete a tenant with their own hand or resume a deletion that halted
 * (`tenants delete-now <slug>`, `tenants resume-deletion <tenant-id>`), to join
 * a returning customer's subscriber into the one it had (`subscribers join`),
 * and `doctor`, which says whether the database is marked among its other
 * checks.
 * `docs/guides/extend-your-cli.md` lists every command the platform ships; an
 * application registers the ones its options switch on.
 *
 * It starts the platform from the application's own options. The doctor
 * compares the features of every contract in force with those the loaded
 * modules declare, and would take a feature of a module left out for one the
 * application no longer has; the admin module adds the manifest contribution
 * the doctor reads. So the CLI imports both. It does not import
 * `ScheduleModule`: the platform's runs belong to the application, not to a
 * command waiting for a second factor.
 */
@Module({
    imports: [
        PrismaModule,
        SaaSiCatModule.forRoot(NOTES_SAASICAT_CONFIG),
        NotesModule,
        NotesAdminModule,
        CliContextModule.forRoot({
            config: {
                adminEmailEnvVar: 'NOTESAPP_ADMIN_EMAIL',
                mfaSkipEnvVar: 'NOTESAPP_SKIP_MFA',
                mfaIssuer: 'NotesApp',
                isProductionEnvironment: () => process.env.NOTESAPP_ENV === 'production',
            },
            userPort: {
                useFactory: (prisma: PrismaService) => new NotesOperators(prisma),
                inject: [PrismaService],
            },
            // The platform's checks, the installation's mark among them.
            defaultDoctorChecks: true,
        }),
    ],
    providers: [
        DoctorCommands,
        // Where tenant billing keeps the ends of subscriptions (`subscriptionEnds`).
        InstallationCliFlow,
        InstallationCommands,
        InstallationStatusCommand,
        InstallationMarkCommand,
        // Only with the ends of subscriptions and the administration's tenants (`adminResources`).
        TenantDeleteNowCliFlow,
        TenantResumeDeletionCliFlow,
        TenantsCommands,
        TenantsDeleteNowCommand,
        TenantsResumeDeletionCommand,
        // Only where the persistence keeps joins (`subscriberJoins`).
        SubscriberJoinCliFlow,
        SubscribersCommands,
        SubscribersJoinCommand,
    ],
})
export class CliModule {}
