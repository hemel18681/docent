import { Controller, Get, Inject } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from './config';

@Controller('api/health')
export class HealthController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Used by Docker, the host's health check and uptime monitors. Shows no secrets. */
  @Get()
  health() {
    return {
      status: 'ok',
      bot: this.config.bot.name,
      store: this.config.store,
      provider: this.config.ai.provider,
      chatModel: this.config.ai.chat.model,
      embeddingModel: this.config.ai.embeddings.model,
    };
  }
}
