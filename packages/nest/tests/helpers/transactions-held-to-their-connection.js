// Stores whose transaction is held to the connection it opened on, as an
// installation with row-level security holds it: while a transaction is open,
// a query that is not handed that transaction is refused. Such a query would
// run on another connection, where neither what the transaction wrote nor the
// tenant it was opened for is seen, so a layer that sets the tenant on the
// transaction's connection refuses it rather than answer from outside.

import { AsyncLocalStorage } from 'node:async_hooks';

import { FakeTransactionRunner } from '../../dist/testing/index.js';

export class TransactionsHeldToTheirConnection {
    #open = new AsyncLocalStorage();
    /** Every query refused, as `<store>.<method>`. */
    refused = [];

    /** A runner whose transaction, one of `runner`'s, is open while its work runs. */
    runner(runner = new FakeTransactionRunner()) {
        return { run: (work) => runner.run((tx) => this.#open.run(tx, () => work(tx))) };
    }

    /**
     * `port` as `name`, each of its methods refused while a transaction is
     * open and the call is not handed it; outside a transaction, as it is.
     */
    held(port, name) {
        return new Proxy(port, {
            get: (target, key) => {
                const member = target[key];
                if (typeof member !== 'function') return member;
                return (...args) => {
                    const open = this.#open.getStore();
                    if (open !== undefined && !args.includes(open)) {
                        const query = `${name}.${String(key)}`;
                        this.refused.push(query);
                        throw new Error(`${query} ran beside the open transaction.`);
                    }
                    return member.apply(target, args);
                };
            },
        });
    }
}
