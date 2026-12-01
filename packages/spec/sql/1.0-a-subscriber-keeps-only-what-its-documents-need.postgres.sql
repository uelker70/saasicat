-- =============================================================================
-- SaaSiCat 1.0 — a subscriber's reduction is recorded.
-- =============================================================================
--
-- One table, additive (34-subscriber-shrink.prisma):
--
--   `subscriber_shrinks` — one row per reduction of a subscriber to what its
--   documents need: when it began, the gateway customers it set out to forget,
--   the run that holds it, the last failure, and how it closed — reduced, with
--   what was forgotten as numbers, or abandoned, with why. At most one row of
--   a subscriber is open.
--
-- A closed row names no person: the gateway's references are replaced by a
-- count per account. The key restricts, so a subscriber with a reduction
-- cannot be deleted from under it.
--
-- Run it the same way as the other files in this directory, before `db push`
-- where you use one, and after `1.0-a-contract-names-its-subscriber.postgres.sql`,
-- whose `subscribers` table the records point at:
--
--   psql "$DATABASE_URL" -f 1.0-a-subscriber-keeps-only-what-its-documents-need.postgres.sql
--
-- Then run `1.0-a-subscriber-is-joined.postgres.sql` again, after `db push`: it
-- gives the new table the trigger that refuses a row for a subscriber joined
-- into another, and the platform refuses to join subscribers without it.
--
-- Skipped, with a notice, where `subscribers` is missing.
--
-- The partial index and the checks are the ones sql/constraints.postgres.sql
-- holds, so a database that gained the table here is held to them before the
-- constraints run.
--
-- Safe to run again: the table and its indexes are created only where they are
-- missing, the foreign key only where its name is not taken, and each check is
-- dropped before it is added because `ADD CONSTRAINT` has no `IF NOT EXISTS`.
-- On a database created from `reference-schema.postgres.sql` the whole file
-- changes nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscribers') IS NULL THEN
        RAISE NOTICE 'subscribers is not present — no reduction is recorded without a subscriber to keep it; run this file again after db push.';
        RETURN;
    END IF;

    CREATE TABLE IF NOT EXISTS "subscriber_shrinks" (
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
    CREATE INDEX IF NOT EXISTS "subscriber_shrinks_subscriberId_idx"
        ON "subscriber_shrinks"("subscriberId");
    CREATE UNIQUE INDEX IF NOT EXISTS subscriber_shrinks_one_open_per_subscriber
        ON subscriber_shrinks ("subscriberId") WHERE "closedAt" IS NULL;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'subscriber_shrinks_subscriberId_fkey'
    ) THEN
        ALTER TABLE "subscriber_shrinks"
            ADD CONSTRAINT "subscriber_shrinks_subscriberId_fkey"
            FOREIGN KEY ("subscriberId") REFERENCES "subscribers"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    ALTER TABLE subscriber_shrinks
        DROP CONSTRAINT IF EXISTS subscriber_shrinks_known_outcome;
    ALTER TABLE subscriber_shrinks
        ADD CONSTRAINT subscriber_shrinks_known_outcome
        CHECK ("outcome" IN ('shrunk', 'abandoned'));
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
        DROP CONSTRAINT IF EXISTS subscriber_shrinks_shrunk_says_what_it_forgot;
    ALTER TABLE subscriber_shrinks
        ADD CONSTRAINT subscriber_shrinks_shrunk_says_what_it_forgot
        CHECK (("outcome" IS NOT DISTINCT FROM 'shrunk') = ("forgotten" IS NOT NULL));
    ALTER TABLE subscriber_shrinks
        DROP CONSTRAINT IF EXISTS subscriber_shrinks_attempts_are_counted;
    ALTER TABLE subscriber_shrinks
        ADD CONSTRAINT subscriber_shrinks_attempts_are_counted CHECK ("attempts" >= 0);
    ALTER TABLE subscriber_shrinks
        DROP CONSTRAINT IF EXISTS subscriber_shrinks_failure_is_a_code_and_a_moment;
    ALTER TABLE subscriber_shrinks
        ADD CONSTRAINT subscriber_shrinks_failure_is_a_code_and_a_moment
        CHECK (("lastFailureCode" IS NULL) = ("lastFailureAt" IS NULL));
END
$$;

COMMIT;
