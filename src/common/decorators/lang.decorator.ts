import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { resolveLang, type Lang as LangType } from '../utils/i18n.util.js';

/** Extracts `?lang=ar|en` (defaults to 'en'). */
export const Lang = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): LangType => {
    const request = ctx.switchToHttp().getRequest<{ query: Record<string, string | undefined> }>();
    return resolveLang(request.query.lang);
  },
);
