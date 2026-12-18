import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { BotSettings, STORE, Store } from '../store/types';

/** What the widget may read without signing in. Nothing here is secret. */
export interface PublicBotSettings {
  name: string;
  accentColor: string;
  welcomeMessage: string;
  suggestedQuestions: string[];
  allowedDomains: string[];
}

@Injectable()
export class SettingsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
  ) {}

  /** Settings used until the owner saves their own, taken from the environment. */
  defaults(): BotSettings {
    return {
      name: this.config.bot.name,
      accentColor: '#1d6b62',
      welcomeMessage: 'Hi. Ask me anything about our policies and guides.',
      suggestedQuestions: [],
      tone: 'friendly',
      notFound: 'say-so',
      supportEmail: '',
      extraInstruction: '',
      allowedDomains: [],
    };
  }

  async get(): Promise<BotSettings> {
    const saved = await this.store.getSettings(this.config.bot.id);
    return saved ? { ...this.defaults(), ...saved } : this.defaults();
  }

  async save(settings: BotSettings): Promise<BotSettings> {
    await this.store.saveSettings(this.config.bot.id, settings);
    return settings;
  }

  async getPublic(): Promise<PublicBotSettings> {
    const s = await this.get();
    return {
      name: s.name,
      accentColor: s.accentColor,
      welcomeMessage: s.welcomeMessage,
      suggestedQuestions: s.suggestedQuestions,
      allowedDomains: s.allowedDomains,
    };
  }

  /** The reply used when no passage matches, with the support email when the owner chose that. */
  notFoundMessage(settings: BotSettings): string {
    const base = this.config.bot.notFoundMessage;
    if (settings.notFound === 'say-so-with-email' && settings.supportEmail) {
      return `${base} You can ask the team at ${settings.supportEmail}.`;
    }
    return base;
  }
}
