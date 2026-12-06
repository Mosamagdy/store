import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception.js';
import { ErrorCodes } from './error-codes.js';

export class InsufficientStockException extends AppException {
  constructor(productName: string, requested: number, available: number) {
    super({
      code: ErrorCodes.INSUFFICIENT_STOCK,
      message: `Insufficient stock for "${productName}": requested ${requested}, available ${available}`,
      status: HttpStatus.CONFLICT,
      details: { requested, available },
    });
  }
}
