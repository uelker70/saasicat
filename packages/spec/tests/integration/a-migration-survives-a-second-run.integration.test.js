// Every SQL file this package ships is applied twice, and the second time has
// to be uneventful.
//
// project-key-history: the migration this was written for is named after the
// retired identifier, and the scan asserts it by name.
//
// The rule it holds: **a second run has a defined outcome.** Either it does
// nothing, or it refuses with a sentence naming why — never an unexplained SQL
// error, and never a second application of the same effect.
//
// This is not belt-and-braces here, it is the only belt. Prisma Migrate, Flyway
// and Liquibase each keep a ledger of what has run; this package ships loose
// `.sql` files that a consumer applies by hand or from an entrypoint, and
// nothing remembers. So the second run is all that stands between a retry and a
// stopped deployment — and deployments are retried, containers restart, and a
// failed pipeline step gets run again.
//
// It is written because that is exactly what happened. The 1.0 migration dropped
// a column and then, on the next container start, its own guard asked that
// column for its distinct values — of a table that no longer had it. The
// transaction aborted, `set -e` took the container down, and the message named
// a column rather than the retry. The first run was correct and tested; nobody
// had run it twice.
//
// The scope is derived, not listed: every `sql/*.sql` except the reference
// schema, which is the starting point rather than a step and is deliberately
// once-only (`CREATE TABLE` without `IF NOT EXISTS`). A file added to `sql/` is
// covered the day it lands.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database.

// @requirement SC-OPS-002 — A migration is safe on a partially adopted schema
// @requirement SC-OPS-003 — An operator can list what a migration will touch before running it

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

const SQL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'sql');

/** The schema every consumer starts from — the ground, not a step on it. */
const GROUND = 'reference-schema.postgres.sql';

/**
 * The files this test is about.
 *
 * Read off the directory rather than written down: a list here would be the
 * same defect one level up, and the migration that is forgotten is the one
 * nobody added to it.
 */
function migrations() {
    return readdirSync(SQL_DIR)
        .filter((name) => name.endsWith('.sql') && name !== GROUND)
        .sort();
}

/** Columns and indexes, as one comparable string. */
async function fingerprint(client) {
    const columns = await client.query(
        `SELECT table_name, column_name, data_type, column_default, is_nullable,
                character_maximum_length, numeric_precision, numeric_scale, datetime_precision
           FROM information_schema.columns
          WHERE table_schema = current_schema()
          ORDER BY table_name, column_name`,
    );
    const indexes = await client.query(
        `SELECT indexname, indexdef FROM pg_indexes
          WHERE schemaname = current_schema() ORDER BY indexname`,
    );
    return JSON.stringify({ columns: columns.rows, indexes: indexes.rows });
}

const databaseUrl = process.env.SAASICAT_TEST_DATABASE_URL;
if (!databaseUrl) {
    throw new Error(
        'SAASICAT_TEST_DATABASE_URL is required for this test — point it at a disposable ' +
            'PostgreSQL database. It drops the `public` schema.',
    );
}

let client;

before(async () => {
    client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
});

after(async () => {
    await client?.end();
});

/** A database holding nothing but the shipped reference schema. */
async function freshGround() {
    // A migration that failed inside its own `BEGIN` leaves the connection in
    // an aborted transaction, and every later statement on it answers `current
    // transaction is aborted` — so one real failure would be followed by a row
    // of fake ones, and the file that actually broke would be the hardest to
    // pick out. Harmless when there is nothing to roll back.
    await client.query('ROLLBACK').catch(() => {});
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
    // Whole, not split on `;`. A splitter would cut through the `DO $$ … $$`
    // block the constraints carry, and a hand-rolled SQL lexer is the last
    // thing this test needs — the driver runs a multi-statement script.
    await apply(GROUND);
}

/**
 * Runs `fn` as a role that owns every table and has no way around
 * row-level security, the shape of an application's own database role.
 */
async function asOwningRole(fn) {
    await client.query('DROP ROLE IF EXISTS saasicat_migrator');
    await client.query('CREATE ROLE saasicat_migrator');
    await client.query('GRANT ALL ON SCHEMA public TO saasicat_migrator');
    const { rows: tables } = await client.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    for (const { tablename } of tables) {
        await client.query(`ALTER TABLE "${tablename}" OWNER TO saasicat_migrator`);
    }
    try {
        await fn({
            become: () => client.query('SET ROLE saasicat_migrator'),
            leave: () => client.query('RESET ROLE'),
        });
    } finally {
        await client.query('ROLLBACK').catch(() => {});
        await client.query('RESET ROLE');
        await client.query('DROP OWNED BY saasicat_migrator CASCADE');
        await client.query('DROP ROLE IF EXISTS saasicat_migrator');
    }
}

const forceRowLevelSecurity = async (table) => {
    await client.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
    await client.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
};

const refusedFor = (table) => (error) => {
    const said = String(error.message);
    assert.ok(said.includes(`Cannot see every row of ${table} `), said);
    assert.ok(said.includes('saasicat_migrator'), said);
    return true;
};

/** Applies one file the way a consumer does: whole, in one go. */
/**
 * The migration that gives the settlements and the credits what a cancellation
 * names. A test that rebuilds the payments with their own migration and then
 * compares the whole schema runs it after them, as a deploy would.
 */
const CANCELLATION_MIGRATION = '1.0-an-invoice-is-cancelled.postgres.sql';

/**
 * The migration that gives a payment the end of its reversal period. A test
 * that rebuilds the payments with their own migration and then compares the
 * whole schema runs it after them, as a deploy would.
 */
const REVERSAL_END_MIGRATION = '1.0-a-payment-knows-how-long-it-can-be-reversed.postgres.sql';

/**
 * The migration that says with a deletion's record, and with the end before it,
 * what moved the deletion from its day. A test that rebuilds the records with
 * their own migration and then compares the whole schema runs it after them,
 * as a deploy would.
 */
const DELETION_MOVED_MIGRATION = '1.0-the-deletion-record-says-what-moved-its-day.postgres.sql';

/**
 * The migration that creates the entries writing off what an invoice owes,
 * which point at the settlements. A test that rebuilds the payments with their
 * own migration and then compares the whole schema runs it after them, as a
 * deploy would.
 */
const WRITE_OFF_MIGRATION = '1.0-an-invoice-is-written-off.postgres.sql';

/**
 * The migration that creates the pages an invoice is paid on and lets a payment
 * name one. A test that rebuilds the payments with their own migration and then
 * compares the whole schema runs it after them, as a deploy would.
 */
const PAGE_MIGRATION = '1.0-an-invoice-is-paid-on-a-page.postgres.sql';

/**
 * The migration that creates the payment links mailed for an invoice. A test
 * that takes them out with the payments and then compares the whole schema runs
 * it after them, as a deploy would.
 */
const LINK_MIGRATION = '1.0-a-payment-link-is-mailed.postgres.sql';

/**
 * What a contract row records as agreed, where the table records it: the
 * columns and their values for an insert — the notice period, and when the
 * subscriber agreed — or nothing on a shape from before a contract recorded
 * either.
 */
async function agreementOfAContract() {
    const { rows } = await client.query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() ' +
            "AND table_name = 'subscription_contracts' " +
            "AND column_name IN ('cancellationNoticeDays', 'agreedAt')",
    );
    const recorded = new Set(rows.map((row) => row.column_name));
    const columns = [];
    const values = [];
    if (recorded.has('cancellationNoticeDays')) {
        columns.push('"cancellationNoticeDays"');
        values.push('14');
    }
    if (recorded.has('agreedAt')) {
        columns.push('"agreedAt"');
        values.push('NOW()');
    }
    return columns.length > 0 ? [`, ${columns.join(', ')}`, `, ${values.join(', ')}`] : ['', ''];
}

/**
 * An issued invoice — `invoice-1`, `AHP-2026-000001`, 58.31 — with the
 * subscriber and the contract it names, as the migrations under test find one.
 * Where the table gives invoices their chain, it begins its own.
 */
async function anIssuedInvoice() {
    await client.query(
        `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
    );
    const notice = await agreementOfAContract();
    await client.query(
        'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
            ` "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt"${notice[0]}) ` +
            `VALUES ('c-1', 't-1', 's-1', '{}', NOW(), '{}', NOW()${notice[1]})`,
    );
    const { rows } = await client.query(
        'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() ' +
            "AND table_name = 'subscription_invoices' AND column_name = 'chainId'",
    );
    const chain = rows.length > 0 ? ['"chainId", ', "'invoice-1', "] : ['', ''];
    await client.query(
        `INSERT INTO "subscription_invoices" ("id", ${chain[0]}"number", "numberPrefix", ` +
            '"numberYear", "numberSequence", "tenantId", "subscriberId", "subscriptionId", ' +
            '"contractId", "issuedAt", "issueDate", "dueDate", "servicePeriodFrom", ' +
            '"servicePeriodUntil", "currency", "issuerParty", "subscriberParty", ' +
            '"taxTreatment", "taxes", "totalNet", "totalTax", "totalGross") ' +
            `VALUES ('invoice-1', ${chain[1]}'AHP-2026-000001', 'AHP', 2026, 1, 't-1', 's-1', ` +
            "'sub-1', 'c-1', NOW(), '2026-10-01', '2026-10-15', '2026-10-01', '2026-10-31', " +
            "'EUR', '{}', '{}', '{}', '[]', 49.00, 9.31, 58.31)",
    );
}

async function apply(name) {
    await client.query(readFileSync(join(SQL_DIR, name), 'utf8'));
}

/** The error a statement raises, or a failure where it raises none. */
async function refusalOf(statement) {
    try {
        await client.query(statement);
    } catch (error) {
        return error;
    }
    assert.fail(`${statement} was not refused`);
}

describe('a shipped migration survives a second run', () => {
    test('there are migrations to check', () => {
        // Every assertion below is vacuously true on an empty list, and the
        // whole point is that the set is read off the directory.
        const found = migrations();
        assert.ok(found.length > 0, 'no migration files found beside the reference schema');
        assert.ok(
            found.includes('1.0-remove-project-key.postgres.sql'),
            `the 1.0 migration is not in the scan: ${found.join(', ')}`,
        );
    });

    for (const name of migrations()) {
        test(`${name} runs twice, and the second time changes nothing`, async () => {
            await freshGround();

            await apply(name);
            const afterFirst = await fingerprint(client);

            // The second run is the subject. It may do nothing — that is the
            // ordinary case — but it must not raise, and it must not move the
            // schema it already moved.
            await apply(name);
            assert.equal(
                await fingerprint(client),
                afterFirst,
                'the second run changed the schema the first one settled',
            );
        });
    }
});

describe('a shipped migration leaves an installation without its tables alone', () => {
    // A fresh installation applies every file before `db push` has created a
    // table — the notesapp entrypoint does exactly that, under `set -e` — and an
    // application that never adopted a fragment applies them too. Either way a
    // file whose tables are missing has nothing to migrate, and saying so is
    // the only defined outcome: an error stops the container on its first start.

    // The constraints are the exception, and by design: they are applied after
    // `db push`, to the tables it created, and a constraint on a table that is
    // not there has nothing to hold.
    const beforeTheTables = migrations().filter((name) => name !== 'constraints.postgres.sql');

    for (const name of beforeTheTables) {
        test(`${name} runs on a database with none of the platform tables, twice`, async () => {
            await client.query('ROLLBACK').catch(() => {});
            await client.query('DROP SCHEMA IF EXISTS public CASCADE');
            await client.query('CREATE SCHEMA public');

            await apply(name);
            await apply(name);
        });
    }
});

describe('a table a migration creates has the shape the fragments declare', () => {
    // A fresh installation applies every file in name order before `db push`,
    // and a file that creates a table creates it for good: `CREATE TABLE IF NOT
    // EXISTS` never revisits it. A table created in an older shape than the
    // fragments declare is then left to `db push` to finish — which refuses a
    // unique index on a table it cannot see is empty, and stops the container.

    /** Columns and indexes per table, as comparable strings. */
    async function shapes() {
        const columns = await client.query(
            `SELECT table_name, column_name, data_type, is_nullable, column_default
               FROM information_schema.columns
              WHERE table_schema = current_schema()
              ORDER BY table_name, column_name`,
        );
        const indexes = await client.query(
            `SELECT tablename, indexname, indexdef FROM pg_indexes
              WHERE schemaname = current_schema() ORDER BY tablename, indexname`,
        );
        const byTable = new Map();
        const entry = (table) => {
            if (!byTable.has(table)) byTable.set(table, { columns: [], indexes: [] });
            return byTable.get(table);
        };
        for (const row of columns.rows) {
            const { table_name: table, ...column } = row;
            entry(table).columns.push(column);
        }
        for (const row of indexes.rows) {
            entry(row.tablename).indexes.push([row.indexname, row.indexdef]);
        }
        return byTable;
    }

    test('every table the migrations create on an empty database, in the order a consumer applies them', async () => {
        await freshGround();
        const declared = await shapes();

        await client.query('DROP SCHEMA IF EXISTS public CASCADE');
        await client.query('CREATE SCHEMA public');
        for (const name of migrations().filter((file) => file !== 'constraints.postgres.sql')) {
            await apply(name);
        }
        const created = await shapes();

        assert.ok(created.size > 0, 'no migration created a table, so nothing was compared');
        for (const [table, shape] of created) {
            assert.deepEqual(
                shape,
                declared.get(table),
                `${table} is created by a migration in another shape than the fragments declare`,
            );
        }
    });
});

describe('a migration that would merge rows stops instead', () => {
    // The 1.0 migration drops `projectKey` and puts a unique index where it
    // was. On an installation that only ever used one key that is a rename; on
    // one that used two it is a merge, and which of two colliding rows survives
    // is not a decision a migration takes on its own.
    //
    // Against the database rather than against the file: the file can be read
    // for a `RAISE`, but only a run shows that the condition finds the case and
    // that a single-key installation still goes through.

    const MIGRATION = '1.0-remove-project-key.postgres.sql';

    /**
     * The state a consumer is in *before* 1.0 runs.
     *
     * The ground is the schema as it is today, which is the migration's result
     * — so the column has to be put back, and the unique index it replaced
     * taken off, or there is nothing here for the migration to decide about.
     */
    async function beforeTheMigration() {
        await freshGround();
        await client.query('DROP INDEX IF EXISTS "plans_planKey_key"');
        await client.query('ALTER TABLE "plans" ADD COLUMN "projectKey" TEXT');
    }

    const seedPlan = (key, planKey) =>
        client.query(
            'INSERT INTO "plans" ("id", "projectKey", "planKey", "label", "updatedAt") ' +
                'VALUES ($1, $2, $3, $4, NOW())',
            [`plan-${key}-${planKey}`, key, planKey, planKey],
        );

    // @requirement SC-PRIV-009 — A migration that would destroy data stops and says what it found
    test('two project keys stop it, and the message names them', async () => {
        await beforeTheMigration();
        await seedPlan('alpha', 'STARTER');
        await seedPlan('beta', 'STARTER');

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                const said = String(error.message);
                assert.match(said, /2 different project keys/);
                assert.match(said, /alpha/);
                assert.match(said, /beta/, 'it stopped without saying what it found');
                assert.match(said, /plans:/, 'it did not say which table held them');
                return true;
            },
        );
    });

    // @requirement SC-PRIV-009 — A migration that would destroy data stops and says what it found
    // @requirement SC-PRIV-009 — A migration that would destroy data stops and says what it found
    test('and the installation is exactly as it was afterwards', async () => {
        // Stopping halfway would be the worst of the three outcomes: the column
        // gone and the operator with no way back to the state they were asked
        // to decide about. The whole file is one script in one transaction,
        // which is what makes the refusal a refusal rather than a half-run.
        await beforeTheMigration();
        await seedPlan('alpha', 'STARTER');
        await seedPlan('beta', 'STARTER');

        await apply(MIGRATION).catch(() => {});
        await client.query('ROLLBACK').catch(() => {});

        const { rows } = await client.query(
            'SELECT column_name FROM information_schema.columns ' +
                "WHERE table_name = 'plans' AND column_name = 'projectKey'",
        );
        assert.equal(rows.length, 1, 'the column it was asked about is already gone');
        const { rows: kept } = await client.query('SELECT "projectKey" FROM "plans" ORDER BY 1');
        assert.deepEqual(
            kept.map((row) => row.projectKey),
            ['alpha', 'beta'],
            'rows the operator was asked to decide about were already merged',
        );
    });

    test('one project key goes through', async () => {
        // The counter-check: a guard that refused every installation would pass
        // both cases above and stop every consumer from ever migrating.
        await beforeTheMigration();
        await seedPlan('alpha', 'STARTER');
        await seedPlan('alpha', 'PRO');

        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT column_name FROM information_schema.columns ' +
                "WHERE table_name = 'plans' AND column_name = 'projectKey'",
        );
        assert.equal(rows.length, 0, 'the migration did not run');
    });
});

// @requirement SC-CFG-028 — There is one record per installation
describe('the applied settings hold one row, and the database is what holds them to it', () => {
    // The repository always writes `id = 'installation'`, and a unit test says
    // so; that is the code. The promise is about the other half: a caller that
    // supplies another id is refused by the CHECK, so a migration that lost the
    // constraint — or a `db push` that dropped it — fails here rather than
    // leaving a table with two rows and a reader picking one at random.
    const MIGRATION = '1.0-the-applied-settings-are-recorded.postgres.sql';
    const insert = (id) =>
        client.query(
            'INSERT INTO "applied_settings" ("id", "fingerprint", "settings", "source", "appliedAt") ' +
                "VALUES ($1, 'sha256-x', '{}', '/srv/app/config/saas.yaml', NOW())",
            [id],
        );

    test('a second id is refused by the constraint, on the reference schema', async () => {
        await freshGround();
        await insert('installation');
        await assert.rejects(() => insert('other'), /applied_settings_is_a_singleton/);
    });

    test('and on a database that gained the tables from the migration alone', async () => {
        await freshGround();
        await client.query('DROP TABLE "applied_settings", "settings_changes"');
        await apply(MIGRATION);
        await insert('installation');
        await assert.rejects(() => insert('other'), /applied_settings_is_a_singleton/);
    });
});

// @requirement SC-CFG-033 — The changes are listed in the order the record went through them
describe('a correction in the journal names what it corrects', () => {
    // The journal as it shipped before a correction could say what it
    // corrects, with a charge on it — the installation this migration meets.
    const MIGRATION = '1.0-the-journal-names-what-a-correction-corrects.postgres.sql';
    const CHECK = 'subscriber_ledger_entries_correction_names_its_charge';
    /** The journal as `db push` leaves it from the fragment: the three parts, not the check. */
    async function journalWithoutTheCheck() {
        await freshGround();
        await client.query(`ALTER TABLE "subscriber_ledger_entries" DROP CONSTRAINT "${CHECK}"`);
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Kunde GmbH', NOW())`,
        );
        const notice = await agreementOfAContract();
        await client.query(
            'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                ` "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt"${notice[0]}) ` +
                `VALUES ('c-1', 't-1', 's-1', '{}', NOW(), '{}', NOW()${notice[1]})`,
        );
        await client.query(
            'INSERT INTO "contract_line_items" ("id", "contractId", "kind", "sourceKey", ' +
                ' "titleSnapshot", "priceNet", "priceGross", "billingCycle", "currency", ' +
                ' "taxRate", "taxAmount") ' +
                `VALUES ('l-1', 'c-1', 'plan', 'STANDARD', 'Standard', 49, 58.31, 'monthly', ` +
                "'EUR', 19, 9.31)",
        );
        await insertCharge({ id: 'charge-1', origin: 'renewal', sourceRef: 'sub-1' });
    }
    async function journalBeforeTheColumns() {
        await journalWithoutTheCheck();
        await client.query(
            'ALTER TABLE "subscriber_ledger_entries" ' +
                'DROP COLUMN "correctsChargeId", DROP COLUMN "correctedInvoiceId", ' +
                'DROP COLUMN "correctionReason"',
        );
    }
    const insertCharge = ({ id, origin, sourceRef, amountNet = 49, parts = '', values = '' }) =>
        client.query(
            'INSERT INTO "subscriber_ledger_entries" ("id", "subscriberId", "tenantId", ' +
                ' "subscriptionId", "contractId", "contractLineItemId", "origin", "source", ' +
                ` "sourceRef", "periodStart", "periodEnd", "currency", "amountNet", "bookedAt"${parts}) ` +
                `VALUES ('${id}', 's-1', 't-1', 'sub-1', 'c-1', 'l-1', '${origin}', 'plan', ` +
                `'${sourceRef}', '2026-03-01', '2026-04-01', 'EUR', ${amountNet}, '2026-03-01'${values})`,
        );
    const correctionParts = ', "correctsChargeId", "correctedInvoiceId", "correctionReason"';
    const checkOf = async () =>
        (
            await client.query(
                'SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = $1',
                [CHECK],
            )
        ).rows.map((row) => row.definition);

    test('gives the journal the three parts, and the database holds a correction to them', async () => {
        await journalBeforeTheColumns();
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "correctsChargeId", "correctedInvoiceId", "correctionReason" ' +
                `FROM "subscriber_ledger_entries" WHERE "id" = 'charge-1'`,
        );
        assert.deepEqual(rows, [
            { correctsChargeId: null, correctedInvoiceId: null, correctionReason: null },
        ]);
        await insertCharge({
            id: 'charge-2',
            origin: 'correction',
            sourceRef: 'invoice-1/charge-1',
            amountNet: -0.01,
            parts: correctionParts,
            values: ", 'charge-1', 'invoice-1', 'Not owed.'",
        });
        await assert.rejects(
            insertCharge({ id: 'charge-3', origin: 'correction', sourceRef: 'invoice-1/x' }),
            (error) => error.message.includes(CHECK),
        );
        for (const [what, amountNet, reason] of [
            ['a correction without a reason', -49, 'NULL'],
            ['a correction with a reason of blanks', -49, "'   '"],
            ['a correction of nothing', 0, "'Not owed.'"],
        ]) {
            await assert.rejects(
                insertCharge({
                    id: 'charge-5',
                    origin: 'correction',
                    sourceRef: 'invoice-2/charge-1',
                    amountNet,
                    parts: correctionParts,
                    values: `, 'charge-1', 'invoice-2', ${reason}`,
                }),
                (error) => error.message.includes(CHECK),
                `${what} was let in`,
            );
        }
        // Which way a correction moves is its charge's to say, and the row
        // cannot see the charge: the stores hold the direction.
        await insertCharge({
            id: 'charge-6',
            origin: 'correction',
            sourceRef: 'invoice-3/charge-1',
            amountNet: 1,
            parts: correctionParts,
            values: ", 'charge-1', 'invoice-3', 'Not owed.'",
        });
        await client.query('ROLLBACK').catch(() => {});
        await assert.rejects(
            insertCharge({
                id: 'charge-4',
                origin: 'correction',
                sourceRef: 'invoice-1/nothing',
                amountNet: -49,
                parts: correctionParts,
                values: ", 'no-such-charge', 'invoice-1', 'Not owed.'",
            }),
            /correctsChargeId_fkey/,
        );
    });

    test('adds the check the reference schema holds, clause for clause', async () => {
        await freshGround();
        const shipped = await checkOf();
        assert.equal(shipped.length, 1, 'the reference schema holds no such check');

        await journalBeforeTheColumns();
        await apply(MIGRATION);
        assert.deepEqual(await checkOf(), shipped);
    });

    test('a check of its name that asks for something else is replaced, and a discount’s correction goes in', async () => {
        await freshGround();
        const shipped = await checkOf();
        await journalWithoutTheCheck();
        await client.query(
            `ALTER TABLE "subscriber_ledger_entries" ADD CONSTRAINT "${CHECK}" ` +
                `CHECK ("origin" <> 'correction' OR "amountNet" < 0)`,
        );

        await apply(MIGRATION);

        assert.deepEqual(await checkOf(), shipped);
        await insertCharge({
            id: 'charge-7',
            origin: 'correction',
            sourceRef: 'invoice-4/charge-1',
            amountNet: 2.45,
            parts: correctionParts,
            values: ", 'charge-1', 'invoice-4', 'Not owed.'",
        });
    });

    test('a second run leaves the journal as the first one did', async () => {
        await journalBeforeTheColumns();
        await apply(MIGRATION);
        const first = await fingerprint(client);

        await apply(MIGRATION);
        assert.deepEqual(await fingerprint(client), first);
    });

    test('a correction already there without what it corrects stops it, and says so', async () => {
        await journalBeforeTheColumns();
        await insertCharge({ id: 'charge-9', origin: 'correction', sourceRef: 'by-hand' });

        await assert.rejects(apply(MIGRATION), /does not name the charge it corrects/);
        await client.query('ROLLBACK').catch(() => {});
        const { rows } = await client.query(
            'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() ' +
                "AND table_name = 'subscriber_ledger_entries' AND column_name = 'correctsChargeId'",
        );
        assert.deepEqual(rows, [], 'the refused run left a column behind');
    });

    for (const [what, amountNet, reason] of [
        ['gives a reason of blanks', -49, "'   '"],
        ['moves it by nothing', 0, "'Not owed.'"],
    ]) {
        test(`a correction written after db push that ${what} stops it, and says so`, async () => {
            await journalWithoutTheCheck();
            await insertCharge({
                id: 'charge-9',
                origin: 'correction',
                sourceRef: 'invoice-1/charge-1',
                amountNet,
                parts: correctionParts,
                values: `, 'charge-1', 'invoice-1', ${reason}`,
            });

            await assert.rejects(apply(MIGRATION), /or that moves it by nothing/);
            await client.query('ROLLBACK').catch(() => {});
            const { rows } = await client.query('SELECT 1 FROM pg_constraint WHERE conname = $1', [
                CHECK,
            ]);
            assert.deepEqual(rows, [], 'the refused run added the check');
        });
    }
});

describe('a settings change carries the order it was recorded in', () => {
    // `seq` arrives on a table that may already hold rows, and the list an
    // operator saw was ordered by `noticedAt`, then `id`. The migration numbers
    // those rows in that order, so nothing changes place, continues the
    // numbering after them — and, run again, leaves every number alone: a row
    // recorded between the two runs keeps the number its write gave it, however
    // early the moment it carries.
    const MIGRATION = '1.0-a-settings-change-carries-its-order.postgres.sql';
    const insert = (id, noticedAt) =>
        client.query(
            'INSERT INTO "settings_changes" ("id", "noticedAt", "source", "previous", "current") ' +
                "VALUES ($1, $2, '/srv/app/config/saas.yaml', '{}', '{}')",
            [id, noticedAt],
        );
    const numbered = async () =>
        (await client.query('SELECT "id", "seq" FROM "settings_changes" ORDER BY "seq"')).rows.map(
            (row) => `${row.id}:${row.seq}`,
        );
    /** The table as it shipped before the column, with rows an operator has seen. */
    async function tableBeforeTheColumn() {
        await freshGround();
        await client.query('ALTER TABLE "settings_changes" DROP COLUMN "seq"');
        await insert('b', '2026-09-01T06:30:00.000Z');
        await insert('a', '2026-09-01T06:30:00.000Z');
        await insert('c', '2026-08-01T06:30:00.000Z');
        // An acknowledgement rewrites the row, so the heap no longer holds the
        // rows in the order they were inserted — the case a naive backfill
        // would number wrongly.
        await client.query(
            `UPDATE "settings_changes" SET "acknowledgedAt" = NOW() WHERE "id" = 'c'`,
        );
    }

    test('rows recorded before the column keep the order they were listed in, and the numbering continues', async () => {
        await tableBeforeTheColumn();
        await apply(MIGRATION);
        assert.deepEqual(await numbered(), ['c:1', 'a:2', 'b:3']);

        // Recorded after the migration, dated earlier than everything: the
        // number is the order of the write, and the sequence carried on.
        await insert('d', '2026-07-01T06:30:00.000Z');
        assert.deepEqual(await numbered(), ['c:1', 'a:2', 'b:3', 'd:4']);
    });

    test('a second run leaves every number where the first one put it', async () => {
        await tableBeforeTheColumn();
        await apply(MIGRATION);
        await insert('d', '2026-07-01T06:30:00.000Z');
        const afterFirst = await numbered();

        await apply(MIGRATION);
        assert.deepEqual(await numbered(), afterFirst, 'the second run renumbered rows');
        await insert('e', '2026-06-01T06:30:00.000Z');
        assert.deepEqual(
            (await numbered()).at(-1),
            'e:5',
            'the sequence was reset by the second run',
        );
    });
});

describe('a line item learns the money it was booked with', () => {
    // The 1.0 line-item migration adds three NOT NULL columns to a table that
    // already holds rows, which `db push` cannot do — it fills them from the
    // contract's own price snapshot first.
    //
    // Against the database rather than against the file, for the same reason as
    // above: the second-run suite proves it is a no-op on the reference schema,
    // where the columns already exist. It says nothing about the path that
    // matters, which is the one an upgrading consumer takes.

    const MIGRATION = '1.0-line-items-record-their-money.postgres.sql';

    /** The shape of the table before this migration existed. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'ALTER TABLE "contract_line_items" ' +
                'DROP COLUMN "currency", DROP COLUMN "taxRate", DROP COLUMN "taxAmount"',
        );
    }

    /**
     * `offerId` names the offer a contract was concluded from. It changes
     * nothing about the rate, which is a percentage either way, and the cases
     * that pass one show exactly that.
     */
    const seedContract = async (id, priceSnapshot, offerId = null) => {
        // A contract names its subscriber, which this migration does not look at.
        await client.query(
            'INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ($1, $2, NOW())',
            [`subscriber-${id}`, `Customer ${id}`],
        );
        const notice = await agreementOfAContract();
        await client.query(
            'INSERT INTO "subscription_contracts" ' +
                '("id", "tenantId", "subscriberId", "subscriberSnapshot", "effectiveFrom", ' +
                ` "priceSnapshot", "originalOfferId", "updatedAt"${notice[0]}) ` +
                `VALUES ($1, $2, $3, $4, NOW(), $5, $6, NOW()${notice[1]})`,
            [
                id,
                `tenant-${id}`,
                `subscriber-${id}`,
                JSON.stringify({ legalName: `Customer ${id}` }),
                JSON.stringify(priceSnapshot),
                offerId,
            ],
        );
    };

    const seedLine = (id, contractId, kind, priceNet, priceGross) =>
        client.query(
            'INSERT INTO "contract_line_items" ' +
                '("id", "contractId", "kind", "sourceKey", "titleSnapshot", ' +
                ' "priceNet", "priceGross", "billingCycle") ' +
                'VALUES ($1, $2, $3::"ContractLineItemKind", $4, $5, $6, $7, $8)',
            [id, contractId, kind, 'STANDARD', 'Standard', priceNet, priceGross, 'monthly'],
        );

    // A percentage its totals follow from.
    const swiss = { currency: 'CHF', vatRate: 8.1, totalNet: 100, totalGross: 108.1 };

    async function linesById() {
        const { rows } = await client.query(
            'SELECT "id", "currency", "taxRate", "taxAmount" FROM "contract_line_items" ' +
                'ORDER BY "id"',
        );
        return rows;
    }

    // @requirement SC-PRIC-015 — An amount records the currency it was booked in
    // @requirement SC-PRIC-017 — The tax rate and the tax amount are recorded, not re-derived
    test('the values come from the contract the line belongs to', async () => {
        await beforeTheMigration();
        await seedContract('c-1', swiss);
        await seedLine('l-plan', 'c-1', 'plan', '100.00', '108.10');
        // A discount is the case a fill that assumed positive money would get
        // wrong, and it is the one that would be found by a customer.
        await seedLine('l-discount', 'c-1', 'discount', '-10.00', '-10.81');

        await apply(MIGRATION);

        assert.deepEqual(await linesById(), [
            { id: 'l-discount', currency: 'CHF', taxRate: '8.10', taxAmount: '-0.81' },
            { id: 'l-plan', currency: 'CHF', taxRate: '8.10', taxAmount: '8.10' },
        ]);
    });

    test('and the columns come out of it required, so nothing can be written without them', async () => {
        await beforeTheMigration();
        await seedContract('c-1', swiss);
        await seedLine('l-plan', 'c-1', 'plan', '100.00', '108.10');

        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT column_name, is_nullable FROM information_schema.columns ' +
                "WHERE table_name = 'contract_line_items' " +
                "AND column_name IN ('currency', 'taxRate', 'taxAmount') " +
                'ORDER BY column_name',
        );
        assert.deepEqual(
            rows.map((row) => [row.column_name, row.is_nullable]),
            [
                ['currency', 'NO'],
                ['taxAmount', 'NO'],
                ['taxRate', 'NO'],
            ],
        );
    });

    test('a second run leaves the values the first one wrote', async () => {
        // The second-run suite compares the schema. This compares the rows,
        // which is where a backfill without a condition would show — it would
        // rewrite them from today's snapshot rather than leave them alone.
        await beforeTheMigration();
        await seedContract('c-1', swiss);
        await seedLine('l-plan', 'c-1', 'plan', '100.00', '108.10');

        await apply(MIGRATION);
        const afterFirst = await linesById();
        await client.query(
            `UPDATE "subscription_contracts" SET "priceSnapshot" = $1 WHERE "id" = 'c-1'`,
            [JSON.stringify({ currency: 'EUR', vatRate: 19, totalNet: 100, totalGross: 119 })],
        );

        await apply(MIGRATION);

        assert.deepEqual(await linesById(), afterFirst, 'the second run relabelled history');
    });

    const totals = { totalNet: 100, totalGross: 119 };
    for (const [what, snapshot] of [
        ['no currency at all', { vatRate: 19, ...totals }],
        ['a currency that is not a string', { currency: 7, vatRate: 19, ...totals }],
        ['an empty currency', { currency: '', vatRate: 19, ...totals }],
        ['a rate written as text', { currency: 'EUR', vatRate: '19', ...totals }],
    ]) {
        // @requirement SC-PRIV-009 — A migration that would destroy data stops and says what it found
        test(`a contract with ${what} stops the migration and is named`, async () => {
            await beforeTheMigration();
            await seedContract('c-broken', snapshot);
            await seedLine('l-1', 'c-broken', 'plan', '100.00', '119.00');

            await assert.rejects(
                () => apply(MIGRATION),
                (error) => {
                    const said = String(error.message);
                    assert.match(said, /Cannot record the money facts of 1 contract/);
                    assert.match(said, /c-broken/, 'it stopped without saying which contract');
                    return true;
                },
            );
        });
    }

    test('and the table is exactly as it was afterwards', async () => {
        await beforeTheMigration();
        await seedContract('c-broken', { vatRate: 19, totalNet: 100, totalGross: 119 });
        await seedLine('l-1', 'c-broken', 'plan', '100.00', '119.00');

        await apply(MIGRATION).catch(() => {});
        await client.query('ROLLBACK').catch(() => {});

        const { rows } = await client.query(
            'SELECT column_name FROM information_schema.columns ' +
                "WHERE table_name = 'contract_line_items' AND column_name = 'currency'",
        );
        assert.equal(rows.length, 0, 'the refusal left half a migration behind');
    });

    for (const [what, snapshot, priceGross] of [
        ['above 100', { currency: 'EUR', vatRate: 150, totalNet: 100, totalGross: 250 }, '250.00'],
        ['below zero', { currency: 'EUR', vatRate: -19, totalNet: 100, totalGross: 81 }, '81.00'],
        [
            'written as a fraction',
            { currency: 'EUR', vatRate: 0.19, totalNet: 100, totalGross: 119 },
            '119.00',
        ],
        [
            'written as a fraction on a free plan',
            { currency: 'EUR', vatRate: 0.19, totalNet: 0, totalGross: 0 },
            '0.00',
        ],
        [
            'between 0 and 1 whose totals follow from it',
            { currency: 'EUR', vatRate: 0.5, totalNet: 100, totalGross: 100.5 },
            '100.50',
        ],
        [
            'just below 1',
            { currency: 'EUR', vatRate: 0.995, totalNet: 100, totalGross: 101 },
            '101.00',
        ],
    ]) {
        // Every tax rate is a percentage. Nothing converts one, and a value
        // outside 0 to 100, or between 0 and 1 however its totals look, stops
        // the migration. The rule is checked on the rate as written, so 0.995
        // is a fraction although it rounds to 1.00.
        // @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
        test(`a rate ${what} stops the migration and is named`, async () => {
            await beforeTheMigration();
            await seedContract('c-not-a-percentage', snapshot, 'offer-9');
            await seedLine('l-1', 'c-not-a-percentage', 'plan', '100.00', priceGross);

            await assert.rejects(
                () => apply(MIGRATION),
                (error) => {
                    assert.match(
                        String(error.message),
                        /Cannot record the money facts of 1 contract/,
                    );
                    assert.match(String(error.message), /c-not-a-percentage/);
                    return true;
                },
            );
        });
    }

    for (const [what, snapshot, offerId, net, gross, rate] of [
        [
            'from the catalogue',
            { currency: 'EUR', vatRate: 19, totalNet: 100, totalGross: 119 },
            null,
            '100.00',
            '119.00',
            '19.00',
        ],
        [
            'from an offer',
            { currency: 'EUR', vatRate: 19, totalNet: 100, totalGross: 119 },
            'offer-1',
            '100.00',
            '119.00',
            '19.00',
        ],
        [
            'on a free plan',
            { currency: 'EUR', vatRate: 19, totalNet: 0, totalGross: 0 },
            'offer-2',
            '0.00',
            '0.00',
            '19.00',
        ],
        [
            'of 1',
            { currency: 'EUR', vatRate: 1, totalNet: 100, totalGross: 101 },
            'offer-3',
            '100.00',
            '101.00',
            '1.00',
        ],
        [
            'of 100',
            { currency: 'EUR', vatRate: 100, totalNet: 50, totalGross: 100 },
            null,
            '50.00',
            '100.00',
            '100.00',
        ],
        [
            'whose gross is a cent beside its net at the rate',
            { currency: 'EUR', vatRate: 19, totalNet: 10.01, totalGross: 11.92 },
            'offer-4',
            '10.01',
            '11.92',
            '19.00',
        ],
        [
            'of 0 beside a gross that is not its net',
            { currency: 'EUR', vatRate: 0, totalNet: 100, totalGross: 100.01 },
            'offer-5',
            '100.00',
            '100.01',
            '0.00',
        ],
        [
            'whose snapshot states no totals',
            { currency: 'EUR', vatRate: 19 },
            null,
            '100.00',
            '119.00',
            '19.00',
        ],
        [
            'whose totals are written as text',
            { currency: 'EUR', vatRate: 19, totalNet: '100', totalGross: '119' },
            null,
            '100.00',
            '119.00',
            '19.00',
        ],
    ]) {
        // @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
        test(`a percentage ${what} is recorded as it stands`, async () => {
            await beforeTheMigration();
            await seedContract('c-percentage', snapshot, offerId);
            await seedLine('l-percentage', 'c-percentage', 'plan', net, gross);

            await apply(MIGRATION);

            const [line] = await linesById();
            assert.equal(line.taxRate, rate);
        });
    }

    // @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
    test('a line that already carries a fraction as its own rate stops the migration too', async () => {
        // A schema that had a `taxRate` of its own keeps the value it holds, and
        // that value is held to the same rule as a snapshot's.
        await freshGround();
        await client.query('ALTER TABLE "contract_line_items" DROP COLUMN "taxAmount"');
        await client.query(
            'ALTER TABLE "contract_line_items" ' +
                'ALTER COLUMN "taxRate" DROP NOT NULL, ALTER COLUMN "currency" DROP NOT NULL',
        );
        await seedContract('c-own-fraction', swiss);
        await seedLine('l-1', 'c-own-fraction', 'plan', '100.00', '108.10');
        await client.query(`UPDATE "contract_line_items" SET "taxRate" = 0.19`);

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                assert.match(String(error.message), /c-own-fraction/);
                return true;
            },
        );
    });

    test('a value already in a column is kept, and a row missing only one is still found', async () => {
        // A schema that already had a `currency` of its own: `ADD COLUMN IF NOT
        // EXISTS` leaves it, so the backfill must read it rather than overwrite
        // it — and must still find the row, which keying off `currency` alone
        // would not.
        await freshGround();
        await client.query(
            'ALTER TABLE "contract_line_items" DROP COLUMN "taxRate", DROP COLUMN "taxAmount"',
        );
        await client.query(
            'ALTER TABLE "contract_line_items" ALTER COLUMN "currency" DROP NOT NULL',
        );
        await seedContract('c-1', swiss);
        await seedLine('l-1', 'c-1', 'plan', '100.00', '108.10');
        await client.query(`UPDATE "contract_line_items" SET "currency" = 'SEK'`);

        await apply(MIGRATION);

        assert.deepEqual(await linesById(), [
            { id: 'l-1', currency: 'SEK', taxRate: '8.10', taxAmount: '8.10' },
        ]);
    });

    test('an installation that never took the fragment is left alone', async () => {
        // The fragments are adopted a la carte. Without the guard the first
        // ALTER raises `relation does not exist` and rolls back the whole
        // script — on an app that had nothing to migrate in the first place.
        await freshGround();
        await client.query('DROP TABLE "contract_line_items" CASCADE');

        await apply(MIGRATION);

        const { rows } = await client.query(
            "SELECT to_regclass('contract_line_items') IS NULL AS gone",
        );
        assert.equal(rows[0].gone, true, 'the migration created a table nobody asked for');
    });

    test('a line whose contract is gone is named as itself, not as an empty space', async () => {
        // Unreachable while the shipped foreign key is there, which is why it
        // is worth pinning: the branch exists for a schema that dropped it, and
        // the first version of it aggregated a NULL — so the refusal counted
        // one row and named none.
        await beforeTheMigration();
        await client.query(
            'ALTER TABLE "contract_line_items" ' +
                'DROP CONSTRAINT "contract_line_items_contractId_fkey"',
        );
        await seedLine('l-orphan', 'c-gone', 'plan', '100.00', '119.00');

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                assert.match(String(error.message), /line l-orphan/);
                return true;
            },
        );
    });

    test('the query the guide ships finds exactly what the migration refuses', async () => {
        // The guide tells an operator to run this before the migration, and an
        // empty result to mean "it will go through". Two predicates written in
        // two places drift, and the one in prose drifts silently — so the guide's
        // own block is executed here and compared against what the migration
        // actually does with the same rows.
        await beforeTheMigration();
        await seedContract('c-good', {
            currency: 'EUR',
            vatRate: 19,
            totalNet: 100,
            totalGross: 119,
        });
        await seedLine('l-good', 'c-good', 'plan', '100.00', '119.00');
        await seedContract('c-no-currency', { vatRate: 19, totalNet: 100, totalGross: 119 });
        await seedLine('l-no-currency', 'c-no-currency', 'plan', '100.00', '119.00');
        await seedContract('c-text-rate', {
            currency: 'EUR',
            vatRate: '19',
            totalNet: 100,
            totalGross: 119,
        });
        await seedLine('l-text-rate', 'c-text-rate', 'plan', '100.00', '119.00');
        await seedContract(
            'c-fraction',
            { currency: 'EUR', vatRate: 0.19, totalNet: 100, totalGross: 119 },
            'offer-5',
        );
        await seedLine('l-fraction', 'c-fraction', 'plan', '100.00', '119.00');
        await seedContract(
            'c-free-fraction',
            { currency: 'EUR', vatRate: 0.19, totalNet: 0, totalGross: 0 },
            'offer-7',
        );
        await seedLine('l-free-fraction', 'c-free-fraction', 'plan', '0.00', '0.00');
        await seedContract(
            'c-zero-off',
            { currency: 'EUR', vatRate: 0, totalNet: 100, totalGross: 100.01 },
            'offer-8',
        );
        await seedLine('l-zero-off', 'c-zero-off', 'plan', '100.00', '100.01');
        await seedContract(
            'c-free-percent-offer',
            { currency: 'EUR', vatRate: 19, totalNet: 0, totalGross: 0 },
            'offer-3',
        );
        await seedLine('l-free-percent-offer', 'c-free-percent-offer', 'plan', '0.00', '0.00');
        // A contract with no lines needs no filling, so the query must not
        // report it however broken its snapshot is.
        await seedContract('c-lineless', {});

        const { rows } = await client.query(preflightQueryFromTheGuide());
        const reported = rows.map((row) => row.id).sort();
        assert.deepEqual(reported, [
            'c-fraction',
            'c-free-fraction',
            'c-no-currency',
            'c-text-rate',
        ]);

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                const said = String(error.message);
                // `includes` rather than a pattern built from the value: a
                // regular expression assembled from text is what the repository
                // bans, and a plain substring is what is actually being asked.
                for (const id of reported) {
                    assert.ok(said.includes(id), `the refusal did not name ${id}`);
                }
                for (const fine of ['c-good', 'c-free-percent-offer', 'c-zero-off']) {
                    assert.equal(
                        said.includes(fine),
                        false,
                        `the migration refused ${fine}, which the guide told the operator was fine`,
                    );
                }
                return true;
            },
        );
    });

    test('a contract that records both goes through', async () => {
        // The counter-check: a guard that refused everything would pass every
        // case above and stop every consumer from ever migrating.
        await beforeTheMigration();
        await seedContract('c-ok', { currency: 'EUR', vatRate: 0, totalNet: 100, totalGross: 100 });
        await seedLine('l-1', 'c-ok', 'plan', '100.00', '100.00');

        await apply(MIGRATION);

        assert.deepEqual(await linesById(), [
            { id: 'l-1', currency: 'EUR', taxRate: '0.00', taxAmount: '0.00' },
        ]);
    });
});

describe('every contract names the subscriber it is concluded with', () => {
    // The migration gives every tenant that has a subscription or a contract a
    // subscriber, named from the application's own tenant table, and attaches
    // the contracts with a copy of it. Against the database, because the
    // second-run suite runs it on the reference schema, where there is nothing
    // to attach — which is exactly where it proves nothing.

    const MIGRATION = '1.0-a-contract-names-its-subscriber.postgres.sql';

    /**
     * The platform tables as they stood before subscribers, beside an
     * application's own `tenants` table — with the foreign key an application
     * declares on `subscriptions."tenantId"`, unless asked not to.
     */
    async function beforeTheMigration({ foreignKey = true } = {}) {
        await freshGround();
        // Payment methods, the charge journal, the tax origin, the invoices,
        // the joins and the records of deletions and of reductions came later
        // still, and point at the subscribers.
        await client.query(
            'DROP TABLE "subscriber_shrinks", "subscriber_tenant_deletion_resumptions", ' +
                '"subscriber_tenant_deletion_counts", ' +
                '"subscriber_tenant_deletion_stores", "subscriber_tenant_deletions", ' +
                '"subscriber_joins", "subscriber_reconciliation_cases", ' +
                '"subscriber_credit_entries", ' +
                '"subscriber_refunds", "subscriber_credits", "subscriber_reversals", ' +
                '"subscription_invoice_write_offs", ' +
                '"subscription_invoice_settlements", "subscriber_payments", ' +
                '"subscription_invoice_payment_pages", "subscription_invoice_payment_links", ' +
                '"subscription_invoice_collections", "subscription_invoice_archive", ' +
                '"subscription_invoice_documents", "subscription_invoice_cancellations", ' +
                '"subscription_invoice_lines", "subscription_invoices", ' +
                '"subscription_invoice_numbers", ' +
                '"subscriber_ledger_entries", "subscriber_payment_method_setups", ' +
                '"subscriber_payment_methods", "subscriber_tax_origin_changes", ' +
                '"subscriber_vat_id_checks", "subscriber_corrections", "subscriber_tenants"',
        );
        await client.query(
            'ALTER TABLE "subscription_contracts" DROP COLUMN "subscriberId", ' +
                'DROP COLUMN "subscriberSnapshot", DROP COLUMN "issuerSnapshot", ' +
                'DROP COLUMN "partiesMigrated", DROP COLUMN "taxTreatment"',
        );
        await client.query('DROP TABLE "subscribers"');
        await client.query('CREATE TABLE "tenants" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL)');
        if (foreignKey) {
            await client.query(
                'ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenantId_fkey" ' +
                    'FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE',
            );
        }
        await client.query(
            `INSERT INTO "plans" ("id", "planKey", "label", "updatedAt") ` +
                `VALUES ('plan-1', 'STANDARD', 'Standard', NOW())`,
        );
        await client.query(
            'INSERT INTO "plan_versions" ("id", "planId", "version", "features", "quotas", ' +
                ' "monthlyNet", "yearlyNet", "changeNote", "updatedAt") ' +
                `VALUES ('pv-1', 'plan-1', 1, '[]', '{}', 49, 490, 'first', NOW())`,
        );
    }

    const seedTenant = (id, name) =>
        client.query('INSERT INTO "tenants" ("id", "name") VALUES ($1, $2)', [id, name]);
    const seedSubscription = (tenantId, createdAt) =>
        client.query(
            'INSERT INTO "subscriptions" ("id", "tenantId", "plan", "planVersionId", ' +
                ' "createdAt", "updatedAt") ' +
                `VALUES ($1, $2, 'STANDARD', 'pv-1', $3, NOW())`,
            [`sub-${tenantId}`, tenantId, createdAt],
        );
    const seedContract = async (id, tenantId, createdAt) => {
        const notice = await agreementOfAContract();
        return client.query(
            'INSERT INTO "subscription_contracts" ("id", "tenantId", "effectiveFrom", ' +
                ` "priceSnapshot", "createdAt", "updatedAt"${notice[0]}) ` +
                `VALUES ($1, $2, $3, '{}', $3, NOW()${notice[1]})`,
            [id, tenantId, createdAt],
        );
    };

    /** Three customers who came in a known order, and one who never bought anything. */
    async function threeCustomers() {
        await seedTenant('t-early', 'Early Motors GmbH');
        await seedTenant('t-member', 'TSV Example e.V.');
        await seedTenant('t-late', 'Late Software AG');
        await seedTenant('t-idle', 'Just Looking UG');
        await seedSubscription('t-early', '2026-01-10T09:00:00.000Z');
        await seedContract('c-early', 't-early', '2026-01-10T09:00:00.000Z');
        // A subscription and no contract yet: still a customer.
        await seedSubscription('t-member', '2026-02-01T09:00:00.000Z');
        // A contract created before its tenant's subscription row was.
        await seedContract('c-late', 't-late', '2026-03-01T09:00:00.000Z');
        await seedSubscription('t-late', '2026-03-05T09:00:00.000Z');
    }

    async function subscribers() {
        const { rows } = await client.query(
            'SELECT l."tenantId", s."customerNumberPrefix" || s."customerSequence" AS number, ' +
                ' s."legalName", s."migrated", l."unlinkedAt" ' +
                'FROM "subscribers" s JOIN "subscriber_tenants" l ON l."subscriberId" = s."id" ' +
                'ORDER BY s."customerSequence"',
        );
        return rows.map((row) => [row.tenantId, row.number, row.legalName, row.migrated]);
    }

    async function contracts() {
        const { rows } = await client.query(
            'SELECT c."id", l."tenantId" AS "linkedTenant", c."subscriberSnapshot", ' +
                ' c."issuerSnapshot", c."partiesMigrated" ' +
                'FROM "subscription_contracts" c ' +
                'JOIN "subscriber_tenants" l ON l."subscriberId" = c."subscriberId" ' +
                'ORDER BY c."id"',
        );
        return rows;
    }

    // @requirement SC-SUB-016 — A subscription always has its subscriber, whichever path created the tenant
    test('every tenant with a subscription or a contract gets one subscriber, named from its own table, in the order it came', async () => {
        await beforeTheMigration();
        await threeCustomers();

        await apply(MIGRATION);

        assert.deepEqual(await subscribers(), [
            ['t-early', '10001', 'Early Motors GmbH', true],
            ['t-member', '10002', 'TSV Example e.V.', true],
            ['t-late', '10003', 'Late Software AG', true],
        ]);
    });

    // @requirement SC-AUD-020 — A contract is concluded with both parties, and carries them as they were that day
    test("each contract names its tenant's subscriber, with a copy that says the migration made it", async () => {
        await beforeTheMigration();
        await threeCustomers();

        await apply(MIGRATION);

        assert.deepEqual(await contracts(), [
            {
                id: 'c-early',
                linkedTenant: 't-early',
                subscriberSnapshot: {
                    customerNumber: '10001',
                    legalName: 'Early Motors GmbH',
                    vatId: null,
                    taxNumber: null,
                    addressLine1: null,
                    addressLine2: null,
                    postalCode: null,
                    city: null,
                    country: null,
                },
                // The configuration is not readable from here, and a guess at
                // the issuer would be a party nobody named.
                issuerSnapshot: null,
                partiesMigrated: true,
            },
            {
                id: 'c-late',
                linkedTenant: 't-late',
                subscriberSnapshot: {
                    customerNumber: '10003',
                    legalName: 'Late Software AG',
                    vatId: null,
                    taxNumber: null,
                    addressLine1: null,
                    addressLine2: null,
                    postalCode: null,
                    city: null,
                    country: null,
                },
                issuerSnapshot: null,
                partiesMigrated: true,
            },
        ]);
        const { rows } = await client.query(
            'SELECT column_name, is_nullable FROM information_schema.columns ' +
                "WHERE table_name = 'subscription_contracts' " +
                "AND column_name IN ('subscriberId', 'subscriberSnapshot') ORDER BY column_name",
        );
        assert.deepEqual(
            rows.map((row) => [row.column_name, row.is_nullable]),
            [
                ['subscriberId', 'NO'],
                ['subscriberSnapshot', 'NO'],
            ],
        );
    });

    test('a prefix set for the session numbers the migrated subscribers the way new ones are numbered', async () => {
        await beforeTheMigration();
        await threeCustomers();

        await client.query(`SET saasicat.customer_number_prefix = 'K-'`);
        try {
            await apply(MIGRATION);
        } finally {
            await client.query('RESET saasicat.customer_number_prefix');
        }

        assert.deepEqual(
            (await subscribers()).map(([, number]) => number),
            ['K-10001', 'K-10002', 'K-10003'],
        );
        const copies = (await contracts()).map((row) => row.subscriberSnapshot.customerNumber);
        assert.deepEqual(copies, ['K-10001', 'K-10003']);
    });

    test('a prefix the configuration would refuse creates no subscriber', async () => {
        await beforeTheMigration();
        await threeCustomers();

        await client.query(`SET saasicat.customer_number_prefix = 'K 1'`);
        try {
            await assert.rejects(
                () => apply(MIGRATION),
                (error) => {
                    assert.ok(String(error.message).includes("'K 1'"), error.message);
                    return true;
                },
            );
        } finally {
            await client.query('ROLLBACK').catch(() => {});
            await client.query('RESET saasicat.customer_number_prefix');
        }

        const { rows } = await client.query('SELECT count(*)::int AS n FROM "subscribers"');
        assert.equal(rows[0].n, 0);
    });

    test('a second run leaves everything as the first one left it, a tenant added in between included', async () => {
        // Once the link is required the migration is done. A tenant an
        // application creates after that without a subscriber is the
        // application's to give one: a migration that went on naming them from
        // the tenant table on every container start would cover the gap with
        // copies marked as migrated instead of letting it show.
        await beforeTheMigration();
        await threeCustomers();
        await apply(MIGRATION);
        const subscribersAfterFirst = await subscribers();
        const copiesAfterFirst = await contracts();
        // A correction after the first run: the copies on the contracts stay as
        // the migration made them.
        await client.query(
            `UPDATE "subscribers" SET "legalName" = 'Early Motors Holding GmbH' ` +
                `WHERE "legalName" = 'Early Motors GmbH'`,
        );
        await seedTenant('t-next', 'Next Customer GmbH');
        await seedSubscription('t-next', '2026-04-01T09:00:00.000Z');

        await apply(MIGRATION);

        assert.deepEqual(
            await subscribers(),
            subscribersAfterFirst.map((row) =>
                row[0] === 't-early' ? [row[0], row[1], 'Early Motors Holding GmbH', row[3]] : row,
            ),
            'the second run created or renamed a subscriber',
        );
        assert.deepEqual(await contracts(), copiesAfterFirst, 'the second run rewrote a copy');
    });

    test('without a foreign key naming the tenant table it stops, names the tenants, and leaves the tables in place', async () => {
        await beforeTheMigration({ foreignKey: false });
        await threeCustomers();

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                const said = String(error.message);
                assert.ok(said.includes('Cannot create the subscribers of 3 tenant(s)'), said);
                for (const tenant of ['t-early', 't-late', 't-member']) {
                    assert.ok(said.includes(tenant), `it did not name ${tenant}`);
                }
                assert.ok(said.includes('no foreign key'), said);
                return true;
            },
        );
        await client.query('ROLLBACK').catch(() => {});

        const { rows } = await client.query(
            'SELECT (SELECT count(*)::int FROM "subscribers") AS subscribers, ' +
                ' (SELECT is_nullable FROM information_schema.columns ' +
                "   WHERE table_name = 'subscription_contracts' AND column_name = 'subscriberId') " +
                ' AS nullable',
        );
        assert.deepEqual(rows[0], { subscribers: 0, nullable: 'YES' });
    });

    test('a tenant table without a name column stops it, naming the table', async () => {
        await beforeTheMigration({ foreignKey: false });
        await client.query('CREATE TABLE "accounts" ("id" TEXT PRIMARY KEY)');
        await client.query(
            'ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenantId_fkey" ' +
                'FOREIGN KEY ("tenantId") REFERENCES "accounts"("id")',
        );
        await client.query(`INSERT INTO "accounts" ("id") VALUES ('t-early')`);
        await seedSubscription('t-early', '2026-01-10T09:00:00.000Z');

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                const said = String(error.message);
                assert.ok(said.includes('accounts has no "name" column'), said);
                return true;
            },
        );
    });

    test('a tenant with no row or an empty name stops it, and both are named', async () => {
        await beforeTheMigration();
        await threeCustomers();
        await seedTenant('t-blank', '   ');
        await seedSubscription('t-blank', '2026-05-01T09:00:00.000Z');
        // The foreign key sits on the subscriptions, so a contract can outlive
        // its tenant's row.
        await seedContract('c-orphan', 't-gone', '2026-05-02T09:00:00.000Z');

        await assert.rejects(
            () => apply(MIGRATION),
            (error) => {
                const said = String(error.message);
                assert.ok(said.includes('of 2 tenant(s) (t-blank, t-gone)'), said);
                assert.equal(said.includes('t-early'), false, 'it named a tenant it could name');
                return true;
            },
        );
    });

    test('a role row-level security hides contracts from stops it, naming the table and the role', async () => {
        // A consumer that forces row-level security onto its contracts and runs
        // the file as the table owner sees none of them without a tenant set.
        await beforeTheMigration();
        await threeCustomers();
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscription_contracts');
            await become();

            await assert.rejects(() => apply(MIGRATION), refusedFor('subscription_contracts'));
            await client.query('ROLLBACK').catch(() => {});
            const { rows } = await client.query('SELECT count(*)::int AS n FROM "subscribers"');
            assert.equal(rows[0].n, 0);

            // The counter-check: the owner of a table whose security is not
            // forced sees every row, and the migration goes through.
            await leave();
            await client.query('ALTER TABLE "subscription_contracts" NO FORCE ROW LEVEL SECURITY');
            await become();
            await apply(MIGRATION);
            assert.equal((await subscribers()).length, 3);
        });
    });

    test('and so does row-level security on the tenant table the legal names come from', async () => {
        // Hidden tenant rows would otherwise be reported as tenants without a
        // name, of rows that are there.
        await beforeTheMigration();
        await threeCustomers();
        await asOwningRole(async ({ become }) => {
            await forceRowLevelSecurity('tenants');
            await become();

            await assert.rejects(() => apply(MIGRATION), refusedFor('tenants'));
        });
    });

    test('once it has run through, a run as a role under row-level security does nothing', async () => {
        // The upgrade is run once as a role that bypasses row-level security,
        // and an entrypoint applies the file again on the next start as the
        // application's own role.
        await beforeTheMigration();
        await threeCustomers();
        await apply(MIGRATION);
        const afterFirst = await subscribers();
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscription_contracts');
            await become();

            await apply(MIGRATION);

            await leave();
            assert.deepEqual(await subscribers(), afterFirst);
        });
    });

    test('the statement the guide shows creates the subscribers it could not, and it then goes through', async () => {
        await beforeTheMigration({ foreignKey: false });
        await threeCustomers();
        await apply(MIGRATION).catch(() => {});
        await client.query('ROLLBACK').catch(() => {});

        await client.query(subscriberStatementFromTheGuide());
        await apply(MIGRATION);

        const numbered = await subscribers();
        assert.deepEqual(
            numbered.map(([tenant, , name, migrated]) => [tenant, name, migrated]),
            [
                ['t-early', 'Early Motors GmbH', true],
                ['t-late', 'Late Software AG', true],
                ['t-member', 'TSV Example e.V.', true],
            ],
        );
        assert.deepEqual(
            (await contracts()).map((row) => [row.id, row.linkedTenant, row.partiesMigrated]),
            [
                ['c-early', 't-early', true],
                ['c-late', 't-late', true],
            ],
        );
    });
});

describe('a payment method is the gateway reference, kept for the subscriber', () => {
    // The migration adds the subscriber's payment methods, makes a gateway
    // event unique per account, and gives a sign-up its billing details. The
    // second-run suite runs it on the reference schema, where every object is
    // already there; these start from the schema as it stood before.

    const MIGRATION = '1.0-a-payment-method-is-a-gateway-reference.postgres.sql';

    /** The reference schema with this migration's objects taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'DROP TABLE "subscriber_payment_method_setups", "subscriber_payment_methods"',
        );
        await client.query('DROP INDEX "PaymentEventLog_gatewayAccount_eventId_key"');
        await client.query('ALTER TABLE "PaymentEventLog" DROP COLUMN "gatewayAccount"');
        await client.query(
            'CREATE UNIQUE INDEX "PaymentEventLog_eventId_key" ON "PaymentEventLog"("eventId")',
        );
        await client.query(
            'ALTER TABLE "PendingRegistration" DROP COLUMN "addressLine1", ' +
                'DROP COLUMN "addressLine2", DROP COLUMN "postalCode", DROP COLUMN "city", ' +
                'DROP COLUMN "country", DROP COLUMN "vatId", DROP COLUMN "taxNumber", ' +
                'DROP COLUMN "checkoutGatewayAccount", DROP COLUMN "gatewayCustomerRef"',
        );
    }

    const seedEvent = (id, eventId, provider) =>
        client.query(
            'INSERT INTO "PaymentEventLog" ("id", "eventId", "provider", "status") ' +
                `VALUES ($1, $2, $3, 'SUCCEEDED')`,
            [id, eventId, provider],
        );

    async function events() {
        const { rows } = await client.query(
            'SELECT "eventId", "provider", "gatewayAccount" FROM "PaymentEventLog" ORDER BY "id"',
        );
        return rows;
    }

    async function referenceFingerprint() {
        await freshGround();
        return fingerprint(client);
    }

    test('a database from before ends up with the schema the fragments declare', async () => {
        const reference = await referenceFingerprint();
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
        const { rows } = await client.query(
            `SELECT conname FROM pg_constraint WHERE conname IN ` +
                `('subscriber_payment_methods_subscriberId_fkey', ` +
                `'subscriber_payment_method_setups_subscriberId_fkey') ORDER BY conname`,
        );
        assert.deepEqual(
            rows.map((row) => row.conname),
            [
                'subscriber_payment_method_setups_subscriberId_fkey',
                'subscriber_payment_methods_subscriberId_fkey',
            ],
            'the payment methods or their setups do not point at their subscriber',
        );
    });

    test('an event recorded before carries its provider as its account, and stays unique', async () => {
        await beforeTheMigration();
        await seedEvent('e1', 'evt_1', 'dev-stub');
        await seedEvent('e2', 'evt_2', 'stripe');

        await apply(MIGRATION);

        assert.deepEqual(await events(), [
            { eventId: 'evt_1', provider: 'dev-stub', gatewayAccount: 'dev-stub' },
            { eventId: 'evt_2', provider: 'stripe', gatewayAccount: 'stripe' },
        ]);
        // The same identifier from another account is another event now.
        await client.query(
            'INSERT INTO "PaymentEventLog" ("id", "gatewayAccount", "eventId", "provider", "status") ' +
                `VALUES ('e3', 'stripe-main', 'evt_1', 'stripe', 'payment-method-confirmed')`,
        );
        await assert.rejects(
            client.query(
                'INSERT INTO "PaymentEventLog" ("id", "gatewayAccount", "eventId", "provider", "status") ' +
                    `VALUES ('e4', 'stripe-main', 'evt_1', 'stripe', 'payment-method-confirmed')`,
            ),
            /duplicate key value/,
        );
    });

    test('a second run leaves the accounts the first one gave, an event recorded in between included', async () => {
        await beforeTheMigration();
        await seedEvent('e1', 'evt_1', 'dev-stub');
        await apply(MIGRATION);
        const schemaAfterFirst = await fingerprint(client);
        await client.query(
            'INSERT INTO "PaymentEventLog" ("id", "gatewayAccount", "eventId", "provider", "status") ' +
                `VALUES ('e2', 'stripe-main', 'evt_2', 'stripe', 'payment-method-confirmed')`,
        );

        await apply(MIGRATION);

        assert.equal(await fingerprint(client), schemaAfterFirst);
        assert.deepEqual(await events(), [
            { eventId: 'evt_1', provider: 'dev-stub', gatewayAccount: 'dev-stub' },
            { eventId: 'evt_2', provider: 'stripe', gatewayAccount: 'stripe-main' },
        ]);
    });

    test('two confirmations of one session are refused by name rather than by a unique violation', async () => {
        await beforeTheMigration();
        // Only a database run against an unreleased build of this change can
        // hold these: the wording and the index ship in the same file.
        for (const id of ['e1', 'e2']) {
            await client.query(
                'INSERT INTO "PaymentEventLog" ' +
                    '("id", "eventId", "provider", "sessionId", "status") ' +
                    `VALUES ($1, $1, 'stripe', 'cs_twice', 'payment-method-confirmed')`,
                [id],
            );
        }

        await assert.rejects(apply(MIGRATION), (error) => {
            assert.match(error.message, /holds 2 confirmations of session cs_twice/);
            assert.match(error.message, /apply this file again/);
            return true;
        });
        await client.query('ROLLBACK').catch(() => {});

        // The whole file rolled back, so the repair is applying it again.
        await client.query(`DELETE FROM "PaymentEventLog" WHERE "id" = 'e2'`);
        await apply(MIGRATION);
        await apply(MIGRATION);
        assert.deepEqual(await events(), [
            { eventId: 'e1', provider: 'stripe', gatewayAccount: 'stripe' },
        ]);
    });

    test('an installation without self-registration gets the payment methods and nothing else', async () => {
        await beforeTheMigration();
        await client.query('DROP TABLE "PendingRegistration", "PaymentEventLog"');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_payment_methods') AS methods, ` +
                `to_regclass('"PaymentEventLog"') AS events, ` +
                `to_regclass('"PendingRegistration"') AS pending`,
        );
        assert.deepEqual(rows[0], {
            methods: 'subscriber_payment_methods',
            events: null,
            pending: null,
        });
    });

    test('an installation without subscribers is left without the payment methods, and runs through', async () => {
        await beforeTheMigration();
        await client.query('DROP TABLE "subscribers" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_payment_methods') AS methods`,
        );
        assert.equal(rows[0].methods, null);
    });

    test('the old masked payment methods an application wrote are left where they are', async () => {
        await beforeTheMigration();
        await client.query(
            `CREATE TYPE "SubscriptionPaymentType" AS ENUM ('CARD', 'SEPA', 'PAYPAL', 'KLARNA', 'INVOICE')`,
        );
        await client.query(
            'CREATE TABLE "subscription_payment_methods" ("id" TEXT PRIMARY KEY, ' +
                '"type" "SubscriptionPaymentType" NOT NULL, "cardLast4" TEXT)',
        );
        await client.query(
            `INSERT INTO "subscription_payment_methods" VALUES ('old', 'CARD', '4242')`,
        );

        await apply(MIGRATION);

        const { rows } = await client.query('SELECT * FROM "subscription_payment_methods"');
        assert.deepEqual(rows, [{ id: 'old', type: 'CARD', cardLast4: '4242' }]);
    });
});

describe('customer numbers count from 10001', () => {
    // A number with fewer digits reads as a count of customers, and a sequence
    // that starts over at 1 after a restart of its identity — which a test
    // harness truncating its tables does — hands out numbers that were issued
    // once already. The constraints set both where the count starts and where
    // it starts over.
    const insert = (id) =>
        client.query(
            'INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ($1, $1, NOW())',
            [id],
        );
    const numbers = async () =>
        (await client.query('SELECT "customerSequence" FROM "subscribers" ORDER BY 1')).rows.map(
            (row) => row.customerSequence,
        );

    test('on the reference schema, and again after the identity is restarted', async () => {
        await freshGround();
        await insert('first');
        await insert('second');
        assert.deepEqual(await numbers(), [10001, 10002]);

        await client.query('TRUNCATE TABLE "subscribers" RESTART IDENTITY CASCADE');
        await insert('after-restart');
        assert.deepEqual(await numbers(), [10001]);
    });

    test('and the constraints applied again move a sequence that has handed numbers out nowhere', async () => {
        await freshGround();
        await insert('first');
        await apply('constraints.postgres.sql');
        await insert('second');
        assert.deepEqual(await numbers(), [10001, 10002], 'the second run reset the count');
    });
});

/**
 * The statement out of the upgrade guide that creates subscribers by hand, as an
 * operator would copy it — cut the same way as the pre-flight query below.
 */
function subscriberStatementFromTheGuide() {
    const guide = readFileSync(
        join(SQL_DIR, '..', '..', '..', 'docs', 'guides', 'upgrade-to-1.0.md'),
        'utf8',
    );
    const heading = guide.indexOf('### A contract names the subscriber it is concluded with');
    assert.notEqual(heading, -1, 'the section this migration is documented in has been renamed');
    const marker = guide.indexOf('**When the migration cannot name a tenant.**', heading);
    assert.notEqual(marker, -1, 'the guide no longer shows how to create subscribers by hand');
    const opens = guide.indexOf('```sql', marker);
    const body = opens + '```sql'.length;
    const closes = guide.indexOf('```', body);
    assert.ok(opens !== -1 && closes !== -1, 'the statement block is not closed');
    return guide.slice(body, closes).trim();
}

/**
 * The pre-flight query out of the upgrade guide, as an operator would copy it.
 *
 * Cut with `indexOf` rather than matched with a pattern: the guide is prose
 * with many fenced blocks, and a pattern loose enough to find one of them is
 * loose enough to find the wrong one.
 */
function preflightQueryFromTheGuide() {
    const guide = readFileSync(
        join(SQL_DIR, '..', '..', '..', 'docs', 'guides', 'upgrade-to-1.0.md'),
        'utf8',
    );
    const heading = guide.indexOf('### A contract line records the currency and the tax');
    assert.notEqual(heading, -1, 'the section this migration is documented in has been renamed');
    const marker = guide.indexOf('**List what it would refuse, before you run it.**', heading);
    assert.notEqual(marker, -1, 'the guide no longer offers a query to run first');
    const opens = guide.indexOf('```sql', marker);
    const body = opens + '```sql'.length;
    const closes = guide.indexOf('```', body);
    assert.ok(opens !== -1 && closes !== -1, 'the query block is not closed');
    return guide.slice(body, closes).trim();
}

// @requirement SC-CHG-022 — A scheduled change to another plan binds the version it was quoted at
describe('a scheduled change learns the version it was quoted at', () => {
    // A change scheduled before the column was never told which version it was
    // shown. The one live when the file runs stands for it, because that is
    // the version the change would have bound had it come due that day. A
    // change that keeps its plan, or moves to one with no live version, is
    // left empty. And the backfill belongs to the run that adds the column: a
    // second run must not pin a version published in between.
    const MIGRATION = '1.0-a-scheduled-change-keeps-its-quoted-version.postgres.sql';
    const version = (
        id,
        planId,
        number,
        published,
        superseded = null,
        endsAt = null,
        validFrom = null,
        validUntil = null,
    ) =>
        client.query(
            'INSERT INTO "plan_versions" ("id", "planId", "version", "features", "quotas", ' +
                '"monthlyNet", "yearlyNet", "changeNote", "publishedAt", "supersededAt", "endsAt", "validFrom", "validUntil", "updatedAt") ' +
                "VALUES ($1, $2, $3, '[]', '{}', 10, 100, 'note', $4, $5, $6, $7, $8, NOW())",
            [id, planId, number, published, superseded, endsAt, validFrom, validUntil],
        );
    const subscription = (tenantId, pendingPlan) =>
        client.query(
            'INSERT INTO "subscriptions" ("id", "tenantId", "plan", "planVersionId", "pendingPlan", "updatedAt") ' +
                "VALUES ($1, $1, 'STARTER', 'starter-1', $2, NOW())",
            [tenantId, pendingPlan],
        );
    const quoted = async () =>
        Object.fromEntries(
            (
                await client.query(
                    'SELECT "tenantId", "pendingChangeVersionId" FROM "subscriptions" ORDER BY "tenantId"',
                )
            ).rows.map((row) => [row.tenantId, row.pendingChangeVersionId]),
        );

    async function beforeTheColumn() {
        await freshGround();
        await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
        await version('starter-1', 'STARTER', 1, '2026-01-01');
        await version('pro-1', 'PRO', 1, '2026-01-01', '2026-03-01');
        await version('pro-2', 'PRO', 2, '2026-03-01');
        await version('pro-3', 'PRO', 3, null);
        await version('ended-1', 'ENDED', 1, '2026-01-01', null, '2026-02-01');
        await subscription('to-another-plan', 'PRO');
        await subscription('to-a-plan-whose-version-ended', 'ENDED');
        // Published ahead of its date: the version in effect today is the
        // superseded one, which the backfill does not take either.
        await version('ahead-1', 'AHEAD', 1, '2026-01-01', '2026-09-01');
        await version('ahead-2', 'AHEAD', 2, '2026-09-01', null, null, '2099-01-01');
        await subscription('to-a-plan-whose-next-version-is-not-in-effect-yet', 'AHEAD');
        await subscription('on-its-plan', 'STARTER');
        await subscription('to-a-plan-not-on-sale', 'UNRELEASED');
        await subscription('with-nothing-scheduled', null);
    }

    test('a change to another plan is given the version live now; the rest are left empty', async () => {
        await beforeTheColumn();
        await apply(MIGRATION);

        assert.deepEqual(await quoted(), {
            'on-its-plan': null,
            'to-a-plan-not-on-sale': null,
            'to-a-plan-whose-next-version-is-not-in-effect-yet': null,
            'to-a-plan-whose-version-ended': null,
            'to-another-plan': 'pro-2',
            'with-nothing-scheduled': null,
        });
    });

    test("a plan stored by its row id is found through its key, as the Prisma adapter's normalized-plan-id binding stores it", async () => {
        await freshGround();
        await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
        await client.query(
            'INSERT INTO "plans" ("id", "planKey", "label", "updatedAt") VALUES ' +
                "('plan-row-starter', 'STARTER', 'Starter', NOW()), ('plan-row-pro', 'PRO', 'Pro', NOW())",
        );
        await version('starter-1', 'plan-row-starter', 1, '2026-01-01');
        await version('pro-1', 'plan-row-pro', 1, '2026-01-01', '2026-03-01');
        await version('pro-2', 'plan-row-pro', 2, '2026-03-01');
        await subscription('to-another-plan', 'PRO');
        await subscription('on-its-plan', 'STARTER');

        await apply(MIGRATION);

        assert.deepEqual(await quoted(), { 'on-its-plan': null, 'to-another-plan': 'pro-2' });
    });

    test('a schema with no plans table is matched by key alone', async () => {
        await freshGround();
        await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
        await client.query('DROP TABLE "plans" CASCADE');
        await version('starter-1', 'STARTER', 1, '2026-01-01');
        await version('pro-2', 'PRO', 2, '2026-03-01');
        await subscription('to-another-plan', 'PRO');

        await apply(MIGRATION);

        assert.deepEqual(await quoted(), { 'to-another-plan': 'pro-2' });
    });

    /**
     * A moment as Prisma stores it in a `TIMESTAMP(3)` column: UTC, written
     * without an offset, `hours` from the start of today's UTC day.
     */
    const utc = (hours) => {
        const now = new Date();
        const at =
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + hours * 3_600_000;
        return new Date(at).toISOString().replace('T', ' ').replace('Z', '');
    };
    const hoursFromNow = (hours) =>
        new Date(Date.now() + hours * 3_600_000).toISOString().replace('T', ' ').replace('Z', '');

    test('the version stood for is the one on sale by its dates, as the platform reads them', async () => {
        await freshGround();
        await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
        await version('starter-1', 'STARTER', 1, '2026-01-01');
        // Its last day was yesterday: no longer sold.
        await version(
            'last-day-passed-1',
            'LAST_DAY_PASSED',
            1,
            '2026-01-01',
            null,
            null,
            null,
            utc(-24),
        );
        await subscription('to-a-plan-whose-last-day-passed', 'LAST_DAY_PASSED');
        // Its last day is today: still sold, to the end of it.
        await version(
            'last-day-today-1',
            'LAST_DAY_TODAY',
            1,
            '2026-01-01',
            null,
            null,
            null,
            utc(0),
        );
        await subscription('to-a-plan-whose-last-day-is-today', 'LAST_DAY_TODAY');
        // Superseded, but given a last day that has not come: sold until then,
        // while its successor has not begun.
        await version(
            'still-on-sale-1',
            'STILL_ON_SALE',
            1,
            '2026-01-01',
            '2026-09-01',
            null,
            null,
            utc(24),
        );
        await version('still-on-sale-2', 'STILL_ON_SALE', 2, '2026-09-01', null, null, utc(48));
        await subscription('to-a-plan-superseded-but-still-on-sale', 'STILL_ON_SALE');
        // Of two on sale, the one begun later, whatever its number.
        await version('later-start-5', 'LATER_START', 5, '2026-01-01', null, null, '2026-01-01');
        await version('later-start-4', 'LATER_START', 4, '2026-01-01', null, null, '2026-06-01');
        await subscription('to-a-plan-whose-later-start-has-the-lower-number', 'LATER_START');
        // A version with no start of its own comes after one that has a start.
        await version('no-start-2', 'NO_START', 2, '2026-01-01');
        await version('no-start-1', 'NO_START', 1, '2026-01-01', null, null, '2026-01-01');
        await subscription('to-a-plan-whose-newest-has-no-start', 'NO_START');

        await apply(MIGRATION);

        assert.deepEqual(await quoted(), {
            'to-a-plan-superseded-but-still-on-sale': 'still-on-sale-1',
            'to-a-plan-whose-last-day-is-today': 'last-day-today-1',
            'to-a-plan-whose-last-day-passed': null,
            'to-a-plan-whose-later-start-has-the-lower-number': 'later-start-4',
            'to-a-plan-whose-newest-has-no-start': 'no-start-1',
        });
    });

    // A session ahead of UTC would read a start still to come as begun, one
    // behind it an end already past as still to come — each where the column
    // is read as the session's local time instead of the UTC it holds.
    for (const [zone, what, plan, row, expectedOnSale] of [
        [
            'Pacific/Kiritimati',
            'a version that begins in three hours',
            'BEGINS_LATER',
            () =>
                version(
                    'begins-later-1',
                    'BEGINS_LATER',
                    1,
                    '2026-01-01',
                    null,
                    null,
                    hoursFromNow(3),
                ),
            null,
        ],
        [
            'Pacific/Pago_Pago',
            'a version that ended an hour ago',
            'ENDED_AN_HOUR_AGO',
            () => version('ended-1', 'ENDED_AN_HOUR_AGO', 1, '2026-01-01', null, hoursFromNow(-1)),
            null,
        ],
    ]) {
        test(`a session in ${zone} reads ${what} as the UTC it is stored in`, async () => {
            await freshGround();
            await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
            await version('starter-1', 'STARTER', 1, '2026-01-01');
            await row();
            await subscription('to-the-plan', plan);

            await client.query(`SET TIME ZONE '${zone}'`);
            try {
                await apply(MIGRATION);
            } finally {
                await client.query('RESET TIME ZONE');
            }

            assert.deepEqual(await quoted(), { 'to-the-plan': expectedOnSale });
        });
    }

    test('a schema from before the version dates chooses as the platform does without them', async () => {
        await freshGround();
        await client.query('ALTER TABLE "subscriptions" DROP COLUMN "pendingChangeVersionId"');
        await client.query(
            'ALTER TABLE "plan_versions" DROP COLUMN "validUntil", DROP COLUMN "validFrom", DROP COLUMN "endsAt"',
        );
        const undated = (id, planId, number, superseded = null) =>
            client.query(
                'INSERT INTO "plan_versions" ("id", "planId", "version", "features", "quotas", ' +
                    '"monthlyNet", "yearlyNet", "changeNote", "publishedAt", "supersededAt", "updatedAt") ' +
                    "VALUES ($1, $2, $3, '[]', '{}', 10, 100, 'note', '2026-01-01', $4, NOW())",
                [id, planId, number, superseded],
            );
        await undated('starter-1', 'STARTER', 1);
        // Without a last day, a superseded version is not on sale.
        await undated('replaced-1', 'REPLACED', 1);
        await undated('replaced-2', 'REPLACED', 2, '2026-03-01');
        await subscription('to-a-plan-whose-newer-version-was-superseded', 'REPLACED');
        // Without a start, the higher number is the later one.
        await undated('numbered-1', 'NUMBERED', 1);
        await undated('numbered-3', 'NUMBERED', 3);
        await subscription('to-a-plan-with-two-versions-on-sale', 'NUMBERED');

        await apply(MIGRATION);

        assert.deepEqual(await quoted(), {
            'to-a-plan-whose-newer-version-was-superseded': 'replaced-1',
            'to-a-plan-with-two-versions-on-sale': 'numbered-3',
        });
    });

    test('a second run pins nothing published since the first', async () => {
        await beforeTheColumn();
        await apply(MIGRATION);
        const afterFirst = await quoted();
        await version('unreleased-1', 'UNRELEASED', 1, '2026-09-01');
        await client.query(
            `UPDATE "plan_versions" SET "supersededAt" = NOW() WHERE "id" = 'pro-2'`,
        );
        await version('pro-4', 'PRO', 4, '2026-09-01');

        await apply(MIGRATION);

        assert.deepEqual(await quoted(), afterFirst);
    });
});

describe('the pending version is dropped', () => {
    // A database from before the pending version was retired carries its seven
    // columns, an index and a foreign key to the plan versions. The file drops
    // the columns, which takes the index and the key with them, and on a second
    // run finds nothing left to drop.
    const MIGRATION = '1.0-a-newer-version-is-only-offered.postgres.sql';
    const COLUMNS = [
        '"pendingPlanVersionId" TEXT',
        '"pendingPlanVersionEffectiveAt" TIMESTAMP(3)',
        '"pendingPlanVersionAccepted" BOOLEAN NOT NULL DEFAULT false',
        '"pendingPlanVersionAcceptedAt" TIMESTAMP(3)',
        '"pendingPlanVersionAcceptedByUserId" TEXT',
        '"pendingPlanVersionNotifiedAt" TIMESTAMP(3)',
        '"pendingPlanVersionReminderSentAt" TIMESTAMP(3)',
    ];

    async function asBeforeTheRetirement() {
        await freshGround();
        await client.query(
            `ALTER TABLE "subscriptions" ${COLUMNS.map((column) => `ADD COLUMN ${column}`).join(', ')}`,
        );
        await client.query(
            'CREATE INDEX "subscriptions_pendingPlanVersionId_idx" ON "subscriptions"("pendingPlanVersionId")',
        );
        await client.query(
            'ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pendingPlanVersionId_fkey" ' +
                'FOREIGN KEY ("pendingPlanVersionId") REFERENCES "plan_versions"("id") ON DELETE SET NULL',
        );
    }

    /** What is left of the pending version on `subscriptions`. */
    async function leftOver() {
        const columns = await client.query(
            'SELECT column_name FROM information_schema.columns ' +
                "WHERE table_schema = current_schema() AND table_name = 'subscriptions' " +
                "AND column_name LIKE 'pendingPlanVersion%'",
        );
        const index = await client.query(
            "SELECT 1 FROM pg_indexes WHERE indexname = 'subscriptions_pendingPlanVersionId_idx'",
        );
        const key = await client.query(
            "SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_pendingPlanVersionId_fkey'",
        );
        return {
            columns: columns.rows.length,
            index: index.rows.length,
            key: key.rows.length,
        };
    }

    test('the seven columns go, and their index and foreign key with them', async () => {
        await asBeforeTheRetirement();
        assert.deepEqual(await leftOver(), { columns: 7, index: 1, key: 1 }, 'the premise');

        await apply(MIGRATION);

        assert.deepEqual(await leftOver(), { columns: 0, index: 0, key: 0 });
    });

    test('a second run finds nothing to drop and changes nothing', async () => {
        await asBeforeTheRetirement();
        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.deepEqual(await leftOver(), { columns: 0, index: 0, key: 0 });
    });
});

describe('a subscriber has a tax origin, and a contract its treatment', () => {
    // The migration adds what a tax adapter decides from — whether the
    // subscriber is a business, every check of its VAT id and which one counts,
    // the changes of its tax origin in the order they were written — and where
    // its answer is kept on a contract. The
    // second-run suite runs it on the reference schema, where every object is
    // already there; these start from the schema as it stood before.

    const MIGRATION = '1.0-a-subscriber-has-a-tax-origin.postgres.sql';

    /** The reference schema with this migration's objects taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'DROP TABLE "subscriber_tax_origin_changes", "subscriber_vat_id_checks"',
        );
        await client.query(
            'ALTER TABLE "subscribers" DROP COLUMN "business", ' +
                'DROP COLUMN "currentVatIdCheckId", DROP COLUMN "vatIdSince"',
        );
        await client.query('ALTER TABLE "subscription_contracts" DROP COLUMN "taxTreatment"');
    }

    async function referenceFingerprint() {
        await freshGround();
        return fingerprint(client);
    }

    test('a database from before ends up with the schema the fragments declare', async () => {
        const reference = await referenceFingerprint();
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
        const { rows } = await client.query(
            `SELECT conname FROM pg_constraint WHERE conname IN ` +
                `('subscriber_tax_origin_changes_subscriberId_fkey', ` +
                `'subscriber_vat_id_checks_subscriberId_fkey') ORDER BY conname`,
        );
        assert.deepEqual(
            rows.map((row) => row.conname),
            [
                'subscriber_tax_origin_changes_subscriberId_fkey',
                'subscriber_vat_id_checks_subscriberId_fkey',
            ],
            'the changes or the checks do not point at their subscriber',
        );
    });

    test('a subscriber and a contract from before keep their rows, with nothing stated and nothing decided', async () => {
        await beforeTheMigration();
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "vatId", "updatedAt") ` +
                `VALUES ('s-1', 'Vorher GmbH', 'ATU12345678', NOW())`,
        );
        const notice = await agreementOfAContract();
        await client.query(
            'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                ` "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt"${notice[0]}) ` +
                `VALUES ('c-1', 't-1', 's-1', '{}', NOW(), '{}', NOW()${notice[1]})`,
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const subscriber = await client.query(
            'SELECT "legalName", "vatId", "business", "currentVatIdCheckId", "vatIdSince" ' +
                'FROM "subscribers"',
        );
        // A VAT id stored before is not taken as checked: no check ran.
        assert.deepEqual(subscriber.rows, [
            {
                legalName: 'Vorher GmbH',
                vatId: 'ATU12345678',
                business: null,
                currentVatIdCheckId: null,
                vatIdSince: null,
            },
        ]);
        const checks = await client.query('SELECT 1 FROM "subscriber_vat_id_checks"');
        assert.equal(checks.rows.length, 0, 'a check was recorded that never ran');
        const contract = await client.query(
            'SELECT "id", "taxTreatment" FROM "subscription_contracts"',
        );
        assert.deepEqual(contract.rows, [{ id: 'c-1', taxTreatment: null }]);
        const changes = await client.query('SELECT 1 FROM "subscriber_tax_origin_changes"');
        assert.equal(changes.rows.length, 0, 'a change was recorded that nobody made');
    });

    test('an installation without subscribers gets the treatment column and nothing else', async () => {
        await beforeTheMigration();
        await client.query('DROP TABLE "subscribers" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_tax_origin_changes') AS changes, ` +
                `to_regclass('subscriber_vat_id_checks') AS checks, ` +
                `(SELECT count(*)::int FROM information_schema.columns ` +
                `  WHERE table_schema = current_schema() ` +
                `    AND table_name = 'subscription_contracts' ` +
                `    AND column_name = 'taxTreatment') AS treatment`,
        );
        assert.deepEqual(rows[0], { changes: null, checks: null, treatment: 1 });
    });
});

describe('a correction carries the order it was recorded in', () => {
    // `seq` arrives on a table that may already hold rows, and the list an
    // operator saw was ordered by `correctedAt`, then `id`. The migration
    // numbers those rows in that order, so nothing changes place, continues the
    // numbering after them, trades the index over `correctedAt` for one over
    // `seq` — and, run again, leaves every number alone.
    const MIGRATION = '1.0-a-correction-carries-its-order.postgres.sql';
    const insert = (id, correctedAt) =>
        client.query(
            'INSERT INTO "subscriber_corrections" ' +
                '("id", "subscriberId", "previous", "corrected", "reason", "correctedBy", "correctedAt") ' +
                "VALUES ($1, 's-1', '{}', '{}', 'typo', 'operator:anna', $2)",
            [id, correctedAt],
        );
    const numbered = async () =>
        (
            await client.query('SELECT "id", "seq" FROM "subscriber_corrections" ORDER BY "seq"')
        ).rows.map((row) => `${row.id}:${row.seq}`);

    /** The table as it shipped before the column, with rows an operator has seen. */
    async function tableBeforeTheColumn() {
        await freshGround();
        await client.query('ALTER TABLE "subscriber_corrections" DROP COLUMN "seq"');
        await client.query(
            'CREATE INDEX "subscriber_corrections_subscriberId_correctedAt_idx" ' +
                'ON "subscriber_corrections"("subscriberId", "correctedAt")',
        );
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") ` +
                `VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await insert('b', '2026-09-01T06:30:00.000Z');
        await insert('a', '2026-09-01T06:30:00.000Z');
        await insert('c', '2026-08-01T06:30:00.000Z');
        // Rewriting a row moves it in the heap, so the table no longer holds
        // the rows in the order they were inserted — the case a naive backfill
        // would number wrongly.
        await client.query(
            `UPDATE "subscriber_corrections" SET "reason" = 'typo, as registered' WHERE "id" = 'c'`,
        );
    }

    test('rows recorded before the column keep the order they were listed in, and the numbering continues', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await tableBeforeTheColumn();

        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
        assert.deepEqual(await numbered(), ['c:1', 'a:2', 'b:3']);
        // Recorded after the migration, dated earlier than everything: the
        // number is the order of the write, and the sequence carried on.
        await insert('d', '2026-07-01T06:30:00.000Z');
        assert.deepEqual(await numbered(), ['c:1', 'a:2', 'b:3', 'd:4']);
    });

    test('a second run leaves every number where the first one put it', async () => {
        await tableBeforeTheColumn();
        await apply(MIGRATION);
        await insert('d', '2026-07-01T06:30:00.000Z');
        const afterFirst = await numbered();

        await apply(MIGRATION);
        assert.deepEqual(await numbered(), afterFirst, 'the second run renumbered rows');
        await insert('e', '2026-06-01T06:30:00.000Z');
        assert.deepEqual(
            (await numbered()).at(-1),
            'e:5',
            'the sequence was reset by the second run',
        );
    });
});

describe('a correction carries its order under row-level security', () => {
    // The file runs as the table's owner, as a deploy does, and a forced policy
    // binds the owner too. Adding the column numbers every row, seen or not;
    // the renumbering reaches only the rows the policies let it read and update.
    // A role that reaches fewer than all is therefore refused before anything
    // changes, and one that reaches all — however its policy is lifted —
    // numbers them in the order they were listed.
    const MIGRATION = '1.0-a-correction-carries-its-order.postgres.sql';
    const MIGRATOR = 'saasicat_test_correction_migrator';
    const insert = (id, correctedAt) =>
        client.query(
            'INSERT INTO "subscriber_corrections" ' +
                '("id", "subscriberId", "previous", "corrected", "reason", "correctedBy", "correctedAt") ' +
                "VALUES ($1, 's-1', '{}', '{}', 'typo', 'operator:anna', $2)",
            [id, correctedAt],
        );
    const seqColumn = async () =>
        (
            await client.query(
                'SELECT 1 FROM information_schema.columns ' +
                    "WHERE table_schema = current_schema() AND table_name = 'subscriber_corrections' " +
                    "AND column_name = 'seq'",
            )
        ).rows.length;

    /**
     * Three corrections recorded before the column, in a table owned by a role
     * that `policies` bind — each `[command, using]`; the session then acts as
     * that role, as a deploy does.
     */
    async function ownedUnderPolicies(policies) {
        await freshGround();
        await client.query('ALTER TABLE "subscriber_corrections" DROP COLUMN "seq"');
        await client.query(
            'CREATE INDEX "subscriber_corrections_subscriberId_correctedAt_idx" ' +
                'ON "subscriber_corrections"("subscriberId", "correctedAt")',
        );
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") ` +
                `VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await insert('b', '2026-09-01T06:30:00.000Z');
        await insert('a', '2026-09-01T06:30:00.000Z');
        await insert('c', '2026-08-01T06:30:00.000Z');
        await client.query(`DROP ROLE IF EXISTS ${MIGRATOR}`);
        await client.query(`CREATE ROLE ${MIGRATOR}`);
        await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${MIGRATOR}`);
        await client.query(`ALTER TABLE "subscriber_corrections" OWNER TO ${MIGRATOR}`);
        await client.query('ALTER TABLE "subscriber_corrections" ENABLE ROW LEVEL SECURITY');
        await client.query('ALTER TABLE "subscriber_corrections" FORCE ROW LEVEL SECURITY');
        for (const [index, [command, using]] of policies.entries()) {
            await client.query(
                `CREATE POLICY "fenced_${index}" ON "subscriber_corrections" FOR ${command} USING (${using})`,
            );
        }
        await client.query(`SET ROLE ${MIGRATOR}`);
    }

    /** Back to the test's own role, which takes the table over; the migrating role is gone. */
    async function asTheTestAgain() {
        await client.query('ROLLBACK').catch(() => {});
        await client.query('RESET ROLE');
        await client.query(`REASSIGN OWNED BY ${MIGRATOR} TO CURRENT_USER`);
        await client.query(`DROP OWNED BY ${MIGRATOR}`);
        await client.query(`DROP ROLE ${MIGRATOR}`);
    }

    for (const [reached, policies] of [
        ['a policy hides one of three corrections from', [['ALL', `"id" <> 'c'`]]],
        ['a policy hides every correction from', [['ALL', 'false']]],
        [
            'policies let read every correction but update none',
            [
                ['SELECT', 'true'],
                ['UPDATE', 'false'],
            ],
        ],
    ]) {
        test(`a role ${reached} is refused, and nothing changes`, async () => {
            await ownedUnderPolicies(policies);
            try {
                await assert.rejects(
                    apply(MIGRATION),
                    /Cannot reach every row of subscriber_corrections under row-level security/,
                );
            } finally {
                await asTheTestAgain();
            }

            assert.equal(await seqColumn(), 0, 'the column was added after all');
            const { rows } = await client.query(
                'SELECT "id" FROM "subscriber_corrections" ORDER BY "id"',
            );
            assert.deepEqual(
                rows.map((row) => row.id),
                ['a', 'b', 'c'],
            );
        });
    }

    test('a policy lifted by a setting numbers every correction, and the numbering continues after them', async () => {
        await ownedUnderPolicies([['ALL', "current_setting('app.bypass_rls', true) = 'true'"]]);
        try {
            await client.query("SELECT set_config('app.bypass_rls', 'true', false)");
            await apply(MIGRATION);
            await insert('d', '2026-07-01T06:30:00.000Z');
            const { rows } = await client.query(
                'SELECT "id", "seq" FROM "subscriber_corrections" ORDER BY "seq"',
            );

            assert.deepEqual(
                rows.map((row) => `${row.id}:${row.seq}`),
                ['c:1', 'a:2', 'b:3', 'd:4'],
            );
        } finally {
            await asTheTestAgain();
            await client.query("SELECT set_config('app.bypass_rls', '', false)");
        }
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
describe("a booking's scheduled switch holds its version and its moment together", () => {
    // The repositories write both columns or neither, and the persistence
    // contract says so; that is the code. The promise is about the database: a
    // row holding one of the two is refused by the CHECK, so a writer that set
    // only one — or a `db push` that dropped the constraint — fails here rather
    // than leaving a version the run never makes, or a moment it makes nothing
    // at.
    const MIGRATION = '1.0-an-add-on-switch-waits-for-its-term.postgres.sql';
    const CONSTRAINTS = 'constraints.postgres.sql';
    const CHECK = /subscription_bundles_switch_has_its_moment/;
    const MOMENT = '2026-11-01T00:00:00.000Z';

    /** A subscription, and two published versions of one add-on to book beside it. */
    async function catalogue() {
        await client.query(
            `INSERT INTO "plans" ("id", "planKey", "label", "updatedAt") ` +
                `VALUES ('plan-1', 'STANDARD', 'Standard', NOW())`,
        );
        await client.query(
            'INSERT INTO "plan_versions" ("id", "planId", "version", "features", "quotas", ' +
                ' "monthlyNet", "yearlyNet", "changeNote", "updatedAt") ' +
                `VALUES ('pv-1', 'plan-1', 1, '[]', '{}', 49, 490, 'first', NOW())`,
        );
        await client.query(
            'INSERT INTO "subscriptions" ("id", "tenantId", "plan", "planVersionId", "updatedAt") ' +
                `VALUES ('sub-1', 't1', 'STANDARD', 'pv-1', NOW())`,
        );
        await client.query(
            'INSERT INTO "bundles" ("id", "bundleKey", "label", "updatedAt") ' +
                `VALUES ('b-1', 'REPORTS', 'Reports', NOW())`,
        );
        await client.query(
            'INSERT INTO "bundle_versions" ("id", "bundleId", "version", "features", ' +
                ' "publishedAt", "updatedAt") ' +
                `VALUES ('bv-1', 'b-1', 1, '[]', NOW(), NOW()), ('bv-2', 'b-1', 2, '[]', NOW(), NOW())`,
        );
    }

    /** A booking of the first version, with the switch given scheduled on it. */
    const book = (id, pendingBundleVersionId, pendingVersionEffectiveAt) =>
        client.query(
            'INSERT INTO "subscription_bundles" ("id", "subscriptionId", "bundleVersionId", ' +
                ' "startedAt", "updatedAt", "pendingBundleVersionId", "pendingVersionEffectiveAt") ' +
                `VALUES ($1, 'sub-1', 'bv-1', NOW(), NOW(), $2, $3)`,
            [id, pendingBundleVersionId, pendingVersionEffectiveAt],
        );

    async function holdsThePair() {
        await book('sb-none', null, null);
        await book('sb-both', 'bv-2', MOMENT);
        await assert.rejects(() => book('sb-version', 'bv-2', null), CHECK);
        await assert.rejects(() => book('sb-moment', null, MOMENT), CHECK);
    }

    test('one without the other is refused by the constraint, both or neither are not, on the reference schema', async () => {
        await freshGround();
        await catalogue();
        await holdsThePair();
    });

    test('and on a database that gained the columns from the migration, with the constraints after it', async () => {
        await freshGround();
        await client.query(
            'ALTER TABLE "subscription_bundles" DROP COLUMN "pendingBundleVersionId", ' +
                'DROP COLUMN "pendingVersionEffectiveAt"',
        );
        await apply(MIGRATION);
        await apply(CONSTRAINTS);
        await catalogue();
        await holdsThePair();
    });
});

// @requirement SC-AUD-014 — An invoice downloaded later is the document that was issued, not a new rendering
describe('an archived invoice document is kept as it was issued', () => {
    // The triggers are the database's own guard, so they are asked directly:
    // no adapter, whatever it does, can change or remove an archived file.
    const MIGRATION = '1.0-an-invoice-document-is-archived.postgres.sql';
    const DOCUMENT = Buffer.from('%PDF-1.7 the invoice as it was issued');

    /** Archives `content` under `invoiceId`, the invoice itself not asked for. */
    async function archived(invoiceId, content = DOCUMENT) {
        // An invoice needs a subscriber, a contract and a charge before it, and
        // which invoice the file belongs to is not what is asked here: the
        // foreign key is not checked for this insert, and stays in place for a
        // TRUNCATE to cascade along.
        await client.query("SET session_replication_role = 'replica'");
        try {
            await client.query(
                `INSERT INTO "subscription_invoice_archive"
                     ("invoiceId", "checksum", "mediaType", "fileName", "content", "archivedAt")
                 VALUES ($1, $2, 'application/pdf', $3, $4, now())`,
                [invoiceId, 'a'.repeat(64), `${invoiceId}.pdf`, content],
            );
        } finally {
            await client.query("SET session_replication_role = 'origin'");
        }
    }

    /** The reference schema with the archive's triggers, run `runs` times, and one archived file. */
    async function anArchive({ runs = 1 } = {}) {
        await freshGround();
        for (let run = 0; run < runs; run += 1) await apply(MIGRATION);
        await archived('invoice-1');
    }

    const stored = async () =>
        (await client.query('SELECT "content" FROM "subscription_invoice_archive"')).rows;

    for (const [what, statement] of [
        ['an update of the file', `UPDATE "subscription_invoice_archive" SET "content" = '\\x00'`],
        ['an update of its checksum', `UPDATE "subscription_invoice_archive" SET "checksum" = 'b'`],
        ['a delete', 'DELETE FROM "subscription_invoice_archive"'],
        ['a truncate', 'TRUNCATE "subscription_invoice_archive"'],
        ['a truncate cascading from the invoices', 'TRUNCATE "subscription_invoices" CASCADE'],
    ]) {
        test(`refuses ${what}, and the file stays`, async () => {
            await anArchive();

            const error = await refusalOf(statement);

            assert.equal(error.code, '23001');
            assert.match(error.message, /An archived invoice document is kept as it was issued/);
            assert.deepEqual(
                (await stored()).map((row) => Buffer.from(row.content).toString()),
                [DOCUMENT.toString()],
            );
        });
    }

    test('still refuses after the migration ran a second time', async () => {
        await anArchive({ runs: 2 });

        const error = await refusalOf('DELETE FROM "subscription_invoice_archive"');

        assert.equal(error.code, '23001');
    });

    test('takes a file for another invoice, and none for the same one again', async () => {
        await anArchive();

        await archived('invoice-2');
        const error = await refusalOf(
            `INSERT INTO "subscription_invoice_archive"
                 ("invoiceId", "checksum", "mediaType", "fileName", "content", "archivedAt")
             VALUES ('invoice-1', '${'d'.repeat(64)}', 'application/pdf', 'other.pdf', '\\x00', now())`,
        );

        assert.equal(error.code, '23505');
        assert.equal((await stored()).length, 2);
    });
});

describe('an invoice says how it is paid', () => {
    // The migration gives an invoice the payment method it is collected with
    // and a direct debit's collection date. The second-run suite runs it on
    // the reference schema, where both columns are already there; these start
    // from the schema as rc.26 left it, with an invoice already issued.

    const MIGRATION = '1.0-an-invoice-says-how-it-is-paid.postgres.sql';

    /** The reference schema with this migration's columns taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'ALTER TABLE "subscription_invoices" DROP COLUMN "payment", DROP COLUMN "collectionDate"',
        );
    }

    /** An invoice as rc.26 issued it, with the subscriber and contract it names. */
    async function anInvoiceFromBefore() {
        await anIssuedInvoice();
    }

    test('a database from before ends up with the schema the fragments declare', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    test('an invoice issued before records no payment and keeps the day it is due', async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "number", "payment", "collectionDate", "dueDate"::text AS "dueDate" ' +
                'FROM "subscription_invoices"',
        );
        assert.deepEqual(rows, [
            {
                number: 'AHP-2026-000001',
                payment: null,
                collectionDate: null,
                dueDate: '2026-10-15',
            },
        ]);
    });

    test('a second run leaves a payment recorded in between as it was written', async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();
        await apply(MIGRATION);
        const payment = {
            paymentMethodId: 'pm-1',
            gatewayAccount: 'stripe-main',
            type: 'sepa_debit',
            brand: null,
            last4: '3000',
            mandateReference: 'MANDATE-1',
        };
        await client.query(
            'UPDATE "subscription_invoices" SET "payment" = $1, "collectionDate" = $2',
            [JSON.stringify(payment), '2026-10-15'],
        );

        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "payment", "collectionDate"::text AS "collectionDate" FROM "subscription_invoices"',
        );
        assert.deepEqual(rows, [{ payment, collectionDate: '2026-10-15' }]);
    });

    test('an installation without invoices is left without them, and runs through', async () => {
        await freshGround();
        await client.query('DROP TABLE "subscription_invoices" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_invoices') AS invoices`,
        );
        assert.deepEqual(rows, [{ invoices: null }]);
    });
});

describe('an invoice is collected through its payment gateway', () => {
    // The migration creates the collection attempts. The second-run suite runs
    // it on the reference schema, where the table is already there; these
    // start from the schema as it stood before, with an invoice issued.

    const MIGRATION = '1.0-an-invoice-is-collected.postgres.sql';

    /**
     * The payments came later and point at the attempts: taken out with them,
     * and put back by their own migration where a test compares the whole
     * schema.
     */
    const PAYMENTS_MIGRATION = '1.0-a-payment-is-recorded.postgres.sql';

    /** The reference schema with this migration's table, and the payments after it, taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'DROP TABLE "subscription_invoice_write_offs", "subscriber_reconciliation_cases", ' +
                '"subscriber_credit_entries", "subscriber_refunds", "subscriber_credits", ' +
                '"subscriber_reversals", "subscription_invoice_settlements", "subscriber_payments", ' +
                '"subscription_invoice_payment_pages", "subscription_invoice_payment_links"',
        );
        await client.query('DROP TABLE "subscription_invoice_collections"');
    }

    /** An invoice issued before, with the subscriber and contract it names. */
    async function anInvoice() {
        await anIssuedInvoice();
    }

    /** An attempt of invoice-1, numbered `attempt`, in `status`. */
    const anAttempt = (attempt, status) =>
        client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "submittedAt", "heldAt") ' +
                `VALUES ('attempt-${attempt}', 'invoice-1', ${attempt}, ` +
                `'saasicat:collect:invoice-1:${attempt}', 'stripe-main', 'pm-1', 'card', ` +
                `'cus_1', 'pm_1', 'AHP-2026-000001', 58.31, 'EUR', '${status}', NOW(), NOW())`,
        );

    test('a database from before ends up with the schema the fragments declare', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(PAYMENTS_MIGRATION);
        await apply(REVERSAL_END_MIGRATION);
        await apply(CANCELLATION_MIGRATION);
        await apply(WRITE_OFF_MIGRATION);
        await apply(PAGE_MIGRATION);
        await apply(LINK_MIGRATION);

        assert.equal(await fingerprint(client), reference);
        const { rows } = await client.query(
            `SELECT conname FROM pg_constraint WHERE conname = 'subscription_invoice_collections_invoiceId_fkey'`,
        );
        assert.equal(rows.length, 1, 'the attempts do not point at their invoice');
    });

    /**
     * The table without the columns of a planned attempt, with the moment an
     * attempt was sent at required and an index that holds no planned one —
     * and an attempt in it.
     */
    async function withoutPlannedAttempts() {
        await beforeTheMigration();
        await anInvoice();
        await client.query(`
            CREATE TABLE "subscription_invoice_collections" (
                "id" TEXT NOT NULL, "invoiceId" TEXT NOT NULL, "attempt" INTEGER NOT NULL,
                "attemptKey" TEXT NOT NULL, "gatewayAccount" TEXT NOT NULL,
                "paymentMethodId" TEXT NOT NULL, "paymentMethodType" TEXT NOT NULL,
                "customerRef" TEXT NOT NULL, "paymentMethodRef" TEXT NOT NULL,
                "invoiceNumber" TEXT NOT NULL, "amount" DECIMAL(12,2) NOT NULL,
                "currency" TEXT NOT NULL, "status" TEXT NOT NULL, "paymentRef" TEXT,
                "failureReason" TEXT, "failureCode" TEXT, "submittedAt" TIMESTAMP(3) NOT NULL,
                "heldAt" TIMESTAMP(3) NOT NULL, "resolvedAt" TIMESTAMP(3),
                CONSTRAINT "subscription_invoice_collections_pkey" PRIMARY KEY ("id")
            );
            CREATE UNIQUE INDEX subscription_invoice_collections_one_open_per_invoice
                ON subscription_invoice_collections ("invoiceId")
                WHERE "status" IN ('SUBMITTED', 'PENDING', 'SUCCEEDED');
        `);
        await anAttempt(1, 'FAILED');
    }

    // @requirement SC-PRIC-101 — After a failure, nothing is tried past the due date, and read-only is told
    test('a table without the columns of a planned attempt is brought to the shape the fragments declare, twice, keeping its attempts', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await withoutPlannedAttempts();

        await apply(MIGRATION);
        await apply(MIGRATION);
        await apply(PAYMENTS_MIGRATION);
        await apply(REVERSAL_END_MIGRATION);
        await apply(CANCELLATION_MIGRATION);
        await apply(WRITE_OFF_MIGRATION);
        await apply(PAGE_MIGRATION);
        await apply(LINK_MIGRATION);

        assert.equal(await fingerprint(client), reference);
        const { rows: required } = await client.query(
            `SELECT column_name, is_nullable FROM information_schema.columns
              WHERE table_name = 'subscription_invoice_collections'
                AND column_name IN ('submittedAt', 'heldAt') ORDER BY column_name`,
        );
        assert.deepEqual(required, [
            { column_name: 'heldAt', is_nullable: 'YES' },
            { column_name: 'submittedAt', is_nullable: 'YES' },
        ]);
        const { rows: kept } = await client.query(
            'SELECT "attempt", "status" FROM "subscription_invoice_collections"',
        );
        assert.deepEqual(kept, [{ attempt: 1, status: 'FAILED' }]);
    });

    test('a planned attempt beside another open one is refused once the table was brought up', async () => {
        await withoutPlannedAttempts();
        await apply(MIGRATION);

        await client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "collectOn") ' +
                "VALUES ('attempt-2', 'invoice-1', 2, 'saasicat:collect:invoice-1:2', " +
                "'stripe-main', 'pm-1', 'card', 'cus_1', 'pm_1', 'AHP-2026-000001', 58.31, " +
                "'EUR', 'SCHEDULED', '2026-10-22')",
        );
        await assert.rejects(anAttempt(3, 'SUBMITTED'), { code: '23505' });
    });

    test('an invoice takes one attempt that is not settled, and none after one succeeded', async () => {
        await beforeTheMigration();
        await anInvoice();
        await apply(MIGRATION);
        await apply(MIGRATION);

        await anAttempt(1, 'FAILED');
        await anAttempt(2, 'SUBMITTED');
        await assert.rejects(anAttempt(3, 'PENDING'), { code: '23505' });
        await client.query(
            `UPDATE "subscription_invoice_collections" SET "status" = 'SUCCEEDED' WHERE "attempt" = 2`,
        );
        await assert.rejects(anAttempt(3, 'SUBMITTED'), { code: '23505' });

        const { rows } = await client.query(
            'SELECT "attempt", "status" FROM "subscription_invoice_collections" ORDER BY "attempt"',
        );
        assert.deepEqual(rows, [
            { attempt: 1, status: 'FAILED' },
            { attempt: 2, status: 'SUCCEEDED' },
        ]);
    });

    test('an installation without invoices is left without the attempts, and runs through', async () => {
        await beforeTheMigration();
        await client.query('DROP TABLE "subscription_invoices" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_invoice_collections') AS collections`,
        );
        assert.deepEqual(rows, [{ collections: null }]);
    });
});

describe('a payment is recorded, and a credit paid out', () => {
    // The migration creates the payments, what they settle, the credits and
    // what pays them out, the reversals and the cases to reconcile. The
    // second-run suite runs it on the reference schema, where the tables are
    // already there; these start from the schema as it stood before.

    const MIGRATION = '1.0-a-payment-is-recorded.postgres.sql';

    /** The tables it creates, each before the ones it points at. */
    const TABLES = [
        'subscriber_reconciliation_cases',
        'subscriber_credit_entries',
        'subscriber_refunds',
        'subscriber_credits',
        'subscription_invoice_settlements',
        'subscriber_reversals',
        'subscriber_payments',
    ];

    /**
     * The reference schema with this migration's tables taken back out, and
     * with them what came later: the write-offs, which point at the
     * settlements, the pages, which a payment points at, and the links that
     * lead to them.
     */
    async function beforeTheMigration() {
        await freshGround();
        await client.query('DROP TABLE "subscription_invoice_write_offs"');
        for (const table of TABLES) await client.query(`DROP TABLE "${table}"`);
        await client.query(
            'DROP TABLE "subscription_invoice_payment_pages", "subscription_invoice_payment_links"',
        );
    }

    /**
     * The reference schema as an earlier version of the migration left it:
     * the five tables of payments without what names a reversal.
     */
    async function asTheFirstVersionLeftIt() {
        await freshGround();
        await client.query('DROP TABLE "subscriber_reconciliation_cases"');
        await client.query(
            'ALTER TABLE "subscription_invoice_settlements" DROP COLUMN "reversalId"',
        );
        await client.query('ALTER TABLE "subscriber_credits" DROP COLUMN "originReversalId"');
        await client.query('ALTER TABLE "subscriber_credit_entries" DROP COLUMN "reversalId"');
        await client.query('DROP TABLE "subscriber_reversals"');
    }

    /** A payment of an invoice's first attempt, under `account` and `ref`. */
    async function aPayment(id, account, ref) {
        await client.query(
            'INSERT INTO "subscriber_payments" ("id", "subscriberId", "tenantId", "invoiceId", ' +
                '"collectionId", "gatewayAccount", "provider", "gatewayRef", "amount", "currency") ' +
                `VALUES ('${id}', 's-1', 't-1', 'invoice-1', 'attempt-1', '${account}', 'stripe', ` +
                `'${ref}', 58.31, 'EUR')`,
        );
    }

    /** An invoice issued before with its first attempt, and the subscriber and contract it names. */
    async function anInvoiceWithAnAttempt() {
        await anIssuedInvoice();
        await client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "submittedAt", "heldAt") ' +
                "VALUES ('attempt-1', 'invoice-1', 1, 'saasicat:collect:invoice-1:1', " +
                "'stripe-main', 'pm-1', 'card', 'cus_1', 'pm_1', 'AHP-2026-000001', 58.31, 'EUR', " +
                "'SUCCEEDED', NOW(), NOW())",
        );
    }

    // @requirement SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it
    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(REVERSAL_END_MIGRATION);
        await apply(CANCELLATION_MIGRATION);
        await apply(WRITE_OFF_MIGRATION);
        await apply(PAGE_MIGRATION);
        await apply(LINK_MIGRATION);
        assert.equal(await fingerprint(client), reference);
        // Run again after those that follow it, it leaves what they put in place.
        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);

        const { rows } = await client.query(
            "SELECT count(*)::int AS keys FROM pg_constraint WHERE contype = 'f' " +
                `AND conrelid::regclass::text IN (${TABLES.map((table) => `'${table}'`).join(', ')})`,
        );
        // Two of them name a cancellation, on a settlement and on a credit, and
        // one the page a payment was made on.
        assert.deepEqual(rows, [{ keys: 24 }], 'the foreign keys of the seven tables');
    });

    // @requirement SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again
    test('a database the first version of it left gains the reversals and the cases, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await asTheFirstVersionLeftIt();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
    });

    // @requirement SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again
    test('a reversal is taken once under its gateway account and reference', async () => {
        await beforeTheMigration();
        await apply(MIGRATION);
        await anInvoiceWithAnAttempt();
        await aPayment('p-1', 'stripe-main', 'pi_1');
        const reversal = (id, account) =>
            client.query(
                'INSERT INTO "subscriber_reversals" ("id", "subscriberId", "tenantId", "paymentId", ' +
                    '"gatewayAccount", "gatewayRef", "amount", "currency", "fromCredit", "reinstated") ' +
                    `VALUES ('${id}', 's-1', 't-1', 'p-1', '${account}', 'du_1', 58.31, 'EUR', 0, 0)`,
            );

        await reversal('r-1', 'stripe-main');
        await assert.rejects(reversal('r-2', 'stripe-main'), { code: '23505' });
        await reversal('r-3', 'stripe-eu');
    });

    // @requirement SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it
    test('a payment is taken once under its gateway account and reference, and another account may reuse the reference', async () => {
        await beforeTheMigration();
        await apply(MIGRATION);
        await anInvoiceWithAnAttempt();

        await aPayment('p-1', 'stripe-main', 'pi_1');
        await assert.rejects(aPayment('p-2', 'stripe-main', 'pi_1'), { code: '23505' });
        await aPayment('p-3', 'stripe-eu', 'pi_1');
    });

    test('an installation without collection attempts is left without the payments, and runs through', async () => {
        await beforeTheMigration();
        await client.query('DROP TABLE "subscription_invoice_collections"');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_payments') AS payments`,
        );
        assert.deepEqual(rows, [{ payments: null }]);
    });
});

// @requirement SC-PRIC-036 — What an invoice owes and how it is paid changes one step at a time
describe('an invoice is corrected by a cancellation invoice', () => {
    // The migration makes an invoice and the invoices that correct it a chain,
    // records a cancellation, and lets what was paid move onto a replacement.
    // The second-run suite runs it on the reference schema, where everything is
    // in place already; these start from the schema as rc.27 left it.

    const MIGRATION = '1.0-an-invoice-is-cancelled.postgres.sql';

    /**
     * The reference schema as rc.27 left it: no chain, no cancellation, one
     * credit per payment, and nothing recorded of what covered a reversal's cases.
     */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(
            'ALTER TABLE "subscriber_credits" DROP COLUMN "originCancellationId"; ' +
                'DROP INDEX "subscriber_credits_originPaymentId_idx"; ' +
                'CREATE UNIQUE INDEX "subscriber_credits_originPaymentId_key" ' +
                '    ON "subscriber_credits"("originPaymentId"); ' +
                'ALTER TABLE "subscription_invoice_settlements" DROP COLUMN "cancellationId"; ' +
                'DROP TABLE "subscription_invoice_cancellations"; ' +
                'ALTER TABLE "subscription_invoice_lines" DROP COLUMN "chainStep", ' +
                '    DROP COLUMN "correctedPosition", DROP COLUMN "correctsPosition"; ' +
                'CREATE UNIQUE INDEX "subscription_invoice_lines_chargeId_key" ' +
                '    ON "subscription_invoice_lines"("chargeId"); ' +
                'ALTER TABLE "subscription_invoices" DROP COLUMN "chainId", ' +
                '    DROP COLUMN "chainStep", DROP COLUMN "paidOnIssue"; ' +
                'ALTER TABLE "subscriber_reversals" DROP COLUMN "reinstatedToCases"',
        );
    }

    /** An invoice as rc.27 issued it, with the subscriber and contract it names. */
    async function anInvoiceFromBefore() {
        await anIssuedInvoice();
    }

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
    });

    test('an invoice issued before begins a chain of its own, paid on issue by nothing', async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "id", "chainId", "chainStep", "paidOnIssue"::text AS "paidOnIssue" ' +
                'FROM "subscription_invoices"',
        );
        assert.deepEqual(rows, [
            { id: 'invoice-1', chainId: 'invoice-1', chainStep: 0, paidOnIssue: '0.00' },
        ]);
    });

    // @requirement SC-PRIC-086 — A dispute won takes its reversal back, and what was paid meanwhile becomes a credit
    test('a reversal given back before records what of that covered its cases, once', async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();
        await client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "submittedAt", "heldAt") ' +
                "VALUES ('attempt-1', 'invoice-1', 1, 'saasicat:collect:invoice-1:1', " +
                "'stripe-main', 'pm-1', 'card', 'cus_1', 'pm_1', 'AHP-2026-000001', 58.31, 'EUR', " +
                "'SUCCEEDED', NOW(), NOW())",
        );
        await client.query(
            'INSERT INTO "subscriber_payments" ("id", "subscriberId", "tenantId", "invoiceId", ' +
                '"collectionId", "gatewayAccount", "provider", "gatewayRef", "amount", "currency", ' +
                '"reversibleUntil") ' +
                "VALUES ('p-1', 's-1', 't-1', 'invoice-1', 'attempt-1', 'stripe-main', 'stripe', " +
                "'pi_1', 58.31, 'EUR', NOW() + interval '120 days')",
        );
        // Given back 30 with a case of 20, 10 with one of 25, and 5 with none.
        await client.query(
            'INSERT INTO "subscriber_reversals" ("id", "subscriberId", "tenantId", "paymentId", ' +
                '"gatewayAccount", "gatewayRef", "amount", "currency", "fromCredit", "reinstated", ' +
                '"reinstatedAt") VALUES ' +
                "('r-1', 's-1', 't-1', 'p-1', 'stripe-main', 'du_1', 50, 'EUR', 0, 30, NOW()), " +
                "('r-2', 's-1', 't-1', 'p-1', 'stripe-main', 'du_2', 40, 'EUR', 0, 10, NOW()), " +
                "('r-3', 's-1', 't-1', 'p-1', 'stripe-main', 'du_3', 20, 'EUR', 0, 5, NOW())",
        );
        await client.query(
            'INSERT INTO "subscriber_reconciliation_cases" ("id", "subscriberId", "tenantId", ' +
                '"kind", "amount", "currency", "paymentId", "reversalId", "gatewayAccount", ' +
                '"gatewayRef") VALUES ' +
                "('case-1', 's-1', 't-1', 'REVERSAL_UNMATCHED', 20, 'EUR', 'p-1', 'r-1', " +
                "'stripe-main', 'du_1'), " +
                "('case-2', 's-1', 't-1', 'REVERSAL_UNMATCHED', 25, 'EUR', 'p-1', 'r-2', " +
                "'stripe-main', 'du_2')",
        );
        const toCases = async () =>
            (
                await client.query(
                    'SELECT "id", "reinstatedToCases"::text AS "toCases" ' +
                        'FROM "subscriber_reversals" ORDER BY "id"',
                )
            ).rows;

        await apply(MIGRATION);

        assert.deepEqual(await toCases(), [
            { id: 'r-1', toCases: '20.00' },
            { id: 'r-2', toCases: '10.00' },
            { id: 'r-3', toCases: '0.00' },
        ]);
        // What a give-back records afterwards is not counted over by a second run.
        await client.query(
            'UPDATE "subscriber_reversals" SET "reinstatedToCases" = 15 WHERE "id" = \'r-1\'',
        );
        await apply(MIGRATION);
        assert.deepEqual((await toCases())[0], { id: 'r-1', toCases: '15.00' });
    });

    /** Two charges of the invoice's contract line, for its lines to name. */
    async function twoCharges() {
        await client.query(
            'INSERT INTO "contract_line_items" ("id", "contractId", "kind", "sourceKey", ' +
                ' "titleSnapshot", "priceNet", "priceGross", "billingCycle", "currency", ' +
                ' "taxRate", "taxAmount") ' +
                "VALUES ('l-1', 'c-1', 'plan', 'STANDARD', 'Standard', 49, 58.31, 'monthly', " +
                "'EUR', 19, 9.31)",
        );
        for (const id of ['ch-1', 'ch-2']) {
            await client.query(
                'INSERT INTO "subscriber_ledger_entries" ("id", "subscriberId", "tenantId", ' +
                    ' "subscriptionId", "contractId", "contractLineItemId", "origin", "source", ' +
                    ' "sourceRef", "periodStart", "periodEnd", "currency", "amountNet", "bookedAt") ' +
                    `VALUES ('${id}', 's-1', 't-1', 'sub-1', 'c-1', 'l-1', 'renewal', 'plan', ` +
                    `'${id}', '2026-10-01', '2026-11-01', 'EUR', 49, '2026-10-01')`,
            );
        }
    }
    /** A line of invoice-1; `corrects` names the column's value where the column is there. */
    const aLine = (position, origin, corrects) =>
        client.query(
            'INSERT INTO "subscription_invoice_lines" ("id", "invoiceId", "position", ' +
                ` "chargeId", "contractLineItemId",${corrects === undefined ? '' : ' "correctsPosition",'} ` +
                ' "title", "origin", "source", "periodFrom", "periodUntil", "amountNet", "taxRate") ' +
                `VALUES ('line-${position}', 'invoice-1', ${position}, 'ch-${position}', 'l-1',` +
                `${corrects === undefined ? '' : ` ${corrects},`} 'Standard', '${origin}', 'plan', ` +
                "'2026-10-01', '2026-10-31', 49, 19)",
        );

    test("a correction's line names a line of its invoice, and no other line names one", async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();
        await twoCharges();
        await apply(MIGRATION);

        await aLine(1, 'renewal', 'NULL');
        await aLine(2, 'correction', 1);
        for (const [what, insert, constraint] of [
            [
                "a correction's line naming none",
                () => aLine(3, 'correction', 'NULL'),
                'subscription_invoice_lines_correction_names_its_line',
            ],
            [
                'another line naming one',
                () => aLine(3, 'renewal', 1),
                'subscription_invoice_lines_correction_names_its_line',
            ],
            [
                "a correction's line naming a position its invoice does not have",
                () => aLine(3, 'correction', 9),
                'subscription_invoice_lines_invoiceId_correctsPosition_fkey',
            ],
        ]) {
            await client.query('DELETE FROM "subscriber_ledger_entries" WHERE "id" = \'ch-3\'');
            await client.query(
                'INSERT INTO "subscriber_ledger_entries" ("id", "subscriberId", "tenantId", ' +
                    ' "subscriptionId", "contractId", "contractLineItemId", "origin", "source", ' +
                    ' "sourceRef", "periodStart", "periodEnd", "currency", "amountNet", "bookedAt") ' +
                    "VALUES ('ch-3', 's-1', 't-1', 'sub-1', 'c-1', 'l-1', 'renewal', 'plan', " +
                    "'ch-3', '2026-10-01', '2026-11-01', 'EUR', 49, '2026-10-01')",
            );
            await assert.rejects(
                insert(),
                (error) => error.message.includes(constraint),
                `${what} was let in`,
            );
        }
    });

    test("a correction's line already there without the line it corrects stops it, and says so", async () => {
        await beforeTheMigration();
        await anInvoiceFromBefore();
        await twoCharges();
        await client.query(
            'INSERT INTO "subscription_invoice_lines" ("id", "invoiceId", "position", ' +
                ' "chargeId", "contractLineItemId", "title", "origin", "source", "periodFrom", ' +
                ' "periodUntil", "amountNet", "taxRate") ' +
                "VALUES ('line-1', 'invoice-1', 1, 'ch-1', 'l-1', 'Standard', 'correction', " +
                "'plan', '2026-10-01', '2026-10-31', -10, 19)",
        );

        await assert.rejects(
            apply(MIGRATION),
            /a correction's line that names no line it corrects/,
        );
        await client.query('ROLLBACK').catch(() => {});
        const { rows } = await client.query(
            'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() ' +
                "AND table_name = 'subscription_invoice_lines' AND column_name = 'correctsPosition'",
        );
        assert.deepEqual(rows, [], 'the refused run left the column behind');
    });

    test('the files that created the invoices and the payments, run again, leave the chain in place', async () => {
        // No ledger records what ran: a deploy runs every file again, the older
        // ones too, and they must not put the unique `chargeId` or the unique
        // `originPaymentId` back over what cancelling an invoice needs.
        await beforeTheMigration();
        await apply(MIGRATION);
        const corrected = await fingerprint(client);

        await apply('1.0-an-invoice-is-issued.postgres.sql');
        await apply('1.0-a-payment-is-recorded.postgres.sql');

        assert.equal(await fingerprint(client), corrected);
    });

    test('an installation whose invoices are not collected gains the chain, and runs through', async () => {
        await beforeTheMigration();
        await client.query(
            'DROP TABLE "subscriber_reconciliation_cases", "subscriber_credit_entries", ' +
                '"subscriber_refunds", "subscriber_credits", "subscription_invoice_settlements", ' +
                '"subscriber_reversals", "subscriber_payments" CASCADE',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_invoice_cancellations') AS cancellations, ` +
                `to_regclass('subscriber_credits') AS credits`,
        );
        assert.deepEqual(rows, [
            { cancellations: 'subscription_invoice_cancellations', credits: null },
        ]);
    });

    test('an installation without invoices is left without them, and runs through', async () => {
        await freshGround();
        await client.query(
            'DROP TABLE "subscription_invoice_cancellations", "subscription_invoice_lines", ' +
                '"subscription_invoices" CASCADE',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_invoices') AS invoices, ` +
                `to_regclass('subscription_invoice_cancellations') AS cancellations`,
        );
        assert.deepEqual(rows, [{ invoices: null, cancellations: null }]);
    });
});

// @requirement SC-CFG-038 — The terms are a version and a file, and an archived version stays as it was
describe('an archived version of the terms is kept as it was agreed', () => {
    // The triggers are the database's own guard, so they are asked directly:
    // no adapter, whatever it does, can change or remove an archived version.
    const MIGRATION = '1.0-the-terms-are-a-version-and-a-file.postgres.sql';
    const TERMS = Buffer.from('%PDF-1.7 the terms as they were agreed');

    /** The reference schema with the archive's triggers, run `runs` times, and one archived version. */
    async function anArchive({ runs = 1 } = {}) {
        await freshGround();
        for (let run = 0; run < runs; run += 1) await apply(MIGRATION);
        await client.query(
            `INSERT INTO "terms_versions"
                 ("version", "checksum", "mediaType", "fileName", "content", "archivedAt")
             VALUES ('2026-10', $1, 'application/pdf', 'agb-2026-10.pdf', $2, now())`,
            ['a'.repeat(64), TERMS],
        );
    }

    const kept = async () =>
        (await client.query('SELECT "content" FROM "terms_versions"')).rows.map((row) =>
            Buffer.from(row.content).toString(),
        );

    for (const [what, statement] of [
        ['an update of the file', `UPDATE "terms_versions" SET "content" = '\\x00'`],
        ['an update of its version', `UPDATE "terms_versions" SET "version" = '2026-11'`],
        ['a delete', 'DELETE FROM "terms_versions"'],
        ['a truncate', 'TRUNCATE "terms_versions"'],
    ]) {
        test(`refuses ${what}, and the version stays`, async () => {
            await anArchive();

            const error = await refusalOf(statement);

            assert.equal(error.code, '23001');
            assert.match(
                error.message,
                /An archived version of the terms is kept as it was agreed/,
            );
            assert.deepEqual(await kept(), [TERMS.toString()]);
        });
    }

    test('still refuses after the migration ran a second time', async () => {
        await anArchive({ runs: 2 });

        const error = await refusalOf('DELETE FROM "terms_versions"');

        assert.equal(error.code, '23001');
    });

    /**
     * The reference schema as a database from before this release holds it: no
     * archive of the terms, no version or moment of agreement on a contract,
     * no agreement on a scheduled change or a booking — and one contract,
     * written at a known moment. Answers the reference's fingerprint.
     */
    async function aDatabaseFromBefore() {
        await freshGround();
        const reference = await fingerprint(client);
        await client.query('DROP TABLE "terms_versions"');
        await client.query(
            'ALTER TABLE "subscription_contracts" DROP COLUMN "termsVersion", DROP COLUMN "agreedAt"',
        );
        await client.query(
            'ALTER TABLE "subscriptions" DROP COLUMN "pendingTermsVersion", ' +
                'DROP COLUMN "pendingCancellationNoticeDays", DROP COLUMN "pendingAgreedAt"',
        );
        await client.query(
            'ALTER TABLE "subscription_bundles" DROP COLUMN "pendingTermsVersion", ' +
                'DROP COLUMN "pendingCancellationNoticeDays", DROP COLUMN "pendingAgreedAt", ' +
                'DROP COLUMN "agreedTermsVersion", DROP COLUMN "agreedCancellationNoticeDays", ' +
                'DROP COLUMN "agreedAt"',
        );
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await client.query(
            'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                ' "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "createdAt", "updatedAt", ' +
                ' "cancellationNoticeDays") ' +
                "VALUES ('c-1', 't-1', 's-1', '{}', NOW(), '{}', '2026-03-04 05:06:07.089', NOW(), 14)",
        );
        return reference;
    }

    // As text: the column has no time zone, and the driver would read it in
    // the local one.
    const contractsAsRecorded = async () =>
        (
            await client.query(
                'SELECT "id", "termsVersion", "agreedAt"::text AS "agreedAt" ' +
                    'FROM "subscription_contracts" ORDER BY "id"',
            )
        ).rows.map((row) => [row.id, row.termsVersion, row.agreedAt]);

    test('a database from before gains what the fragments declare, and a contract agreed when it was written', async () => {
        const reference = await aDatabaseFromBefore();

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
        assert.deepEqual(await contractsAsRecorded(), [['c-1', null, '2026-03-04 05:06:07.089']]);
        const { rows } = await client.query(
            'SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() ' +
                "AND table_name = 'subscription_contracts' AND column_name = 'agreedAt'",
        );
        assert.deepEqual(rows, [{ is_nullable: 'NO' }], 'and comes out required');
    });

    test('a role row-level security hides contracts from stops it, naming the table and the role', async () => {
        await aDatabaseFromBefore();
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscription_contracts');
            await become();

            await assert.rejects(apply(MIGRATION), refusedFor('subscription_contracts'));
            await client.query('ROLLBACK').catch(() => {});

            // The counter-check: the owner of a table whose security is not
            // forced sees every row, and the migration goes through.
            await leave();
            await client.query('ALTER TABLE "subscription_contracts" NO FORCE ROW LEVEL SECURITY');
            await become();
            await apply(MIGRATION);
            await leave();
            assert.deepEqual(await contractsAsRecorded(), [
                ['c-1', null, '2026-03-04 05:06:07.089'],
            ]);
        });
    });

    test('once it has run through, a run as a role under row-level security asks nothing of the rows', async () => {
        await aDatabaseFromBefore();
        // One role for both runs, as a deploy has: the function the first
        // creates is the second's to replace.
        await asOwningRole(async ({ become, leave }) => {
            await become();
            await apply(MIGRATION);
            await leave();
            await forceRowLevelSecurity('subscription_contracts');
            await become();

            await apply(MIGRATION);
        });
    });
});

// @requirement SC-CANC-026 — A cancellation is judged by the notice period the subscriber agreed to
describe('a contract records the notice period it was concluded with', () => {
    const MIGRATION = '1.0-a-contract-records-its-notice-period.postgres.sql';
    const CHECK = 'subscription_contracts_notice_is_days';

    /** The contracts as a database from before the column holds them: one monthly, one yearly. */
    async function contractsWithoutTheirNotice({ rhythms = ['monthly', 'yearly'] } = {}) {
        await freshGround();
        await client.query(
            `ALTER TABLE "subscription_contracts" DROP CONSTRAINT "${CHECK}", ` +
                'DROP COLUMN "cancellationNoticeDays"',
        );
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Kunde GmbH', NOW())`,
        );
        for (const [at, rhythm] of rhythms.entries()) {
            const snapshot = rhythm === null ? {} : { billingCycle: rhythm };
            await client.query(
                'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                    ' "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt", ' +
                    ' "agreedAt") ' +
                    "VALUES ($1, 't-1', 's-1', '{}', NOW(), $2, NOW(), NOW())",
                [`c-${at + 1}`, JSON.stringify(snapshot)],
            );
        }
    }

    /** Runs `fn` with the two numbers set for the session, as the guide's psql line sets them. */
    async function withNotice({ monthly, yearly }, fn) {
        try {
            if (monthly !== undefined) {
                await client.query(`SET saasicat.cancellation_notice_days_monthly = '${monthly}'`);
            }
            if (yearly !== undefined) {
                await client.query(`SET saasicat.cancellation_notice_days_yearly = '${yearly}'`);
            }
            await fn();
        } finally {
            await client.query('ROLLBACK').catch(() => {});
            await client.query('RESET saasicat.cancellation_notice_days_monthly');
            await client.query('RESET saasicat.cancellation_notice_days_yearly');
        }
    }

    const noticeOf = async () =>
        (
            await client.query(
                'SELECT "id", "cancellationNoticeDays" FROM "subscription_contracts" ORDER BY "id"',
            )
        ).rows.map((row) => [row.id, row.cancellationNoticeDays]);
    const theColumnIsThere = async () =>
        (
            await client.query(
                'SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() ' +
                    "AND table_name = 'subscription_contracts' AND column_name = 'cancellationNoticeDays'",
            )
        ).rows.length > 0;

    test('gives each contract the notice period of its rhythm, and comes out with the column required and checked', async () => {
        await contractsWithoutTheirNotice();

        await withNotice({ monthly: 14, yearly: 90 }, async () => {
            await apply(MIGRATION);

            assert.deepEqual(await noticeOf(), [
                ['c-1', 14],
                ['c-2', 90],
            ]);
            for (const [what, value, named] of [
                ['no notice period', 'NULL', 'cancellationNoticeDays'],
                ['less than none', '-1', CHECK],
            ]) {
                await assert.rejects(
                    client.query(
                        'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                            ' "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt", ' +
                            ' "agreedAt", "cancellationNoticeDays") ' +
                            `VALUES ('c-9', 't-1', 's-1', '{}', NOW(), '{}', NOW(), NOW(), ${value})`,
                    ),
                    (error) => String(error.message).includes(named),
                    `a contract with ${what} was let in`,
                );
            }
        });
    });

    test('ends with the shape the reference schema has, nullability and check included', async () => {
        const shapeOf = async () => {
            const { rows } = await client.query(
                'SELECT c.is_nullable, (SELECT pg_get_constraintdef(oid) FROM pg_constraint ' +
                    '  WHERE conname = $1) AS "check" ' +
                    '  FROM information_schema.columns c WHERE c.table_schema = current_schema() ' +
                    "   AND c.table_name = 'subscription_contracts' " +
                    "   AND c.column_name = 'cancellationNoticeDays'",
                [CHECK],
            );
            return [await fingerprint(client), rows];
        };
        await freshGround();
        const shipped = await shapeOf();
        await contractsWithoutTheirNotice();

        await withNotice({ monthly: 14, yearly: 90 }, async () => {
            await apply(MIGRATION);
            await client.query('DELETE FROM "subscription_contracts"');
            await client.query('DELETE FROM "subscribers"');

            assert.deepEqual(await shapeOf(), shipped);
        });
    });

    test('a second run needs neither number, and leaves every contract as the first one did', async () => {
        await contractsWithoutTheirNotice();
        await withNotice({ monthly: 14, yearly: 90 }, () => apply(MIGRATION));
        const first = [await fingerprint(client), await noticeOf()];

        await apply(MIGRATION);

        assert.deepEqual([await fingerprint(client), await noticeOf()], first);
    });

    for (const [what, notice] of [
        ['neither number', {}],
        ['the monthly number alone', { monthly: 14 }],
        ['the yearly number alone', { yearly: 90 }],
    ]) {
        test(`with ${what} set it refuses, saying how to set them, and fills nothing`, async () => {
            await contractsWithoutTheirNotice();

            await withNotice(notice, async () => {
                await assert.rejects(
                    apply(MIGRATION),
                    /Set both numbers tenantBilling\.cancellationNoticeDays names/,
                );
                await client.query('ROLLBACK').catch(() => {});
                assert.equal(
                    await theColumnIsThere(),
                    false,
                    'the refused run left the column behind',
                );
            });
        });
    }

    for (const [what, notice] of [
        ['a fraction of a day', { monthly: '14.5', yearly: 90 }],
        ['less than none', { monthly: 14, yearly: '-1' }],
        ['a word', { monthly: 'fourteen', yearly: 90 }],
    ]) {
        test(`a number that is ${what} stops it, and fills nothing`, async () => {
            await contractsWithoutTheirNotice();

            await withNotice(notice, async () => {
                await assert.rejects(
                    apply(MIGRATION),
                    /each is a whole number of days, at least none/,
                );
                await client.query('ROLLBACK').catch(() => {});
                assert.equal(await theColumnIsThere(), false);
            });
        });
    }

    test('takes as many days as the column holds, the file setting no ceiling', async () => {
        await contractsWithoutTheirNotice();

        await withNotice({ monthly: 1000000, yearly: 2147483647 }, async () => {
            await apply(MIGRATION);

            assert.deepEqual(await noticeOf(), [
                ['c-1', 1000000],
                ['c-2', 2147483647],
            ]);
        });
    });

    test('more days than the column holds stop it, naming the ceiling, and fill nothing', async () => {
        await contractsWithoutTheirNotice();

        await withNotice({ monthly: 14, yearly: '2147483648' }, async () => {
            await assert.rejects(apply(MIGRATION), /a contract records at most 2147483647 days/);
            await client.query('ROLLBACK').catch(() => {});
            assert.equal(await theColumnIsThere(), false);
        });
    });

    test('a contract whose snapshot names no rhythm stops it, named, and nothing is filled', async () => {
        await contractsWithoutTheirNotice({ rhythms: ['monthly', null] });

        await withNotice({ monthly: 14, yearly: 90 }, async () => {
            await assert.rejects(apply(MIGRATION), /The contracts c-2 name no rhythm/);
            await client.query('ROLLBACK').catch(() => {});
            assert.equal(await theColumnIsThere(), false);
        });
    });

    test('a table without contracts needs neither number, and comes out required', async () => {
        await contractsWithoutTheirNotice({ rhythms: [] });

        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() ' +
                "AND table_name = 'subscription_contracts' AND column_name = 'cancellationNoticeDays'",
        );
        assert.deepEqual(rows, [{ is_nullable: 'NO' }]);
    });

    test('a role row-level security hides contracts from stops it, naming the table and the role', async () => {
        await contractsWithoutTheirNotice();
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscription_contracts');
            await become();

            await withNotice({ monthly: 14, yearly: 90 }, async () => {
                await assert.rejects(apply(MIGRATION), refusedFor('subscription_contracts'));
            });

            // The counter-check: the owner of a table whose security is not
            // forced sees every row, and the migration goes through.
            await leave();
            await client.query('ALTER TABLE "subscription_contracts" NO FORCE ROW LEVEL SECURITY');
            await become();
            await withNotice({ monthly: 14, yearly: 90 }, () => apply(MIGRATION));
            await leave();
            assert.deepEqual(await noticeOf(), [
                ['c-1', 14],
                ['c-2', 90],
            ]);
        });
    });
});

// @requirement SC-AUD-016 — Concluding or changing a contract gives the subscriber a confirmation to keep
describe('a contract written before confirmations is due none, and an archived one is kept', () => {
    const ARCHIVE = '1.0-a-contract-confirmation-is-archived.postgres.sql';
    const CONFIRMATION = Buffer.from('%PDF-1.7 the contract as it was confirmed');

    /** A contract row `id`, written with what the table has by then. */
    async function aContract(id) {
        const agreement = await agreementOfAContract();
        await client.query(
            'INSERT INTO "subscription_contracts" ("id", "tenantId", "subscriberId", ' +
                ` "subscriberSnapshot", "effectiveFrom", "priceSnapshot", "updatedAt"${agreement[0]}) ` +
                `VALUES ($1, 't-1', 's-1', '{}', NOW(), '{}', NOW()${agreement[1]})`,
            [id],
        );
    }

    test('a contract no repository wrote is due none, as db push leaves those already there', async () => {
        // The repositories write the flag on every contract they create; the
        // column's default is what `db push` gives the contracts it finds.
        await freshGround();
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await aContract('c-1');

        const { rows } = await client.query(
            'SELECT "confirmationDue" FROM "subscription_contracts"',
        );
        assert.deepEqual(rows, [{ confirmationDue: false }]);
    });

    test('a database from before gains the tables of the confirmations as the fragments declare them', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await client.query('DROP TABLE "contract_confirmation_archive", "contract_confirmations"');

        await apply(ARCHIVE);
        await apply(ARCHIVE);
        // The column a later file adds to the table this one creates.
        await apply('1.0-the-test-operation-is-recorded.postgres.sql');

        assert.equal(await fingerprint(client), reference);
    });

    /** The reference schema with the archive's triggers, run `runs` times, and one archived file. */
    async function anArchivedConfirmation({ runs = 1 } = {}) {
        await freshGround();
        for (let run = 0; run < runs; run += 1) await apply(ARCHIVE);
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await aContract('c-1');
        await client.query(
            `INSERT INTO "contract_confirmation_archive"
                 ("contractId", "checksum", "mediaType", "fileName", "content", "archivedAt")
             VALUES ('c-1', $1, 'application/pdf', 'contract-c-1.pdf', $2, now())`,
            ['a'.repeat(64), CONFIRMATION],
        );
    }

    for (const [what, statement] of [
        ['an update of the file', `UPDATE "contract_confirmation_archive" SET "content" = '\\x00'`],
        ['a delete', 'DELETE FROM "contract_confirmation_archive"'],
        ['a truncate', 'TRUNCATE "contract_confirmation_archive"'],
        ['a truncate cascading from the contracts', 'TRUNCATE "subscription_contracts" CASCADE'],
    ]) {
        test(`an archived confirmation refuses ${what}, and stays`, async () => {
            await anArchivedConfirmation();

            const error = await refusalOf(statement);

            assert.equal(error.code, '23001');
            assert.match(
                error.message,
                /An archived contract confirmation is kept as it was archived/,
            );
            const { rows } = await client.query(
                'SELECT "content" FROM "contract_confirmation_archive"',
            );
            assert.deepEqual(
                rows.map((row) => Buffer.from(row.content).toString()),
                [CONFIRMATION.toString()],
            );
        });
    }

    test('an archived confirmation still refuses a delete after the migration ran a second time', async () => {
        await anArchivedConfirmation({ runs: 2 });

        const error = await refusalOf('DELETE FROM "contract_confirmation_archive"');

        assert.equal(error.code, '23001');
    });
});

describe("a tenant's deletion is recorded with its subscriber", () => {
    // The migration creates the three tables of a deletion's record. The
    // second-run suite runs it on the reference schema, where they are already
    // there, and its fingerprint sees columns and indexes but not the checks;
    // these start from a database without them, and hold both the checks the
    // migration adds and the ones the constraints add to the reference schema.

    const MIGRATION = '1.0-a-tenant-deletion-is-recorded.postgres.sql';
    const TABLES = [
        'subscriber_tenant_deletion_counts',
        'subscriber_tenant_deletion_stores',
        'subscriber_tenant_deletions',
    ];

    async function beforeTheMigration() {
        await freshGround();
        // The resumptions came later, with a migration of their own, and point
        // at the deletions.
        await client.query('DROP TABLE "subscriber_tenant_deletion_resumptions"');
        await client.query(`DROP TABLE ${TABLES.map((table) => `"${table}"`).join(', ')}`);
    }

    /** Subscriber `s-1` with the deletion `d-1` of tenant `t-1`, and its store `data`. */
    async function aDeletion() {
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await client.query(
            'INSERT INTO "subscriber_tenant_deletions" ("id", "tenantId", "subscriberId", ' +
                '"subscriptionId", "subscriptionEndId", "deletesOn", "exportOfferedFrom", ' +
                '"exportBlockedBySuspension", "startedAt") ' +
                "VALUES ('d-1', 't-1', 's-1', 'sub-1', 'end-1', '2026-12-01', NOW(), false, NOW())",
        );
        await client.query(
            'INSERT INTO "subscriber_tenant_deletion_stores" ("id", "deletionId", "store", "position") ' +
                "VALUES ('st-1', 'd-1', 'data', 0)",
        );
    }

    const aCount = (id, kind, store, category, count, labels) =>
        client.query(
            'INSERT INTO "subscriber_tenant_deletion_counts" ' +
                '("id", "deletionId", "kind", "store", "category", "count", "labels") ' +
                "VALUES ($1, 'd-1', $2, $3, $4, $5, $6)",
            [id, kind, store, category, count, labels === null ? null : JSON.stringify(labels)],
        );
    const RECEIPTS = { en: 'Receipts', de: 'Belege' };

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);
        await apply(DELETION_MOVED_MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    const grounds = [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the tables from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ];

    for (const [ground, prepare] of grounds) {
        test(`a store's count and what the tenant keeps go in ${ground}`, async () => {
            await prepare();
            await aDeletion();

            await aCount('c-1', 'erased', 'data', 'notes', 12, null);
            await aCount('c-2', 'kept', null, 'receipts', 42, RECEIPTS);

            const { rows } = await client.query(
                'SELECT "kind", "store", "category", "count", "labels" ' +
                    'FROM "subscriber_tenant_deletion_counts" ORDER BY "id"',
            );
            assert.deepEqual(rows, [
                { kind: 'erased', store: 'data', category: 'notes', count: 12, labels: null },
                { kind: 'kept', store: null, category: 'receipts', count: 42, labels: RECEIPTS },
            ]);
        });

        test(`the one halt a deletion keeps goes in ${ground}`, async () => {
            await prepare();
            await aDeletion();

            await client.query(
                `UPDATE "subscriber_tenant_deletions" SET "halt" = 'commercial-record-lost'`,
            );

            const { rows } = await client.query('SELECT "halt" FROM "subscriber_tenant_deletions"');
            assert.deepEqual(rows, [{ halt: 'commercial-record-lost' }]);
        });

        for (const [what, write, refusedBy] of [
            [
                'a halt the platform does not keep',
                `UPDATE "subscriber_tenant_deletions" SET "halt" = 'installation-unmarked'`,
                'subscriber_tenant_deletions_known_halt',
            ],
            [
                'a halt said before the deletion has a record',
                `UPDATE "subscriber_tenant_deletions" SET "halt" = 'no-subscriber'`,
                'subscriber_tenant_deletions_known_halt',
            ],
            [
                'fewer attempts than none',
                'UPDATE "subscriber_tenant_deletions" SET "attempts" = -1',
                'subscriber_tenant_deletions_attempts_are_counted',
            ],
            [
                'a place before the first',
                'UPDATE "subscriber_tenant_deletion_stores" SET "position" = -1',
                'subscriber_tenant_deletion_stores_position_is_a_place',
            ],
            [
                'a count of another kind',
                () => aCount('c-1', 'moved', null, 'notes', 1, null),
                'subscriber_tenant_deletion_counts_known_kind',
            ],
            [
                'an erased count without its store',
                () => aCount('c-1', 'erased', null, 'notes', 1, null),
                'subscriber_tenant_deletion_counts_erased_names_its_store',
            ],
            [
                'a kept count that names a store',
                () => aCount('c-1', 'kept', 'data', 'receipts', 1, RECEIPTS),
                'subscriber_tenant_deletion_counts_erased_names_its_store',
            ],
            [
                'a kept count without its words',
                () => aCount('c-1', 'kept', null, 'receipts', 1, null),
                'subscriber_tenant_deletion_counts_kept_carries_its_words',
            ],
            [
                'an erased count with words',
                () => aCount('c-1', 'erased', 'data', 'notes', 1, RECEIPTS),
                'subscriber_tenant_deletion_counts_kept_carries_its_words',
            ],
            [
                'fewer things than none',
                () => aCount('c-1', 'erased', 'data', 'notes', -1, null),
                'subscriber_tenant_deletion_counts_count_is_a_number_of_things',
            ],
            [
                'a kept category told twice',
                async () => {
                    await aCount('c-1', 'kept', null, 'receipts', 1, RECEIPTS);
                    await aCount('c-2', 'kept', null, 'receipts', 2, RECEIPTS);
                },
                'subscriber_tenant_deletion_counts_kept_once_per_category',
            ],
            [
                "a store's category counted twice",
                async () => {
                    await aCount('c-1', 'erased', 'data', 'notes', 1, null);
                    await aCount('c-2', 'erased', 'data', 'notes', 2, null);
                },
                'subscriber_tenant_deletion_counts_deletionId_kind_store_cat_key',
            ],
            [
                'a second deletion of the same tenant',
                'INSERT INTO "subscriber_tenant_deletions" ("id", "tenantId", "subscriberId", ' +
                    '"subscriptionId", "subscriptionEndId", "deletesOn", "exportOfferedFrom", ' +
                    '"exportBlockedBySuspension", "startedAt") ' +
                    "VALUES ('d-2', 't-1', 's-1', 'sub-2', 'end-2', '2026-12-02', NOW(), false, NOW())",
                'subscriber_tenant_deletions_tenantId_key',
            ],
            [
                'deleting the subscriber that keeps it',
                `DELETE FROM "subscribers" WHERE "id" = 's-1'`,
                'subscriber_tenant_deletions_subscriberId_fkey',
            ],
        ]) {
            test(`${what} is refused ${ground}`, async () => {
                await prepare();
                await aDeletion();

                const error = await (typeof write === 'string'
                    ? refusalOf(write)
                    : write().then(
                          () => assert.fail(`${what} was not refused`),
                          (refused) => refused,
                      ));

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }
    }

    test('an installation without subscribers is left without them, and runs through', async () => {
        await freshGround();
        await client.query(
            `DROP TABLE ${TABLES.map((table) => `"${table}"`).join(', ')}, "subscribers" CASCADE`,
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_tenant_deletions') AS deletions`,
        );
        assert.deepEqual(rows, [{ deletions: null }]);
    });
});

describe('what held a deletion past its day is kept, and what the operator did with it', () => {
    // The migration gives both tables a moment and a list of holds, the record
    // the operator's own deletion, and their word after each halt a table of
    // its own. The second-run suite runs it on the reference schema, where they are already
    // there, and its fingerprint sees no checks; these start from tables
    // without the columns and the checks, with the rows an installation has.

    const MIGRATION = DELETION_MOVED_MIGRATION;
    const CONSTRAINTS = 'constraints.postgres.sql';
    const RESUMPTIONS = 'subscriber_tenant_deletion_resumptions';
    const PAIRS = [
        {
            table: 'subscription_ends',
            from: 'deletionHeldFrom',
            by: 'deletionHeldBy',
            checks: 'subscription_ends_deletion_held',
        },
        {
            table: 'subscriber_tenant_deletions',
            from: 'heldFrom',
            by: 'heldBy',
            checks: 'subscriber_tenant_deletions_held',
        },
    ];

    /** What the record gained beside the hold: the operator's own deletion. */
    const BY_HAND = ['operatorCategory', 'operatorReason', 'operatorConfirmedAt'];

    async function beforeTheMigration() {
        await freshGround();
        for (const { table, from, by } of PAIRS) {
            await client.query(`ALTER TABLE "${table}" DROP COLUMN "${from}", DROP COLUMN "${by}"`);
        }
        await client.query(
            'ALTER TABLE "subscriber_tenant_deletions" ' +
                BY_HAND.map((column) => `DROP COLUMN "${column}"`).join(', '),
        );
        await client.query(`DROP TABLE "${RESUMPTIONS}"`);
    }

    /** An end and a deletion's record, written as by an application that knows none of the columns. */
    async function anEndAndADeletion() {
        await client.query(
            'INSERT INTO "subscription_ends" ("id", "tenantId", "subscriptionId", "endsAt", ' +
                '"deletesOn", "recordedAt", "recordedBy") ' +
                "VALUES ('end-1', 't-1', 'sub-1', NOW(), '2026-12-01', NOW(), 'job:x')",
        );
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await client.query(
            'INSERT INTO "subscriber_tenant_deletions" ("id", "tenantId", "subscriberId", ' +
                '"subscriptionId", "subscriptionEndId", "deletesOn", "exportOfferedFrom", ' +
                '"exportBlockedBySuspension", "startedAt") ' +
                "VALUES ('d-1', 't-1', 's-1', 'sub-1', 'end-1', '2026-12-01', NOW(), false, NOW())",
        );
    }

    const heldIn = async ({ table, from, by }) =>
        (await client.query(`SELECT "${from}" AS "from", "${by}" AS "by" FROM "${table}"`)).rows;

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    // The fingerprint sees no checks, no foreign key and no column that may be
    // empty. A kind of reason the migration left out would refuse a deletion on
    // a migrated installation alone.
    test('a database from before ends up with the constraints of the reference schema, word for word', async () => {
        const tables = [...PAIRS.map(({ table }) => table), RESUMPTIONS];
        const constraints = async () => {
            const named = await client.query(
                'SELECT conname, pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c ' +
                    'JOIN pg_class t ON t.oid = c.conrelid WHERE t.relname = ANY ($1) ORDER BY conname',
                [tables],
            );
            const columns = await client.query(
                'SELECT table_name, column_name, is_nullable FROM information_schema.columns ' +
                    'WHERE table_schema = current_schema() AND table_name = ANY ($1) ' +
                    'ORDER BY table_name, column_name',
                [tables],
            );
            return { named: named.rows, columns: columns.rows };
        };
        await freshGround();
        const reference = await constraints();
        await beforeTheMigration();
        const before = await constraints();
        assert.ok(before.named.length < reference.named.length, 'nothing went with the columns');

        await apply(MIGRATION);

        assert.deepEqual(await constraints(), reference);
    });

    test('a row from before was held by nothing, and a second run leaves one held since as it was', async () => {
        await beforeTheMigration();
        await anEndAndADeletion();

        await apply(MIGRATION);

        for (const pair of PAIRS) {
            assert.deepEqual(await heldIn(pair), [{ from: null, by: [] }], pair.table);
            await client.query(
                `UPDATE "${pair.table}" SET "${pair.from}" = '2026-12-01', "${pair.by}" = '{pilot}'`,
            );
        }
        const held = await Promise.all(PAIRS.map(heldIn));
        await apply(MIGRATION);
        assert.deepEqual(await Promise.all(PAIRS.map(heldIn)), held);
    });

    // @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
    test('checks that know no change of plan are widened by the constraints, and the migration run again keeps them wide and the row as it was', async () => {
        await freshGround();
        await anEndAndADeletion();
        for (const { table, by, checks } of PAIRS) {
            await client.query(
                `ALTER TABLE "${table}" DROP CONSTRAINT ${checks}_by_the_platform, ` +
                    `ADD CONSTRAINT ${checks}_by_the_platform ` +
                    `CHECK ("${by}" <@ ARRAY['pilot', 'suspended']::TEXT[])`,
            );
        }
        const hold = ({ table, from, by }) =>
            `UPDATE "${table}" SET "${from}" = '2026-12-01', "${by}" = '{plan-change-due}'`;
        for (const pair of PAIRS) {
            const error = await refusalOf(hold(pair));
            assert.equal(error.constraint, `${pair.checks}_by_the_platform`, 'the premise');
        }

        await apply(CONSTRAINTS);
        await apply(CONSTRAINTS);

        for (const pair of PAIRS) await client.query(hold(pair));
        const held = await Promise.all(PAIRS.map(heldIn));
        assert.deepEqual(
            held.map(([{ by }]) => by),
            [['plan-change-due'], ['plan-change-due']],
        );
        await apply(MIGRATION);
        await apply(CONSTRAINTS);
        assert.deepEqual(await Promise.all(PAIRS.map(heldIn)), held);
        for (const pair of PAIRS) await client.query(hold(pair));
    });

    const grounds = [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the columns from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ];

    for (const [ground, prepare] of grounds) {
        for (const pair of PAIRS) {
            const { table, from, by, checks } = pair;

            test(`${table}: an application that knows no hold goes on writing ${ground}`, async () => {
                await prepare();
                await anEndAndADeletion();
                assert.deepEqual(await heldIn(pair), [{ from: null, by: [] }]);
                // A client that names every column writes a list it has none for as null.
                await client.query(`UPDATE "${table}" SET "${by}" = NULL`);
                assert.deepEqual(await heldIn(pair), [{ from: null, by: null }]);
            });

            for (const [what, columns, refusedBy] of [
                ['a moment without a hold', `"${from}" = NOW()`, 'is_whole'],
                ['a moment with no list at all', `"${from}" = NOW(), "${by}" = NULL`, 'is_whole'],
                ['a hold without its moment', `"${by}" = '{pilot}'`, 'is_whole'],
                [
                    "a hold that is not the platform's own",
                    `"${from}" = NOW(), "${by}" = '{no-subscriber}'`,
                    'by_the_platform',
                ],
                [
                    "a hold that is not the platform's own beside one that is",
                    `"${from}" = NOW(), "${by}" = '{pilot,no-subscriber}'`,
                    'by_the_platform',
                ],
                [
                    'a hold of nothing',
                    `"${from}" = NOW(), "${by}" = ARRAY[NULL]::TEXT[]`,
                    'by_the_platform',
                ],
            ]) {
                test(`${table}: ${what} is refused ${ground}`, async () => {
                    await prepare();
                    await anEndAndADeletion();

                    const error = await refusalOf(`UPDATE "${table}" SET ${columns}`);

                    assert.equal(error.constraint, `${checks}_${refusedBy}`, error.message);
                });
            }
        }
    }

    /** A deletion by the operator, as the record keeps it. */
    const OPERATORS =
        '"operatorCategory" = \'due\', "operatorReason" = \'The pilot is over\', ' +
        '"operatorConfirmedAt" = NOW()';
    const A_LOSS = { reason: "'Agreed'", counts: `'{"invoices": 0}'` };
    /** A resumption of the deletion at `position`, with the loss accepted given, in SQL. */
    const resumption = (position, { reason = 'NULL', counts = 'NULL' } = {}) =>
        `INSERT INTO "${RESUMPTIONS}" ("id", "deletionId", "position", "resumedAt", ` +
        `"lossAcceptedReason", "commercialAccepted") ` +
        `VALUES ('r' || ${position}, 'd-1', ${position}, NOW(), ${reason}, ${counts})`;
    /** What each reason is refused at; an emoji is one character and two units of UTF-16. */
    const REASONS_REFUSED = [
        ['empty', "''"],
        ['of nothing but spaces', "E' \\t\\n'"],
        ['one letter too long', "repeat('a', 501)"],
        ['one emoji too long', "repeat(U&'\\+01F5D1', 501)"],
    ];
    const onTheRecord = (columns) => `UPDATE "subscriber_tenant_deletions" SET ${columns}`;
    const BY_HAND_REFUSED = [
        ...BY_HAND.map((column) => [
            `the operator's deletion without ${column}`,
            onTheRecord(`${OPERATORS}; ${onTheRecord(`"${column}" = NULL`)}`),
            'subscriber_tenant_deletions_operator_is_whole',
        ]),
        [
            'a kind of reason there is none of',
            onTheRecord(OPERATORS.replace("'due'", "'cleanup'")),
            'subscriber_tenant_deletions_known_operator_category',
        ],
        ...REASONS_REFUSED.map(([what, reason]) => [
            `the operator's reason ${what}`,
            onTheRecord(OPERATORS.replace("'The pilot is over'", reason)),
            'subscriber_tenant_deletions_operator_reason_is_written',
        ]),
        [
            'a loss accepted without its reason',
            resumption(0, { counts: A_LOSS.counts }),
            `${RESUMPTIONS}_loss_accepted_is_whole`,
        ],
        [
            'a loss accepted without its counts',
            resumption(0, { reason: A_LOSS.reason }),
            `${RESUMPTIONS}_loss_accepted_is_whole`,
        ],
        [
            'a loss accepted with counts of JSON null',
            resumption(0, { ...A_LOSS, counts: "'null'" }),
            `${RESUMPTIONS}_loss_accepted_is_whole`,
        ],
        ...REASONS_REFUSED.map(([what, reason]) => [
            `a reason for accepting a loss ${what}`,
            resumption(0, { ...A_LOSS, reason }),
            `${RESUMPTIONS}_loss_reason_is_written`,
        ]),
        ['a place before the first', resumption(-1), `${RESUMPTIONS}_position_is_a_place`],
        [
            'a place taken already',
            `${resumption(0)}; ${resumption(0).replace("'r' ||", "'again' ||")}`,
            `${RESUMPTIONS}_deletionId_position_key`,
        ],
        [
            'deleting a deletion from under its resumption',
            `${resumption(0)}; DELETE FROM "subscriber_tenant_deletions"`,
            `${RESUMPTIONS}_deletionId_fkey`,
        ],
    ];

    for (const [ground, prepare] of grounds) {
        test(`the operator's deletion, and what they resumed with, are kept whole ${ground}`, async () => {
            await prepare();
            await anEndAndADeletion();

            await client.query(onTheRecord(OPERATORS));
            await client.query(resumption(0));
            await client.query(resumption(1, A_LOSS));
            for (const [n, reason] of [
                "repeat('a', 500)",
                "repeat(U&'\\+01F5D1', 500)",
            ].entries()) {
                await client.query(onTheRecord(OPERATORS.replace("'The pilot is over'", reason)));
                await client.query(resumption(2 + n, { ...A_LOSS, reason }));
            }
        });

        for (const [what, statements, refusedBy] of BY_HAND_REFUSED) {
            test(`${what} is refused ${ground}`, async () => {
                await prepare();
                await anEndAndADeletion();

                const error = await refusalOf(statements);

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }
    }

    for (const [missing, present] of [
        [PAIRS[0], PAIRS[1]],
        [PAIRS[1], PAIRS[0]],
    ]) {
        test(`an installation without ${missing.table} still gains the columns on ${present.table}`, async () => {
            await beforeTheMigration();
            await client.query(`DROP TABLE "${missing.table}" CASCADE`);

            await apply(MIGRATION);
            await apply(MIGRATION);

            const { rows } = await client.query(
                'SELECT table_name, column_name FROM information_schema.columns ' +
                    'WHERE table_schema = current_schema() AND column_name = ANY($1)',
                [PAIRS.map(({ from }) => from)],
            );
            assert.deepEqual(rows, [{ table_name: present.table, column_name: present.from }]);
            const { rows: made } = await client.query('SELECT to_regclass($1) AS name', [
                RESUMPTIONS,
            ]);
            assert.equal(
                made[0].name !== null,
                present.table === 'subscriber_tenant_deletions',
                'the resumptions come with the deletions they point at',
            );
        });
    }
});

describe('a notice keeps how many it went to', () => {
    // The migration gives the notices the number of their recipients, and the
    // ends and the notices the indexes a deletion reads them by. A deleted
    // tenant's notices keep the number once their recipients are forgotten,
    // and a second run must not count the emptied list again.

    const MIGRATION = '1.0-the-ends-are-read-by-day-and-the-notices-by-tenant.postgres.sql';

    async function beforeTheMigration() {
        await freshGround();
        await client.query('DROP INDEX "subscription_ends_deletesOn_idx"');
        await client.query('DROP INDEX "subscription_notices_tenantId_idx"');
        await client.query(
            'ALTER TABLE "subscription_notices" DROP COLUMN "recipientCount", ' +
                'DROP COLUMN "recipientsForgottenAt"',
        );
    }

    /** A notice `id` of tenant `t-1`; delivered to `recipients` where they are given. */
    const aNotice = (id, recipients) =>
        client.query(
            'INSERT INTO "subscription_notices" ("id", "tenantId", "subscriptionId", "kind", ' +
                '"subject", "content", "deliveredAt", "recipients", "channel") ' +
                "VALUES ($1, 't-1', 'sub-1', 'deletion-reminder', $1, '{}', $2, $3, $4)",
            recipients === null
                ? [id, null, null, null]
                : [id, new Date(), JSON.stringify(recipients), 'email'],
        );

    const countsOf = async () =>
        (
            await client.query(
                'SELECT "id", "recipientCount" FROM "subscription_notices" ORDER BY "id"',
            )
        ).rows.map((row) => [row.id, row.recipientCount]);

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    test('a notice delivered before counts its recipients, and one not delivered counts none', async () => {
        await beforeTheMigration();
        await aNotice('n-1', ['admin@example.test', 'owner@example.test']);
        await aNotice('n-2', []);
        await aNotice('n-3', null);

        await apply(MIGRATION);

        assert.deepEqual(await countsOf(), [
            ['n-1', 2],
            ['n-2', 0],
            ['n-3', null],
        ]);
    });

    test('a second run keeps the number of a notice whose recipients were forgotten', async () => {
        await beforeTheMigration();
        await aNotice('n-1', ['admin@example.test', 'owner@example.test']);
        await apply(MIGRATION);
        await client.query(
            `UPDATE "subscription_notices" SET "recipients" = '[]', "recipientsForgottenAt" = NOW()`,
        );

        await apply(MIGRATION);

        assert.deepEqual(await countsOf(), [['n-1', 2]]);
    });

    test('an installation without notices and ends is left without them, and runs through', async () => {
        await freshGround();
        await client.query('DROP TABLE "subscription_notices", "subscription_ends"');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_notices') AS notices, ` +
                `to_regclass('subscription_ends') AS ends`,
        );
        assert.deepEqual(rows, [{ notices: null, ends: null }]);
    });
});

describe('an installation mark says how the installation operates, and an older one is live', () => {
    // The migration adds the operation to a table that may already hold the
    // mark, written before marks said whether the installation is a test. A
    // test operation is always the operator's deliberate step, so that mark
    // reads as live.
    const MIGRATION = '1.0-the-installation-is-marked.postgres.sql';

    /** The reference schema with the mark's table in the shape before the operation. */
    async function beforeTheOperation() {
        await freshGround();
        await client.query('ALTER TABLE "installation_marks" DROP COLUMN "testOperation"');
    }

    test('a mark that stood before the migration is live, after one run and after two', async () => {
        await beforeTheOperation();
        await client.query(
            'INSERT INTO "installation_marks" ("identifier", "markedAt", "markedBy") ' +
                "VALUES ('PROD', NOW(), 'cli:ops@example.com:host')",
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "identifier", "testOperation" FROM "installation_marks"',
        );
        assert.deepEqual(rows, [{ identifier: 'PROD', testOperation: false }]);
    });

    test('a database from before gains the column as the fragments declare it', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await client.query('ALTER TABLE "installation_marks" DROP COLUMN "testOperation"');

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    test('a test operation stays one when the migration runs again', async () => {
        await freshGround();
        await client.query(
            'INSERT INTO "installation_marks" ("identifier", "testOperation", "markedAt", "markedBy") ' +
                "VALUES ('INT', true, NOW(), 'cli:ops@example.com:host')",
        );

        await apply(MIGRATION);

        const { rows } = await client.query('SELECT "testOperation" FROM "installation_marks"');
        assert.deepEqual(rows, [{ testOperation: true }]);
    });
});

describe('an invoice records whether it was issued in a test operation, and an older one is live', () => {
    // The migration gives an invoice the operation it was issued in. An
    // invoice issued before was issued by a release that marked no document as
    // a test, so it reads as live.
    const MIGRATION = '1.0-the-test-operation-is-recorded.postgres.sql';

    /** The reference schema with the invoices' table in the shape before the operation. */
    async function beforeTheOperation() {
        await freshGround();
        await client.query('ALTER TABLE "subscription_invoices" DROP COLUMN "testOperation"');
    }

    test('a database from before gains the column as the fragments declare it', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheOperation();
        assert.notEqual(await fingerprint(client), reference, 'nothing was taken out');

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    test('an invoice issued before the migration is live, after one run and after two', async () => {
        await beforeTheOperation();
        await anIssuedInvoice();

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "number", "testOperation" FROM "subscription_invoices"',
        );
        assert.deepEqual(rows, [{ number: 'AHP-2026-000001', testOperation: false }]);
    });

    test('a second run leaves an invoice issued in between as a test as it was written', async () => {
        await beforeTheOperation();
        await apply(MIGRATION);
        await anIssuedInvoice();
        await client.query('UPDATE "subscription_invoices" SET "testOperation" = true');

        await apply(MIGRATION);

        const { rows } = await client.query('SELECT "testOperation" FROM "subscription_invoices"');
        assert.deepEqual(rows, [{ testOperation: true }]);
    });

    test('an installation without invoices is left without them, and runs through', async () => {
        await freshGround();
        await client.query('DROP TABLE "subscription_invoices" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscription_invoices') AS invoices`,
        );
        assert.deepEqual(rows, [{ invoices: null }]);
    });
});

describe('a confirmation records whether it was made in a test operation, and an older one is live', () => {
    // The migration gives a confirmation the operation it was first rendered
    // in. One rendered before was made by a release that marked no document as
    // a test, so it reads as live.
    const MIGRATION = '1.0-the-test-operation-is-recorded.postgres.sql';

    /** The reference schema with the confirmations' table in the shape before the operation. */
    async function beforeTheOperation() {
        await freshGround();
        await client.query('ALTER TABLE "contract_confirmations" DROP COLUMN "testOperation"');
    }

    /** The rendered confirmation of the contract `anIssuedInvoice` writes, as the table has it by then. */
    async function aRenderedConfirmation() {
        await anIssuedInvoice();
        await client.query(
            `INSERT INTO "contract_confirmations"
                 ("contractId", "checksum", "mediaType", "fileName", "size", "renderedAt")
             VALUES ('c-1', $1, 'application/pdf', 'contract-c-1.pdf', 2048, now())`,
            ['a'.repeat(64)],
        );
    }

    /** How many `testOperation` columns `table` has. */
    async function operationColumnsOf(table) {
        const { rows } = await client.query(
            'SELECT count(*)::int AS columns FROM information_schema.columns ' +
                "WHERE table_schema = current_schema() AND table_name = $1 AND column_name = 'testOperation'",
            [table],
        );
        return rows[0].columns;
    }

    test('a database from before gains the column as the fragments declare it', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheOperation();
        assert.notEqual(await fingerprint(client), reference, 'nothing was taken out');

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    test('a confirmation rendered before the migration is live, after one run and after two', async () => {
        await beforeTheOperation();
        await aRenderedConfirmation();

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            'SELECT "contractId", "testOperation" FROM "contract_confirmations"',
        );
        assert.deepEqual(rows, [{ contractId: 'c-1', testOperation: false }]);
    });

    test('a second run leaves a confirmation rendered in between as a test as it was written', async () => {
        await beforeTheOperation();
        await apply(MIGRATION);
        await aRenderedConfirmation();
        await client.query('UPDATE "contract_confirmations" SET "testOperation" = true');

        await apply(MIGRATION);

        const { rows } = await client.query('SELECT "testOperation" FROM "contract_confirmations"');
        assert.deepEqual(rows, [{ testOperation: true }]);
    });

    test('an installation without confirmations still gains the column on its invoices, and runs through', async () => {
        await freshGround();
        await client.query('DROP TABLE "contract_confirmation_archive", "contract_confirmations"');
        await client.query('ALTER TABLE "subscription_invoices" DROP COLUMN "testOperation"');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('contract_confirmations') AS confirmations`,
        );
        assert.deepEqual(rows, [{ confirmations: null }]);
        assert.equal(await operationColumnsOf('subscription_invoices'), 1);
    });

    test('an installation without invoices still gains the column on its confirmations', async () => {
        await beforeTheOperation();
        await client.query('DROP TABLE "subscription_invoices" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await operationColumnsOf('contract_confirmations'), 1);
    });
});

// A payment recorded before it kept the end of its reversal period is given
// one by the migration. The file knows neither the payment method nor the
// installation's zone, so it writes an end that is never before the one the
// rule would have decided — the longest period, counted from the start of the
// payment's day in UTC with two days to spare — and a second run leaves every
// end where it was.
describe('a payment recorded before it knew how long it can be reversed', () => {
    const MIGRATION = REVERSAL_END_MIGRATION;

    /** The reference schema as it was before the column, with payments recorded at `moments`. */
    async function beforeTheColumn(moments) {
        await freshGround();
        await client.query('ALTER TABLE "subscriber_payments" DROP COLUMN "reversibleUntil"');
        // A payment needs a subscriber, an invoice and an attempt before it,
        // and whose payment it is is not what is asked here: the foreign keys
        // are not checked for these inserts.
        await client.query("SET session_replication_role = 'replica'");
        try {
            for (const [index, at] of moments.entries()) {
                await client.query(
                    `INSERT INTO "subscriber_payments"
                         ("id", "subscriberId", "tenantId", "invoiceId", "collectionId",
                          "gatewayAccount", "provider", "gatewayRef", "amount", "currency",
                          "recordedAt")
                     VALUES ($1, 's-1', 't-1', 'invoice-1', 'attempt-1', 'main', 'stripe', $2,
                             58.31, 'EUR', $3::timestamp)`,
                    [`payment-${index}`, `pi_${index}`, at],
                );
            }
        } finally {
            await client.query("SET session_replication_role = 'origin'");
        }
    }

    const endsOf = async () => {
        const { rows } = await client.query(
            `SELECT "id", to_char("reversibleUntil", 'YYYY-MM-DD"T"HH24:MI:SS') AS "end"
               FROM "subscriber_payments" ORDER BY "id"`,
        );
        return rows.map((row) => [row.id, row.end]);
    };

    const isRequired = async () => {
        const { rows } = await client.query(
            `SELECT is_nullable FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'subscriber_payments'
                AND column_name = 'reversibleUntil'`,
        );
        return rows[0]?.is_nullable === 'NO';
    };

    test('is given 399 days from the start of its day in UTC, and the column comes out required', async () => {
        await beforeTheColumn(['2026-02-01 05:30:00', '2026-07-01 22:30:00.250']);

        await apply(MIGRATION);

        assert.deepEqual(await endsOf(), [
            ['payment-0', '2027-03-07T00:00:00'],
            ['payment-1', '2027-08-04T00:00:00'],
        ]);
        assert.equal(await isRequired(), true);
    });

    test('where the rule ends latest against it — half past midnight in Berlin — it is an hour later still', async () => {
        // 23:30 UTC on 2 November 2026 is 00:30 on the 3rd in Berlin. A direct
        // debit recorded then keeps 397 days there: through 5 December 2027,
        // which ends at 23:00 UTC that day.
        await beforeTheColumn(['2026-11-02 23:30:00']);

        await apply(MIGRATION);

        assert.deepEqual(await endsOf(), [['payment-0', '2027-12-06T00:00:00']]);
    });

    test('a second run leaves every end where it was, a payment recorded in between with its own included', async () => {
        await beforeTheColumn(['2026-02-01 05:30:00']);
        await apply(MIGRATION);
        await client.query("SET session_replication_role = 'replica'");
        try {
            await client.query(
                `INSERT INTO "subscriber_payments"
                     ("id", "subscriberId", "tenantId", "invoiceId", "collectionId",
                      "gatewayAccount", "provider", "gatewayRef", "amount", "currency",
                      "recordedAt", "reversibleUntil")
                 VALUES ('payment-new', 's-1', 't-1', 'invoice-1', 'attempt-1', 'main', 'stripe',
                         'pi_new', 58.31, 'EUR', '2026-03-01 10:00:00', '2026-06-29 22:00:00')`,
            );
        } finally {
            await client.query("SET session_replication_role = 'origin'");
        }
        const before = await endsOf();

        await apply(MIGRATION);

        assert.deepEqual(await endsOf(), before);
        assert.deepEqual(before, [
            ['payment-0', '2027-03-07T00:00:00'],
            ['payment-new', '2026-06-29T22:00:00'],
        ]);
    });

    // What a payment recorded from now on keeps: midnight after the last of
    // its days, counted in the installation's zone from the day it was
    // recorded on there. Asked of the database, which knows every zone.
    const ruleFor = (zone) =>
        `((date_trunc('day', ("recordedAt" AT TIME ZONE 'UTC') AT TIME ZONE '${zone}')
            + interval '398 days') AT TIME ZONE '${zone}') AT TIME ZONE 'UTC'`;

    for (const zone of ['Europe/Berlin', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        test(`is never given an earlier end than a payment recorded in ${zone} would keep, and at most two days more`, async () => {
            // The first and the last minute of a day in UTC, noon, and both
            // sides of the hours in which the zones' days begin.
            await beforeTheColumn([
                '2026-02-01 00:00:00',
                '2026-02-01 23:59:59.999',
                '2026-02-01 12:00:00',
                '2026-02-01 09:59:59.999',
                '2026-02-01 10:00:00',
                '2026-02-01 10:59:59.999',
                '2026-02-01 11:00:00',
                '2026-02-01 14:59:59.999',
                '2026-02-01 15:00:00',
                '2026-02-01 22:59:59.999',
                '2026-02-01 23:00:00',
                // Recorded in summer time, where a zone has one.
                '2026-07-01 21:59:59.999',
                '2026-07-01 22:00:00',
            ]);

            await apply(MIGRATION);

            const { rows } = await client.query(
                `SELECT "id",
                        "reversibleUntil" >= ${ruleFor(zone)} AS "notEarlier",
                        "reversibleUntil" - ${ruleFor(zone)} <= interval '2 days' AS "atMostTwoDaysMore"
                   FROM "subscriber_payments" ORDER BY "id"`,
            );
            assert.equal(rows.length, 13);
            assert.deepEqual(
                rows.filter((row) => !row.notEarlier || !row.atMostTwoDaysMore),
                [],
            );
        });
    }

    test('a table whose rows the role cannot all see stops it, and nothing is filled', async () => {
        await beforeTheColumn(['2026-02-01 05:30:00']);
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscriber_payments');
            await become();
            await assert.rejects(() => apply(MIGRATION), refusedFor('subscriber_payments'));
            await client.query('ROLLBACK').catch(() => {});
            await leave();
        });

        // The file is one transaction: the column it added went with it.
        const { rows } = await client.query(
            `SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'subscriber_payments'
                AND column_name = 'reversibleUntil'`,
        );
        assert.deepEqual(rows, []);
    });

    test('once the column is required, a second run asks nothing of that role', async () => {
        await beforeTheColumn(['2026-02-01 05:30:00']);
        await apply(MIGRATION);
        await asOwningRole(async ({ become, leave }) => {
            await forceRowLevelSecurity('subscriber_payments');
            await become();
            await apply(MIGRATION);
            await leave();
            assert.equal(await isRequired(), true);
        });
    });

    test('a payment that already carries an end keeps it, where the column was there and not required', async () => {
        await beforeTheColumn(['2026-02-01 05:30:00', '2026-02-02 05:30:00']);
        await client.query(
            'ALTER TABLE "subscriber_payments" ADD COLUMN "reversibleUntil" TIMESTAMP(3)',
        );
        await client.query(
            `UPDATE "subscriber_payments" SET "reversibleUntil" = '2026-06-01 22:00:00'
              WHERE "id" = 'payment-0'`,
        );

        await apply(MIGRATION);

        assert.deepEqual(await endsOf(), [
            ['payment-0', '2026-06-01T22:00:00'],
            ['payment-1', '2027-03-08T00:00:00'],
        ]);
        assert.equal(await isRequired(), true);
    });

    test('an installation without payments is left alone', async () => {
        await freshGround();
        await client.query(
            'DROP TABLE "subscriber_credit_entries", "subscriber_refunds", "subscriber_credits", ' +
                '"subscription_invoice_settlements", "subscriber_payments" CASCADE',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(
            `SELECT to_regclass('subscriber_payments') AS payments`,
        );
        assert.deepEqual(rows, [{ payments: null }]);
    });
});

describe("a subscriber's reduction is recorded with it", () => {
    // The migration creates the table of a reduction's record. The second-run
    // suite runs it on the reference schema, where it is already there, and its
    // fingerprint sees columns and indexes but not the checks; these start from
    // a database without it, and hold both the checks the migration adds and
    // the ones the constraints add to the reference schema.

    const MIGRATION = '1.0-a-subscriber-keeps-only-what-its-documents-need.postgres.sql';
    const FORGOTTEN = JSON.stringify({
        contact: ['invoiceEmail'],
        paymentMethods: 1,
        paymentMethodSetups: 0,
        notices: 3,
        gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
    });

    async function beforeTheMigration() {
        await freshGround();
        await client.query('DROP TABLE "subscriber_shrinks"');
    }

    /** Subscriber `s-1` with the open reduction `r-1`. */
    async function aReduction() {
        await client.query(
            `INSERT INTO "subscribers" ("id", "legalName", "updatedAt") VALUES ('s-1', 'Vorher GmbH', NOW())`,
        );
        await client.query(
            'INSERT INTO "subscriber_shrinks" ("id", "subscriberId", "startedAt", "customers") ' +
                `VALUES ('r-1', 's-1', NOW(), '[]')`,
        );
    }

    const set = (assignments) =>
        `UPDATE "subscriber_shrinks" SET ${assignments} WHERE "id" = 'r-1'`;
    const CLOSED_AS_SHRUNK = `"closedAt" = NOW(), "outcome" = 'shrunk', "forgotten" = '${FORGOTTEN}'`;
    const CLOSED_AS_ABANDONED = `"closedAt" = NOW(), "outcome" = 'abandoned', "abandonedBecause" = 'tenant-linked', "forgotten" = '${FORGOTTEN}'`;
    const aSecondOpenOne =
        'INSERT INTO "subscriber_shrinks" ("id", "subscriberId", "startedAt", "customers") ' +
        `VALUES ('r-2', 's-1', NOW(), '[]')`;

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        await apply(MIGRATION);

        assert.equal(await fingerprint(client), reference);
    });

    const grounds = [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the table from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ];

    for (const [ground, prepare] of grounds) {
        for (const [what, close] of [
            ['shrunk, with what it forgot', CLOSED_AS_SHRUNK],
            ['abandoned, with why', CLOSED_AS_ABANDONED],
        ]) {
            test(`a reduction closes as ${what}, and the next one of its subscriber begins ${ground}`, async () => {
                await prepare();
                await aReduction();

                await client.query(set(close));
                await client.query(aSecondOpenOne);

                const { rows } = await client.query(
                    'SELECT "id", "closedAt" IS NULL AS "open" FROM "subscriber_shrinks" ORDER BY "id"',
                );
                assert.deepEqual(rows, [
                    { id: 'r-1', open: false },
                    { id: 'r-2', open: true },
                ]);
            });
        }

        test(`a failure goes in as a code with its moment ${ground}`, async () => {
            await prepare();
            await aReduction();

            await client.query(
                set(
                    `"lastFailureCode" = 'gateway-unreachable', "lastFailureAt" = NOW(), "attempts" = 1`,
                ),
            );

            const { rows } = await client.query(
                'SELECT "lastFailureCode", "attempts" FROM "subscriber_shrinks"',
            );
            assert.deepEqual(rows, [{ lastFailureCode: 'gateway-unreachable', attempts: 1 }]);
        });

        for (const [what, write, refusedBy] of [
            [
                'a second open reduction of the same subscriber',
                aSecondOpenOne,
                'subscriber_shrinks_one_open_per_subscriber',
            ],
            [
                'an outcome the platform does not keep',
                set(`"closedAt" = NOW(), "outcome" = 'erased', "forgotten" = '${FORGOTTEN}'`),
                'subscriber_shrinks_known_outcome',
            ],
            [
                'a closed reduction without its outcome',
                set(`"closedAt" = NOW(), "forgotten" = '${FORGOTTEN}'`),
                'subscriber_shrinks_closed_with_its_outcome',
            ],
            [
                'an outcome on a reduction that is open',
                set(`"outcome" = 'shrunk'`),
                'subscriber_shrinks_closed_with_its_outcome',
            ],
            [
                'a reason to abandon the platform does not keep',
                set(
                    `"closedAt" = NOW(), "outcome" = 'abandoned', "abandonedBecause" = 'operator', ` +
                        `"forgotten" = '${FORGOTTEN}'`,
                ),
                'subscriber_shrinks_known_reason_to_abandon',
            ],
            [
                'an abandoned reduction that does not say why',
                set(`"closedAt" = NOW(), "outcome" = 'abandoned', "forgotten" = '${FORGOTTEN}'`),
                'subscriber_shrinks_abandoned_says_why',
            ],
            [
                'a reason to abandon on a reduction that shrank',
                set(`${CLOSED_AS_SHRUNK}, "abandonedBecause" = 'claim-arose'`),
                'subscriber_shrinks_abandoned_says_why',
            ],
            [
                'a reduction that shrank without what it forgot',
                set(`"closedAt" = NOW(), "outcome" = 'shrunk'`),
                'subscriber_shrinks_closed_says_what_it_forgot',
            ],
            [
                'an abandoned reduction without what it had forgotten',
                set(
                    `"closedAt" = NOW(), "outcome" = 'abandoned', "abandonedBecause" = 'claim-arose'`,
                ),
                'subscriber_shrinks_closed_says_what_it_forgot',
            ],
            [
                'what was forgotten on a reduction that is open',
                set(`"forgotten" = '${FORGOTTEN}'`),
                'subscriber_shrinks_closed_says_what_it_forgot',
            ],
            [
                'fewer attempts than none',
                set('"attempts" = -1'),
                'subscriber_shrinks_attempts_are_counted',
            ],
            [
                'a failure code without its moment',
                set(`"lastFailureCode" = 'gateway-unreachable'`),
                'subscriber_shrinks_failure_is_a_code_and_a_moment',
            ],
            [
                'a failure moment without its code',
                set('"lastFailureAt" = NOW()'),
                'subscriber_shrinks_failure_is_a_code_and_a_moment',
            ],
            [
                'a reduction of a subscriber there is none of',
                'INSERT INTO "subscriber_shrinks" ("id", "subscriberId", "startedAt", "customers") ' +
                    `VALUES ('r-3', 's-9', NOW(), '[]')`,
                'subscriber_shrinks_subscriberId_fkey',
            ],
            [
                'deleting the subscriber that keeps it',
                `DELETE FROM "subscribers" WHERE "id" = 's-1'`,
                'subscriber_shrinks_subscriberId_fkey',
            ],
        ]) {
            test(`${what} is refused ${ground}`, async () => {
                await prepare();
                await aReduction();

                const error = await refusalOf(write);

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }
    }

    test('an installation without subscribers is left without them, and runs through', async () => {
        await freshGround();
        await client.query('DROP TABLE "subscriber_shrinks", "subscribers" CASCADE');

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(`SELECT to_regclass('subscriber_shrinks') AS shrinks`);
        assert.deepEqual(rows, [{ shrinks: null }]);
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what of an invoice is written off is recorded as entries', () => {
    // The migration creates the table of the entries that write off what an
    // invoice owes and take it back. The second-run suite runs it on the
    // reference schema, where it is already there, and its fingerprint sees
    // columns and indexes but not the keys and checks; these start from a
    // database without the table, or with it as `db push` leaves it, and hold
    // both the keys and checks the migration adds and the ones the reference
    // schema carries.

    const MIGRATION = WRITE_OFF_MIGRATION;
    const TABLE = 'subscription_invoice_write_offs';

    /** The table's keys and checks, each with what it holds. */
    async function constraintsOfTheTable() {
        const { rows } = await client.query(
            'SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint ' +
                `WHERE conrelid = to_regclass('${TABLE}') ORDER BY conname`,
        );
        return rows;
    }

    /** The reference schema with the table taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        await client.query(`DROP TABLE "${TABLE}"`);
    }

    /** The table as `db push` leaves it, before the constraints run: without its checks. */
    async function asDbPushLeftIt() {
        await freshGround();
        const { rows } = await client.query(
            "SELECT conname FROM pg_constraint WHERE contype = 'c' " +
                `AND conrelid = to_regclass('${TABLE}')`,
        );
        for (const { conname } of rows) {
            await client.query(`ALTER TABLE "${TABLE}" DROP CONSTRAINT "${conname}"`);
        }
    }

    /** The table as a run that created it and stopped would leave it: columns and key alone. */
    async function asTheTableAloneLeftIt() {
        await freshGround();
        const { rows } = await client.query(
            "SELECT conname FROM pg_constraint WHERE contype IN ('c', 'f') " +
                `AND conrelid = to_regclass('${TABLE}')`,
        );
        for (const { conname } of rows) {
            await client.query(`ALTER TABLE "${TABLE}" DROP CONSTRAINT "${conname}"`);
        }
        await client.query('DROP INDEX "subscription_invoice_write_offs_settlementId_key"');
        await client.query('DROP INDEX "subscription_invoice_write_offs_invoiceId_joinId_key"');
    }

    /** Invoice `invoice-1` with payment `p-1` of its first attempt, which settles `set-1` of it. */
    async function aSettledInvoice() {
        await anIssuedInvoice();
        await client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "submittedAt", "heldAt") ' +
                "VALUES ('attempt-1', 'invoice-1', 1, 'saasicat:collect:invoice-1:1', " +
                "'stripe-main', 'pm-1', 'card', 'cus_1', 'pm_1', 'AHP-2026-000001', 20.00, 'EUR', " +
                "'SUCCEEDED', NOW(), NOW())",
        );
        await client.query(
            'INSERT INTO "subscriber_payments" ("id", "subscriberId", "tenantId", "invoiceId", ' +
                '"collectionId", "gatewayAccount", "provider", "gatewayRef", "amount", "currency", ' +
                '"reversibleUntil") ' +
                "VALUES ('p-1', 's-1', 't-1', 'invoice-1', 'attempt-1', 'stripe-main', 'stripe', " +
                "'pi_1', 20.00, 'EUR', NOW())",
        );
        await client.query(
            'INSERT INTO "subscription_invoice_settlements" ("id", "invoiceId", "paymentId", ' +
                `"kind", "amount") VALUES ('set-1', 'invoice-1', 'p-1', 'PAYMENT', 20.00)`,
        );
    }

    const COLUMNS =
        '"id", "invoiceId", "kind", "amount", "day", "reason", "occasion", "joinId", ' +
        '"settlementId", "recordedBy", "recordedAt"';
    /** An entry of `invoice-1` under `id`, the columns but those `over` names as a write-off's. */
    const anEntry = (id, over = {}) => {
        const columns = {
            invoiceId: "'invoice-1'",
            kind: "'WRITE_OFF'",
            amount: '39.00',
            day: "'2026-12-10'",
            reason: "'Insolvency proceedings opened'",
            occasion: 'NULL',
            joinId: 'NULL',
            settlementId: 'NULL',
            ...over,
        };
        return (
            `INSERT INTO "${TABLE}" (${COLUMNS}) VALUES ('${id}', ${columns.invoiceId}, ` +
            `${columns.kind}, ${columns.amount}, ${columns.day}, ${columns.reason}, ` +
            `${columns.occasion}, ${columns.joinId}, ${columns.settlementId}, 'operator-1', NOW())`
        );
    };
    const TAKEN_BACK = { kind: "'TAKEN_BACK'", reason: 'NULL' };
    const BY_A_JOIN = { ...TAKEN_BACK, occasion: "'JOINED'", joinId: "'join-1'" };
    const BY_MONEY = { ...TAKEN_BACK, occasion: "'PAID'", settlementId: "'set-1'" };

    test('a database from before ends up with the schema the fragments declare, twice', async () => {
        await freshGround();
        const reference = await fingerprint(client);
        const referenceConstraints = await constraintsOfTheTable();
        await beforeTheMigration();
        assert.notEqual(
            await fingerprint(client),
            reference,
            'nothing was taken out to begin with',
        );

        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
        assert.deepEqual(await constraintsOfTheTable(), referenceConstraints);
        await apply(MIGRATION);
        assert.equal(await fingerprint(client), reference);
        assert.deepEqual(await constraintsOfTheTable(), referenceConstraints);
    });

    for (const [ground, prepare] of [
        ['as `db push` leaves it, without its checks', asDbPushLeftIt],
        ['as a run that stopped after creating it leaves it', asTheTableAloneLeftIt],
    ]) {
        test(`a table ${ground} gains what it lacks, twice`, async () => {
            await freshGround();
            const reference = await fingerprint(client);
            const referenceConstraints = await constraintsOfTheTable();
            await prepare();
            assert.notDeepEqual(
                await constraintsOfTheTable(),
                referenceConstraints,
                'nothing was taken out to begin with',
            );

            await apply(MIGRATION);
            await apply(MIGRATION);

            assert.equal(await fingerprint(client), reference);
            assert.deepEqual(await constraintsOfTheTable(), referenceConstraints);
        });
    }

    test('a table without its checks that holds an entry the platform does not write is refused, with a sentence', async () => {
        await asDbPushLeftIt();
        await aSettledInvoice();
        await client.query(anEntry('wo-1', { reason: 'NULL' }));

        await assert.rejects(apply(MIGRATION), (error) => {
            assert.match(error.message, /subscription_invoice_write_offs holds an entry/);
            assert.match(error.message, /run this file again/);
            return true;
        });
    });

    const grounds = [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the table from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ];

    for (const [ground, prepare] of grounds) {
        test(`a write-off, a second one of the same invoice and each taking back go in ${ground}`, async () => {
            await prepare();
            await aSettledInvoice();

            await client.query(anEntry('wo-1'));
            await client.query(anEntry('wo-2', { amount: '20.00' }));
            await client.query(anEntry('tb-1', { ...BY_A_JOIN, amount: '59.00' }));
            await client.query(anEntry('tb-2', { ...BY_MONEY, amount: '0.01' }));
            await client.query(anEntry('tb-3', { ...BY_A_JOIN, joinId: "'join-2'" }));

            const { rows } = await client.query(`SELECT "id" FROM "${TABLE}" ORDER BY "id"`);
            assert.deepEqual(
                rows.map((row) => row.id),
                ['tb-1', 'tb-2', 'tb-3', 'wo-1', 'wo-2'],
            );
        });

        for (const [what, write, refusedBy] of [
            [
                'an entry of no amount',
                anEntry('wo-9', { amount: '0.00' }),
                'subscription_invoice_write_offs_amount_is_above_nothing',
            ],
            [
                'an entry of less than nothing',
                anEntry('wo-9', { amount: '-1.00' }),
                'subscription_invoice_write_offs_amount_is_above_nothing',
            ],
            [
                'an entry of a kind the platform does not write',
                anEntry('wo-9', { kind: "'FORGIVEN'" }),
                'subscription_invoice_write_offs_known_kind',
            ],
            [
                'a write-off without a reason',
                anEntry('wo-9', { reason: 'NULL' }),
                'subscription_invoice_write_offs_write_off_is_whole',
            ],
            [
                'a write-off with an empty reason',
                anEntry('wo-9', { reason: "''" }),
                'subscription_invoice_write_offs_write_off_is_whole',
            ],
            [
                'a write-off with an occasion',
                anEntry('wo-9', { occasion: "'JOINED'" }),
                'subscription_invoice_write_offs_write_off_is_whole',
            ],
            [
                'a write-off naming a join',
                anEntry('wo-9', { joinId: "'join-1'" }),
                'subscription_invoice_write_offs_write_off_is_whole',
            ],
            [
                'a write-off naming a settlement',
                anEntry('wo-9', { settlementId: "'set-1'" }),
                'subscription_invoice_write_offs_write_off_is_whole',
            ],
            [
                'a taking back with a reason',
                anEntry('tb-9', { ...BY_MONEY, reason: "'Paid after all'" }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back without an occasion',
                anEntry('tb-9', { ...TAKEN_BACK }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back of an occasion the platform does not know',
                anEntry('tb-9', { ...BY_MONEY, occasion: "'FORGOTTEN'" }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back by a join naming none',
                anEntry('tb-9', { ...BY_A_JOIN, joinId: 'NULL' }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back by a join naming a settlement too',
                anEntry('tb-9', { ...BY_A_JOIN, settlementId: "'set-1'" }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back by money naming none',
                anEntry('tb-9', { ...BY_MONEY, settlementId: 'NULL' }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a taking back by money naming a join too',
                anEntry('tb-9', { ...BY_MONEY, joinId: "'join-1'" }),
                'subscription_invoice_write_offs_taking_back_names_its_cause',
            ],
            [
                'a second taking back of the invoice by the same join',
                `${anEntry('tb-8', BY_A_JOIN)}; ${anEntry('tb-9', BY_A_JOIN)}`,
                'subscription_invoice_write_offs_invoiceId_joinId_key',
            ],
            [
                'a second taking back by the same settlement',
                `${anEntry('tb-8', BY_MONEY)}; ${anEntry('tb-9', BY_MONEY)}`,
                'subscription_invoice_write_offs_settlementId_key',
            ],
            [
                'an entry of an invoice there is none of',
                anEntry('wo-9', { invoiceId: "'invoice-9'" }),
                'subscription_invoice_write_offs_invoiceId_fkey',
            ],
            [
                'a taking back by a settlement there is none of',
                anEntry('tb-9', { ...BY_MONEY, settlementId: "'set-9'" }),
                'subscription_invoice_write_offs_settlementId_fkey',
            ],
            [
                'deleting the invoice an entry is written against',
                // What else points at the invoice goes first, so the entry is
                // the one row left that holds it.
                `${anEntry('wo-8')}; DELETE FROM "subscription_invoice_settlements"; ` +
                    'DELETE FROM "subscriber_payments"; ' +
                    'DELETE FROM "subscription_invoice_collections"; ' +
                    `DELETE FROM "subscription_invoices" WHERE "id" = 'invoice-1'`,
                'subscription_invoice_write_offs_invoiceId_fkey',
            ],
            [
                'deleting the settlement an entry names',
                `${anEntry('tb-8', BY_MONEY)}; ` +
                    `DELETE FROM "subscription_invoice_settlements" WHERE "id" = 'set-1'`,
                'subscription_invoice_write_offs_settlementId_fkey',
            ],
        ]) {
            test(`${what} is refused ${ground}`, async () => {
                await prepare();
                await aSettledInvoice();

                const error = await refusalOf(write);

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }
    }

    test('an installation whose invoices are not collected is left without the table, and runs through', async () => {
        await freshGround();
        await client.query(`DROP TABLE "${TABLE}", "subscription_invoice_settlements" CASCADE`);

        await apply(MIGRATION);
        await apply(MIGRATION);

        const { rows } = await client.query(`SELECT to_regclass('${TABLE}') AS entries`);
        assert.deepEqual(rows, [{ entries: null }]);
    });
});

describe('an invoice is paid on a page, which its payment names', () => {
    // The migration creates the table of the pages, and lets a payment name the
    // page it was made on where it named a collection attempt. The second-run
    // suite runs it on the reference schema, where everything is in place, and
    // its fingerprint sees columns and indexes but not the keys and checks;
    // these start from a database without the table, or with it as `db push`
    // leaves it, and hold the keys and checks of both tables.

    const MIGRATION = PAGE_MIGRATION;
    const TABLE = 'subscription_invoice_payment_pages';
    const PAYMENTS = 'subscriber_payments';
    const ONE_LIVE = 'subscription_invoice_payment_pages_one_live_per_invoice';
    const ONE_SOURCE = 'subscriber_payments_names_an_attempt_or_a_page';

    /** The keys and checks of the pages and the payments, each with what it holds. */
    async function constraintsOfTheTables() {
        const { rows } = await client.query(
            'SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint ' +
                `WHERE conrelid IN (to_regclass('${TABLE}'), to_regclass('${PAYMENTS}')) ` +
                'ORDER BY conname',
        );
        return rows;
    }

    /** The reference schema with the pages, and what names them, taken back out. */
    async function beforeTheMigration() {
        await freshGround();
        // The check of what brought a payment goes with the column it reads.
        await client.query(`ALTER TABLE "${PAYMENTS}" DROP COLUMN "paymentPageId"`);
        await client.query(`ALTER TABLE "${PAYMENTS}" ALTER COLUMN "collectionId" SET NOT NULL`);
        await client.query(`DROP TABLE "${TABLE}"`);
    }

    /** Both tables without the constraints of `kinds`, as `pg_constraint` letters them. */
    async function withoutConstraints(kinds) {
        const { rows } = await client.query(
            'SELECT conrelid::regclass::text AS on_table, conname FROM pg_constraint ' +
                'WHERE contype::text = ANY($1) ' +
                `AND (conrelid = to_regclass('${TABLE}') OR conname IN ` +
                `('${ONE_SOURCE}', 'subscriber_payments_paymentPageId_fkey'))`,
            [kinds],
        );
        for (const { on_table: onTable, conname } of rows) {
            await client.query(`ALTER TABLE ${onTable} DROP CONSTRAINT "${conname}"`);
        }
    }

    /** The tables as `db push` leaves them, before the constraints run: no check, no partial index. */
    async function asDbPushLeftIt() {
        await freshGround();
        await withoutConstraints(['c']);
        await client.query(`DROP INDEX "${ONE_LIVE}"`);
    }

    /** The table as a run that created it and stopped would leave it, the payments as before. */
    async function asTheTableAloneLeftIt() {
        await freshGround();
        await withoutConstraints(['c', 'f']);
        for (const index of [
            ONE_LIVE,
            `${TABLE}_attemptKey_key`,
            `${TABLE}_invoiceId_seq_key`,
            `${TABLE}_gatewayAccount_pageRef_key`,
        ]) {
            await client.query(`DROP INDEX "${index}"`);
        }
        await client.query(`ALTER TABLE "${PAYMENTS}" DROP COLUMN "paymentPageId"`);
        await client.query(`ALTER TABLE "${PAYMENTS}" ALTER COLUMN "collectionId" SET NOT NULL`);
    }

    const GROUNDS_TO_FILL = [
        ['from before', beforeTheMigration],
        ['as `db push` leaves it, without its checks and its partial index', asDbPushLeftIt],
        ['as a run that stopped after creating the table leaves it', asTheTableAloneLeftIt],
    ];

    /** `invoice-1` with the attempt that collected it, `attempt-1`. */
    async function anInvoiceWithAnAttempt() {
        await anIssuedInvoice();
        await client.query(
            'INSERT INTO "subscription_invoice_collections" ("id", "invoiceId", "attempt", ' +
                '"attemptKey", "gatewayAccount", "paymentMethodId", "paymentMethodType", ' +
                '"customerRef", "paymentMethodRef", "invoiceNumber", "amount", "currency", ' +
                '"status", "submittedAt", "heldAt") ' +
                "VALUES ('attempt-1', 'invoice-1', 1, 'saasicat:collect:invoice-1:1', " +
                "'stripe-main', 'pm-1', 'card', 'cus_1', 'pm_1', 'AHP-2026-000001', 20.00, 'EUR', " +
                "'SUCCEEDED', NOW(), NOW())",
        );
    }

    /** An insert of a payment of `invoice-1` under `id`, naming what `source` does. */
    const aPayment = (id, source) => {
        const columns = Object.keys(source).map((column) => `, "${column}"`);
        const values = Object.values(source).map((value) => `, '${value}'`);
        return (
            `INSERT INTO "${PAYMENTS}" ("id", "subscriberId", "tenantId", "invoiceId", ` +
            '"gatewayAccount", "provider", "gatewayRef", "amount", "currency", "reversibleUntil"' +
            `${columns.join('')}) VALUES ('${id}', 's-1', 't-1', 'invoice-1', 'stripe-main', ` +
            `'stripe', 'ref-${id}', 20.00, 'EUR', NOW()${values.join('')})`
        );
    };

    const ADDRESS = {
        pageRef: "'cs_1'",
        url: "'https://pay.example/cs_1'",
        payableUntil: "'2026-12-20'",
    };
    const PAYMENT = { paymentRef: "'pi_1'", paymentMethodType: "'card'" };
    const SETTLED = { resolvedAt: "'2026-12-19'" };

    /** An insert of page `seq` of `invoice-1`, the columns but those `over` names as being opened. */
    const aPage = (seq, over = {}) => {
        const columns = {
            id: `'page-${seq}'`,
            invoiceId: "'invoice-1'",
            seq,
            attemptKey: `'saasicat:page:invoice-1:${seq}'`,
            gatewayAccount: "'stripe-main'",
            provider: "'stripe'",
            amount: '58.31',
            currency: "'EUR'",
            status: "'OPENING'",
            openedAt: "'2026-12-19'",
            ...over,
        };
        return `INSERT INTO "${TABLE}" (${Object.keys(columns)
            .map((column) => `"${column}"`)
            .join(', ')}) VALUES (${Object.values(columns).join(', ')})`;
    };
    const OPEN = { status: "'OPEN'", ...ADDRESS };
    const PENDING = { status: "'PENDING'", ...ADDRESS, ...PAYMENT };
    const PAID = { status: "'PAID'", ...ADDRESS, ...PAYMENT, ...SETTLED };
    const ENDED = { status: "'ENDED'", ...ADDRESS, ...SETTLED };
    const FAILED = { status: "'FAILED'", ...SETTLED };

    for (const [ground, prepare] of GROUNDS_TO_FILL) {
        test(`a database ${ground} ends up with the schema the fragments declare, twice`, async () => {
            await freshGround();
            const reference = await fingerprint(client);
            const referenceConstraints = await constraintsOfTheTables();
            await prepare();
            assert.notDeepEqual(
                await constraintsOfTheTables(),
                referenceConstraints,
                'nothing was taken out to begin with',
            );

            await apply(MIGRATION);
            assert.equal(await fingerprint(client), reference);
            assert.deepEqual(await constraintsOfTheTables(), referenceConstraints);
            await apply(MIGRATION);
            assert.equal(await fingerprint(client), reference);
            assert.deepEqual(await constraintsOfTheTables(), referenceConstraints);
        });
    }

    test('a payment recorded before keeps the attempt it names, and one made on a page goes in beside it', async () => {
        await beforeTheMigration();
        await anInvoiceWithAnAttempt();
        await client.query(aPayment('before', { collectionId: 'attempt-1' }));

        await apply(MIGRATION);
        await apply(MIGRATION);
        await client.query(aPage(1, PAID));
        await client.query(aPayment('on-a-page', { paymentPageId: 'page-1' }));

        const { rows } = await client.query(
            `SELECT "id", "collectionId", "paymentPageId" FROM "${PAYMENTS}" ORDER BY "id"`,
        );
        assert.deepEqual(rows, [
            { id: 'before', collectionId: 'attempt-1', paymentPageId: null },
            { id: 'on-a-page', collectionId: null, paymentPageId: 'page-1' },
        ]);
    });

    for (const [what, write, sentence] of [
        [
            'a page the platform does not write',
            aPage(1, { status: "'OPEN'" }),
            /subscription_invoice_payment_pages holds a page the platform does not write/,
        ],
        [
            'two pages of one invoice that are live',
            `${aPage(1, OPEN)}; ${aPage(2)}`,
            /holds more than one page of an invoice that is OPENING, OPEN or PENDING/,
        ],
        [
            'a payment that names neither an attempt nor a page',
            aPayment('p-1', {}),
            /subscriber_payments holds a payment that names both .* or neither/,
        ],
    ]) {
        test(`a database without the checks that holds ${what} is refused, with a sentence`, async () => {
            await asDbPushLeftIt();
            await anInvoiceWithAnAttempt();
            await client.query(write);

            await assert.rejects(apply(MIGRATION), (error) => {
                assert.match(error.message, sentence);
                assert.match(error.message, /run this file again/);
                return true;
            });
        });
    }

    const grounds = [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the table from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ];

    for (const [ground, prepare] of grounds) {
        test(`every shape a page takes goes in ${ground}, one of them live`, async () => {
            await prepare();
            await anInvoiceWithAnAttempt();
            const ref = (seq) => ({ pageRef: `'cs_${seq}'` });
            const noAddress = { pageRef: 'NULL', url: 'NULL', payableUntil: 'NULL' };

            await client.query(aPage(1, FAILED));
            await client.query(aPage(2, { ...ENDED, ...ref(2) }));
            await client.query(aPage(3, { ...ENDED, ...PAYMENT, ...ref(3) }));
            await client.query(aPage(4, { ...PAID, ...ref(4) }));
            await client.query(aPage(5, { ...PAID, ...noAddress, paymentMethodType: 'NULL' }));
            for (const live of [{}, OPEN, PENDING, { ...PENDING, ...noAddress }]) {
                await client.query(aPage(6, live));
                await client.query(`DELETE FROM "${TABLE}" WHERE "seq" = 6`);
            }
        });

        for (const [what, write, refusedBy] of [
            [
                'a page of no amount',
                aPage(9, { amount: '0.00' }),
                `${TABLE}_amount_is_above_nothing`,
            ],
            [
                'a page of a status the platform does not write',
                aPage(9, { status: "'LOST'" }),
                `${TABLE}_known_status`,
            ],
            [
                'an address without its end',
                aPage(9, { ...OPEN, payableUntil: 'NULL' }),
                `${TABLE}_address_is_whole`,
            ],
            [
                'an address without its url',
                aPage(9, { ...OPEN, url: 'NULL' }),
                `${TABLE}_address_is_whole`,
            ],
            [
                'an open page without one',
                aPage(9, { status: "'OPEN'" }),
                `${TABLE}_address_is_whole`,
            ],
            ['a page being opened with one', aPage(9, ADDRESS), `${TABLE}_address_is_whole`],
            [
                'a page the gateway did not open with one',
                aPage(9, { ...FAILED, ...ADDRESS }),
                `${TABLE}_address_is_whole`,
            ],
            [
                'a payment on its way that is not named',
                aPage(9, { ...PENDING, paymentRef: 'NULL', paymentMethodType: 'NULL' }),
                `${TABLE}_payment_fits_its_status`,
            ],
            [
                'a paid page without its payment',
                aPage(9, { ...PAID, paymentRef: 'NULL', paymentMethodType: 'NULL' }),
                `${TABLE}_payment_fits_its_status`,
            ],
            [
                'an open page with a payment',
                aPage(9, { ...OPEN, ...PAYMENT }),
                `${TABLE}_payment_fits_its_status`,
            ],
            [
                'a means of payment without its payment',
                aPage(9, { ...ENDED, paymentMethodType: "'card'" }),
                `${TABLE}_payment_fits_its_status`,
            ],
            [
                'a paid page without the moment it was paid',
                aPage(9, { ...PAID, resolvedAt: 'NULL' }),
                `${TABLE}_settled_has_its_moment`,
            ],
            [
                'an open page with a moment it was settled',
                aPage(9, { ...OPEN, ...SETTLED }),
                `${TABLE}_settled_has_its_moment`,
            ],
            ['a page being opened beside an open one', `${aPage(8, OPEN)}; ${aPage(9)}`, ONE_LIVE],
            [
                'a page being opened beside one with a payment on its way',
                `${aPage(8, PENDING)}; ${aPage(9)}`,
                ONE_LIVE,
            ],
            ['a page being opened beside another', `${aPage(8)}; ${aPage(9)}`, ONE_LIVE],
            [
                'a second page in one place of the invoice',
                `${aPage(8, FAILED)}; ${aPage(8, { ...FAILED, id: "'page-9'", attemptKey: "'k'" })}`,
                `${TABLE}_invoiceId_seq_key`,
            ],
            [
                'a second page under one key',
                `${aPage(8, FAILED)}; ` +
                    aPage(9, { ...FAILED, attemptKey: "'saasicat:page:invoice-1:8'" }),
                `${TABLE}_attemptKey_key`,
            ],
            [
                'a second page under one reference of an account',
                `${aPage(8, ENDED)}; ${aPage(9, ENDED)}`,
                `${TABLE}_gatewayAccount_pageRef_key`,
            ],
            [
                'a page of an invoice there is none of',
                aPage(9, { invoiceId: "'invoice-9'" }),
                `${TABLE}_invoiceId_fkey`,
            ],
            [
                'deleting the invoice a page is opened for',
                `${aPage(8)}; DELETE FROM "subscription_invoice_collections"; ` +
                    `DELETE FROM "subscription_invoices" WHERE "id" = 'invoice-1'`,
                `${TABLE}_invoiceId_fkey`,
            ],
            [
                'deleting a page a payment was made on',
                `${aPage(8, PAID)}; ${aPayment('p-1', { paymentPageId: 'page-8' })}; ` +
                    `DELETE FROM "${TABLE}" WHERE "id" = 'page-8'`,
                'subscriber_payments_paymentPageId_fkey',
            ],
            [
                'a payment on a page there is none of',
                aPayment('p-1', { paymentPageId: 'page-9' }),
                'subscriber_payments_paymentPageId_fkey',
            ],
            [
                'a payment that names both an attempt and a page',
                `${aPage(8, PAID)}; ` +
                    aPayment('p-1', { collectionId: 'attempt-1', paymentPageId: 'page-8' }),
                ONE_SOURCE,
            ],
            ['a payment that names neither', aPayment('p-1', {}), ONE_SOURCE],
        ]) {
            test(`${what} is refused ${ground}`, async () => {
                await prepare();
                await anInvoiceWithAnAttempt();

                const error = await refusalOf(write);

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }
    }

    test('an installation whose invoices are not collected is left without the table, with a notice', async () => {
        await freshGround();
        await client.query(`DROP TABLE "${TABLE}", "${PAYMENTS}" CASCADE`);
        const notices = [];
        const heard = ({ message }) => notices.push(message);
        client.on('notice', heard);

        try {
            await apply(MIGRATION);
            await apply(MIGRATION);
        } finally {
            client.off('notice', heard);
        }

        const { rows } = await client.query(`SELECT to_regclass('${TABLE}') AS pages`);
        assert.deepEqual(rows, [{ pages: null }]);
        assert.equal(notices.length, 2);
        assert.match(notices[0], /subscriber_payments is not present/);
    });
});

describe('a payment link is mailed for an invoice', () => {
    // The migration creates the table of the links. The second-run suite runs it
    // on the reference schema, where the table is in place, and its fingerprint
    // sees columns and indexes but not the key and the checks; these start from
    // a database without the table, or with it as `db push` leaves it.

    const MIGRATION = LINK_MIGRATION;
    const TABLE = 'subscription_invoice_payment_links';
    const KEEPS_A_DIGEST = `${TABLE}_keeps_a_digest`;
    const ENDS_AFTER = `${TABLE}_ends_after_it_was_sent`;
    const TOKEN = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA';

    /** The key and checks of the table, each with what it holds. */
    async function constraintsOfTheTable() {
        const { rows } = await client.query(
            'SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint ' +
                `WHERE conrelid = to_regclass('${TABLE}') ORDER BY conname`,
        );
        return rows;
    }

    async function beforeTheMigration() {
        await freshGround();
        await client.query(`DROP TABLE "${TABLE}"`);
    }

    /** The table without `names`, constraints of its own. */
    async function withoutConstraints(names) {
        await freshGround();
        for (const name of names) {
            await client.query(`ALTER TABLE "${TABLE}" DROP CONSTRAINT "${name}"`);
        }
    }

    /** The table as `db push` leaves it, before the constraints run. */
    const asDbPushLeftIt = () => withoutConstraints([KEEPS_A_DIGEST, ENDS_AFTER]);

    /** The table as a run that created it and stopped would leave it. */
    async function asTheTableAloneLeftIt() {
        await withoutConstraints([KEEPS_A_DIGEST, ENDS_AFTER, `${TABLE}_invoiceId_fkey`]);
        await client.query(`DROP INDEX "${TABLE}_tokenHash_key", "${TABLE}_invoiceId_sentAt_idx"`);
    }

    /** An insert of a link of `invoice-1`, the columns but those `over` names as the platform writes them. */
    const aLink = (id, over = {}) => {
        const columns = {
            id,
            invoiceId: 'invoice-1',
            tokenHash: 'a'.repeat(64),
            sentAt: '2026-12-15 09:00:00.000',
            usableUntil: '2026-12-29 23:00:00.000',
            sentBy: 'operator-1',
            ...over,
        };
        const names = Object.keys(columns).map((column) => `"${column}"`);
        const values = Object.values(columns).map((value) => `'${value}'`);
        return `INSERT INTO "${TABLE}" (${names.join(', ')}) VALUES (${values.join(', ')})`;
    };

    for (const [ground, prepare] of [
        ['from before', beforeTheMigration],
        ['as `db push` leaves it, without its checks', asDbPushLeftIt],
        ['as a run that stopped after creating the table leaves it', asTheTableAloneLeftIt],
    ]) {
        test(`a database ${ground} ends up with the schema the fragments declare, twice`, async () => {
            await freshGround();
            const reference = await fingerprint(client);
            const referenceConstraints = await constraintsOfTheTable();
            assert.equal(referenceConstraints.length, 4, 'two keys and two checks');
            await prepare();
            assert.notDeepEqual(
                await constraintsOfTheTable(),
                referenceConstraints,
                'nothing was taken out to begin with',
            );

            for (let run = 1; run <= 2; run += 1) {
                await apply(MIGRATION);
                assert.equal(await fingerprint(client), reference, `run ${run}`);
                assert.deepEqual(await constraintsOfTheTable(), referenceConstraints, `run ${run}`);
            }
        });
    }

    test('a link recorded between two runs stays as it was written', async () => {
        await beforeTheMigration();
        await anIssuedInvoice();
        await apply(MIGRATION);
        await client.query(aLink('link-1'));
        const links = async () => (await client.query(`SELECT * FROM "${TABLE}"`)).rows;
        const written = await links();

        await apply(MIGRATION);

        assert.equal(written.length, 1);
        assert.deepEqual(await links(), written);
    });

    // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
    test('a database without the checks that holds a token is refused, with a sentence that does not repeat it', async () => {
        await asDbPushLeftIt();
        await anIssuedInvoice();
        await client.query(aLink('link-1', { tokenHash: TOKEN }));

        await assert.rejects(apply(MIGRATION), (error) => {
            assert.match(error.message, /holds a link the platform does not write/);
            assert.match(error.message, /run this file again/);
            assert.ok(!`${error.message} ${error.detail}`.includes(TOKEN));
            return true;
        });
    });

    for (const [ground, prepare] of [
        ['on the reference schema', freshGround],
        [
            'on a database that gained the table from the migration alone, run twice',
            async () => {
                await beforeTheMigration();
                await apply(MIGRATION);
                await apply(MIGRATION);
            },
        ],
    ]) {
        for (const [what, over] of [
            ['the token', { tokenHash: TOKEN }],
            [
                'the address it is mailed in',
                { tokenHash: `https://app.example/public/payment-links/${TOKEN}` },
            ],
            ['a digest in upper case', { tokenHash: 'A'.repeat(64) }],
            ['a digest one character short', { tokenHash: 'a'.repeat(63) }],
            ['a digest one character long', { tokenHash: 'a'.repeat(65) }],
            ['a digest and a line break', { tokenHash: `${'a'.repeat(64)}\n` }],
        ]) {
            // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
            test(`a link that keeps ${what} is refused ${ground}`, async () => {
                await prepare();
                await anIssuedInvoice();

                const error = await refusalOf(aLink('link-1', over));

                assert.equal(error.constraint, KEEPS_A_DIGEST, error.message);
            });
        }

        for (const [what, over, refusedBy] of [
            ['that ends when it is sent', { usableUntil: '2026-12-15 09:00:00.000' }, ENDS_AFTER],
            [
                'of an invoice there is none of',
                { invoiceId: 'invoice-9' },
                `${TABLE}_invoiceId_fkey`,
            ],
            ['with the digest of another', { tokenHash: 'a'.repeat(64) }, `${TABLE}_tokenHash_key`],
        ]) {
            test(`a link ${what} is refused ${ground}`, async () => {
                await prepare();
                await anIssuedInvoice();
                await client.query(aLink('link-1'));

                const error = await refusalOf(
                    aLink('link-2', { tokenHash: 'b'.repeat(64), ...over }),
                );

                assert.equal(error.constraint, refusedBy, error.message);
            });
        }

        test(`an invoice a link was sent for is not deleted ${ground}`, async () => {
            await prepare();
            await anIssuedInvoice();
            await client.query(aLink('link-1', { usableUntil: '2026-12-15 09:00:00.001' }));

            const error = await refusalOf(`DELETE FROM "subscription_invoices"`);

            assert.equal(error.constraint, `${TABLE}_invoiceId_fkey`, error.message);
        });
    }

    test('an installation that issues no invoices is left without the table, with a notice', async () => {
        await freshGround();
        await client.query(`DROP TABLE "${TABLE}", "subscription_invoices" CASCADE`);
        const notices = [];
        const heard = ({ message }) => notices.push(message);
        client.on('notice', heard);

        try {
            await apply(MIGRATION);
            await apply(MIGRATION);
        } finally {
            client.off('notice', heard);
        }

        const { rows } = await client.query(`SELECT to_regclass('${TABLE}') AS links`);
        assert.deepEqual(rows, [{ links: null }]);
        assert.equal(notices.length, 2);
        assert.match(notices[0], /subscription_invoices is not present/);
    });
});
