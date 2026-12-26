// translation-catalogue: the German half of this file is German on purpose.
import { defineMessages } from '../define.js';

export const usersMessages = defineMessages(
    {
        filterQuery: 'E-Mail oder Name',
        filterTenant: 'Tenant-Slug',
        statusActive: 'aktiv',
        statusDeactivated: 'deaktiviert',
        badgePending: 'Pending',
        tenantFallback: '— (SuperAdmin)',
        reasonPrompt: 'Grund fürs Protokoll (Pflichtfeld):',
        reasonMissing: 'Nichts geändert: Bitte geben Sie einen Grund an.',
        errorAction: 'Aktion fehlgeschlagen',
        // The platform's own role; every other is the application's and reads as its value.
        roles: {
            SUPER_ADMIN: 'Administrator der Plattform',
        },
        tiles: {
            blocked: 'Gesperrt',
            neverLoggedIn: 'Nie eingeloggt',
            superAdmins: 'Super-Admins',
        },
        columns: {
            email: 'E-Mail',
            tenant: 'Tenant',
            role: 'Rolle',
            lastLogin: 'Letzter Login',
        },
        resetPassword: {
            action: 'Passwort zurücksetzen',
            dialogTitle: 'Passwort für "{email}" zurücksetzen',
            mfaDescription: 'Passwort für "{email}" zurücksetzen — {reason}.',
            otpTitle: 'Einmal-Passwort generiert',
            otpMessage: 'Bitte sicher übermitteln: {password}',
            otpAcknowledge: 'Verstanden',
            success: 'Passwort-Reset ausgelöst.',
        },
        deactivate: {
            action: 'Deaktivieren',
            dialogTitle: 'User "{email}" deaktivieren',
            mfaDescription: 'User "{email}" deaktivieren — {reason}.',
            success: '{email} deaktiviert.',
        },
    },
    {
        filterQuery: 'Email or name',
        filterTenant: 'Tenant slug',
        statusActive: 'active',
        statusDeactivated: 'deactivated',
        badgePending: 'Pending',
        tenantFallback: '— (SuperAdmin)',
        reasonPrompt: 'Reason for the audit log (required):',
        reasonMissing: 'Nothing changed: please give a reason.',
        errorAction: 'Action failed',
        roles: {
            SUPER_ADMIN: 'Platform administrator',
        },
        tiles: {
            blocked: 'Blocked',
            neverLoggedIn: 'Never logged in',
            superAdmins: 'Super admins',
        },
        columns: {
            email: 'Email',
            tenant: 'Tenant',
            role: 'Role',
            lastLogin: 'Last login',
        },
        resetPassword: {
            action: 'Reset password',
            dialogTitle: 'Reset password for "{email}"',
            mfaDescription: 'Reset password for "{email}" — {reason}.',
            otpTitle: 'One-time password generated',
            otpMessage: 'Please transmit securely: {password}',
            otpAcknowledge: 'Understood',
            success: 'Password reset triggered.',
        },
        deactivate: {
            action: 'Deactivate',
            dialogTitle: 'Deactivate user "{email}"',
            mfaDescription: 'Deactivate user "{email}" — {reason}.',
            success: '{email} deactivated.',
        },
    },
);
