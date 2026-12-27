// AUTO-GENERATED — do not edit manually.
//
// Source: @saasicat/spec/schemas/plan-catalog.schema.json
// Regenerate: `pnpm --filter @saasicat/core gen:types`
// Drift gate: tests/codegen-drift.test.js fails the PR when the schema and
// the generated output diverge.

/**
 * Language-neutral definition of a plan catalog + app identity for a SaaS app. Maintained by the consumer as a YAML/JSON file (`config/saas.yaml`) and mirrored into platform tables at backend boot.
 */
export interface PlanCatalog {
    schemaVersion: 1;
    /**
     * App identity block (branding + version). One installation serves one application, so this is the only place it is named. Consumed by AdminPublicBootController + AdminManifestConfigFactory.
     */
    app: {
        /**
         * Brand display name (e.g. "My App").
         */
        name: string;
        /**
         * Stands under the name on the sign-in page (e.g. "MyApp Cockpit"). Left out, the page says "Administration" in its own language.
         */
        label?: string;
        /**
         * App version string (build info).
         */
        version?: string;
        /**
         * Short abbreviation for the logo badge (e.g. "ma", "da").
         */
        icon?: string;
        /**
         * Optional URL to PNG/SVG; when set, the UI renders an <img> instead of the initials badge.
         */
        logoUrl?: string;
    };
    /**
     * ISO 4217 currency code. EUR-only in phase 1.
     */
    currency: string;
    /**
     * VAT rate as a percentage: 19 means 19 %. Required (even when 0) unless `tax` names a tax adapter, and not allowed beside one: the adapter is then the one source of every rate. Every tax rate in SaaSiCat is a percentage, so a value between 0 and 1, the shape of a fraction such as 0.19, is refused.
     */
    vatRate?: number;
    /**
     * The tax adapter that decides each charge's treatment for this installation's issuer (ADR 0013), and the options the operator gives it. The application binds the adapter's factory in code, as it binds a payment gateway; the start refuses a name the bound factory does not carry. With `tax`, `timeZone` is required and `vatRate` is not allowed.
     */
    tax?: {
        /**
         * The adapter's package name, such as `@saasicat/tax-de`.
         */
        adapter: string;
        /**
         * What the operator declares to the adapter, such as `smallBusiness: true`. The adapter checks them when it is built.
         */
        options?: {
            [k: string]: unknown;
        };
    };
    /**
     * The installation's time zone, an IANA name such as `Europe/Berlin`: the calendar in which the days of a period count for its tax (SC-PRIC-045), and the one a subscription's billing window is opened in — billed on the day it opens there, each period beginning on that day at the time of day it opened (SC-SUB-051). A window keeps the zone it was opened in, so setting or changing this moves no running window; the next one opened takes it (SC-SUB-052). UTC where the file names none. Required with `tax`; the start refuses a name the runtime does not know.
     */
    timeZone?: string;
    /**
     * Commercial settings for the tenant-facing self-service routes. Required, and required member by member: every one of these has a money or a legal consequence, and a value left out is still a decision — just an invisible one. The file is read at boot, so a change lands on the next restart.
     */
    tenantBilling: {
        /**
         * Days of notice before a term ends, one number per rhythm. A cancellation declared after the window has closed takes effect at the first period end that actually serves the notice. Two numbers rather than one because a monthly and a yearly contract cannot share a notice period: a fortnight is unusual on a year, and three months is void against a consumer on a month. No ceiling is enforced — §309 Nr. 9 BGB caps it at one month in German consumer contracts, and an installation serving businesses is not bound by that.
         */
        cancellationNoticeDays: {
            /**
             * Notice days on a monthly rhythm. 0 means there is no door to be shut out of: a cancellation on the last day still lands at the term end.
             */
            monthly: number;
            /**
             * Notice days on a yearly rhythm. Raise it and the cut is hard — a declaration made after the window lands one full year later.
             */
            yearly: number;
        };
        /**
         * Plans a tenant may not move to or away from without talking to sales. Both lists are required and may be empty; an empty list is the explicit statement that self-service reaches every plan.
         */
        selfServiceBlockedPlans: {
            /**
             * Plan IDs that may not be selected via self-service — typically ENTERPRISE, which only a special contract activates.
             */
            asTarget: string[];
            /**
             * Plan IDs that may not be left via self-service — typically an active special contract, whose change goes through sales.
             */
            asSource: string[];
        };
        /**
         * Whether the operator may retire a plan version for the subscriptions already on it — end it, or raise its price, with three calendar months of notice and a named replacement. It reaches contracts customers have already made, so it rests on a clause in the operator's terms, legally reviewed; without one only the rule that a subscription keeps its version applies.
         */
        orderlyRetirement: {
            /**
             * true states that the operator's terms carry that clause. Only then does the admin offer a retirement and the server accept one; false refuses it.
             */
            termsConfirmed: boolean;
        };
        /**
         * What follows when a subscription ends. The tenant is read-only for a period in which it can still read and export its data, and its data is deleted on the day after it. There is no default: how long a former customer's data is kept is the operator's to decide and to state in its terms, and a period read from nowhere would be a promise nobody made.
         */
        endOfSubscription: {
            /**
             * Days the tenant stays read-only after its subscription ended. The deletion day is the first day after them, in the installation's zone, and is fixed when the end is recorded: a later change applies, once the application has restarted, to the ends recorded after that.
             */
            readOnlyDays: number;
            /**
             * Days before the deletion day on which the tenant's administrators are reminded that its data goes and where to take the export, in any order. A reminder is due from the day that many days before the deletion day, in the installation's zone. Lead times that have passed when the subscription ends, or while no run ran, are covered by one reminder sent at once, and none is sent twice; a lead time the read-only period is too short for still gives notice that way. The file is read when the application starts, so a later change applies once it has restarted, to ends recorded before too, and repeats no reminder already sent. There is no default: when a former customer is warned is the operator's to decide and to state in its terms, as the period is.
             *
             * @minItems 1
             */
            reminderDaysBefore: [number, ...number[]];
        };
    };
    /**
     * App-wide marketing configuration..
     */
    marketing?: {
        /**
         * Allowed language pool the app may market. First = default locale. From it the SuperAdmin activates a subset in the marketing catalog (LocaleManager).
         *
         * @minItems 1
         */
        availableLocales: [string, ...string[]];
    };
    /**
     * Who is told when something in this file changes between two starts. The record inside the application is written either way; mail is the addition, never the substitute. Optional: an installation of one operator who signs in daily needs nothing here.
     */
    notifications?: {
        /**
         * Addresses mailed when the settings applied at a start differ from the ones applied at the previous start. Mailed only where an email port is bound (`adapters.email`); without one the boot log says so once and the change is recorded in the application only. An empty list names nobody.
         */
        settingsChanged?: string[];
    };
    /**
     * The legal entity on the operator's side of every contract this installation concludes, and later of every invoice it issues. A contract copies it on the day it is concluded, so the contract keeps naming its counterparty after this block changes. Required where the application concludes contracts — `tenantBilling.contractFreeze`, a checkout offer's `conclusion` or `SubscriptionContractModule` — whose start refuses a file without it, since no contract is concluded with nobody on the operator's side (SC-AUD-020). An installation that concludes none may leave it out.
     */
    issuer?: {
        /**
         * The registered name, legal form included, as a contract names the party (e.g. "Example Software GmbH"). Compared with the recorded one after the surrounding whitespace is taken off, so a value that is only whitespace is not a name at all.
         */
        legalName: string;
        /**
         * Street and number.
         */
        addressLine1?: string;
        /**
         * A second address line, such as a building or a c/o.
         */
        addressLine2?: string;
        postalCode?: string;
        city?: string;
        /**
         * ISO 3166-1 alpha-2 country code, e.g. DE.
         */
        country?: string;
        /**
         * VAT identification number, e.g. DE123456789.
         */
        vatId?: string;
        /**
         * The tax number the issuer's tax office assigned, where it is stated beside or instead of the VAT identification number.
         */
        taxNumber?: string;
        /**
         * Declares that a changed `legalName`, `vatId` or `taxNumber` corrects the same legal entity rather than naming another one -- a misspelt name, a tax identifier that was wrong or missing, a change of name the entity went through. Without it a start that finds a different identity recorded is refused while contracts concluded under the previous one still run, because moving a contract to another legal entity is a transfer and not an edit of a setting. Name here, for every identity field the change moves, the value the installation recorded before it -- `null` where it recorded none. The declaration is needed only for the start that carries the change; a later deploy may drop it. It carries no date of its own: the settings record dates the start that applied it, and where the legal change has a date of its own it belongs in `reason`.
         */
        correctionOf?: {
            /**
             * The registered name being replaced, or `null` where none was recorded.
             */
            legalName?: string | null;
            /**
             * The VAT identification number being replaced, or `null` where none was recorded.
             */
            vatId?: string | null;
            /**
             * The tax number being replaced, or `null` where none was recorded.
             */
            taxNumber?: string | null;
            /**
             * Why the same entity now reads differently, e.g. "Change of legal form, registered 2026-07-01". Kept in the settings record with both value trees.
             */
            reason: string;
        };
    };
    /**
     * How the parties this installation concludes contracts with are numbered.
     */
    subscribers?: {
        /**
         * Put in front of every customer number assigned from the next start on: `K-` gives K-10001. A customer number keeps the prefix it was assigned with, so changing this renumbers nobody. Omitted, a customer number is the number alone.
         */
        customerNumberPrefix?: string;
    };
    /**
     * Invoices issued from the charge journal (SC-PRIC-096). Named exactly where the application wires `tenantBilling.chargeJournal.invoices`; the start refuses the one without the other. Needs `tax`, whose adapter decides an invoice's treatment, checks its content and computes its tax, and `issuer`, the party every invoice names.
     */
    invoicing?: {
        /**
         * Put in front of every invoice number: `AHP` gives AHP-2026-000123. The installation is one range of its issuer, numbered from 1 again each year as `timeZone` counts it (SC-PRIC-072). Once an invoice exists, the start refuses another prefix (SC-PRIC-024).
         */
        numberPrefix: string;
        /**
         * Days from an invoice's issue date to the day it is due (SC-PRIC-046): 14 makes an invoice issued on 1 March due on 15 March; 0 makes it due on the day it is issued. Required, because a term is part of what the subscriber is asked to pay and none is assumed. An invoice collected by direct debit is due on the day it is collected instead, which `directDebitLeadDays` sets.
         */
        paymentTermDays: number;
        /**
         * Calendar days between an invoice that is collected by SEPA direct debit and the day it is collected, which the invoice announces with the amount and the mandate reference and on which it falls due (SC-PRIC-028, SC-PRIC-046): with 14, an invoice issued on 1 March is collected from 15 March. Fourteen days unless set, the SEPA rulebook's own notice. A shorter one has to be what the mandate the subscriber accepted provides for — the mandate Stripe shows when a direct debit is set up provides for two days.
         */
        directDebitLeadDays?: number;
        /**
         * Lines a business letter of the issuer has to state beyond the invoice's own content, printed at the foot of every page of its document: the register court and number and the managing directors of a GmbH (§ 35a GmbHG), a bank account to pay into, and the like — e.g. ["Amtsgericht München HRB 123456 · Geschäftsführer: Erika Muster", "IBAN DE02 1203 0000 0000 2020 51 · BIC BYLADEM1001"]. An invoice copies them on its issue date, so a later change leaves the invoices issued before as they were (SC-PRIC-093). At most six lines of 120 characters, which is what fits the foot of a page.
         *
         * @maxItems 6
         */
        footer?:
            | []
            | [string]
            | [string, string]
            | [string, string, string]
            | [string, string, string, string]
            | [string, string, string, string, string]
            | [string, string, string, string, string, string];
    };
    /**
     * The operator's terms, as a version and a file (SC-CFG-038). The start archives each new version once, with its checksum, and refuses a different file under a version already archived: a changed file is a new version. Every contract records the version named when the subscriber concludes or changes it, and a successor the operator or the platform writes keeps the version of the contract it replaces (SC-AUD-016). Required with `invoicing`; named without it, the terms are archived and recorded all the same.
     */
    terms?: {
        /**
         * The name of this version — `2026-10`, `v3.1`: letters, digits, `.`, `-` and `_`, at most 32 characters, since it stands in a contract's confirmation, in the name of the file attached to it and in the audit log.
         */
        version: string;
        /**
         * The PDF of this version, relative to the directory of this file — `agb-2026-10.pdf` beside `config/saas.yaml` — or an absolute path. Recognised as a PDF by its first bytes, not by its name.
         */
        file: string;
    };
    /**
     * The payment gateway accounts this installation takes payment methods through. SaaSiCat keeps the gateway's reference to a payment method and its masked details, never a card number or an IBAN. The keys and the webhook secret of each account are bound in the application's code from the environment and never written here.
     */
    payments?: {
        /**
         * The account a new payment method is taken at, at sign-up and when a tenant changes its payment method. It names one of `accounts`, which then has to list its `methods`. Omitted, no new payment method is taken, and the accounts listed stay for the references they hold.
         */
        newPaymentMethods?: string;
        /**
         * The origins a gateway's form may send a person back to, e.g. `https://app.example.com`: the scheme, the host and a port, no path. A sign-up or a tenant naming a success or cancel URL at any other origin is refused, so the operator's own payment form cannot be made to forward somebody to a page of a stranger's choosing.
         *
         * @minItems 1
         */
        returnUrlOrigins: [string, ...string[]];
        /**
         * For each payment method, how many calendar days a payment made by it can still be taken back — a returned direct debit, a chargeback — counted in the installation's `timeZone` from the day the payment was recorded, the last day whole. A subscriber whose tenants are all deleted keeps its contact data and payment methods until every one of its payments is past its period. SaaSiCat cannot observe the period, so the operator names it, without a default: a SEPA direct debit can be disputed for thirteen months where the mandate is contested, which `sepa_debit: 397` covers; how long a card payment can be charged back is the card scheme's and the operator's acquirer's to say. Each payment keeps the end its period had when it was recorded. A start is refused while a payment method the account `newPaymentMethods` names offers, or one in use, has no period here.
         */
        reversalDays: {
            card?: number;
            sepa_debit?: number;
        };
        /**
         * Every gateway account by the name its webhook route carries: `/webhooks/payment/<name>`. An account that still holds a payment method in use stays listed after another takes the new ones, so its callbacks keep being handled; a start that finds a stored reference to an account missing here refuses, naming the account.
         */
        accounts: {
            [k: string]: PaymentGatewayAccount;
        };
        /**
         * Lets the operator mail a payment link for an invoice its deleted tenant left open: the subscriber pays it on a page at the account `newPaymentMethods` names, without a sign-in. Omitted, no payment link is offered. The token is part of the path, so keep that path out of the request logs of the application and of any proxy before it.
         */
        invoicePaymentLink?: {
            /**
             * Where the platform's route `GET public/payment-links/:token` is reached from outside, without the token: the application's origin, its global prefix and `/public/payment-links`, e.g. `https://app.example.com/api/v1/public/payment-links`. The mailed link is this address and the token. A start refuses anything but `https:`, except on `localhost` and `127.0.0.1`.
             */
            url: string;
            /**
             * The application's page, readable without a sign-in, that whoever followed a link ends on, at one of `returnUrlOrigins`. It reads `state` from the query: `completed` or `cancelled` from the gateway's page, and `paid`, `pending`, `not-payable` or `unavailable` where the link led to none.
             */
            returnUrl: string;
        };
    };
    /**
     * Master list of all feature flags of the project. Plans may only reference keys declared here.
     */
    features?: FeatureDef[];
    /**
     * Optional. When omitted, plans come exclusively from the AdminUI / DB.
     */
    plans?: PlanDef[];
}
/**
 * One account at a payment gateway: a merchant account whose keys the application binds.
 */
export interface PaymentGatewayAccount {
    /**
     * The gateway the account is at, as its adapter names itself: `stripe` for @saasicat/payment-stripe. A start refuses an account whose bound adapter names another.
     */
    provider: string;
    /**
     * The payment methods a new payment method may be at this account: `card`, `sepa_debit`. Required for the account `newPaymentMethods` names and read for no other.
     *
     * @minItems 1
     */
    methods?: ['card' | 'sepa_debit', ...('card' | 'sepa_debit')[]];
}
export interface FeatureDef {
    /**
     * SCREAMING_SNAKE_CASE; unique per catalog.
     */
    key: string;
    label?: string;
    icon?: string;
    /**
     * Optional logical group. Convention: CORE / ADVANCED / PRO / BUSINESS / ENTERPRISE_ONLY.
     */
    tier?: string;
    /**
     * Marks that the feature is not in production (no plan or bundle references it).
     */
    plannedOnly?: boolean;
}
export interface PlanDef {
    /**
     * Plan ID. Freely chosen by the consumer (BASIC, STANDARD, ...). Ends up as a string in Subscription.plan.
     */
    id: string;
    name?: string;
    tagline?: string;
    /**
     * false = not selectable in self-service onboarding (e.g. ENTERPRISE).
     */
    marketed?: boolean;
    /**
     * Highlighted card in onboarding (max. 1 per catalog).
     */
    popular?: boolean;
    /**
     * Net monthly price. null = on request (sales contact).
     */
    monthlyNet?: number | null;
    /**
     * Net total amount per year for BillingCycle=YEARLY (not the effective monthly price). null = monthly only.
     */
    yearlyNet?: number | null;
    quotas: {
        /**
         * -1 = unlimited; 0 = not allowed; >0 = hard upper limit.
         *
         * This interface was referenced by `undefined`'s JSON-Schema definition
         * via the `patternProperty` "^[a-z][A-Za-z0-9]*$".
         */
        [k: string]: number;
    };
    /**
     * List of included feature keys; all must exist in features[].key.
     */
    features: string[];
}
