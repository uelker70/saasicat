// MfaGuard — requires a TOTP code for routes marked with `@RequireMfa()`.
//
// The frontend must send the code in the `X-Mfa-Code` header. The auth
// pipeline (JwtAuthGuard + SuperAdminGuard) must run before this guard.
//
// Bypass mechanics: setting `SAAS_PLATFORM_SKIP_MFA=1` AND `NODE_ENV !=
// production` disables the guard for CI smoke tests. Consumers cannot add
// their own bypass switch beyond the environment variable — the guard is
// intentionally strict.
//
// Response bodies carry both `code` (the catalogue contract, see
// `AUTH_ERROR_CODES`) and the older `reason` field. New consumers switch to
// `code`; `reason` stays until the existing ones have migrated.

import {
    type CanActivate,
    type ExecutionContext,
    Inject,
    Injectable,
    Logger,
    Optional,
    SetMetadata,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_ERROR_CODES } from '@saasicat/core';
import { USER_ID_RESOLVER_TOKEN, type UserIdResolver } from '../billing/tenant-billing.tokens.js';
import { requestUserIdOf } from '../core/request-user.js';
import { codedError } from '../errors/coded-error.js';
import { MfaService } from './mfa.service.js';

export const REQUIRE_MFA_KEY = 'saasicat/nest/require-mfa';

/**
 * Marks an endpoint as MFA-required. The frontend sends the TOTP code
 * in the `X-Mfa-Code` header.
 */
export const RequireMfa = (): MethodDecorator & ClassDecorator =>
    SetMetadata(REQUIRE_MFA_KEY, true);

interface RequestWithMfa {
    headers?: Record<string, string | string[] | undefined>;
}

@Injectable()
export class MfaGuard implements CanActivate {
    private readonly logger = new Logger(MfaGuard.name);

    constructor(
        @Inject(Reflector) private readonly reflector: Reflector,
        private readonly mfaService: MfaService,
        // The user whose second factor is checked is the one every other route
        // names for the same request (`core/request-user.ts`).
        @Optional()
        @Inject(USER_ID_RESOLVER_TOKEN)
        private readonly userIdResolver: UserIdResolver | null = null,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (!required) return true;

        if (process.env.SAAS_PLATFORM_SKIP_MFA === '1' && process.env.NODE_ENV !== 'production') {
            // Permitted bypass for CI smoke tests (platform-wide; consumers
            // may not reconfigure it individually).
            return true;
        }

        const request = context.switchToHttp().getRequest<RequestWithMfa>();
        const userId = requestUserIdOf(request, this.userIdResolver);
        if (!userId) {
            throw new UnauthorizedException({
                ...codedError(AUTH_ERROR_CODES.NOT_AUTHENTICATED),
                // `reason` is superseded by `code` and will be removed.
                reason: 'NOT_AUTHENTICATED',
            });
        }

        const enabled = await this.mfaService.isEnabled(userId);
        if (!enabled) {
            throw new UnauthorizedException({
                ...codedError(AUTH_ERROR_CODES.MFA_NOT_SET_UP),
                // `reason` is superseded by `code` and will be removed.
                reason: 'MFA_NOT_SET_UP',
            });
        }

        const headerVal = request.headers?.['x-mfa-code'];
        const code = Array.isArray(headerVal) ? headerVal[0] : headerVal;
        if (!code) {
            throw new UnauthorizedException({
                code: AUTH_ERROR_CODES.MFA_REQUIRED,
                // `reason` is superseded by `code` and will be removed.
                reason: 'MFA_REQUIRED',
                // Own words: names the header, for whoever calls the API; a page asks for the code.
                message: 'TOTP code required in the X-Mfa-Code header.',
            });
        }

        const valid = await this.mfaService.verify({ userId, code: String(code) });
        if (!valid) {
            throw new UnauthorizedException({
                ...codedError(AUTH_ERROR_CODES.MFA_FAILED),
                // `reason` is superseded by `code` and will be removed.
                reason: 'MFA_FAILED',
            });
        }
        return true;
    }
}
