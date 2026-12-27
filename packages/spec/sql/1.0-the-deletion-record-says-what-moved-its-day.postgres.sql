-- =============================================================================
-- SaaSiCat 1.0 — a tenant's deletion says what moved it from its day.
-- =============================================================================
--
-- The platform holds the deletion of a pilot and of a suspended tenant itself
-- (`SC-PRIV-030`), and of a tenant whose change of plan is due and not made
-- (`SC-PRIV-033`), and the record of a deletion says from when it was held past
-- its day and by what (`SC-PRIV-029`). Until the deletion begins there is no
-- record to say it, so the run keeps it with the end that names the day. An
-- operator may delete a tenant with their own hand, and the record says why and
-- when they confirmed it. A deletion halted for a lost commercial record goes
-- on only on their word (`SC-PRIV-031`), and the record says each time they gave
-- it, and what loss they accepted with it.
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
--   `subscriber_tenant_deletions` gains `heldFrom` and `heldBy`; the operator's
--   own deletion in `operatorCategory`, `operatorReason` and
--   `operatorConfirmedAt`;
--
--   `subscriber_tenant_deletion_resumptions` is created: one row per time the
--   operator resumed a deletion after a halt, in order, with the reason and the
--   counts of the loss they accepted, where they accepted one. Its key
--   restricts, as those of the stores and the counts do.
--
-- A row already there says none of it: no hold was kept before this release, no
-- operator deleted a tenant by hand, and nothing resumed a halted deletion. Its
-- columns are empty and its list is empty. An application version that does not
-- know the columns goes on writing rows that satisfy the checks.
--
-- The checks are the ones sql/constraints.postgres.sql holds, so a database
-- that gained the columns here is held to them before the constraints run.
--
-- Each table changed is skipped, with a notice, where it is missing, and the
-- resumptions with the deletions they point at.
--
-- Safe to run again: the columns, the table and its index are added only where
-- they are missing, the foreign key only where its name is not taken, and each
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
            CHECK ("deletionHeldBy" <@ ARRAY['pilot', 'suspended', 'plan-change-due']::TEXT[]);
    END IF;

    IF to_regclass('subscriber_tenant_deletions') IS NULL THEN
        RAISE NOTICE 'subscriber_tenant_deletions is not present — no deletion to record a hold or a resumption with; run 1.0-a-tenant-deletion-is-recorded.postgres.sql first.';
    ELSE
        ALTER TABLE "subscriber_tenant_deletions"
            ADD COLUMN IF NOT EXISTS "heldFrom" TIMESTAMP(3),
            ADD COLUMN IF NOT EXISTS "heldBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
            ADD COLUMN IF NOT EXISTS "operatorCategory" TEXT,
            ADD COLUMN IF NOT EXISTS "operatorReason" TEXT,
            ADD COLUMN IF NOT EXISTS "operatorConfirmedAt" TIMESTAMP(3);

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

        CREATE TABLE IF NOT EXISTS "subscriber_tenant_deletion_resumptions" (
            "id" TEXT NOT NULL,
            "deletionId" TEXT NOT NULL,
            "position" INTEGER NOT NULL,
            "resumedAt" TIMESTAMP(3) NOT NULL,
            "lossAcceptedReason" TEXT,
            "commercialAccepted" JSONB,

            CONSTRAINT "subscriber_tenant_deletion_resumptions_pkey" PRIMARY KEY ("id")
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "subscriber_tenant_deletion_resumptions_deletionId_position_key"
            ON "subscriber_tenant_deletion_resumptions"("deletionId", "position");
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'subscriber_tenant_deletion_resumptions_deletionId_fkey'
        ) THEN
            ALTER TABLE "subscriber_tenant_deletion_resumptions"
                ADD CONSTRAINT "subscriber_tenant_deletion_resumptions_deletionId_fkey"
                FOREIGN KEY ("deletionId") REFERENCES "subscriber_tenant_deletions"("id")
                ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;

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
    END IF;
END
$$;

COMMIT;
