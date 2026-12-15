import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import {
    COMMERCIAL_RECORD_FIELDS,
    OPERATOR_DELETION_CATEGORIES,
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    PLATFORM_DELETION_HOLDS,
    TENANT_DELETION_ERROR_CODES,
    TENANT_DELETION_HALTS,
} from '../packages/core/dist/index.js';

// A page written from the schema says why a deletion does not go on by the
// reason's name. One the platform answers and the schema does not name falls
// through every page built from it, so the names are read off the platform's
// own lists.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = parse(readFileSync(join(ROOT, 'packages/spec/admin-api.openapi.yaml'), 'utf8'));
const SCHEMAS = SPEC.components.schemas;

/**
 * Said in the server log alone: an identifier that names no single tenant
 * belongs to no tenant's page and to no subscriber's record.
 */
const ON_NO_PAGE = ['tenant-id-invalid'];

/**
 * Answered by the resumption of a halted deletion alone, which has no route: the
 * tenant's page may be gone by then, so it is resumed on the command line.
 */
const ON_NO_ROUTE = [
    'TENANT_DELETION_NOT_FOUND',
    'TENANT_DELETION_CLOSED',
    'TENANT_DELETION_NOT_HALTED',
    'TENANT_DELETION_RECORD_STILL_SHORT',
    'TENANT_DELETION_NO_LOSS_TO_ACCEPT',
    'TENANT_DELETION_LOSS_REASON_REQUIRED',
];

/** The reasons `schema`, one shape per group of them, names. */
const reasonsOf = (schema) =>
    schema.oneOf.flatMap((shape) =>
        shape.$ref
            ? reasonsOf(SCHEMAS[shape.$ref.split('/').at(-1)])
            : shape.properties.reason.enum,
    );

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
// @requirement SC-COMP-008 — An implementation offers only what it can actually answer
describe('the admin API schema for a deletion', () => {
    test('names every reason a deletion does not go on that a page is told, and no other', () => {
        assert.deepEqual(
            reasonsOf(SCHEMAS.AdminTenantDeletionHaltReason).sort(),
            TENANT_DELETION_HALTS.filter((halt) => !ON_NO_PAGE.includes(halt)).sort(),
        );
    });

    test('names the parts of the commercial record a halt can name', () => {
        const lost = SCHEMAS.AdminTenantDeletionHaltReason.oneOf.find(
            (shape) => shape.properties?.lost,
        );
        assert.deepEqual(lost.properties.lost.items.enum, [...COMMERCIAL_RECORD_FIELDS]);
    });

    test('names what the platform holds a deletion for past its day', () => {
        const { by } = SCHEMAS.AdminTenantDeletionHeldPastDay.properties;
        assert.deepEqual(by.items.enum, [...PLATFORM_DELETION_HOLDS]);
    });

    test('names the kinds of reason an operator gives, and how long a reason is', () => {
        assert.deepEqual(SCHEMAS.OperatorDeletionCategory.enum, [...OPERATOR_DELETION_CATEGORIES]);
        const { reason } = SCHEMAS.AdminTenantDeletionConfirmation.properties;
        assert.equal(reason.maxLength, OPERATOR_DELETION_REASON_MAX_LENGTH);
    });

    test('names every code the operator’s own deletion is refused with', () => {
        const { responses } = SPEC.paths['/tenants/{slug}/deletion'].post;
        const named = Object.values(responses).flatMap(({ description }) =>
            description.split(/[^A-Z_]+/),
        );
        assert.deepEqual(
            Object.values(TENANT_DELETION_ERROR_CODES).filter((code) => !named.includes(code)),
            ON_NO_ROUTE,
        );
    });
});
