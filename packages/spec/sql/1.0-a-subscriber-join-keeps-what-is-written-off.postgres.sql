-- =============================================================================
-- SaaSiCat 1.0 — a join records what the operator kept written off.
-- =============================================================================
--
-- One column, additive (27-subscriber-join.prisma, `SC-ADM-065`):
--
--   `subscriber_joins."keptWriteOffs"` — each invoice of the earlier
--   subscriber the operator kept written off when they joined a returning
--   customer's subscriber into it, with the reason they gave:
--   `[{ "invoiceId": …, "reason": … }]`. Every other invoice with something
--   written off is taken back by the join, by an entry in
--   `subscription_invoice_write_offs` naming it. When the same customer
--   returns once more, the next join shows the reason again.
--
-- Needed where subscribers are joined (`subscriberJoins: true`). Run it the
-- same way as the other files in this directory, before `db push` where you
-- use one, and after `1.0-a-subscriber-is-joined.postgres.sql`, which creates
-- the table; the name sorts after that file's, so the directory applied in
-- name order runs the two in that order:
--
--   psql "$DATABASE_URL" -f 1.0-a-subscriber-join-keeps-what-is-written-off.postgres.sql
--
-- Run it before the release that writes the column goes onto any server: that
-- release writes it with every join. Every join recorded before it kept
-- nothing written off, which is what the column's default says, so it needs no
-- backfill.
--
-- Skipped, with a notice, where `subscriber_joins` is missing — subscribers are
-- not joined there.
--
-- Safe to run again: the column is added only where it is missing. On a
-- database created from `reference-schema.postgres.sql` the whole file changes
-- nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscriber_joins') IS NULL THEN
        RAISE NOTICE 'subscriber_joins is not present — subscribers are not joined, so there is nothing to keep; run this file again after 1.0-a-subscriber-is-joined.postgres.sql where they are.';
        RETURN;
    END IF;

    ALTER TABLE "subscriber_joins"
        ADD COLUMN IF NOT EXISTS "keptWriteOffs" JSONB NOT NULL DEFAULT '[]';
END
$$;

COMMIT;
