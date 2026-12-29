// A contract freeze that writes nothing and records what a change asks of it:
// the contract it is asked to compose before the change is written, and the one
// it is handed to write with it. For the tests of what a change asks for and
// when; what a contract holds is composed by the platform's own freeze
// (`a-change-composed-ahead.js`).

/**
 * `check` runs as a contract, or the party alone, is asked for, and `write` as
 * a contract is written, each with the arguments of the call: one that throws
 * fails it, and a `write` that answers `false` finds that what the contract
 * was composed from moved. `composed` holds what each contract was asked for,
 * `party` the contracts whose party alone was, and `written` each contract
 * written as `[tenant, plan, rhythm, from, until, agreement]`, and `onTx` the
 * transaction it was written on. `inForceAt` answers whether a contract is in
 * force at a moment; left out, one is at every moment. It began at `beganAt`,
 * long ago unless named. `lines` are those the contract is composed with, which
 * says nothing of when its plan prices from.
 */
export function freezeOfAChange({
    check = async () => {},
    write = async () => {},
    inForceAt = async () => true,
    beganAt = new Date(0),
    lines = [{ kind: 'plan', metadata: null }],
} = {}) {
    const calls = { composed: [], party: [], written: [], onTx: [] };
    return {
        calls,
        port: {
            writeContractDue: async () => false,
            async assertPartyFor(...args) {
                calls.party.push(args);
                await check(...args);
            },
            async composeForAChange(...args) {
                calls.composed.push(args);
                await check(...args);
                const [tenantId, change, intended] = args;
                return {
                    previous: null,
                    next: { tenantId, change, ...intended, lineItems: lines },
                    redemption: null,
                };
            },
            async writeOfAChange(contract, tx, agreed) {
                const { tenantId, change, cycle, effectiveFrom, endsAt } = contract.next;
                calls.written.push([tenantId, change.plan, cycle, effectiveFrom, endsAt, agreed]);
                calls.onTx.push(tx);
                return (await write(contract, tx, agreed)) !== false;
            },
            hasContractInForce: async (_tenantId, moment) => inForceAt(moment),
            contractInForceSince: async (_tenantId, moment) =>
                (await inForceAt(moment)) ? beganAt : null,
            underContractFrom: async (_tenantId, from) => ((await inForceAt(from)) ? from : null),
        },
    };
}
