// PlanCatalog — format of the `config/saas.yaml` file.
// Schema source: @saasicat/spec/schemas/plan-catalog.schema.json

import type { PaymentMethodType } from './payment-gateway.types.js';

export type FeatureKey = string; // SCREAMING_SNAKE_CASE; own namespace per consumer
export type PlanId = string; // SCREAMING_SNAKE_CASE; e.g. BASIC, STANDARD, PROFESSIONAL
export type QuotaKey = string; // camelCase; e.g. users, vehicles, members, storageGb

export interface FeatureDef {
    key: FeatureKey;
    label?: string;
    icon?: string;
    /** CORE / ADVANCED / PRO / BUSINESS / ENTERPRISE_ONLY — convention. */
    tier?: string;
    plannedOnly?: boolean;
}

export interface PlanDef {
    id: PlanId;
    name?: string;
    tagline?: string;
    /** false = not selectable in self-service onboarding. Default: true. */
    marketed?: boolean;
    /** Highlighted card in onboarding (max. 1 per catalog). */
    popular?: boolean;
    /** Net monthly price. null = on request. */
    monthlyNet?: number | null;
    /** Net total amount per year. null = monthly only. */
    yearlyNet?: number | null;
    /** Map quotaKey → max value. -1 = unlimited. */
    quotas: Record<QuotaKey, number>;
    features: FeatureKey[];
}

/** App-wide marketing configuration. */
export interface PlanCatalogMarketing {
    /**
     * Allowed language pool that the app may market. First = default
     * locale. From it, the SuperAdmin activates a subset in the marketing
     * catalog (LocaleManager).
     */
    availableLocales: string[];
}

/**
 * App identity block for branding + version. Consumed by the `AdminPublicBootController`
 * and the `AdminManifestConfigFactory`; the SuperAdmin UI (platform
 * LoginPage, AdminLayout brand block) reads the same fields via PublicBoot.
 *
 * `name` = brand display name (e.g. "DemoApp", "ClubApp").
 * `label` = what stands under the name on the sign-in page (e.g. "MyApp Cockpit");
 *           left out, the page says "Administration" in its own language.
 * `version` = app version string (build info).
 * `icon` = 2-character abbreviation for the logo badge (e.g. "ma", "da").
 * `logoUrl` = optional URL to a PNG/SVG; if set, the UI renders an <img>
 *             instead of the initials badge.
 */
export interface PlanCatalogApp {
    name: string;
    label?: string;
    version?: string;
    icon?: string;
    logoUrl?: string;
}

/**
 * Notice periods, one per rhythm.
 *
 * One number for both was the shape until 2026-08-27, and it could not be right
 * for both: a yearly contract with a fortnight of notice is unusual, and a
 * monthly contract with three months of notice is void against a consumer. The
 * two are configured apart because real contracts set them apart.
 *
 * Both members are required. A missing rhythm would read as zero, and a silent
 * zero is a commercial decision nobody made — the same defect one level below
 * the one that moved these settings into the file.
 *
 * **No ceiling is enforced.** §309 Nr. 9 BGB limits the notice period in German
 * consumer contracts to one month, and an installation serving businesses is
 * not bound by it. The platform cannot know which it is, so the number is the
 * consumer app's to choose and this is the sentence that says what it costs.
 */
export interface CancellationNoticePeriods {
    /** Days of notice for a monthly subscription. */
    monthly: number;
    /** Days of notice for a yearly subscription. */
    yearly: number;
}

/**
 * Plans a tenant may not reach or leave without talking to sales.
 *
 * `asTarget`: may not be selected via self-service — typically ENTERPRISE,
 * which only a special contract activates. `asSource`: may not be left via
 * self-service — typically an active special contract.
 *
 * Both lists are required and may be empty. An empty list says out loud that
 * self-service reaches every plan, which is a decision rather than an omission.
 */
export interface SelfServiceBlockedPlans {
    asTarget: string[];
    asSource: string[];
}

/**
 * Commercial settings for the tenant-facing self-service routes.
 *
 * They live in `config/saas.yaml` and nowhere else: an operator reading the
 * file has to be reading the values that are running, with no "unless somebody
 * passed it in code" attached. The file is read at boot, so an edit lands on
 * the next restart.
 */
/**
 * Whether the operator may retire a plan version for the subscriptions already
 * on it. It reaches contracts customers have made, so it rests on a clause in
 * the operator's terms; `termsConfirmed` states that they carry it.
 */
export interface OrderlyRetirementSettings {
    termsConfirmed: boolean;
}

/**
 * What follows when a subscription ends (`SC-CANC-027`): the tenant is
 * read-only for `readOnlyDays`, and its data is deleted on the day after them;
 * its administrators are reminded `reminderDaysBefore` days before that day
 * (`SC-CANC-038`). No default for either — how long a former customer's data
 * is kept, and when it is warned, are the operator's to decide and to state in
 * its terms.
 */
export interface EndOfSubscriptionSettings {
    readOnlyDays: number;
    /**
     * The lead times, in days before the deletion day, each at least 1, none
     * twice, at least one; in any order. When each is due is
     * `deletionReminderDue`'s to answer.
     */
    reminderDaysBefore: number[];
}

export interface PlanCatalogTenantBilling {
    cancellationNoticeDays: CancellationNoticePeriods;
    selfServiceBlockedPlans: SelfServiceBlockedPlans;
    orderlyRetirement: OrderlyRetirementSettings;
    endOfSubscription: EndOfSubscriptionSettings;
}

/**
 * Who is told when the settings in the file change between two starts.
 *
 * The record inside the application is written whether or not anybody is
 * named here; mail is the addition, never the substitute. Mailed only where an
 * email port is bound — without one the boot log says so once, and the change
 * is recorded in the application only.
 */
export interface PlanCatalogNotifications {
    /** Addresses mailed when a start finds the applied settings changed. */
    settingsChanged?: string[];
}

/**
 * The legal entity on the operator's side of every contract the installation
 * concludes. A contract copies it on the day it is concluded; only the legal
 * name is required while nothing is invoiced.
 */
export interface PlanCatalogIssuer {
    legalName: string;
    addressLine1?: string;
    addressLine2?: string;
    postalCode?: string;
    city?: string;
    /** ISO 3166-1 alpha-2. */
    country?: string;
    vatId?: string;
    taxNumber?: string;
    /** Declares a changed identity as a correction of the same legal entity. */
    correctionOf?: PlanCatalogIssuerCorrection;
}

/**
 * What a changed issuer identity replaces, and why.
 *
 * The identity is the counterparty a contract names, so it moves under a
 * running contract only as a correction of that same entity. Each field names
 * the value the installation recorded before the change, `null` where it
 * recorded none; a field the change leaves alone need not be named.
 */
export interface PlanCatalogIssuerCorrection {
    legalName?: string | null;
    vatId?: string | null;
    taxNumber?: string | null;
    /** Why the same entity now reads differently. Kept in the settings record. */
    reason: string;
}

/** How the parties contracts are concluded with are numbered. */
export interface PlanCatalogSubscribers {
    /**
     * Put in front of every customer number assigned from the next start on.
     * A number keeps the prefix it was assigned with.
     */
    customerNumberPrefix?: string;
}

/** `config/saas.yaml#invoicing`: how the invoices issued from the charge journal are numbered and when they are due. */
export interface PlanCatalogInvoicing {
    /** Put in front of every invoice number: `AHP` gives `AHP-2026-000123`. */
    numberPrefix: string;
    /**
     * Days from an invoice's issue date to the day it is due (`SC-PRIC-046`),
     * unless it is collected by direct debit.
     */
    paymentTermDays: number;
    /**
     * Calendar days between an invoice collected by direct debit and the day
     * it is collected, which the invoice announces and falls due on
     * (`SC-PRIC-028`). `DIRECT_DEBIT_LEAD_DAYS` where it is not set.
     */
    directDebitLeadDays?: number;
    /**
     * What a business letter of the issuer states beyond the invoice's own
     * content, line by line — copied onto every invoice issued (`SC-PRIC-093`).
     */
    footer?: string[];
}

/** `config/saas.yaml#terms`: the operator's terms, as a version and its PDF (`SC-CFG-038`). */
export interface PlanCatalogTerms {
    /** `2026-10`, `v3.1`: letters, digits, `.`, `-` and `_`, at most 32 characters. */
    version: string;
    /** The PDF, relative to the directory of `config/saas.yaml`, or an absolute path. */
    file: string;
}

/** One account at a payment gateway, by the name `PlanCatalogPayments.accounts` gives it. */
export interface PlanCatalogPaymentAccount {
    /** The provider its bound adapter names itself as, e.g. `stripe`. */
    provider: string;
    /** What a new payment method may be at this account. Read for `newPaymentMethods` only. */
    methods?: PaymentMethodType[];
}

/**
 * The gateway accounts payment methods are taken through. Their keys are bound
 * in code from the environment, never written into the file.
 */
export interface PlanCatalogPayments {
    /** The account a new payment method is taken at. Omitted, none is taken. */
    newPaymentMethods?: string;
    /** The origins a gateway's form may send a person back to, such as `https://app.example.com`. */
    returnUrlOrigins: string[];
    /**
     * For each payment method, the calendar days a payment by it can still be
     * reversed, from the day it was recorded (`reversalPeriodOf`). No default:
     * one the start needs and finds missing refuses it.
     */
    reversalDays: Partial<Record<PaymentMethodType, number>>;
    /** Every account taking new payment methods or holding a reference in use. */
    accounts: Record<string, PlanCatalogPaymentAccount>;
    /** Where payment links lead. Omitted, the operator is offered none to send. */
    invoicePaymentLink?: PlanCatalogInvoicePaymentLink;
}

/** `config/saas.yaml#payments.invoicePaymentLink`: the addresses a payment link is built of (`SC-ADM-069`). */
export interface PlanCatalogInvoicePaymentLink {
    /** Where `GET public/payment-links/:token` is reached from outside, without the token. */
    url: string;
    /** The application's own page a use of a link ends on, which reads `state` from the query. */
    returnUrl: string;
}

/** `config/saas.yaml#tax`: the adapter an installation names, and what the operator declares to it. */
export interface PlanCatalogTax {
    /** The adapter's package name, such as `@saasicat/tax-de`. */
    adapter: string;
    /** The options the adapter's factory builds it with; the factory checks them. */
    options?: Record<string, unknown>;
}

/**
 * The part of `config/saas.yaml` that is configuration rather than catalogue.
 *
 * Declared apart so it can be handed on whole — a database catalogue takes its
 * settings from the file and its plans from the database — without anybody
 * listing the blocks again. `CATALOGUE_KEYS` names what is left over.
 */
export interface PlanCatalogSettings {
    /** App identity (branding + version), see PlanCatalogApp. */
    app: PlanCatalogApp;
    /** ISO-4217 currency code. */
    currency: string;
    /**
     * VAT rate in percent. Every installation names it unless `tax` names a
     * tax adapter, which is then the one source of every rate.
     */
    vatRate?: number;
    /** The tax adapter that decides each charge's treatment, and its options. */
    tax?: PlanCatalogTax;
    /** The installation's time zone, an IANA name; required with `tax` (`SC-PRIC-045`). */
    timeZone?: string;
    /** Commercial settings for the tenant self-service routes. */
    tenantBilling: PlanCatalogTenantBilling;
    /** App-wide marketing configuration. Optional. */
    marketing?: PlanCatalogMarketing;
    /** Who is told when the settings change between two starts. Optional. */
    notifications?: PlanCatalogNotifications;
    /** The operator's side of every contract. Optional until invoicing requires it. */
    issuer?: PlanCatalogIssuer;
    /** How subscribers are numbered. Optional. */
    subscribers?: PlanCatalogSubscribers;
    /** How invoices are numbered and when they are due; named exactly where invoices are issued. */
    invoicing?: PlanCatalogInvoicing;
    /** The operator's terms every contract records the version of. Optional until invoicing requires it. */
    terms?: PlanCatalogTerms;
    /** The payment gateway accounts. Optional until payment methods are taken. */
    payments?: PlanCatalogPayments;
}

export interface PlanCatalog extends PlanCatalogSettings {
    schemaVersion: 1;
    features?: FeatureDef[];
    /**
     * Optional. When omitted, plans come exclusively from the
     * AdminUI / DB table (Plans/PlanVersions lifecycle).
     */
    plans?: PlanDef[];
}
