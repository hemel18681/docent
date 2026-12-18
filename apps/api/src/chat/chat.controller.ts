import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AiProviderError } from '../ai/types';
import { AuthService } from '../auth/auth.service';
import { APP_CONFIG, AppConfig } from '../config';
import { ChatRateLimitGuard } from '../common/rate-limit';
import { Feedback, STORE, Store } from '../store/types';
import { ChatService } from './chat.service';
import { HistoryTurn } from './prompt';

interface ChatRequestBody {
  message?: unknown;
  conversationId?: unknown;
  history?: unknown;
  /** "test" from the console's chat test; honoured only with a valid sign-in. */
  source?: unknown;
}

interface FeedbackBody {
  conversationId?: unknown;
  turnId?: unknown;
  feedback?: unknown;
}

interface HandoffBody {
  conversationId?: unknown;
  turnId?: unknown;
  email?: unknown;
  note?: unknown;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MAX_QUESTION_LENGTH = 2000;
const MAX_HISTORY_TURNS = 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks the request body by hand, so the starter needs no validation library. */
function parseBody(body: ChatRequestBody) {
  const question = typeof body.message === 'string' ? body.message.trim() : '';
  if (!question) throw new BadRequestException('message is required');
  if (question.length > MAX_QUESTION_LENGTH) {
    throw new BadRequestException(`message must be at most ${MAX_QUESTION_LENGTH} characters`);
  }
  const conversationId =
    typeof body.conversationId === 'string' && UUID.test(body.conversationId) ? body.conversationId : randomUUID();
  const history: HistoryTurn[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (turn): turn is HistoryTurn =>
            !!turn &&
            (turn.role === 'user' || turn.role === 'assistant') &&
            typeof turn.content === 'string',
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }))
    : [];
  return { question, conversationId, history };
}

@Controller('api/chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(
    private readonly chat: ChatService,
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
  ) {}

  /**
   * Streams the answer as Server-Sent Events. A POST with an SSE response is used
   * (not EventSource), so the question goes in the body and the browser reads the
   * stream with fetch().
   */
  @Post()
  @UseGuards(ChatRateLimitGuard) // Runs before the stream starts, so a 429 is a normal JSON error.
  async stream(@Body() body: ChatRequestBody, @Req() req: Request, @Res() res: Response): Promise<void> {
    const input = parseBody(body ?? {});
    // The console's chat test is marked "Test", so the owner can tell it from real visitors.
    const source =
      body?.source === 'test' && (await this.auth.authenticate(req.headers.authorization)) ? 'test' : 'visitor';

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Stops proxies such as nginx from holding the stream.
    res.flushHeaders();

    // Stop generating (and stop paying for tokens) when the visitor closes the chat.
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      for await (const event of this.chat.answer({ ...input, source, signal: abort.signal })) {
        if (abort.signal.aborted) break;
        const { type, ...data } = event;
        send(type, data);
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        const message =
          error instanceof AiProviderError
            ? 'The AI model is not reachable right now. Please try again in a minute.'
            : 'Something went wrong while answering.';
        this.logger.error(error instanceof Error ? error.message : String(error));
        send('error', { message });
      }
    } finally {
      res.end();
    }
  }

  /** Thumbs up or down on one answer, from the widget or the chat test. Null clears it. */
  @Post('feedback')
  @HttpCode(204)
  async feedback(@Body() body: FeedbackBody): Promise<void> {
    const { conversationId, turnId } = ids(body ?? {});
    const value = body?.feedback;
    if (value !== 'up' && value !== 'down' && value !== null) {
      throw new BadRequestException('feedback must be "up", "down" or null');
    }
    const ok = await this.store.setFeedback(this.config.bot.id, conversationId, turnId, value as Feedback | null);
    if (!ok) throw new NotFoundException('That answer was not found');
  }

  /** "Ask a person instead": saves where to reply, shown in Conversations for the team to answer. */
  @Post('handoff')
  @HttpCode(204)
  @UseGuards(ChatRateLimitGuard)
  async handoff(@Body() body: HandoffBody): Promise<void> {
    const { conversationId, turnId } = ids(body ?? {});
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
    if (!EMAIL.test(email) || email.length > 254) {
      throw new BadRequestException({
        statusCode: 400,
        message: ['Enter your email, like name@example.com, so the team can reply.'],
        fields: { email: 'Enter your email, like name@example.com, so the team can reply.' },
      });
    }
    const ok = await this.store.setHandoff(this.config.bot.id, conversationId, turnId, { email, note, at: new Date() });
    if (!ok) throw new NotFoundException('That answer was not found');
  }
}

function ids(body: { conversationId?: unknown; turnId?: unknown }) {
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId : '';
  const turnId = typeof body.turnId === 'string' ? body.turnId : '';
  if (!UUID.test(conversationId) || !UUID.test(turnId)) {
    throw new BadRequestException('conversationId and turnId are required');
  }
  return { conversationId, turnId };
}
