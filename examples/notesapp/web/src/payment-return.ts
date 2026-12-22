// What the payment return page says for each `state` it is opened with. The
// platform sets `state` where a payment link led to no page, and the payment
// provider's page leads back with `completed` or `cancelled`.
//
// Each text says no more than its state does. `completed` says that somebody
// came back from the provider's page, not that the money arrived; `not-payable`
// is answered alike for a link that ran out and one that never existed, so it
// names no reason; and `unavailable` does not say that nothing was paid.

import type { PaymentReturnState } from '@saasicat/core';

export interface PaymentReturnText {
    title: string;
    text: string;
    icon: string;
}

const PAYMENT_RETURN_TEXTS: Record<PaymentReturnState, PaymentReturnText> = {
    paid: {
        title: 'This invoice is paid',
        text: 'There is nothing left to pay. Thank you.',
        icon: 'check_circle',
    },
    pending: {
        title: 'A payment is on its way',
        text:
            'A payment for this invoice has been started and is not confirmed yet. A direct ' +
            'debit can take several days. Please do not pay again.',
        icon: 'schedule',
    },
    'not-payable': {
        title: 'Nothing can be paid with this link',
        text: 'Please write to us if you think an invoice of yours is still open.',
        icon: 'link_off',
    },
    unavailable: {
        title: 'The payment page cannot be opened right now',
        text:
            'Please open the link from our email again later. If you have already paid, you ' +
            'need not do anything.',
        icon: 'cloud_off',
    },
    completed: {
        title: 'Thank you',
        text:
            'We record your payment as soon as the payment provider confirms it; a direct ' +
            'debit can take several days. The link from our email shows where it stands.',
        icon: 'hourglass_top',
    },
    cancelled: {
        title: 'You left the payment page',
        text: 'The link from our email leads back to it when you want to pay.',
        icon: 'undo',
    },
};

/** For whoever opens the page without a link having led there. */
const WITHOUT_A_STATE: PaymentReturnText = {
    title: 'Paying an invoice',
    text: 'Please open the link from our email to pay an invoice.',
    icon: 'receipt_long',
};

/** The text for `state`, which is read from the address and can be anything. */
export function paymentReturnText(state: unknown): PaymentReturnText {
    return isPaymentReturnState(state) ? PAYMENT_RETURN_TEXTS[state] : WITHOUT_A_STATE;
}

function isPaymentReturnState(state: unknown): state is PaymentReturnState {
    return (
        typeof state === 'string' &&
        Object.prototype.hasOwnProperty.call(PAYMENT_RETURN_TEXTS, state)
    );
}
