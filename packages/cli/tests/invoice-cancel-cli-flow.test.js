// `<app> invoices cancel`, as an operator runs it: first to see what the
// cancellation would write, then with `--apply` to write it, with the second
// factor and, against production, a confirmation.
//
// The cancellation itself is `@saasicat/nest`'s and tested there. Here it is
// stood in for, so that a test can tell what the command asked for, what it
// passed on, what it recorded in the audit log, what it printed and which exit
// code a script sees.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ConflictException,
    InternalServerErrorException,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';

import { InvoiceCancelCliFlow, InvoicesCancelCommand, InvoicesCommands } from '../dist/index.js';
import { cliErrorOf, printed, recordingContext } from './helpers/operator-cli.js';

const OPTIONS = {
    invoice: 'AHP-2026-000123',
    reason: 'The billing address was wrong.',
};

const CANCELLED = {
    cancellation: {
        id: 'cancellation-1',
        cancelledInvoiceId: 'invoice-1',
        reason: OPTIONS.reason,
        correctedSubscriber: { city: { previous: 'Hamburg', corrected: 'Bremen' } },
        deliverTo: null,
    },
    cancellationInvoice: {
        number: 'AHP-2026-000140',
        tenantId: 't1',
        correction: { kind: 'cancellation', of: { number: 'AHP-2026-000123' } },
    },
    replacement: { number: 'AHP-2026-000141', paidOnIssue: 0, currency: 'EUR' },
    lines: [],
    counterEntries: [],
    accountMoves: [],
    accountEntries: [],
    credits: [],
    withdrawnCollections: 0,
};

function setUp({
    refusal = null,
    numbered = { invoiceId: 'invoice-1', tenantId: 't1' },
    bypass = 'bound',
    cancelled = CANCELLED,
} = {}) {
    const calls = [];
    // Where row-level security is on, a tenant read outside the bypass frame is none.
    let lifted = false;
    const rlsBypass = {
        async runWithBypass(fn) {
            lifted = true;
            try {
                return await fn();
            } finally {
                lifted = false;
            }
        },
    };
    const tenants = {
        async getTenantDetail(slug) {
            calls.push(['tenant', slug]);
            if (bypass === 'bound' && !lifted) {
                throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
            }
            if (slug !== 'acme') throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
            return { id: 't1', slug };
        },
    };
    const cancellations = {
        async invoiceNumbered(number) {
            calls.push(['numbered', number]);
            return numbered;
        },
        async preview(invoiceId, request) {
            calls.push(['preview', invoiceId, request]);
            if (refusal) throw refusal;
            return {
                cancelled: {
                    number: OPTIONS.invoice,
                    currency: 'EUR',
                    subscriber: { legalName: 'Müller & Söhne GmbH' },
                    lines: [],
                },
                cancellation: { totalGross: 58.31, currency: 'EUR', issueDate: '2026-03-20' },
                replacement: {
                    totalGross: 58.31,
                    currency: 'EUR',
                    issueDate: '2026-03-20',
                    lines: [],
                },
                lines: [],
                accountMoves: [],
                movedIn: 58.31,
                credited: 0,
                reason: request.reason,
                deliverTo: request.deliverTo,
            };
        },
        async cancel(invoiceId, request, cancelledBy) {
            calls.push(['cancel', invoiceId, request, cancelledBy]);
            if (refusal) throw refusal;
            return cancelled;
        },
    };
    const ctx = recordingContext();
    const flow = new InvoiceCancelCliFlow(
        ctx,
        tenants,
        cancellations,
        bypass === 'bound' ? rlsBypass : null,
    );
    return { ctx, calls, flow };
}

// @requirement SC-PRIC-118 — An issued invoice is never edited; a cancellation corrects it, keeping a reduction
describe('the preview is the command, and the cancellation the second one', () => {
    test('without --apply it previews the invoice so numbered, and asks for neither factor nor confirmation', async () => {
        const { flow, calls, ctx } = setUp();

        await flow.preview(OPTIONS);

        assert.deepEqual(calls, [
            ['numbered', OPTIONS.invoice],
            [
                'preview',
                'invoice-1',
                { reason: OPTIONS.reason, corrections: {}, deliverTo: null, lines: [] },
            ],
        ]);
        assert.deepEqual(ctx.asked, ['identity', 'super-admin']);
    });

    // @requirement SC-ADM-019 — Early deletion, cancelling an invoice and joining a subscriber need a second factor
    test('with --apply it asks for the second factor and the confirmation, cancels as the operator and records it', async () => {
        const { flow, calls, ctx } = setUp();

        await flow.apply({ ...OPTIONS, yes: true });

        assert.deepEqual(ctx.asked, [
            'identity',
            'super-admin',
            'second factor of user-ops',
            'confirmed with --yes',
            'audit',
        ]);
        assert.deepEqual(calls.at(-1), [
            'cancel',
            'invoice-1',
            { reason: OPTIONS.reason, corrections: {}, deliverTo: null, lines: [] },
            'cli:ops@example.com:deploy-host',
        ]);
        assert.deepEqual(ctx.logged, [
            {
                identity: {
                    email: 'ops@example.com',
                    host: 'deploy-host',
                    actor: 'cli:ops@example.com:deploy-host',
                },
                userId: 'user-ops',
                entity: 'SubscriptionInvoice',
                entityId: 'invoice-1',
                action: 'SUBSCRIPTION_INVOICE_CANCELLED',
                changes: {
                    tenantId: 't1',
                    number: 'AHP-2026-000123',
                    cancellationNumber: 'AHP-2026-000140',
                    replacementNumber: 'AHP-2026-000141',
                    reason: OPTIONS.reason,
                    corrected: ['city'],
                    correctedLines: [],
                    deliverToGiven: false,
                    paidOnIssue: 0,
                    credited: 0,
                    withdrawnCollections: 0,
                    accountMoves: [],
                },
            },
        ]);
    });

    test('passes the corrections and the address on as typed, a correction left empty clearing its detail', async () => {
        const { flow, calls } = setUp();

        await flow.preview({
            ...OPTIONS,
            correct: ['city=Bremen', 'addressLine2='],
            deliverTo: 'accounts@acme.example',
        });

        assert.deepEqual(calls.at(-1)[2], {
            reason: OPTIONS.reason,
            corrections: { city: 'Bremen', addressLine2: null },
            deliverTo: 'accounts@acme.example',
            lines: [],
        });
    });

    // @requirement SC-ADM-035 — The operator says, line by line, what of a cancelled invoice is still owed
    test('passes each line on by its position, not owed as nothing and an amount as typed', async () => {
        const { flow, calls } = setUp();

        await flow.preview({ ...OPTIONS, line: ['2=not-owed', '1=24.50', '3=7'] });

        assert.deepEqual(calls.at(-1)[2].lines, [
            { position: 2, owed: 0 },
            { position: 1, owed: 24.5 },
            { position: 3, owed: 7 },
        ]);
    });
});

// @requirement SC-ADM-042 — An operator lists the invoices of chosen months, summed per tax treatment and rate
describe('the invoice the command names', () => {
    test('is named by its number alone, an invoice of a tenant deleted since included, and no tenant is read', async () => {
        const { flow, calls } = setUp({ numbered: { invoiceId: 'invoice-9', tenantId: 't-gone' } });

        await flow.preview(OPTIONS);

        assert.deepEqual(
            calls.map(([what, id]) => [what, id]),
            [
                ['numbered', OPTIONS.invoice],
                ['preview', 'invoice-9'],
            ],
        );
    });

    test('with --tenant, is cancelled where it was issued for that tenant', async () => {
        const { flow, calls } = setUp();

        await flow.apply({ ...OPTIONS, tenant: 'acme', yes: true });

        assert.deepEqual(calls.slice(0, 2), [
            ['tenant', 'acme'],
            ['numbered', OPTIONS.invoice],
        ]);
        assert.equal(calls.at(-1)[0], 'cancel');
    });

    test('with --tenant, is refused where it was issued for another tenant, asking no second factor and cancelling nothing', async () => {
        const { flow, calls, ctx } = setUp({
            numbered: { invoiceId: 'invoice-1', tenantId: 't-other' },
        });

        const error = await cliErrorOf(() => flow.apply({ ...OPTIONS, tenant: 'acme', yes: true }));

        assert.deepEqual([error.code, error.exitCode], ['INVOICE_TENANT_MISMATCH', 1]);
        assert.match(error.message, /AHP-2026-000123 was not issued for tenant acme/);
        assert.ok(!ctx.asked.some((each) => each.startsWith('second factor')));
        assert.deepEqual(
            calls.filter(([what]) => what === 'preview' || what === 'cancel'),
            [],
        );
    });
});

describe('the tenant the command names', () => {
    test('is read in the bypass frame where one is bound, so row-level security does not hide it', async () => {
        const { flow, calls } = setUp();

        await flow.preview({ ...OPTIONS, tenant: 'acme' });

        assert.deepEqual(calls[0], ['tenant', 'acme']);
    });

    test('is read plainly where none is bound', async () => {
        const { flow, calls } = setUp({ bypass: 'none' });

        await flow.preview({ ...OPTIONS, tenant: 'acme' });

        assert.deepEqual(calls[0], ['tenant', 'acme']);
    });
});

describe('what the command refuses', () => {
    for (const [flag, options] of [
        ['--invoice', { ...OPTIONS, invoice: undefined }],
        ['--reason', { ...OPTIONS, reason: '  ' }],
    ]) {
        // @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
        test(`without ${flag}, cancelling nothing`, async () => {
            const { flow, calls } = setUp();

            const error = await cliErrorOf(() => flow.apply(options));

            assert.deepEqual([error.code, error.exitCode], ['MISSING_FLAG', 1]);
            assert.ok(error.message.startsWith(flag), error.message);
            assert.deepEqual(
                calls.filter(([what]) => what === 'cancel'),
                [],
            );
        });
    }

    for (const [why, correct] of [
        ['a field it does not know', 'email=x@acme.example'],
        ['no equals sign', 'Bremen'],
        ['no field before it', '=Bremen'],
    ]) {
        test(`a correction with ${why}`, async () => {
            const { flow } = setUp();

            const error = await cliErrorOf(() => flow.preview({ ...OPTIONS, correct: [correct] }));

            assert.deepEqual([error.code, error.exitCode], ['INVOICE_CORRECTION_INVALID', 1]);
        });
    }

    // @requirement SC-ADM-035 — The operator says, line by line, what of a cancelled invoice is still owed
    for (const [why, line] of [
        ['no equals sign', '2'],
        ['no position before it', '=24.50'],
        ['position 0', '0=1'],
        ['a position that is no number', 'x=1'],
        ['a position with a leading zero', '02=1'],
        ['nothing after it', '2='],
        ['a word other than not-owed', '2=nothing'],
        ['less than nothing', '2=-1'],
        ['a third decimal', '2=24.505'],
        ['a dot and no decimals', '2=24.'],
        ['a decimal with no whole part', '2=.5'],
    ]) {
        test(`a line with ${why}`, async () => {
            const { flow, calls } = setUp();

            const error = await cliErrorOf(() => flow.preview({ ...OPTIONS, line: [line] }));

            assert.deepEqual([error.code, error.exitCode], ['INVOICE_LINE_INVALID', 1]);
            assert.ok(error.message.includes(`got '${line}'`), error.message);
            assert.deepEqual(
                calls.filter(([what]) => what === 'preview'),
                [],
            );
        });
    }

    // @requirement SC-ADM-035 — The operator says, line by line, what of a cancelled invoice is still owed
    test('a line whose amount takes a comma, saying to use a dot rather than guessing', async () => {
        const { flow } = setUp();

        const error = await cliErrorOf(() => flow.preview({ ...OPTIONS, line: ['2=24,50'] }));

        assert.deepEqual([error.code, error.exitCode], ['INVOICE_LINE_INVALID', 1]);
        assert.match(error.message, /with a dot/);
    });

    test('a tenant it does not know, with the platform’s code', async () => {
        const { flow } = setUp();

        const error = await cliErrorOf(() => flow.preview({ ...OPTIONS, tenant: 'nobody' }));

        assert.deepEqual([error.code, error.exitCode], ['TENANT_NOT_FOUND', 1]);
    });

    test('a number no invoice carries, asking no second factor', async () => {
        const { flow, ctx } = setUp({ numbered: null });

        const error = await cliErrorOf(() => flow.apply(OPTIONS));

        assert.deepEqual([error.code, error.exitCode], ['SUBSCRIPTION_INVOICE_NOT_FOUND', 1]);
        assert.ok(!ctx.asked.some((each) => each.startsWith('second factor')));
    });

    test('an invoice cancelled already with exit code 6, and records nothing', async () => {
        const { flow, ctx } = setUp({
            refusal: new ConflictException({
                code: 'SUBSCRIPTION_INVOICE_ALREADY_CANCELLED',
                message: 'Invoice AHP-2026-000123 is cancelled already.',
            }),
        });

        const error = await cliErrorOf(() => flow.apply({ ...OPTIONS, yes: true }));

        assert.deepEqual(
            [error.code, error.exitCode, error.message],
            [
                'SUBSCRIPTION_INVOICE_ALREADY_CANCELLED',
                6,
                'Invoice AHP-2026-000123 is cancelled already.',
            ],
        );
        assert.deepEqual(ctx.logged, []);
    });

    test('every other refusal with exit code 1 and the platform’s sentence', async () => {
        const { flow } = setUp({
            refusal: new UnprocessableEntityException({
                code: 'SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS',
                message: "The subscriber's record holds no invoice email.",
            }),
        });

        const error = await cliErrorOf(() => flow.preview(OPTIONS));

        assert.deepEqual(
            [error.code, error.exitCode],
            ['SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS', 1],
        );
    });

    for (const [why, failure] of [
        ['a failure of the platform itself', new Error('the database went away')],
        ['a server error', new InternalServerErrorException('the database went away')],
    ]) {
        test(`${why} is not turned into a refusal`, async () => {
            const { flow } = setUp({ refusal: failure });

            await assert.rejects(flow.preview(OPTIONS), (error) => error === failure);
        });
    }
});

describe('the commands', () => {
    test('print the preview, and what the cancellation wrote with --apply', async () => {
        const { flow } = setUp();
        const command = new InvoicesCancelCommand(flow);

        const previewed = await printed(command, OPTIONS);
        const applied = await printed(command, { ...OPTIONS, apply: true, yes: true });

        assert.match(
            previewed,
            /Invoice AHP-2026-000123 of Müller & Söhne GmbH would be cancelled/,
        );
        assert.match(previewed, /Run again with --apply/);
        assert.match(applied, /Cancelled by AHP-2026-000140, replaced by AHP-2026-000141\./);
        assert.match(applied, /^Taken over as paid: 0\.00 EUR$/m);
    });

    test('say after --apply what was taken over and credited, which no preview holds it to', async () => {
        const { flow } = setUp({
            cancelled: {
                ...CANCELLED,
                replacement: { ...CANCELLED.replacement, paidOnIssue: 50 },
                credits: [{ amount: 3.3 }, { amount: 5.01 }],
            },
        });

        const applied = await printed(new InvoicesCancelCommand(flow), {
            ...OPTIONS,
            apply: true,
            yes: true,
        });

        assert.match(
            applied,
            /^Taken over as paid: 50\.00 EUR; credited for the operator to refund: 8\.31$/m,
        );
    });

    test('say after --apply that there is no replacement where nothing was owed any more', async () => {
        const { flow } = setUp({
            cancelled: {
                ...CANCELLED,
                cancellationInvoice: { ...CANCELLED.cancellationInvoice, currency: 'EUR' },
                replacement: null,
                lines: [{ position: 1, standsAt: 49, becomes: 0 }],
                credits: [{ amount: 58.31 }],
            },
        });

        const applied = await printed(new InvoicesCancelCommand(flow), {
            ...OPTIONS,
            apply: true,
            yes: true,
        });

        assert.match(
            applied,
            /Cancelled by AHP-2026-000140; nothing of the invoice is owed any more/,
        );
        assert.match(
            applied,
            /^Taken over as paid: 0\.00 EUR; credited for the operator to refund: 58\.31$/m,
        );
        assert.match(applied, /archives the cancellation invoice and sends it/);
    });

    test('print a preview that names no replacement where nothing is owed any more', () => {
        const { flow } = setUp();

        const previewed = flow.formatPreview({
            cancelled: {
                number: 'AHP-2026-000123',
                currency: 'EUR',
                subscriber: { legalName: 'Müller & Söhne GmbH' },
                lines: [{ position: 1, title: 'Standard' }],
            },
            cancellation: {
                totalGross: -58.31,
                currency: 'EUR',
                issueDate: '2026-03-20',
                dueDate: '2026-03-20',
            },
            replacement: null,
            lines: [{ position: 1, standsAt: 49, becomes: 0 }],
            accountMoves: [],
            movedIn: 0,
            credited: 58.31,
            reason: OPTIONS.reason,
            deliverTo: null,
        });

        assert.match(previewed, /^Replacement: none — nothing of the invoice is owed any more\.$/m);
        assert.match(previewed, /credited for the operator to refund: 58\.31/);
        assert.match(previewed, /^ {2}1\. Standard: 49\.00 → 0\.00$/m);
    });

    // @requirement SC-ADM-035 — The operator says, line by line, what of a cancelled invoice is still owed
    test('print each line that moves from what to what, and the replacement’s lines with what each correction corrects', () => {
        const { flow } = setUp();

        const previewed = flow.formatPreview({
            cancelled: {
                number: 'AHP-2026-000123',
                currency: 'EUR',
                subscriber: { legalName: 'Müller & Söhne GmbH' },
                lines: [
                    { position: 1, title: 'Standard' },
                    { position: 2, title: 'Welcome' },
                    { position: 3, title: 'Archive' },
                ],
            },
            cancellation: {
                totalGross: -58.31,
                currency: 'EUR',
                issueDate: '2026-03-20',
                dueDate: '2026-03-20',
            },
            replacement: {
                totalGross: 26.24,
                currency: 'EUR',
                issueDate: '2026-03-20',
                dueDate: '2026-04-03',
                lines: [
                    { position: 1, title: 'Standard', amountNet: 49, correctsPosition: null },
                    { position: 2, title: 'Standard', amountNet: -24.5, correctsPosition: 1 },
                    { position: 3, title: 'Welcome', amountNet: -4.9, correctsPosition: null },
                    { position: 4, title: 'Welcome', amountNet: 2.45, correctsPosition: 3 },
                    { position: 5, title: 'Archive', amountNet: 10, correctsPosition: null },
                ],
            },
            lines: [
                { position: 1, standsAt: 49, becomes: 24.5 },
                { position: 2, standsAt: -4.9, becomes: -2.45 },
                { position: 3, standsAt: 10, becomes: 10 },
            ],
            accountMoves: [],
            movedIn: 0,
            credited: 0,
            reason: OPTIONS.reason,
            deliverTo: null,
        });
        const shown = previewed.split('\n');
        const moved = shown.indexOf('Lines not owed in full:');

        assert.deepEqual(shown.slice(moved + 1, moved + 3), [
            '  1. Standard: 49.00 → 24.50',
            '  2. Welcome: -4.90 → -2.45',
        ]);
        assert.ok(!shown[moved + 3].includes('→'), previewed);
        const replacement = shown.findIndex((line) => line.startsWith('Replacement:'));
        assert.deepEqual(shown.slice(replacement + 1, replacement + 6), [
            '  1. Standard: 49.00',
            '  2. Standard: -24.50 (corrects line 1)',
            '  3. Welcome: -4.90',
            '  4. Welcome: 2.45 (corrects line 3)',
            '  5. Archive: 10.00',
        ]);
    });

    // @requirement SC-PRIC-119 — A cancellation takes back what it leaves a rest credited or set off too high
    describe('what else of the account moves', () => {
        const MOVES = [
            {
                title: 'Archive',
                origin: 'restTakenBack',
                source: 'bundle',
                periodFrom: '2026-04-20',
                periodUntil: '2026-04-30',
                amountNet: 17.97,
            },
            {
                title: 'Export withdrawn',
                origin: 'reductionTakenBack',
                source: 'discount',
                periodFrom: '2026-04-16',
                periodUntil: '2026-04-30',
                amountNet: 1.3,
            },
            {
                title: 'Standard',
                origin: 'credit',
                source: 'plan',
                periodFrom: '2026-04-20',
                periodUntil: '2026-04-30',
                amountNet: -3.67,
            },
        ];
        const LINES = [
            '  Archive, 2026-04-20 to 2026-04-30: 17.97 (restTakenBack)',
            '  Export withdrawn, 2026-04-16 to 2026-04-30: 1.30 (reductionTakenBack)',
            '  Standard, 2026-04-20 to 2026-04-30: -3.67 (credit)',
        ];
        const after = (shown, heading) => {
            const lines = shown.split('\n');
            const at = lines.indexOf(heading);
            return lines.slice(at + 1, at + 4);
        };
        const apply = (cancelled) =>
            printed(new InvoicesCancelCommand(setUp({ cancelled }).flow), {
                ...OPTIONS,
                apply: true,
                yes: true,
            });

        test('is printed by the preview, each with its days, its amount and why', async () => {
            const { flow } = setUp();
            const plan = await flow.preview(OPTIONS);

            const previewed = flow.formatPreview({ ...plan, accountMoves: MOVES });

            assert.deepEqual(
                after(
                    previewed,
                    'Moves in the account as well, net, for the next invoice run to issue:',
                ),
                LINES,
            );
        });

        test('is printed after --apply, with a replacement and without', async () => {
            const cancellationInvoice = { ...CANCELLED.cancellationInvoice, currency: 'EUR' };
            const replaced = await apply({ ...CANCELLED, accountMoves: MOVES });
            const unreplaced = await apply({
                ...CANCELLED,
                cancellationInvoice,
                replacement: null,
                accountMoves: MOVES,
            });

            const heading = 'Moved in the account as well, net, for the next invoice run to issue:';
            assert.deepEqual(after(replaced, heading), LINES);
            assert.deepEqual(after(unreplaced, heading), LINES);
        });

        test('is not mentioned where nothing else moves', async () => {
            const { flow } = setUp();

            assert.doesNotMatch(flow.formatPreview(await flow.preview(OPTIONS)), /in the account/);
            assert.doesNotMatch(await apply(CANCELLED), /in the account/);
        });
    });

    test('print no lines where none moves', () => {
        const { flow } = setUp();

        const previewed = flow.formatPreview({
            cancelled: {
                number: 'AHP-2026-000123',
                currency: 'EUR',
                subscriber: { legalName: 'Müller & Söhne GmbH' },
                lines: [{ position: 1, title: 'Standard' }],
            },
            cancellation: {
                totalGross: -58.31,
                currency: 'EUR',
                issueDate: '2026-03-20',
                dueDate: '2026-03-20',
            },
            replacement: {
                totalGross: 58.31,
                currency: 'EUR',
                issueDate: '2026-03-20',
                dueDate: '2026-04-03',
                lines: [{ position: 1, title: 'Standard', amountNet: 49, correctsPosition: null }],
            },
            lines: [{ position: 1, standsAt: 49, becomes: 49 }],
            accountMoves: [],
            movedIn: 0,
            credited: 0,
            reason: OPTIONS.reason,
            deliverTo: null,
        });

        assert.ok(!previewed.includes('Lines not owed in full'), previewed);
    });

    test('print JSON with -o json', async () => {
        const { flow } = setUp();

        const answered = JSON.parse(
            await printed(new InvoicesCancelCommand(flow), {
                ...OPTIONS,
                apply: true,
                output: 'json',
            }),
        );

        assert.equal(answered.replacement.number, 'AHP-2026-000141');
    });

    test('every option reads what was typed', () => {
        const command = new InvoicesCancelCommand(setUp().flow);

        assert.deepEqual(
            [
                command.parseTenant('acme'),
                command.parseInvoice('AHP-2026-000123'),
                command.parseReason('why'),
                command.parseCorrect('postalCode=28195', ['city=Bremen']),
                command.parseLine('3=24.50', ['2=not-owed']),
                command.parseDeliverTo('accounts@acme.example'),
                command.parseApply(),
                command.parseOutput('json'),
            ],
            [
                'acme',
                'AHP-2026-000123',
                'why',
                ['city=Bremen', 'postalCode=28195'],
                ['2=not-owed', '3=24.50'],
                'accounts@acme.example',
                true,
                'json',
            ],
        );
    });

    test('`invoices` alone names its sub-commands and exits 2', async () => {
        const exit = process.exit;
        const writes = [];
        const write = process.stderr.write;
        let code = null;
        process.exit = (value) => {
            code = value;
        };
        process.stderr.write = (chunk) => {
            writes.push(String(chunk));
            return true;
        };
        try {
            await new InvoicesCommands().run();
        } finally {
            process.exit = exit;
            process.stderr.write = write;
        }

        assert.deepEqual([code, writes.join('')], [2, 'Specify a sub-command: cancel, export.\n']);
    });
});
