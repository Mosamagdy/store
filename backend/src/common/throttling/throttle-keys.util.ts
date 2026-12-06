import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerGenerateKeyFunction } from '@nestjs/throttler';
import { markFailClosedKey } from './fail-closed-throttle-key.js';

function routeScopedKey(routeId: string, tracker: string, throttlerName: string): string {
  const prefix = `${routeId}-${throttlerName}`;
  return createHash('sha256').update(`${prefix}-${tracker}`).digest('hex');
}

function bodyField(context: ExecutionContext, field: string): string {
  const req = context.switchToHttp().getRequest<{ body?: Record<string, unknown> }>();
  const raw = req.body?.[field];
  return typeof raw === 'string' ? raw.toLowerCase().trim() : '';
}

/** Login: 5/min per client IP + email (credential stuffing resistance). Fail-closed. */
export const loginThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) => {
  const email = bodyField(context, 'email');
  return markFailClosedKey(routeScopedKey(`AuthController-login-${email}`, tracker, name));
};

export const registerThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  markFailClosedKey(routeScopedKey('AuthController-register', tracker, name));

export const refreshThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  markFailClosedKey(routeScopedKey('AuthController-refresh', tracker, name));

export const changePasswordThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  markFailClosedKey(routeScopedKey('UsersController-changePassword', tracker, name));

export const claimAccountThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  markFailClosedKey(routeScopedKey('AuthController-claim', tracker, name));

export const forgotPasswordThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) => {
  const email = bodyField(context, 'email');
  return markFailClosedKey(
    routeScopedKey(`AuthController-forgotPassword-${email}`, tracker, name),
  );
};

export const resetPasswordThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  markFailClosedKey(routeScopedKey('AuthController-resetPassword', tracker, name));

/** Per-IP + per-orderId, fail-closed — guest contact/token probing stays expensive (QA-0031). */
export const paymentCreateThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) => {
  const orderId = bodyField(context, 'orderId');
  return markFailClosedKey(
    routeScopedKey(`PaymentsController-create-${orderId || 'none'}`, tracker, name),
  );
};

/** Per-IP + per-order path param, fail-closed. */
export const paymentStatusThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) => {
  const req = context.switchToHttp().getRequest<{ params?: { orderId?: string } }>();
  const orderId = typeof req.params?.orderId === 'string' ? req.params.orderId : '';
  return markFailClosedKey(
    routeScopedKey(`PaymentsController-status-${orderId || 'none'}`, tracker, name),
  );
};

export const placeOrderThrottleKey: ThrottlerGenerateKeyFunction = (context, tracker, name) =>
  routeScopedKey('CheckoutController-place', tracker, name);
