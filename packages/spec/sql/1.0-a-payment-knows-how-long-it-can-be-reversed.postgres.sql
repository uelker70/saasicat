-- =============================================================================
-- SaaSiCat 1.0 — a payment knows how long it can be reversed.
-- =============================================================================
--
-- `subscriber_payments` gains "reversibleUntil": the first moment a payment can
-- no longer be returned or charged back. It is NOT NULL in the shipped
-- fragment, which `prisma db push` cannot produce on a table that already
-- holds rows, so this file adds it nullable, fills it and only then tightens
-- it. Run it BEFORE `db push`, after `1.0-a-payment-is-recorded.postgres.sql`:
--
--   psql "$DATABASE_URL" -f 1.0-a-payment-knows-how-long-it-can-be-reversed.postgres.sql
--
-- What a payment recorded from now on keeps is decided when it is recorded:
-- midnight after the last calendar day its payment method allows
-- (`config/saas.yaml#payments.reversalDays`), counted in the installation's
-- zone from the day it was recorded on there. Until that moment its
-- subscriber keeps the contact data a reversal needs.
--
-- Why a payment recorded before gets 397 days, whatever it was paid by. This
-- file cannot read `config/saas.yaml`, nor tell from the row how the payment
-- was made, so it gives each the longest period a payment is known to stay
-- reversible: a direct debit without a valid mandate can be returned for 13
-- months, 397 days. A card's period is shorter, so a card payment keeps its
-- subscriber's data longer than it has to — never shorter: a period that ended
-- too early would let the data go while the payment could still be taken back.
--
-- Why 399 days from the start of its day in UTC rather than 397 from the
-- moment. The rule counts calendar days in the installation's zone, which this
-- file does not know either. Every zone lies between 12 hours behind UTC and
-- 14 ahead of it. Ahead of UTC, the day a payment was recorded on there is at
-- most the day after its day in UTC, so midnight after its last day there
-- falls at least the zone's offset before midnight UTC of (its UTC day + 397
-- + 2). Behind UTC, its day there is at most its day in UTC, so that midnight
-- falls at most 12 hours after midnight UTC of (its UTC day + 397 + 1). Either
-- way the end written here is never earlier than the rule's, and at most about
-- a day and a half later.
--
-- Skipped, with a notice, where `subscriber_payments` is not there.
--
-- A table under row-level security shows this role only the rows its policies
-- allow, and a payment it hides would be left without its end and fail the
-- tightening with a message about null values; such a run stops with a
-- sentence naming the table and the role, and fills nothing.
--
-- Safe to run again: the column is added only where it is missing, only rows
-- without a value are filled, so a payment recorded between two runs keeps
-- the end it was recorded with, and tightening a column that is already NOT
-- NULL asks nothing of the rows. On a database created from
-- `reference-schema.postgres.sql` the whole file leaves the schema as it found
-- it.

BEGIN;

DO $$
DECLARE
    still_nullable boolean;
BEGIN
    IF to_regclass('subscriber_payments') IS NULL THEN
        RAISE NOTICE 'subscriber_payments is not present — no payments, so none is given the end of its reversal period.';
        RETURN;
    END IF;

    ALTER TABLE "subscriber_payments" ADD COLUMN IF NOT EXISTS "reversibleUntil" TIMESTAMP(3);

    SELECT NOT attnotnull INTO still_nullable
      FROM pg_attribute
     WHERE attrelid = to_regclass('subscriber_payments')
       AND attname = 'reversibleUntil';

    -- Once the column is required no payment is without its end, so a second
    -- run asks nothing of the rows and nothing of the role.
    IF NOT still_nullable THEN
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_class c
         WHERE c.oid = to_regclass('subscriber_payments')
           AND c.relrowsecurity
           AND (c.relforcerowsecurity OR NOT pg_has_role(current_user, c.relowner, 'USAGE'))
           AND NOT EXISTS (
               SELECT 1 FROM pg_roles r
                WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)
           )
    ) THEN
        RAISE EXCEPTION 'Cannot see every row of subscriber_payments under row-level security as role %, so a payment it hides would be left without the end of its reversal period. Run this file as a role that bypasses row-level security. Nothing was filled.', current_user;
    END IF;

    UPDATE "subscriber_payments"
       SET "reversibleUntil" = date_trunc('day', "recordedAt") + interval '399 days'
     WHERE "reversibleUntil" IS NULL;

    ALTER TABLE "subscriber_payments" ALTER COLUMN "reversibleUntil" SET NOT NULL;
END
$$;

COMMIT;
