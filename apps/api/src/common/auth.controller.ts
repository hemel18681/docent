import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { passwordProblem } from '../auth/passwords';
import { AdminGuard, AuthedRequest, Roles } from './admin.guard';

/** Sign-in, sign-out, invite links and the "who am I" check the console makes on every load. */
@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('check')
  @UseGuards(AdminGuard)
  check(@Req() req: AuthedRequest) {
    const p = req.principal!;
    // open: true means no ADMIN_TOKEN is set, so the console needs no sign-in (local use only).
    return {
      ok: true,
      open: this.auth.open,
      account: { id: p.accountId, email: p.email, name: p.name, role: p.role },
    };
  }

  @Post('sign-in')
  @HttpCode(200)
  signIn(@Body() body: { email?: unknown; password?: unknown }, @Req() req: AuthedRequest) {
    return this.auth.signIn(body?.email, body?.password, req.ip ?? 'unknown');
  }

  @Post('sign-out')
  @HttpCode(204)
  @UseGuards(AdminGuard)
  @Roles('owner', 'editor', 'viewer')
  async signOut(@Req() req: AuthedRequest): Promise<void> {
    await this.auth.signOut(req.principal!);
  }

  @Post('password')
  @HttpCode(204)
  @UseGuards(AdminGuard)
  @Roles('owner', 'editor', 'viewer')
  async changePassword(@Body() body: { current?: unknown; next?: unknown }, @Req() req: AuthedRequest) {
    const problem = passwordProblem(body?.next);
    if (problem) throw this.auth.fieldErrors({ next: problem });
    await this.auth.changePassword(req.principal!, String(body?.current ?? ''), String(body.next));
  }

  /** Who an invite or reset link is for, so the page can greet them by name. */
  @Get('invite/:token')
  async invite(@Param('token') token: string) {
    const account = await this.auth.inviteFor(token);
    return { email: account.email, name: account.name, role: account.role };
  }

  @Post('invite/:token')
  @HttpCode(200)
  acceptInvite(@Param('token') token: string, @Body() body: { password?: unknown }) {
    const problem = passwordProblem(body?.password);
    if (problem) throw this.auth.fieldErrors({ password: problem });
    return this.auth.acceptInvite(token, String(body.password));
  }
}
