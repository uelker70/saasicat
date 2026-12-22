// An operator's write-off of what an invoice still owes, over an installation
// in memory whose invoices, attempts and payments are kept as the persistence
// contract holds both adapters to keep them (`SC-PRIC-125`, `SC-ADM-064`).

import { InvoiceWriteOffService } from '../../dist/billing/index.js';
import { COLLECTING_SETTINGS, anInvoiceToCollect } from './invoice-collection.js';
import { RollbackRunner } from './payments.js';

/** 10:00 in Berlin on 20 March, when the operator writes the invoice off. */
export const WRITTEN_OFF_AT = new Date('2026-03-20T09:00:00.000Z');

export const REASON = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';

export const OPERATOR = 'operator:anna';

/**
 * The write-off over `installation`: its invoices, the journal's turn of the
 * account, its subscribers, payments and attempts, and `deletions` as the
 * records of each tenant's deletion.
 */
export function writeOffsOver(
    installation,
    { deletions = [], ledger = installation.ledger, invoices = installation.store } = {},
) {
    const service = new InvoiceWriteOffService(
        invoices,
        ledger,
        installation.subscribers,
        installation.payments,
        installation.collections,
        COLLECTING_SETTINGS,
        new RollbackRunner([installation.payments]),
        {
            findForSubscriber: async (subscriberId) =>
                structuredClone(deletions.filter((each) => each.subscriberId === subscriberId)),
        },
    );
    service.onModuleInit();
    return service;
}

/**
 * `t1`'s February invoice, its subscriber paying by `method` and live for no
 * tenant since its deletion closed on 10 March; `before` runs while the
 * tenant is still live, and `kept` is what else the installation keeps, as
 * `anInvoiceToCollect` takes it.
 */
export async function anInvoiceOfAFormerCustomer(
    method = 'card',
    before = async () => {},
    kept = {},
) {
    const installation = await anInvoiceToCollect(method, kept);
    await before(installation);
    await installation.subscriberRepository.unlinkTenant(
        't1',
        new Date('2026-03-10T09:00:00.000Z'),
    );
    return installation;
}
