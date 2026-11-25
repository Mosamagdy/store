import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception.js';
import { ErrorCodes } from './error-codes.js';

export class InvalidStatusTransitionException extends AppException {
  constructor(from: string, to: string) {
    super({
      code: ErrorCodes.INVALID_STATUS_TRANSITION,
      message: `Order status transition from ${from} to ${to} is not allowed`,
      status: HttpStatus.CONFLICT,
      details: { from, to },
    });
  }
}
