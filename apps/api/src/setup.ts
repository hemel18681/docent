import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppConfig } from './config';

/** Shared by main.ts and the tests, so both run the app the same way. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  app.enableCors({ origin: config.corsOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  // Behind a host's proxy every request comes from the proxy, so the rate limit
  // must read the visitor's address from X-Forwarded-For instead.
  if (config.rateLimit.trustProxy) (app as NestExpressApplication).set('trust proxy', 1);
  app.enableShutdownHooks();
}
