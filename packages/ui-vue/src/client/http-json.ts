// Shared JSON helpers over the injectable `HttpClient`. A single
// request/error path for all pre-login calls (boot, setup status, setup),
// instead of raw `fetch` with divergent error handling per component. A
// consumer `HttpClient` (auth header, baseURL, retry) then applies everywhere.

import { AdminError, markTransportFailure, readErrorCode, readErrorDetail } from './admin-error.js';
import type { HttpClient } from './types.js';

/**
 * Whether a resolved `HttpResponse` describes an answer from the server.
 *
 * `HttpClient` is a bare function type, and an axios or XHR wrapper reports a
 * network error, a CORS rejection or an abort by RESOLVING with `status: 0`
 * rather than by rejecting — a shape the contract permits and its own
 * documentation invites. Every caller that reads a body afterwards is assuming
 * an answer arrived; this is the one place that decides what "arrived" means,
 * so the two sentences it separates ("check your connection" against "check
 * whether the change was applied") cannot drift apart per composable.
 *
 * `> 0` is the same boundary `AdminError` documents for its `status`.
 */
function serverAnswered(status: number): boolean {
    return status > 0;
}

/**
 * Fails, at the seam that can still tell, when the client resolved without an
 * HTTP status: the request never reached the server.
 *
 * Every caller below then knows that an absent body means the server answered
 * without one, which is the precondition the empty-response sentinel needs and
 * did not have — `if (!data)` was true for both facts, and the mutation
 * sentinel told the operator of a request that never left the machine to go
 * check whether their change had been applied.
 *
 * `raise` builds the error class of the calling seam from the diagnostic, so
 * the caught error keeps saying which API it came from.
 */
export function requireServerAnswer(
    status: number,
    method: string,
    url: string,
    raise: (diagnostic: string) => Error,
): void {
    if (serverAnswered(status)) return;
    throw markTransportFailure(
        raise(`${method} ${url} produced no HTTP status — the request did not reach the server`),
    );
}

/**
 * @deprecated Renamed to {@link AdminError}, which is the same class: an
 * `instanceof HttpJsonError` check keeps working and now also matches errors
 * raised elsewhere in the package. Construction changed — `AdminError` takes
 * one options object instead of `(status, code)`.
 */
export const HttpJsonError = AdminError;
export type HttpJsonError = AdminError;

/**
 * Reads the error body once, for both of the things it can carry: the
 * machine-readable `code` a caller maps to its own wording, and the `message`
 * that is the only text available when the code is unknown to it.
 */
async function readErrorBody(res: { json(): Promise<unknown> }): Promise<unknown> {
    try {
        return await res.json();
    } catch {
        // A non-JSON error body (an HTML error page, an empty response) is not
        // itself a failure — the status is what the caller acts on.
        return undefined;
    }
}

async function failed(
    res: { status: number; json(): Promise<unknown> },
    method: string,
    url: string,
): Promise<AdminError> {
    const body = await readErrorBody(res);
    return new AdminError({
        status: res.status,
        // Read here rather than left to the status: `status: 0` reaches
        // `adminErrorMessage` as "nothing is known about this failure", and
        // this seam knows better — it held the response.
        transportFailure: !serverAnswered(res.status),
        code: readErrorCode(body),
        body,
        url,
        method,
        // Shared with `toAdminError` on purpose: a NestJS `ValidationPipe`
        // rejection carries `message` as an array, and reading it here in a
        // second, narrower way is how those constraints went missing.
        detail: readErrorDetail(body),
    });
}

/**
 * Removes trailing slashes so an API prefix can be concatenated with paths
 * that start with `/`. Deliberately index-based instead of
 * `replace(/\/+$/, '')`: the regex backtracks quadratically on inputs that
 * end in many slashes.
 */
export function trimTrailingSlashes(url: string): string {
    let end = url.length;
    while (end > 0 && url[end - 1] === '/') end--;
    return url.slice(0, end);
}

/** A request this module sends; `GET` carries no body. */
type JsonMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * Sends a request and answers the JSON the server did, or `undefined` where it
 * answered that there is none (`204`). `body` goes as JSON; without one no
 * content type is named, since a server may refuse an empty body that claims
 * to be JSON.
 *
 * Fails with an `AdminError` carrying the status and the body, read once. A
 * success whose body is not JSON — the page of a proxy that answered in the
 * server's place — fails too, as an answer nothing can be read from, and not
 * with what the parser said about it.
 */
export async function sendJson<T>(
    http: HttpClient,
    method: JsonMethod,
    url: string,
    body?: unknown,
): Promise<T | undefined> {
    const res = await http(url, ...initOf(method, body));
    if (res.status < 200 || res.status >= 300) throw await failed(res, method, url);
    if (res.status === 204) return undefined;
    try {
        // SAFETY: the caller names the shape the route documents; a success is
        // the platform's own answer, which is trusted to have it.
        return (await res.json()) as T;
    } catch (err) {
        throw unusableAnswer(res.status, method, url, err);
    }
}

/** A plain read names nothing beside its URL; everything else its method, and its body where it has one. */
function initOf(method: JsonMethod, body: unknown): [] | [NonNullable<Parameters<HttpClient>[1]>] {
    if (method === 'GET') return [];
    if (body === undefined) return [{ method }];
    return [
        {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        },
    ];
}

/** The server answered that the request succeeded, and nothing can be read from what it sent. */
function unusableAnswer(
    status: number,
    method: JsonMethod,
    url: string,
    cause?: unknown,
): AdminError {
    return new AdminError({
        status,
        emptyResponse: true,
        url,
        method,
        message: `${method} ${url} → HTTP ${status} without a JSON body`,
        cause,
    });
}

/** As `sendJson`, for an answer that has to be there. */
async function requireJson<T>(
    http: HttpClient,
    method: JsonMethod,
    url: string,
    body?: unknown,
): Promise<T> {
    const answered = await sendJson<T>(http, method, url, body);
    if (answered === undefined) throw unusableAnswer(204, method, url);
    return answered;
}

export function getJson<T>(http: HttpClient, url: string): Promise<T> {
    return requireJson<T>(http, 'GET', url);
}

export function postJson<T>(http: HttpClient, url: string, body?: unknown): Promise<T> {
    return requireJson<T>(http, 'POST', url, body);
}

export function patchJson<T>(http: HttpClient, url: string, body: unknown): Promise<T> {
    return requireJson<T>(http, 'PATCH', url, body);
}
