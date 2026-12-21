// A replacement is a business letter of its own issue date: while
// `config/saas.yaml` names the entity the cancelled invoice named, the
// replacement carries the address and the footer lines the file names on the
// day of the cancellation, and a correction of that entity declared since; the
// cancellation invoice keeps everything of the invoice it cancels. A file that
// names another entity leaves the replacement with the cancelled invoice's
// issuer and no footer lines, since the account and the register they name are
// not that entity's.
//
// The file is changed between the invoice and its cancellation as a restart
// with a changed file changes it: the services read the settings they were
// given, so the test edits that same object.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    COLLECTING_SETTINGS,
    ISSUED,
    aCollectingInstallation,
    clockFrom,
    FIRST_RUN,
} from './helpers/invoice-collection.js';
import { ISSUER } from './helpers/invoice-run.js';
import { FakeAppliedSettingsPort, recordedCorrection } from './helpers/applied-settings-port.js';

/** 10:00 in Berlin on 20 March, when the operator cancels the invoice of February. */
const CANCELLED_AT = new Date('2026-03-20T09:00:00.000Z');

const REQUEST = { reason: 'The billing address was wrong.' };

const FOOTER_THEN = ['Issuer GmbH · Werkstraße 5 · 80331 München', 'Tel. +49 89 100 200'];

const FOOTER_NOW = ['Issuer GmbH · Neue Straße 7 · 80333 München', 'Tel. +49 89 300 400'];

/** The issuer as the file names it once it moved, the same entity. */
const MOVED = { ...ISSUER, addressLine1: 'Neue Straße 7', postalCode: '80333' };

/**
 * An installation whose file names `ISSUER` and `FOOTER_THEN` when the February
 * invoice is issued, and `issuer` and `FOOTER_NOW` from then on; `changes` is
 * what the record of the starts holds by the cancellation.
 */
async function anInvoiceUnderAFileThatChanged(issuer, changes = []) {
    const settings = {
        ...COLLECTING_SETTINGS,
        invoicing: { ...COLLECTING_SETTINGS.invoicing, footer: FOOTER_THEN },
    };
    const appliedSettings = new FakeAppliedSettingsPort();
    const installation = aCollectingInstallation({ settings, appliedSettings });
    const paying = await installation.aPayingSubscriber('t1', 'card');
    const invoice = await installation.anInvoiceMailed(paying.subscriber.id, ISSUED);

    settings.issuer = issuer;
    settings.invoicing = { ...settings.invoicing, footer: FOOTER_NOW };
    appliedSettings.changes = changes;

    const cancelled = await installation.cancellation.cancel(
        invoice.id,
        REQUEST,
        'operator:anna',
        CANCELLED_AT,
    );
    return { invoice, ...cancelled };
}

/** What of an invoice names its issuer: the issuer and the footer lines. */
const issuerSideOf = (invoice) => [invoice.issuer, invoice.footer];

// @requirement SC-PRIC-126 — An issued invoice is never edited; a cancellation corrects it, keeping a reduction
describe('a replacement names the issuer as the file names it on the day it is issued', () => {
    clockFrom(FIRST_RUN);

    test('the same entity moved: the new address and footer on the replacement, the old ones on the cancellation invoice', async () => {
        const { invoice, cancellationInvoice, replacement } =
            await anInvoiceUnderAFileThatChanged(MOVED);

        assert.deepEqual(issuerSideOf(invoice), [
            { ...ISSUER, taxNumber: null, addressLine2: null },
            FOOTER_THEN,
        ]);
        assert.deepEqual(issuerSideOf(replacement), [
            { ...MOVED, taxNumber: null, addressLine2: null },
            FOOTER_NOW,
        ]);
        assert.deepEqual(issuerSideOf(cancellationInvoice), issuerSideOf(invoice));
    });

    // @requirement SC-PRIC-092 — An invoice carries the issuer and the subscriber as they were on the day it was issued
    test('a correction of the entity declared since: the corrected name on the replacement, the old one on the cancellation invoice', async () => {
        const renamed = { ...MOVED, legalName: 'Issuer Software GmbH' };

        const { invoice, cancellationInvoice, replacement } = await anInvoiceUnderAFileThatChanged(
            { ...renamed, correctionOf: { legalName: ISSUER.legalName, reason: 'Renamed' } },
            [recordedCorrection('2026-03-01', ISSUER, renamed, 'Renamed')],
        );

        assert.deepEqual(issuerSideOf(replacement), [
            { ...renamed, taxNumber: null, addressLine2: null },
            FOOTER_NOW,
        ]);
        assert.deepEqual(issuerSideOf(cancellationInvoice), issuerSideOf(invoice));
    });

    test('another entity, connected by nothing recorded: the replacement keeps the cancelled invoice’s issuer, and no footer lines', async () => {
        const { invoice, cancellationInvoice, replacement } = await anInvoiceUnderAFileThatChanged({
            ...MOVED,
            legalName: 'Successor AG',
            vatId: 'DE999999999',
        });

        assert.deepEqual(issuerSideOf(replacement), [invoice.issuer, []]);
        assert.deepEqual(issuerSideOf(cancellationInvoice), issuerSideOf(invoice));
    });
});
