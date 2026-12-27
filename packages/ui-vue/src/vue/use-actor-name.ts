import { actorName } from '../client/actor-name.js';
import { useSaMessages } from './use-super-admin-i18n.js';

/**
 * Who did something, in the reader's language, from the tag a record keeps; a
 * dash for nobody. Read at render time, so a language switch re-renders it.
 */
export function useActorName(): (tag: string | null | undefined) => string {
    const common = useSaMessages('common');
    const subscribers = useSaMessages('subscribers');
    return (tag) =>
        tag
            ? actorName(tag, {
                  ...common.value.actor,
                  unknown: common.value.unknown,
                  roles: subscribers.value.record.deletions.roles,
              })
            : '—';
}
