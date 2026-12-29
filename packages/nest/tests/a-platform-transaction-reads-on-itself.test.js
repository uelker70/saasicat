// While a transaction is open, everything the platform reads and writes runs on
// it. A query beside it runs on another connection: it does not see what the
// transaction wrote, it carries no tenant under row-level security — where an
// installation refuses it, or the policy answers it with nothing —, and it
// waits for a second connection while the first holds its locks.
//
// The sources are read by `helpers/queries-beside-a-transaction.js`, which says
// what counts as a port, when a transaction is at hand and what the three rules
// are. A call that runs beside one on purpose is listed below with the reason;
// each name stands for one call, and one that no longer matches any fails.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { described, queriesBesideATransaction } from './helpers/queries-beside-a-transaction.js';

const PLAN_CATALOGUE =
    'The plan catalogue belongs to no tenant, and the store offers no read of it on a transaction.';

const ONCE_COMMITTED =
    'Runs once the transaction has committed, in a step handed to `afterCommit`: none is open.';

/**
 * The calls that run beside a transaction on purpose: why they may, and each
 * by the function it is written in and what it calls. A function that makes
 * one call twice is named twice.
 */
const ON_PURPOSE = [
    {
        why: PLAN_CATALOGUE,
        calls: [
            ['SubscriptionBundlesService.surroundingsOf', 'planNamed'],
            ['SubscriptionBundlesService.surroundingsOf', 'plansAheadNamed'],
            [
                'SubscriptionBundlesService.surroundingsOf',
                'SubscriptionBundlesService.standingNames',
            ],
            ['AnnouncedMoveService.endedBy', 'AnnouncedMoveService.asLeftBehind'],
            ['AnnouncedMoveService.endedBy', 'standingNamesFrom'],
            ['SubscriptionReturnService.chargedPeriodRefusalOf', 'PlanCatalogSource.current'],
            ['SubscriptionReturnService.versionSold', 'PlanCatalogSource.current'],
            ['PlanChangePreviewService.startsAgainInRhythm', 'PlanCatalogSource.current'],
            ['CheckoutOfferPricing.assertPricedByCatalogue', 'PlanRepository.findVersionById'],
            ['CheckoutOfferPricing.assertPricedByCatalogue', 'CheckoutOfferPricing.planNamed'],
            ['CheckoutOfferPricing.heldByTheOffer', 'PlanRepository.findVersionById'],
            ['CheckoutOfferPricing.heldByTheOffer', 'CheckoutOfferPricing.planNamed'],
            ['CheckoutOfferPricing.compute', 'PlanRepository.findByKey'],
            ['CheckoutOfferService.conclude', 'CheckoutOfferPricing.standingNames'],
            ['CheckoutOfferService.stillIncluded', 'CheckoutOfferPricing.standingNames'],
        ],
    },
    {
        why:
            'Weighs bookings, notices and versions handed to it, each read on the transaction ' +
            'before, and no account.',
        calls: [['AnnouncedMoveService.endedBy', 'addOnsOfAScheduledChange']],
    },
    {
        why:
            'What each feature needs belongs to no tenant, and the store offers no read of it on ' +
            'a transaction. The routes read it before their lock; this is for a caller that ' +
            'books on a transaction of its own and names none.',
        calls: [
            [
                'SubscriptionBundlesService.dependencyRefusalOf',
                'SubscriptionBundlesService.featureNeedsOf',
            ],
        ],
    },
    {
        why:
            'Whether an add-on was deleted from the catalogue is asked of no tenant’s data, and ' +
            'the store offers no read of it on a transaction.',
        calls: [
            [
                'SubscriptionBundlesService.addBundleToSubscription',
                'SubscriptionBundlesService.bookingRefusal',
            ],
            ['CheckoutOfferPricing.bundleVersionsFor', 'BundleRepository.findById'],
            ['CheckoutOfferService.assertBundleVersionsStillBookable', 'BundleRepository.findById'],
        ],
    },
    {
        why:
            'The promotions are the operator’s, of no tenant; an offer is priced with them as ' +
            'they stand, and a conclusion whose price they changed is refused.',
        calls: [['CheckoutOfferPricing.compute', 'PromotionRepository.list']],
    },
    {
        why:
            'Which features are withdrawn from everybody, and which are only planned, holds for ' +
            'the whole installation and names no tenant.',
        calls: [
            ['EntitlementService.deriveLimits', 'EntitlementService.withdrawalsOnRecord'],
            ['EntitlementService.deriveLimits', 'PlanCatalogSource.current'],
        ],
    },
    {
        why:
            'Judges a code by the plan catalogue, which belongs to no tenant, and by whether the ' +
            'address is a customer already. That must not be asked on the transaction: a ' +
            'conclusion wrote the contract there just before, and would find its own customer.',
        calls: [
            ['PromoCodesService.check', 'PromoCodesService.judge'],
            ['PromoCodesService.redeemInTransaction', 'PromoCodesService.judge'],
        ],
    },
    {
        why:
            'The record of an attempt at a code belongs to no tenant, and outlives the ' +
            'transaction a refusal rolls back.',
        calls: [['PromoCodesService.checkRecorded', 'PromoCodeValidationLogRepository.log']],
    },
    {
        why:
            'Where the subscriber of a gateway’s session was joined into another: asked of what ' +
            'is committed, the first time and, once the wait for a join is over, again.',
        calls: [
            ['SubscriberPaymentMethodService.completeSetupFor', 'SubscriberService.currentIdOf'],
            ['SubscriberPaymentMethodService.completeSetupFor', 'SubscriberService.currentIdOf'],
        ],
    },
    {
        why:
            'Reads what another operator committed in the meantime, to say so in the refusal; a ' +
            'withdrawal belongs to no tenant.',
        calls: [
            ['FeatureWithdrawalService.liftAcrossTenants', 'FeatureWithdrawalRepository.findById'],
        ],
    },
    {
        why:
            'A sign-up not completed belongs to no tenant yet, and was committed before its ' +
            'payment form opened.',
        calls: [
            [
                'RegistrationPaymentService.pendingFor',
                'PendingRegistrationRepository.findByCheckoutSession',
            ],
        ],
    },
    {
        why: ONCE_COMMITTED,
        calls: [
            [
                'InvoiceCollectionService.followPagePaymentTakenBack',
                'InvoiceCollectionService.auditWithdrawn',
            ],
            ['InvoicePaymentService.collectionReported', 'InvoicePaymentService.reportOutcome'],
            ['InvoicePaymentService.collectionReported', 'InvoicePaymentService.reportPageOutcome'],
            ['InvoicePaymentService.refundReported', 'InvoicePaymentService.reportRefund'],
            ['InvoicePaymentService.reversalReported', 'InvoicePaymentService.reportReversal'],
            ['RegistrationPaymentService.activate', 'RegistrationPaymentService.record'],
            ['RegistrationPaymentService.activate', 'RegistrationPaymentService.record'],
            ['RegistrationPaymentService.noteFailure', 'RegistrationPaymentService.record'],
            ['SubscriberPaymentMethodService.recordConfirmed', 'listener'],
        ],
    },
    {
        why: 'Puts the step on the list that runs after the commit; nothing runs here.',
        calls: [['PaymentCallbackService.handle', 'step']],
    },
    {
        why: 'Only where the caller handed no transaction over, so that none is open.',
        calls: [
            ['CheckoutOfferService.conclude', 'TransactionRunner.run'],
            ['SubscriptionContractFreezeService.toldOf', 'SubscriptionRepository.findByTenantId'],
            [
                'CheckoutOfferService.conclude',
                'SubscriptionReturnService.makeWhatWasDueBeforeTheEnd',
            ],
            ['CheckoutOfferService.conclude', 'SubscriptionReturnService.recordWhatWaited'],
            ['CheckoutOfferService.conclude', 'CheckoutOfferService.endTheIncludedOnce'],
            ['CheckoutOfferService.answerStanding', 'CheckoutOfferService.endTheIncludedOnce'],
            ['CheckoutOfferPricing.pricePromoCode', 'PromoCodesService.preview'],
            ['SubscriptionContractService.writeSuccessor', 'TransactionRunner.run'],
        ],
    },
    {
        why:
            'The audit log is written beside the transaction of a caller that concludes on its ' +
            'own: the entry stands before that commits, and stays where it rolls back.',
        calls: [
            ['CheckoutOfferService.conclude', 'SubscriptionReturnService.auditReturnThroughOffer'],
        ],
    },
].flatMap(({ why, calls }) => calls.map(([within, called]) => ({ within, calls: called, why })));

/** `found` without the calls `allowed` names, one entry for one call, and the entries left over. */
function besides(found, allowed) {
    const left = [...allowed];
    const unexplained = found.filter((call) => {
        const at = left.findIndex(
            (entry) => entry.within === call.within && entry.calls === call.calls,
        );
        if (at >= 0) left.splice(at, 1);
        return at < 0;
    });
    return { unexplained, left };
}

const PORTS = `
import type {
    SubscriptionContractRepository,
    TenantAccessHoldPort,
    TransactionContext,
    TransactionRunner,
} from '@saasicat/core';
`;

const samples = {};
let found;

/**
 * What the rules name in a class that has both ports and a runner, and `body`
 * for its methods. All samples are read as one program, once the first is
 * asked for.
 */
function aClassWith(body) {
    const name = `sample-${Object.keys(samples).length + 1}.ts`;
    const text = `${PORTS}
export class Example {
    constructor(
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null,
        private readonly holds: TenantAccessHoldPort,
        private readonly runner: TransactionRunner,
    ) {}
${body}
}
`;
    samples[name] = text;
    const written = (line) => text.split('\n')[line - 1].trim();
    return () => {
        found ??= queriesBesideATransaction(samples);
        const here = ({ file }) => file === `packages/nest/src/${name}`;
        return {
            hits: found.hits.filter(here).map(({ rule, calls, within, line }) => ({
                rule,
                calls,
                within,
                at: written(line),
            })),
            unjudged: found.unjudged.filter(here).map(({ line }) => written(line)),
        };
    };
}

describe('a query beside an open transaction is found in the sources', () => {
    const withoutIt = aClassWith(`
    async read(tx: TransactionContext) {
        await this.contracts?.list({}, tx);
        return this.contracts?.list({});
    }`);
    test('rule 1: a port method that takes the transaction, called without it', () => {
        const { hits } = withoutIt();

        assert.deepEqual(hits, [
            {
                rule: 1,
                calls: 'SubscriptionContractRepository.list',
                within: 'Example.read',
                at: 'return this.contracts?.list({});',
            },
        ]);
    });

    const takingNone = aClassWith(`
    read() {
        return this.runner.run(async (tx) => {
            await this.holds.lockOpen('h', tx);
            await this.holds.listAllOf('t');
            return this.runner.run(async (inner) => this.holds.lockOpen('h', inner));
        });
    }`);
    test('rule 2: a port method that takes none, and a transaction opened inside another', () => {
        const { hits } = takingNone();

        assert.deepEqual(
            hits.map(({ rule, calls }) => [rule, calls]),
            [
                [2, 'TenantAccessHoldPort.listAllOf'],
                [2, 'TransactionRunner.run'],
            ],
        );
    });

    const throughOthers = aClassWith(`
    async read(tx: TransactionContext) {
        await this.direct(tx);
        await this.direct();
        return this.indirect();
    }
    private indirect() {
        return this.direct();
    }
    private direct(tx?: TransactionContext) {
        return this.contracts?.list({}, tx);
    }`);
    test('rule 3: a function of the platform that reaches one through others, and is not handed the transaction', () => {
        const { hits } = throughOthers();

        assert.deepEqual(hits, [
            {
                rule: 3,
                calls: 'Example.direct',
                within: 'Example.read',
                at: 'await this.direct();',
            },
            {
                rule: 3,
                calls: 'Example.indirect',
                within: 'Example.read',
                at: 'return this.indirect();',
            },
        ]);
    });

    const inAField = aClassWith(`
    async asked({ tx, at }: { readonly tx?: TransactionContext; readonly at: Date }) {
        await this.contracts?.list({ runningFrom: at }, tx);
        return this.contracts?.list({ runningFrom: at });
    }
    unnamed() {
        return this.runner.run(() => this.contracts!.list({}));
    }`);
    test('a transaction is at hand in a field of a parameter, and in a callback that does not name it', () => {
        const { hits } = inAField();

        assert.deepEqual(
            hits.map(({ rule, within }) => [rule, within]),
            [
                [1, 'Example.asked'],
                [1, 'Example.unnamed'],
            ],
        );
    });

    const derived = aClassWith(`
    async read(tx: Parameters<TenantAccessHoldPort['lockOpen']>[1]) {
        await this.holds.lockOpen('h', tx);
        return this.holds.listAllOf('t');
    }`);
    test('a transaction is one by a type derived from a port as well', () => {
        assert.deepEqual(
            derived().hits.map(({ calls }) => calls),
            ['TenantAccessHoldPort.listAllOf'],
        );
    });

    const ownInterfaces = aClassWith(`
    async read(tx: TransactionContext, kept: Kept, asked: Asked) {
        await kept.look(tx);
        await kept.look();
        return asked.look();
    }
}
interface Kept {
    look(tx?: TransactionContext): Promise<unknown>;
}
interface Asked {
    look(): Promise<unknown>;
    now(): Date;
}
export class KeepsIt implements Kept {
    constructor(private readonly holds: TenantAccessHoldPort) {}
    look(tx?: TransactionContext) {
        return tx ? this.holds.lockOpen('h', tx) : Promise.resolve(null);
    }
    static today(tx: TransactionContext, asked: Asked) {
        return [tx, asked.now()];
    }`);
    test('an interface of the platform is followed into the class that implements it, and is a port without one', () => {
        assert.deepEqual(
            ownInterfaces().hits.map(({ rule, calls }) => [rule, calls]),
            [
                [3, 'KeepsIt.look'],
                [2, 'Asked.look'],
            ],
        );
    });

    const givenFromOutside = aClassWith(`
    read(look: () => Promise<void>, lookOn: (tx: TransactionContext) => Promise<void>) {
        return this.runner.run(async (tx) => {
            await lookOn(tx);
            await look();
        });
    }`);
    test('a function given where none is written, and run inside one, is left for a reader to judge', () => {
        const { hits, unjudged } = givenFromOutside();

        assert.deepEqual(hits, []);
        assert.deepEqual(unjudged, ['await look();']);
    });

    const onIt = aClassWith(`
    async read() {
        await this.contracts?.list({});
        return this.runner.run((tx) => this.on({ tx }));
    }
    private async on(open: { readonly tx: TransactionContext }) {
        const { tx } = open;
        await this.nested({ on: open });
        return this.contracts?.list({}, tx);
    }
    private nested({ on }: { readonly on: { readonly tx: TransactionContext } }) {
        return this.contracts?.list({}, on.tx);
    }`);
    test('a query on the transaction, and one where none is open, is neither', () => {
        const { hits, unjudged } = onIt();

        assert.deepEqual([hits, unjudged], [[], []]);
    });
});

// @requirement SC-COMP-025 — The platform reads and writes a tenant's data on the transaction it has open
describe('a platform transaction reads on itself', () => {
    const { hits, unjudged, judged } = queriesBesideATransaction();
    const { unexplained, left } = besides([...hits, ...unjudged], ON_PURPOSE);

    test('no query of the platform runs beside a transaction at hand', () => {
        assert.ok(judged > 0, 'the premise: the sources hold calls where one is at hand');
        assert.deepEqual(
            unexplained.map(described),
            [],
            'Hand the transaction on, or list the call with why it runs beside it.',
        );
    });

    test('every call listed as beside one on purpose is still there', () => {
        assert.deepEqual(left, []);
    });
});
