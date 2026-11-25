import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { changePasswordThrottleKey } from '../../common/throttling/throttle-keys.util.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { UsersService } from './users.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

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
  @ApiOperation({ summary: 'Change password (requires the current one)' })
  changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto) {
    return this.users.changePassword(user, dto);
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
