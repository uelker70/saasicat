import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsString, MinLength } from 'class-validator';
import { SUBSCRIBER_ATTENTION_PAGE_SIZE } from '@saasicat/core';

/** `?tenantId=…&tenantId=…` — the tenants of the page of a list the operator looks at. */
export class ListedTenantsQueryDto {
    // A query string carries one value as a string and several as a list.
    @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value : [value]))
    @IsArray()
    @ArrayMaxSize(SUBSCRIBER_ATTENTION_PAGE_SIZE)
    @IsString({ each: true })
    @MinLength(1, { each: true })
    tenantId: string[] = [];
}

/**
 * The tenants `query` names: the list the pipe built — or, where the
 * application's `ValidationPipe` does not transform, the query as sent: one id
 * as a string, none at all.
 */
export function tenantsNamedIn(query: ListedTenantsQueryDto): string[] {
    const sent: string | string[] | undefined = query.tenantId;
    if (sent === undefined) return [];
    return Array.isArray(sent) ? sent : [sent];
}
