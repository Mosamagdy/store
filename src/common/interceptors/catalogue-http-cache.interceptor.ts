import { createHash } from 'node:crypto';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';

/** Weak ETag + CDN-friendly cache headers for public catalogue GET handlers. */
@Injectable()
export class CatalogueHttpCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
    return next.handle().pipe(
      map((body) => {
        const tag = createHash('sha1')
          .update(JSON.stringify(body ?? null))
          .digest('hex');
        res.setHeader('ETag', `W/"${tag}"`);
        return body;
      }),
    );
  }
}