// 10 default manifest checks for `<app> manifest check`.
//
// Consumers may register additional checks via `MANIFEST_CHECKS_TOKEN`
// (e.g. an app-specific `datev:export` capability requirement). The 10
// defined here are platform-wide — every AdminManifest instance
// MUST pass them so the manifest is schema-conformant and semantically
// consistent.
//
// Spec: packages/spec/schemas/admin-manifest.schema.json

import type { AdminManifest } from '@saasicat/core';
import { adminManifestSchema } from '@saasicat/spec';

export interface ManifestCheckResult {
    severity: 'ok' | 'warning' | 'error';
    message: string;
    /** Optional: affected paths/keys for detailed output. */
    paths?: string[];
}

export interface ManifestCheck {
    readonly id: string;
    readonly label: string;
    run(manifest: AdminManifest): ManifestCheckResult;
}

// Component keys take two spellings: `lowercase-hyphenated` (`clubapp-sport`) and
// `namespace.dot` (`demoapp.datev`).
const COMPONENT_KEY_PATTERN = /^[a-z][a-z0-9]*([.-][a-z0-9]+)+$/;
// Audit actions are `SCREAMING_SNAKE_CASE` (`MEMBER_CREATE`), the form the audit
// log is filtered by.
const ACTION_KEY_PATTERN = /^[A-Z][A-Z0-9_]+$/;

interface ManifestSchema {
    readonly $defs?: { readonly CapabilityKey?: { readonly pattern?: string } };
}

/**
 * The form of a capability's key, which a tenant action's key shares, as the
 * manifest's schema states it. Read from there, so that a key the schema allows
 * is not refused here.
 */
function capabilityKeyPattern(): RegExp {
    // SAFETY: every field is optional, and a schema without the pattern is refused below.
    const schema = adminManifestSchema as ManifestSchema;
    const pattern = schema.$defs?.CapabilityKey?.pattern;
    if (pattern === undefined) {
        throw new Error(
            'admin-manifest.schema.json declares no pattern for CapabilityKey — ' +
                '@saasicat/spec and @saasicat/cli are out of step.',
        );
    }
    // eslint-disable-next-line no-restricted-syntax -- the pattern is a constant of the schema @saasicat/spec ships
    return new RegExp(pattern);
}

const CAPABILITY_KEY_PATTERN = capabilityKeyPattern();
const ROUTE_PREFIX = '/admin';

function ok(message: string): ManifestCheckResult {
    return { severity: 'ok', message };
}
function err(message: string, paths?: string[]): ManifestCheckResult {
    return { severity: 'error', message, paths };
}

function allProjectPages(m: AdminManifest) {
    return m.navigation?.projectPages ?? [];
}
function allKpiCards(m: AdminManifest) {
    return m.dashboard?.kpiCards ?? [];
}
function allTenantActions(m: AdminManifest) {
    return m.tenants?.actions ?? [];
}
function allTenantColumns(m: AdminManifest) {
    return m.tenants?.columns ?? [];
}
function allAuditActions(m: AdminManifest) {
    return m.audit?.actions ?? [];
}
function allCapabilities(m: AdminManifest): string[] {
    return Object.keys(m.capabilities ?? {});
}

export const DEFAULT_MANIFEST_CHECKS: ManifestCheck[] = [
    {
        id: 'manifest.schema-version',
        label: 'schemaVersion is 1',
        run: (m) =>
            m.schemaVersion === 1
                ? ok('schemaVersion=1')
                : err(`Unexpected schemaVersion ${JSON.stringify(m.schemaVersion)}`),
    },
    {
        id: 'manifest.hash-format',
        label: 'manifestHash follows the sha256-<base64url> pattern',
        run: (m) => {
            const hash = m.build?.manifestHash;
            if (!hash) return err('manifestHash is missing');
            return /^sha256-[A-Za-z0-9_-]+$/.test(hash)
                ? ok(hash)
                : err(`manifestHash has the wrong format: ${hash}`);
        },
    },
    {
        id: 'manifest.project-page-component-keys',
        label: 'ProjectPage.componentKey format (lowercase-hyphenated OR namespace.dot)',
        run: (m) => {
            const bad: string[] = [];
            for (const p of allProjectPages(m)) {
                if (!COMPONENT_KEY_PATTERN.test(p.componentKey)) bad.push(p.componentKey);
            }
            return bad.length === 0
                ? ok(`${allProjectPages(m).length} ProjectPage(s) ok`)
                : err(`${bad.length} componentKey(s) violate the pattern`, bad);
        },
    },
    {
        id: 'manifest.tenant-action-keys',
        label: 'TenantAction.actionKey format (domain.action — SPEC §4.2.1)',
        run: (m) => {
            const bad: string[] = [];
            for (const a of allTenantActions(m)) {
                if (!CAPABILITY_KEY_PATTERN.test(a.actionKey)) bad.push(a.actionKey);
            }
            return bad.length === 0
                ? ok('every actionKey follows domain.action')
                : err(`${bad.length} actionKey(s) violate the pattern`, bad);
        },
    },
    {
        id: 'manifest.audit-action-keys',
        label: 'AuditAction.key format (SCREAMING_SNAKE_CASE)',
        run: (m) => {
            const bad: string[] = [];
            for (const a of allAuditActions(m)) {
                if (!ACTION_KEY_PATTERN.test(a.key)) bad.push(a.key);
            }
            return bad.length === 0
                ? ok('every AuditAction.key is SCREAMING_SNAKE_CASE')
                : err(`${bad.length} AuditAction.key(s) violate the pattern`, bad);
        },
    },
    {
        id: 'manifest.capabilities-pattern',
        label: 'Capability pattern <domain>.<action> (SPEC §4.2.1)',
        run: (m) => {
            const bad = allCapabilities(m).filter((c) => !CAPABILITY_KEY_PATTERN.test(c));
            return bad.length === 0
                ? ok(`${allCapabilities(m).length} Capabilities ok`)
                : err(`${bad.length} Capability/-ies violate the pattern`, bad);
        },
    },
    {
        id: 'manifest.required-capabilities-known',
        label: 'requiredCapability references resolve against the capabilities map',
        run: (m) => {
            const known = new Set(allCapabilities(m));
            const bad: string[] = [];
            const visit = (cap?: string | null, ctx?: string) => {
                if (cap && !known.has(cap)) bad.push(`${ctx ?? '?'}: ${cap}`);
            };
            for (const p of allProjectPages(m)) visit(p.requiredCapability, p.id);
            for (const k of allKpiCards(m)) visit(k.requiredCapability, k.id);
            for (const a of allTenantActions(m)) visit(a.requiredCapability, a.id);
            for (const c of allTenantColumns(m)) visit(c.requiredCapability, c.key);
            return bad.length === 0
                ? ok('every requiredCapability ref resolves')
                : err(`${bad.length} unknown capability ref(s)`, bad);
        },
    },
    {
        id: 'manifest.route-prefix',
        label: 'ProjectPage.route starts with /admin',
        run: (m) => {
            const bad: string[] = [];
            for (const p of allProjectPages(m)) {
                if (!p.route.startsWith(ROUTE_PREFIX)) bad.push(p.route);
            }
            return bad.length === 0
                ? ok('every ProjectPage route is under /admin')
                : err(`${bad.length} route(s) without the /admin prefix`, bad);
        },
    },
    {
        id: 'manifest.kpi-slot-priority',
        label: 'KpiCard.slotPriority (if set) is a finite number',
        run: (m) => {
            const bad: string[] = [];
            for (const k of allKpiCards(m)) {
                if (k.slotPriority !== undefined && !Number.isFinite(k.slotPriority)) {
                    bad.push(k.id);
                }
            }
            return bad.length === 0
                ? ok('every slotPriority value is finite')
                : err(`${bad.length} KpiCard(s) with an invalid slotPriority`, bad);
        },
    },
    {
        id: 'manifest.unique-project-page-ids',
        label: 'ProjectPage.id is unique',
        run: (m) => {
            const seen = new Map<string, number>();
            for (const p of allProjectPages(m)) {
                seen.set(p.id, (seen.get(p.id) ?? 0) + 1);
            }
            const dups = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
            return dups.length === 0
                ? ok('every ProjectPage.id is unique')
                : err(`${dups.length} duplicate ProjectPage.id(s)`, dups);
        },
    },
    {
        id: 'manifest.unique-action-keys',
        label: 'actionKeys are unique per namespace (TenantAction / AuditAction)',
        run: (m) => {
            const dups: string[] = [];
            const tenantSeen = new Map<string, number>();
            for (const a of allTenantActions(m)) {
                tenantSeen.set(a.actionKey, (tenantSeen.get(a.actionKey) ?? 0) + 1);
            }
            for (const [k, n] of tenantSeen) {
                if (n > 1) dups.push(`TenantAction:${k}`);
            }
            const auditSeen = new Map<string, number>();
            for (const a of allAuditActions(m)) {
                auditSeen.set(a.key, (auditSeen.get(a.key) ?? 0) + 1);
            }
            for (const [k, n] of auditSeen) {
                if (n > 1) dups.push(`AuditAction:${k}`);
            }
            return dups.length === 0
                ? ok('every actionKey is unique per namespace')
                : err(`${dups.length} duplicate actionKey(s)`, dups);
        },
    },
    {
        id: 'manifest.tenant-columns-batchable',
        label: 'tenant columns carry an endpoint path for batch fetching',
        run: (m) => {
            const bad: string[] = [];
            for (const c of allTenantColumns(m)) {
                if (!c.endpoint || c.endpoint.trim().length === 0) bad.push(c.key);
                else if (c.endpoint.includes('{slug}') || c.endpoint.includes('{tenantId}')) {
                    bad.push(`${c.key} (per-tenant instead of batch)`);
                }
            }
            return bad.length === 0
                ? ok('every tenant column supports batch fetching')
                : err(`${bad.length} TenantColumn(s) violate the batch requirement`, bad);
        },
    },
];
