import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../common/admin.guard';
import { parseSettings, SettingsValidationError } from './settings.validation';
import { SettingsService } from './settings.service';

@Controller('api/settings')
@UseGuards(AdminGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @Put()
  async save(@Body() body: unknown) {
    try {
      return await this.settings.save(parseSettings(body));
    } catch (error) {
      if (error instanceof SettingsValidationError) {
        throw new BadRequestException({
          message: error.problems,
          fields: error.fields,
          error: 'Bad Request',
          statusCode: 400,
        });
      }
      throw error;
    }
  }
}

/** Public: the widget reads its name, colour and welcome text from here. */
@Controller('api/widget')
export class WidgetController {
  constructor(private readonly settings: SettingsService) {}

  @Get('config')
  config() {
    return this.settings.getPublic();
  }
}
