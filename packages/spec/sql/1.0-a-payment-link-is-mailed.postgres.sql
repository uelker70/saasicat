-- =============================================================================
-- SaaSiCat 1.0 — a payment link is mailed for an invoice.
-- =============================================================================
--
-- One table, additive (24-subscriber-payments.prisma, `SC-ADM-069`):
--
--   `subscription_invoice_payment_links` — one row per payment link the operator
--   sent for an invoice: when, by whom, and the first moment it can no longer be
--   used. Of the link itself it keeps the SHA-256 digest of its token and nothing
--   else, so no copy of the table yields a link that could be used
--   (`SC-SEC-021`); a check refuses a value that is no digest, such as the token
--   or the address it is mailed in.
--
-- Its foreign key restricts, so an invoice a link was sent for cannot be
-- deleted. The link names no subscriber: its subscriber is the invoice's. Where
-- row-level security guards your invoicing tables, give the table the policy of
-- `subscription_invoice_settlements`, which finds the tenant through
-- `invoiceId` as well.
--
-- Needed where invoices are collected through a gateway
-- (`tenantBilling.chargeJournal.invoices.payments`), whether or not payment
-- links are sent: the pages an invoice is paid on are read by the same
-- repository. Run it the same way as the other files in this directory, before
-- `db push` where you use one, and after
-- `1.0-an-invoice-is-issued.postgres.sql`, whose invoices it points at:
--
--   psql "$DATABASE_URL" -f 1.0-a-payment-link-is-mailed.postgres.sql
--
-- Skipped, with a notice, where `subscription_invoices` is missing — no invoice
-- is issued there, so no link is sent for one.
--
-- The checks are the ones sql/constraints.postgres.sql holds, so a database
-- that gained the table here is held to them before the constraints run. A table
-- `db push` created without them and that holds a row they refuse is refused
-- with a sentence rather than given a check its rows break.
--
-- Safe to run again: the table and its indexes are created only where they are
-- missing, and the key and each check only where its name is not taken. On a
-- database created from `reference-schema.postgres.sql` the whole file changes
-- nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscription_invoices') IS NULL THEN
        RAISE NOTICE 'subscription_invoices is not present — invoices are not issued, so no payment link is sent for one; run this file again after db push where they are.';
        RETURN;
    END IF;

    CREATE TABLE IF NOT EXISTS "subscription_invoice_payment_links" (
        "id" TEXT NOT NULL,
        "invoiceId" TEXT NOT NULL,
        "tokenHash" TEXT NOT NULL,
        "sentAt" TIMESTAMP(3) NOT NULL,
        "usableUntil" TIMESTAMP(3) NOT NULL,
        "sentBy" TEXT NOT NULL,

        CONSTRAINT "subscription_invoice_payment_links_pkey" PRIMARY KEY ("id")
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_payment_links_tokenHash_key"
        ON "subscription_invoice_payment_links"("tokenHash");
    CREATE INDEX IF NOT EXISTS "subscription_invoice_payment_links_invoiceId_sentAt_idx"
        ON "subscription_invoice_payment_links"("invoiceId", "sentAt");

    -- `ADD CONSTRAINT` has no `IF NOT EXISTS`.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_links')
           AND conname = 'subscription_invoice_payment_links_invoiceId_fkey'
    ) THEN
        ALTER TABLE "subscription_invoice_payment_links"
            ADD CONSTRAINT "subscription_invoice_payment_links_invoiceId_fkey"
            FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    -- No release wrote a link before this file, so a row that breaks a check was
    -- written by hand or by a later release. Named here, because the check's own
    -- message repeats the row, and with it a token that can still be used.
    IF EXISTS (
        SELECT 1 FROM "subscription_invoice_payment_links"
         WHERE NOT (("tokenHash" ~ '^[0-9a-f]{64}$') AND ("usableUntil" > "sentAt"))
    ) THEN
        RAISE EXCEPTION 'subscription_invoice_payment_links holds a link the platform does not write: a tokenHash that is not a SHA-256 digest in lower-case hex, or an end that is not after it was sent. No release wrote one: remove it, and run this file again; the link can be sent anew.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_links')
           AND conname = 'subscription_invoice_payment_links_keeps_a_digest'
    ) THEN
        ALTER TABLE subscription_invoice_payment_links
            ADD CONSTRAINT subscription_invoice_payment_links_keeps_a_digest
            CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_payment_links')
           AND conname = 'subscription_invoice_payment_links_ends_after_it_was_sent'
    ) THEN
        ALTER TABLE subscription_invoice_payment_links
            ADD CONSTRAINT subscription_invoice_payment_links_ends_after_it_was_sent
            CHECK ("usableUntil" > "sentAt");
    END IF;
END
$$;

COMMIT;
