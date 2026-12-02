import type { TenantDeletionPlatformFailureCode } from '@saasicat/core';

/** The longest code a failure keeps. */
const FAILURE_CODE_MAX_LENGTH = 64;

/** Whether `character` may stand in a failure's code. */
function isCodeCharacter(character: string): boolean {
    return /^[A-Za-z0-9_.-]$/.test(character);
}

/**
 * The code a failure is kept under: the error's own `code`, or its name,
 * stripped to letters, digits, `_`, `.` and `-` and cut to
 * `FAILURE_CODE_MAX_LENGTH`. Never the message, which may name anybody.
 */
export function failureCodeOf(error: unknown): string {
    const candidates = [
        typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined,
        error instanceof Error ? error.name : undefined,
    ];
    for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const code = [...candidate]
            .filter(isCodeCharacter)
            .join('')
            .slice(0, FAILURE_CODE_MAX_LENGTH);
        if (code !== '') return code;
    }
    return 'unknown' satisfies TenantDeletionPlatformFailureCode;
}
