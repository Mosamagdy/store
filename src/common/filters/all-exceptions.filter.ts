import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCodes } from '../exceptions/error-codes.js';
import type { RequestContext } from '../types/request-context.type.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
    statusCode: number;
  };
}

/**
 * Unified error format: { error: { code, message, details?, requestId, statusCode } }.
 * Unknown exceptions are logged with full stack internally but serialized as a
 * generic INTERNAL error — no stack traces or internals leak to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestContext>();
    const requestId = request.requestId ?? randomUUID();
    // Never log a query string: provider callbacks carry their signature in it
    // (`?hmac=…`), and a signature in a log file is a secret in a log file.
    const safePath = request.url.split('?')[0];

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCodes.INTERNAL;
    let message = 'Internal server error';
    let details: unknown;

    if (exception instanceof AppException) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      message = exception.message;
      if (typeof res === 'object' && res !== null) {
        const r = res as Record<string, unknown>;
        if (Array.isArray(r.message)) {
          code = ErrorCodes.VALIDATION_FAILED;
          details = r.message;
          message = 'Validation failed';
        } else if (typeof r.message === 'string') {
          message = r.message;
        }
      }
      if (status === HttpStatus.NOT_FOUND) code = ErrorCodes.NOT_FOUND;
      else if (status === HttpStatus.UNAUTHORIZED)
        code = ErrorCodes.UNAUTHORIZED;
      else if (status === HttpStatus.FORBIDDEN) code = ErrorCodes.FORBIDDEN;
      else if (status === HttpStatus.CONFLICT) code = ErrorCodes.CONFLICT;
      // A hand-thrown BadRequestException (pipe or service guard) still deserves
      // a client-actionable code rather than the INTERNAL catch-all — but a
      // ValidationPipe failure keeps its more specific VALIDATION_FAILED code.
      else if (
        status === HttpStatus.BAD_REQUEST &&
        code !== ErrorCodes.VALIDATION_FAILED
      ) {
        code = ErrorCodes.BAD_REQUEST;
      }
      // Rate limiting is a client-actionable condition, so it gets its own code
      // instead of falling through to INTERNAL.
      else if (status === HttpStatus.TOO_MANY_REQUESTS)
        code = ErrorCodes.THROTTLING;
      // Any other framework 4xx the chain above did not name (405 Method Not
      // Allowed, 415 Unsupported Media Type, 422 Unprocessable Entity, …). The
      // request was understood and refused on purpose with a safe, app-authored
      // message, so it is a client error — not an INTERNAL fault to be masked.
      // Bounded below 500 on purpose: a genuine 5xx HttpException stays INTERNAL.
      else if (
        status >= HttpStatus.BAD_REQUEST &&
        status < HttpStatus.INTERNAL_SERVER_ERROR &&
        code === ErrorCodes.INTERNAL
      ) {
        code = ErrorCodes.BAD_REQUEST;
      }
    } else if (isDatabaseCapacityError(exception)) {
      // The database was unreachable or refused/saturated a connection. The
      // request itself is fine and nothing was written, so this is a retryable
      // capacity problem — not an application fault, and not an INTERNAL error.
      status = HttpStatus.SERVICE_UNAVAILABLE;
      code = ErrorCodes.SERVICE_BUSY;
      message = 'Service is temporarily unavailable, please retry';
      this.logger.warn(
        `Database capacity ${request.method} ${safePath} [${requestId}]: ${summarize(exception)}`,
      );
    } else {
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(
        `Unhandled exception ${request.method} ${safePath} [${requestId}]: ${stack}`,
      );
    }

    if (status >= 500 && !(exception instanceof AppException)) {
      this.logger.error(
        `Request failed ${request.method} ${safePath} [${requestId}]: ${message}`,
      );
    }

    // Only unexpected failures are masked. An AppException message is authored
    // by this app (including deliberate 5xx such as 503 busy), so it is safe to
    // return and useful to the client.
    const exposeMessage = code !== ErrorCodes.INTERNAL;

    const body: ErrorBody = {
      error: {
        code,
        message: exposeMessage ? message : 'Internal server error',
        ...(details !== undefined ? { details } : {}),
        requestId,
        statusCode: status,
      },
    };
    // R4-0002: clients (storefront placeOrder) honour Retry-After on SERVICE_BUSY.
    if (status === HttpStatus.SERVICE_UNAVAILABLE || code === ErrorCodes.SERVICE_BUSY) {
      if (!response.getHeader('Retry-After')) {
        response.setHeader('Retry-After', '1');
      }
    }
    response.status(status).json(body);
  }
}

/**
 * Prisma error codes meaning "the database could not be served right now":
 * unreachable, connection acquisition timed out, or the pool refused a client.
 * They arrive on `err.code`, and the human-readable message does not contain
 * the code, so the message alone is not enough to recognise them.
 */
const CAPACITY_CODES = new Set(['P1001', 'P1008', 'P2024', 'P2034']);

/** Server-side connection failures that only appear in the message text. */
const CAPACITY_PATTERNS =
  /max clients reached|too many clients|remaining_connection_slots|connection limit reached|can'?t reach database server|unable to establish a connection|server closed the connection unexpectedly|connection terminated|deadlock detected/i;

function isDatabaseCapacityError(exception: unknown): boolean {
  if (!(exception instanceof Error)) return false;
  // Prisma signals them as Known/Unknown request errors; matching on the name
  // keeps this filter free of a compile-time dependency on the generated client.
  if (!/^PrismaClient\w*Error$/.test(exception.name)) return false;
  const code = (exception as { code?: unknown }).code;
  if (typeof code === 'string' && CAPACITY_CODES.has(code)) return true;
  // PG 40P01 (deadlock) arrives as Prisma P2010 on raw queries — meta.code.
  const meta = (exception as { meta?: { code?: unknown } }).meta;
  if (meta && typeof meta.code === 'string' && meta.code === '40P01') return true;
  return CAPACITY_PATTERNS.test(exception.message);
}

function summarize(exception: unknown): string {
  const message =
    exception instanceof Error ? exception.message : String(exception);
  return message.split('\n').slice(0, 2).join(' ').slice(0, 200);
}
