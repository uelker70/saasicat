import { HttpException } from '@nestjs/common';

/** Whether `error` is a refusal the caller is answered with, under the stable code `code`. */
export function refusesWith(error: unknown, code: string): boolean {
    if (!(error instanceof HttpException)) return false;
    const body = error.getResponse();
    return typeof body === 'object' && 'code' in body && body.code === code;
}
