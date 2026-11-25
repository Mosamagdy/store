import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { changePasswordThrottleKey } from '../../common/throttling/throttle-keys.util.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { clearRefreshCookie } from '../auth/refresh-cookie.util.js';
import { UsersService } from './users.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller('me')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Current profile' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.users.me(user);
  }

  @Patch()
  @ApiOperation({ summary: 'Update profile (name, phone)' })
  update(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.users.updateProfile(user, dto);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Order/wishlist counters for the account home' })
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.users.summary(user);
  }

  @Post('password')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 3, ttl: 60_000, generateKey: changePasswordThrottleKey },
  })
  @ApiOperation({
    summary: 'Change password (requires the current one; revokes all sessions)',
  })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    // QA-0077: service already revokes every refresh token; also clear the
    // httpOnly cookie so bootstrapSession cannot silently restore.
    const result = await this.users.changePassword(user, dto);
    if (this.config.get<boolean>('auth.refreshCookieEnabled') === true) {
      const days = this.config.get<number>('auth.refreshTtlDays') ?? 30;
      clearRefreshCookie(res, this.config, days);
    }
    return result;
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Active sessions (refresh tokens)' })
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.users.listSessions(user);
  }

  @Delete('sessions')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke every session except password changes' })
  logoutAll(@CurrentUser() user: AuthenticatedUser) {
    return this.users.logoutAllSessions(user);
  }
}
