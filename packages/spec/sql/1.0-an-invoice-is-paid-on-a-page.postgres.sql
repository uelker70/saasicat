-- =============================================================================
-- SaaSiCat 1.0 — an invoice can be paid on a page at the gateway.
-- =============================================================================
--
-- One table and one column, additive (24-subscriber-payments.prisma,
-- `SC-ADM-069`):
--
--   `subscription_invoice_payment_pages` — one row per page the platform opened at
--   the payment gateway for an invoice, whose address a payment link leads to:
--   its place among the invoice's pages, the key the gateway keeps with a
--   payment on it, the amount, where it is and until when it can be paid on,
--   and what became of it.
--
--   `subscriber_payments`.`paymentPageId` — the page a payment was made on.
--   `collectionId` may be empty from here on, and a check holds that a payment
--   names exactly one of the two. Every payment recorded so far keeps the
--   attempt it names; nothing is filled.
--
-- An invoice has at most one page that is being opened, open or has a payment
-- on its way: a partial unique index. Both foreign keys restrict, so neither
-- the invoice nor a page that was paid on can be deleted. The page names no
-- subscriber: its subscriber is the invoice's. Where row-level security guards
-- your invoicing tables, give the table the policy of
-- `subscription_invoice_settlements`, which finds the tenant through
-- `invoiceId` as well.
--
-- Needed where invoices are collected through a gateway
-- (`tenantBilling.chargeJournal.invoices.payments`), whether or not payment
-- links are sent. Run it the same way as the other files in this directory,
-- before `db push` where you use one, and after
-- `1.0-a-payment-is-recorded.postgres.sql`, whose payments it extends:
--
--   psql "$DATABASE_URL" -f 1.0-an-invoice-is-paid-on-a-page.postgres.sql
--
-- Run it before the release that reads the column goes onto any server. The
-- release before it goes on working on the extended tables, but cannot read a
-- payment made on a page: once one is recorded, there is no going back to it.
--
-- Skipped, with a notice, where `subscriber_payments` is missing — invoices are
-- not collected there, so there is no payment to make on a page.
--
-- The checks and the index are the ones sql/constraints.postgres.sql holds, so
-- a database that gained the table here is held to them before the constraints
-- run. A table `db push` created without them and that holds a row they refuse
-- is refused with a sentence rather than given a check its rows break.
--
-- Safe to run again: the table, the column and the indexes are created only
-- where they are missing, and each key and check only where its name is not
-- taken. On a database created from `reference-schema.postgres.sql` the whole
-- file changes nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscriber_payments') IS NULL THEN
        RAISE NOTICE 'subscriber_payments is not present — invoices are not collected, so none is paid on a page; run this file again after db push where they are.';
        RETURN;
    END IF;

    CREATE TABLE IF NOT EXISTS "subscription_invoice_payment_pages" (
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
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_payment_pages_attemptKey_key"
        ON "subscription_invoice_payment_pages"("attemptKey");
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_payment_pages_invoiceId_seq_key"
        ON "subscription_invoice_payment_pages"("invoiceId", "seq");
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_payment_pages_gatewayAccount_pageRef_key"
        ON "subscription_invoice_payment_pages"("gatewayAccount", "pageRef");

    ALTER TABLE "subscriber_payments" ADD COLUMN IF NOT EXISTS "paymentPageId" TEXT;
    ALTER TABLE "subscriber_payments" ALTER COLUMN "collectionId" DROP NOT NULL;

    -- `ADD CONSTRAINT` has no `IF NOT EXISTS`.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_invoiceId_fkey'
    ) THEN
        ALTER TABLE "subscription_invoice_payment_pages"
            ADD CONSTRAINT "subscription_invoice_payment_pages_invoiceId_fkey"
            FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscriber_payments')
           AND conname = 'subscriber_payments_paymentPageId_fkey'
    ) THEN
        ALTER TABLE "subscriber_payments"
            ADD CONSTRAINT "subscriber_payments_paymentPageId_fkey"
            FOREIGN KEY ("paymentPageId") REFERENCES "subscription_invoice_payment_pages"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    -- No release wrote a page, or a payment without its attempt, before this
    -- file, so a row that breaks a check or the index was written by hand or by
    -- a later release: named, rather than left to the check's own message about
    -- some row.
    IF EXISTS (
        SELECT 1 FROM "subscription_invoice_payment_pages"
         WHERE NOT (("amount" > 0)
             AND ("status" IN ('OPENING', 'OPEN', 'PENDING', 'PAID', 'ENDED', 'FAILED'))
             AND (("pageRef" IS NULL) = ("url" IS NULL)
                 AND ("pageRef" IS NULL) = ("payableUntil" IS NULL)
                 AND ("status" NOT IN ('OPENING', 'FAILED') OR "pageRef" IS NULL)
                 AND ("status" <> 'OPEN' OR "pageRef" IS NOT NULL))
             AND (("status" NOT IN ('PENDING', 'PAID') OR "paymentRef" IS NOT NULL)
                 AND ("status" NOT IN ('OPENING', 'OPEN', 'FAILED') OR "paymentRef" IS NULL)
                 AND ("paymentMethodType" IS NULL OR "paymentRef" IS NOT NULL))
             AND (("resolvedAt" IS NOT NULL) = ("status" IN ('PAID', 'ENDED', 'FAILED'))))
    ) THEN
        RAISE EXCEPTION 'subscription_invoice_payment_pages holds a page the platform does not write: an amount not above nothing, a status it does not know, only part of its reference, address and end, or an address, a payment or a moment of settling that does not fit its status. No release wrote one: find it, correct or remove it, and run this file again.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "subscription_invoice_payment_pages"
         WHERE "status" IN ('OPENING', 'OPEN', 'PENDING')
         GROUP BY "invoiceId" HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'subscription_invoice_payment_pages holds more than one page of an invoice that is OPENING, OPEN or PENDING, and an invoice has one at most. No release wrote them: settle all but one, and run this file again.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "subscriber_payments"
         WHERE num_nonnulls("collectionId", "paymentPageId") <> 1
    ) THEN
        RAISE EXCEPTION 'subscriber_payments holds a payment that names both a collection attempt and a page, or neither. No release wrote one: find it, correct it, and run this file again.';
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoice_payment_pages_one_live_per_invoice
        ON subscription_invoice_payment_pages ("invoiceId")
        WHERE "status" IN ('OPENING', 'OPEN', 'PENDING');

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_amount_is_above_nothing'
    ) THEN
        ALTER TABLE subscription_invoice_payment_pages
            ADD CONSTRAINT subscription_invoice_payment_pages_amount_is_above_nothing
            CHECK ("amount" > 0);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_known_status'
    ) THEN
        ALTER TABLE subscription_invoice_payment_pages
            ADD CONSTRAINT subscription_invoice_payment_pages_known_status
            CHECK ("status" IN ('OPENING', 'OPEN', 'PENDING', 'PAID', 'ENDED', 'FAILED'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_address_is_whole'
    ) THEN
        ALTER TABLE subscription_invoice_payment_pages
            ADD CONSTRAINT subscription_invoice_payment_pages_address_is_whole
            CHECK (("pageRef" IS NULL) = ("url" IS NULL)
                AND ("pageRef" IS NULL) = ("payableUntil" IS NULL)
                AND ("status" NOT IN ('OPENING', 'FAILED') OR "pageRef" IS NULL)
                AND ("status" <> 'OPEN' OR "pageRef" IS NOT NULL));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_payment_fits_its_status'
    ) THEN
        ALTER TABLE subscription_invoice_payment_pages
            ADD CONSTRAINT subscription_invoice_payment_pages_payment_fits_its_status
            CHECK (("status" NOT IN ('PENDING', 'PAID') OR "paymentRef" IS NOT NULL)
                AND ("status" NOT IN ('OPENING', 'OPEN', 'FAILED') OR "paymentRef" IS NULL)
                AND ("paymentMethodType" IS NULL OR "paymentRef" IS NOT NULL));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_pages')
           AND conname = 'subscription_invoice_payment_pages_settled_has_its_moment'
    ) THEN
        ALTER TABLE subscription_invoice_payment_pages
            ADD CONSTRAINT subscription_invoice_payment_pages_settled_has_its_moment
            CHECK (("resolvedAt" IS NOT NULL) = ("status" IN ('PAID', 'ENDED', 'FAILED')));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscriber_payments')
           AND conname = 'subscriber_payments_names_an_attempt_or_a_page'
    ) THEN
        ALTER TABLE subscriber_payments
            ADD CONSTRAINT subscriber_payments_names_an_attempt_or_a_page
            CHECK (num_nonnulls("collectionId", "paymentPageId") = 1);
    END IF;
END
$$;

COMMIT;
