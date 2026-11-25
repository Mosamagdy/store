import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

/**
 * Body of `POST /payments/paymob/create`.
 *
 * Only the order is named by the caller. Every money field — amount, currency —
 * is read from the order row on the server, so a crafted body can never ask for
 * a cheaper checkout.
 *
 * Guests prove ownership with high-entropy `accessToken`/`claimToken` (preferred)
 * or, for guest orders only, `orderNumber` + `email`/`phone`. Registered orders
 * require the owner JWT — contact proof never unlocks them.
 */
export class CreatePaymobPaymentDto {
  @ApiProperty({
    description: 'Order uuid the caller owns and that is still payable online',
    example: '3f2504e0-4f89-11d3-9a0c-0305e82c1234',
  })
  @IsUUID('4', { message: 'orderId must be a uuid' })
  orderId!: string;

  @ApiPropertyOptional({
    description:
      'High-entropy guest order access token issued once at checkout (alias of claimToken)',
  })
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  accessToken?: string;

  @ApiPropertyOptional({ description: 'Guest claim/access token from checkout (legacy name)' })
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  claimToken?: string;

  @ApiPropertyOptional({ description: 'Guest order number (with email or phone); guest orders only' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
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
