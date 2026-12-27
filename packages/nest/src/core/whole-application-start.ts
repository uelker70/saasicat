/** What of Nest's `HttpAdapterHost` tells one start from another. */
interface HttpHost {
    readonly httpAdapter?: unknown;
}

/**
 * Whether this start holds the whole application, so that a capability it does
 * not find is one the code no longer declares.
 *
 * Nest has no such notion, and the loaded modules cannot tell: a command line,
 * a seed or a worker imports the part of the application it needs, controllers
 * included. What those starts have in common is that they serve no HTTP. A
 * caller that was handed the whole application and serves none says so itself
 * (`declaredWhole`, bound under `WHOLE_APPLICATION_START_TOKEN`).
 *
 * The adapter is asked for rather than whether it listens: no start listens yet
 * while the bootstrap hooks run. Nest binds the host in every start, so a class
 * without one was constructed by hand and handed its snapshot by its caller.
 */
export function startHoldsTheWholeApplication(
    httpHost: HttpHost | null | undefined,
    declaredWhole: boolean,
): boolean {
    return declaredWhole || httpHost == null || httpHost.httpAdapter != null;
}
