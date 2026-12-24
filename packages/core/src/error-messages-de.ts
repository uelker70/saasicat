// translation-catalogue: the German half of this file is German on purpose.
// German counterpart of `ERROR_MESSAGES_EN`, shipped so a German-speaking
// consumer needs no translation pass of its own. Same keys, same order, same
// placeholders — the keys because the shared `Record<PlatformErrorCode, string>`
// makes a missing or unknown one a compile error, the placeholders because
// `error-messages.test` compares them across locales.
//
// Tone follows the audience: end-user errors (registration, OTP, promo codes,
// plan selection, limits, bookings) are plain and polite. Admin and developer
// errors (catalog lifecycle, discovery, strict mode, module misconfiguration)
// stay precise and technical. Every sentence that addresses the reader says
// "Sie", the tenant's screens show these beside their own texts, and a test of
// `@saasicat/ui-vue-tenant` refuses one that says "du". Identifiers — class,
// field and module names, HTTP paths, SCREAMING_SNAKE_CASE values — are never
// translated.
//
// Pass it to `resolveErrorMessage` as the `defaults` argument.

import { FEATURE_NOT_LICENSED } from './upsell.types.js';

import type { PlatformErrorCode } from './error-codes.js';

export const ERROR_MESSAGES_DE: Record<PlatformErrorCode, string> = {
    // ── setup ──
    SETUP_DISABLED: '{envVar} ist nicht gesetzt — das Setup ist deaktiviert.',
    INVALID_SETUP_TOKEN: 'Das Setup-Token ist ungültig.',
    SETUP_ALREADY_DONE: 'Das Setup wurde bereits abgeschlossen.',
    INVALID_EMAIL: 'Das ist keine gültige E-Mail-Adresse.',
    EMAIL_EXISTS: 'Mit dieser E-Mail-Adresse gibt es bereits ein Konto.',
    // ── auth ──
    NOT_AUTHENTICATED: 'Nicht authentifiziert',
    NO_TENANT_ASSIGNED: 'Kein Mandant zugeordnet',
    TENANT_CONTEXT_MISSING:
        'Die Anfrage nennt nicht, für welchen Mandanten oder welchen Benutzer sie ist.',
    TENANT_ADMIN_REQUIRED: 'Diese Aktion erfordert die Rolle TENANT_ADMIN.',
    BILLING_PERMISSION_REQUIRED:
        'Dieser Teil der Abrechnung erfordert die Abrechnungs-Berechtigung.',
    SUPER_ADMIN_REQUIRED: 'Nur die Rolle SUPER_ADMIN ist zugelassen',
    MFA_NOT_SET_UP: 'Richten Sie MFA zuerst über die CLI ein.',
    MFA_REQUIRED: 'TOTP-Code im Header X-Mfa-Code erforderlich.',
    MFA_FAILED: 'Ungültiger TOTP-Code.',
    AUTH_GUARDS_NOT_CONFIGURED: 'TenantBillingModule.forRoot.authGuards ist nicht konfiguriert.',
    // ── catalog ──
    PLAN_HAS_DRAFTS:
        "Plan '{planKey}' hat noch {draftCount} offene Entwurfsversion(en). Verwerfen Sie sie zuerst (DELETE /admin/catalog/plan-versions/:id) oder veröffentlichen Sie sie.",
    PLAN_HAS_PUBLISHED_VERSIONS:
        "Plan '{planKey}' kann nicht {operation} werden — er hat {publishedCount} veröffentlichte Version(en) ({liveCount} live, {supersededCount} abgelöst). Bestehende Abonnements verweisen auf diese Versionen (Vertragsschutz P1), deshalb muss der Plan-Datensatz erhalten bleiben.",
    PLAN_HARD_DELETE_NOT_IMPLEMENTED:
        'Hard Delete ist im aktuellen Repository nicht implementiert. Implementieren Sie PlanRepository.hardDelete.',
    PLAN_VERSION_ALREADY_PUBLISHED:
        "PlanVersion '{versionId}' ist bereits veröffentlicht und wird weder erneut veröffentlicht noch verworfen.",
    PLAN_VERSION_NOT_EDITABLE:
        "PlanVersion '{versionId}' ist nicht bearbeitbar. Bearbeitbar sind nur Entwürfe sowie veröffentlichte Versionen, die letzte in der Kette sind, noch kein Abonnement binden und deren validFrom in der Zukunft liegt.",
    PLAN_VERSION_REGRESSION:
        'Diese Planversion ist regressiv (Feature entfernt / Quota gesenkt / Preis erhöht). Das Veröffentlichen erfordert ein ausdrückliches `forceRegressive: true` (Bestätigungsdialog in der UI mit MFA).',
    PLAN_VERSION_ZERO_PRICE:
        'Eine Planversion lässt sich nicht mit einem Preis von 0,00 veröffentlichen (Schutz vor Seed-Platzhaltern). Für bewusst kostenlose Sonderverträge setzen Sie allowZeroPrice.',
    PLAN_VERSION_DISCARD_NOT_IMPLEMENTED:
        'Das Verwerfen ist im aktuellen Repository nicht implementiert. Implementieren Sie PlanRepository.deletePlanVersionDraft.',
    PLAN_VERSION_NOT_PUBLISHED:
        "Die PlanVersion '{versionId}' ist nicht veröffentlicht und kann nicht beendet werden.",
    PLAN_VERSION_SUPERSEDED:
        "Die PlanVersion '{versionId}' wurde bereits von einer Nachfolgeversion abgelöst und kann nicht beendet werden.",
    PLAN_VERSION_VALID_FROM_REQUIRED:
        'validFrom muss beim Veröffentlichen gesetzt sein (am Entwurf oder im Publish-Aufruf)..',
    PLAN_VERSION_VALID_FROM_INVALID: "validFrom '{validFrom}' ist kein Tag (JJJJ-MM-TT)",
    PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS:
        'validFrom ({validFrom}) muss strikt nach dem validFrom der Vorgängerversion ({previousValidFrom}) liegen.',
    PLAN_VERSION_VALID_FROM_NOT_GAPLESS:
        'Der Vorgänger hat validUntil={previousValidUntil} — der Nachfolger muss lückenlos am Folgetag ({requiredValidFrom}) beginnen. Erhalten: {received}.',
    PLAN_VERSION_VALID_UNTIL_INVALID: "validUntil '{validUntil}' ist kein Tag (JJJJ-MM-TT)",
    PLAN_VERSION_VALID_UNTIL_BEFORE_FROM:
        'validUntil ({validUntil}) muss strikt nach validFrom ({validFrom}) liegen.',
    PLAN_TERMINATE_INVALID_DATE: 'endsAt ist kein gültiges Datum.',
    PLAN_TERMINATE_DATE_NOT_FUTURE: 'endsAt ({endsAt}) muss strikt in der Zukunft liegen.',
    PLAN_TERMINATE_NOT_IMPLEMENTED:
        'Das Beenden ist im aktuellen Repository nicht implementiert. Implementieren Sie PlanRepository.terminate.',
    PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES:
        'Abonnements ziehen noch auf Version {version} von {planKey} um. Sie kann frühestens am {date} enden.',
    PLAN_TERMINATE_WHILE_MOVES_OVERDUE:
        '{count} Abonnements sind über ihr Datum und ziehen noch auf Version {version} von {planKey} um. Sie kann erst enden, wenn sie umgezogen sind.',
    PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED:
        '{count} Abonnements wissen noch nicht, dass sie auf Version {version} von {planKey} umziehen. Sie kann erst enden, wenn sie es erfahren haben.',
    BUNDLE_VERSION_ALREADY_PUBLISHED:
        "BundleVersion '{versionId}' ist bereits veröffentlicht und wird weder erneut veröffentlicht noch verworfen.",
    BUNDLE_VERSION_NOT_EDITABLE:
        "BundleVersion '{versionId}' ist nicht bearbeitbar. Bearbeitbar sind nur Entwürfe sowie veröffentlichte Versionen, die letzte in der Kette sind, noch kein Abonnement binden und deren validFrom in der Zukunft liegt.",
    BUNDLE_VERSION_NOT_PUBLISHED:
        'Diese Version des Add-ons ist nicht veröffentlicht und lässt sich nicht buchen.',
    BUNDLE_VERSION_SUPERSEDED: 'Dieses Add-on wurde durch eine neuere Version abgelöst.',
    BUNDLE_VERSION_NOT_YET_ON_SALE:
        'Diese Version des Add-ons ist ab {validFrom} im Verkauf und kann vorher nicht gebucht werden.',
    BUNDLE_DELETED: 'Dieses Add-on wurde aus dem Katalog gelöscht und lässt sich nicht buchen.',
    BUNDLE_VERSION_REGRESSION:
        'Diese Bundle-Version ist regressiv (Feature entfernt / Quota gesenkt / Preis erhöht). Das Veröffentlichen erfordert ein ausdrückliches `forceRegressive: true` (Bestätigungsdialog in der UI mit MFA).',
    BUNDLE_VERSION_ZERO_PRICE:
        'Eine Bundle-Version lässt sich nicht mit einem ausdrücklichen Preis von 0,00 veröffentlichen (Schutz vor Seed-Platzhaltern). Kostenlose Bundles lassen Sie auf null, oder Sie setzen allowZeroPrice.',
    BUNDLE_VERSION_NO_PRICE:
        'Diese Bundle-Version kann ohne Preis nicht veröffentlicht werden: weder ein Grundpreis noch eine Plan-Überschreibung ergibt einen.',
    BUNDLE_VERSION_NOT_PRICED_FOR_PLAN:
        "Dieses Bundle wird dem Plan '{planKey}' angeboten, der {billingCycle} verkauft wird, und dafür ergibt sich kein {billingCycle} Preis — weder als Grundpreis noch als Plan-Überschreibung.",
    BUNDLE_VERSION_DISCARD_NOT_IMPLEMENTED:
        'Das Verwerfen ist im aktuellen Repository nicht implementiert. Implementieren Sie BundleRepository.deleteDraft.',
    BUNDLE_VERSION_VALID_FROM_REQUIRED:
        'Veröffentlichte Bundle-Versionen müssen ein validFrom behalten. Setzen Sie ein neues Datum in der Zukunft, oder bearbeiten Sie den Entwurf vor dem Veröffentlichen.',
    BUNDLE_VERSION_VALID_FROM_INVALID: "validFrom '{validFrom}' ist kein Tag (JJJJ-MM-TT)",
    BUNDLE_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS:
        'validFrom ({validFrom}) muss strikt nach dem validFrom der Vorgängerversion ({previousValidFrom}) liegen.',
    BUNDLE_VERSION_VALID_FROM_NOT_GAPLESS:
        'Der Vorgänger hat validUntil={previousValidUntil} — der Nachfolger muss lückenlos am Folgetag ({requiredValidFrom}) beginnen. Erhalten: {received}.',
    BUNDLE_VERSION_VALID_FROM_NOT_FUTURE:
        'validFrom ({validFrom}) muss bei einer veröffentlichten, aber zukünftigen Bundle-Version weiterhin in der Zukunft liegen.',
    BUNDLE_VERSION_VALID_UNTIL_INVALID: "validUntil '{validUntil}' ist kein Tag (JJJJ-MM-TT)",
    BUNDLE_VERSION_VALID_UNTIL_BEFORE_FROM:
        'validUntil ({validUntil}) muss strikt nach validFrom ({validFrom}) liegen.',
    STRICT_MODE_VIOLATIONS:
        'Die Strict-Mode-Prüfung hat eine Abweichung gegenüber dem Discovery-Snapshot gefunden.',
    PLAN_NOT_FOUND: "Plan '{planId}' nicht gefunden",
    PLAN_VERSION_NOT_FOUND: "PlanVersion '{versionId}' nicht gefunden",
    BUNDLE_NOT_FOUND: "Bundle '{bundleId}' nicht gefunden",
    BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING:
        '{count} Buchungen ziehen noch auf eine Version von {bundleKey} um, wie eine Stilllegung es ihnen mitgeteilt hat. Das Add-on lässt sich löschen, sobald sie umgezogen sind.',
    BUNDLE_VERSION_NOT_FOUND: "BundleVersion '{bundleVersionId}' nicht gefunden",
    FEATURE_NOT_FOUND: "Feature '{featureKey}' nicht gefunden",
    QUOTA_NOT_FOUND: "Quota '{quotaKey}' nicht gefunden",
    PROMOTION_NOT_FOUND: "Promotion '{promotionId}' nicht gefunden",
    PROMOTION_VALUE_INVALID:
        "Der Wert einer Aktion vom Typ '{type}' passt nicht zu ihrem Typ: ein Prozentsatz über 0 und höchstens 100, ein Betrag über 0, ein Einführungspreis ab 0 für eine ganze Zahl von Monaten oder eine ganze Zahl von Gratismonaten.",
    MARKETING_PROJECTION_NOT_FOUND: "MarketingProjection '{projectionId}' nicht gefunden",
    PLAN_ALREADY_EXISTS: "Plan '{planKey}' gibt es bereits",
    BUNDLE_ALREADY_EXISTS: "Bundle '{bundleKey}' gibt es bereits",
    MARKETING_PROJECTION_ALREADY_EXISTS:
        'Für {targetType}/{targetVersionId}/{locale} gibt es bereits eine Marketing-Projektion — bearbeiten Sie sie per PATCH',
    PLAN_DRAFT_ALREADY_EXISTS:
        "Plan '{planKey}' hat bereits die Entwurfsversion v{draftVersion}; veröffentlichen oder verwerfen Sie sie zuerst",
    BUNDLE_DRAFT_ALREADY_EXISTS:
        "Bundle '{bundleKey}' hat bereits die Entwurfsversion v{draftVersion}; veröffentlichen oder verwerfen Sie sie zuerst",
    QUOTA_NOT_IN_DISCOVERY_SNAPSHOT:
        "Quota '{quotaKey}' steht nicht im Discovery-Snapshot — eine Quota, die im Code nicht deklariert ist, lässt sich nicht freigeben",
    DISCOVERY_STATUS_TRANSITION_INVALID: "Der Übergang '{from}' → '{to}' ist nicht erlaubt",
    DISCOVERY_NOT_INITIALIZED:
        'Die Freigabe braucht einen Discovery-Snapshot — Discovery ist nicht initialisiert (#25)',
    // ── catalogue import ──
    PLAN_CATALOG_UNREADABLE:
        'Diese Datei ist kein Plankatalog — sie ließ sich nicht als einer lesen. Prüfen Sie, ob es die YAML-Datei ist, in der Ihre App ihre Pläne deklariert.',
    PLAN_CATALOG_INVALID: 'Der Plankatalog wurde gelesen und dann abgelehnt: {message}',
    // ── billing ──
    BUNDLE_ALREADY_SUBSCRIBED: 'Dieses Add-on ist für dieses Abonnement bereits gebucht.',
    BUNDLE_INCOMPATIBLE_WITH_PLAN:
        'Dieses Bundle kann im Plan {planKey} nicht gebucht werden. Buchbar ist es in: {allowedPlanKeys}.',
    BUNDLE_NOT_SELF_SERVICE:
        'Dieses Add-on wird nur über einen Sondervertrag freigeschaltet. Bitte wenden Sie sich an die Vertragsverwaltung.',
    BUNDLE_CYCLE_EXCEEDS_PLAN:
        'Ein jährlich abgerechnetes Bundle passt nicht zu einem monatlich abgerechneten Plan: es wäre an jedem Tag gebunden, an dem der Plan enden kann.',
    BUNDLE_NOT_PRICED_FOR_THIS_PLAN:
        'Für dieses Bundle ist im Plan {planKey} in diesem Abrechnungsrhythmus kein Preis hinterlegt, es kann hier deshalb nicht gebucht werden.',
    BUNDLE_ALREADY_COVERED:
        'Alle Funktionen von {bundleName} sind schon in {coveredBy} enthalten. Mit der Buchung würden Sie sie doppelt bezahlen.',
    BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN:
        'Dieses Bundle kann nicht im Plan {planKey} laufen, in den das Abonnement mit Wirkung ab {from} wechselt.',
    BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE:
        'Ein jährlich abgerechnetes Bundle kann nicht neben der monatlichen Abrechnung laufen, auf die das Abonnement mit Wirkung ab {from} wechselt.',
    BUNDLE_COVERED_ON_UPCOMING_PLAN:
        'Ab {from}, wenn Ihr Abonnement wechselt, sind alle Funktionen von {bundleName} in {coveredBy} enthalten. Mit der Buchung würden Sie sie doppelt bezahlen.',
    SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED: 'Diese Zusatzbuchung ist bereits gekündigt.',
    SUBSCRIPTION_BUNDLE_VERSION_MOVED:
        'Diese Zusatzbuchung ist inzwischen auf eine andere Version gewechselt, oder ihr Versionswechsel hat sich geändert; sie wurde deshalb nicht beendet.',
    SUBSCRIPTION_BUNDLE_NOT_CANCELLED:
        "SubscriptionBundle '{subscriptionBundleId}' ist nicht gekündigt.",
    SUBSCRIPTION_BUNDLE_CANCELLATION_EFFECTIVE:
        'Die Kündigung ist bereits wirksam — buchen Sie das Bundle einfach neu.',
    SUBSCRIPTION_NOT_FOUND: 'Kein Abonnement für Mandant {tenantId}',
    SUBSCRIPTION_TENANT_MISMATCH: 'Das Abonnement gehört nicht zu diesem Mandanten',
    SUBSCRIPTION_BUNDLE_NOT_FOUND: "SubscriptionBundle '{subscriptionBundleId}' nicht gefunden",
    TENANT_NOT_FOUND: 'Mandant {slug} nicht gefunden',
    NO_ACTIVE_PLAN_VERSION: 'Zum {asOf} ist keine Version des Plans {planId} im Verkauf.',
    BOUND_PLAN_VERSION_UNREADABLE:
        'Die Planversion, an die dieses Abonnement gebunden ist ({planVersionId}), ist für den Plan "{planKey}" nicht lesbar; deshalb kann kein Wechsel berechnet werden.',
    PLAN_NOT_IN_CATALOG: 'Plan "{planKey}" steht nicht im Katalog',
    PLAN_NOT_SELF_SERVICE:
        '{planName} wird nur über einen Sondervertrag freigeschaltet. Bitte wenden Sie sich an die Vertragsverwaltung.',
    PLAN_NOT_SOLD_IN_CYCLE:
        '{planName} hat für diesen Abrechnungsrhythmus keinen Preis und kann darin nicht gebucht werden.',
    PLAN_CHANGE_BLOCKED: 'Der Planwechsel ist gesperrt.',
    SUBSCRIPTION_CHANGED:
        'Dieses Abonnement hat sich geändert, während die Anfrage entschieden wurde. Bitte laden Sie es neu.',
    NO_SUBSCRIPTION: 'Dieser Mandant hat kein Abonnement, das gekündigt werden kann.',
    CANCELLATION_TERMS_CHANGED:
        'Die Kündigung hat sich seit der Anzeige geändert. Bitte prüfen Sie sie erneut, bevor Sie sie bestätigen.',
    VERSION_OFFER_CHANGED:
        'Das Angebot hat sich seit der Anzeige geändert. Bitte sehen Sie sich das aktuelle an, bevor Sie wechseln.',
    PLAN_CHANGE_QUOTE_CHANGED:
        'Dieser Plan hat sich seit der Anzeige geändert. Bitte sehen Sie ihn sich noch einmal an, bevor Sie wechseln.',
    PLAN_CHANGE_VERSION_NOT_NAMED:
        'Ein Planwechsel muss die Version nennen, die seine Vorschau gezeigt hat.',
    VERSION_SWITCH_AFTER_CANCELLATION:
        'Dieses Abonnement endet, bevor diese Version wirksam würde. Ein Wechsel dorthin ist nicht möglich.',
    VERSION_ENDS_BEFORE_SWITCH:
        'Diese Version wird nicht mehr verkauft, bevor sie wirksam würde. Ein Wechsel dorthin ist nicht möglich.',
    PLAN_CHANGE_CONTRACT_NOT_WRITTEN:
        'Der Vertrag für diesen Wechsel konnte nicht geschrieben werden, deshalb wurde nichts geändert. Bitte versuchen Sie es später erneut.',
    PLAN_CHANGE_STANDS_WITHOUT_CONTRACT:
        'Der Wechsel wurde vorgenommen, sein Vertrag konnte aber noch nicht geschrieben werden. Sie müssen ihn nicht erneut vornehmen.',
    RETIREMENT_TERMS_NOT_CONFIRMED:
        'Eine Version für laufende Abonnements stillzulegen, braucht eine Klausel in Ihren AGB. Setzen Sie tenantBilling.orderlyRetirement.termsConfirmed in config/saas.yaml, sobald sie sie enthalten.',
    RETIREMENT_VERSION_ON_SALE:
        'Version {version} von {planKey} wird noch verkauft. Beenden Sie zuerst ihren Verkauf, damit sie nach der Ankündigung niemand mehr bucht.',
    RETIREMENT_REPLACEMENT_NOT_ON_SALE:
        'Version {version} von {planKey} wird nicht verkauft. Abonnements können nicht auf ihr weiterlaufen.',
    RETIREMENT_REPLACEMENT_NOT_SOLD_IN_RHYTHM:
        '{count} dieser Abonnements werden in einem Rhythmus abgerechnet, für den Version {version} von {planKey} keinen Preis hat. Sie können nicht auf ihr weiterlaufen.',
    RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES:
        '{count} dieser Abonnements halten ein Bundle, das in Version {version} von {planKey} nicht laufen kann. Sie können nicht auf ihr weiterlaufen.',
    RETIREMENT_REPLACEMENT_ENDS_ADD_ONS:
        '{count} dieser Abonnements halten ein Add-on, das Version {version} von {planKey} ganz enthält; es endet am Datum.',
    RETIREMENT_REPLACEMENT_IS_RETIRED: 'Eine Version kann nicht ihr eigener Ersatz sein.',
    RETIREMENT_NOTHING_AFFECTED:
        'Kein laufendes Abonnement nutzt Version {version} von {planKey}. Es gibt niemanden zu benachrichtigen.',
    RETIREMENT_WITHIN_TWELVE_MONTHS:
        '{count} dieser Abonnements waren in den letzten zwölf Monaten schon von einer Stilllegung betroffen. Ein Abonnement ist höchstens einmal im Jahr betroffen.',
    RETIREMENT_PREVIEW_CHANGED:
        'Die Abonnements, die diese Stilllegung betrifft, haben sich seit der Anzeige geändert. Sehen Sie sie sich noch einmal an, bevor Sie sie ankündigen.',
    BUNDLE_RETIREMENT_VERSION_ON_SALE:
        'Version {version} von {bundleKey} wird noch verkauft. Veröffentlichen Sie die Version, die sie ersetzt, und legen Sie diese still, sobald ihr Verkauf geendet hat, damit sie nach der Ankündigung niemand mehr bucht.',
    BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE:
        'Version {version} von {bundleKey} wird nicht verkauft. Buchungen können nicht auf ihr weiterlaufen.',
    BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE:
        'Der Ersatz ist eine Version von {replacementBundleKey}, nicht von {bundleKey}. Eine Buchung läuft auf einer Version ihres eigenen Add-ons weiter.',
    BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN:
        '{count} dieser Buchungen laufen neben einem Plan, neben dem Version {version} von {bundleKey} nicht laufen kann. Sie können nicht auf ihr weiterlaufen.',
    BUNDLE_RETIREMENT_REPLACEMENT_COVERED:
        '{count} dieser Buchungen laufen neben einem Plan oder Add-ons, die alle Funktionen von Version {version} von {bundleKey} schon enthalten. Auf ihr würden sie sie doppelt bezahlen.',
    BUNDLE_RETIREMENT_NOTHING_AFFECTED:
        'Keine laufende Buchung nutzt Version {version} von {bundleKey}. Es gibt niemanden zu benachrichtigen.',
    BUNDLE_RETIREMENT_REINSTATE_REFUSED:
        'Version {version} von {bundleKey} wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Buchen Sie Version {replacementVersion} ab dem {bookableFrom}, wenn diese Buchung beendet ist.',
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN:
        'Version {version} von {bundleKey} wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Version {replacementVersion}, die sie ersetzt, kann neben Ihrem Paket oder einem Paket, zu dem Ihr Abonnement wechselt, nicht laufen.',
    BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED:
        'Version {version} von {bundleKey} wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Ihr Paket und Ihre Add-ons enthalten schon alle Funktionen von Version {replacementVersion}, die sie ersetzt.',
    BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS:
        'Version {version} von {bundleKey} wird stillgelegt, und diese Buchung endet, bevor sie umziehen würde. Ihr Abonnement endet bis dahin ebenfalls.',
    BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES:
        '{bundleName} zieht am {date} auf seine neue Version um, und Ihr Paket ändert sich vorher. Der Preis, den ein Wechsel halten würde, steht deshalb noch nicht fest. Wechseln Sie, sobald Ihr Paket gewechselt hat, oder lassen Sie es an diesem Tag umziehen.',
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED:
        'Alle Funktionen der neuen Version von {bundleName} sind schon in {coveredBy} enthalten; mit dem Wechsel würden Sie sie doppelt bezahlen. Sie müssen nichts tun: Am {date} wird das neu geprüft, und {bundleName} endet dann, statt umzuziehen, sofern Ihr Paket und Ihre anderen Add-ons es weiterhin enthalten. Sie können es auch früher kündigen.',
    BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA:
        'Alle Funktionen der neuen Version von {bundleName} sind schon in {coveredBy} enthalten; mit dem Wechsel würden Sie sie doppelt bezahlen. Am {date} zieht es trotzdem auf die neue Version um, weil es Ihre Kontingente erweitert: Kündigen Sie {bundleName}, wenn Sie diese nicht brauchen.',
    BUNDLE_VERSION_OFFER_CHANGED:
        'Das Angebot hat sich seit der Anzeige geändert. Bitte sehen Sie sich das aktuelle an, bevor Sie wechseln.',
    FEATURE_WITHDRAWAL_UNAVAILABLE:
        'Ein Feature zurückzuziehen ist hier nicht möglich: Die Speicher können nicht alle auflisten, die ein Rückzug erreicht.',
    FEATURE_WITHDRAWAL_FEATURE_UNKNOWN: 'Der Katalog kennt kein Feature {featureKey}.',
    FEATURE_WITHDRAWAL_DATE_IN_PAST:
        'Ein Feature wird ab jetzt oder ab einem späteren Datum zurückgezogen, nie ab einem vergangenen.',
    FEATURE_WITHDRAWAL_OPEN:
        '{featureKey} ist bereits zurückgezogen, und dieser Rückzug ist nicht aufgehoben. Heben Sie ihn auf, bevor Sie einen weiteren ankündigen.',
    FEATURE_WITHDRAWAL_OVERLAPS:
        '{featureKey} ist bis zum {date} zurückgezogen. Ein weiterer Rückzug kann frühestens an diesem Tag beginnen.',
    FEATURE_WITHDRAWAL_REDUCTION_NOT_REACHED:
        'Die Minderung für {key} bei Abrechnung {billingCycle} betrifft nichts, was dieser Rückzug erreicht.',
    FEATURE_WITHDRAWAL_REDUCTION_NAMED_TWICE:
        'Die Minderung für {key} bei Abrechnung {billingCycle} ist doppelt angegeben.',
    FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE:
        'Die Minderung für {key} bei Abrechnung {billingCycle} ist höher als der niedrigste Preis, den sie mindert: {price}.',
    FEATURE_WITHDRAWAL_PREVIEW_CHANGED:
        'Die Abonnements, die dieser Rückzug erreicht, haben sich seit der Anzeige geändert. Sehen Sie sie erneut an, bevor Sie ihn ankündigen.',
    FEATURE_WITHDRAWAL_NOT_FOUND: 'Rückzug {withdrawalId} nicht gefunden.',
    FEATURE_WITHDRAWAL_ALREADY_LIFTED: 'Dieser Rückzug ist bereits aufgehoben, ab dem {date}.',
    FEATURE_WITHDRAWAL_NOT_TOLD_YET:
        'Über diesen Rückzug ist noch niemand informiert, und er wird nicht aufgehoben, bevor das geschehen ist. Versuchen Sie es gleich noch einmal.',
    FEATURE_WITHDRAWAL_LIFT_IN_PAST:
        'Ein Rückzug wird ab jetzt oder ab einem späteren Datum aufgehoben, nie ab einem vergangenen.',
    FEATURE_WITHDRAWAL_NOT_IN_EFFECT:
        '{featureKey} ist gerade nicht zurückgezogen. Deshalb kann nichts sofort beendet werden.',
    FEATURE_WITHDRAWAL_DOES_NOT_REACH:
        'Dieser Rückzug betrifft Ihr Abonnement nicht, oder diese Buchung nicht mehr.',
    FEATURE_WITHDRAWAL_ALREADY_ENDED: 'Das ist bereits beendet.',
    FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED:
        'Ihre Kündigung ist erfasst und kann hier nicht vorgezogen werden: Es läuft bis {lastDay}, und bis dahin gilt die Minderung.',
    FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN:
        'Der Vertrag ohne dieses Add-on konnte nicht geschrieben werden, deshalb wurde es nicht beendet. Bitte versuchen Sie es später erneut.',
    RETIREMENT_SWITCH_NOT_PENDING:
        'Für Ihre Version steht keine Einstellung mehr bevor. Es gibt nichts, wohin Sie wechseln könnten.',
    RETIREMENT_SWITCH_IN_TRIAL: 'Der Wechsel ist möglich, sobald Ihre Testphase endet.',
    RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW:
        '{bundleName} kann im Paket {planName} nicht laufen und läuft frühestens bis {lastDay}. Ist es gekündigt, ist der Wechsel ab dem {until} möglich.',
    RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW:
        '{bundleName} läuft ab dem {from} auf Version {version} weiter, die im Paket {planName} nicht laufen kann. Ist es gekündigt, ist der Wechsel möglich.',
    RETIREMENT_SWITCH_NOT_OPEN:
        'Dieses Abonnement kann gerade nicht wechseln: Eine Änderung ist geplant, es ist beendet, oder sein Paket gilt für einen Sondervertrag.',
    RETIREMENT_SWITCH_CHANGED:
        'Die Einstellung hat sich seit der Anzeige geändert. Sehen Sie sie sich noch einmal an, bevor Sie wechseln.',
    SUBSCRIPTION_ENDED: 'Dieses Abonnement ist beendet und lässt sich nicht mehr ändern.',
    SUBSCRIPTION_CONCLUDED_FROM_OFFER:
        'Dieses Abonnement wurde über ein Angebot abgeschlossen; das Onboarding setzt sein Paket deshalb nicht erneut. Ändern Sie das Paket auf der Paketseite.',
    TRIAL_NOT_RUN_OUT:
        'Hier ist keine abgelaufene, nicht gekaufte Testphase zu beenden: Sie läuft noch, und ein späterer Aufruf beendet sie, sobald sie abgelaufen ist; oder sie wurde umgewandelt oder endete auf anderem Weg, und dann wird ein Ende von selbst festgehalten.',
    TRIAL_STILL_RUNNING:
        'Diese Testphase läuft noch. Sie lässt sich in ein bezahltes Abonnement umwandeln, sobald sie beendet ist.',
    TRIAL_CANCELLED:
        'Diese Testphase wurde gekündigt und wird deshalb nicht in ein bezahltes Abonnement umgewandelt.',
    SUBSCRIPTION_IS_NO_TRIAL: 'Dieses Abonnement ist keine Testphase; es gibt nichts umzuwandeln.',
    TRIAL_CONVERSION_START_OUT_OF_RANGE:
        'Die bezahlte Zeit beginnt frühestens mit dem Ende der Testphase und spätestens jetzt.',
    TRIAL_CONTRACT_NOT_BEGUN:
        'Der für dieses Abonnement geschlossene Vertrag hat noch nicht begonnen. Ab seinem Beginn lässt sich die Testphase umwandeln.',
    TRIAL_CONTRACT_ENDED:
        'Der Vertrag dieses Abonnements hat seit dem Ende der Testphase geendet, und keiner läuft. Die Testphase lässt sich ab dem Ende des Vertrags umwandeln, wenn es als Beginn der bezahlten Zeit (`from`) genannt wird.',
    PLAN_LOCKED:
        'Aktiver Sondervertrag {planName} — für einen Paketwechsel wenden Sie sich bitte an die Vertragsverwaltung.',
    QUOTA_OVER_TARGET:
        'Aktuelle Nutzung {used} überschreitet das Limit von {targetMax} ({quotaKey}), das Sie mit dem Paket {planName} hätten. Bitte zuerst die Nutzung reduzieren.',
    FEATURE_LOST:
        'Beim Wechsel verlieren Sie den Zugriff auf eine Funktion. Vorhandene Daten bleiben erhalten und werden nie gelöscht — ein späteres Upgrade schaltet sie wieder frei.',
    FEATURES_LOST:
        'Beim Wechsel verlieren Sie den Zugriff auf {count} Funktionen. Vorhandene Daten bleiben erhalten und werden nie gelöscht — ein späteres Upgrade schaltet sie wieder frei.',
    NO_CHANGE: 'Zielpaket und Abrechnungsrhythmus entsprechen bereits dem aktuellen Stand.',
    CANCELLATION_LOCKS_THE_CYCLE:
        'Dieses Abonnement ist gekündigt, sein Abrechnungsrhythmus kann daher nicht wechseln. Das Paket schon — behalten Sie den aktuellen Rhythmus, um es heute zu wechseln.',
    ADD_ON_ENDS_WITH_CHANGE:
        '{bundleName} ist in {coveredBy} enthalten. Ihr Add-on endet mit diesem Wechsel, und {creditNet} {currency} des schon Bezahlten rechnen wir Ihnen an.',
    ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT:
        '{bundleName} ist in {coveredBy} enthalten, deshalb endet Ihr Add-on mit diesem Wechsel.',
    ADD_ON_ENDS_WITH_BOOKING:
        '{coveredBy} enthält alle Funktionen von {bundleName}. {bundleName} endet mit dieser Buchung, und {creditNet} {currency} des schon Bezahlten rechnen wir Ihnen an.',
    ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT:
        '{coveredBy} enthält alle Funktionen von {bundleName}, deshalb endet {bundleName} mit dieser Buchung.',
    ADD_ON_OVERLAPS_UNTIL:
        '{bundleName} ist gekündigt und läuft bis {lastDay}; bis dahin bezahlen Sie seine Funktionen doppelt, einmal in {coveredBy}.',
    ADD_ON_ENDS_AT_SCHEDULED_CHANGE:
        '{coveredBy} enthält alle Funktionen von {bundleName}; {bundleName} endet deshalb am {date}, wenn der Wechsel wirksam wird.',
    ADD_ON_FEATURES_IN_PLAN:
        '{coveredBy} enthält bereits alle Funktionen von {bundleName}. {bundleName} läuft wegen seines Kontingents weiter.',
    CYCLE_SHORTENS_AT_TERM_END:
        'Ein monatlich abgerechnetes {planName} kann nicht innerhalb der laufenden Jahreslaufzeit beginnen. Das Upgrade greift zum Ende dieser Laufzeit; wer es sofort möchte, behält den jährlichen Rhythmus.',
    BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE:
        '{bundleName} wird jährlich abgerechnet und läuft frühestens bis {lastDay}; ein monatlich abgerechnetes Paket kann es nicht tragen. Ist es gekündigt, geht ein Wechsel durch, der am {until} oder später wirksam wird — oder behalten Sie den jährlichen Rhythmus.',
    BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN:
        '{bundleName} kann im Paket {planName} nicht laufen und läuft frühestens bis {lastDay}. Ist es gekündigt, geht ein Wechsel durch, der am {until} oder später wirksam wird — oder wählen Sie ein anderes Paket.',
    BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN:
        '{bundleName} läuft ab dem {from} auf Version {version} weiter, die im Paket {planName} nicht laufen kann. Kündigen Sie es, dann geht der Wechsel durch — oder wählen Sie ein anderes Paket.',
    REDUNDANT_FEATURES:
        'Der Plan oder ein anderes gebuchtes Bundle enthält bereits {count} der Funktionen aus diesem Bundle — mit der Buchung werden sie doppelt bezahlt.',
    MINIMUM_TERM_BINDS:
        'Die Mindestlaufzeit reicht über das Ende der Periode hinaus — die Kündigung wird erst zum Ende der Mindestlaufzeit wirksam.',
    BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED:
        'Das Bundle setzt [{features}] voraus — weder im Plan noch in den aktiven Bundles vorhanden.',
    ONBOARDING_CREATE_FAILED:
        'Das Konto konnte nicht angelegt werden. Bitte versuchen Sie es noch einmal.',
    ONBOARDING_PROMO_NOT_AVAILABLE:
        'Ihr Paket ist aktiv, aber der Code {promoCode} wurde nicht eingelöst: Codes lassen sich hier zurzeit nicht einlösen.',
    ONBOARDING_PROMO_NOT_REDEEMED:
        'Ihr Paket ist aktiv, aber der Code {promoCode} konnte nicht eingelöst werden. Bitte wenden Sie sich an den Support.',
    ONBOARDING_ADD_ON_RUNS_ON:
        '{bundleName} ist jetzt in Ihrem Paket enthalten, wurde aber geändert, während das Paket aktiviert wurde. Das Add-on läuft daneben weiter; kündigen Sie es, wenn Sie es nicht mehr brauchen.',
    ONBOARDING_ADD_ONS_NOT_AVAILABLE:
        'Ihr Paket ist aktiv, aber die gewählten Add-ons wurden nicht gebucht: Add-ons lassen sich hier zurzeit nicht buchen.',
    ONBOARDING_ADD_ON_MOVED_MEANWHILE:
        '{bundleName} wurde nicht gebucht: Ein Add-on, das darin enthalten ist, hat sich in der Zwischenzeit geändert. Bitte buchen Sie es noch einmal.',
    ONBOARDING_ADD_ON_NOT_WRITTEN:
        '{bundleName} wurde wegen eines technischen Fehlers nicht gebucht. Bitte buchen Sie es noch einmal.',
    BUNDLE_PREVIEW_ARGUMENT_AMBIGUOUS:
        'Genau eines von bundleVersionId (Vorschau fürs Buchen) oder subscriptionBundleId (Vorschau fürs Kündigen) muss angegeben sein.',
    SUBSCRIPTION_PK_MISSING:
        'Der Adapter hat einen SubscriptionUsageRecord ohne id geliefert. Bitte den Primärschlüssel der Subscription durchreichen (siehe SubscriptionUsageRecord.id).',
    LIMIT_EXCEEDED: 'Das Limit für {dimension} ist erreicht: {used} von {max}.',
    QUOTA_DIMENSION_UNKNOWN: 'Unbekannte Quota-Dimension "{dimension}".',
    // ── promo ──
    PROMO_CODE_NOT_FOUND: 'Code nicht gefunden',
    PROMO_CODE_ALREADY_EXISTS:
        'Diesen Code gibt es bereits, oder ein gelöschter Code trägt ihn; ein gelöschter Code behält seinen Namen.',
    PROMO_CODE_HAS_REDEMPTIONS:
        'Der Code wurde bereits eingelöst oder ist für einen laufenden Checkout reserviert — er lässt sich nicht per Soft-Delete entfernen. Pausieren Sie ihn stattdessen.',
    PROMO_CODE_NOT_REDEEMABLE: 'Der Code lässt sich nicht einlösen: {reason}',
    PROMO_CODE_FORMAT_INVALID:
        'Der Code darf nur Großbuchstaben, Ziffern, "-" und "_" enthalten (4–32 Zeichen).',
    PROMO_PERCENT_OUT_OF_RANGE: 'Der Prozentwert muss zwischen 0 und 100 liegen.',
    PROMO_AMOUNT_NOT_POSITIVE: 'Der Betrag muss positiv sein.',
    PROMO_ONE_OFF_WITH_DURATION: 'Ein einmaliger Rabatt darf keine Laufzeit haben.',
    PROMO_DURATION_INVALID: 'Ungültige Laufzeit (höchstens 24 Monate oder Abrechnungsperioden).',
    PROMO_VALIDITY_WINDOW_INVALID: 'Ungültiger Gültigkeitszeitraum.',
    PROMO_PLAN_NOT_DISCOUNTABLE: 'Der {plan}-Plan lässt sich nicht rabattieren.',
    PROMO_MIN_AMOUNT_NOT_POSITIVE: 'Der Mindest-Bruttobetrag des Plans muss positiv sein.',
    PROMO_WOULD_PRODUCE_ZERO_INVOICE:
        'Bei absoluten Beträgen muss der Rabatt unter dem niedrigsten anwendbaren Planpreis bleiben, oder allowZeroInvoice muss aktiviert sein.',
    PROMO_MAX_REDEMPTIONS_LOWERED: 'maxRedemptions lässt sich nicht senken.',
    // ── contract ──
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED:
        'Der Vertrag nennt in {field} {stated} %, der Steueradapter entscheidet {decided} %.',
    CONTRACT_CONFIRMATION_CHANGED:
        'Die Bestätigung des Vertrags {contractId} weicht von der festgehaltenen oder archivierten ab ({rendered} statt {recorded}); die erste bleibt, und der nächste Lauf klärt, welche der Vertrag behält.',
    CONTRACT_CONFIRMATION_MISMATCH:
        'Die archivierte Bestätigung des Vertrags {contractId} passt nicht zur beim Rendern festgehaltenen Prüfsumme und wird nicht herausgegeben.',
    CONTRACT_CONFIRMATION_NOT_ARCHIVED:
        'Für den Vertrag {contractId} ist keine Bestätigung archiviert: Er wurde vor den Bestätigungen geschlossen, oder seine Bestätigung wird noch erstellt.',
    CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED:
        'Der Vertrag {contractId} sagt nicht, wer seine Parteien beim Schreiben waren – eine Migration hat sie übernommen, oder er nennt keinen Aussteller –, deshalb wird er nicht bestätigt.',
    CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL:
        'Der Vertragspartner {subscriberId} hat keine Rechnungs-E-Mail; seine Vertragsbestätigung wird versendet, sobald eine eingetragen ist.',
    CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED:
        'Die AGB der Version {version}, die der Vertrag {contractId} festhält, liegen nicht im Archiv; seine Bestätigung wird ohne sie nicht versendet.',
    SUBSCRIPTION_INVOICE_CHARGE_INVOICED:
        "Die Forderung '{chargeId}' steht bereits auf einer Rechnung.",
    SUBSCRIPTION_INVOICE_ALREADY_CANCELLED:
        'Die Rechnung {number} ist bereits storniert. Wurde sie ersetzt, wird ein Fehler in ihrer Ersatzrechnung korrigiert, indem die Ersatzrechnung storniert wird.',
    SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED:
        'Die Rechnung {number} kann erst storniert werden, wenn ihr Dokument archiviert ist.',
    SUBSCRIPTION_INVOICE_IS_CANCELLATION:
        'Die Rechnung {number} ist eine Stornorechnung und wird selbst nicht storniert.',
    SUBSCRIPTION_INVOICE_STATES_A_CREDIT:
        'Die Rechnung {number} weist ein Guthaben aus, das dem Vertragspartner bei ihrer Ausstellung gutgeschrieben wurde; sie wird nicht storniert.',
    SUBSCRIPTION_INVOICE_LINE_UNKNOWN: 'Die Rechnung {number} hat keine Position {position}.',
    SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE:
        'Die Stornierung der Rechnung {number} nennt die Position {position} zweimal.',
    SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE:
        'Die Position {position} der Rechnung {number} fordert nichts – ein Rabatt, eine Gutschrift oder eine Korrektur. Ein Rabatt folgt dem, was er reduziert hat.',
    SUBSCRIPTION_INVOICE_LINE_OWED_INVALID:
        'Was von der Position {position} der Rechnung {number} noch geschuldet ist, liegt bei mindestens null und unter den {standsAt}, auf denen sie steht, in ganzen Cent, nicht bei {owed}. Eine voll geschuldete Position wird nicht genannt.',
    SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT:
        'So korrigiert, würde die Ersatzrechnung der Rechnung {number} weniger als nichts fordern ({totalGross}). Eine Ersatzrechnung fordert etwas, oder es gibt keine.',
    SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS:
        'Die Akte des Vertragspartners nennt keine Rechnungs-E-Mail: Nennen Sie eine Adresse, an die die Stornierung der Rechnung {number} geht, und ihre Ersatzrechnung, wo es eine gibt.',
    SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID:
        'Die Adresse, an die die Stornierung der Rechnung {number} gehen soll, und ihre Ersatzrechnung, wo es eine gibt, ist keine E-Mail-Adresse.',
    SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID:
        'Die Stornierung der Rechnung {number} braucht einen Grund in einer Zeile mit höchstens {max} Zeichen, den beide Rechnungen nennen.',
    SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED:
        'Was die Stornierung der Rechnung {number} schreibt, hat sich seit der Vorschau geändert. Prüfen Sie sie erneut, bevor Sie stornieren.',
    SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED:
        'Die Rechnung {number} wurde während der Stornierung zweimal durch eine Zusammenführung einem anderen Vertragspartner zugeordnet. Es wurde nichts geschrieben; stornieren Sie sie erneut.',
    SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF:
        'Von der Rechnung {number} sind {amount} ausgebucht ({day}). Eine ausgebuchte Rechnung wird nicht storniert.',
    SUBSCRIPTION_INVOICE_OWES_NOTHING:
        'Die Rechnung {number} schuldet nichts, was noch verfolgt wird: Sie ist bezahlt, storniert, eine Stornorechnung, weist ein Guthaben aus oder ist ganz ausgebucht. Es wurde nichts veranlasst.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID:
        'Das Ausbuchen der Rechnung {number} braucht einen Grund in einer Zeile mit höchstens {max} Zeichen, den ihre Akte behält.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE:
        'Der Vertragspartner der Rechnung {number} hat einen aktiven Mandanten. Eine Rechnung wird eingezogen, solange ihr Vertragspartner Kunde ist, und erst danach ausgebucht.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY:
        'Die Löschung eines Mandanten des Vertragspartners der Rechnung {number} hat begonnen und ist nicht abgeschlossen. Führen Sie die Löschung zu Ende, dann buchen Sie die Rechnung aus.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY:
        'Ein Einzug der Rechnung {number} oder einer Rechnung, die sie ersetzt hat, ist unterwegs. Buchen Sie sie aus, sobald das Gateway geantwortet hat.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY:
        'Eine Zahlung über einen Zahlungslink für die Rechnung {number} oder für eine Rechnung, die sie ersetzt hat, ist unterwegs. Buchen Sie sie nur aus, wenn das Gateway meldet, dass die Zahlung gescheitert ist.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE:
        'Ein Zahlungslink der Rechnung {number} ist bis einschließlich {through} nutzbar. Buchen Sie die Rechnung nach diesem Tag aus.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN:
        'Auf der Zahlungsseite der Rechnung {number} oder einer Rechnung, die sie ersetzt hat, kann noch bis einschließlich {through} gezahlt werden. Buchen Sie die Rechnung aus, sobald die Seite abgelaufen ist.',
    SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED:
        'Die Rechnung {number} schuldet jetzt {owed}, nicht den angezeigten Betrag. Prüfen Sie sie erneut, bevor Sie sie ausbuchen.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE:
        'Der Vertragspartner der Rechnung {number} hat einen aktiven Mandanten, der sie in seinem Abrechnungsbereich bezahlen kann. Einen Zahlungslink senden Sie erst, wenn es keinen mehr gibt.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY:
        'Die Löschung eines Mandanten des Vertragspartners der Rechnung {number} hat begonnen und ist nicht abgeschlossen. Führen Sie die Löschung zu Ende, dann senden Sie den Zahlungslink.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY:
        'Eine Zahlung für die Rechnung {number} oder für eine Rechnung, die sie ersetzt hat, ist unterwegs. Senden Sie einen Zahlungslink nur, wenn das Gateway meldet, dass sie gescheitert ist.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS:
        'Es gibt keine E-Mail-Adresse, an die ein Zahlungslink der Rechnung {number} gehen kann: Die Akte des Vertragspartners nennt keine Rechnungs-E-Mail. Schreiben Sie dem Vertragspartner stattdessen an die Anschrift auf der Rechnung.',
    SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY:
        'Die Rechnung {number} lautet auf {currency}, und das Konto des Zahlungsanbieters nimmt {accountCurrency}. Sie lässt sich nicht über einen Zahlungslink bezahlen.',
    PAYMENT_LINK_NOT_SENT:
        'Der Zahlungslink der Rechnung {number} konnte nicht gesendet werden. Senden Sie ihn noch einmal; dabei geht ein neuer Link hinaus.',
    SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE:
        'Der Rechnung fehlt, was der Steueradapter {adapter} verlangt: {missing}. Sie wird ausgestellt, sobald es ergänzt ist.',
    SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED:
        'Der Vertrag {contractId} sagt nicht, wer seine Parteien bei Vertragsschluss waren – eine Migration hat sie übernommen, oder er nennt keinen Aussteller –, deshalb werden seine Forderungen nicht in Rechnung gestellt.',
    SUBSCRIPTION_INVOICE_MANDATE_MISSING:
        'Die Lastschrift {paymentMethodId} nennt keine Mandatsreferenz, die vor dem Einzug angekündigt werden muss. Die Rechnung wartet, bis die Zahlungsart ersetzt ist.',
    SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD:
        'Der Vertragspartner {subscriberId} hat keine Zahlungsart in Gebrauch. Die Rechnung wird eingezogen, sobald er eine hat.',
    SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD:
        'Die Lastschrift wird angekündigt, sobald dem Vertragspartner mitgeteilt ist, dass der Einzug {attemptKey} gescheitert ist.',
    SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED:
        'Das Dokument der Rechnung {invoiceId} weicht vom festgehaltenen oder archivierten ab ({rendered} statt {recorded}); das erste bleibt, und der nächste Lauf klärt, welches die Rechnung behält.',
    SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED:
        'Der Steueradapter {adapter} weist die gerenderte Rechnung zurück: {missing}. Die Rechnung behält ihre Nummer und wartet auf ein Dokument, das die Prüfung besteht.',
    SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH:
        'Das archivierte Dokument der Rechnung {invoiceId} passt nicht zur beim Rendern festgehaltenen Prüfsumme und wird nicht herausgegeben.',
    SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED:
        'Das Dokument der Rechnung {invoiceId} ist noch nicht archiviert.',
    SUBSCRIPTION_INVOICE_NOT_FOUND: "Keine Rechnung '{invoiceId}'.",
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED:
        'Das Register wird von einem Monat bis zu einem späteren gelesen, und {until} liegt vor {from}.',
    SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG:
        'Das Register zeigt höchstens {max} Monate auf einmal, und {from} bis {until} umfasst {months}. Einen längeren Zeitraum jahresweise lesen.',
    SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE:
        'Ein Export reicht höchstens bis {latest}, fünf Minuten vor jetzt, damit alles darin ist, was noch geschrieben wurde; {asOf} liegt später.',
    SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL:
        'Der Vertragspartner {subscriberId} hat keine Rechnungs-E-Mail; seine Rechnung wird versendet, sobald eine eingetragen ist.',
    SUBSCRIBER_CREDIT_NOT_FOUND:
        "Kein Guthaben '{creditId}' des Vertragspartners dieses Mandanten.",
    SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT:
        'Vom Guthaben {creditId} sind noch {open} offen; mehr wird nicht ausgezahlt, und nichts wurde erfasst.',
    SUBSCRIBER_PAYOUT_NOT_MADE_YET:
        'Eine Auszahlung wird erfasst, wenn sie erfolgt ist: {paidOn} liegt nach heute, {today}.',
    SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND: "Kein abzugleichender Fall '{caseId}'.",
    SUBSCRIBER_RECONCILIATION_CASE_CLOSED:
        'Der Fall {caseId} wurde am {closedAt} geschlossen; seine Notiz bleibt, und nichts wurde erfasst.',
    CHECKOUT_OFFER_LINE_ITEMS_REQUIRED:
        'Aus einem Checkout-Angebot entsteht nur ein einziger Vertrag, und das erst, wenn seine Positionen eingefroren sind.',
    CHECKOUT_OFFER_PLAN_LINE_ITEM_REQUIRED:
        'Ein Checkout-Angebot braucht eine eingefrorene Plan-Position.',
    CHECKOUT_OFFER_BUNDLE_LINE_ITEMS_REQUIRED:
        'Jede gewählte Bundle-Version braucht eine eingefrorene Bundle-Position.',
    CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE:
        'Mindestens eine Bundle-Version aus dem Checkout-Angebot ist nicht mehr buchbar.',
    CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED:
        'Der gewählte Plan deckt nicht alle Feature-Abhängigkeiten ab: [{missingRequires}] fehlen in Plan und gewählten Bundles.',
    CHECKOUT_OFFER_PLAN_NOT_OFFERED:
        "Plan '{planKey}' wird derzeit nicht mit einem Preis für den Rhythmus {billingCycle} angeboten.",
    CHECKOUT_OFFER_BUNDLE_NOT_OFFERED:
        "Bundle-Version '{bundleVersionId}' kann diesem Angebot nicht hinzugefügt werden ({reason}).",
    CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED:
        'Der Rabattcode kann auf dieses Angebot nicht angewendet werden ({reason}).',
    CHECKOUT_OFFER_PRICE_NOT_CURRENT:
        "Die Preise des Angebots '{offerId}' stimmen nicht mehr mit dem Katalog überein; bitte ein neues Angebot erstellen.",
    SUBSCRIPTION_CONTRACT_LINE_ITEMS_REQUIRED: 'Ein Abo-Vertrag braucht mindestens eine Position.',
    SUBSCRIPTION_CONTRACT_PLAN_LINE_ITEM_REQUIRED:
        'Ein Abo-Vertrag braucht genau eine Plan-Grundposition.',
    SUBSCRIPTION_CONTRACT_INVALID_DATE: '{field} muss ein gültiges Datum sein.',
    SUBSCRIPTION_CONTRACT_INVALID_WINDOW: 'effectiveUntil muss nach effectiveFrom liegen.',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH:
        'taxAmount einer Position muss exakt priceGross minus priceNet sein.',
    SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT:
        'Ein Abo-Vertrag nennt bei {field} einen Steuersatz von {taxRate}, der kein Prozentsatz ist: Ein Satz liegt zwischen 0 und 100, und ein Wert zwischen 0 und 1 wird als Bruch abgelehnt.',
    SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH:
        'Eine Position muss in der Währung gebucht sein, in der ihr Vertrag bepreist ist.',
    SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP:
        'Die Positionen eines Abo-Vertrags ergeben {lines} für {field}, der Vertrag nennt aber {stated}.',
    SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE:
        'Ein Abo-Vertrag nennt bei {field} einen Rabatt von {amount}; ein Rabatt zieht Geld ab und ist nie negativ.',
    SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START:
        'effectiveUntil muss nach dem effectiveFrom des Vertrags liegen.',
    CHECKOUT_OFFER_NOT_FOUND: "CheckoutOffer '{offerId}' nicht gefunden",
    CHECKOUT_OFFER_EXPIRED:
        "Checkout-Angebot '{offerId}' ist abgelaufen — '{action}' ist nicht mehr möglich",
    CHECKOUT_OFFER_ALREADY_CONSUMED:
        "Checkout-Angebot '{offerId}' wurde bereits eingelöst — '{action}' ist nicht mehr möglich",
    CHECKOUT_OFFER_NOT_CONSUMED:
        "CheckoutOffer '{offerId}' muss eingelöst sein, bevor der Vertrag entsteht",
    CHECKOUT_OFFER_CHANGED:
        "Checkout-Angebot '{offerId}' hat sich während des Abschlusses geändert. Bitte neu laden.",
    CHECKOUT_OFFER_CONTRACT_IN_FORCE:
        "Checkout-Angebot '{offerId}' schließt einen ersten Vertrag ab, und dieser Mandant hat bereits einen. Ein laufendes Abo ändert sich über seinen Plan und seine Add-ons.",
    CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION:
        "Checkout-Angebot '{offerId}' nennt Version {offeredVersion} des Add-ons '{bundleKey}', das dieser Mandant in Version {bookedVersion} gebucht hat (Buchung {subscriptionBundleId}). Die Version wechselt über das Angebot neben dem Add-on.",
    SUBSCRIPTION_CONTRACT_NOT_FOUND: "SubscriptionContract '{contractId}' nicht gefunden",
    NO_ACTIVE_SUBSCRIPTION_CONTRACT: 'Kein aktiver Abo-Vertrag für Mandant {tenantId}',
    SUBSCRIPTION_CONTRACT_ALREADY_CLOSED:
        "SubscriptionContract '{contractId}' ist bereits geschlossen",
    SUBSCRIPTION_CONTRACT_CHANGED:
        "Die Verträge von Mandant '{tenantId}' haben sich geändert, während ein Nachfolger geschrieben oder ein Vertrag beendet wurde, oder einer beginnt nach dem Zeitpunkt, ab dem der Nachfolger gälte, sodass er neben einem anderen liefe. Es wurde nichts geschrieben.",
    SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED:
        "Mandant '{tenantId}' hat zum {at} keinen Vertrag in Kraft, dem der Vertrag dieser Änderung folgen könnte, und ein Lauf schließt keinen an Stelle des Vertragspartners. Es wurde nichts geschrieben.",
    // ── subscriber ──
    SUBSCRIBER_REQUIRED:
        "Mandant '{tenantId}' hat keinen Vertragspartner. Ohne ihn wird nichts vereinbart oder berechnet: Zuerst muss der Vertragspartner des Mandanten angelegt werden.",
    SUBSCRIBER_ALREADY_EXISTS: "Mandant '{tenantId}' hat bereits einen Vertragspartner.",
    SUBSCRIBER_NOT_FOUND: "Vertragspartner '{subscriberId}' nicht gefunden",
    SUBSCRIBER_LEGAL_NAME_REQUIRED: 'Ein Vertragspartner braucht seinen rechtlichen Namen.',
    SUBSCRIBER_DETAIL_INVALID: 'Das Feld {field} des Vertragspartners ist ungültig.',
    SUBSCRIBER_IDENTITY_INCOMPLETE:
        'Die Rechnungsadresse des Vertragspartners ist noch nicht vollständig: Ein Vertrag nennt ihn nur mit Straße und Hausnummer, PLZ, Ort und Land.',
    SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED:
        'Eine Änderung, ob der Vertragspartner ein Unternehmen ist, braucht eine Begründung.',
    SUBSCRIBER_VAT_ID_MISSING:
        'Der Vertragspartner hat keine Umsatzsteuer-Identifikationsnummer, die sich prüfen ließe.',
    SUBSCRIBER_IDENTITY_NOT_A_CONTACT:
        '{field} gehört zur rechtlichen Identität des Vertragspartners und ändert sich nur als Korrektur mit Begründung.',
    SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE:
        '{field} wird hier nicht geändert; die Anwendung führt diese Angabe an anderer Stelle.',
    SUBSCRIBER_CORRECTION_REASON_REQUIRED:
        'Eine Korrektur der rechtlichen Identität braucht eine Begründung.',
    SUBSCRIBER_CORRECTION_ACTOR_REQUIRED:
        'Eine Korrektur der rechtlichen Identität muss nennen, wer sie vornimmt.',
    SUBSCRIBER_CORRECTION_CHANGES_NOTHING:
        'Die Korrektur ändert nichts: Jeder genannte Wert ist bereits erfasst.',
    SUBSCRIBER_JOIN_REASON_REQUIRED:
        'Einen Vertragspartner mit dem früheren zusammenzuführen braucht eine Begründung.',
    SUBSCRIBER_JOIN_SAME_SUBSCRIBER:
        'Ein Vertragspartner lässt sich nicht mit sich selbst zusammenführen.',
    SUBSCRIBER_JOIN_ALREADY_JOINED:
        'Vertragspartner {customerNumber} wurde bereits mit einem anderen zusammengeführt; seine Akte nennt, mit welchem.',
    SUBSCRIBER_JOIN_WITHOUT_LIVE_TENANT:
        'Vertragspartner {customerNumber} hat keinen aktiven Mandanten; zusammengeführt wird der neue Mandant eines zurückkehrenden Kunden mit dem Vertragspartner, den er hatte.',
    SUBSCRIBER_JOIN_INTO_HAS_LIVE_TENANT:
        'Vertragspartner {customerNumber} hat noch einen aktiven Mandanten ({tenantId}), und ein Vertragspartner hat höchstens einen. Die Verknüpfung endet, sobald die Löschung dieses Mandanten abgeschlossen ist.',
    SUBSCRIBER_JOIN_DELETION_UNDER_WAY:
        'Ein Mandant von Vertragspartner {customerNumber} wird gerade gelöscht. Der Vertragspartner lässt sich zusammenführen, sobald diese Löschung abgeschlossen ist.',
    SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY:
        'Die Daten von Vertragspartner {customerNumber} werden gerade auf das reduziert, was seine Belege brauchen. Der Vertragspartner lässt sich zusammenführen, sobald das abgeschlossen ist, in der Regel nach wenigen Minuten.',
    SUBSCRIBER_JOIN_PREVIEW_CHANGED:
        'Was die Zusammenführung bewirken würde, hat sich seit der Anzeige geändert. Bitte vor dem Zusammenführen noch einmal ansehen.',
    SUBSCRIBER_JOIN_KEEP_REASON_INVALID:
        'Die Rechnung {number} bei der Zusammenführung ausgebucht zu lassen braucht einen Grund in einer Zeile mit höchstens {max} Zeichen, den der Datensatz der Zusammenführung behält.',
    SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE:
        'Die Zusammenführung lässt eine Rechnung ({invoiceId}) ausgebucht, von der beim früheren Vertragspartner nichts ausgebucht ist. Sehen Sie sich die Zusammenführung bitte noch einmal an.',
    SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE:
        'Die Zusammenführung nennt die Rechnung {number} zweimal zum Ausgebucht-Lassen. Nennen Sie jede Rechnung bitte einmal, mit einem Grund.',
    SUBSCRIBER_JOINED:
        'Vertragspartner {customerNumber} wurde mit einem anderen zusammengeführt; seine Akte bleibt, wie sie ist, und nimmt keine Änderung mehr an.',
    SUBSCRIBER_TAKEOVER_IS_A_TRANSFER:
        'Übernimmt eine andere Rechtsperson, ist das eine Übertragung und keine Korrektur; sie lässt sich nicht als Änderung erfassen.',
    SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT:
        'Ob der Vertragspartner ein Unternehmen ist, gehört zu seiner steuerlichen Herkunft und ändert sich nur als erfasste Änderung, die nennt, wer sie vornimmt.',
    SUBSCRIBER_CHANGE_ACTOR_REQUIRED:
        'Eine Änderung der Angaben des Vertragspartners muss nennen, wer sie vornimmt.',
    // ── registration ──
    PENDING_REGISTRATION_NOT_FOUND:
        'Diese Registrierung konnten wir nicht finden. Vielleicht ist sie bereits abgeschlossen oder verworfen.',
    PENDING_REGISTRATION_EXPIRED:
        'Diese Registrierung ist abgelaufen. Bitte fangen Sie noch einmal von vorn an.',
    INVALID_REGISTRATION_STATE:
        'Dieser Schritt ist an dieser Stelle der Registrierung nicht verfügbar.',
    OTP_INVALID: 'Der Code ist nicht korrekt. Bitte prüfen Sie ihn und versuchen Sie es erneut.',
    OTP_EXPIRED: 'Der Code ist abgelaufen. Bitte fordern Sie einen neuen an.',
    OTP_LOCKED: 'Zu viele falsche Versuche. Bitte fordern Sie einen neuen Code an.',
    RATE_LIMITED:
        'Zu viele Versuche. Bitte probieren Sie es in {retryAfterSeconds} Sekunden noch einmal.',
    RESUME_TOKEN_INVALID:
        'Dieser Link zum Fortsetzen gilt nicht mehr. Bitte fordern Sie einen neuen an.',
    RESUME_NOT_CONFIGURED: 'Eine begonnene Registrierung lässt sich hier nicht fortsetzen.',
    CONFIGURATOR_NOT_CONFIGURED: 'Der Konfigurator steht nicht zur Verfügung.',
    CONFIG_NOT_SAVED: 'Die Konfiguration konnte nicht gespeichert werden.',
    PLAN_NOT_AVAILABLE: 'Dieser Plan steht nicht zur Verfügung.',
    PLAN_NOT_SELECTED: 'Bitte wählen Sie zuerst einen Plan aus.',
    MODEL_NOT_AVAILABLE: 'Diese Option steht nicht zur Verfügung.',
    // ── payments ──
    PAYMENTS_NOT_CONFIGURED: 'Zahlungsmethoden können hier noch nicht hinterlegt werden.',
    PAYMENT_GATEWAY_ACCOUNT_UNKNOWN:
        "Unter '{account}' ist kein Konto eines Zahlungsanbieters eingerichtet.",
    PAYMENT_CALLBACK_REJECTED: 'Die Rückmeldung des Zahlungsanbieters ließ sich nicht prüfen.',
    PAYMENT_RETURN_URL_NOT_ALLOWED:
        'Die {field} führt auf eine Seite, zu der diese Installation nicht zurückleitet.',
    PAYMENT_GATEWAY_FAILED:
        'Der Zahlungsanbieter hat nicht wie erwartet geantwortet. Bitte versuchen Sie es in ein paar Minuten noch einmal.',
    // ── entitlement (code lives in upsell.types.ts) ──
    [FEATURE_NOT_LICENSED]: 'Das Feature {featureKeys} ist im aktuellen Plan nicht enthalten.',
    // ── settings ──
    SETTINGS_CHANGE_NOT_FOUND: 'Keine aufgezeichnete Einstellungsänderung hat diese ID.',
    TERMS_VERSION_CHANGED:
        'Die Version {version} der AGB wurde mit einer anderen Datei archiviert. Eine geänderte Datei ist eine neue Version: Nennen Sie eine in config/saas.yaml.',
    // ── maintenance ──
    MAINTENANCE: 'Die Anwendung wird gerade gewartet.',
    MAINTENANCE_WINDOW_ALREADY_OPEN:
        'Es ist bereits ein Wartungsfenster offen. Verschieben oder streichen Sie es, bevor Sie ein weiteres ankündigen.',
    MAINTENANCE_WINDOW_NOT_OPEN: 'Kein offenes Wartungsfenster hat diese ID.',
    MAINTENANCE_WINDOW_LOCKED:
        'Dieses Wartungsfenster ist gesperrt. Sein Beginn lässt sich nicht mehr verschieben, und beendet wird es durch Entsperren.',
    MAINTENANCE_WINDOW_END_NOT_AFTER_START:
        'Das Ende eines Wartungsfensters muss nach seinem Beginn liegen.',
    MAINTENANCE_WINDOW_END_IN_PAST:
        'Das Ende eines Wartungsfensters darf nicht in der Vergangenheit liegen.',
    MAINTENANCE_TIME_INVALID:
        '{field} muss Datum und Uhrzeit mit Zeitzone sein, etwa 2026-10-02T22:00+02:00.',
    MAINTENANCE_MESSAGE_TOO_LONG: 'Die Nachricht darf höchstens {max} Zeichen lang sein.',
    // ── tenant access ──
    TENANT_READ_ONLY:
        'Dieses Konto kann derzeit nur gelesen werden. Sie können seine Daten weiterhin ansehen und exportieren.',
    TENANT_SUSPENDED: 'Dieses Konto ist gesperrt. Bitte wenden Sie sich an Ihren Anbieter.',
    TENANT_BEING_DELETED: 'Dieses Konto wird gelöscht.',
    TENANT_ALREADY_SUSPENDED: 'Dieser Mandant ist bereits gesperrt.',
    TENANT_NOT_SUSPENDED: 'Dieser Mandant ist nicht gesperrt.',
    TENANT_DELETION_BEGUN:
        'Dieser Mandant wird gelöscht: Er kann nicht mehr gesperrt und sein Export nicht mehr abgerufen werden.',
    TENANT_EXPORT_NOT_OFFERED:
        'Der Export dieses Kontos steht bereit, sobald sein Abonnement geendet hat.',
    TENANT_EXPORT_FAILED:
        'Der Export dieses Kontos ließ sich gerade nicht erstellen. Bitte versuchen Sie es später erneut.',
    TENANT_EXPORT_NOT_FOR_OPERATOR:
        'Den Export dieses Kontos kann nur ein Administrator des Kontos abrufen, nicht der Anbieter, der als das Konto handelt.',
    TENANT_EXPORT_IN_PROGRESS:
        'Der Export dieses Kontos wird bereits erstellt. Bitte versuchen Sie es erneut, sobald er angekommen ist.',
    TENANT_RETURN_NOT_ENDED:
        'Dieses Konto hat kein beendetes Abonnement, das sich wieder abschließen ließe: Sein Abonnement läuft, oder sein Ende wird noch erfasst, was bis zu einer Viertelstunde dauert. Laden Sie die Seite neu, um den aktuellen Stand zu sehen.',
    TENANT_RETURN_DELETION_DAY_REACHED:
        'Der Löschtag dieses Kontos, der {deletesOn}, ist gekommen; ein neues Abonnement lässt sich nicht mehr abschließen. Bitte wenden Sie sich an Ihren Anbieter, der Ihnen ein neues Konto einrichten kann.',
    TENANT_RETURN_PAYMENT_METHOD_REQUIRED:
        'Bitte hinterlegen Sie zuerst ein Zahlungsmittel; danach können Sie wieder abonnieren.',
    TENANT_RETURN_DELETION_DAY_CHANGED:
        'Was diese Seite zur Löschung dieses Kontos zeigte, gilt nicht mehr. Bitte laden Sie sie neu und sehen Sie noch einmal nach, bevor Sie abonnieren.',
    TENANT_RETURN_CONTRACT_STILL_RUNNING:
        'Für dieses Konto läuft trotz des beendeten Abonnements noch ein Vertrag; deshalb lässt sich hier noch kein neues Abonnement abschließen. Bitte wenden Sie sich an Ihren Anbieter, der diesen Vertrag beenden kann.',
    TENANT_RETURN_NOT_FOR_OPERATOR:
        'Ein neues Abonnement für dieses Konto kann nur ein Administrator des Kontos abschließen, nicht der Anbieter, der als das Konto handelt.',
    TENANT_RETURN_CHARGED_PERIOD_RUNS:
        'Der zuletzt berechnete Zeitraum dieses Kontos läuft noch. Bis zu seinem Ende können Sie dasselbe oder ein höheres Paket abschließen, im gleichen oder einem längeren Abrechnungszeitraum. Ab dem {availableFrom} steht Ihnen wieder jedes Paket offen.',
    TENANT_RETURN_DUE_CHANGED:
        'Der fällige Betrag hat sich geändert, seit diese Seite ihn gezeigt hat. Bitte sehen Sie ihn sich noch einmal an, bevor Sie abonnieren.',
    // ── the operator's deletion of a tenant ──
    TENANT_DELETION_NO_END:
        'Für diesen Mandanten ist kein Ende seines Abonnements erfasst, also ist auch kein Löschtag angekündigt. Zuerst muss sein Abonnement enden; ein eingetretenes Ende wird innerhalb einer Viertelstunde erfasst.',
    TENANT_DELETION_INSTALLATION_UNMARKED:
        'Diese Datenbank ist nicht als eigene Installation markiert, und bis dahin wird in ihr kein Mandant gelöscht. Bitte markieren Sie sie zuerst auf der Kommandozeile als {expected}.',
    TENANT_DELETION_INSTALLATION_DIFFERS:
        'Diese Datenbank ist als Installation {marked} markiert, nicht als {expected}, und in ihr wird kein Mandant gelöscht. Bitte klären Sie zuerst, welche der beiden Angaben stimmt.',
    TENANT_DELETION_NO_SUBSCRIBER:
        'Dieser Mandant hat keinen Vertragspartner, bei dem das Protokoll der Löschung bleiben könnte. Bitte ordnen Sie ihn zuerst einem zu.',
    TENANT_DELETION_CONTRACT_STILL_RUNNING:
        'Der Vertrag {contractId} dieses Mandanten läuft über das Ende seines Abonnements hinaus. Bitte beenden Sie zuerst diesen Vertrag.',
    TENANT_DELETION_LEFT_TO_THE_RUN:
        'Der Löschtag, der {deletesOn}, ist gekommen, und nichts hält die Löschung auf: Der nächste Lauf löscht diesen Mandanten, hier ist nichts mehr zu tun.',
    TENANT_DELETION_PREVIEW_CHANGED:
        'Was zu dieser Löschung angezeigt wurde, hat sich seitdem geändert. Bitte sehen Sie es noch einmal an, bevor Sie bestätigen.',
    TENANT_DELETION_KEEP_NOT_ANSWERED:
        'Die Anwendung hat nicht mitgeteilt, was dieser Mandant selbst aufbewahren muss; das Protokoll einer Löschung hält es fest. Es wurde nichts begonnen. Bitte versuchen Sie es später erneut.',
    TENANT_DELETION_NAME_NOT_MATCHING:
        'Die Eingabe ist nicht der Name dieses Mandanten, {name}. Bitte geben Sie ihn genau so ein, auch mit seiner Groß- und Kleinschreibung.',
    TENANT_DELETION_CATEGORY_NOT_KNOWN: 'Bitte wählen Sie die Art des Grundes: {categories}.',
    TENANT_DELETION_CATEGORY_NOT_DUE_YET:
        'Diese Löschung ist nicht vor dem {deletesOn} fällig. Bitte wählen Sie bis dahin den rechtlichen Grund, aus dem gelöscht wird.',
    TENANT_DELETION_REASON_REQUIRED:
        'Einen Mandanten von Hand zu löschen braucht einen schriftlichen Grund.',
    TENANT_DELETION_REASON_TOO_LONG: 'Der Grund darf höchstens {max} Zeichen lang sein.',
    TENANT_DELETION_REASON_INVALID_CHARACTER:
        'Der Grund enthält ein Zeichen, das sich nicht speichern lässt (NUL). Bitte entfernen Sie es oder geben Sie den Grund neu ein.',
    TENANT_DELETION_NOT_FOUND:
        'Für einen Mandanten mit der Id {tenantId} hat keine Löschung begonnen. Erwartet wird die Id des Mandanten, nicht sein Slug; das Server-Log und das Protokoll der Löschung beim Vertragspartner nennen sie.',
    TENANT_DELETION_CLOSED:
        'Die Löschung dieses Mandanten wurde am {closedOn} abgeschlossen. Es gibt nichts mehr wieder aufzunehmen.',
    TENANT_DELETION_NOT_HALTED:
        'Die Löschung dieses Mandanten ist nicht wegen eines unvollständigen kaufmännischen Datensatzes angehalten, es gibt also nichts wieder aufzunehmen: Ein Lauf setzt sie von selbst fort, sobald nichts anderes sie aufhält.',
    TENANT_DELETION_RECORD_STILL_SHORT:
        'Im kaufmännischen Datensatz des Vertragspartners fehlen noch Teile: {lost}. Bitte spielen Sie sie zuerst zurück, oder nehmen Sie den Verlust mit einem schriftlichen Grund an.',
    TENANT_DELETION_NO_LOSS_TO_ACCEPT:
        'Im kaufmännischen Datensatz des Vertragspartners fehlt nichts mehr; es gibt also keinen Verlust anzunehmen und keinen Grund festzuhalten. Bitte nehmen Sie die Löschung ohne beides wieder auf.',
    TENANT_DELETION_LOSS_REASON_REQUIRED:
        'Einen Verlust anzunehmen braucht einen schriftlichen Grund; das Protokoll der Löschung hält ihn fest.',
    // ── installation ──
    INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS:
        'Die Kennung {given} ist nicht die dieser Umgebung ({environment}); eine Datenbank wird nur als Installation der Umgebung markiert, die sie markiert.',
    INSTALLATION_MARKED_OTHERWISE:
        'Diese Datenbank ist bereits als Installation {marked} markiert; diese Markierung zu ersetzen ist ein eigener, bewusster Schritt.',
    INSTALLATION_MARK_MOVED:
        'Die Markierung dieser Datenbank hat sich geändert, während sie ersetzt wurde. Es wurde nichts geschrieben; lesen Sie sie erneut.',
    INSTALLATION_OPERATION_FIXED:
        'Diese Installation hat bereits Dokumente in der Betriebsart „{issued}“ ausgestellt und kann deshalb nicht als „{requested}“ markiert werden: Die Betriebsart einer Installation steht mit ihrem ersten Dokument fest. Es wurde nichts geschrieben.',
    INSTALLATION_DOCUMENTS_NOT_READABLE:
        'Diese Installation bleibt in der Betriebsart „{standing}“ und wird nicht als „{requested}“ markiert: Die Dokumente, die sie ausgestellt hat, können hier nicht gelesen werden, also ist nicht belegt, dass es keines gibt, und die Betriebsart steht mit dem ersten fest. Es wurde nichts geschrieben.',
    // ── tax ──
    TAX_TREATMENT_NOT_SUPPORTED:
        'Der Steueradapter {adapter} unterstützt diesen Fall nicht: {reason}',
    TAX_VAT_ID_CHECK_NOT_COMPLETED:
        'Die Umsatzsteuer-Identifikationsnummer ließ sich gerade nicht prüfen ({reason}). Bitte später erneut versuchen.',
    TAX_VAT_ID_CHECK_NOT_AVAILABLE:
        'Diese Installation nennt keinen Steueradapter, darum wird keine Umsatzsteuer-Identifikationsnummer geprüft.',
};
