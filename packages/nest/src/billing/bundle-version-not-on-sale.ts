import {
    CATALOG_ERROR_CODES,
    pickedDayOf,
    type BundleRow,
    type BundleVersionRow,
} from '@saasicat/core';

import { bundleVersionNotBookableReason } from '../checkout-offer/bundle-version-bookable.js';

/** A refusal as a tenant's booking and its preview both say it. */
export interface BundleBookingRefusal {
    code: string;
    message: string;
    params: Record<string, string>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
}

/** The refusal where the catalogue does not hold the version a tenant's booking names. */
export function bundleVersionNotFound(bundleVersionId: string): BundleBookingRefusal {
    return {
        code: CATALOG_ERROR_CODES.BUNDLE_VERSION_NOT_FOUND,
        message: 'This version of the add-on was not found.',
        params: { bundleVersionId },
    };
}

/**
 * Why a tenant cannot book `version` at `asOf`, or `null` when they can — by
 * the window `findActiveBundleVersion` reads, so the catalogue shows what a
 * booking accepts. A version superseded with its window still open is on sale;
 * one whose successor has taken over reads as superseded. `bundle` is the
 * add-on the version belongs to: once it is deleted, none of its versions is
 * on sale, whatever their dates say.
 */
export function bundleVersionNotOnSale(
    version: BundleVersionRow,
    bundle: Pick<BundleRow, 'deletedAt'> | null,
    asOf: Date,
): BundleBookingRefusal | null {
    const reason = bundleVersionNotBookableReason(version, bundle, asOf.getTime());
    const bundleVersionId = version.id;
    switch (reason) {
        case null:
            return null;
        case 'bundle_deleted':
            return {
                code: CATALOG_ERROR_CODES.BUNDLE_DELETED,
                message: 'This add-on has been deleted from the catalogue and cannot be booked.',
                params: { bundleKey: version.bundleKey },
            };
        case 'not_published':
            return {
                code: CATALOG_ERROR_CODES.BUNDLE_VERSION_NOT_PUBLISHED,
                message: 'This version of the add-on is not published and cannot be booked.',
                params: { bundleVersionId },
            };
        case 'not_yet_valid': {
            // A day the operator picked, stored as its UTC midnight: the same day
            // in every zone.
            const validFrom = version.validFrom ? pickedDayOf(new Date(version.validFrom)) : '';
            return {
                code: CATALOG_ERROR_CODES.BUNDLE_VERSION_NOT_YET_ON_SALE,
                message: `This version of the add-on goes on sale on ${validFrom} and cannot be booked before.`,
                params: { bundleVersionId, validFrom },
                dayParams: ['validFrom'],
            };
        }
        case 'superseded':
        case 'expired':
            return {
                code: CATALOG_ERROR_CODES.BUNDLE_VERSION_SUPERSEDED,
                message: 'This add-on has been superseded by a newer version.',
                params: { bundleVersionId },
            };
    }
}
