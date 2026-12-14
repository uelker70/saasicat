import { Inject, Injectable } from '@nestjs/common';
import { Command, CommandRunner, Option, SubCommand } from 'nest-commander';
import { OPERATOR_DELETION_CATEGORIES } from '@saasicat/core';

import { refusedPreview } from './cli-refusals.js';
import { OperatorCommand } from './operator-command.js';
import {
    TenantDeleteNowCliFlow,
    type TenantDeleteNowOptions,
} from './tenant-delete-now-cli-flow.js';
import {
    TenantResumeDeletionCliFlow,
    type TenantResumeDeletionOptions,
} from './tenant-resume-deletion-cli-flow.js';

// Shared `<app> tenants …` commands. Binds `TenantDeleteNowCliFlow` and
// `TenantResumeDeletionCliFlow` to the nest-commander CLI; register these
// classes in the providers of the CLI module of an application that keeps the
// ends of subscriptions (`tenantBilling.subscriptionEnds`) and shows tenants
// (`adminResources`), beside both flows.

/**
 * What both commands share: the preview they name, and the two ways they print.
 * Looking prints the preview and, where it says that the act would be refused,
 * ends with the exit code the act would end with.
 */
abstract class DeletionCommand<
    T extends { as?: string; yes?: boolean; output?: string },
> extends OperatorCommand<T> {
    protected print(flags: T, answer: object, asText: () => string): void {
        process.stdout.write(
            (flags.output === 'json' ? JSON.stringify(answer, null, 2) : asText()) + '\n',
        );
    }

    @Option({
        flags: '--preview <digest>',
        description: 'the preview you looked at, by the digest it shows; needed with --apply',
    })
    parsePreview(value: string): string {
        return value;
    }
    @Option({ flags: '-o, --output <format>', description: 'table (default) or json' })
    parseOutput(value: string): string {
        return value;
    }
}

interface DeleteNowFlags extends TenantDeleteNowOptions {
    output?: string;
}

@Injectable()
@SubCommand({
    name: 'delete-now',
    arguments: '<slug>',
    description:
        'Delete a tenant before its deletion day, or one the platform holds past it; shows first, deletes with --apply',
})
export class TenantsDeleteNowCommand extends DeletionCommand<DeleteNowFlags> {
    constructor(@Inject(TenantDeleteNowCliFlow) private readonly flow: TenantDeleteNowCliFlow) {
        super();
    }

    async run(args: string[], flags: DeleteNowFlags): Promise<void> {
        const slug = args[0] ?? '';
        if (flags.apply) {
            const begun = await this.flow.apply(slug, flags);
            this.print(flags, begun, () => this.flow.formatBegun(slug, begun));
            return;
        }
        const preview = await this.flow.preview(slug, flags);
        this.print(flags, preview, () => this.flow.formatPreview(preview, flags));
        if (preview.refusal !== null) throw refusedPreview(preview.refusal);
    }

    @Option({
        flags: '--apply',
        description: 'delete it, with the second factor; without it nothing is written',
    })
    parseApply(): boolean {
        return true;
    }
    @Option({ flags: '--name <name>', description: "the tenant's name, typed as it stands" })
    parseName(value: string): string {
        return value;
    }
    @Option({
        flags: '--category <kind>',
        description: `the kind of reason: ${OPERATOR_DELETION_CATEGORIES.join(', ')}; due only from the deletion day on`,
    })
    parseCategory(value: string): string {
        return value;
    }
    @Option({
        flags: '--reason <text>',
        description: 'why it is deleted, naming nobody; kept with the record of the deletion',
    })
    parseReason(value: string): string {
        return value;
    }
}

interface ResumeDeletionFlags extends TenantResumeDeletionOptions {
    output?: string;
}

@Injectable()
@SubCommand({
    name: 'resume-deletion',
    arguments: '<tenant-id>',
    description:
        "Resume a deletion halted because part of the subscriber's commercial record was lost; shows first, resumes with --apply",
})
export class TenantsResumeDeletionCommand extends DeletionCommand<ResumeDeletionFlags> {
    constructor(
        @Inject(TenantResumeDeletionCliFlow) private readonly flow: TenantResumeDeletionCliFlow,
    ) {
        super();
    }

    async run(args: string[], flags: ResumeDeletionFlags): Promise<void> {
        const tenantId = args[0] ?? '';
        if (flags.apply) {
            const resumed = await this.flow.apply(tenantId, flags);
            this.print(flags, resumed, () => this.flow.formatResumed(resumed));
            return;
        }
        const preview = await this.flow.preview(tenantId, flags);
        this.print(flags, preview, () => this.flow.formatPreview(preview, flags));
        if (preview.refusal !== null) throw refusedPreview(preview.refusal);
    }

    @Option({
        flags: '--apply',
        description: 'resume it, with the second factor; without it nothing is written',
    })
    parseApply(): boolean {
        return true;
    }
    @Option({
        flags: '--accept-loss',
        description: 'accept that what the preview shows as missing stays missing; takes --reason',
    })
    parseAcceptLoss(): boolean {
        return true;
    }
    @Option({
        flags: '--reason <text>',
        description:
            'why the loss is accepted, naming nobody; kept with the record of the deletion',
    })
    parseReason(value: string): string {
        return value;
    }
}

@Injectable()
@Command({
    name: 'tenants',
    description: 'The deletion of a tenant: delete-now, resume-deletion',
    subCommands: [TenantsDeleteNowCommand, TenantsResumeDeletionCommand],
})
export class TenantsCommands extends CommandRunner {
    async run(): Promise<void> {
        process.stderr.write('Specify a sub-command: delete-now, resume-deletion.\n');
        process.exit(2);
    }
}
