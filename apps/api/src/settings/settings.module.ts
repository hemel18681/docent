import { Global, Module } from '@nestjs/common';
import { SettingsController, WidgetController } from './settings.controller';
import { SettingsService } from './settings.service';

@Global()
@Module({
  controllers: [SettingsController, WidgetController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
