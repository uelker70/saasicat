import { ConflictException } from '@nestjs/common';
import { BILLING_ERROR_CODES, type AnnouncedDeletion } from '@saasicat/core';

/** What a cancellation confirmed now would apply, as its refusal carries it. */
export interface CancellationTermsNow {
    effectiveAt: Date;
    termEndsAt: Date | null;
    noticeDeadline: Date | null;
    afterNoticeDeadline: boolean | null;
    /** The read-only period, the last readable day and the deletion day; null where none is announced. */
    deletion: AnnouncedDeletion | null;
}

/**
 * Whether a cancellation decided at `now` to take effect at `effectiveAt` lands
 * elsewhere than its page `shown`; null where the page said nothing, which is
 * not compared.
 *
 * Equality is the wrong test where the answer is the moment of asking. With
 * nothing left to run a cancellation lands now, read once when the page is drawn
 * and again when the button is pressed: held equal, every confirmation would be
 * refused, the retry included. What the reader agreed to there is "immediately",
 * which every reading of the clock up to this one says. A date still ahead of it
 * does not, and is refused.
 */
export function landsElsewhereThanShown(shown: Date | null, effectiveAt: Date, now: Date): boolean {
    if (shown === null) return false;
    return effectiveAt <= now
        ? shown.getTime() > effectiveAt.getTime()
        : shown.getTime() !== effectiveAt.getTime();
}

/**
 * The refusal of a cancellation whose date, or deletion day, is not the one
 * the page showed: what would apply now travels beside the code, so the page
 * can ask again with it instead of guessing why.
 */
export function cancellationTermsChanged(now: CancellationTermsNow): ConflictException {
    return new ConflictException({
        code: BILLING_ERROR_CODES.CANCELLATION_TERMS_CHANGED,
        message:
            'The cancellation changed since it was shown. Look at it again before confirming it.',
        ...now,
    });
}
