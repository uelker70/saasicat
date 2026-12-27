// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const shellMessages = defineMessages(
    {
        emailLabel: 'E-Mail',
        passwordLabel: 'Passwort',
        invalidEmail: 'Bitte eine gültige E-Mail-Adresse eingeben',
        header: {
            productionWarning: 'Echter Betrieb. Änderungen wirken sofort auf echte Mandanten.',
            subtitle: 'Verwaltung der Plattform',
            roleBadge: 'SUPER ADMIN',
            brandTag: 'Verwaltung',
            logout: 'Abmelden',
            language: 'Sprache',
            theme: {
                label: 'Darstellung',
                light: 'Hell',
                dark: 'Dunkel',
                system: 'System',
            },
        },
        drawer: {
            menu: 'Hauptmenü',
            docs: 'Dokumentation öffnen',
        },
        manifestError: {
            title: 'Die Verwaltung konnte nicht geladen werden',
            lead: 'Die Angaben, aus denen Menü und Schaltflächen entstehen, sind nicht angekommen. Damit nichts Falsches angezeigt wird, bleibt die Verwaltung so lange geschlossen. Bitte neu laden.',
            detailLabel: 'Einzelheit:',
        },
        projectPageMissing: 'Diese Seite ist nicht eingerichtet.',
        login: {
            signIn: 'Anmelden',
            passwordRequired: 'Bitte das Passwort eingeben',
            devHintLabel: 'Testkonto:',
            errorBadCredentials: 'E-Mail oder Passwort falsch.',
            errorNotSuperAdmin:
                'Dieses Konto darf die Plattform nicht verwalten. Bitte in der Anwendung des Mandanten anmelden.',
            errorFailed: 'Anmeldung fehlgeschlagen.',
        },
        setup: {
            // U+00AD soft hyphen — allows the compound to break inside the card.
            title: 'Erst­einrichtung',
            subtitle: '{brand}: den ersten Administrator der Plattform anlegen',
            tokenHintBefore: 'Es gibt noch keinen Administrator der Plattform. Bitte das Token aus',
            tokenHintAfter:
                'eingeben, das auf dem Server gesetzt ist, und das erste Konto anlegen.',
            tokenLabel: 'Token der Ersteinrichtung',
            tokenRequired: 'Bitte das Token eingeben',
            passwordLabel: 'Passwort (leer: wird erzeugt)',
            passwordHint: 'Mindestens 8 Zeichen. Leer: Es wird eines erzeugt.',
            passwordMinLength: 'Mindestens 8 Zeichen',
            submit: 'Administrator anlegen',
            mfaIntroBefore: 'Konto',
            mfaIntroAfter: 'angelegt. Jetzt den zweiten Faktor einrichten.',
            generatedPasswordLabel:
                'Erzeugtes Passwort (jetzt sichern, es wird nur einmal gezeigt)',
            qrAlt: 'QR-Code für den zweiten Faktor',
            qrHint: 'Mit der Authenticator-App scannen',
            manualSecretLabel:
                'Ohne Kamera: diesen Schlüssel in der Authenticator-App von Hand eingeben',
            otpauthSummary: 'Adresse zum Erzeugen eines eigenen QR-Codes',
            codeLabel: 'Sechsstelliger Code aus der App',
            codeInvalid: 'Bitte den sechsstelligen Code eingeben',
            confirmMfa: 'Zweiten Faktor bestätigen',
            skip: 'Ohne Bestätigung weiter',
            doneHint: 'Einrichtung abgeschlossen. Bitte mit dem neuen Konto anmelden.',
            toLogin: 'Zur Anmeldung',
            errorSetupDisabled:
                'Die Ersteinrichtung ist ausgeschaltet, weil SETUP_TOKEN auf dem Server nicht gesetzt ist.',
            errorInvalidToken: 'Das Token der Ersteinrichtung ist ungültig.',
            errorAlreadyDone:
                'Es gibt schon einen Administrator der Plattform. Die Ersteinrichtung ist abgeschlossen.',
            errorInvalidEmail: 'Ungültige E-Mail-Adresse.',
            errorEmailExists:
                'Diese E-Mail-Adresse ist schon vergeben. Bitte eine andere wählen oder dem bestehenden Konto auf dem Server die Rolle SUPER_ADMIN geben lassen.',
            errorHttp: 'Fehler (HTTP {status}).',
            errorFailed: 'Die Ersteinrichtung ist fehlgeschlagen.',
            errorCodeInvalid: 'Der Code ist ungültig. Bitte noch einmal versuchen.',
            errorConfirmFailed: 'Bestätigung fehlgeschlagen.',
        },
        mfa: {
            title: 'Zweiten Faktor bestätigen',
            defaultDescription:
                'Diese Aktion ist besonders geschützt. Bitte den sechsstelligen Code aus der Authenticator-App eingeben.',
            codeLabel: 'Code aus der App',
            invalidCode: 'Der Code ist ungültig.',
            codeOrSession:
                'Der Code ist falsch, oder Ihre Sitzung ist abgelaufen. Hilft ein neuer Code nicht, melden Sie sich neu an.',
        },
    },
    {
        emailLabel: 'Email',
        passwordLabel: 'Password',
        invalidEmail: 'Please enter a valid email',
        header: {
            productionWarning: 'Live operation. Changes take effect at once for real tenants.',
            subtitle: 'Platform administration',
            roleBadge: 'SUPER ADMIN',
            brandTag: 'Administration',
            logout: 'Sign out',
            language: 'Language',
            theme: {
                label: 'Appearance',
                light: 'Light',
                dark: 'Dark',
                system: 'System',
            },
        },
        drawer: {
            menu: 'Main menu',
            docs: 'Open documentation',
        },
        manifestError: {
            title: 'The administration could not be loaded',
            lead: 'The information the menu and the buttons are built from did not arrive. So that nothing wrong is shown, the administration stays closed until it does. Please reload.',
            detailLabel: 'Detail:',
        },
        projectPageMissing: 'This page is not set up.',
        login: {
            signIn: 'Sign in',
            passwordRequired: 'Password is required',
            devHintLabel: 'Test account:',
            errorBadCredentials: 'Email or password is incorrect.',
            errorNotSuperAdmin:
                "This account may not administer the platform. Please sign in to the tenant's application.",
            errorFailed: 'Sign-in failed.',
        },
        setup: {
            title: 'Initial setup',
            subtitle: '{brand} · create the first platform administrator',
            tokenHintBefore: 'There is no platform administrator yet. Enter the',
            tokenHintAfter: 'set by the operator and create the first account.',
            tokenLabel: 'Setup token',
            tokenRequired: 'Setup token is required',
            passwordLabel: 'Password (empty = generate)',
            passwordHint: 'At least 8 characters, or leave empty for a generated password.',
            passwordMinLength: 'At least 8 characters',
            submit: 'Create platform administrator',
            mfaIntroBefore: 'Account',
            mfaIntroAfter: 'created. Now set up the second factor.',
            generatedPasswordLabel: 'Generated password (store it now, shown only once)',
            qrAlt: 'QR code for the second factor',
            qrHint: 'Scan with your authenticator app',
            manualSecretLabel: 'In your authenticator app via "Enter key manually"',
            otpauthSummary: 'otpauth URI (for a QR generator)',
            codeLabel: '6-digit code from the app',
            codeInvalid: '6-digit code',
            confirmMfa: 'Confirm the second factor',
            skip: 'Continue without confirming',
            doneHint: 'Setup complete. Sign in now with the new account.',
            toLogin: 'Go to sign-in',
            errorSetupDisabled: 'Setup is disabled on the server (SETUP_TOKEN not set).',
            errorInvalidToken: 'The setup token is not valid.',
            errorAlreadyDone:
                'There is a platform administrator already. The initial setup is complete.',
            errorInvalidEmail: 'Invalid email address.',
            errorEmailExists:
                'This email is already taken. Choose another one or promote the existing user to SUPER_ADMIN via CLI/DB.',
            errorHttp: 'Error (HTTP {status}).',
            errorFailed: 'Setup failed.',
            errorCodeInvalid: 'Code invalid — please try again.',
            errorConfirmFailed: 'Confirmation failed.',
        },
        mfa: {
            title: 'Multi-factor confirmation',
            defaultDescription:
                'This action is security-critical. Please enter the 6-digit code from the authenticator app.',
            codeLabel: 'Code from the app',
            invalidCode: 'The code is not valid.',
            codeOrSession:
                'The code is wrong, or your session has expired. If a new code does not help, sign in again.',
        },
    },
);
