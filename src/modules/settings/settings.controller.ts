import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { SettingsService } from './settings.service.js';
import { PUBLIC_SETTING_KEYS } from './settings.keys.js';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get('public')
  @ApiOperation({ summary: 'Public store settings (no secrets)' })
  async publicSettings(): Promise<Record<string, unknown>> {
    const all = await this.settings.publicSnapshot();
    // Project onto the public allowlist only.
    const out: Record<string, unknown> = {};
    for (const key of PUBLIC_SETTING_KEYS) out[key] = all[key];
    return out;
  }
}
