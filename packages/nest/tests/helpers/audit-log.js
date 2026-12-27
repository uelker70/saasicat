// An audit log in memory, for the runs that record a failure once and must
// record it still where the first write to the log failed. A write takes a
// turn of the event loop, as one to a database does, so that two runs at the
// same moment overlap in it.

/** Records each entry in `audited`, after failing the first `failures` writes. */
export function auditLogFailing(audited, failures = 0) {
    let left = failures;
    return {
        log: async (entry) => {
            await new Promise((resolve) => setImmediate(resolve));
            if (left > 0) {
                left -= 1;
                throw new Error('the audit log is unreachable');
            }
            audited.push(entry);
        },
    };
}

/**
 * An audit log that is read back as a store reads it (`AuditQueryPort`): what a
 * run writes through `log` is there with the moment `clock` says, and `asked`
 * holds the filter of each question.
 */
export function auditLogReadBack(clock = () => new Date()) {
    const entries = [];
    const asked = [];
    const enter = ({ tenantId = null, action, changes = null }, at = clock()) =>
        entries.push({
            id: `entry-${entries.length + 1}`,
            tenantId,
            action,
            changes,
            createdAt: at.toISOString(),
        });
    return {
        entries,
        asked,
        enter,
        log: async (entry) => void enter(entry),
        async list(filter) {
            asked.push(filter);
            return entries
                .filter(
                    (entry) =>
                        (!filter.tenantId || entry.tenantId === filter.tenantId) &&
                        (!filter.action || entry.action === filter.action) &&
                        (!filter.from || entry.createdAt >= filter.from),
                )
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                .slice(0, filter.pageSize ?? 50);
        },
    };
}
