// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const bundlesMessages = defineMessages(
    {
        // Field labels and units shared by the create panel, the inline editor
        // and the publish dialog.
        fields: {
            masterData: 'Stammdaten',
            label: 'Bezeichnung',
            // Names the switch of the version as `editor.marketed` calls it.
            descriptionHint:
                'Öffentlich: Dieser Text und seine Übersetzungen stehen auf der Preisseite, solange eine Version im Verkauf ist, bei der „Öffentlich anbieten“ gewählt ist.',
            quotas: 'Kontingente',
            monthlyPrice: 'Monatspreis (netto)',
            yearlyPrice: 'Jahrespreis (netto)',
            perMonthUnit: '€/Monat',
            perYearUnit: '€/Jahr',
            validFrom: 'Gültig ab',
            validUntil: 'Gültig bis',
            validUntilOpen: 'ohne Ende',
            planCompat: 'Buchbar mit diesen Plänen',
        },
        // BundlesPage — banners, confirms and toasts of the page shell.
        page: {
            emptyBefore: 'Noch keine Zusatzpakete angelegt. Über',
            emptyAfter:
                'ein Zusatzpaket anlegen, dann im Entwurf seiner ersten Version Funktionen und Kontingente auswählen.',
            confirmSoftDeleteTitle: 'Zusatzpaket löschen?',
            confirmSoftDelete:
                'Zusatzpaket „{label}“ löschen? Es verschwindet mit seinen Versionen (Anzahl: {versions}) aus der Verwaltung und kann nicht mehr gebucht werden. Laufende Buchungen bleiben bestehen.',
            confirmDiscardVersionTitle: 'Entwurf verwerfen?',
            confirmDiscardVersion:
                'Diesen Entwurf verwerfen? Sein Inhalt geht verloren und lässt sich nicht wiederherstellen.',
            // Said where somebody else acted on the version since it was read.
            publishedMeanwhile: 'Diese Version wurde inzwischen veröffentlicht.',
            publishedMeanwhileAndStored:
                'Diese Version wurde inzwischen veröffentlicht. Ihre Änderungen sind darin gespeichert.',
            discardedMeanwhile: 'Dieser Entwurf wurde inzwischen verworfen.',
        },
        header: {
            subtitle:
                'Funktionen und Kontingente als Paket, zu einem Plan buchbar oder in Plänen enthalten.',
            displayLocale: 'Anzeigesprache',
            newBundle: 'Neues Zusatzpaket',
        },
        filter: {
            all: 'Alle Zustände',
            onSale: 'Im Verkauf',
            scheduled: 'Mit geplanter Version',
            draft: 'Entwürfe',
            offSale: 'Nicht mehr im Verkauf',
            retired: 'Gelöscht',
        },
        kpis: {
            total: 'Zusatzpakete gesamt',
            totalSub: '{onSale} im Verkauf · {scheduled} mit geplanter Version',
            scheduled: 'Geplante Versionen',
            scheduledSub: 'ab ihrem ersten Tag im Verkauf',
            drafts: 'Offene Entwürfe',
            draftsSub: 'noch nicht veröffentlicht',
            translated: 'Mit Übersetzung',
            translatedSub: 'Sprachen der Anwendung: {count}',
        },
        list: {
            translationCount: 'Übersetzungen: {count}',
            emptyNoMatch: 'Keine Zusatzpakete entsprechen der Suche.',
        },
        // Where a BundleVersion / a bundle stem stands. The label is the sale
        // state (`common.versionSale`); a deleted bundle has its own. Its key
        // stays `retired`, which an app's `i18n.overrides` may name.
        status: {
            draft: {
                tooltip: 'Noch nicht veröffentlicht, kann bearbeitet werden',
            },
            onSale: {
                tooltip:
                    'Wird verkauft und kann nicht mehr geändert werden, weil Verträge darauf laufen können',
            },
            scheduled: {
                tooltip: 'Ab ihrem ersten Tag im Verkauf, bis dahin kann sie bearbeitet werden',
            },
            offSale: {
                tooltip: 'Wird nicht mehr verkauft, laufende Buchungen bleiben',
            },
            retired: {
                label: 'Gelöscht',
                tooltip: 'Das Zusatzpaket wurde gelöscht und kann nicht mehr gebucht werden',
            },
        },
        // BundleDetailPanel — master data + translations of the open bundle.
        detail: {
            translations: 'Übersetzungen',
            languageCount: 'Sprachen: {count}',
            noTranslatableLocales:
                'Es ist keine weitere Sprache eingerichtet. Welche es gibt, steht in der Konfiguration der Anwendung (marketing.availableLocales).',
            fallbackFromDe: 'Leer: Es erscheint der deutsche Text.',
            labelPlaceholder: 'Bezeichnung (leer: „{label}“)',
            descriptionPlaceholder: 'Beschreibung (leer: der deutsche Text)',
            save: 'Stammdaten und Übersetzungen speichern',
            noVersion:
                'Noch keine Version. Legen Sie eine an, um Funktionen, Kontingente und Preise festzulegen.',
            publishVersion: 'Version veröffentlichen',
            unsavedChanges: 'Ungespeicherte Änderungen',
            softDelete: 'Zusatzpaket löschen',
        },
        // BundleCreatePanel — inline wizard for a new bundle (root + v1 draft).
        create: {
            title: 'Neues Zusatzpaket anlegen',
            subtitle:
                'Funktionen und Kontingente zu einem Paket mit eigenem Preis zusammenfassen und festlegen, mit welchen Plänen es gebucht werden kann.',
            masterDataHint:
                'Der Name, den der Mandant liest, und der Schlüssel, unter dem die Anwendung das Zusatzpaket kennt.',
            labelPlaceholder: 'z. B. Kommunikation Pro',
            errorLabelMissing: 'Bitte eine Bezeichnung angeben.',
            bundleKey: 'Schlüssel',
            bundleKeyHint: 'aus der Bezeichnung gebildet, später nicht änderbar',
            errorKeyFormat:
                'Nur Großbuchstaben, Ziffern und Unterstrich; das erste Zeichen ist ein Buchstabe.',
            errorKeyExists: 'Diesen Schlüssel gibt es schon.',
            descriptionPlaceholder: 'z. B. Kampagnen, WhatsApp und Korrespondenz.',
            // The panel has no switch: it creates the first version with
            // `editor.marketed` on, and the version is where it is turned off.
            descriptionHint:
                'Öffentlich: Dieser Text steht auf der Preisseite, sobald die erste Version im Verkauf ist. Soll das Zusatzpaket dort nicht erscheinen, schalten Sie „Öffentlich anbieten“ in der Version aus, bevor Sie sie veröffentlichen.',
            sectionPricing: 'Preise und Gültigkeit der ersten Version',
            pricingHint:
                'Ab wann die erste Version verkauft wird und was sie im Monat und im Jahr kostet.',
            validFromImmediate: 'Im Verkauf, sobald die Version veröffentlicht ist.',
            validFromScheduled:
                'Im Verkauf ab {date}, wenn die Version bis dahin veröffentlicht ist.',
            validFromHint: 'Kann noch leer bleiben. Zum Veröffentlichen wird das Datum gebraucht.',
            // Stored as the change note of the version the panel creates.
            firstChangeNote: 'Erste Version',
            sectionFeatures: 'Funktionen im Zusatzpaket',
            selectedOfTotal: '{selected} von {total} ausgewählt',
            quotasOptional: 'optional',
            quotasHint: 'Was das Zusatzpaket zusätzlich zum Plan gibt.',
            overlapWarningOne: 'Überschneidung mit {count} Plan, bitte prüfen',
            overlapWarningMany: 'Überschneidung mit {count} Plänen, bitte prüfen',
            summaryFeatureOne: 'Funktion',
            summaryFeatureMany: 'Funktionen',
            summaryQuotaOne: 'Kontingent',
            summaryQuotaMany: 'Kontingente',
            summaryPlanCompat: 'passende Pläne',
            submitting: 'Wird angelegt …',
            submit: 'Zusatzpaket anlegen',
        },
        // BundleVersionStrip — tab bar across all versions of a bundle.
        versionStrip: {
            label: 'Versionen',
            perMonth: '/ Monat',
            noFirstDay: 'noch ohne Datum',
            addVersion: 'Neue Version',
            addTooltip: 'Neue Version anlegen, die später gilt',
            addDisabledTooltip:
                'Es gibt schon einen Entwurf. Veröffentlichen oder verwerfen Sie ihn zuerst.',
        },
        // BundleStatusBanner — one sentence per lifecycle status; the version
        // number and the status word stay bold in the markup, so the sentence
        // is split around them.
        statusBanner: {
            onSaleTail: 'wird zurzeit angeboten.',
            onSaleWarning:
                'Inhalt und Preis lassen sich nicht mehr ändern, weil Verträge darauf laufen können. Legen Sie für Änderungen eine neue Version an.',
            scheduledOk: 'Bis dahin kann sie bearbeitet werden.',
            offSaleTail:
                'wird nicht mehr angeboten, laufende Buchungen bleiben und werden weiter abgerechnet.',
            draftTail: 'noch nicht veröffentlicht, kann bearbeitet werden.',
            discardTooltip: 'Entwurf verwerfen',
            retireAction: 'Stilllegen…',
            retireTitle: 'Version für laufende Buchungen stilllegen',
            retiredChip: 'Stillgelegt → v{version}',
            retiredTitle: 'Angekündigt am {date} von {by}',
            retirementsUnreadable: 'Die Stilllegungen konnten nicht gelesen werden: {error}',
        },
        // BundleRetireDialog — retiring an add-on version for the bookings on
        // it, onto the add-on's version on sale.
        retireDialog: {
            title: 'v{version} stilllegen',
            intro: 'Die Buchungen von {bundleKey} v{version} laufen auf der Version weiter, die gerade im Verkauf ist — jeweils zum ersten Ende ihres Abrechnungszeitraums, das mindestens drei Monate nach der Zustellung ihrer Ankündigung liegt. Bis dahin können sie ohne Mindestlaufzeit gekündigt werden. Jedes betroffene Abonnement wird benachrichtigt.',
            noVersionOnSale:
                '{bundleKey} hat keine Version im Verkauf, auf der die Buchungen weiterlaufen könnten. Veröffentlichen Sie zuerst eine.',
            replacement: 'Ersatz: {bundleKey} v{version}',
            priceChange: '{from} → {to}',
            notSold: 'nicht angeboten',
            pricesNote:
                'Listenpreise. Wo ein Plan einen eigenen Preis für das Zusatzpaket hat, erfährt die Buchung diesen.',
            otherChanges: 'Dazu {count} Änderungen an Funktionen oder Kontingenten.',
            reachedTitle: 'Erreicht {count} Buchungen',
            dateRow: '{count} wechseln am {date} — ohne Mindestlaufzeit kündbar bis {lastDay}',
            skippedTitle: 'Nicht erreicht',
            skipped: {
                ended: '{count} beendet',
                cancelledBefore: '{count} gekündigt, die Kündigung wirkt vorher',
                changesBefore: '{count} wechseln vorher auf eine neuere Version',
                noTerm: '{count} ohne erkennbaren Abrechnungszeitraum',
                alreadyTold:
                    '{count} schon durch eine frühere Stilllegung dieser Version benachrichtigt',
                noContract:
                    '{count} ohne laufenden oder künftigen Vertrag des Abonnements — es gibt keinen Preis, der sich ändert',
            },
            blockers: {
                BUNDLE_RETIREMENT_VERSION_ON_SALE:
                    'Version {version} von {bundleKey} ist noch im Verkauf. Veröffentlichen Sie die Version, die sie ersetzt, und legen Sie diese still, sobald ihr Verkauf geendet hat — damit sie nach der Ankündigung niemand mehr bucht.',
                BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE:
                    'Version {version} von {bundleKey} ist nicht im Verkauf, Buchungen können darauf nicht weiterlaufen.',
                BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE:
                    'Der Ersatz ist eine Version von {replacementBundleKey}, nicht von {bundleKey}. Eine Buchung läuft auf einer Version ihres eigenen Zusatzpakets weiter.',
                BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN:
                    '{count} dieser Buchungen laufen neben einem Plan, neben dem Version {version} von {bundleKey} nicht laufen kann — sie können darauf nicht weiterlaufen.',
                BUNDLE_RETIREMENT_REPLACEMENT_COVERED:
                    '{count} dieser Buchungen laufen neben einem Plan oder Zusatzpaketen, die schon alle Funktionen von Version {version} von {bundleKey} enthalten — darauf würden sie sie doppelt bezahlen.',
                BUNDLE_RETIREMENT_NOTHING_AFFECTED:
                    'Keine laufende Buchung ist auf Version {version} von {bundleKey} — es gibt niemanden zu benachrichtigen.',
                RETIREMENT_WITHIN_TWELVE_MONTHS:
                    '{count} dieser Buchungen gehören zu Abonnements, die in den letzten zwölf Monaten schon von einer Stilllegung erreicht wurden. Ein Abonnement wird höchstens einmal im Jahr erreicht.',
            },
            announce: 'Ankündigen',
            mfa: 'Version {version} von {bundleKey} für laufende Buchungen stilllegen.',
            previewChanged:
                'Die erreichten Buchungen haben sich geändert. Bitte die aktualisierte Vorschau prüfen und erneut ankündigen.',
            done: 'Angekündigt. {told} Buchungen benachrichtigt, {failed} werden beim nächsten Lauf erneut versucht.',
        },
        // BundleVersionInlineEditor — features/quotas/prices of one version.
        editor: {
            overlapOne:
                'Plan enthält schon Funktionen dieses Zusatzpakets. Der Mandant würde sie doppelt bezahlen: vor dem Veröffentlichen bereinigen.',
            overlapMany:
                'Pläne enthalten schon Funktionen dieses Zusatzpakets. Der Mandant würde sie doppelt bezahlen: vor dem Veröffentlichen bereinigen.',
            sectionFeatures: 'Funktionen',
            sectionPricing: 'Preise',
            pricingHint: 'zusätzlich zum Preis des Plans',
            yearlyEquivalent: 'Bei Jahreszahlung {amount} im Monat',
            savings: '{percent} % günstiger',
            validUntilHint: 'Leer: Die Version endet am Tag, bevor die nächste gilt.',
            sectionMarketing: 'Angebot',
            marketed: 'Öffentlich anbieten',
            sectionChangeNote: 'Änderungsnotiz',
            changeNoteRequired: 'Zum Veröffentlichen nötig',
            changeNotePlaceholder: 'z. B. WhatsApp aufgenommen, Preis um 4 € erhöht',
            selectedCount: '{count} ausgewählt',
            everyPlan: 'mit jedem Plan',
            saveTooltip: 'Änderungen speichern',
            saveVersion: 'Version speichern',
            saveDisabledTooltip: 'Nichts geändert',
        },
        // BundlePlanCompatPicker — plans this bundle may be booked with.
        featuresEditor: {
            empty: 'Noch keine Funktionen eingelesen.',
            overlapTooltip:
                'Ein ausgewählter Plan enthält diese Funktion schon. Der Mandant würde sie doppelt bezahlen.',
            removeTooltip: 'Aus Zusatzpaket entfernen',
            addTooltip: 'In Zusatzpaket aufnehmen',
        },
        quotasEditor: {
            empty: 'Noch keine Kontingente eingelesen.',
            removeTooltip: 'Kontingent entfernen',
            addTooltip: 'Kontingent aufnehmen',
        },
        filterBar: {
            searchPlaceholder: 'Schlüssel oder Bezeichnung suchen …',
        },
        // The count of plans with an overlap reads `editor.overlap…`.
        compatPicker: {
            hint: 'Ist keiner ausgewählt, lässt es sich mit jedem Plan buchen. Eine Funktion, die ein Plan schon enthält, ist markiert, denn der Mandant würde sie doppelt bezahlen. Kontingente kommen zu denen des Plans dazu.',
            lockedTooltip: 'Eine Version im Verkauf lässt sich nicht ändern',
            removeTooltip: 'Plan abwählen',
            addTooltip: 'Plan auswählen',
            overlapHead: 'Überschneidung',
            overlapFeatures: 'Funktionen:',
            empty: 'Noch keine Pläne. Legen Sie zuerst einen Plan an.',
        },
        // BundleVersionPublishDialog — the last check before a version is sold.
        publishDialog: {
            title: 'Version veröffentlichen',
            bundleLabel: 'Zusatzpaket',
            offer: 'Angebot',
            offeredPublicly: 'Öffentlich',
            offeredPrivately: 'Privat, nicht auf der Preisseite',
            noPrice: 'kein Preis',
            // The plans it can be booked with, and those of the version before.
            bookableWith: 'Buchbar mit',
            everyPlan: 'jedem Plan',
            untilNow: 'bisher: {plans}',
            noContent: 'Dieses Zusatzpaket enthält weder Funktionen noch Kontingente.',
            // A plan with a price of its own for the add-on.
            planPrice: 'Mit dem Plan {plan}',
            planPriceValue: '{monthly} im Monat, {yearly} im Jahr',
            previousEnds: 'Version {version} im Verkauf bis',
            allowZeroPrice: 'Ja, der Preis 0,00 ist gewollt',
            allowZeroPriceHint:
                'Steht der Monats- oder der Jahrespreis auf 0,00, wird nur veröffentlicht, wenn Sie hier bestätigen, dass er gewollt ist.',
            changesVs: 'Änderungen gegenüber',
            noPrevious: 'Erste Version, es gibt nichts zu vergleichen.',
            noChanges: 'Funktionen, Kontingente und Preise sind gleich wie in der vorigen Version.',
            regressionTitle: 'Diese Version nimmt etwas weg oder wird teurer.',
            regressionBody:
                'Neue Buchungen bekommen ab dem ersten Tag die neue Version. Laufende bleiben auf ihrer, bis der Mandant die neue nimmt oder die alte stillgelegt wird.',
            forceRegressive: 'Ja, das ist so gewollt',
            confirm: 'Veröffentlichen',
            confirmRegressive: 'Trotzdem veröffentlichen',
            mfaDescription: 'Version {version} des Zusatzpakets {bundleKey} veröffentlichen.',
        },
    },
    {
        fields: {
            masterData: 'Master data',
            label: 'Label',
            descriptionHint:
                'Public: this text and its translations are on the pricing page while a version with “Offer publicly” chosen is on sale.',
            quotas: 'Quotas',
            monthlyPrice: 'Monthly price (net)',
            yearlyPrice: 'Yearly price (net)',
            perMonthUnit: '€/month',
            perYearUnit: '€/year',
            validFrom: 'Valid from',
            validUntil: 'Valid until',
            validUntilOpen: 'open-ended',
            planCompat: 'Bookable with these plans',
        },
        page: {
            emptyBefore: 'No add-ons created yet. Use',
            emptyAfter:
                'to create an add-on, then choose features and quotas in the draft of its first version.',
            confirmSoftDeleteTitle: 'Delete add-on?',
            confirmSoftDelete:
                'Delete add-on “{label}”? It leaves the administration with its versions (count: {versions}) and can no longer be booked. Running bookings stay.',
            confirmDiscardVersionTitle: 'Discard draft?',
            confirmDiscardVersion:
                'Discard this draft? Its content is lost and cannot be restored.',
            publishedMeanwhile: 'This version has been published meanwhile.',
            publishedMeanwhileAndStored:
                'This version has been published meanwhile. Your changes are stored in it.',
            discardedMeanwhile: 'This draft has been discarded meanwhile.',
        },
        header: {
            subtitle:
                'Features and quotas as a package, booked on top of a plan or included in plans.',
            displayLocale: 'Display language',
            newBundle: 'New add-on',
        },
        filter: {
            all: 'All states',
            onSale: 'On sale',
            scheduled: 'With scheduled version',
            draft: 'Drafts',
            offSale: 'Off sale',
            retired: 'Deleted',
        },
        kpis: {
            total: 'Add-ons total',
            totalSub: '{onSale} on sale · {scheduled} with a scheduled version',
            scheduled: 'Scheduled versions',
            scheduledSub: 'on sale from their first day',
            drafts: 'Open drafts',
            draftsSub: 'not published yet',
            translated: 'With translation',
            translatedSub: 'Languages of the application: {count}',
        },
        list: {
            translationCount: 'Translations: {count}',
            emptyNoMatch: 'No add-ons match the search.',
        },
        status: {
            draft: {
                tooltip: 'Not published yet, can be edited',
            },
            onSale: {
                tooltip: 'On sale and can no longer be changed, because contracts may run on it',
            },
            scheduled: {
                tooltip: 'On sale from its first day, can be edited until then',
            },
            offSale: {
                tooltip: 'No longer on sale, running bookings stay',
            },
            retired: {
                label: 'Deleted',
                tooltip: 'The add-on was deleted and can no longer be booked',
            },
        },
        detail: {
            translations: 'Translations',
            languageCount: 'Languages: {count}',
            noTranslatableLocales:
                'No other language is set up. Which ones there are is in the configuration of the application (marketing.availableLocales).',
            fallbackFromDe: 'Empty: the German text appears.',
            labelPlaceholder: 'Label (empty: “{label}”)',
            descriptionPlaceholder: 'Description (empty: the German text)',
            save: 'Save master data and translations',
            noVersion: 'No version yet. Create one to set features, quotas and prices.',
            publishVersion: 'Publish version',
            unsavedChanges: 'Unsaved changes',
            softDelete: 'Delete add-on',
        },
        create: {
            title: 'Create new add-on',
            subtitle:
                'Put features and quotas together into a package with its own price, and choose the plans it can be booked with.',
            masterDataHint:
                'The name the tenant reads, and the key the application knows the add-on by.',
            labelPlaceholder: 'e.g. Communication Pro',
            errorLabelMissing: 'Please give a label.',
            bundleKey: 'Key',
            bundleKeyHint: 'derived from the label, cannot be changed later',
            errorKeyFormat:
                'Only capital letters, digits and underscore; the first character is a letter.',
            errorKeyExists: 'This key already exists.',
            descriptionPlaceholder: 'e.g. Campaigns, WhatsApp and correspondence.',
            descriptionHint:
                'Public: this text is on the pricing page as soon as the first version is on sale. To keep the add-on off that page, turn “Offer publicly” off in the version before you publish it.',
            sectionPricing: 'Prices and validity of the first version',
            pricingHint:
                'From when the first version is sold, and what it costs per month and per year.',
            validFromImmediate: 'On sale as soon as the version is published.',
            validFromScheduled: 'On sale from {date}, if the version is published by then.',
            validFromHint: 'May stay empty for now. Publishing needs the date.',
            firstChangeNote: 'First version',
            sectionFeatures: 'Features in the add-on',
            selectedOfTotal: '{selected} of {total} selected',
            quotasOptional: 'optional',
            quotasHint: 'What the add-on gives on top of the plan.',
            overlapWarningOne: 'Overlap with {count} plan, please review',
            overlapWarningMany: 'Overlap with {count} plans, please review',
            summaryFeatureOne: 'feature',
            summaryFeatureMany: 'features',
            summaryQuotaOne: 'quota',
            summaryQuotaMany: 'quotas',
            summaryPlanCompat: 'compatible plans',
            submitting: 'Creating …',
            submit: 'Create add-on',
        },
        versionStrip: {
            label: 'Versions',
            perMonth: '/ month',
            noFirstDay: 'no date yet',
            addVersion: 'New version',
            addTooltip: 'Create a new version that takes effect later',
            addDisabledTooltip: 'There is already a draft. Publish or discard it first.',
        },
        statusBanner: {
            onSaleTail: 'currently offered.',
            onSaleWarning:
                'Content and price can no longer be changed, because contracts may run on it. Create a new version to make changes.',
            scheduledOk: 'It can be edited until then.',
            offSaleTail: 'no longer offered, running bookings stay and are still billed.',
            draftTail: 'not published yet, can be edited.',
            discardTooltip: 'Discard draft',
            retireAction: 'Retire…',
            retireTitle: 'Retire this version for running bookings',
            retiredChip: 'Retired → v{version}',
            retiredTitle: 'Announced on {date} by {by}',
            retirementsUnreadable: 'The retirements could not be read: {error}',
        },
        retireDialog: {
            title: 'Retire v{version}',
            intro: 'The bookings of {bundleKey} v{version} continue on the version on sale now, each at the first end of its billing period at least three months after its notice reached it. Until then they may be cancelled without their minimum term. Every subscription it reaches is told.',
            noVersionOnSale:
                '{bundleKey} has no version on sale for the bookings to continue on. Publish one first.',
            replacement: 'Replacement: {bundleKey} v{version}',
            priceChange: '{from} → {to}',
            notSold: 'not sold',
            pricesNote:
                'List prices. Where a plan sets a price of its own for the add-on, the booking is told that one.',
            otherChanges: 'Plus {count} changes to features or quotas.',
            reachedTitle: 'Reaches {count} bookings',
            dateRow: '{count} move on {date} — may cancel without the minimum term until {lastDay}',
            skippedTitle: 'Not reached',
            skipped: {
                ended: '{count} ended',
                cancelledBefore: '{count} cancelled, landing before then',
                changesBefore: '{count} switch to a newer version before then',
                noTerm: '{count} without a billing period to count from',
                alreadyTold: '{count} already told by an earlier retirement of this version',
                noContract:
                    '{count} whose subscription has no contract in force or ahead — there is no price to change',
            },
            blockers: {
                BUNDLE_RETIREMENT_VERSION_ON_SALE:
                    'v{version} of {bundleKey} is still on sale. Publish the version that replaces it, and retire this one once its sale has ended, so nobody books it after the announcement.',
                BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE:
                    'v{version} of {bundleKey} is not on sale, so bookings cannot continue on it.',
                BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE:
                    'The replacement is a version of {replacementBundleKey}, not of {bundleKey}. A booking continues on a version of its own add-on.',
                BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN:
                    '{count} of these bookings run beside a plan that v{version} of {bundleKey} cannot run beside, so they cannot continue on it.',
                BUNDLE_RETIREMENT_REPLACEMENT_COVERED:
                    '{count} of these bookings run beside a plan or add-ons that already include every feature of v{version} of {bundleKey}, so on it they would pay for those features twice.',
                BUNDLE_RETIREMENT_NOTHING_AFFECTED:
                    'No running booking is on v{version} of {bundleKey}, so there is nobody to tell.',
                RETIREMENT_WITHIN_TWELVE_MONTHS:
                    '{count} of these bookings belong to subscriptions reached by a retirement within the last twelve months. A subscription is reached at most once a year.',
            },
            announce: 'Announce',
            mfa: 'Retire v{version} of {bundleKey} for running bookings.',
            previewChanged:
                'The bookings it reaches have changed. Check the updated preview and announce again.',
            done: 'Announced. {told} bookings told, {failed} to be tried again by the next run.',
        },
        editor: {
            overlapOne:
                'plan already contains features of this add-on. The tenant would pay for them twice: clean up before publishing.',
            overlapMany:
                'plans already contain features of this add-on. The tenant would pay for them twice: clean up before publishing.',
            sectionFeatures: 'Features',
            sectionPricing: 'Prices',
            pricingHint: 'on top of the price of the plan',
            yearlyEquivalent: '{amount} a month when paid yearly',
            savings: '{percent} % cheaper',
            validUntilHint: 'Empty: the version ends the day before the next one takes effect.',
            sectionMarketing: 'Offer',
            marketed: 'Offer publicly',
            sectionChangeNote: 'Change note',
            changeNoteRequired: 'Needed to publish',
            changeNotePlaceholder: 'e.g. WhatsApp added, price raised by 4 €',
            selectedCount: '{count} selected',
            everyPlan: 'with every plan',
            saveTooltip: 'Save changes',
            saveVersion: 'Save version',
            saveDisabledTooltip: 'Nothing changed',
        },
        featuresEditor: {
            empty: 'No features read yet.',
            overlapTooltip:
                'A chosen plan already contains this feature. The tenant would pay for it twice.',
            removeTooltip: 'Remove from add-on',
            addTooltip: 'Add to add-on',
        },
        quotasEditor: {
            empty: 'No quotas read yet.',
            removeTooltip: 'Remove quota',
            addTooltip: 'Add quota',
        },
        filterBar: {
            searchPlaceholder: 'Search key or label …',
        },
        compatPicker: {
            hint: 'If none is chosen, it can be booked with every plan. A feature that a plan already contains is marked, because the tenant would pay for it twice. Quotas add to those of the plan.',
            lockedTooltip: 'A version on sale cannot be changed',
            removeTooltip: 'Deselect plan',
            addTooltip: 'Select plan',
            overlapHead: 'Overlap',
            overlapFeatures: 'Features:',
            empty: 'No plans yet. Create a plan first.',
        },
        publishDialog: {
            title: 'Publish version',
            bundleLabel: 'Add-on',
            offer: 'Offer',
            offeredPublicly: 'Public',
            offeredPrivately: 'Private, not on the pricing page',
            noPrice: 'no price',
            bookableWith: 'Bookable with',
            everyPlan: 'every plan',
            untilNow: 'until now: {plans}',
            noContent: 'This add-on contains neither features nor quotas.',
            planPrice: 'With the plan {plan}',
            planPriceValue: '{monthly} a month, {yearly} a year',
            previousEnds: 'Version {version} on sale until',
            allowZeroPrice: 'Yes, the price 0.00 is intended',
            allowZeroPriceHint:
                'If the monthly or the yearly price is 0.00, the version is only published once you confirm here that it is intended.',
            changesVs: 'Changes compared to',
            noPrevious: 'First version, there is nothing to compare.',
            noChanges: 'Features, quotas and prices are the same as in the previous version.',
            regressionTitle: 'This version takes something away or becomes more expensive.',
            regressionBody:
                'New bookings get the new version from its first day. Running ones stay on theirs until the tenant takes the new one or the old one is retired.',
            forceRegressive: 'Yes, this is intended',
            confirm: 'Publish',
            confirmRegressive: 'Publish anyway',
            mfaDescription: 'Publish version {version} of add-on {bundleKey}.',
        },
    },
);
