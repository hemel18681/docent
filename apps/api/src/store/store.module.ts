import { Global, Inject, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { MemoryStore } from './memory.store';
import { PgStore } from './pg.store';
import { STORE, Store } from './types';

@Global()
@Module({
  providers: [
    {
      provide: STORE,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Store =>
        config.store === 'postgres'
          ? new PgStore(config.databaseUrl!, config.ai.embeddings.dimensions)
          : new MemoryStore(),
    },
  ],
  exports: [STORE],
})
export class StoreModule implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(STORE) private readonly store: Store) {}

  async onModuleInit(): Promise<void> {
    await this.store.init();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.store.close();
  }
}
