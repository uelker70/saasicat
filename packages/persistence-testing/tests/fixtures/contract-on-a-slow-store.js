// Runs the contract against the in-memory harness as a store whose calls are
// slow, whose locks are missing, or whose rows are locked — whichever shape
// `a-race-does-not-go-by-the-clock.test.js` asks for. Spawned in a process of
// its own, because a suite that is meant to fail cannot run inside the test
// file that checks it.
//
// The store says it locks pessimistically, so that the scenarios about locks
// run. Only the shapes built on `lockRows` have a lock behind that claim; on
// the others a scenario that shows a call waiting has to be refused.

import { persistenceAdapterContract } from '../../dist/index.js';

import { createMemoryHarness, MEMORY_HARNESS_GAPS } from '../support/memory-harness.js';

/** Longer than a scenario holds what two calls meet at, and far below its two-second limit. */
const LATE_MS = 300;
/** Longer than the head start one call has over another, and shorter than what it holds. */
const FIRST_LATE_MS = 200;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Replaces `port[method]` by what `wrap` makes of it. */
function wrapped(port, method, wrap) {
    port[method] = wrap(port[method].bind(port));
}

/** Runs `before` ahead of every call of `port[method]`, with what it was called with. */
function preceded(port, method, before) {
    wrapped(port, method, (call) => async (...args) => {
        await before(...args);
        return call(...args);
    });
}

/**
 * Runs `before` ahead of every transaction begun while another is open, and
 * answers a promise for the moment none is open any more.
 */
function besideAnother(adapter, before = async () => {}) {
    let open = 0;
    let waiting = [];
    wrapped(adapter.transactionRunner, 'run', (run) => async (work) => {
        const beside = open > 0;
        open += 1;
        try {
            if (beside) await before();
            return await run(work);
        } finally {
            open -= 1;
            if (open === 0) {
                for (const resolve of waiting) resolve();
                waiting = [];
            }
        }
    });
    return () => (open === 0 ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve)));
}

/** The calls that meet at a lock on a store that locks its rows, and what each locks. */
const LOCKING = [
    ['subscriptionRepository', 'findByTenantIdLocked', (tenantId) => tenantId],
    ['paymentEventLog', 'claim', ({ sessionId }) => sessionId],
    ['subscriberPaymentMethodRepository', 'recordConfirmed', (method) => method.paymentMethodRef],
    ['subscriberPaymentRepository', 'recordRefund', (refund) => refund.paymentRef],
];

/**
 * Lets one transaction at a time past the calls of `LOCKING` that lock one
 * thing: a second waits until the first has ended, as at a row lock. Answers
 * how many wait now, and how many waits began so far.
 */
function lockRows(adapter) {
    const holders = new Map();
    const waits = { now: 0, soFar: 0 };
    wrapped(adapter.transactionRunner, 'run', (run) => async (work) => {
        let end = () => {};
        const ended = new Promise((resolve) => (end = resolve));
        let own;
        try {
            return await run((tx) => {
                own = tx;
                tx.ended = ended;
                return work(tx);
            });
        } finally {
            for (const [key, holder] of holders) {
                if (holder === own) holders.delete(key);
            }
            end();
        }
    });
    for (const [port, method, lockedBy] of LOCKING) {
        wrapped(adapter[port], method, (call) => async (what, tx) => {
            const key = `${port}:${lockedBy(what)}`;
            for (;;) {
                const holder = holders.get(key);
                if (!holder || holder === tx) break;
                waits.now += 1;
                waits.soFar += 1;
                await holder.ended;
                waits.now -= 1;
            }
            if (tx) holders.set(key, tx);
            return call(what, tx);
        });
    }
    return waits;
}

/** Every write the scenarios make beside an open transaction, on a connection without one. */
const WRITES_BESIDE = [
    ['invoicePaymentLinkRepository', 'recordOpened'],
    ['subscriberLedgerRepository', 'recordCharges'],
    ['subscriberRepository', 'updateContact'],
    ['subscriptionBundleRepository', 'add'],
    ['promoCodeRedemptionRepository', 'create'],
    ['tenantSubscriptionWrite', 'cancelSubscription'],
    ['promoCodeHoldRepository', 'release'],
    ['invoiceCollectionRepository', 'abandonPaid'],
    ['subscriberPaymentRepository', 'recordPayment'],
    ['subscriberPaymentRepository', 'recordRefund'],
    ['tenantAccessHolds', 'lift'],
    ['subscriptionBundleRepository', 'openFirstPeriod'],
    ['subscriptionBundleRepository', 'openNextPeriod'],
];

/** What the first of two calls writes, for the scenarios that give it a head start. */
const FIRST_WRITES = [
    ['paymentEventLog', 'claim'],
    ['subscriberPaymentMethodRepository', 'recordConfirmed'],
    ['subscriberPaymentRepository', 'recordRefund'],
];

const SHAPES = {
    /** No lock, and every call as fast as it gets. */
    unlocked: () => {},
    /** No lock, and whatever a scenario starts beside an open transaction comes late. */
    late: ({ adapter }) => {
        const later = () => pause(LATE_MS);
        besideAnother(adapter, later);
        for (const [port, method] of WRITES_BESIDE) preceded(adapter[port], method, later);
    },
    /** The gateway's answer is written only once no transaction is open. */
    answerWaits: ({ adapter }) => {
        const noneOpen = besideAnother(adapter);
        preceded(adapter.invoicePaymentLinkRepository, 'recordOpened', noneOpen);
    },
    /** A transaction begun beside another fails before it does anything. */
    besideFails: ({ adapter }) => {
        besideAnother(adapter, () => {
            throw new Error('no second connection');
        });
    },
    /**
     * Rows are locked, and in each scenario the first write of `FIRST_WRITES`
     * made on a transaction comes late.
     */
    firstLate: (harness) => {
        lockRows(harness.adapter);
        let written = false;
        wrapped(harness, 'reset', (reset) => async () => {
            written = false;
            await reset();
        });
        for (const [port, method] of FIRST_WRITES) {
            preceded(harness.adapter[port], method, async (...args) => {
                if (written || args.at(-1)?.memoryTx === undefined) return;
                written = true;
                await pause(FIRST_LATE_MS);
            });
        }
    },
    /** Rows are locked, whoever asks second comes late, and nobody says who waits. */
    locksRows: ({ adapter }) => {
        lockRows(adapter);
        besideAnother(adapter, () => pause(LATE_MS));
    },
    /**
     * Rows are locked, and the harness is told who waits only once no
     * transaction is open, as where its pool has no connection beside those
     * the scenario holds.
     */
    locksRowsAndSaysSoTooLate: (harness) => {
        const waits = lockRows(harness.adapter);
        const noneOpen = besideAnother(harness.adapter);
        harness.sessionsWaitingForALock = async () => {
            await noneOpen();
            return waits.now;
        };
    },
    /**
     * Rows are locked, and the harness says who waits. A scenario that asks
     * again about a wait it was told of goes on holding for no reason, and is
     * failed here.
     */
    locksRowsAndSaysSo: (harness) => {
        const waits = lockRows(harness.adapter);
        let told = 0;
        harness.sessionsWaitingForALock = async () => {
            if (waits.now === 0) return 0;
            if (told === waits.soFar) {
                throw new Error('asked again about a wait it had been told of');
            }
            told = waits.soFar;
            console.log('told of a wait');
            return waits.now;
        };
    },
};

const shape = SHAPES[process.env.CONTRACT_STORE];
if (!shape) throw new Error(`unknown CONTRACT_STORE: ${process.env.CONTRACT_STORE}`);

persistenceAdapterContract({
    name: `in-memory adapter, ${process.env.CONTRACT_STORE}`,
    create: async () => {
        const harness = createMemoryHarness();
        harness.adapter.capabilities.pessimisticLocking = true;
        shape(harness);
        return harness;
    },
    gaps: MEMORY_HARNESS_GAPS,
});
