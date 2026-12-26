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
