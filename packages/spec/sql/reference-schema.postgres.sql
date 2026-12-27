-- =============================================================================
-- SaaSiCat — PostgreSQL reference schema (DERIVED ARTIFACT).
-- =============================================================================
--
-- Generated via `pnpm run gen:sql` from the prisma-fragments:
--   prisma-fragments/01-subscription.prisma
--   prisma-fragments/02-promo-code.prisma
--   prisma-fragments/03-plan-versions.prisma
--   prisma-fragments/04-audit-log.prisma
--   prisma-fragments/05-bundle.prisma
--   prisma-fragments/06-catalog-entries.prisma
--   prisma-fragments/07-promotion.prisma
--   prisma-fragments/08-subscription-contract.prisma
--   prisma-fragments/09-pending-registration.prisma
--   prisma-fragments/10-super-admin.prisma
--   prisma-fragments/11-subscription-bundle.prisma
--   prisma-fragments/12-applied-settings.prisma
--   prisma-fragments/13-subscriber.prisma
--   prisma-fragments/14-payments.prisma
--   prisma-fragments/15-subscriber-ledger.prisma
--   prisma-fragments/16-maintenance-window.prisma
--   prisma-fragments/17-subscription-notice.prisma
--   prisma-fragments/18-version-retirement.prisma
--   prisma-fragments/19-bundle-version-retirement.prisma
--   prisma-fragments/20-subscription-invoice.prisma
--   prisma-fragments/21-feature-withdrawal.prisma
--   prisma-fragments/22-subscription-invoice-archive.prisma
--   prisma-fragments/23-subscription-invoice-collection.prisma
--   prisma-fragments/24-subscriber-payments.prisma
--   prisma-fragments/25-terms.prisma
--   prisma-fragments/26-contract-confirmation.prisma
--   prisma-fragments/27-subscriber-join.prisma
--   prisma-fragments/28-tenant-access-hold.prisma
--   prisma-fragments/29-subscription-end.prisma
--   prisma-fragments/30-subscription-end-announcement.prisma
--   prisma-fragments/31-tenant-export-download.prisma
--   prisma-fragments/32-installation-mark.prisma
--   prisma-fragments/33-subscriber-tenant-deletion.prisma
--   prisma-fragments/34-subscriber-shrink.prisma
-- plus the normative constraints from sql/constraints.postgres.sql.
-- Do not edit by hand — change the fragments/constraints and regenerate.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'PENDING_SALES');

-- CreateEnum
CREATE TYPE "PromoCodeValueType" AS ENUM ('PERCENT', 'ABSOLUTE');

-- CreateEnum
CREATE TYPE "PromoCodeDurationType" AS ENUM ('ONCE', 'MONTHS', 'BILLING_CYCLES');

-- CreateEnum
CREATE TYPE "PromoCodeStatus" AS ENUM ('ACTIVE', 'PAUSED', 'EXHAUSTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PromoCodeRedemptionStatus" AS ENUM ('ACTIVE', 'REVERSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SubscriptionContractStatus" AS ENUM ('active', 'scheduled', 'terminated', 'superseded');

-- CreateEnum
CREATE TYPE "ContractLineItemKind" AS ENUM ('plan', 'bundle', 'quota', 'feature', 'discount');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING_EMAIL_VERIFICATION', 'EMAIL_VERIFIED', 'PLAN_SELECTED', 'CHECKOUT_STARTED', 'EXPIRED', 'DELETED');

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "billingCycle" "BillingCycle" NOT NULL DEFAULT 'YEARLY',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
    "trialEndsAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "canceledEffectiveAt" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "minimumTermUntil" TIMESTAMP(3),
    "billingAnchorDay" INTEGER,
    "billingTimeZone" TEXT,
    "planVersionId" TEXT NOT NULL,
    "trialEntitlementPlan" TEXT,
    "postTrialPlan" TEXT,
    "pendingPlan" TEXT,
    "pendingBillingCycle" "BillingCycle",
    "pendingEffectiveAt" TIMESTAMP(3),
    "pendingChangeVersionId" TEXT,
    "pendingTermsVersion" TEXT,
    "pendingCancellationNoticeDays" INTEGER,
    "pendingAgreedAt" TIMESTAMP(3),
    "customMonthlyNet" DECIMAL(10,2),
    "customLimits" JSONB,
    "customNote" TEXT,
    "isPilot" BOOLEAN NOT NULL DEFAULT false,
    "pilotEndsAt" TIMESTAMP(3),
    "pilotNote" TEXT,
    "checkoutOfferId" TEXT,
    "packageSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkout_offers" (
    "id" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "planVersionId" TEXT,
    "billingCycle" TEXT NOT NULL,
    "promotionId" TEXT,
    "promoCode" TEXT,
    "bundles" JSONB NOT NULL DEFAULT '[]',
    "bundleVersionIds" JSONB NOT NULL DEFAULT '[]',
    "priceBreakdown" JSONB NOT NULL,
    "lineItems" JSONB NOT NULL DEFAULT '[]',
    "promotionSnapshots" JSONB NOT NULL DEFAULT '[]',
    "promoCodeSnapshot" JSONB,
    "locale" TEXT NOT NULL DEFAULT 'de',
    "validUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'open',
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkout_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "valueType" "PromoCodeValueType" NOT NULL,
    "value" DECIMAL(8,2) NOT NULL,
    "durationType" "PromoCodeDurationType" NOT NULL DEFAULT 'ONCE',
    "durationValue" INTEGER,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "maxRedemptions" INTEGER,
    "redemptionsCount" INTEGER NOT NULL DEFAULT 0,
    "heldCount" INTEGER NOT NULL DEFAULT 0,
    "appliesToPlans" TEXT[],
    "appliesToBilling" "BillingCycle",
    "firstTimeCustomersOnly" BOOLEAN NOT NULL DEFAULT true,
    "minimumPlanAmountGross" DECIMAL(10,2),
    "allowZeroInvoice" BOOLEAN NOT NULL DEFAULT false,
    "status" "PromoCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "campaignTag" TEXT,
    "revenueDeductionAccount" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_redemptions" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "appliedValueType" "PromoCodeValueType" NOT NULL,
    "appliedValue" DECIMAL(8,2) NOT NULL,
    "appliedDurationType" "PromoCodeDurationType" NOT NULL,
    "appliedDurationValue" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "status" "PromoCodeRedemptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),

    CONSTRAINT "promo_code_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_holds" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "checkoutOfferId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "handedOverTx" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_code_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_validation_logs" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT,
    "codeAttempt" TEXT NOT NULL,
    "ipHash" TEXT,
    "sessionId" TEXT,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_code_validation_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_versions" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "baseVersionId" TEXT,
    "features" JSONB NOT NULL,
    "quotas" JSONB NOT NULL,
    "monthlyNet" DECIMAL(10,2) NOT NULL,
    "yearlyNet" DECIMAL(10,2) NOT NULL,
    "marketed" BOOLEAN NOT NULL DEFAULT true,
    "publishedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "publishedChanges" JSONB,
    "changeNote" TEXT NOT NULL,
    "nonRegressive" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "publishedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plan_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "userId" TEXT,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changes" JSONB,
    "actorTag" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bundles" (
    "id" TEXT NOT NULL,
    "bundleKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "i18n" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "bundles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bundle_versions" (
    "id" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "baseVersionId" TEXT,
    "features" JSONB NOT NULL,
    "quotas" JSONB NOT NULL DEFAULT '{}',
    "compatibility" JSONB NOT NULL DEFAULT '{}',
    "pricingOverrides" JSONB NOT NULL DEFAULT '[]',
    "monthlyNet" DECIMAL(10,2),
    "yearlyNet" DECIMAL(10,2),
    "marketed" BOOLEAN NOT NULL DEFAULT true,
    "publishedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "publishedChanges" JSONB,
    "changeNote" TEXT NOT NULL DEFAULT '',
    "nonRegressive" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "publishedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bundle_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capability_catalog_entries" (
    "id" TEXT NOT NULL,
    "capabilityKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "featureKey" TEXT,
    "bundleKey" TEXT,
    "codeStatus" TEXT NOT NULL DEFAULT 'active',
    "owner" TEXT,
    "kind" TEXT NOT NULL,
    "replacementKey" TEXT,
    "deprecatedAt" TIMESTAMP(3),
    "removalPlannedAt" TIMESTAMP(3),
    "reason" TEXT,
    "i18n" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "capability_catalog_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_catalog_entries" (
    "id" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "marketingLabel" TEXT,
    "marketingDescription" TEXT,
    "icon" TEXT,
    "tier" TEXT,
    "core" BOOLEAN NOT NULL DEFAULT false,
    "requires" TEXT[],
    "replaces" TEXT[],
    "successorKey" TEXT,
    "discoveryStatus" TEXT NOT NULL DEFAULT 'pending',
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "approvedSignature" TEXT,
    "plannedOnly" BOOLEAN NOT NULL DEFAULT false,
    "i18n" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "feature_catalog_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quota_catalog_entries" (
    "id" TEXT NOT NULL,
    "quotaKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "unit" TEXT NOT NULL,
    "featureKey" TEXT,
    "usageProvider" TEXT,
    "enforcementMode" TEXT NOT NULL DEFAULT 'soft',
    "discoveryStatus" TEXT NOT NULL DEFAULT 'pending',
    "replaces" TEXT[],
    "successorKey" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "approvedSignature" TEXT,
    "i18n" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "quota_catalog_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_projections" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetVersionId" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'de',
    "displayLabel" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "badge" TEXT NOT NULL DEFAULT '',
    "topFeatures" JSONB NOT NULL DEFAULT '[]',
    "trialEnabled" BOOLEAN NOT NULL DEFAULT false,
    "trialDays" INTEGER NOT NULL DEFAULT 30,
    "priceTag" TEXT,
    "ctaLabel" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "highlight" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_projections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_settings" (
    "id" TEXT NOT NULL DEFAULT 'marketing-settings',
    "activeLocales" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" TEXT NOT NULL,
    "internalLabel" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "targetType" TEXT NOT NULL DEFAULT 'PLAN',
    "appliesTo" JSONB NOT NULL DEFAULT '[]',
    "billingCycle" TEXT NOT NULL DEFAULT 'both',
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "onlyLocales" JSONB,
    "requiresCoupon" BOOLEAN NOT NULL DEFAULT false,
    "codes" JSONB NOT NULL DEFAULT '[]',
    "color" TEXT NOT NULL DEFAULT '#2563eb',
    "i18n" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_contracts" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "subscriberSnapshot" JSONB NOT NULL,
    "issuerSnapshot" JSONB,
    "partiesMigrated" BOOLEAN NOT NULL DEFAULT false,
    "taxTreatment" JSONB,
    "cancellationNoticeDays" INTEGER NOT NULL,
    "termsVersion" TEXT,
    "agreedAt" TIMESTAMP(3) NOT NULL,
    "confirmationDue" BOOLEAN NOT NULL DEFAULT false,
    "status" "SubscriptionContractStatus" NOT NULL DEFAULT 'active',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveUntil" TIMESTAMP(3),
    "originalOfferId" TEXT,
    "originalPlanVersionId" TEXT,
    "originalBundleVersionIds" JSONB NOT NULL DEFAULT '[]',
    "entitlementSnapshot" JSONB,
    "priceSnapshot" JSONB NOT NULL,
    "promotionSnapshots" JSONB NOT NULL DEFAULT '[]',
    "promoCodeSnapshots" JSONB NOT NULL DEFAULT '[]',
    "termsSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_line_items" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "kind" "ContractLineItemKind" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sourceVersionId" TEXT,
    "titleSnapshot" TEXT NOT NULL,
    "descriptionSnapshot" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit" TEXT,
    "priceNet" DECIMAL(10,2) NOT NULL,
    "priceGross" DECIMAL(10,2) NOT NULL,
    "billingCycle" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "taxAmount" DECIMAL(10,2) NOT NULL,
    "minimumTermUntil" TIMESTAMP(3),
    "featuresSnapshot" JSONB NOT NULL DEFAULT '[]',
    "quotaEffectsSnapshot" JSONB NOT NULL DEFAULT '{}',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingRegistration" (
    "id" TEXT NOT NULL,
    "tenantName" TEXT NOT NULL,
    "tenantSlug" TEXT,
    "salutation" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'de',
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION',
    "currentStep" INTEGER NOT NULL DEFAULT 2,
    "emailVerifiedAt" TIMESTAMP(3),
    "otpHash" TEXT,
    "otpExpiresAt" TIMESTAMP(3),
    "otpSendCount" INTEGER NOT NULL DEFAULT 1,
    "lastOtpSentAt" TIMESTAMP(3),
    "otpAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "selectedPlanId" TEXT,
    "configJson" JSONB,
    "billingCycle" TEXT,
    "appliedPromoCode" TEXT,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "country" TEXT,
    "vatId" TEXT,
    "taxNumber" TEXT,
    "business" BOOLEAN,
    "vatIdCheck" JSONB,
    "checkoutSessionId" TEXT,
    "checkoutGatewayAccount" TEXT,
    "gatewayCustomerRef" TEXT,
    "checkoutStartedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PendingRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "super_admin_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "platformRole" TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "super_admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "super_admin_mfa" (
    "userId" TEXT NOT NULL,
    "secret" TEXT,
    "enabledAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "super_admin_mfa_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "subscription_bundles" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "bundleVersionId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "minimumTermEndsAt" TIMESTAMP(3),
    "billingCycle" TEXT,
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "pendingBundleVersionId" TEXT,
    "pendingVersionEffectiveAt" TIMESTAMP(3),
    "pendingTermsVersion" TEXT,
    "pendingCancellationNoticeDays" INTEGER,
    "pendingAgreedAt" TIMESTAMP(3),
    "agreedTermsVersion" TEXT,
    "agreedCancellationNoticeDays" INTEGER,
    "agreedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "canceledEffectiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_bundles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applied_settings" (
    "id" TEXT NOT NULL DEFAULT 'installation',
    "fingerprint" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applied_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings_changes" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "noticedAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "current" JSONB NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedBy" TEXT,

    CONSTRAINT "settings_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscribers" (
    "id" TEXT NOT NULL,
    "customerSequence" SERIAL NOT NULL,
    "customerNumberPrefix" TEXT NOT NULL DEFAULT '',
    "legalName" TEXT NOT NULL,
    "vatId" TEXT,
    "taxNumber" TEXT,
    "business" BOOLEAN,
    "currentVatIdCheckId" TEXT,
    "vatIdSince" TIMESTAMP(3),
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "country" TEXT,
    "invoiceEmail" TEXT,
    "migrated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscribers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tenants" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unlinkedAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_corrections" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "corrected" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "correctedBy" TEXT NOT NULL,
    "correctedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriber_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tax_origin_changes" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "changed" JSONB NOT NULL,
    "changedBy" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,

    CONSTRAINT "subscriber_tax_origin_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_vat_id_checks" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "vatId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "valid" BOOLEAN NOT NULL,
    "service" TEXT NOT NULL,
    "confirmation" JSONB NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriber_vat_id_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_payment_methods" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "paymentMethodRef" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "brand" TEXT,
    "last4" TEXT NOT NULL,
    "expiryMonth" INTEGER,
    "expiryYear" INTEGER,
    "country" TEXT,
    "bankCode" TEXT,
    "mandateReference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "replacedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriber_payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_payment_method_setups" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "sessionRef" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_payment_method_setups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEventLog" (
    "id" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "sessionId" TEXT,
    "status" TEXT NOT NULL,
    "payload" JSONB,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEventLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_ledger_entries" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "contractLineItemId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL,
    "amountNet" DECIMAL(10,2) NOT NULL,
    "bookedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correctsChargeId" TEXT,
    "correctedInvoiceId" TEXT,
    "correctionReason" TEXT,

    CONSTRAINT "subscriber_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_windows" (
    "id" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedBy" TEXT,

    CONSTRAINT "maintenance_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_notices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "recipients" JSONB,
    "channel" TEXT,
    "recipientCount" INTEGER,
    "recipientsForgottenAt" TIMESTAMP(3),

    CONSTRAINT "subscription_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "version_retirements" (
    "id" TEXT NOT NULL,
    "retiredPlanVersionId" TEXT NOT NULL,
    "retiredPlanKey" TEXT NOT NULL,
    "retiredVersion" INTEGER NOT NULL,
    "replacementPlanVersionId" TEXT NOT NULL,
    "replacementPlanKey" TEXT NOT NULL,
    "replacementVersion" INTEGER NOT NULL,
    "announcedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "announcedBy" TEXT NOT NULL,

    CONSTRAINT "version_retirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bundle_version_retirements" (
    "id" TEXT NOT NULL,
    "retiredBundleVersionId" TEXT NOT NULL,
    "retiredBundleKey" TEXT NOT NULL,
    "retiredVersion" INTEGER NOT NULL,
    "replacementBundleVersionId" TEXT NOT NULL,
    "replacementBundleKey" TEXT NOT NULL,
    "replacementVersion" INTEGER NOT NULL,
    "announcedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "announcedBy" TEXT NOT NULL,

    CONSTRAINT "bundle_version_retirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoices" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "numberPrefix" TEXT NOT NULL,
    "numberYear" INTEGER NOT NULL,
    "numberSequence" INTEGER NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "chainId" TEXT NOT NULL,
    "chainStep" INTEGER NOT NULL DEFAULT 0,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "servicePeriodFrom" DATE NOT NULL,
    "servicePeriodUntil" DATE NOT NULL,
    "payment" JSONB,
    "collectionDate" DATE,
    "currency" TEXT NOT NULL,
    "issuerParty" JSONB NOT NULL,
    "subscriberParty" JSONB NOT NULL,
    "footer" JSONB NOT NULL DEFAULT '[]',
    "testOperation" BOOLEAN NOT NULL DEFAULT false,
    "taxTreatment" JSONB NOT NULL,
    "taxes" JSONB NOT NULL,
    "totalNet" DECIMAL(12,2) NOT NULL,
    "totalTax" DECIMAL(12,2) NOT NULL,
    "totalGross" DECIMAL(12,2) NOT NULL,
    "paidOnIssue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "chargeId" TEXT NOT NULL,
    "contractLineItemId" TEXT NOT NULL,
    "chainStep" INTEGER NOT NULL DEFAULT 0,
    "correctedPosition" INTEGER,
    "correctsPosition" INTEGER,
    "title" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodUntil" DATE NOT NULL,
    "amountNet" DECIMAL(10,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "subscription_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_cancellations" (
    "id" TEXT NOT NULL,
    "cancelledInvoiceId" TEXT NOT NULL,
    "cancellationInvoiceId" TEXT NOT NULL,
    "replacementInvoiceId" TEXT,
    "reason" TEXT NOT NULL,
    "correctedSubscriber" JSONB,
    "deliverTo" TEXT,
    "cancelledBy" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_invoice_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_documents" (
    "invoiceId" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "renderedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "deliveryClaimedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "deliveredTo" TEXT,

    CONSTRAINT "subscription_invoice_documents_pkey" PRIMARY KEY ("invoiceId")
);

-- CreateTable
CREATE TABLE "subscription_invoice_numbers" (
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "subscription_invoice_numbers_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "feature_withdrawals" (
    "id" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "liftedFrom" TIMESTAMP(3),
    "reductions" JSONB NOT NULL DEFAULT '[]',
    "announcedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "announcedBy" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "liftedBy" TEXT,
    "toldAt" TIMESTAMP(3),

    CONSTRAINT "feature_withdrawals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_archive" (
    "invoiceId" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_invoice_archive_pkey" PRIMARY KEY ("invoiceId")
);

-- CreateTable
CREATE TABLE "subscription_invoice_collections" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "attemptKey" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "paymentMethodType" TEXT NOT NULL,
    "customerRef" TEXT NOT NULL,
    "paymentMethodRef" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "paymentRef" TEXT,
    "failureReason" TEXT,
    "failureCode" TEXT,
    "submittedAt" TIMESTAMP(3),
    "heldAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "collectOn" DATE,
    "announcedAt" TIMESTAMP(3),
    "followedUpAt" TIMESTAMP(3),

    CONSTRAINT "subscription_invoice_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_payments" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "collectionId" TEXT,
    "paymentPageId" TEXT,
    "gatewayAccount" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "gatewayRef" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversibleUntil" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriber_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_settlements" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reversalId" TEXT,
    "cancellationId" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_invoice_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_credits" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "originPaymentId" TEXT,
    "originInvoiceId" TEXT,
    "originReversalId" TEXT,
    "originCancellationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriber_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_credit_entries" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "refundId" TEXT,
    "reversalId" TEXT,
    "reference" TEXT,
    "paidOn" DATE,
    "recordedBy" TEXT,
    "note" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriber_credit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_refunds" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "gatewayRef" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_reversals" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "gatewayRef" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "fromCredit" DECIMAL(12,2) NOT NULL,
    "reinstated" DECIMAL(12,2) NOT NULL,
    "reinstatedToCases" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reinstatedAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_reconciliation_cases" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "refundId" TEXT,
    "reversalId" TEXT,
    "gatewayAccount" TEXT NOT NULL,
    "gatewayRef" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "note" TEXT,

    CONSTRAINT "subscriber_reconciliation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_write_offs" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "day" DATE NOT NULL,
    "reason" TEXT,
    "occasion" TEXT,
    "joinId" TEXT,
    "settlementId" TEXT,
    "recordedBy" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_invoice_write_offs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_payment_pages" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "attemptKey" TEXT NOT NULL,
    "gatewayAccount" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "pageRef" TEXT,
    "url" TEXT,
    "payableUntil" TIMESTAMP(3),
    "paymentRef" TEXT,
    "paymentMethodType" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "askedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "subscription_invoice_payment_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoice_payment_links" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "usableUntil" TIMESTAMP(3) NOT NULL,
    "sentBy" TEXT NOT NULL,

    CONSTRAINT "subscription_invoice_payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terms_versions" (
    "version" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "terms_versions_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "contract_confirmations" (
    "contractId" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "renderedAt" TIMESTAMP(3) NOT NULL,
    "testOperation" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "deliveryClaimedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "deliveredTo" TEXT,

    CONSTRAINT "contract_confirmations_pkey" PRIMARY KEY ("contractId")
);

-- CreateTable
CREATE TABLE "contract_confirmation_archive" (
    "contractId" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_confirmation_archive_pkey" PRIMARY KEY ("contractId")
);

-- CreateTable
CREATE TABLE "subscriber_joins" (
    "id" TEXT NOT NULL,
    "fromSubscriberId" TEXT NOT NULL,
    "intoSubscriberId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "joinedBy" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "digest" TEXT NOT NULL,
    "moved" JSONB NOT NULL,
    "keptWriteOffs" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "subscriber_joins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_access_holds" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "since" TIMESTAMP(3) NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "liftedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_access_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_ends" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "deletesOn" DATE NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "deletionHeldFrom" TIMESTAMP(3),
    "deletionHeldBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_ends_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_end_announcements" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "readOnlyDays" INTEGER NOT NULL,
    "deletesOn" DATE NOT NULL,
    "announcedAt" TIMESTAMP(3) NOT NULL,
    "announcedBy" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_end_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_export_downloads" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "downloadedAt" TIMESTAMP(3) NOT NULL,
    "downloadedBy" TEXT NOT NULL,
    "downloadedByUserId" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_export_downloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installation_marks" (
    "id" TEXT NOT NULL DEFAULT 'installation',
    "identifier" TEXT NOT NULL,
    "testOperation" BOOLEAN NOT NULL DEFAULT false,
    "markedAt" TIMESTAMP(3) NOT NULL,
    "markedBy" TEXT NOT NULL,

    CONSTRAINT "installation_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tenant_deletions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "subscriptionEndId" TEXT NOT NULL,
    "deletesOn" DATE NOT NULL,
    "exportOfferedFrom" TIMESTAMP(3) NOT NULL,
    "exportBlockedBySuspension" BOOLEAN NOT NULL,
    "heldFrom" TIMESTAMP(3),
    "heldBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "operatorCategory" TEXT,
    "operatorReason" TEXT,
    "operatorConfirmedAt" TIMESTAMP(3),
    "commercialBefore" JSONB,
    "commercialAfter" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastFailure" JSONB,
    "halt" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriber_tenant_deletions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tenant_deletion_stores" (
    "id" TEXT NOT NULL,
    "deletionId" TEXT NOT NULL,
    "store" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "countedAt" TIMESTAMP(3),
    "erasedAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_tenant_deletion_stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tenant_deletion_counts" (
    "id" TEXT NOT NULL,
    "deletionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "store" TEXT,
    "category" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "labels" JSONB,

    CONSTRAINT "subscriber_tenant_deletion_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_tenant_deletion_resumptions" (
    "id" TEXT NOT NULL,
    "deletionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "resumedAt" TIMESTAMP(3) NOT NULL,
    "lossAcceptedReason" TEXT,
    "commercialAccepted" JSONB,

    CONSTRAINT "subscriber_tenant_deletion_resumptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriber_shrinks" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "abandonedBecause" TEXT,
    "customers" JSONB NOT NULL,
    "forgotten" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastFailureCode" TEXT,
    "lastFailureAt" TIMESTAMP(3),

    CONSTRAINT "subscriber_shrinks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_tenantId_key" ON "subscriptions"("tenantId");

-- CreateIndex
CREATE INDEX "subscriptions_tenantId_idx" ON "subscriptions"("tenantId");

-- CreateIndex
CREATE INDEX "subscriptions_planVersionId_idx" ON "subscriptions"("planVersionId");

-- CreateIndex
CREATE INDEX "subscriptions_pendingChangeVersionId_idx" ON "subscriptions"("pendingChangeVersionId");

-- CreateIndex
CREATE INDEX "subscriptions_currentPeriodEnd_idx" ON "subscriptions"("currentPeriodEnd");

-- CreateIndex
CREATE INDEX "checkout_offers_status_idx" ON "checkout_offers"("status");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

-- CreateIndex
CREATE INDEX "promo_codes_status_validFrom_validUntil_idx" ON "promo_codes"("status", "validFrom", "validUntil");

-- CreateIndex
CREATE INDEX "promo_codes_campaignTag_idx" ON "promo_codes"("campaignTag");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_redemptions_subscriptionId_key" ON "promo_code_redemptions"("subscriptionId");

-- CreateIndex
CREATE INDEX "promo_code_redemptions_tenantId_idx" ON "promo_code_redemptions"("tenantId");

-- CreateIndex
CREATE INDEX "promo_code_redemptions_promoCodeId_status_idx" ON "promo_code_redemptions"("promoCodeId", "status");

-- CreateIndex
CREATE INDEX "promo_code_redemptions_startsAt_endsAt_idx" ON "promo_code_redemptions"("startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_holds_checkoutOfferId_key" ON "promo_code_holds"("checkoutOfferId");

-- CreateIndex
CREATE INDEX "promo_code_holds_promoCodeId_expiresAt_idx" ON "promo_code_holds"("promoCodeId", "expiresAt");

-- CreateIndex
CREATE INDEX "promo_code_holds_expiresAt_idx" ON "promo_code_holds"("expiresAt");

-- CreateIndex
CREATE INDEX "promo_code_validation_logs_codeAttempt_createdAt_idx" ON "promo_code_validation_logs"("codeAttempt", "createdAt");

-- CreateIndex
CREATE INDEX "promo_code_validation_logs_ipHash_createdAt_idx" ON "promo_code_validation_logs"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "promo_code_validation_logs_sessionId_createdAt_idx" ON "promo_code_validation_logs"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "plans_deletedAt_idx" ON "plans"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "plans_planKey_key" ON "plans"("planKey");

-- CreateIndex
CREATE INDEX "plan_versions_planId_supersededAt_idx" ON "plan_versions"("planId", "supersededAt");

-- CreateIndex
CREATE INDEX "plan_versions_planId_publishedAt_idx" ON "plan_versions"("planId", "publishedAt");

-- CreateIndex
CREATE INDEX "plan_versions_planId_validFrom_idx" ON "plan_versions"("planId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "plan_versions_planId_version_key" ON "plan_versions"("planId", "version");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_entity_entityId_idx" ON "audit_logs"("tenantId", "entity", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_createdAt_idx" ON "audit_logs"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_action_createdAt_idx" ON "audit_logs"("entity", "action", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorTag_createdAt_idx" ON "audit_logs"("actorTag", "createdAt");

-- CreateIndex
CREATE INDEX "bundles_deletedAt_idx" ON "bundles"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "bundles_bundleKey_key" ON "bundles"("bundleKey");

-- CreateIndex
CREATE INDEX "bundle_versions_bundleId_supersededAt_idx" ON "bundle_versions"("bundleId", "supersededAt");

-- CreateIndex
CREATE INDEX "bundle_versions_bundleId_publishedAt_idx" ON "bundle_versions"("bundleId", "publishedAt");

-- CreateIndex
CREATE INDEX "bundle_versions_bundleId_validFrom_idx" ON "bundle_versions"("bundleId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "bundle_versions_bundleId_version_key" ON "bundle_versions"("bundleId", "version");

-- CreateIndex
CREATE INDEX "capability_catalog_entries_codeStatus_idx" ON "capability_catalog_entries"("codeStatus");

-- CreateIndex
CREATE INDEX "capability_catalog_entries_featureKey_idx" ON "capability_catalog_entries"("featureKey");

-- CreateIndex
CREATE UNIQUE INDEX "capability_catalog_entries_capabilityKey_key" ON "capability_catalog_entries"("capabilityKey");

-- CreateIndex
CREATE INDEX "feature_catalog_entries_discoveryStatus_idx" ON "feature_catalog_entries"("discoveryStatus");

-- CreateIndex
CREATE INDEX "feature_catalog_entries_plannedOnly_idx" ON "feature_catalog_entries"("plannedOnly");

-- CreateIndex
CREATE UNIQUE INDEX "feature_catalog_entries_featureKey_key" ON "feature_catalog_entries"("featureKey");

-- CreateIndex
CREATE INDEX "quota_catalog_entries_discoveryStatus_idx" ON "quota_catalog_entries"("discoveryStatus");

-- CreateIndex
CREATE UNIQUE INDEX "quota_catalog_entries_quotaKey_key" ON "quota_catalog_entries"("quotaKey");

-- CreateIndex
CREATE INDEX "marketing_projections_targetType_locale_priority_idx" ON "marketing_projections"("targetType", "locale", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_projections_targetType_targetVersionId_locale_key" ON "marketing_projections"("targetType", "targetVersionId", "locale");

-- CreateIndex
CREATE INDEX "promotions_targetType_validFrom_validTo_idx" ON "promotions"("targetType", "validFrom", "validTo");

-- CreateIndex
CREATE INDEX "subscription_contracts_tenantId_status_effectiveFrom_idx" ON "subscription_contracts"("tenantId", "status", "effectiveFrom");

-- CreateIndex
CREATE INDEX "subscription_contracts_subscriberId_idx" ON "subscription_contracts"("subscriberId");

-- CreateIndex
CREATE INDEX "subscription_contracts_status_idx" ON "subscription_contracts"("status");

-- CreateIndex
CREATE INDEX "subscription_contracts_originalOfferId_idx" ON "subscription_contracts"("originalOfferId");

-- CreateIndex
CREATE INDEX "contract_line_items_contractId_kind_idx" ON "contract_line_items"("contractId", "kind");

-- CreateIndex
CREATE INDEX "contract_line_items_sourceVersionId_idx" ON "contract_line_items"("sourceVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "PendingRegistration_email_key" ON "PendingRegistration"("email");

-- CreateIndex
CREATE INDEX "PendingRegistration_status_expiresAt_idx" ON "PendingRegistration"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "PendingRegistration_tenantSlug_idx" ON "PendingRegistration"("tenantSlug");

-- CreateIndex
CREATE INDEX "PendingRegistration_checkoutGatewayAccount_checkoutSessionI_idx" ON "PendingRegistration"("checkoutGatewayAccount", "checkoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "super_admin_users_email_key" ON "super_admin_users"("email");

-- CreateIndex
CREATE INDEX "super_admin_users_isActive_deletedAt_idx" ON "super_admin_users"("isActive", "deletedAt");

-- CreateIndex
CREATE INDEX "subscription_bundles_subscriptionId_idx" ON "subscription_bundles"("subscriptionId");

-- CreateIndex
CREATE INDEX "subscription_bundles_bundleVersionId_idx" ON "subscription_bundles"("bundleVersionId");

-- CreateIndex
CREATE INDEX "subscription_bundles_canceledEffectiveAt_idx" ON "subscription_bundles"("canceledEffectiveAt");

-- CreateIndex
CREATE INDEX "subscription_bundles_pendingVersionEffectiveAt_idx" ON "subscription_bundles"("pendingVersionEffectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "settings_changes_seq_key" ON "settings_changes"("seq");

-- CreateIndex
CREATE INDEX "settings_changes_acknowledgedAt_noticedAt_idx" ON "settings_changes"("acknowledgedAt", "noticedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscribers_customerSequence_key" ON "subscribers"("customerSequence");

-- CreateIndex
CREATE INDEX "subscriber_tenants_tenantId_idx" ON "subscriber_tenants"("tenantId");

-- CreateIndex
CREATE INDEX "subscriber_tenants_subscriberId_idx" ON "subscriber_tenants"("subscriberId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_corrections_seq_key" ON "subscriber_corrections"("seq");

-- CreateIndex
CREATE INDEX "subscriber_corrections_subscriberId_seq_idx" ON "subscriber_corrections"("subscriberId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tax_origin_changes_seq_key" ON "subscriber_tax_origin_changes"("seq");

-- CreateIndex
CREATE INDEX "subscriber_tax_origin_changes_subscriberId_seq_idx" ON "subscriber_tax_origin_changes"("subscriberId", "seq");

-- CreateIndex
CREATE INDEX "subscriber_vat_id_checks_subscriberId_checkedAt_idx" ON "subscriber_vat_id_checks"("subscriberId", "checkedAt");

-- CreateIndex
CREATE INDEX "subscriber_payment_methods_subscriberId_status_idx" ON "subscriber_payment_methods"("subscriberId", "status");

-- CreateIndex
CREATE INDEX "subscriber_payment_methods_gatewayAccount_status_idx" ON "subscriber_payment_methods"("gatewayAccount", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_payment_methods_gatewayAccount_paymentMethodRef_key" ON "subscriber_payment_methods"("gatewayAccount", "paymentMethodRef");

-- CreateIndex
CREATE INDEX "subscriber_payment_method_setups_subscriberId_idx" ON "subscriber_payment_method_setups"("subscriberId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_payment_method_setups_gatewayAccount_sessionRef_key" ON "subscriber_payment_method_setups"("gatewayAccount", "sessionRef");

-- CreateIndex
CREATE INDEX "PaymentEventLog_sessionId_idx" ON "PaymentEventLog"("sessionId");

-- CreateIndex
CREATE INDEX "PaymentEventLog_status_processedAt_idx" ON "PaymentEventLog"("status", "processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentEventLog_gatewayAccount_eventId_key" ON "PaymentEventLog"("gatewayAccount", "eventId");

-- CreateIndex
CREATE INDEX "subscriber_ledger_entries_subscriberId_bookedAt_idx" ON "subscriber_ledger_entries"("subscriberId", "bookedAt");

-- CreateIndex
CREATE INDEX "subscriber_ledger_entries_contractLineItemId_idx" ON "subscriber_ledger_entries"("contractLineItemId");

-- CreateIndex
CREATE INDEX "subscriber_ledger_entries_correctsChargeId_idx" ON "subscriber_ledger_entries"("correctsChargeId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_ledger_entries_subscriptionId_source_sourceRef_p_key" ON "subscriber_ledger_entries"("subscriptionId", "source", "sourceRef", "periodStart", "origin");

-- CreateIndex
CREATE INDEX "maintenance_windows_createdAt_idx" ON "maintenance_windows"("createdAt");

-- CreateIndex
CREATE INDEX "subscription_notices_kind_subject_idx" ON "subscription_notices"("kind", "subject");

-- CreateIndex
CREATE INDEX "subscription_notices_tenantId_idx" ON "subscription_notices"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_notices_subscriptionId_kind_subject_key" ON "subscription_notices"("subscriptionId", "kind", "subject");

-- CreateIndex
CREATE INDEX "version_retirements_retiredPlanVersionId_idx" ON "version_retirements"("retiredPlanVersionId");

-- CreateIndex
CREATE INDEX "bundle_version_retirements_retiredBundleVersionId_idx" ON "bundle_version_retirements"("retiredBundleVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_number_key" ON "subscription_invoices"("number");

-- CreateIndex
CREATE INDEX "subscription_invoices_subscriberId_issuedAt_idx" ON "subscription_invoices"("subscriberId", "issuedAt");

-- CreateIndex
CREATE INDEX "subscription_invoices_subscriptionId_idx" ON "subscription_invoices"("subscriptionId");

-- CreateIndex
CREATE INDEX "subscription_invoices_chainId_idx" ON "subscription_invoices"("chainId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_numberYear_numberSequence_key" ON "subscription_invoices"("numberYear", "numberSequence");

-- CreateIndex
CREATE INDEX "subscription_invoice_lines_contractLineItemId_idx" ON "subscription_invoice_lines"("contractLineItemId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_lines_chargeId_chainStep_key" ON "subscription_invoice_lines"("chargeId", "chainStep");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_lines_invoiceId_position_key" ON "subscription_invoice_lines"("invoiceId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_cancellations_cancelledInvoiceId_key" ON "subscription_invoice_cancellations"("cancelledInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_cancellations_cancellationInvoiceId_key" ON "subscription_invoice_cancellations"("cancellationInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_cancellations_replacementInvoiceId_key" ON "subscription_invoice_cancellations"("replacementInvoiceId");

-- CreateIndex
CREATE INDEX "subscription_invoice_documents_archivedAt_idx" ON "subscription_invoice_documents"("archivedAt");

-- CreateIndex
CREATE INDEX "feature_withdrawals_featureKey_idx" ON "feature_withdrawals"("featureKey");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_collections_attemptKey_key" ON "subscription_invoice_collections"("attemptKey");

-- CreateIndex
CREATE INDEX "subscription_invoice_collections_status_heldAt_idx" ON "subscription_invoice_collections"("status", "heldAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_collections_invoiceId_attempt_key" ON "subscription_invoice_collections"("invoiceId", "attempt");

-- CreateIndex
CREATE INDEX "subscriber_payments_invoiceId_idx" ON "subscriber_payments"("invoiceId");

-- CreateIndex
CREATE INDEX "subscriber_payments_subscriberId_idx" ON "subscriber_payments"("subscriberId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_payments_gatewayAccount_gatewayRef_key" ON "subscriber_payments"("gatewayAccount", "gatewayRef");

-- CreateIndex
CREATE INDEX "subscription_invoice_settlements_invoiceId_idx" ON "subscription_invoice_settlements"("invoiceId");

-- CreateIndex
CREATE INDEX "subscription_invoice_settlements_paymentId_idx" ON "subscription_invoice_settlements"("paymentId");

-- CreateIndex
CREATE INDEX "subscription_invoice_settlements_reversalId_idx" ON "subscription_invoice_settlements"("reversalId");

-- CreateIndex
CREATE INDEX "subscription_invoice_settlements_cancellationId_idx" ON "subscription_invoice_settlements"("cancellationId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_credits_originInvoiceId_key" ON "subscriber_credits"("originInvoiceId");

-- CreateIndex
CREATE INDEX "subscriber_credits_subscriberId_createdAt_idx" ON "subscriber_credits"("subscriberId", "createdAt");

-- CreateIndex
CREATE INDEX "subscriber_credits_originPaymentId_idx" ON "subscriber_credits"("originPaymentId");

-- CreateIndex
CREATE INDEX "subscriber_credits_originReversalId_idx" ON "subscriber_credits"("originReversalId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_credits_originCancellationId_originPaymentId_key" ON "subscriber_credits"("originCancellationId", "originPaymentId");

-- CreateIndex
CREATE INDEX "subscriber_credit_entries_creditId_idx" ON "subscriber_credit_entries"("creditId");

-- CreateIndex
CREATE INDEX "subscriber_credit_entries_reversalId_idx" ON "subscriber_credit_entries"("reversalId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_credit_entries_refundId_creditId_kind_key" ON "subscriber_credit_entries"("refundId", "creditId", "kind");

-- CreateIndex
CREATE INDEX "subscriber_refunds_paymentId_idx" ON "subscriber_refunds"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_refunds_gatewayAccount_gatewayRef_key" ON "subscriber_refunds"("gatewayAccount", "gatewayRef");

-- CreateIndex
CREATE INDEX "subscriber_reversals_paymentId_idx" ON "subscriber_reversals"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_reversals_gatewayAccount_gatewayRef_key" ON "subscriber_reversals"("gatewayAccount", "gatewayRef");

-- CreateIndex
CREATE INDEX "subscriber_reconciliation_cases_reversalId_idx" ON "subscriber_reconciliation_cases"("reversalId");

-- CreateIndex
CREATE INDEX "subscriber_reconciliation_cases_closedAt_recordedAt_idx" ON "subscriber_reconciliation_cases"("closedAt", "recordedAt");

-- CreateIndex
CREATE INDEX "subscriber_reconciliation_cases_subscriberId_closedAt_idx" ON "subscriber_reconciliation_cases"("subscriberId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_reconciliation_cases_refundId_key" ON "subscriber_reconciliation_cases"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_write_offs_settlementId_key" ON "subscription_invoice_write_offs"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_write_offs_invoiceId_joinId_key" ON "subscription_invoice_write_offs"("invoiceId", "joinId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_payment_pages_attemptKey_key" ON "subscription_invoice_payment_pages"("attemptKey");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_payment_pages_invoiceId_seq_key" ON "subscription_invoice_payment_pages"("invoiceId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_payment_pages_gatewayAccount_pageRef_key" ON "subscription_invoice_payment_pages"("gatewayAccount", "pageRef");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoice_payment_links_tokenHash_key" ON "subscription_invoice_payment_links"("tokenHash");

-- CreateIndex
CREATE INDEX "subscription_invoice_payment_links_invoiceId_sentAt_idx" ON "subscription_invoice_payment_links"("invoiceId", "sentAt");

-- CreateIndex
CREATE INDEX "contract_confirmations_archivedAt_idx" ON "contract_confirmations"("archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_joins_fromSubscriberId_key" ON "subscriber_joins"("fromSubscriberId");

-- CreateIndex
CREATE INDEX "subscriber_joins_intoSubscriberId_idx" ON "subscriber_joins"("intoSubscriberId");

-- CreateIndex
CREATE INDEX "tenant_access_holds_tenantId_liftedAt_idx" ON "tenant_access_holds"("tenantId", "liftedAt");

-- CreateIndex
CREATE INDEX "subscription_ends_tenantId_idx" ON "subscription_ends"("tenantId");

-- CreateIndex
CREATE INDEX "subscription_ends_deletesOn_idx" ON "subscription_ends"("deletesOn");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_ends_subscriptionId_endsAt_key" ON "subscription_ends"("subscriptionId", "endsAt");

-- CreateIndex
CREATE INDEX "subscription_end_announcements_tenantId_idx" ON "subscription_end_announcements"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_end_announcements_subscriptionId_endsAt_key" ON "subscription_end_announcements"("subscriptionId", "endsAt");

-- CreateIndex
CREATE INDEX "tenant_export_downloads_subscriptionId_idx" ON "tenant_export_downloads"("subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tenant_deletions_tenantId_key" ON "subscriber_tenant_deletions"("tenantId");

-- CreateIndex
CREATE INDEX "subscriber_tenant_deletions_subscriberId_idx" ON "subscriber_tenant_deletions"("subscriberId");

-- CreateIndex
CREATE INDEX "subscriber_tenant_deletions_closedAt_idx" ON "subscriber_tenant_deletions"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tenant_deletion_stores_deletionId_store_key" ON "subscriber_tenant_deletion_stores"("deletionId", "store");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tenant_deletion_stores_deletionId_position_key" ON "subscriber_tenant_deletion_stores"("deletionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tenant_deletion_counts_deletionId_kind_store_cat_key" ON "subscriber_tenant_deletion_counts"("deletionId", "kind", "store", "category");

-- CreateIndex
CREATE UNIQUE INDEX "subscriber_tenant_deletion_resumptions_deletionId_position_key" ON "subscriber_tenant_deletion_resumptions"("deletionId", "position");

-- CreateIndex
CREATE INDEX "subscriber_shrinks_subscriberId_idx" ON "subscriber_shrinks"("subscriberId");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pendingChangeVersionId_fkey" FOREIGN KEY ("pendingChangeVersionId") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_redemptions" ADD CONSTRAINT "promo_code_redemptions_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_redemptions" ADD CONSTRAINT "promo_code_redemptions_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_holds" ADD CONSTRAINT "promo_code_holds_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "promo_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_validation_logs" ADD CONSTRAINT "promo_code_validation_logs_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "promo_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_baseVersionId_fkey" FOREIGN KEY ("baseVersionId") REFERENCES "plan_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bundle_versions" ADD CONSTRAINT "bundle_versions_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "bundles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bundle_versions" ADD CONSTRAINT "bundle_versions_baseVersionId_fkey" FOREIGN KEY ("baseVersionId") REFERENCES "bundle_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_contracts" ADD CONSTRAINT "subscription_contracts_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_line_items" ADD CONSTRAINT "contract_line_items_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "subscription_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_bundles" ADD CONSTRAINT "subscription_bundles_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_bundles" ADD CONSTRAINT "subscription_bundles_bundleVersionId_fkey" FOREIGN KEY ("bundleVersionId") REFERENCES "bundle_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_bundles" ADD CONSTRAINT "subscription_bundles_pendingBundleVersionId_fkey" FOREIGN KEY ("pendingBundleVersionId") REFERENCES "bundle_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tenants" ADD CONSTRAINT "subscriber_tenants_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_corrections" ADD CONSTRAINT "subscriber_corrections_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tax_origin_changes" ADD CONSTRAINT "subscriber_tax_origin_changes_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_vat_id_checks" ADD CONSTRAINT "subscriber_vat_id_checks_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payment_methods" ADD CONSTRAINT "subscriber_payment_methods_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payment_method_setups" ADD CONSTRAINT "subscriber_payment_method_setups_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_ledger_entries" ADD CONSTRAINT "subscriber_ledger_entries_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_ledger_entries" ADD CONSTRAINT "subscriber_ledger_entries_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_ledger_entries" ADD CONSTRAINT "subscriber_ledger_entries_contractLineItemId_fkey" FOREIGN KEY ("contractLineItemId") REFERENCES "contract_line_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_ledger_entries" ADD CONSTRAINT "subscriber_ledger_entries_correctsChargeId_fkey" FOREIGN KEY ("correctsChargeId") REFERENCES "subscriber_ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_chainId_fkey" FOREIGN KEY ("chainId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_lines" ADD CONSTRAINT "subscription_invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_lines" ADD CONSTRAINT "subscription_invoice_lines_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "subscriber_ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_lines" ADD CONSTRAINT "subscription_invoice_lines_contractLineItemId_fkey" FOREIGN KEY ("contractLineItemId") REFERENCES "contract_line_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_lines" ADD CONSTRAINT "subscription_invoice_lines_invoiceId_correctsPosition_fkey" FOREIGN KEY ("invoiceId", "correctsPosition") REFERENCES "subscription_invoice_lines"("invoiceId", "position") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "subscription_invoice_cancellations" ADD CONSTRAINT "subscription_invoice_cancellations_cancelledInvoiceId_fkey" FOREIGN KEY ("cancelledInvoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_cancellations" ADD CONSTRAINT "subscription_invoice_cancellations_cancellationInvoiceId_fkey" FOREIGN KEY ("cancellationInvoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_cancellations" ADD CONSTRAINT "subscription_invoice_cancellations_replacementInvoiceId_fkey" FOREIGN KEY ("replacementInvoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_documents" ADD CONSTRAINT "subscription_invoice_documents_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_archive" ADD CONSTRAINT "subscription_invoice_archive_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_collections" ADD CONSTRAINT "subscription_invoice_collections_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payments" ADD CONSTRAINT "subscriber_payments_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payments" ADD CONSTRAINT "subscriber_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payments" ADD CONSTRAINT "subscriber_payments_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "subscription_invoice_collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_payments" ADD CONSTRAINT "subscriber_payments_paymentPageId_fkey" FOREIGN KEY ("paymentPageId") REFERENCES "subscription_invoice_payment_pages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_settlements" ADD CONSTRAINT "subscription_invoice_settlements_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_settlements" ADD CONSTRAINT "subscription_invoice_settlements_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "subscriber_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_settlements" ADD CONSTRAINT "subscription_invoice_settlements_reversalId_fkey" FOREIGN KEY ("reversalId") REFERENCES "subscriber_reversals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_settlements" ADD CONSTRAINT "subscription_invoice_settlements_cancellationId_fkey" FOREIGN KEY ("cancellationId") REFERENCES "subscription_invoice_cancellations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credits" ADD CONSTRAINT "subscriber_credits_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credits" ADD CONSTRAINT "subscriber_credits_originPaymentId_fkey" FOREIGN KEY ("originPaymentId") REFERENCES "subscriber_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credits" ADD CONSTRAINT "subscriber_credits_originInvoiceId_fkey" FOREIGN KEY ("originInvoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credits" ADD CONSTRAINT "subscriber_credits_originReversalId_fkey" FOREIGN KEY ("originReversalId") REFERENCES "subscriber_reversals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credits" ADD CONSTRAINT "subscriber_credits_originCancellationId_fkey" FOREIGN KEY ("originCancellationId") REFERENCES "subscription_invoice_cancellations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credit_entries" ADD CONSTRAINT "subscriber_credit_entries_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "subscriber_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credit_entries" ADD CONSTRAINT "subscriber_credit_entries_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "subscriber_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_credit_entries" ADD CONSTRAINT "subscriber_credit_entries_reversalId_fkey" FOREIGN KEY ("reversalId") REFERENCES "subscriber_reversals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_refunds" ADD CONSTRAINT "subscriber_refunds_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_refunds" ADD CONSTRAINT "subscriber_refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "subscriber_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reversals" ADD CONSTRAINT "subscriber_reversals_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reversals" ADD CONSTRAINT "subscriber_reversals_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "subscriber_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reconciliation_cases" ADD CONSTRAINT "subscriber_reconciliation_cases_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reconciliation_cases" ADD CONSTRAINT "subscriber_reconciliation_cases_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "subscriber_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reconciliation_cases" ADD CONSTRAINT "subscriber_reconciliation_cases_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "subscriber_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_reconciliation_cases" ADD CONSTRAINT "subscriber_reconciliation_cases_reversalId_fkey" FOREIGN KEY ("reversalId") REFERENCES "subscriber_reversals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_write_offs" ADD CONSTRAINT "subscription_invoice_write_offs_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_write_offs" ADD CONSTRAINT "subscription_invoice_write_offs_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "subscription_invoice_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_payment_pages" ADD CONSTRAINT "subscription_invoice_payment_pages_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoice_payment_links" ADD CONSTRAINT "subscription_invoice_payment_links_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_confirmations" ADD CONSTRAINT "contract_confirmations_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_confirmation_archive" ADD CONSTRAINT "contract_confirmation_archive_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "subscription_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_joins" ADD CONSTRAINT "subscriber_joins_fromSubscriberId_fkey" FOREIGN KEY ("fromSubscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_joins" ADD CONSTRAINT "subscriber_joins_intoSubscriberId_fkey" FOREIGN KEY ("intoSubscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tenant_deletions" ADD CONSTRAINT "subscriber_tenant_deletions_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tenant_deletion_stores" ADD CONSTRAINT "subscriber_tenant_deletion_stores_deletionId_fkey" FOREIGN KEY ("deletionId") REFERENCES "subscriber_tenant_deletions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tenant_deletion_counts" ADD CONSTRAINT "subscriber_tenant_deletion_counts_deletionId_fkey" FOREIGN KEY ("deletionId") REFERENCES "subscriber_tenant_deletions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_tenant_deletion_resumptions" ADD CONSTRAINT "subscriber_tenant_deletion_resumptions_deletionId_fkey" FOREIGN KEY ("deletionId") REFERENCES "subscriber_tenant_deletions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriber_shrinks" ADD CONSTRAINT "subscriber_shrinks_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- SaaSiCat — normative PostgreSQL constraints the Prisma DSL cannot express.
-- =============================================================================
--
-- Consumers add these statements to their SQL migration after creating the
-- tables from the prisma-fragments. The adapter contract tests
-- (@saasicat/persistence-testing) run against a database with these
-- constraints applied — they are part of the canonical schema, not optional
-- hardening.
--
-- Column names are camelCase (the fragments map table names via @@map but
-- keep Prisma's default field→column naming), hence the quoting.

-- At most ONE draft (publishedAt IS NULL) per version lineage.
CREATE UNIQUE INDEX IF NOT EXISTS plan_versions_draft_per_plan
    ON plan_versions ("planId") WHERE "publishedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bundle_versions_draft_per_bundle
    ON bundle_versions ("bundleId") WHERE "publishedAt" IS NULL;

-- `marketing_settings` holds at most ONE row.
--
-- The Prisma DSL cannot say this, and the constant default on `id` does not: a
-- default applies only where the caller omits the value, and a primary key
-- accepts every distinct one. A consumer writing the row directly could make as
-- many as it liked, and the repository would then read one and ignore the rest.
--
-- `ADD CONSTRAINT` has no `IF NOT EXISTS`, and this file is applied again on
-- every deployment — so it is dropped first. Two plain statements rather than a
-- dollar-quoted `DO` block on purpose: every consumer of this file splits it at
-- the statement separator, and a dollar-quoted body would need each of those
-- splitters to become a SQL lexer. For the same reason no comment in this file
-- may contain that separator — one here did, and three splitters cut the
-- sentence in half.
ALTER TABLE marketing_settings
    DROP CONSTRAINT IF EXISTS marketing_settings_is_a_singleton;
ALTER TABLE marketing_settings
    ADD CONSTRAINT marketing_settings_is_a_singleton CHECK ("id" = 'marketing-settings');

-- `applied_settings` holds at most ONE row: the installation's.
--
-- Same reasoning as above, and the same two plain statements. The row mirrors
-- the settings the installation applied at its last start, and an installation
-- serves one application, so there is exactly one configuration to record.
ALTER TABLE applied_settings
    DROP CONSTRAINT IF EXISTS applied_settings_is_a_singleton;
ALTER TABLE applied_settings
    ADD CONSTRAINT applied_settings_is_a_singleton CHECK ("id" = 'installation');

-- `installation_marks` holds at most ONE row: the installation's identifier.
--
-- Same reasoning and the same two plain statements. A database belongs to one
-- installation, so it carries one identifier, which a deletion compares with
-- its environment's before it erases anything.
ALTER TABLE installation_marks
    DROP CONSTRAINT IF EXISTS installation_marks_is_a_singleton;
ALTER TABLE installation_marks
    ADD CONSTRAINT installation_marks_is_a_singleton CHECK ("id" = 'installation');

-- A booking's scheduled switch names its version AND the moment it takes
-- effect, or neither. A version without a moment would never be made, and a
-- moment without a version would make the run look for nothing every quarter
-- of an hour. Same two plain statements as above.
ALTER TABLE subscription_bundles
    DROP CONSTRAINT IF EXISTS subscription_bundles_switch_has_its_moment;
ALTER TABLE subscription_bundles
    ADD CONSTRAINT subscription_bundles_switch_has_its_moment
    CHECK (("pendingBundleVersionId" IS NULL) = ("pendingVersionEffectiveAt" IS NULL));

-- A charge is a correction exactly where it names what it corrects — the
-- charge, the invoice that charge stood on and a reason that says something,
-- all three — and moves it by an amount, and no other charge names any. A
-- counter-entry read as an ordinary charge would be invoiced by the run, an
-- ordinary charge read as one would be left out of it, and a correction of
-- nothing would stand on a replacement as a line that says nothing. Which way
-- it moves is its charge's to say, which this row cannot see: the stores hold
-- that against the charge it names. Same two plain statements as above.
ALTER TABLE subscriber_ledger_entries
    DROP CONSTRAINT IF EXISTS subscriber_ledger_entries_correction_names_its_charge;
ALTER TABLE subscriber_ledger_entries
    ADD CONSTRAINT subscriber_ledger_entries_correction_names_its_charge
    CHECK (CASE WHEN "origin" = 'correction'
        THEN "correctsChargeId" IS NOT NULL AND "correctedInvoiceId" IS NOT NULL
            AND "correctionReason" IS NOT NULL
            AND "correctionReason" ~ '\S' AND "amountNet" <> 0
        ELSE "correctsChargeId" IS NULL AND "correctedInvoiceId" IS NULL
            AND "correctionReason" IS NULL END);

-- A line is a correction's exactly where it names the line on its invoice
-- whose charge it corrects, so the document can say which, and no other line
-- names one. The foreign key from (`invoiceId`, `correctsPosition`) holds that
-- the line is on the same invoice.
ALTER TABLE subscription_invoice_lines
    DROP CONSTRAINT IF EXISTS subscription_invoice_lines_correction_names_its_line;
ALTER TABLE subscription_invoice_lines
    ADD CONSTRAINT subscription_invoice_lines_correction_names_its_line
    CHECK (("origin" = 'correction') = ("correctsPosition" IS NOT NULL));

-- At most ONE maintenance window is open — announced or locked, not yet ended.
--
-- The index is on a constant, so every open row carries the same key and a
-- second one collides. A window that ended leaves the index and makes room for
-- the next. Two operators locking at the same moment therefore land one window,
-- because the second insert meets the first and is told a window is open.
CREATE UNIQUE INDEX IF NOT EXISTS maintenance_windows_one_open
    ON maintenance_windows ((true)) WHERE "endedAt" IS NULL;

-- At most ONE open reason per tenant, kind and reference holds a tenant back.
--
-- A suspension has no reference, so the reference is read as an empty string
-- for the key: a NULL would make every open suspension distinct and let a
-- tenant be suspended twice. A lifted reason leaves the index, so the same kind
-- can hold again later. A run repeated, or two operators at once, therefore
-- record a reason once.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_access_holds_one_open
    ON tenant_access_holds ("tenantId", "kind", (COALESCE("reference", ''))) WHERE "liftedAt" IS NULL;

-- A reason is one of the kinds the platform knows. Dropped first, because this
-- file is applied again on every deployment and `ADD CONSTRAINT` has no
-- `IF NOT EXISTS`.
ALTER TABLE tenant_access_holds DROP CONSTRAINT IF EXISTS tenant_access_holds_known_kind;
ALTER TABLE tenant_access_holds
    ADD CONSTRAINT tenant_access_holds_known_kind
    CHECK ("kind" IN ('suspended', 'overdue', 'ended', 'deleting'));

-- At most ONE end of a subscription, and ONE day told for its cancellation,
-- stand unlifted. A tenant that comes back with a new subscription lifts both,
-- and the rows leave the indexes, so the new subscription can end and be told
-- a day of its own (`SC-CANC-039`). A run repeated, or two at once, therefore
-- record an end once, and two confirmations at once announce a day once.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_ends_one_not_lifted
    ON subscription_ends ("subscriptionId") WHERE "liftedAt" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS subscription_end_announcements_one_not_lifted
    ON subscription_end_announcements ("subscriptionId") WHERE "liftedAt" IS NULL;

-- At most ONE withdrawal of a feature is not lifted. A lifted one keeps its row
-- with `liftedFrom` set and leaves the index, so the feature can be withdrawn
-- again from that date. Two operators announcing at the same moment therefore
-- land one withdrawal, because the second insert meets the first.
CREATE UNIQUE INDEX IF NOT EXISTS feature_withdrawals_one_open_per_feature
    ON feature_withdrawals ("featureKey") WHERE "liftedFrom" IS NULL;

-- A subscriber is live for at most ONE tenant, and a tenant has at most ONE
-- live subscriber. A link that ended keeps its row with `unlinkedAt` set, so the
-- tenants a subscriber had before stay in its history. Two partial unique
-- indexes, because a link that is over must not count against the next one.
CREATE UNIQUE INDEX IF NOT EXISTS subscriber_tenants_live_per_tenant
    ON subscriber_tenants ("tenantId") WHERE "unlinkedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS subscriber_tenants_live_per_subscriber
    ON subscriber_tenants ("subscriberId") WHERE "unlinkedAt" IS NULL;

-- A subscriber has at most ONE payment method in use. The one a newer payment
-- method replaced keeps its row as `REPLACED`, so it does not count here.
CREATE UNIQUE INDEX IF NOT EXISTS subscriber_payment_methods_active_per_subscriber
    ON subscriber_payment_methods ("subscriberId") WHERE "status" = 'ACTIVE';

-- A subscriber is never joined into itself: a join moves what one subscriber
-- holds into another (`SC-ADM-027`). Same two plain statements as above.
ALTER TABLE subscriber_joins
    DROP CONSTRAINT IF EXISTS subscriber_joins_not_into_itself;
ALTER TABLE subscriber_joins
    ADD CONSTRAINT subscriber_joins_not_into_itself CHECK ("fromSubscriberId" <> "intoSubscriberId");

-- An invoice has at most ONE collection attempt that is open — planned, or
-- sent and not settled — and none after one succeeded: of two runs that find the
-- same invoice open, one starts or plans an attempt and the other's insert meets
-- it. A failed or withdrawn attempt leaves the index, so the next attempt of the
-- same invoice can be started.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoice_collections_one_open_per_invoice
    ON subscription_invoice_collections ("invoiceId")
    WHERE "status" IN ('SCHEDULED', 'SUBMITTED', 'PENDING', 'SUCCEEDED');

-- A payment leaves at most ONE credit of its own — what it brought beyond what
-- its invoice still owed. A cancellation can leave it one more, for the part the
-- replacement did not take. That one names the cancellation as well, and the
-- unique (originCancellationId, originPaymentId) of the fragment holds it to one
-- per cancellation. Of two reports of the same payment, one writes the credit.
CREATE UNIQUE INDEX IF NOT EXISTS subscriber_credits_one_per_payment
    ON subscriber_credits ("originPaymentId")
    WHERE "originCancellationId" IS NULL;

-- A gateway session is confirmed ONCE.
--
-- A gateway delivers every event at least once, and it may report one session
-- through more than one event — a completed form and the payment method behind
-- it can arrive as two. `eventId` tells those apart, so both would be claimed,
-- and both would record the session's payment method: for a sign-up that means
-- a second tenant for one registration.
--
-- Both adapters claim with `ON CONFLICT DO NOTHING` and no conflict target, so
-- this index turns the second confirmation into no row rather than an error,
-- and the caller reads it as the duplicate it is. Partial on the kind, because
-- a failed setup and an event SaaSiCat does not act on say nothing about the
-- session being confirmed. A claim carrying no session does not collide:
-- PostgreSQL counts nulls as distinct in a unique index.
CREATE UNIQUE INDEX IF NOT EXISTS payment_event_log_confirmation_per_session
    ON "PaymentEventLog" ("gatewayAccount", "sessionId")
    WHERE "status" = 'payment-method-confirmed';

-- Customer numbers count from 10001, so a number has five digits up to 99999
-- and none reads as a count of subscribers. Two statements: the first makes
-- 10001 where the sequence starts over, which a restart of its identity reads,
-- and the second moves a sequence that has never handed out a number there. A
-- second run finds the start already set and the sequence used, and an
-- installation without the subscriber tables has no such sequence.
ALTER SEQUENCE IF EXISTS "subscribers_customerSequence_seq" START WITH 10001;

SELECT setval(format('%I.%I', schemaname, sequencename)::regclass, 10001, false)
  FROM pg_sequences
 WHERE schemaname = current_schema()
   AND sequencename = 'subscribers_customerSequence_seq'
   AND last_value IS NULL;

-- A contract's days of notice are a whole number of days, at least none: a
-- cancellation of it is judged by them. Same two plain statements as above.
ALTER TABLE subscription_contracts
    DROP CONSTRAINT IF EXISTS subscription_contracts_notice_is_days;
ALTER TABLE subscription_contracts
    ADD CONSTRAINT subscription_contracts_notice_is_days CHECK ("cancellationNoticeDays" >= 0);

-- A deletion is halted only for the reason the platform keeps, and counts its
-- attempts from none. Same two plain statements as above, for each check.
ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_known_halt;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_known_halt
    CHECK ("halt" IN ('commercial-record-lost'));

ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_attempts_are_counted;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_attempts_are_counted CHECK ("attempts" >= 0);

-- What held a deletion past its day is when it was first found together with
-- by what, and only a hold the platform keeps itself: a pilot, a suspension, a
-- change of plan that is due and not made.
-- The end keeps it until the deletion begins, and the deletion's record from
-- then on. A list column written without a value is null or empty, and both
-- name no hold.
ALTER TABLE subscription_ends
    DROP CONSTRAINT IF EXISTS subscription_ends_deletion_held_is_whole;
ALTER TABLE subscription_ends
    ADD CONSTRAINT subscription_ends_deletion_held_is_whole
    CHECK (("deletionHeldFrom" IS NULL) = (COALESCE(cardinality("deletionHeldBy"), 0) = 0));

ALTER TABLE subscription_ends
    DROP CONSTRAINT IF EXISTS subscription_ends_deletion_held_by_the_platform;
ALTER TABLE subscription_ends
    ADD CONSTRAINT subscription_ends_deletion_held_by_the_platform
    CHECK ("deletionHeldBy" <@ ARRAY['pilot', 'suspended', 'plan-change-due']::TEXT[]);

ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_held_is_whole;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_held_is_whole
    CHECK (("heldFrom" IS NULL) = (COALESCE(cardinality("heldBy"), 0) = 0));

ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_held_by_the_platform;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_held_by_the_platform
    CHECK ("heldBy" <@ ARRAY['pilot', 'suspended', 'plan-change-due']::TEXT[]);

-- The operator's own deletion is a kind of reason, the reason and the moment it
-- was confirmed, together or not at all. `char_length` counts characters of
-- Unicode, as the platform counts the reason before it writes it.
ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_operator_is_whole;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_operator_is_whole
    CHECK (("operatorCategory" IS NULL) = ("operatorReason" IS NULL)
        AND ("operatorCategory" IS NULL) = ("operatorConfirmedAt" IS NULL));

ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_known_operator_category;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_known_operator_category
    CHECK ("operatorCategory"
        IN ('abuse', 'authority-order', 'tenant-request', 'other-legal', 'due'));

ALTER TABLE subscriber_tenant_deletions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_operator_reason_is_written;
ALTER TABLE subscriber_tenant_deletions
    ADD CONSTRAINT subscriber_tenant_deletions_operator_reason_is_written
    CHECK (btrim("operatorReason", E' \t\n\r') <> '' AND char_length("operatorReason") <= 500);

-- A store takes its place in the order of a deletion from 0.
ALTER TABLE subscriber_tenant_deletion_stores
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_stores_position_is_a_place;
ALTER TABLE subscriber_tenant_deletion_stores
    ADD CONSTRAINT subscriber_tenant_deletion_stores_position_is_a_place CHECK ("position" >= 0);

-- A count of a deletion is what a store erased, which names the store, or what
-- the tenant keeps itself, which names none and carries the words for it.
-- A count is a number of things, so none is the least.
ALTER TABLE subscriber_tenant_deletion_counts
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_counts_known_kind;
ALTER TABLE subscriber_tenant_deletion_counts
    ADD CONSTRAINT subscriber_tenant_deletion_counts_known_kind CHECK ("kind" IN ('erased', 'kept'));

ALTER TABLE subscriber_tenant_deletion_counts
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_counts_erased_names_its_store;
ALTER TABLE subscriber_tenant_deletion_counts
    ADD CONSTRAINT subscriber_tenant_deletion_counts_erased_names_its_store
    CHECK (("kind" = 'erased') = ("store" IS NOT NULL));

ALTER TABLE subscriber_tenant_deletion_counts
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_counts_kept_carries_its_words;
ALTER TABLE subscriber_tenant_deletion_counts
    ADD CONSTRAINT subscriber_tenant_deletion_counts_kept_carries_its_words
    CHECK (("kind" = 'kept') = ("labels" IS NOT NULL));

ALTER TABLE subscriber_tenant_deletion_counts
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_counts_count_is_a_number_of_things;
ALTER TABLE subscriber_tenant_deletion_counts
    ADD CONSTRAINT subscriber_tenant_deletion_counts_count_is_a_number_of_things
    CHECK ("count" >= 0);

-- What the tenant keeps is told once per category. The unique key of the
-- fragment cannot hold it, because PostgreSQL counts the missing store of two
-- kept rows as two different values.
CREATE UNIQUE INDEX IF NOT EXISTS subscriber_tenant_deletion_counts_kept_once_per_category
    ON subscriber_tenant_deletion_counts ("deletionId", "category") WHERE "kind" = 'kept';

-- The operator's resumptions of a deletion take their places from 0. A loss of
-- the commercial record accepted with one is a reason and the counts accepted,
-- together or not at all.
ALTER TABLE subscriber_tenant_deletion_resumptions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_resumptions_position_is_a_place;
ALTER TABLE subscriber_tenant_deletion_resumptions
    ADD CONSTRAINT subscriber_tenant_deletion_resumptions_position_is_a_place
    CHECK ("position" >= 0);

ALTER TABLE subscriber_tenant_deletion_resumptions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_resumptions_loss_accepted_is_whole;
ALTER TABLE subscriber_tenant_deletion_resumptions
    ADD CONSTRAINT subscriber_tenant_deletion_resumptions_loss_accepted_is_whole
    CHECK (("lossAcceptedReason" IS NULL)
        = (COALESCE(jsonb_typeof("commercialAccepted"), 'null') <> 'object'));

ALTER TABLE subscriber_tenant_deletion_resumptions
    DROP CONSTRAINT IF EXISTS subscriber_tenant_deletion_resumptions_loss_reason_is_written;
ALTER TABLE subscriber_tenant_deletion_resumptions
    ADD CONSTRAINT subscriber_tenant_deletion_resumptions_loss_reason_is_written
    CHECK (btrim("lossAcceptedReason", E' \t\n\r') <> ''
        AND char_length("lossAcceptedReason") <= 500);

-- A subscriber has at most ONE reduction that is open: of two runs that find
-- the same subscriber due, one begins and the other's insert meets it. A closed
-- reduction leaves the index, so a subscriber given new details by a join can
-- be reduced again.
CREATE UNIQUE INDEX IF NOT EXISTS subscriber_shrinks_one_open_per_subscriber
    ON subscriber_shrinks ("subscriberId") WHERE "closedAt" IS NULL;

-- A reduction closes as one of the two outcomes the platform keeps, and is
-- closed exactly where it has one. An abandoned one says why and no other
-- does, and a closed one says what it forgot — an abandoned one what it had
-- forgotten by then. Same two plain statements as above, for each check.
ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_known_outcome;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_known_outcome CHECK ("outcome" IN ('shrunk', 'abandoned'));

ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_closed_with_its_outcome;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_closed_with_its_outcome
    CHECK (("closedAt" IS NULL) = ("outcome" IS NULL));

ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_known_reason_to_abandon;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_known_reason_to_abandon
    CHECK ("abandonedBecause" IN ('tenant-linked', 'claim-arose'));

ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_abandoned_says_why;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_abandoned_says_why
    CHECK (("outcome" IS NOT DISTINCT FROM 'abandoned') = ("abandonedBecause" IS NOT NULL));

ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_closed_says_what_it_forgot;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_closed_says_what_it_forgot
    CHECK (("closedAt" IS NULL) = ("forgotten" IS NULL));

-- A reduction counts its attempts from none, and its last failure is a code
-- with its moment or neither.
ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_attempts_are_counted;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_attempts_are_counted CHECK ("attempts" >= 0);

ALTER TABLE subscriber_shrinks
    DROP CONSTRAINT IF EXISTS subscriber_shrinks_failure_is_a_code_and_a_moment;
ALTER TABLE subscriber_shrinks
    ADD CONSTRAINT subscriber_shrinks_failure_is_a_code_and_a_moment
    CHECK (("lastFailureCode" IS NULL) = ("lastFailureAt" IS NULL));

-- An entry against an invoice is a write-off or a taking back of one, of an
-- amount above nothing. A write-off carries the operator's reason and names no
-- occasion, join or settlement. A taking back carries no reason and names
-- exactly what its occasion is about: the join that gave the subscriber a live
-- tenant again, or the settlement whose money went beyond what the invoice
-- still owed. A check holds unless it is false, so a column compared here
-- that may be empty is compared so that empty answers rather than leaves the
-- question open. Same two plain statements as above, for each check.
ALTER TABLE subscription_invoice_write_offs
    DROP CONSTRAINT IF EXISTS subscription_invoice_write_offs_amount_is_above_nothing;
ALTER TABLE subscription_invoice_write_offs
    ADD CONSTRAINT subscription_invoice_write_offs_amount_is_above_nothing CHECK ("amount" > 0);

ALTER TABLE subscription_invoice_write_offs
    DROP CONSTRAINT IF EXISTS subscription_invoice_write_offs_known_kind;
ALTER TABLE subscription_invoice_write_offs
    ADD CONSTRAINT subscription_invoice_write_offs_known_kind
    CHECK ("kind" IN ('WRITE_OFF', 'TAKEN_BACK'));

ALTER TABLE subscription_invoice_write_offs
    DROP CONSTRAINT IF EXISTS subscription_invoice_write_offs_write_off_is_whole;
ALTER TABLE subscription_invoice_write_offs
    ADD CONSTRAINT subscription_invoice_write_offs_write_off_is_whole
    CHECK ("kind" <> 'WRITE_OFF'
        OR (COALESCE("reason", '') <> '' AND "occasion" IS NULL AND "joinId" IS NULL
            AND "settlementId" IS NULL));

ALTER TABLE subscription_invoice_write_offs
    DROP CONSTRAINT IF EXISTS subscription_invoice_write_offs_taking_back_names_its_cause;
ALTER TABLE subscription_invoice_write_offs
    ADD CONSTRAINT subscription_invoice_write_offs_taking_back_names_its_cause
    CHECK ("kind" <> 'TAKEN_BACK'
        OR ("reason" IS NULL
            AND (("occasion" IS NOT DISTINCT FROM 'JOINED'
                    AND "joinId" IS NOT NULL AND "settlementId" IS NULL)
                OR ("occasion" IS NOT DISTINCT FROM 'PAID'
                    AND "settlementId" IS NOT NULL AND "joinId" IS NULL))));

-- A page an invoice is paid on is of an amount above nothing and in one of the
-- statuses the platform writes. Where it is — its reference at the gateway, its
-- address and until when it can be paid on — is known whole or not at all: not
-- while it is being opened or where that failed, and always where it is open. A
-- payment on its way or arrived is named, one that has a means of payment too,
-- and a page being opened, open or never opened has none. It is settled at a
-- moment exactly where it was paid, ended or was not opened. Same two plain
-- statements as above, for each check.
ALTER TABLE subscription_invoice_payment_pages
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_pages_amount_is_above_nothing;
ALTER TABLE subscription_invoice_payment_pages
    ADD CONSTRAINT subscription_invoice_payment_pages_amount_is_above_nothing
    CHECK ("amount" > 0);

ALTER TABLE subscription_invoice_payment_pages
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_pages_known_status;
ALTER TABLE subscription_invoice_payment_pages
    ADD CONSTRAINT subscription_invoice_payment_pages_known_status
    CHECK ("status" IN ('OPENING', 'OPEN', 'PENDING', 'PAID', 'ENDED', 'FAILED'));

ALTER TABLE subscription_invoice_payment_pages
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_pages_address_is_whole;
ALTER TABLE subscription_invoice_payment_pages
    ADD CONSTRAINT subscription_invoice_payment_pages_address_is_whole
    CHECK (("pageRef" IS NULL) = ("url" IS NULL)
        AND ("pageRef" IS NULL) = ("payableUntil" IS NULL)
        AND ("status" NOT IN ('OPENING', 'FAILED') OR "pageRef" IS NULL)
        AND ("status" <> 'OPEN' OR "pageRef" IS NOT NULL));

ALTER TABLE subscription_invoice_payment_pages
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_pages_payment_fits_its_status;
ALTER TABLE subscription_invoice_payment_pages
    ADD CONSTRAINT subscription_invoice_payment_pages_payment_fits_its_status
    CHECK (("status" NOT IN ('PENDING', 'PAID') OR "paymentRef" IS NOT NULL)
        AND ("status" NOT IN ('OPENING', 'OPEN', 'FAILED') OR "paymentRef" IS NULL)
        AND ("paymentMethodType" IS NULL OR "paymentRef" IS NOT NULL));

ALTER TABLE subscription_invoice_payment_pages
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_pages_settled_has_its_moment;
ALTER TABLE subscription_invoice_payment_pages
    ADD CONSTRAINT subscription_invoice_payment_pages_settled_has_its_moment
    CHECK (("resolvedAt" IS NOT NULL) = ("status" IN ('PAID', 'ENDED', 'FAILED')));

-- An invoice has at most ONE page something is still awaited of — being opened,
-- open, or with a payment on its way. Of two links followed at the same moment
-- one opens a page and the other's insert meets it, so nobody is sent to two
-- pages of one invoice. A page that was paid, ended or was not opened leaves the
-- index and makes room for the next.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoice_payment_pages_one_live_per_invoice
    ON subscription_invoice_payment_pages ("invoiceId")
    WHERE "status" IN ('OPENING', 'OPEN', 'PENDING');

-- A payment link is kept by the SHA-256 digest of its token, never by the token
-- or the address it is mailed in: whoever read one of those could use it.
ALTER TABLE subscription_invoice_payment_links
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_links_keeps_a_digest;
ALTER TABLE subscription_invoice_payment_links
    ADD CONSTRAINT subscription_invoice_payment_links_keeps_a_digest
    CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');

ALTER TABLE subscription_invoice_payment_links
    DROP CONSTRAINT IF EXISTS subscription_invoice_payment_links_ends_after_it_was_sent;
ALTER TABLE subscription_invoice_payment_links
    ADD CONSTRAINT subscription_invoice_payment_links_ends_after_it_was_sent
    CHECK ("usableUntil" > "sentAt");

-- A payment names what brought it: the collection attempt, or the page it was
-- made on, and never both or neither. Same two plain statements as above.
ALTER TABLE subscriber_payments
    DROP CONSTRAINT IF EXISTS subscriber_payments_names_an_attempt_or_a_page;
ALTER TABLE subscriber_payments
    ADD CONSTRAINT subscriber_payments_names_an_attempt_or_a_page
    CHECK (num_nonnulls("collectionId", "paymentPageId") = 1);
