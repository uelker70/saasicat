// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const usersMessages = defineMessages(
    {
        filterQuery: 'E-Mail oder Name',
        filterTenant: 'Kurzname des Mandanten',
        statusActive: 'aktiv',
        statusDeactivated: 'deaktiviert',
        badgePending: 'Einladung offen',
        tenantFallback: 'keiner (Plattform)',
        reasonPrompt: 'Grund (steht im Protokoll, Pflicht):',
        reasonMissing: 'Nichts geändert: Bitte geben Sie einen Grund an.',
        // The platform's own role; every other is the application's and reads as its value.
        roles: {
            SUPER_ADMIN: 'Administrator der Plattform',
        },
        tiles: {
            blocked: 'Gesperrt',
            neverLoggedIn: 'Noch nie angemeldet',
            superAdmins: 'Administratoren der Plattform',
        },
        columns: {
            email: 'E-Mail',
            tenant: 'Mandant',
            role: 'Rolle',
            lastLogin: 'Letzte Anmeldung',
        },
        resetPassword: {
            action: 'Passwort zurücksetzen',
            dialogTitle: 'Passwort für „{email}“ zurücksetzen',
            mfaDescription: 'Passwort für „{email}“ zurücksetzen. Grund: {reason}',
            otpTitle: 'Einmal-Passwort erzeugt',
            otpMessage: 'Bitte auf sicherem Weg weitergeben: {password}',
            otpAcknowledge: 'Verstanden',
            success: 'Zurücksetzen des Passworts ausgelöst.',
        },
        deactivate: {
            action: 'Deaktivieren',
            dialogTitle: 'Benutzer „{email}“ deaktivieren',
            mfaDescription: 'Benutzer „{email}“ deaktivieren. Grund: {reason}',
            success: '{email} deaktiviert.',
        },
    },
    {
        filterQuery: 'Email or name',
        filterTenant: 'Tenant slug',
        statusActive: 'active',
        statusDeactivated: 'deactivated',
        badgePending: 'Pending',
        tenantFallback: 'none (platform)',
        reasonPrompt: 'Reason for the audit log (required):',
        reasonMissing: 'Nothing changed: please give a reason.',
        roles: {
            SUPER_ADMIN: 'Platform administrator',
        },
        tiles: {
            blocked: 'Blocked',
            neverLoggedIn: 'Never logged in',
            superAdmins: 'Platform administrators',
        },
        columns: {
            email: 'Email',
            tenant: 'Tenant',
            role: 'Role',
            lastLogin: 'Last login',
        },
        resetPassword: {
            action: 'Reset password',
            dialogTitle: 'Reset password for “{email}”',
            mfaDescription: 'Reset password for “{email}” — {reason}.',
            otpTitle: 'One-time password generated',
            otpMessage: 'Please transmit securely: {password}',
            otpAcknowledge: 'Understood',
            success: 'Password reset triggered.',
        },
        deactivate: {
            action: 'Deactivate',
            dialogTitle: 'Deactivate user “{email}”',
            mfaDescription: 'Deactivate user “{email}” — {reason}.',
            success: '{email} deactivated.',
        },
    },
);
