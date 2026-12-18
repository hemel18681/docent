import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AuthService, Principal } from '../auth/auth.service';
import { Role } from '../store/types';

export const ROLES_KEY = 'docent:roles';
/** Limits an endpoint to these roles. Without it: everyone may read, editors and owners may change. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export type AuthedRequest = Request & { principal?: Principal };

const READ = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protects the console API. A request needs a sign-in token (or the server key, ADMIN_TOKEN).
 * A valid token is never blocked by the per-address limit, so a stranger guessing passwords
 * on the same network can't lock the owner out. Unknown tokens count as guesses.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<AuthedRequest>();
    const principal = await this.auth.authenticate(req.headers.authorization);
    if (!principal) {
      const ip = req.ip ?? 'unknown';
      const given = !!req.headers.authorization;
      const wait = this.auth.failedByAddress.waitFor(ip);
      if (given && wait > 0) {
        http.getResponse<Response>().setHeader('Retry-After', String(wait));
        throw new HttpException(
          `Too many wrong sign-ins from this network. Try again in ${Math.ceil(wait / 60)} minutes.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      // Only a token that was sent counts as a guess; a page loaded before sign-in sends none.
      if (given) this.auth.failedByAddress.hit(ip);
      throw new UnauthorizedException('Please sign in again.');
    }
    req.principal = principal;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const allowed = roles ?? (READ.has(req.method) ? ['owner', 'editor', 'viewer'] : ['owner', 'editor']);
    if (!allowed.includes(principal.role)) {
      throw new ForbiddenException(
        principal.role === 'viewer'
          ? 'Your role can look but not change anything. Ask an owner to make you an editor.'
          : 'Only an owner can do this.',
      );
    }
    return true;
  }
}
