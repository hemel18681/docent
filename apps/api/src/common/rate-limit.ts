import { CanActivate, ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../config';

/**
 * Counts requests per visitor (IP address) in one-minute windows. It lives in memory,
 * which is right for one server on a free host; several servers would need Redis.
 */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns 0 when allowed, or the seconds to wait. */
  hit(key: string): number {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs) {
      window = { start: now, count: 0 };
      this.windows.set(key, window);
      if (this.windows.size > 10_000) this.sweep(now);
    }
    window.count += 1;
    if (window.count <= this.limit) return 0;
    return Math.max(1, Math.ceil((window.start + this.windowMs - now) / 1000));
  }

  /** Seconds to wait if the key is already over the limit, without counting a new hit. */
  waitFor(key: string): number {
    const now = this.now();
    const window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs || window.count < this.limit) return 0;
    return Math.max(1, Math.ceil((window.start + this.windowMs - now) / 1000));
  }

  private sweep(now: number) {
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}

@Injectable()
export class ChatRateLimitGuard implements CanActivate {
  private readonly limiter: FixedWindowLimiter | null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const perMinute = config.rateLimit.chatPerMinute;
    this.limiter = perMinute > 0 ? new FixedWindowLimiter(perMinute) : null;
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.limiter) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const wait = this.limiter.hit(req.ip ?? 'unknown');
    if (wait === 0) return true;
    http.getResponse<Response>().setHeader('Retry-After', String(wait));
    throw new HttpException(
      `Too many questions in a short time. Please wait ${wait} seconds.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
