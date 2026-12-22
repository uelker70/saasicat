import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';

/** What every route of the notes app stands behind, the platform's among them. */
export const API_PREFIX = 'api/v1';

/** The application as `main.ts` serves it, not listening yet. */
export async function createApp(): Promise<INestApplication> {
    // `rawBody`: a payment gateway signs the exact bytes it sends, and the
    // webhook route verifies that signature against them.
    const app = await NestFactory.create(AppModule, { rawBody: true });
    app.setGlobalPrefix(API_PREFIX);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    return app;
}
