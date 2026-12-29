// What the two quarter-hourly runs write to the application's log about what
// they hold. A hold somebody can lift is logged by every run. One nothing
// recorded later lifts, a contract without confirmed parties, is logged once
// per process: a line every quarter of an hour would bury the others.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';
import { CONTRACT_ERROR_CODES, INVOICE_ERROR_CODES } from '@saasicat/core';

import { aConfirmingInstallation } from './helpers/contract-confirmations.js';
import { anInvoicingInstallation } from './helpers/invoice-run.js';

const AT = new Date('2026-02-01T12:00:00.000Z');

afterEach(() => mock.restoreAll());

/** The warnings that name `code`, collected from now on. */
function warningsOf(code) {
    const warnings = [];
    mock.method(Logger.prototype, 'warn', (message) => {
        if (String(message).includes(code)) warnings.push(String(message));
    });
    return warnings;
}

describe('a hold nothing recorded later lifts', () => {
    test('is logged by the first invoice run and by no later one, once per contract', async () => {
        const warnings = warningsOf(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED);
        const installation = anInvoicingInstallation();
        for (const tenant of ['t1', 't2']) {
            const contract = await installation.aContract(await installation.aSubscriber(tenant), {
                partiesMigrated: true,
            });
            installation.charge(contract, 'plan', { subscriptionId: `sub-${tenant}` });
        }

        assert.equal((await installation.run()).held, 2);
        assert.equal((await installation.run()).held, 2);

        assert.equal(warnings.length, 2);
        for (const warning of warnings) assert.doesNotMatch(warning, /next run tries again/);
    });

    test('is logged by the first confirmation run and by no later one', async () => {
        const warnings = warningsOf(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED);
        const installation = aConfirmingInstallation();
        await installation.aConfirmableContract('t1', { partiesMigrated: true });

        assert.equal((await installation.confirmations.archiveDue(AT)).held, 1);
        assert.equal((await installation.confirmations.archiveDue(AT)).held, 1);

        assert.equal(warnings.length, 1);
        assert.doesNotMatch(warnings[0], /next run tries again/);
    });
});

describe('a hold somebody can lift', () => {
    test('is logged by every confirmation run', async () => {
        const warnings = warningsOf(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL);
        const installation = aConfirmingInstallation();
        await installation.aConfirmableContract('t1', { details: { invoiceEmail: null } });
        await installation.confirmations.archiveDue(AT);

        await installation.confirmations.deliverDue();
        await installation.confirmations.deliverDue();

        assert.equal(warnings.length, 2);
        for (const warning of warnings) assert.match(warning, /The next run tries again/);
    });
});
