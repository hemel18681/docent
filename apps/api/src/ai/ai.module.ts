import { Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { FakeChat, FakeEmbeddings } from './fake';
import { OpenAiCompatibleChat, OpenAiCompatibleEmbeddings } from './openai-compatible';
import { CHAT_MODEL, EMBEDDING_MODEL } from './types';

@Module({
  providers: [
    {
      provide: EMBEDDING_MODEL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        const e = config.ai.embeddings;
        return config.ai.provider === 'fake'
          ? new FakeEmbeddings(e.dimensions)
          : new OpenAiCompatibleEmbeddings({
              baseUrl: e.baseUrl,
              model: e.model,
              apiKey: e.apiKey,
              dimensions: e.dimensions,
              batchSize: e.batchSize,
              shorten: e.shorten,
            });
      },
    },
    {
      provide: CHAT_MODEL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        config.ai.provider === 'fake' ? new FakeChat() : new OpenAiCompatibleChat(config.ai.chat),
    },
  ],
  exports: [EMBEDDING_MODEL, CHAT_MODEL],
})
export class AiModule {}
