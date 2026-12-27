// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const settingsMessages = defineMessages(
    {
        subtitle: 'Womit diese Installation läuft und seit wann.',
        applied: {
            title: 'Angewendete Konfiguration',
            appliedAt: 'Angewendet am',
            source: 'Quelle',
            fingerprint: 'Prüfsumme',
            notRecorded:
                'Diese Installation hält nicht fest, wann ihre Konfiguration angewendet wurde. Unten stehen die Werte, mit denen sie läuft. Für die Entwicklung: Der Persistenz-Adapter liefert `core.appliedSettings` nicht.',
            recordStale:
                'Der Eintrag beschreibt eine frühere Konfiguration, weil er beim Start nicht geschrieben werden konnte. Unten stehen die Werte, mit denen die Installation läuft. Den Grund nennt das Protokoll des Starts auf dem Server.',
            readOnly:
                'Nur zur Ansicht. Die Werte stehen in der Konfigurationsdatei. Eine Änderung dort gilt ab dem nächsten Start.',
        },
        changes: {
            title: 'Änderungen zwischen zwei Starts',
            empty: 'Bei keinem Start hatten sich die Einstellungen geändert.',
            noticedAt: 'Bemerkt am',
            leaf: 'Einstellung',
            before: 'Vorher',
            after: 'Nachher',
            absent: 'nicht gesetzt',
            acknowledge: 'Als gesehen markieren',
            acknowledgedBy: 'Gesehen von {who} am {when}',
            open: 'Ungesehen',
            acknowledged: 'Gesehen',
        },
        values: {
            title: 'Laufende Werte',
            value: 'Wert',
        },
        loadFailed: 'Die Einstellungen konnten nicht geladen werden.',
        acknowledgeFailed: 'Die Änderung konnte nicht als gesehen markiert werden.',
    },
    {
        subtitle: 'What this installation is running on — and since when.',
        applied: {
            title: 'Applied configuration',
            appliedAt: 'Applied at',
            source: 'Source',
            fingerprint: 'Fingerprint',
            notRecorded:
                'This installation does not record when its configuration was applied: the persistence adapter provides no `core.appliedSettings` port. The values below are the running ones.',
            recordStale:
                'The record describes an earlier configuration — the start could not write it. The values below are the running ones; see the boot log.',
            readOnly:
                'Read-only. These values live in the file; a change there takes effect at the next start.',
        },
        changes: {
            title: 'Changes between two starts',
            empty: 'No start has found the settings changed.',
            noticedAt: 'Noticed at',
            leaf: 'Setting',
            before: 'Before',
            after: 'After',
            absent: '— not set —',
            acknowledge: 'Mark as seen',
            acknowledgedBy: 'Seen by {who} on {when}',
            open: 'Unseen',
            acknowledged: 'Seen',
        },
        values: {
            title: 'Running values',
            value: 'Value',
        },
        loadFailed: 'The settings could not be loaded.',
        acknowledgeFailed: 'The change could not be marked as seen.',
    },
);
