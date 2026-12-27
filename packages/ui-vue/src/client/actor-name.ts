// Who did something, as a page names them: the person by their address, a job
// as the platform, and who acted before a deletion by the role that is left of
// them. The details of an audit log's entry alone show the whole tag, with the
// session, the host or the job it carries.
//
// Framework-free, so it is tested without a browser.

import {
    isDeletionActorRole,
    readActorTag,
    UNKNOWN_ACTOR,
    type DeletionActorRole,
} from '@saasicat/core';

import { formatMessage } from './i18n/format.js';

/** The words a name is written with beside the address itself. */
export interface ActorNameWords {
    /** Somebody at the command line, by `{email}`. */
    commandLine: string;
    /** A job, which nobody ran. */
    platform: string;
    /** Somebody whose request named no address. */
    unknown: string;
    /** What a deletion leaves in place of a person (`SC-PRIV-029`). */
    roles: Readonly<Record<DeletionActorRole, string>>;
}

/**
 * The name of the actor a record keeps as `tag`. A value of another form, which
 * an application wrote itself, is shown as it is.
 */
export function actorName(tag: string, words: ActorNameWords): string {
    if (isDeletionActorRole(tag)) return words.roles[tag];
    const actor = readActorTag(tag);
    if (!actor) return tag;
    if (actor.source === 'job') return words.platform;
    const email = actor.email === UNKNOWN_ACTOR ? words.unknown : actor.email;
    return actor.source === 'cli' ? formatMessage(words.commandLine, { email }) : email;
}
