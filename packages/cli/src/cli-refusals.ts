import { HttpStatus } from '@nestjs/common';
import type { PlatformErrorBody } from '@saasicat/core';

import { CliError } from './cli-context.service.js';

/** Exit codes per `cli-conventions.md` §6. */
const EXIT_USER_ERROR = 1;
const EXIT_CONNECTIVITY = 4;
const EXIT_CONFLICT = 6;

/**
 * The platform's services refuse the way a route does, with a coded HTTP
 * exception. Here it becomes the exit code a script can branch on, with the
 * service's sentence, under `fallbackCode` where the refusal names no code: 6
 * for a conflict, 4 for a `503` with a code, which says that something the
 * platform asked did not answer, and 1 for any other refusal. Any other server
 * error is thrown on.
 *
 * Where a refusal carries the preview that stands now in place of the one the
 * operator confirmed, `describe` words it below the sentence.
 */
export async function refusalsAsCliErrors<T>(
    fallbackCode: string,
    act: () => Promise<T>,
    describe?: (preview: unknown) => string,
): Promise<T> {
    try {
        return await act();
    } catch (error) {
        const status = statusOf(error);
        if (status === null) throw error;
        // SAFETY: `statusOf` found `getStatus` and `getResponse` on it, both functions.
        const response: unknown = (error as { getResponse(): unknown }).getResponse();
        const body = typeof response === 'object' && response !== null ? response : {};
        const code = 'code' in body && typeof body.code === 'string' ? body.code : null;
        const exitCode = exitCodeOf(status, code);
        if (exitCode === null) throw error;
        const sentence =
            'message' in body && typeof body.message === 'string' ? body.message : String(error);
        throw new CliError(
            code ?? fallbackCode,
            describe && 'preview' in body ? `${sentence}\n\n${describe(body.preview)}` : sentence,
            exitCode,
        );
    }
}

/**
 * What a command ends with where its preview already says that the act would be
 * refused, and why: the exit code the act itself would end with.
 */
export function refusedPreview(refusal: PlatformErrorBody): CliError {
    return new CliError(refusal.code, refusal.message, EXIT_CONFLICT);
}

/** The exit code of a refusal with `status` and `code`, or null where it is none. */
function exitCodeOf(status: number, code: string | null): number | null {
    if (status === HttpStatus.SERVICE_UNAVAILABLE && code !== null) return EXIT_CONNECTIVITY;
    if (status >= 500) return null;
    return status === HttpStatus.CONFLICT ? EXIT_CONFLICT : EXIT_USER_ERROR;
}

/**
 * The HTTP status of a Nest exception, read rather than tested with
 * `instanceof`: the service's `@nestjs/common` and this package's may be two
 * copies in an application's `node_modules`.
 */
function statusOf(error: unknown): number | null {
    // SAFETY: both properties are read as unknown and checked to be functions before either is called.
    const candidate = error as { getStatus?: unknown; getResponse?: unknown } | null;
    if (typeof candidate?.getStatus !== 'function' || typeof candidate.getResponse !== 'function') {
        return null;
    }
    const status: unknown = candidate.getStatus();
    return typeof status === 'number' ? status : null;
}
