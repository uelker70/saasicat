// Gives each process of a test run a PostgreSQL database of its own.
//
//   node --test --import ../../scripts/a-database-per-test-process.mjs …
//
// Every integration file drops and rebuilds the `public` schema of the database
// `SAASICAT_TEST_DATABASE_URL` names, and `node --test` runs each file in a
// process of its own. Two of them on one database watch their tables vanish. So
// this runs ahead of the file, and has the variable name another database:
// `<name>_1`, `<name>_2` and so on, created where it is missing.
//
// Which of them is free says a lock on the database the variable named first.
// PostgreSQL gives it back when the process ends, however it ends, so a run needs
// no more databases than it has files at once, and none of them is cleared away:
// the next file rebuilds the one it gets.

import { createRequire } from 'node:module';
import { join } from 'node:path';

/** Any number no other use of the server's advisory locks takes. */
const LOCK = 0x5aa5_1ca7;

/** The runner itself runs no test and has no context. */
const isTestProcess = process.env.NODE_TEST_CONTEXT !== undefined;
const url = process.env.SAASICAT_TEST_DATABASE_URL;

/** The lowest number whose lock no other process holds, locked by `client`. */
async function lowestFree(client) {
    for (let number = 1; ; number += 1) {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1, $2) AS taken', [
            LOCK,
            number,
        ]);
        if (rows[0].taken) return number;
    }
}

if (isTestProcess && url) {
    // The package under test brings the driver: the workspace itself has none.
    const pg = createRequire(join(process.cwd(), 'package.json'))('pg');
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const own = new URL(url);
    own.pathname += `_${await lowestFree(client)}`;
    const name = decodeURIComponent(own.pathname.slice(1));
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (rowCount === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
    process.env.SAASICAT_TEST_DATABASE_URL = own.href;
    // The connection keeps the lock and must not keep the process.
    client.unref();
}
