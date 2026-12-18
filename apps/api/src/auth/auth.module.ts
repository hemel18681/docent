import { Global, Module } from '@nestjs/common';
import { AuthController } from '../common/auth.controller';
import { AuthService } from './auth.service';
import { TeamController } from './team.controller';

/** Global, so AdminGuard can reach AuthService from every module that uses it. */
@Global()
@Module({
  providers: [AuthService],
  controllers: [AuthController, TeamController],
  exports: [AuthService],
})
export class AuthModule {}
