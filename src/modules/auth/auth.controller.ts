import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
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
  forgotPasswordThrottleKey,
  loginThrottleKey,
  refreshThrottleKey,
  registerThrottleKey,
  resetPasswordThrottleKey,
} from '../../common/throttling/throttle-keys.util.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ClaimAccountDto } from './dto/claim-account.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './refresh-cookie.util.js';
import {
  hasCsrfCustomHeader,
  isOriginAllowed,
  requestOrigin,
} from '../../common/guards/cookie-csrf.util.js';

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
    if (this.cookiesEnabled() && fromCookie) {
      this.assertCookieCsrf(req);
      return fromCookie;
    }
    throw new UnauthorizedException('Refresh token required');
  }

  /** QA-0038: custom header + Origin/Referer allowlist when auth uses httpOnly cookie. */
  private assertCookieCsrf(req: Request): void {
    if (!hasCsrfCustomHeader(req)) {
      throw new ForbiddenException('CSRF header required');
    }
    const allow = [
      ...(this.config.get<string[]>('app.corsOrigins') ?? []),
      this.config.get<string>('app.frontendUrl') ?? '',
      this.config.get<string>('app.storefrontUrl') ?? '',
    ].filter(Boolean);
    const origin = requestOrigin(req);
    if (!isOriginAllowed(origin, allow)) {
      throw new ForbiddenException('Origin not allowed');
    }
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
    const fromBody = dto.refreshToken?.trim();
    const fromCookie = readRefreshCookie((req.cookies ?? {}) as Record<string, string | undefined>);
    if (!fromBody && fromCookie && this.cookiesEnabled()) {
      this.assertCookieCsrf(req);
    }
    const token = fromBody || fromCookie;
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

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 3, ttl: 60_000, generateKey: forgotPasswordThrottleKey },
  })
  @ApiOperation({ summary: 'Request a password reset email (always returns ok)' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 3, ttl: 60_000, generateKey: resetPasswordThrottleKey },
  })
  @ApiOperation({ summary: 'Set a new password using a one-time reset token' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.newPassword);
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