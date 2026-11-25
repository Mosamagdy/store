import { createParamDecorator, ExecutionContext, BadRequestException } from '@nestjs/common';

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Reads the guest cart identifier from the `X-Cart-Token` header.
 * The raw token never reaches logs; services hash it before storage.
 */
export const CartToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const raw = request.headers['x-cart-token'];
    if (raw === undefined || raw === '') return undefined;
    if (!TOKEN_RE.test(raw)) {
      throw new BadRequestException('Malformed X-Cart-Token header');
    }
    return raw;
  },
);
