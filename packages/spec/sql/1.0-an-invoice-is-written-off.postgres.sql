-- =============================================================================
-- SaaSiCat 1.0 — what of an invoice is written off is recorded as entries.
-- =============================================================================
--
-- One table, additive (24-subscriber-payments.prisma, `SC-PRIC-125`):
--
--   `subscription_invoice_write_offs` — one row per entry against an invoice:
--   a write-off, what the operator no longer pursues of what the invoice owes,
--   with the reason they wrote, or a taking back of one, with its occasion —
--   the join that gave the subscriber a live tenant again, kept as a trace, or
--   the settlement whose money went beyond what the invoice still owed. Each
--   with its amount, the installation's day and who recorded it when.
--
-- An entry is never changed. A join takes an invoice back once and a
-- settlement's money once: two unique keys. Both foreign keys restrict, so
-- neither the invoice nor the settlement can be deleted from under an entry.
-- The entry names no subscriber: its subscriber is the invoice's.
--
-- Needed where invoices are collected through a gateway
-- (`tenantBilling.chargeJournal.invoices.payments`). Run it the same way as the
-- other files in this directory, before `db push` where you use one, and after
-- `1.0-a-payment-is-recorded.postgres.sql`, whose settlements an entry names:
--
--   psql "$DATABASE_URL" -f 1.0-an-invoice-is-written-off.postgres.sql
--
-- Run it before the release that reads the table goes onto any server: that
-- release asks it whenever it asks what an invoice still owes.
--
-- Skipped, with a notice, where `subscription_invoice_settlements` is missing —
-- invoices are not collected there, so there is nothing to write off.
--
-- The checks are the ones sql/constraints.postgres.sql holds, so a database
-- that gained the table here is held to them before the constraints run. A
-- table `db push` created without them and that holds an entry they refuse is
-- refused with a sentence rather than given a check its rows break.
--
-- Safe to run again: the table and its indexes are created only where they are
-- missing, and each key and check only where its name is not taken. On a
-- database created from `reference-schema.postgres.sql` the whole file changes
-- nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscription_invoice_settlements') IS NULL THEN
        RAISE NOTICE 'subscription_invoice_settlements is not present — invoices are not collected, so there is nothing to write off; run this file again after db push where they are.';
        RETURN;
    END IF;

    CREATE TABLE IF NOT EXISTS "subscription_invoice_write_offs" (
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
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_write_offs_settlementId_key"
        ON "subscription_invoice_write_offs"("settlementId");
    CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoice_write_offs_invoiceId_joinId_key"
        ON "subscription_invoice_write_offs"("invoiceId", "joinId");

    -- `ADD CONSTRAINT` has no `IF NOT EXISTS`.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_invoiceId_fkey'
    ) THEN
        ALTER TABLE "subscription_invoice_write_offs"
            ADD CONSTRAINT "subscription_invoice_write_offs_invoiceId_fkey"
            FOREIGN KEY ("invoiceId") REFERENCES "subscription_invoices"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_settlementId_fkey'
    ) THEN
        ALTER TABLE "subscription_invoice_write_offs"
            ADD CONSTRAINT "subscription_invoice_write_offs_settlementId_fkey"
            FOREIGN KEY ("settlementId") REFERENCES "subscription_invoice_settlements"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    -- No release wrote an entry before this file, so a row that breaks a check
    -- was written by hand or by a later release: named, rather than left to
    -- the check's own message about some row.
    IF EXISTS (
        SELECT 1 FROM "subscription_invoice_write_offs"
         WHERE NOT ("amount" > 0
             AND "kind" IN ('WRITE_OFF', 'TAKEN_BACK')
             AND ("kind" <> 'WRITE_OFF'
                 OR (COALESCE("reason", '') <> '' AND "occasion" IS NULL AND "joinId" IS NULL
                     AND "settlementId" IS NULL))
             AND ("kind" <> 'TAKEN_BACK'
                 OR ("reason" IS NULL
                     AND (("occasion" IS NOT DISTINCT FROM 'JOINED'
                             AND "joinId" IS NOT NULL AND "settlementId" IS NULL)
                         OR ("occasion" IS NOT DISTINCT FROM 'PAID'
                             AND "settlementId" IS NOT NULL AND "joinId" IS NULL)))))
    ) THEN
        RAISE EXCEPTION 'subscription_invoice_write_offs holds an entry the platform does not write: an amount not above nothing, a kind other than WRITE_OFF or TAKEN_BACK, a write-off without its reason or naming an occasion, a join or a settlement, or a taking back with a reason or not naming exactly what its occasion names. No release wrote one: find it, correct or remove it, and run this file again.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_amount_is_above_nothing'
    ) THEN
        ALTER TABLE subscription_invoice_write_offs
            ADD CONSTRAINT subscription_invoice_write_offs_amount_is_above_nothing
            CHECK ("amount" > 0);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_known_kind'
    ) THEN
        ALTER TABLE subscription_invoice_write_offs
            ADD CONSTRAINT subscription_invoice_write_offs_known_kind
            CHECK ("kind" IN ('WRITE_OFF', 'TAKEN_BACK'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_write_off_is_whole'
    ) THEN
        ALTER TABLE subscription_invoice_write_offs
            ADD CONSTRAINT subscription_invoice_write_offs_write_off_is_whole
            CHECK ("kind" <> 'WRITE_OFF'
                OR (COALESCE("reason", '') <> '' AND "occasion" IS NULL AND "joinId" IS NULL
                    AND "settlementId" IS NULL));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = to_regclass('subscription_invoice_write_offs')
           AND conname = 'subscription_invoice_write_offs_taking_back_names_its_cause'
    ) THEN
        ALTER TABLE subscription_invoice_write_offs
            ADD CONSTRAINT subscription_invoice_write_offs_taking_back_names_its_cause
            CHECK ("kind" <> 'TAKEN_BACK'
                OR ("reason" IS NULL
                    AND (("occasion" IS NOT DISTINCT FROM 'JOINED'
                            AND "joinId" IS NOT NULL AND "settlementId" IS NULL)
                        OR ("occasion" IS NOT DISTINCT FROM 'PAID'
                            AND "settlementId" IS NOT NULL AND "joinId" IS NULL))));
    END IF;
END
$$;

COMMIT;
