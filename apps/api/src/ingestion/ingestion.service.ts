import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config';
import { EMBEDDING_MODEL, EmbeddingModel } from '../ai/types';
import { STORE, Store, DocumentRecord } from '../store/types';
import { chunkPages } from './chunker';
import { extractPages } from './parsers';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * Turns uploaded files into searchable passages:
 * read text → split into passages → embed in batches → save.
 *
 * Work runs one document at a time in this process, so a free-tier server with
 * little memory is not overloaded. Moving to BullMQ + Redis (milestone M5) only
 * replaces `enqueue`; the steps stay the same.
 */
@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    @Inject(EMBEDDING_MODEL) private readonly embeddings: EmbeddingModel,
  ) {}

  /**
   * Saves the document as "queued" and returns at once; indexing continues in the background.
   * With `replaces`, that older document is removed once this one is ready, so the bot never
   * has a gap with neither copy, and a failed new copy leaves the old one in place.
   */
  async ingest(file: UploadedFile, replaces?: string): Promise<DocumentRecord> {
    const botId = this.config.bot.id;
    const id = randomUUID();
    const doc = await this.store.createDocument(
      {
        id,
        botId,
        filename: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        status: 'queued',
        error: null,
        pageCount: 0,
        chunkCount: 0,
      },
      [],
    );
    this.enqueue(() => this.process(botId, id, file, replaces));
    return doc;
  }

  /** Re-indexes from the saved page text, for example after changing chunk size. */
  async reindex(botId: string, id: string): Promise<DocumentRecord | null> {
    const doc = await this.store.getDocument(botId, id);
    if (!doc) return null;
    await this.store.updateDocument(botId, id, { status: 'queued', error: null });
    this.enqueue(() => this.index(botId, id));
    return this.store.getDocument(botId, id);
  }

  /** Resolves when every queued job has finished. Used by tests and graceful shutdown. */
  async idle(): Promise<void> {
    while (this.pending > 0) await this.queue;
  }

  private enqueue(job: () => Promise<void>): void {
    this.pending++;
    this.queue = this.queue.then(job).finally(() => {
      this.pending--;
    });
  }

  private async process(botId: string, id: string, file: UploadedFile, replaces?: string): Promise<void> {
    try {
      await this.store.updateDocument(botId, id, { status: 'processing' });
      const pages = await extractPages(file.buffer, file.originalname, file.mimetype);
      await this.store.setPages(botId, id, pages);
      await this.index(botId, id);
      if (replaces && (await this.store.getDocument(botId, id))?.status === 'ready') {
        await this.store.deleteDocument(botId, replaces);
      }
    } catch (error) {
      await this.fail(botId, id, error);
    }
  }

  private async index(botId: string, id: string): Promise<void> {
    try {
      await this.store.updateDocument(botId, id, { status: 'processing' });
      const pages = await this.store.getPages(botId, id);
      const chunks = chunkPages(pages, this.config.chunking);
      const vectors = await this.embeddings.embed(chunks.map((chunk) => chunk.text));
      // The owner may have removed (or cancelled) the document while it was being read.
      // Postgres drops its chunks with the row; the memory store would keep orphans.
      if (!(await this.store.getDocument(botId, id))) {
        this.logger.log(`Document ${id} was removed while indexing; skipped`);
        return;
      }
      await this.store.replaceChunks(
        botId,
        id,
        chunks.map((chunk, ordinal) => ({ ordinal, page: chunk.page, text: chunk.text, embedding: vectors[ordinal] })),
      );
      await this.store.updateDocument(botId, id, {
        status: 'ready',
        error: null,
        pageCount: pages.length,
        chunkCount: chunks.length,
      });
      this.logger.log(`Indexed document ${id}: ${pages.length} pages, ${chunks.length} passages`);
    } catch (error) {
      await this.fail(botId, id, error);
    }
  }

  private async fail(botId: string, id: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Document ${id} failed: ${message}`);
    await this.store.updateDocument(botId, id, { status: 'failed', error: message }).catch(() => undefined);
  }
}
