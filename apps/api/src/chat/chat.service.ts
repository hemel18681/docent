import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config';
import { CHAT_MODEL, ChatModel } from '../ai/types';
import { STORE, Store, TurnSource } from '../store/types';
import { SearchService } from '../search/search.service';
import { SettingsService } from '../settings/settings.service';
import { buildMessages, CitationNormalizer, citedSourceNumbers, HistoryTurn } from './prompt';

export interface ChatSource {
  n: number;
  chunkId: string;
  documentId: string;
  filename: string;
  page: number;
  text: string;
  /** Which search found it: by meaning (vector), by exact words (keyword), or both. */
  foundBy: ('vector' | 'keyword')[];
}

export type ChatEvent =
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'token'; text: string }
  | {
      type: 'done';
      conversationId: string;
      /** Identifies this answer, for thumbs up or down and "Ask a person". Null when it was not saved. */
      turnId: string | null;
      found: boolean;
      cited: number[];
      /** True when the bot has no ready documents yet, so nothing was logged as unanswered. */
      noDocuments: boolean;
    };

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    @Inject(CHAT_MODEL) private readonly model: ChatModel,
    private readonly search: SearchService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Answers one question as a stream of events:
   * `sources` first (so the UI can show them while the answer types), then `token`s, then `done`.
   */
  async *answer(input: {
    question: string;
    conversationId: string;
    history: HistoryTurn[];
    source?: TurnSource;
    signal?: AbortSignal;
  }): AsyncIterable<ChatEvent> {
    const { bot } = this.config;
    const settings = await this.settings.get();
    const notFoundMessage = this.settings.notFoundMessage(settings);
    const hits = await this.search.search(bot.id, input.question);
    const sources: ChatSource[] = hits.map((hit, index) => ({
      n: index + 1,
      chunkId: hit.chunkId,
      documentId: hit.documentId,
      filename: hit.filename,
      page: hit.page,
      text: hit.text,
      foundBy: hit.foundBy,
    }));
    yield { type: 'sources', sources };

    let answer = '';
    if (sources.length === 0) {
      // Nothing relevant was found: answer without calling the model at all.
      // This is faster, free, and the model cannot invent an answer.
      answer = notFoundMessage;
      yield { type: 'token', text: answer };
    } else {
      const messages = buildMessages({
        botName: settings.name,
        notFoundMessage,
        question: input.question,
        sources: hits,
        history: input.history,
        tone: settings.tone,
        extraInstruction: settings.extraInstruction,
      });
      const citations = new CitationNormalizer();
      for await (const raw of this.model.stream(messages, { signal: input.signal })) {
        const piece = citations.push(raw);
        if (!piece) continue;
        answer += piece;
        yield { type: 'token', text: piece };
      }
      const rest = citations.flush();
      if (rest) {
        answer += rest;
        yield { type: 'token', text: rest };
      }
    }

    const cited = citedSourceNumbers(answer, sources.length);
    const found = sources.length > 0 && cited.length > 0;
    // With no ready documents at all, a "not found" is expected and teaches nothing,
    // so it is not saved and does not show up as a question to answer.
    const noDocuments =
      sources.length === 0 &&
      !(await this.store.listDocuments(bot.id)).some((doc) => doc.status === 'ready');
    let turnId: string | null = null;
    if (!noDocuments) {
      const id: string = randomUUID();
      turnId = id;
      await this.store
        .saveTurn({
          id,
          botId: bot.id,
          conversationId: input.conversationId,
          question: input.question,
          answer,
          sourceChunkIds: cited.map((n) => sources[n - 1].chunkId),
          // A copy of each cited passage, so the transcript can show it after a re-index or removal.
          sources: cited.map((n) => {
            const s = sources[n - 1];
            return { n, documentId: s.documentId, filename: s.filename, page: s.page, text: s.text };
          }),
          found,
          source: input.source ?? 'visitor',
        })
        .catch((error: Error) => {
          turnId = null;
          this.logger.warn(`Could not save conversation turn: ${error.message}`);
        });
    }

    yield { type: 'done', conversationId: input.conversationId, turnId, found, cited, noDocuments };
  }
}
