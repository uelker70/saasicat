// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const auditMessages = defineMessages(
    {
        subtitle: 'Die neuesten Einträge. Angezeigt: {count}',
        detailActorPrefix: 'Wer:',
        filters: {
            actor: 'Wer (E-Mail)',
            action: 'Vorgang',
            entity: 'Gegenstand',
            since: 'Ab',
        },
        columns: {
            time: 'Zeit',
            actor: 'Wer',
            action: 'Vorgang',
            entity: 'Gegenstand',
            id: 'Kennung',
        },
    },
    {
        subtitle: 'The newest entries. Shown: {count}',
        detailActorPrefix: 'Actor:',
        filters: {
            actor: 'Actor (email)',
            action: 'Action',
            entity: 'Entity',
            since: 'Since',
        },
        columns: {
            time: 'Time',
            actor: 'Actor',
            action: 'Action',
            entity: 'Entity',
            id: 'ID',
        },
    },
);
