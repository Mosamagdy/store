import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  claimAccountThrottleKey,
  loginThrottleKey,
  refreshThrottleKey,
  registerThrottleKey,
} from '../../common/throttling/throttle-keys.util.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ClaimAccountDto } from './dto/claim-account.dto.js';
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './refresh-cookie.util.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private cookiesEnabled(): boolean {
    return this.config.get<boolean>('auth.refreshCookieEnabled') === true;
  }

  private withRefreshCookie(res: Response, result: AuthResult): AuthResult {
    if (this.cookiesEnabled()) {
      const days = this.config.get<number>('auth.refreshTtlDays') ?? 30;
      setRefreshCookie(res, this.config, result.tokens.refreshToken, days);
    }
    return result;
  }

  private resolveRefreshToken(dto: RefreshTokenDto, req: Request): string {
    const fromBody = dto.refreshToken?.trim();
    if (fromBody) return fromBody;
    const fromCookie = readRefreshCookie((req.cookies ?? {}) as Record<string, string | undefined>);
    if (this.cookiesEnabled() && fromCookie) return fromCookie;
    throw new UnauthorizedException('Refresh token required');
  }

  @Public()
  @Post('register')
  @Throttle({
    default: { limit: 3, ttl: 60_000, generateKey: registerThrottleKey },
  })
  @ApiOperation({ summary: 'Create a customer account' })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    return this.withRefreshCookie(res, await this.auth.register(dto));
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 5, ttl: 60_000, generateKey: loginThrottleKey },
  })
  @ApiOperation({ summary: 'Log in with email and password' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.withRefreshCookie(res, await this.auth.login(dto));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 20, ttl: 60_000, generateKey: refreshThrottleKey },
  })
  @ApiOperation({ summary: 'Rotate the refresh token and get a new access token' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = this.resolveRefreshToken(dto, req);
    return this.withRefreshCookie(res, await this.auth.refresh(token));
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke the supplied refresh token' })
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = dto.refreshToken?.trim() ?? readRefreshCookie((req.cookies ?? {}) as Record<string, string | undefined>);
    if (token) {
      await this.auth.logout(token);
    }
    if (this.cookiesEnabled()) {
      const days = this.config.get<number>('auth.refreshTtlDays') ?? 30;
      clearRefreshCookie(res, this.config, days);
    }
    return { ok: true };
  }

  @Public()
  @Post('claim-account')
  @Throttle({
    default: { limit: 5, ttl: 60_000, generateKey: claimAccountThrottleKey },
  })
  @ApiOperation({ summary: 'Guest converts an order claim token into an account' })
  async claim(@Body() dto: ClaimAccountDto, @Res({ passthrough: true }) res: Response) {
    return this.withRefreshCookie(res, await this.auth.claimAccount(dto));
  }

  @ApiBearerAuth()
  @Get('sessions')
  @ApiOperation({ summary: 'List active refresh-token sessions' })
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listSessions(user.id);
  }

  @ApiBearerAuth()
  @Delete('sessions')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke all sessions for the current user' })
  logoutAll(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.logoutAll(user.id);
  }
}