import { DynamicModule, Global, Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module';
import { ChatModule } from './chat/chat.module';
import { APP_CONFIG, AppConfig } from './config';
import { DocumentsModule } from './documents/documents.module';
import { AuthModule } from './auth/auth.module';
import { ConversationsModule } from './conversations/conversations.module';
import { DemoModule } from './demo/demo.module';
import { HealthController } from './health.controller';
import { SearchModule } from './search/search.module';
import { SettingsModule } from './settings/settings.module';
import { StoreModule } from './store/store.module';

@Global()
@Module({})
class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}

/** Built from a config object, so tests can start the app with their own settings. */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        StoreModule,
        AuthModule,
        AiModule,
        SearchModule,
        SettingsModule,
        DocumentsModule,
        ChatModule,
        ConversationsModule,
        DemoModule,
      ],
      controllers: [HealthController],
    };
  }
}
