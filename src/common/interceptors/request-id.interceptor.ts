import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type { RequestContext } from '../types/request-context.type.js';

/** Assigns (or echoes) a request id used by logs and the error envelope. */
@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestContext>();
    const incoming = request.headers['x-request-id'];
    request.requestId = typeof incoming === 'string' && incoming.length <= 64 ? incoming : randomUUID();
    const response = http.getResponse<Response>();
    response.setHeader('x-request-id', request.requestId);
    return next.handle();
  }
}
