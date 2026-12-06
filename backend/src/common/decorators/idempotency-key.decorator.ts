import { createParamDecorator, ExecutionContext, BadRequestException } from '@nestjs/common';

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

/** Reads the `Idempotency-Key` header (checkout, payment operations). */
export const IdempotencyKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const raw = request.headers['idempotency-key'];
    if (raw === undefined || raw === '') return undefined;
    if (!KEY_RE.test(raw)) {
      throw new BadRequestException('Malformed Idempotency-Key header');
    }
    return raw;
  },
);
