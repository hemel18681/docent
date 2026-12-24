import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AuthService } from '../auth/auth.service';
import { hashPassword, verifyPassword } from '../auth/passwords';
import { APP_CONFIG, AppConfig } from '../config';
import { IngestionService } from '../ingestion/ingestion.service';
import { detectKind, UnsupportedFileError } from '../ingestion/parsers';
import { STORE, Store } from '../store/types';

const MIME_TYPES: Record<string, string> = {
  text: 'text/markdown',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Prepares a public demo on start, so a fresh database (or a nightly reset) needs no clicks:
 * the sample documents are indexed when the bot has none, and the shared read-only account exists.
 * Both steps do nothing when they are already done, so a free host that sleeps and wakes is fine.
 */
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    private readonly auth: AuthService,
    private readonly ingestion: IngestionService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const { seed, viewer } = this.config.demo;
    if (!seed && !viewer) return;
    try {
      // The owner account is made only when there are no accounts yet, so it has to come first.
      await this.auth.onApplicationBootstrap();
      if (viewer) await this.ensureViewer(viewer.email, viewer.password);
      if (seed) await this.seedDocuments();
    } catch (error) {
      // A demo that can't prepare itself should still serve the console, so log and carry on.
      this.logger.error(`Demo setup failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async ensureViewer(email: string, password: string): Promise<void> {
    const botId = this.config.bot.id;
    const existing = await this.store.getAccountByEmail(botId, email);
    if (existing) {
      // Keeps the published password working, even if DEMO_VIEWER_PASSWORD was changed.
      if (!(await verifyPassword(password, existing.passwordHash))) {
        await this.store.updateAccount(botId, existing.id, {
          passwordHash: await hashPassword(password),
          failedSignIns: 0,
          lockedUntil: null,
        });
      }
      return;
    }
    await this.store.createAccount({
      id: randomUUID(),
      botId,
      email,
      name: 'Demo visitor',
      role: 'viewer',
      passwordHash: await hashPassword(password),
      failedSignIns: 0,
      lockedUntil: null,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      createdAt: new Date(),
      lastSignInAt: null,
    });
    this.logger.log(`Demo account ${email} created (viewer, read only)`);
  }

  private async seedDocuments(): Promise<void> {
    const botId = this.config.bot.id;
    if ((await this.store.listDocuments(botId)).length > 0) return;

    const dir = resolve(this.config.demo.docsDir);
    const names = (await readdir(dir)).sort();
    let queued = 0;
    for (const name of names) {
      let kind: string;
      try {
        kind = detectKind(name, '');
      } catch (error) {
        if (error instanceof UnsupportedFileError) continue;
        throw error;
      }
      const buffer = await readFile(join(dir, name));
      await this.ingestion.ingest({ originalname: name, mimetype: name.toLowerCase().endsWith('.txt') ? 'text/plain' : MIME_TYPES[kind], size: buffer.length, buffer });
      queued++;
    }
    this.logger.log(`Demo documents: ${queued} queued for indexing from ${dir}`);
  }
}
