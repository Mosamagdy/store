import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception.js';
import { ErrorCodes, type ErrorCode } from './error-codes.js';

export class CouponInvalidException extends AppException {
  constructor(code: ErrorCode = ErrorCodes.COUPON_INVALID, message = 'Coupon is not valid') {
    super({ code, message, status: HttpStatus.BAD_REQUEST });
  }
}
