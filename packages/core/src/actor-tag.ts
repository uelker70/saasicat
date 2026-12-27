// Who did something, as a record keeps it: `<source>:<email>:<context>`, the
// marker the audit log and every column naming a person carry
// (`ActorTagPattern` in `@saasicat/spec`). What reads one asks here, so the
// form is known in one place.

import type { ActorTag } from './audit-event.types.js';
import type { AuditActor } from './ports/admin-ports.types.js';

/** What somebody acted through: the web, the command line, or a platform job. */
export type ActorSource = AuditActor['source'];

const ACTOR_SOURCES: readonly ActorSource[] = ['web', 'cli', 'job'];

/** The address in the tag of a request that named nobody. */
export const UNKNOWN_ACTOR = 'unknown';

/** The parts of an actor tag. */
export interface ActorTagParts {
    readonly source: ActorSource;
    /** The person's address, `platform` for a job, or `UNKNOWN_ACTOR`. */
    readonly email: string;
    /** The session, the host or the job's name. */
    readonly context: string;
}

/** What the actor tagged `tag` acted through; `null` for a value of another form. */
export function actorSourceOf(tag: ActorTag): ActorSource | null {
    return ACTOR_SOURCES.find((source) => tag.startsWith(`${source}:`)) ?? null;
}

/**
 * The parts of `tag`; `null` for a value of another form, which an application
 * may have written. Read from its first and its last colon: the quoted part of
 * an address may hold colons of its own.
 */
export function readActorTag(tag: ActorTag): ActorTagParts | null {
    const source = actorSourceOf(tag);
    if (source === null) return null;
    const emailAt = source.length + 1;
    const contextAt = tag.lastIndexOf(':');
    const email = tag.slice(emailAt, contextAt);
    if (email.trim() === '') return null;
    return { source, email, context: tag.slice(contextAt + 1) };
}
