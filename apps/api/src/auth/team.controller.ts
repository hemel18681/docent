import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, AuthedRequest, Roles } from '../common/admin.guard';
import { AuthService } from './auth.service';

/**
 * The Team page: owners invite people, change roles, unlock locked accounts and make
 * reset links. Docent sends no email; the owner copies the link and sends it themselves.
 */
@Controller('api/team')
@UseGuards(AdminGuard)
@Roles('owner')
export class TeamController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async list() {
    return { accounts: await this.auth.listTeam() };
  }

  @Post()
  invite(@Body() body: { email?: unknown; name?: unknown; role?: unknown }) {
    return this.auth.invite(body ?? {});
  }

  @Patch(':id')
  setRole(@Param('id', ParseUUIDPipe) id: string, @Body() body: { role?: unknown }, @Req() req: AuthedRequest) {
    return this.auth.setRole(req.principal!, id, body?.role);
  }

  @Post(':id/unlock')
  @HttpCode(200)
  unlock(@Param('id', ParseUUIDPipe) id: string) {
    return this.auth.unlock(id);
  }

  @Post(':id/reset')
  @HttpCode(200)
  reset(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.auth.resetLink(req.principal!, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest): Promise<void> {
    await this.auth.remove(req.principal!, id);
  }
}
