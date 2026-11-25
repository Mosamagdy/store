import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerGenerateKeyFunction } from '@nestjs/throttler';

function routeScopedKey(routeId: string, tracker: string, throttlerName: string): string {
  const prefix = `${routeId}-${throttlerName}`;
  return createHash('sha256').update(`${prefix}-${tracker}`).digest('hex');
}

function bodyField(context: ExecutionContext, field: string): string {
  const req = context.switchToHttp().getRequest<{ body?: Record<string, unknown> }>();
  const raw = req.body?.[field];
  return typeof raw === 'string' ? raw.toLowerCase().trim() : '';
}

/** Login: 5/min per client IP + email (credential stuffing resistance). */
export const loginThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) => {
  const email = bodyField(context, 'email');
  return routeScopedKey(`AuthController-login-${email}`, tracker, name);
};

export const registerThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  routeScopedKey('AuthController-register', tracker, name);

export const refreshThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  routeScopedKey('AuthController-refresh', tracker, name);

export const changePasswordThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  routeScopedKey('UsersController-changePassword', tracker, name);

export const placeOrderThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  routeScopedKey('CheckoutController-place', tracker, name);