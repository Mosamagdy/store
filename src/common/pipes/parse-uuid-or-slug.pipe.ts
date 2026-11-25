import { PipeTransform, Injectable, NotFoundException } from '@nestjs/common';
import { isOrderNumber } from '../utils/order-number.util.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Accepts either a UUID or a slug (also accepts EX-xxxxx order numbers so the
 * same route can resolve orders by human-readable id). Throws 404 for anything
 * else — never passing malformed input to the database layer.
 */
@Injectable()
export class ParseUuidOrSlugPipe implements PipeTransform<string, { id?: string; slug?: string }> {
  transform(value: string): { id?: string; slug?: string } {
    const raw = (value ?? '').trim();
    if (UUID_RE.test(raw)) return { id: raw };
    if (isOrderNumber(raw)) return { id: raw };
    // Slugs are kebab-case ASCII; anything else is treated as not found.
    if (/^[a-z0-9][a-z0-9-]{0,99}$/i.test(raw)) return { slug: raw.toLowerCase() };
    throw new NotFoundException();
  }
}
