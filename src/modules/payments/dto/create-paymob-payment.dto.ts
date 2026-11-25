import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/**
 * Body of `POST /payments/paymob/create`.
 *
 * Only the order is named by the caller. Every money field — amount, currency —
 * is read from the order row on the server, so a crafted body can never ask for
 * a cheaper checkout.
 */
export class CreatePaymobPaymentDto {
  @ApiProperty({
    description: 'Order uuid the caller owns and that is still payable online',
    example: '3f2504e0-4f89-11d3-9a0c-0305e82c1234',
  })
  @IsUUID('4', { message: 'orderId must be a uuid' })
  orderId!: string;
}
