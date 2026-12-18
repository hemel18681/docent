import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { configureApp } from './setup';

async function bootstrap() {
  // Reads apps/api/.env when it exists (built into Node 22, no dotenv package needed).
  // Variables already set in the shell win over the file.
  try {
    process.loadEnvFile('.env');
  } catch {
    // No .env file: use the shell environment and defaults.
  }
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config), { bufferLogs: false });
  configureApp(app, config);
  await app.listen(config.port, '0.0.0.0');

  const logger = new Logger('Docent');
  logger.log(`API on http://localhost:${config.port}/api (store: ${config.store}, AI: ${config.ai.provider})`);
  if (!config.adminToken) {
    logger.warn('ADMIN_TOKEN is not set: anyone who can reach this API can upload and delete documents.');
  }
}

bootstrap().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
