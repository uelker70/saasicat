// openapi-scope: none. The administration's document describes what an operator's
// client calls; this route is followed from a mail, and `invoicePaymentLink` in
// the plan catalogue's schema says where it is reached and where it leads.

import {
    applyDecorators,
    Controller,
    Get,
    Header,
    HttpCode,
    HttpStatus,
    Inject,
    Param,
    Res,
} from '@nestjs/common';

import { SaaSiCatPublicRoute } from '../../core/public-route.js';
import { setResponseHeader, type ResponseWithHeaders } from '../../core/response-header.js';
import { AllowDuringMaintenance } from '../../maintenance/allow-during-maintenance.js';
import { PAYMENT_LINK_PATH } from '../../payments/payment-link-settings.js';
import { InvoicePaymentLinkUseService } from './invoice-payment-link-use.service.js';

/**
 * A redirect no cache keeps and that names no referrer. Its address is set as a
 * header rather than returned for `@Redirect()`: an application's interceptor
 * that wraps every answer would wrap it as well, and the redirect would lead
 * nowhere.
 */
const AnswersWithARedirect = (): MethodDecorator =>
    applyDecorators(
        HttpCode(HttpStatus.SEE_OTHER),
        Header('Cache-Control', 'no-store'),
        Header('Referrer-Policy', 'no-referrer'),
    );

/**
 * `GET /public/payment-links/:token` — where a mailed payment link leads
 * (`SC-SEC-021`). Always a redirect without a body, and the answer to a link
 * that does not pay is the same whatever the reason. A mail scanner that asks
 * with `HEAD` uses the link as a person does.
 *
 * Public, because a former customer has no sign-in: what lets somebody in is the
 * token, and nothing else of the request is read. Reachable during maintenance,
 * because a person must not land on a refusal: the service asks for the lock
 * itself and sends them to the return page.
 */
@Controller(PAYMENT_LINK_PATH)
@SaaSiCatPublicRoute()
@AllowDuringMaintenance()
export class InvoicePaymentLinkController {
    constructor(
        @Inject(InvoicePaymentLinkUseService)
        private readonly links: InvoicePaymentLinkUseService,
    ) {}

    @Get(':token')
    @AnswersWithARedirect()
    async follow(
        @Param('token') token: string,
        @Res({ passthrough: true }) response: ResponseWithHeaders,
    ): Promise<void> {
        setResponseHeader(response, 'Location', await this.links.follow(token));
    }

    /** An address the token was cut off: answered as a link that does not pay. */
    @Get()
    @AnswersWithARedirect()
    followWithoutToken(@Res({ passthrough: true }) response: ResponseWithHeaders): Promise<void> {
        return this.follow('', response);
    }
}
