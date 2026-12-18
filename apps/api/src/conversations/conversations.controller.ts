import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { AdminGuard } from '../common/admin.guard';
import { ConversationQuery, STORE, Store } from '../store/types';
import { conversationsCsv } from './csv';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EXPORT = 5000;

/** Reads the list filters from the query string. Bad values are ignored, not errors. */
export function parseQuery(raw: Record<string, string | undefined>, defaultLimit = 20): ConversationQuery {
  const limit = Math.min(Math.max(Math.floor(Number(raw.limit)) || defaultLimit, 1), 200);
  const offset = Math.max(Math.floor(Number(raw.offset)) || 0, 0);
  const days = Number(raw.days);
  return {
    q: raw.q?.trim().slice(0, 200) || undefined,
    source: raw.source === 'test' || raw.source === 'visitor' ? raw.source : undefined,
    unansweredOnly: raw.unanswered === 'true' || raw.unanswered === '1',
    since: Number.isFinite(days) && days > 0 ? new Date(Date.now() - days * 86_400_000) : undefined,
    offset,
    limit,
  };
}

/** The conversation log: what visitors asked and what the bot said, newest first. */
@Controller('api/conversations')
@UseGuards(AdminGuard)
export class ConversationsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
  ) {}

  /** ?q=words&source=test|visitor&unanswered=true&days=7&offset=0&limit=20 */
  @Get()
  async list(@Query() raw: Record<string, string | undefined>) {
    const query = parseQuery(raw);
    const { items, total } = await this.store.listConversations(this.config.bot.id, query);
    return { conversations: items, total, offset: query.offset, limit: query.limit };
  }

  /** The same filters as the list, as a CSV file with one row per question. */
  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="docent-conversations.csv"')
  async exportCsv(@Query() raw: Record<string, string | undefined>) {
    const query = { ...parseQuery(raw), offset: 0, limit: MAX_EXPORT };
    const botId = this.config.bot.id;
    const { items } = await this.store.listConversations(botId, query);
    const rows = [];
    for (const summary of items) {
      const messages = (await this.store.getConversation(botId, summary.id)) ?? [];
      rows.push({ summary, messages });
    }
    return conversationsCsv(rows);
  }

  /** Removes whole conversations: { ids: [...] }. */
  @Post('delete')
  @HttpCode(200)
  async remove(@Body() body: { ids?: unknown }) {
    const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : [];
    if (ids.length === 0 || ids.length > 200 || !ids.every((id) => UUID.test(id))) {
      throw new BadRequestException('Send the conversations to remove as ids: a list of 1 to 200 ids');
    }
    return { removed: await this.store.deleteConversations(this.config.bot.id, ids) };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const messages = await this.store.getConversation(this.config.bot.id, id);
    if (!messages) throw new NotFoundException('Conversation not found');
    return { id, messages };
  }
}
