import { Body, Controller, Get, HttpCode, HttpStatus, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_ONLY_ROLES, ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { SettingsService } from './settings.service.js';
import { SETTING_DEFAULTS, type SettingKey } from './settings.keys.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';

@ApiTags('settings')
@ApiBearerAuth()
@Controller('admin/settings')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Read all settings (admin)' })
  all() {
    return this.settings.publicSnapshot();
  }

  @Put()
  @Roles(...ADMIN_ONLY_ROLES)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Upsert settings; unknown keys are rejected' })
  async update(@Body() dto: UpdateSettingsDto): Promise<{ updated: string[] }> {
    const allowed = new Set(Object.keys(SETTING_DEFAULTS));
    const entries: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(dto.settings)) {
      if (!allowed.has(key)) continue; // forbidNonWhitelisted is at DTO level; belt-and-suspenders
      entries[key] = value;
    }
    await this.settings.setMany(entries);
    return { updated: Object.keys(entries) as SettingKey[] };
  }
}
