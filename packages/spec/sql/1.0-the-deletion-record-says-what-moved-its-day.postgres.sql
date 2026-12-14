-- =============================================================================
-- SaaSiCat 1.0 — a tenant's deletion says what moved it from its day.
-- =============================================================================
--
-- The platform holds the deletion of a pilot and of a suspended tenant itself
-- (`SC-PRIV-030`), and the record of a deletion says from when it was held past
-- its day and by what (`SC-PRIV-029`). Until the deletion begins there is no
-- record to say it, so the run keeps it with the end that names the day.
--
-- Run it the same way as the other files in this directory, before `db push`
-- where you use one, and after `1.0-subscription-ends-are-kept.postgres.sql`
-- and `1.0-a-tenant-deletion-is-recorded.postgres.sql`, whose tables it changes:
--
--   psql "$DATABASE_URL" -f 1.0-the-deletion-record-says-what-moved-its-day.postgres.sql
--
-- What it touches, in one transaction, additive:
--
--   `subscription_ends` gains `deletionHeldFrom` and `deletionHeldBy`;
--
--   `subscriber_tenant_deletions` gains `heldFrom` and `heldBy`.
--
-- A row already there names no hold: its moment is empty and its list is empty,
-- as no run kept one before this release. An application version that does not
-- know the columns goes on writing rows that satisfy the checks.
--
-- The checks are the ones sql/constraints.postgres.sql holds, so a database
-- that gained the columns here is held to them before the constraints run.
--
-- Each table is skipped, with a notice, where it is missing.
--
-- Safe to run again: the columns are added only where they are missing, and each
-- check is dropped before it is added because `ADD CONSTRAINT` has no
-- `IF NOT EXISTS`. On a database created from `reference-schema.postgres.sql`
-- the whole file changes nothing.

BEGIN;

DO $$
BEGIN
    IF to_regclass('subscription_ends') IS NULL THEN
        RAISE NOTICE 'subscription_ends is not present — no end to keep a hold with; run 1.0-subscription-ends-are-kept.postgres.sql first.';
    ELSE
        ALTER TABLE "subscription_ends"
            ADD COLUMN IF NOT EXISTS "deletionHeldFrom" TIMESTAMP(3),
            ADD COLUMN IF NOT EXISTS "deletionHeldBy" TEXT[] DEFAULT ARRAY[]::TEXT[];

        ALTER TABLE subscription_ends
            DROP CONSTRAINT IF EXISTS subscription_ends_deletion_held_is_whole;
        ALTER TABLE subscription_ends
            ADD CONSTRAINT subscription_ends_deletion_held_is_whole
            CHECK (("deletionHeldFrom" IS NULL) = (COALESCE(cardinality("deletionHeldBy"), 0) = 0));
        ALTER TABLE subscription_ends
            DROP CONSTRAINT IF EXISTS subscription_ends_deletion_held_by_the_platform;
        ALTER TABLE subscription_ends
            ADD CONSTRAINT subscription_ends_deletion_held_by_the_platform
            CHECK ("deletionHeldBy" <@ ARRAY['pilot', 'suspended']::TEXT[]);
    END IF;

    IF to_regclass('subscriber_tenant_deletions') IS NULL THEN
        RAISE NOTICE 'subscriber_tenant_deletions is not present — no deletion to record a hold with; run 1.0-a-tenant-deletion-is-recorded.postgres.sql first.';
    ELSE
        ALTER TABLE "subscriber_tenant_deletions"
            ADD COLUMN IF NOT EXISTS "heldFrom" TIMESTAMP(3),
            ADD COLUMN IF NOT EXISTS "heldBy" TEXT[] DEFAULT ARRAY[]::TEXT[];

        ALTER TABLE subscriber_tenant_deletions
            DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_held_is_whole;
        ALTER TABLE subscriber_tenant_deletions
            ADD CONSTRAINT subscriber_tenant_deletions_held_is_whole
            CHECK (("heldFrom" IS NULL) = (COALESCE(cardinality("heldBy"), 0) = 0));
        ALTER TABLE subscriber_tenant_deletions
            DROP CONSTRAINT IF EXISTS subscriber_tenant_deletions_held_by_the_platform;
        ALTER TABLE subscriber_tenant_deletions
            ADD CONSTRAINT subscriber_tenant_deletions_held_by_the_platform
            CHECK ("heldBy" <@ ARRAY['pilot', 'suspended']::TEXT[]);
    END IF;
END
$$;

COMMIT;
