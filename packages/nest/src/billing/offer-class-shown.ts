// The kinds a newer version is offered as, as a page names the one it showed
// when it takes the offer. The kind says when the switch applies and what is
// charged at once, and it can change while the version stays: a feature
// declared to replace another turns an offer that takes something away, and
// waits for the end of the term, into one that applies and charges at once.

import type { VersionOfferView } from '@saasicat/core';

export type OfferedClass = VersionOfferView['class'];

export const OFFERED_CLASSES = [
    'improvement',
    'more-for-more',
    'takes-something-away',
] as const satisfies readonly OfferedClass[];
