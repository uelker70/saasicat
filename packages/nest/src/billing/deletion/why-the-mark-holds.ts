import type { TenantDeletionMarkHalt } from '@saasicat/core';

/** Why the installation's mark holds every deletion, and the line that lets them go on. */
export function whyTheMarkHolds(halt: TenantDeletionMarkHalt): string {
    if (halt.reason === 'installation-unmarked') {
        return (
            "the database is not marked as this installation's own (SC-PRIV-021). Once it is " +
            `the one to delete in, mark it with \`<app> installation mark ${halt.expected}\`.`
        );
    }
    return (
        `the database is marked as installation ${halt.marked}, and this process runs as ` +
        `${halt.expected} (SC-PRIV-021). Where it is ${halt.expected}'s database, as after ` +
        `restoring a backup, mark it with \`<app> installation mark ${halt.expected} --replace\`.`
    );
}
