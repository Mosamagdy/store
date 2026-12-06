import type { CookieOptions, Response } from 'express';
import type { ConfigService } from '@nestjs/config';

export const REFRESH_COOKIE_NAME = 'exir_refresh';

export function refreshCookieOptions(config: ConfigService, maxAgeDays: number): CookieOptions {
  const isProd = config.get<boolean>('app.isProd') ?? false;
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeDays * 24 * 60 * 60 * 1000,
  };
}

export function setRefreshCookie(
  res: Response,
  config: ConfigService,
  refreshToken: string,
  refreshTtlDays: number,
): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions(config, refreshTtlDays));
}

export function clearRefreshCookie(res: Response, config: ConfigService, refreshTtlDays: number): void {
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(config, refreshTtlDays));
}

export function readRefreshCookie(cookies: Record<string, string | undefined>): string | undefined {
  const value = cookies[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}