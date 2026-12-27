// `docs/reference/error-codes.md` — every code a platform error carries.
//
// The code is the contract; the message is a fallback a consumer overlays. A
// reader arrives here with a code they saw in a response, so the page is sorted
// by catalogue and lists the shipped English text beside each one.
//
// Derived from `@saasicat/core`'s dist, which is where the catalogues live —
// the page cannot fall behind them, which is the whole reason it is generated.

const CATALOGUES = [
    ['SETUP_ERROR_CODES', 'Setup', 'The first-run bootstrap endpoints.'],
    ['AUTH_ERROR_CODES', 'Authentication and MFA', 'Sign-in, TOTP enrolment and verification.'],
    ['REGISTRATION_ERROR_CODES', 'Registration', 'Self-registration and onboarding.'],
    ['CATALOG_ERROR_CODES', 'Catalogue', 'Plans, versions, bundles, marketing entries.'],
    ['BILLING_ERROR_CODES', 'Billing', 'Subscriptions, plan changes, entitlements.'],
    ['CONTRACT_ERROR_CODES', 'Contracts', 'Checkout offers and subscription contracts.'],
    ['INVOICE_ERROR_CODES', 'Invoices', 'Invoices issued from the charge journal.'],
    ['SUBSCRIBER_ERROR_CODES', 'Subscribers', 'The party a contract is concluded with.'],
    [
        'PAYMENT_ERROR_CODES',
        'Payments',
        'Payment methods and the gateway callbacks that confirm them.',
    ],
    ['PROMO_ERROR_CODES', 'Promo codes', 'Redemption, validity and limits.'],
    ['SETTINGS_ERROR_CODES', 'Settings', 'The record of the applied configuration.'],
    ['TAX_ERROR_CODES', 'Tax', "The installation's tax adapter and what it does not support."],
    [
        'MAINTENANCE_ERROR_CODES',
        'Maintenance',
        'The lock that refuses tenant requests, and the operator routes around it.',
    ],
    [
        'TENANT_ACCESS_ERROR_CODES',
        'Tenant access',
        "What a held-back tenant's users meet, with the open reasons in `params.reasons`, the operator's suspension, and the export a tenant takes once its subscription ended.",
    ],
    [
        'TENANT_DELETION_ERROR_CODES',
        "The operator's deletion of a tenant",
        'Why a tenant cannot be deleted by hand or its halted deletion not be resumed, and what the confirmation lacks. Nothing is begun or resumed with any of them.',
    ],
    [
        'INSTALLATION_ERROR_CODES',
        'Installation',
        "The mark a database carries as its installation's own, which a tenant's deletion is compared with.",
    ],
];

export const TARGET = 'docs/reference/error-codes.md';

export async function render({ core }) {
    const messages = core.ERROR_MESSAGES_EN;
    const platform = new Set(Object.values(core.PLATFORM_ERROR_CODES));
    const seen = new Set();
    const sections = [];

    for (const [name, title, blurb] of CATALOGUES) {
        const catalogue = core[name];
        if (!catalogue) throw new Error(`@saasicat/core no longer exports ${name}`);

        const rows = Object.values(catalogue)
            .sort()
            .map((code) => {
                seen.add(code);
                const text = messages[code];
                if (text === undefined) throw new Error(`no English message for ${code}`);
                return `| \`${code}\` | ${escapeCell(text)} |`;
            });

        sections.push(
            `## ${title}\n\n${blurb}\n\n` +
                `| Code | Shipped English text |\n| ---- | -------------------- |\n${rows.join('\n')}`,
        );
    }

    const orphans = [...platform].filter((code) => !seen.has(code)).sort();
    if (orphans.length) {
        throw new Error(
            `codes in PLATFORM_ERROR_CODES but in no catalogue on this page: ${orphans.join(', ')}`,
        );
    }

    return [
        '# Error codes',
        '',
        'Every code a platform error carries, with the English text shipped for it.',
        '',
        '**The code is the contract, not the message.** Resolve your own translation',
        'by code — `resolveErrorMessage` takes a consumer catalogue and falls back to',
        'the text below. The administration words each one in the language its',
        'interface is in — German and English ship with it —, with the values the',
        'refusal carries. Renaming or removing a code is a breaking change; rewording',
        'a message is not.',
        '',
        'A refusal says which of its values are days (`dayParams`) and which are',
        'amounts (`moneyParams`, in the currency `params.currency` names), so a',
        'screen writes them as it writes every other day and amount:',
        '`writeDayParams` and `writeMoneyParams` from `@saasicat/core` do it.',
        'A value that is a word of the platform, such as `MONTHLY` or the `reason`',
        'a promo code is refused for, is written by its name with',
        '`writeValueParams`; `REFUSAL_VALUE_NAMES_DE` and `REFUSAL_VALUE_NAMES_EN`',
        'are the names that ship. The names of plans, quotas and features are',
        'yours to give, and so is how a month (`2026-07`) is written.',
        '',
        `Generated from \`@saasicat/core\` — ${seen.size} codes. Do not edit by hand:`,
        '`node scripts/gen-docs/index.mjs --write`.',
        '',
        sections.join('\n\n'),
        '',
    ].join('\n');
}

/** A pipe inside a table cell ends the cell. */
function escapeCell(text) {
    return text.replaceAll('|', '\\|');
}
