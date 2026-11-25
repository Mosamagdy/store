import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-codes.js';

export interface AppExceptionOptions {
  code: ErrorCode;
  message: string;
  status?: HttpStatus;
  details?: unknown;
}

/**
 * Base application exception. Carries a stable `code` so clients can branch
 * programmatically; the global filter serializes it into the unified error shape.
 */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(options: AppExceptionOptions) {
    super(options.message, options.status ?? HttpStatus.BAD_REQUEST);
    this.code = options.code;
    this.details = options.details;
  }
}
