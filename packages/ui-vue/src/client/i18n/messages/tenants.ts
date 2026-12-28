// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const tenantsMessages = defineMessages(
    {
        // Terms shared by the list, the detail page and the subscriptions table.
        tenant: 'Mandant',
        plan: 'Plan',
        list: {
            searchPlaceholder: 'Kurzname oder Name …',
            allStatuses: 'Alle Zustände',
            allPlans: 'Alle Pläne',
            columnUsage: 'Verbrauch',
            columnCreatedAt: 'Angelegt',
            suspended: 'Gesperrt',
            readOnly: 'Nur lesen',
            beingDeleted: 'Wird gelöscht',
            empty: 'Keine Mandanten mit diesen Filtern.',
        },
        detail: {
            backToList: 'Mandanten-Liste',
            slug: 'Kurzname',
            masterData: 'Stammdaten',
            pilot: 'Pilot',
            trialEnd: 'Ende der Testphase',
            pilotEnd: 'Ende der Pilotphase',
            vatId: 'USt-IdNr.',
            usage: 'Verbrauch',
            users: 'Benutzer',
            userEmail: 'E-Mail',
            userRole: 'Rolle',
            userLastLogin: 'Letzte Anmeldung',
            access: 'Zugang',
            accessOpen: 'Nicht eingeschränkt.',
            accessSince: 'seit {day}',
            accessSuspended: 'Vom Betreiber gesperrt',
            accessOverdue: 'Am Stichtag nicht bezahlt',
            accessOverdueUnnamed: 'Eine Rechnung, am Stichtag nicht bezahlt',
            accessEnded: 'Abonnement beendet',
            accessDeleting: 'Löschung läuft',
            accessNote: 'Notiz: {note}',
            accessDeletesOn: 'Daten werden am {day} gelöscht',
            accessExportDownload: 'Export heruntergeladen am {day} von {by}',
            accessExportNone: 'Der Export wurde noch nicht heruntergeladen.',
            // A change of the plan that is due and was not made, above everything
            // else on the page. What no contract means for what is charged is said
            // by `withoutContract.noticeBody`.
            changesNotMade: {
                loadFailed: 'Ob ein Planwechsel aussteht, konnte nicht geladen werden.',
                title: {
                    'scheduled-change': 'Planwechsel zum {day} nicht ausgeführt',
                    'retirement-move':
                        'Umstellung auf die neue Planversion zum {day} nicht ausgeführt',
                },
                charging: {
                    nothing:
                        'Seitdem wird nichts berechnet. Sobald der Wechsel ausgeführt ist, wird das Ausstehende zum neuen Preis berechnet.',
                    'old-price': 'Berechnet wird weiter der bisherige Plan.',
                    never: 'Das Abonnement ist beendet, und die Umstellung wird nicht mehr ausgeführt. Der Plan wurde von diesem Tag bis zum Ende nicht berechnet.',
                    'never-charged':
                        'Für diesen Mandanten galt noch nie ein Vertrag, deshalb wurde ihm nie etwas berechnet. Den ersten Vertrag schreibt dieser Wechsel, sobald er ausgeführt ist.',
                },
                reasons: {
                    'contract-refused': 'Der Vertrag für den neuen Plan wurde abgelehnt: {refusal}',
                    'subscription-moved':
                        'Das Abonnement wurde während des Versuchs mehrfach geändert.',
                    'add-ons-not-ended':
                        'Zusatzpakete, die der neue Plan schon enthält, konnten nicht beendet werden. Den Fehler nennt das Protokoll.',
                    'contract-not-written':
                        'Der neue Vertrag konnte nicht gespeichert werden. Den Fehler nennt das Protokoll.',
                    'query-disagrees':
                        'Die Anwendung meldet einen anderen Wechsel, als am Abonnement vorgemerkt ist. Das löst sich nicht von selbst: Ihre Abfrage der fälligen Wechsel muss korrigiert werden.',
                    failed: 'Bei der Ausführung ist ein Fehler aufgetreten. Ihn nennt das Protokoll.',
                    'no-party': 'Der Mandant hat keinen Vertragspartner. Legen Sie ihn an.',
                    'identity-incomplete':
                        'Die Anschrift des Vertragspartners ist unvollständig. Ergänzen Sie sie.',
                    'tax-not-supported':
                        'Für diesen Vertragspartner lässt sich der Steuersatz nicht bestimmen. Prüfen Sie Land und USt-IdNr.',
                    'replacement-not-bookable': 'Die neue Planversion lässt sich nicht buchen.',
                    'no-contract': 'Beim letzten Versuch galt kein Vertrag.',
                    'retirement-move-not-made':
                        'Die Umstellung auf die neue Planversion war vorher fällig und wurde nicht ausgeführt. Erst danach kann der Wechsel folgen.',
                    'add-on-step-not-made':
                        'Die Umstellung eines Zusatzpakets auf seine neue Version war vorher fällig und wurde nicht ausgeführt. Erst danach kann der Wechsel des Plans folgen. Warum sie nicht gelang, nennt das Protokoll.',
                    'not-recorded':
                        'Es ist kein Versuch festgehalten. Prüfen Sie, ob der Lauf, der fällige Wechsel ausführt, eingerichtet ist und diesen Mandanten findet.',
                    'log-not-read':
                        'Diese Seite kann das Protokoll nicht lesen. Ist ein Versuch gescheitert, steht der Grund dort. Steht dort keiner, hat kein Lauf es versucht, etwa weil er nicht eingerichtet ist oder diesen Mandanten nicht findet.',
                    'no-run':
                        'Die Plattform führt in dieser Installation keine vorgemerkten Wechsel aus. Dafür muss die Anwendung ihr die fälligen Wechsel nennen und den Lauf starten; das wird im Code der Anwendung eingerichtet.',
                },
                // In place of the refusal's own sentence where it names the
                // add-on it was for: that one says "this add-on" to whoever
                // books it, and the operator has several before them.
                refusedForAddOn: {
                    BUNDLE_INCOMPATIBLE_WITH_PLAN:
                        'Das Zusatzpaket „{bundleName}“ gibt es nicht zum Plan {planKey}. Buchbar ist es zu: {allowedPlanKeys}.',
                    BUNDLE_NOT_PRICED_FOR_THIS_PLAN:
                        'Das Zusatzpaket „{bundleName}“ wird {billingCycle} abgerechnet und hat dafür zum Plan {planKey} keinen Preis.',
                    BUNDLE_CYCLE_EXCEEDS_PLAN:
                        'Das Zusatzpaket „{bundleName}“ wird jährlich abgerechnet und passt nicht zu einem monatlich abgerechneten Plan: Es liefe noch, wenn der Plan schon enden kann.',
                },
                // What still helps once the date of the change has come, said once
                // after all the reasons. Beside a move the tenant can choose their
                // plan again while the subscription runs. The change they scheduled
                // themselves refuses that until it is made, and once the
                // subscription has ended nobody chooses.
                whatHelps: {
                    makingTheChange:
                        'Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Bis der Wechsel ausgeführt ist, kann der Mandant kündigen, aber keinen anderen Plan wählen. Berichtigen Sie die Daten in der Anwendung selbst.',
                    choosingAgain:
                        'Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Der Mandant kann seinen Plan neu wählen. Sonst müssen die Daten in der Anwendung selbst berichtigt werden.',
                    onceEnded:
                        'Das Abonnement ist beendet. Weder der Katalog noch das Ende einer Buchung hilft jetzt noch. Berichtigen Sie die Daten in der Anwendung selbst, oder löschen Sie den Mandanten von Hand.',
                    theApplication: 'Bleibt es dabei, muss es in der Anwendung behoben werden.',
                },
                refusedForReasonInLog:
                    'Der Vertrag für den neuen Plan wurde abgelehnt. Den Grund nennt das Protokoll.',
                refusedForReasonOnServer:
                    'Der Vertrag für den neuen Plan wurde abgelehnt. Den Grund nennt das Protokoll des Servers.',
                recordedOn: 'Festgehalten am {day}',
                nextRun: 'Der nächste Lauf versucht es erneut.',
            },
            // Where the tenant's deletion stands, on its page and in its
            // subscriber's record alike (`SC-ADM-063`).
            deletion: {
                title: 'Löschung',
                loadFailed: 'Die Löschung konnte nicht geladen werden.',
                openRecord: 'Protokoll der Löschung öffnen',
                states: {
                    scheduled: 'Vorgesehen',
                    due: 'Fällig',
                    halted: 'Angehalten',
                    running: 'Läuft',
                    retrying: 'Wird wiederholt',
                    deleted: 'Gelöscht',
                },
                scheduled: 'Die Daten des Mandanten werden am {day} gelöscht.',
                wouldBeHeld: 'Wäre heute der Löschtag, würde die Löschung angehalten:',
                due: 'Fällig seit {day}. Der nächste Lauf beginnt die Löschung.',
                haltedDue: 'Fällig seit {day}, angehalten:',
                haltedBegun: 'Begonnen am {moment}, angehalten:',
                running: 'Läuft seit {moment}. Gelöschte Speicher: {erased} von {total}.',
                begunByOperator:
                    'Vom Betreiber begonnen am {moment}. Der nächste Lauf löscht die Daten des Mandanten.',
                retrying:
                    'Begonnen am {moment}; gescheiterte Versuche bisher: {attempts}. Der nächste Lauf versucht es erneut.',
                deleted: 'Gelöscht am {moment}.',
                lastFailure:
                    'Zuletzt am {moment}: Speicher „{store}“, Schritt „{step}“, Code „{code}“.',
                lastFailureNoStore: 'Zuletzt am {moment}: Schritt „{step}“, Code „{code}“.',
                reasons: {
                    'installation-unmarked':
                        'Die Datenbank ist nicht als Installation „{expected}“ markiert. Soll in ihr gelöscht werden: „installation mark {expected}“ in der Kommandozeile der Anwendung.',
                    'installation-differs':
                        'Die Datenbank ist als Installation „{marked}“ markiert, dieser Prozess läuft als „{expected}“. Ist es die Datenbank von „{expected}“, etwa nach dem Zurückspielen einer Sicherung: „installation mark {expected} --replace“ in der Kommandozeile der Anwendung.',
                    'no-subscriber':
                        'Der Mandant hat keinen Vertragspartner, bei dem das Protokoll der Löschung bleibt.',
                    'contract-runs-past-end':
                        'Ein Vertrag des Mandanten läuft über das Ende seines Abonnements hinaus.',
                    pilot: 'Das Abonnement des Mandanten ist ein Pilot.',
                    'pilot-unknown':
                        'Ob das Abonnement des Mandanten ein Pilot ist, ist nicht bekannt. Den Grund nennt das Protokoll des Servers.',
                    suspended: 'Der Mandant ist gesperrt.',
                    'plan-change-due':
                        'Ein Planwechsel ist fällig und wurde nicht ausgeführt. Was der Vertragspartner seitdem schuldet, ist noch nicht berechnet und ginge mit der Löschung verloren. Den Grund nennen der Hinweis auf der Seite des Mandanten und das Protokoll. Steht an beiden Stellen nichts, hat noch kein Lauf den Wechsel versucht, oder die Anwendung nennt ihn der Plattform nicht.',
                    'account-unreadable':
                        'Was der Vertragspartner noch schuldet, lässt sich nicht ermitteln. Mit der Löschung ginge es verloren, ohne dass jemand den Betrag kennt. Den Grund nennt das Protokoll des Servers.',
                    'commercial-record-lost':
                        'Speicher „{store}“ hat Teile des kaufmännischen Datensatzes mitgenommen ({lost}). Kein weiterer Speicher löscht, bis der Betreiber die Löschung fortsetzt: „tenants resume-deletion {tenantId}“ in der Kommandozeile der Anwendung zeigt, was fehlt.',
                },
                // Follows the reason from the deletion day on.
                onceGone: {
                    pilot: 'Sobald es keiner mehr ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
                    'pilot-unknown':
                        'Sobald feststeht, dass es keiner ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
                    suspended:
                        'Sobald die Sperre aufgehoben ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
                    'plan-change-due':
                        'Sobald der Wechsel ausgeführt und das Ausstehende berechnet ist, löscht der nächste Lauf den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
                    'account-unreadable':
                        'Sobald es sich ermitteln lässt, berechnet der nächste Lauf das Ausstehende und löscht den Mandanten ohne weitere Erinnerung, sofern nichts anderes die Löschung anhält.',
                },
                commercialRecordLostNoStore:
                    'Teile des kaufmännischen Datensatzes fehlen ({lost}). Kein weiterer Speicher löscht, bis der Betreiber die Löschung fortsetzt: „tenants resume-deletion {tenantId}“ in der Kommandozeile der Anwendung zeigt, was fehlt.',
                lostPart: '{part} {before} → {after}',
                steps: {
                    count: 'Zählen',
                    erase: 'Löschen',
                    guard: 'Prüfen des kaufmännischen Datensatzes',
                    close: 'Abschließen',
                },
                failures: {
                    timeout: 'Der Speicher hat nicht rechtzeitig geantwortet.',
                    'invalid-counts':
                        'Der Speicher hat keine gültige Zählung gemeldet. Das löst sich nicht von selbst: Der Löscher der Anwendung muss korrigiert werden.',
                    'stores-changed':
                        'Die Anwendung meldet andere Speicher als beim Beginn der Löschung. Das löst sich nicht von selbst: Die Löscherliste der Anwendung muss wieder dieselben Speicher nennen.',
                    'tenant-id-invalid':
                        'Mit dieser Kennung des Mandanten darf kein Speicher löschen. Den Grund nennt das Protokoll des Servers.',
                    unknown:
                        'Der Fehler nannte keinen Code. Einzelheiten nennt das Protokoll des Servers.',
                },
                parts: {
                    subscriber: 'Vertragspartner',
                    contracts: 'Verträge',
                    charges: 'Buchungen',
                    invoices: 'Rechnungen',
                    payments: 'Zahlungen',
                    credits: 'Gutschriften',
                },
                // The operator's own deletion of the tenant, before its day or
                // past it where only the platform holds it.
                byOperator: {
                    action: { early: 'Vorzeitig löschen …', held: 'Jetzt löschen …' },
                    title: {
                        early: 'Mandanten vorzeitig löschen',
                        held: 'Mandanten jetzt löschen',
                    },
                    submit: 'Mandanten löschen',
                    loadFailed: 'Was die Löschung bewirkt, konnte nicht geladen werden.',
                    refused: 'Dieser Mandant lässt sich jetzt nicht von Hand löschen.',
                    what: {
                        early: 'Die Löschung beginnt vor dem angekündigten Löschtag. Sobald Sie bestätigen, hat niemand mehr Zugang zu diesem Mandanten, und der nächste Lauf löscht seine Daten. Das lässt sich nicht rückgängig machen.',
                        held: 'Der Löschtag ist erreicht, und nur die Plattform hält die Löschung an. Sobald Sie bestätigen, hat niemand mehr Zugang zu diesem Mandanten, und der nächste Lauf löscht seine Daten. Das lässt sich nicht rückgängig machen.',
                    },
                    deletesOn: 'Angekündigter Löschtag',
                    dayHasCome: '{day}, erreicht',
                    holds: 'Hält die Löschung an',
                    wouldHold: 'Würde die Löschung am Löschtag anhalten',
                    heldSince: 'Angehalten seit',
                    heldSinceLine: '{moment}, zuerst durch: {by}',
                    heldBy: {
                        pilot: 'Pilot',
                        suspended: 'Sperre',
                        'plan-change-due': 'nicht ausgeführter Planwechsel',
                    },
                    export: 'Export',
                    exportNotOffered: 'Dem Mandanten wurde kein Export angeboten.',
                    exportTaken: 'Heruntergeladen am {moment}, {size}, durch: {by}.',
                    exportNotTaken:
                        'Der Mandant hat seinen Export noch nicht heruntergeladen. Sobald Sie bestätigen, kann er es nicht mehr.',
                    // What the deletion takes along of the tenant's account: a warning
                    // for each currency, the time after a due change of plan left out,
                    // which the change's own reason speaks of. `notRenewed` is what
                    // the automatic deletion charges and one by hand does not.
                    uncharged: {
                        owed: 'Noch nicht berechnet: {amount} netto. Mit der Löschung geht dieser Betrag verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                        owedBeforeChange:
                            'Für die Zeit vor dem fälligen Planwechsel sind {amount} netto noch nicht berechnet. Auch dieser Betrag geht mit der Löschung verloren. Er wird nur noch berechnet, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                        credit: 'Noch nicht gutgeschrieben: {amount} netto. Mit der Löschung geht diese Gutschrift für den Vertragspartner verloren. Sie wird nur noch erstellt, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                        creditBeforeChange:
                            'Für die Zeit vor dem fälligen Planwechsel sind {amount} netto noch nicht gutgeschrieben. Auch diese Gutschrift für den Vertragspartner geht mit der Löschung verloren. Sie wird nur noch erstellt, wenn die Abrechnung vor der Löschung erfolgreich läuft.',
                        notRenewed:
                            'Das Abonnement oder ein Zusatzpaket wurde nicht bis zum Ende verlängert. Für die fehlende Zeit sind {amount} netto noch nicht berechnet. Mit einer Löschung von Hand geht dieser Betrag verloren. Die automatische Löschung berechnet ihn vorher.',
                    },
                    category: 'Art des Grundes',
                    categories: {
                        abuse: 'Missbrauch',
                        'authority-order': 'Anordnung einer Behörde',
                        'tenant-request': 'Wunsch des Mandanten',
                        'other-legal': 'Anderer rechtlicher Grund',
                        due: 'Löschtag ist erreicht',
                    },
                    reason: 'Grund',
                    reasonHint:
                        'Bleibt im Protokoll der Löschung stehen. Bitte keine Person nennen.',
                    reasonLength: '{count} von {max} Zeichen',
                    typedName: 'Zur Bestätigung den Namen des Mandanten eingeben: {name}',
                    mfa: 'Mandanten „{name}“ löschen. Bitte den Code aus der Authenticator-App eingeben.',
                    begun: 'Die Löschung des Mandanten „{name}“ hat begonnen. Der nächste Lauf löscht seine Daten.',
                },
            },
        },
        actions: {
            confirmTitle: 'Aktion bestätigen',
            leadAction: 'Aktion',
            leadForTenant: 'für Mandant',
            typedSlugHint: 'Zur Bestätigung den Kurznamen eingeben',
            slugMismatch: 'Bitte genau „{slug}“ eingeben',
            extendUntilLabel: 'Verlängern bis (Datum)',
            dateFutureError: 'Bitte ein Datum in der Zukunft wählen.',
            reasonLabel: 'Grund (steht im Protokoll, mindestens 5 Zeichen)',
            reasonError: 'Bitte einen Grund mit mindestens 5 Zeichen angeben.',
            mfaDescription:
                '{action}, Mandant „{tenant}“. Bitte den Code aus der Authenticator-App eingeben.',
            successNotify: '{action}: erfolgreich.',
            // Before a suspension is lifted, where a deletion of the tenant is to
            // come, has begun or could not be read.
            reactivateWithDeletion: {
                onItsDay:
                    'Die Löschung des Mandanten ist für den {day} vorgesehen. Ohne die Sperre werden seine Daten an diesem Tag endgültig gelöscht, sofern nichts anderes die Löschung anhält.',
                nextRun:
                    'Die Löschung des Mandanten ist seit {day} fällig: Nach dem Aufheben der Sperre löscht der nächste Lauf seine Daten endgültig, ohne weitere Erinnerung.',
                stillHeld:
                    'Die Löschung des Mandanten ist seit {day} fällig und bleibt auch nach dem Aufheben der Sperre angehalten: {reasons}',
                begun: 'Die Löschung des Mandanten hat bereits begonnen; das Aufheben der Sperre ändert daran nichts.',
                deleted:
                    'Die Daten des Mandanten sind bereits gelöscht; das Aufheben der Sperre ändert daran nichts.',
                unreadable:
                    'Ob durch das Aufheben der Sperre die Löschung des Mandanten weitergeht, konnte nicht geladen werden. Ist sein Abonnement beendet und der Löschtag erreicht, löscht der nächste Lauf danach seine Daten endgültig.',
            },
        },
        subscriptions: {
            subtitle: 'Der aktuelle Stand je Mandant, wie die Anwendung ihn führt.',
            subtitleWithRegister:
                'Der aktuelle Stand je Mandant, wie die Anwendung ihn führt. Jeden abgeschlossenen Vertrag, auch früherer Vertragspartner und gelöschter Mandanten, zeigt die Seite „Verträge“.',
            columnEndsAt: 'Endet',
            loadFailed: 'Die Abonnements konnten nicht geladen werden.',
            statuses: {
                TRIAL: 'Testphase',
                ACTIVE: 'Aktiv',
                PAST_DUE: 'Zahlung überfällig',
                CANCELED: 'Gekündigt',
                PENDING_SALES: 'Wartet auf Vertrieb',
            },
        },
        // A tenant whose subscription is paid for and under no contract, on
        // both lists (`SC-ADM-073`).
        withoutContract: {
            pill: 'Ohne Vertrag',
            loadFailed: 'Welche Abonnements ohne Vertrag laufen, konnte nicht geladen werden.',
            noticeOne: '{count} Abonnement läuft ohne Vertrag',
            noticeMany: '{count} Abonnements laufen ohne Vertrag',
            noticeBody:
                'Ohne Vertrag wird nichts berechnet. Ein Vertrag entsteht, wenn der Vertragspartner einen Planwechsel oder ein Zusatzpaket bestätigt oder wenn die Anwendung ihn schreibt.',
            onlyThese: 'Nur diese anzeigen',
        },
    },
    {
        tenant: 'Tenant',
        plan: 'Plan',
        list: {
            searchPlaceholder: 'Slug or name …',
            allStatuses: 'All states',
            allPlans: 'All plans',
            columnUsage: 'Usage',
            columnCreatedAt: 'Created',
            suspended: 'Suspended',
            readOnly: 'Read-only',
            beingDeleted: 'Being deleted',
            empty: 'No tenants match these filters.',
        },
        detail: {
            backToList: 'Tenant list',
            slug: 'Slug',
            masterData: 'Master data',
            pilot: 'Pilot',
            trialEnd: 'Trial end',
            pilotEnd: 'Pilot end',
            vatId: 'VAT ID',
            usage: 'Usage',
            users: 'Users',
            userEmail: 'Email',
            userRole: 'Role',
            userLastLogin: 'Last login',
            access: 'Access',
            accessOpen: 'Not held back.',
            accessSince: 'since {day}',
            accessSuspended: 'Suspended by the operator',
            accessOverdue: 'Unpaid on its due date',
            accessOverdueUnnamed: 'An invoice unpaid on its due date',
            accessEnded: 'Subscription ended',
            accessDeleting: 'Deletion under way',
            accessNote: 'Note: {note}',
            accessDeletesOn: 'Data is deleted on {day}',
            accessExportDownload: 'Export downloaded on {day} by {by}',
            accessExportNone: 'The export has not been downloaded yet.',
            changesNotMade: {
                loadFailed: 'Whether a change of plan is outstanding could not be loaded.',
                title: {
                    'scheduled-change': 'Change of plan for {day} not made',
                    'retirement-move': 'Move to the new plan version on {day} not made',
                },
                charging: {
                    nothing:
                        'Nothing has been charged since. Once the change is made, what is outstanding is charged at the new price.',
                    'old-price': 'The previous plan is still being charged.',
                    never: 'The subscription has ended, and the move will not be made any more. The plan was not charged from that day to the end.',
                    'never-charged':
                        'This tenant never had a contract, so it was never charged anything. This change writes the first one as soon as it is made.',
                },
                reasons: {
                    'contract-refused': 'The contract for the new plan was refused: {refusal}',
                    'subscription-moved':
                        'The subscription was changed repeatedly during the attempt.',
                    'add-ons-not-ended':
                        'Add-ons the new plan already includes could not be ended. The audit log names the error.',
                    'contract-not-written':
                        'The new contract could not be saved. The audit log names the error.',
                    'query-disagrees':
                        'The application reports another change than the one scheduled on the subscription. This does not resolve itself: its query of due changes has to be corrected.',
                    failed: 'An error occurred while making it. The audit log names it.',
                    'no-party': 'The tenant has no subscriber. Add one.',
                    'identity-incomplete': 'The subscriber’s address is incomplete. Complete it.',
                    'tax-not-supported':
                        'The tax rate cannot be determined for this subscriber. Check country and VAT number.',
                    'replacement-not-bookable': 'The new plan version cannot be booked.',
                    'no-contract': 'No contract was in force at the last attempt.',
                    'retirement-move-not-made':
                        'The move to the new plan version was due first and was not made. The change can only follow it.',
                    'add-on-step-not-made':
                        'The move of an add-on to its new version was due first and was not made. The change of the plan can only follow it. The audit log names why it was not made.',
                    'not-recorded':
                        'No attempt is on record. Check that the job which makes due changes is running and finds this tenant.',
                    'log-not-read':
                        'This page cannot read the audit log. If an attempt failed, the reason is there. If none is there, no run has tried, for instance because the job is not set up or does not find this tenant.',
                    'no-run':
                        'The platform makes no scheduled changes in this installation. For that, the application has to name it the changes that are due and start the job; this is set up in the application’s code.',
                },
                refusedForAddOn: {
                    BUNDLE_INCOMPATIBLE_WITH_PLAN:
                        'The add-on “{bundleName}” cannot be booked on the {planKey} plan. The plans that can book it: {allowedPlanKeys}.',
                    BUNDLE_NOT_PRICED_FOR_THIS_PLAN:
                        'The add-on “{bundleName}” has no {billingCycle} price for the {planKey} plan.',
                    BUNDLE_CYCLE_EXCEEDS_PLAN:
                        'The add-on “{bundleName}” is billed yearly and cannot run beside a monthly plan: it would still be committed on every day the plan could end.',
                },
                whatHelps: {
                    makingTheChange:
                        'Neither the catalogue nor ending a booking helps any more. Until the change is made, the tenant can cancel but not choose another plan. Correct the data in the application itself.',
                    choosingAgain:
                        'Neither the catalogue nor ending a booking helps any more. The tenant can choose their plan again. Otherwise the data has to be corrected in the application itself.',
                    onceEnded:
                        'The subscription has ended. Neither the catalogue nor ending a booking helps any more. Correct the data in the application itself, or delete the tenant by hand.',
                    theApplication:
                        'If it stays that way, it has to be put right in the application.',
                },
                refusedForReasonInLog:
                    'The contract for the new plan was refused. The audit log says why.',
                refusedForReasonOnServer:
                    'The contract for the new plan was refused. The server log says why.',
                recordedOn: 'Recorded on {day}',
                nextRun: 'The next run tries again.',
            },
            deletion: {
                title: 'Deletion',
                loadFailed: 'The deletion could not be loaded.',
                openRecord: 'Open the record of the deletion',
                states: {
                    scheduled: 'Scheduled',
                    due: 'Due',
                    halted: 'Halted',
                    running: 'Under way',
                    retrying: 'Being retried',
                    deleted: 'Deleted',
                },
                scheduled: "The tenant's data is deleted on {day}.",
                wouldBeHeld: 'Were the deletion day today, the deletion would be halted:',
                due: 'Due since {day}. The next run begins the deletion.',
                haltedDue: 'Due since {day}, halted:',
                haltedBegun: 'Begun on {moment}, halted:',
                running: 'Under way since {moment}. Stores erased: {erased} of {total}.',
                begunByOperator:
                    "Begun by the operator on {moment}. The next run erases the tenant's data.",
                retrying:
                    'Begun on {moment}; failed attempts so far: {attempts}. The next run tries again.',
                deleted: 'Deleted on {moment}.',
                lastFailure: 'Last, on {moment}: store “{store}”, step “{step}”, code “{code}”.',
                lastFailureNoStore: 'Last, on {moment}: step “{step}”, code “{code}”.',
                reasons: {
                    'installation-unmarked':
                        "The database is not marked as installation “{expected}”. Once it is the one to delete in: “installation mark {expected}” on the application's command line.",
                    'installation-differs':
                        "The database is marked as installation “{marked}”, and this process runs as “{expected}”. Where it is the database of “{expected}”, as after restoring a backup: “installation mark {expected} --replace” on the application's command line.",
                    'no-subscriber':
                        'The tenant has no subscriber to keep the record of its deletion with.',
                    'contract-runs-past-end':
                        'A contract of the tenant runs past the end of its subscription.',
                    pilot: "The tenant's subscription is a pilot.",
                    'pilot-unknown':
                        "Whether the tenant's subscription is a pilot is not known; the server log says why.",
                    suspended: 'The tenant is suspended.',
                    'plan-change-due':
                        'A change of plan is due and was not made. What the subscriber has owed since then is not charged yet, and the deletion would lose it. The notice on the tenant’s page and the audit log say why. Where neither says anything, no run has tried it yet, or the application does not name the change to the platform.',
                    'account-unreadable':
                        'What the subscriber still owes cannot be worked out. The deletion would lose it without anybody knowing the amount. The server log says why.',
                    'commercial-record-lost':
                        "Store “{store}” took parts of the commercial record with it ({lost}). No further store erases until the operator resumes the deletion: “tenants resume-deletion {tenantId}” on the application's command line shows what is missing.",
                },
                onceGone: {
                    pilot: 'Once it is one no longer, the next run deletes the tenant without another reminder, unless something else holds the deletion.',
                    'pilot-unknown':
                        'Once it is known to be none, the next run deletes the tenant without another reminder, unless something else holds the deletion.',
                    suspended:
                        'Once the suspension is lifted, the next run deletes the tenant without another reminder, unless something else holds the deletion.',
                    'plan-change-due':
                        'Once the change is made and what is outstanding is charged, the next run deletes the tenant without another reminder, unless something else holds the deletion.',
                    'account-unreadable':
                        'Once it can be worked out, the next run charges what is outstanding and deletes the tenant without another reminder, unless something else holds the deletion.',
                },
                commercialRecordLostNoStore:
                    "Parts of the commercial record are missing ({lost}). No further store erases until the operator resumes the deletion: “tenants resume-deletion {tenantId}” on the application's command line shows what is missing.",
                lostPart: '{part} {before} → {after}',
                steps: {
                    count: 'Counting',
                    erase: 'Erasing',
                    guard: 'Checking the commercial record',
                    close: 'Closing',
                },
                failures: {
                    timeout: 'The store did not answer in time.',
                    'invalid-counts':
                        "The store reported no valid count. This does not pass by itself: the application's eraser has to be fixed.",
                    'stores-changed':
                        "The application lists other stores than the deletion began with. This does not pass by itself: the application's list of erasers has to name the same stores again.",
                    'tenant-id-invalid':
                        'The tenant identifier may not be handed to a store; the server log says why.',
                    unknown: 'The failure carried no code; the server log names it.',
                },
                parts: {
                    subscriber: 'Subscriber',
                    contracts: 'Contracts',
                    charges: 'Charges',
                    invoices: 'Invoices',
                    payments: 'Payments',
                    credits: 'Credits',
                },
                byOperator: {
                    action: { early: 'Delete early …', held: 'Delete now …' },
                    title: {
                        early: 'Delete the tenant early',
                        held: 'Delete the tenant now',
                    },
                    submit: 'Delete the tenant',
                    loadFailed: 'What the deletion would do could not be read.',
                    refused: 'This tenant cannot be deleted by hand now.',
                    what: {
                        early: 'The deletion begins before the announced deletion day. Once you confirm, nobody has access to this tenant any more, and the next run erases its data. That cannot be undone.',
                        held: 'The deletion day has come, and only the platform holds the deletion. Once you confirm, nobody has access to this tenant any more, and the next run erases its data. That cannot be undone.',
                    },
                    deletesOn: 'Announced deletion day',
                    dayHasCome: '{day}, which has come',
                    holds: 'Holds the deletion',
                    wouldHold: 'Would hold the deletion on its day',
                    heldSince: 'Held since',
                    heldSinceLine: '{moment}, first by: {by}',
                    heldBy: {
                        pilot: 'Pilot',
                        suspended: 'Suspension',
                        'plan-change-due': 'change of plan not made',
                    },
                    export: 'Export',
                    exportNotOffered: 'The tenant was offered no export.',
                    exportTaken: 'Downloaded on {moment}, {size}, by: {by}.',
                    exportNotTaken:
                        'The tenant has not downloaded its export yet. Once you confirm, it cannot any more.',
                    uncharged: {
                        owed: 'Not charged yet: {amount} net. The deletion loses this amount. It is only charged if billing runs successfully before the deletion.',
                        owedBeforeChange:
                            'For the time before the change of plan that is due, {amount} net is not charged yet. The deletion loses this amount as well. It is only charged if billing runs successfully before the deletion.',
                        credit: 'Not credited yet: {amount} net. The deletion loses this credit of the subscriber’s. It is only written if billing runs successfully before the deletion.',
                        creditBeforeChange:
                            'For the time before the change of plan that is due, {amount} net is not credited yet. The deletion loses this credit of the subscriber’s as well. It is only written if billing runs successfully before the deletion.',
                        notRenewed:
                            'The subscription or an add-on was not renewed up to its end. For the time that is missing, {amount} net is not charged yet. Deleting the tenant by hand loses this amount. The automatic deletion charges it first.',
                    },
                    category: 'Kind of reason',
                    categories: {
                        abuse: 'Abuse',
                        'authority-order': 'Order of an authority',
                        'tenant-request': 'Request of the tenant',
                        'other-legal': 'Other legal reason',
                        due: 'Deletion day has come',
                    },
                    reason: 'Reason',
                    reasonHint: 'Stays in the record of the deletion. Please name no person.',
                    reasonLength: '{count} of {max} characters',
                    typedName: "To confirm, type the tenant's name: {name}",
                    mfa: 'Delete tenant “{name}”. Enter the code from the authenticator app.',
                    begun: 'The deletion of tenant “{name}” has begun. The next run erases its data.',
                },
            },
        },
        actions: {
            confirmTitle: 'Confirm action',
            leadAction: 'Action',
            leadForTenant: 'for tenant',
            typedSlugHint: 'Confirm by typing the slug',
            slugMismatch: 'Must be exactly “{slug}”',
            extendUntilLabel: 'Extend until (date)',
            dateFutureError: 'Please pick a date in the future.',
            reasonLabel: 'Reason (required for the audit log, at least 5 characters)',
            reasonError: 'Please enter a reason with at least 5 characters.',
            mfaDescription:
                '{action} — tenant “{tenant}”. Enter the code from the authenticator app.',
            successNotify: '{action}: succeeded.',
            reactivateWithDeletion: {
                onItsDay:
                    "The tenant's deletion is planned for {day}. Without the suspension its data is deleted for good on that day, unless something else holds the deletion.",
                nextRun:
                    "The tenant's deletion has been due since {day}: once the suspension is lifted, the next run deletes its data for good, without another reminder.",
                stillHeld:
                    "The tenant's deletion has been due since {day} and stays halted once the suspension is lifted: {reasons}",
                begun: "The tenant's deletion has already begun; lifting the suspension changes nothing about it.",
                deleted:
                    "The tenant's data is already deleted; lifting the suspension changes nothing about it.",
                unreadable:
                    "Whether lifting the suspension lets the tenant's deletion go on could not be loaded. If its subscription has ended and the deletion day has come, the next run after that deletes its data for good.",
            },
        },
        subscriptions: {
            subtitle: 'The current state per tenant, as the application keeps it.',
            subtitleWithRegister:
                "The current state per tenant, as the application keeps it. Every contract concluded, former subscribers' and deleted tenants' included, is on the Contracts page.",
            columnEndsAt: 'Ends',
            loadFailed: 'The subscriptions could not be loaded.',
            statuses: {
                TRIAL: 'Trial',
                ACTIVE: 'Active',
                PAST_DUE: 'Payment overdue',
                CANCELED: 'Cancelled',
                PENDING_SALES: 'Waiting for sales',
            },
        },
        withoutContract: {
            pill: 'No contract',
            loadFailed: 'Which subscriptions run without a contract could not be loaded.',
            noticeOne: '{count} subscription runs without a contract',
            noticeMany: '{count} subscriptions run without a contract',
            noticeBody:
                'Without a contract nothing is charged. One is written when the subscriber confirms a plan change or an add-on, or when the application writes it.',
            onlyThese: 'Show only these',
        },
    },
);
