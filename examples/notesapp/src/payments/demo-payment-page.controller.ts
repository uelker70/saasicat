import {
    BadGatewayException,
    Controller,
    HttpCode,
    NotFoundException,
    Param,
    Post,
    Req,
} from '@nestjs/common';
import { SaaSiCatPublicRoute } from '@saasicat/nest';

import { DEMO_PAYMENT_ACCOUNT, DEMO_PAYMENT_GATEWAY } from './demo-payment-gateway';

/** What is read of a request: where it arrived, and on which address. */
interface ArrivedRequest {
    originalUrl: string;
    socket: { localPort?: number };
}

const PAGES_PATH = 'demo/payment-pages';

/**
 * DEMO ONLY — the "Pay" button of the page at the gateway. The development
 * gateway has no page of its own to show, so a payment link leads to the notes
 * app's return page, which offers this route in its place. A real provider
 * serves its page itself, and an application has no such route.
 *
 * Public, as the provider's page is: whoever was sent to it may pay there.
 */
@Controller(PAGES_PATH)
@SaaSiCatPublicRoute()
export class DemoPaymentPageController {
    /**
     * Pays the page and reports it as a provider does, over the application's
     * own webhook route: signed, verified there and recorded once.
     */
    @Post(':pageRef/pay')
    @HttpCode(204)
    async pay(@Param('pageRef') pageRef: string, @Req() request: ArrivedRequest): Promise<void> {
        const report = await fetch(webhookOf(request), { method: 'POST', ...paid(pageRef) });
        if (!report.ok) {
            throw new BadGatewayException(
                `The payment was made, and its report answered with ${report.status}.`,
            );
        }
    }
}

/** The callback that reports the payment of `pageRef`; a page nobody can pay on is not found. */
function paid(pageRef: string): ReturnType<typeof DEMO_PAYMENT_GATEWAY.payPage> {
    try {
        return DEMO_PAYMENT_GATEWAY.payPage(pageRef);
    } catch (error) {
        throw new NotFoundException(error instanceof Error ? error.message : undefined);
    }
}

/** The webhook route of the demo account, on this process and behind the same prefix. */
function webhookOf({ originalUrl, socket }: ArrivedRequest): string {
    const prefix = originalUrl.slice(0, originalUrl.indexOf(PAGES_PATH));
    return `http://127.0.0.1:${socket.localPort}${prefix}webhooks/payment/${DEMO_PAYMENT_ACCOUNT}`;
}
