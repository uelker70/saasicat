// What PostgreSQL itself shows of transactions that meet at a lock, for the
// races that run over both shipped adapters: how many sessions wait for one
// now, and a gate that stops a transaction at its next write to one table
// while it keeps every lock it took before. Neither knows an adapter: both
// take a `pg` pool on the database the race runs against.
//
// The gate is a `SHARE` lock on the table, held by a session of its own. It
// turns away every `INSERT`, `UPDATE` and `DELETE` on the table and lets
// reads and row locks (`SELECT … FOR UPDATE`) through, so a party stopped at
// it has taken the row locks it asks for before that write, and has not yet
// taken the one its write would take on the subscriber it names.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { SUBSCRIBER_OWNED_TABLES } from '@saasicat/core';

/** How long a party is given to reach the lock it is expected to wait for. */
const UNTIL_IT_WAITS_MS = 15_000;
const POLL_MS = 10;

const OWNED = new Set(SUBSCRIBER_OWNED_TABLES.map((owned) => owned.table));

/** The shipped migration whose triggers refuse a row for a subscriber that was joined. */
const JOIN_GUARD = join(
    dirname(createRequire(import.meta.url).resolve('@saasicat/spec/package.json')),
    'sql',
    '1.0-a-subscriber-is-joined.postgres.sql',
);

/** The watch over the database `pool` reaches. */
export function lockWatch(pool) {
    const waiting = async () => {
        const { rows } = await pool.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        return rows[0].n;
    };
    /**
     * A transaction of another session on `client`, open until it is `end`ed
     * with `COMMIT` or `ROLLBACK`: what it wrote and locked stands in the way
     * of whoever asks for it until then.
     */
    const transaction = async () => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
        } catch (error) {
            client.release();
            throw error;
        }
        return {
            client,
            async end(how) {
                try {
                    await client.query(how);
                } finally {
                    client.release();
                }
            },
        };
    };
    return {
        /**
         * Applies the guard of a join, which the reference DDL cannot carry:
         * the shipped migration adds its triggers, as it does after `db push`.
         * One query without values, so its function bodies go over the simple
         * protocol.
         */
        async guardJoins() {
            await pool.query(readFileSync(JOIN_GUARD, 'utf8'));
        },
        /**
         * Resolves once `count` sessions of the database wait for a lock;
         * fails, naming `what`, where they do not within the time a party is
         * given to get there, or where one of the `running` calls (as
         * `followed` follows them) came to an end meanwhile.
         */
        async untilWaiting(count, what, running = []) {
            // Not `Date`: a test may hold the application's clock still.
            const deadline = performance.now() + UNTIL_IT_WAITS_MS;
            let seen = await waiting();
            while (seen < count && performance.now() < deadline) {
                const ended = running.find((call) => call.settled);
                if (ended) {
                    const { error } = await ended.outcome;
                    assert.fail(
                        `${what} was not seen waiting: a call came to an end first` +
                            (error ? `, failing with ${error.stack ?? error}` : ''),
                    );
                }
                await pause(POLL_MS);
                seen = await waiting();
            }
            assert.ok(
                seen >= count,
                `${what} was not seen waiting: ${seen} of ${count} sessions wait for a lock`,
            );
        },
        /** The gate on `table`, closed until `open` is called. */
        async gate(table) {
            const { client, end } = await transaction();
            try {
                await client.query(`LOCK TABLE ${client.escapeIdentifier(table)} IN SHARE MODE`);
            } catch (error) {
                await end('ROLLBACK');
                throw error;
            }
            return { open: () => end('ROLLBACK') };
        },
        transaction,
        /** The subscriber each row of `table`, one that names a subscriber, names, by the row's id. */
        async subscribersIn(table) {
            assert.ok(OWNED.has(table), `${table} names no subscriber`);
            const { rows } = await pool.query(
                `SELECT "subscriberId" FROM "${table}" ORDER BY "id"`,
            );
            return rows.map((row) => row.subscriberId);
        },
    };
}
