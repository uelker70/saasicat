// Two versions of a plan or an add-on, the newer one naming features by other
// keys, and what publishing it says and asks. The comparison, the server and
// the administration are each held to this one table, so that a dialog asks for
// a confirmation exactly where the server refuses without one.

const RENAMED = { NEW: ['OLD'] };
const CHAIN = { MID: ['OLD'], NEW: ['MID'] };
const SPLIT = { A: ['OLD'], B: ['OLD'] };
const MERGED = { NEW: ['A', 'B'] };

/** What both versions hold beside their features. */
const BESIDES = { quotas: { users: 10 }, monthlyNet: '49.00', yearlyNet: '490.00' };

const only = (from, to) => [{ from, to }];

/**
 * `before` and `after` are the features of the two versions, `now` what else
 * the newer one changes and `changed` the fields that names. `replacing` is
 * what the code declares, a feature by the ones it replaces, and `planned` the
 * features without code yet. `asks`: whether publishing needs a confirmation.
 */
export const VERSIONS_THAT_RENAME = [
    {
        what: 'a feature is renamed',
        before: ['X', 'OLD'],
        after: ['X', 'NEW'],
        replacing: RENAMED,
        renamed: only(['OLD'], ['NEW']),
        asks: false,
    },
    {
        what: 'a feature is renamed twice over',
        before: ['OLD'],
        after: ['NEW'],
        replacing: CHAIN,
        renamed: only(['OLD'], ['NEW']),
        asks: false,
    },
    {
        what: 'a feature is written with its old key again',
        before: ['NEW'],
        after: ['OLD'],
        replacing: RENAMED,
        renamed: only(['NEW'], ['OLD']),
        asks: false,
    },
    {
        what: 'two features are renamed, each on its own',
        before: ['OLD', 'P'],
        after: ['NEW', 'Q'],
        replacing: { ...RENAMED, Q: ['P'] },
        renamed: [
            { from: ['OLD'], to: ['NEW'] },
            { from: ['P'], to: ['Q'] },
        ],
        asks: false,
    },
    {
        what: 'a feature is renamed and another comes in',
        before: ['OLD'],
        after: ['NEW', 'X'],
        replacing: RENAMED,
        added: ['X'],
        renamed: only(['OLD'], ['NEW']),
        asks: false,
    },
    {
        what: 'a feature is renamed and another is missing',
        before: ['OLD', 'X'],
        after: ['NEW'],
        replacing: RENAMED,
        removed: ['X'],
        renamed: only(['OLD'], ['NEW']),
        asks: true,
    },
    {
        what: 'a feature is renamed and the version costs more',
        before: ['OLD'],
        after: ['NEW'],
        replacing: RENAMED,
        renamed: only(['OLD'], ['NEW']),
        now: { monthlyNet: '52.00' },
        changed: ['monthlyNet'],
        asks: true,
    },
    {
        what: 'a feature is renamed and a quota is lower',
        before: ['OLD'],
        after: ['NEW'],
        replacing: RENAMED,
        renamed: only(['OLD'], ['NEW']),
        now: { quotas: { users: 9 } },
        changed: ['quotas.users'],
        asks: true,
    },
    {
        what: 'a feature is split, and both parts are named',
        before: ['OLD'],
        after: ['A', 'B'],
        replacing: SPLIT,
        renamed: only(['OLD'], ['A', 'B']),
        asks: false,
    },
    {
        what: 'a feature is split, and one part is left out',
        before: ['OLD'],
        after: ['A'],
        replacing: SPLIT,
        removed: ['B'],
        renamed: only(['OLD'], ['A']),
        asks: true,
    },
    {
        what: 'a feature is split, one part is not built yet, and the old key is gone',
        before: ['OLD'],
        after: ['A'],
        replacing: SPLIT,
        planned: ['B'],
        removed: ['OLD'],
        asks: true,
    },
    {
        what: 'a feature is split, one part is not built yet, and the old key stays',
        before: ['OLD'],
        after: ['OLD', 'A'],
        replacing: SPLIT,
        planned: ['B'],
        renamed: only(['OLD'], ['OLD', 'A']),
        asks: false,
    },
    {
        what: 'the old key of a split comes back while one part is not built yet',
        before: ['A'],
        after: ['OLD'],
        replacing: SPLIT,
        planned: ['B'],
        added: ['OLD'],
        asks: false,
    },
    {
        what: 'two features are merged into one',
        before: ['A', 'B'],
        after: ['NEW'],
        replacing: MERGED,
        renamed: only(['A', 'B'], ['NEW']),
        asks: false,
    },
    {
        what: 'the new key joins the old one',
        before: ['OLD'],
        after: ['OLD', 'NEW'],
        replacing: RENAMED,
        renamed: only(['OLD'], ['OLD', 'NEW']),
        asks: false,
    },
    {
        what: 'the old key goes and the new one was there already',
        before: ['OLD', 'NEW'],
        after: ['NEW'],
        replacing: RENAMED,
        renamed: only(['OLD', 'NEW'], ['NEW']),
        asks: false,
    },
    {
        what: 'the feature that replaces the old one is not built yet',
        before: ['OLD'],
        after: ['NEW'],
        replacing: RENAMED,
        planned: ['NEW'],
        removed: ['OLD'],
        added: ['NEW'],
        asks: true,
    },
    {
        what: 'the code says of neither key that it replaces the other',
        before: ['OLD'],
        after: ['NEW'],
        replacing: {},
        removed: ['OLD'],
        added: ['NEW'],
        asks: true,
    },
    {
        what: 'a feature was replaced and both versions name it by its old key',
        before: ['OLD'],
        after: ['OLD'],
        replacing: RENAMED,
        asks: false,
    },
];

/** What each side of `version` holds, as a plan or an add-on version stores it. */
export const sidesOf = ({ before, after, now = {} }) => ({
    previous: { ...BESIDES, features: before },
    draft: { ...BESIDES, ...now, features: after },
});

/** What the code declares: each feature of `replacing` with the ones it replaces. */
export const declaring = (replacing) =>
    Object.entries(replacing).map(([featureKey, replaces]) => ({ featureKey, replaces }));

/** What the catalogue says of the features `planned`: that they have no code yet. */
export const cataloguing = (planned = []) =>
    planned.map((featureKey) => ({ featureKey, plannedOnly: true }));

/** The changes a comparison names, the features in it by their keys. */
export const changesNamed = ({ removed = [], added = [], renamed = [], changed = [] }) => [
    ...(removed.length > 0 ? [['features.removed', removed, []]] : []),
    ...(added.length > 0 ? [['features.added', [], added]] : []),
    ...renamed.map(({ from, to }) => ['features.renamed', from, to]),
    ...changed.map((field) => [field]),
];

/** The same as `changesNamed`, read from the changes `said`. */
export const namedIn = (said) =>
    said.map(({ field, oldValue, newValue }) =>
        field.startsWith('features.') ? [field, oldValue, newValue] : [field],
    );
