import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

/**
 * Body of `POST /payments/paymob/create`.
 *
 * Only the order is named by the caller. Every money field — amount, currency —
 * is read from the order row on the server, so a crafted body can never ask for
 * a cheaper checkout.
 *
 * Guests prove ownership with `claimToken` OR `orderNumber` + `email`/`phone`.
 */
export class CreatePaymobPaymentDto {
  @ApiProperty({
    description: 'Order uuid the caller owns and that is still payable online',
    example: '3f2504e0-4f89-11d3-9a0c-0305e82c1234',
  })
  @IsUUID('4', { message: 'orderId must be a uuid' })
  orderId!: string;

  @ApiPropertyOptional({ description: 'One-time guest claim token from checkout' })
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  claimToken?: string;

  @ApiPropertyOptional({ description: 'Guest order number (with email or phone)' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  orderNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;
}
