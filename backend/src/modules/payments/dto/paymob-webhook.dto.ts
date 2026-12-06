import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Documentation model of the nested transaction object, for Swagger only.
 *
 * This class is never bound with `@Body()`: the callback carries fields we do
 * not model, and a whitelist-strict ValidationPipe would reject the delivery as
 * malformed before its signature had been checked. The shape is described here
 * so the contract is visible in the docs and in Postman.
 */
export class PaymobTransactionOrderDto {
  @ApiProperty({ description: 'Paymob order id (`io_…` or numeric)' })
  id!: string | number;

  @ApiProperty({
    description:
      'Our own Payment uuid, sent as the intention `special_reference`',
  })
  merchant_order_id!: string;
}

export class PaymobSourceDataDto {
  @ApiPropertyOptional({ description: 'Masked card number' })
  pan?: string;

  @ApiPropertyOptional({ example: 'MasterCard' })
  sub_type?: string;

  @ApiPropertyOptional({ example: 'card' })
  type?: string;
}

/** The `obj` of a Transaction Processed callback. */
export class PaymobTransactionObjectDto {
  @ApiProperty({ description: 'Provider transaction id — our idempotency anchor' })
  id!: string | number;

  @ApiProperty({
    description:
      'Charged amount in minor units. Arrives as a STRING on real deliveries',
    example: '25000',
  })
  amount_cents!: string | number;

  @ApiProperty({ example: 'EGP' })
  currency!: string;

  @ApiProperty({ example: '2026-11-01T11:33:44.592345' })
  created_at!: string;

  @ApiProperty({ description: 'Terminal success' })
  success!: boolean;

  @ApiProperty({ description: 'True while the payment is still in flight' })
  pending!: boolean;

  @ApiProperty()
  error_occured!: boolean;

  @ApiPropertyOptional()
  is_voided?: boolean;

  @ApiPropertyOptional()
  is_refunded?: boolean;

  @ApiPropertyOptional()
  is_3d_secure?: boolean;

  @ApiPropertyOptional()
  is_auth?: boolean;

  @ApiPropertyOptional()
  is_capture?: boolean;

  @ApiPropertyOptional()
  is_standalone_payment?: boolean;

  @ApiPropertyOptional()
  has_parent_transaction?: boolean;

  @ApiPropertyOptional()
  integration_id?: string | number;

  @ApiPropertyOptional()
  owner?: string | number;

  @ApiPropertyOptional({ type: PaymobTransactionOrderDto })
  order?: PaymobTransactionOrderDto;

  @ApiPropertyOptional({ type: PaymobSourceDataDto })
  source_data?: PaymobSourceDataDto;

  @ApiPropertyOptional()
  source?: string;
}

/** Request body Paymob POSTs to the notification URL. */
export class PaymobTransactionCallbackDto {
  @ApiProperty({ type: PaymobTransactionObjectDto })
  obj!: PaymobTransactionObjectDto;
}
