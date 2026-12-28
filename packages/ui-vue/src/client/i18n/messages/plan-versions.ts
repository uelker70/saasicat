// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const planVersionsMessages = defineMessages(
    {
        diffPreview: {
            empty: 'Funktionen, Kontingente und Preise sind gleich wie in der vorigen Version.',
            improvement: 'Verbesserung',
            regression: 'Verschlechterung',
            neutral: 'Neutral',
        },
        diffFields: {
            featuresAdded: 'Hinzugefügte Funktionen',
            featuresRemoved: 'Entfernte Funktionen',
            featuresRenamed: 'Umbenannte Funktionen',
            quota: 'Kontingent „{key}“',
            monthlyNet: 'Monatspreis (netto)',
            yearlyNet: 'Jahrespreis (netto)',
            unitSize: 'Einheitsgröße',
        },
        bulkPublish: {
            changeNoteRequired: '{version}: Zum Veröffentlichen fehlt die Änderungsnotiz.',
        },
    },
    {
        diffPreview: {
            empty: 'Features, quotas and prices are the same as in the previous version.',
            improvement: 'Improvement',
            regression: 'Regression',
            neutral: 'Neutral',
        },
        diffFields: {
            featuresAdded: 'Added features',
            featuresRemoved: 'Removed features',
            featuresRenamed: 'Renamed features',
            quota: 'Quota “{key}”',
            monthlyNet: 'Monthly price (net)',
            yearlyNet: 'Yearly price (net)',
            unitSize: 'Unit size',
        },
        bulkPublish: {
            changeNoteRequired: '{version}: The change note is missing.',
        },
    },
);
