import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

const BOOL_STRINGS = ['true', 'false'] as const;
const toBoolean = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value === 'true' : value;

/** Admin order-table filters (all orders across customers). */
export class AdminListOrdersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ description: 'Governorate code' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  governorate?: string;

  @ApiPropertyOptional({ description: 'Only orders still awaiting payment collection', enum: BOOL_STRINGS })
  @IsOptional()
  @Transform(toBoolean)
  @IsIn([true, false])
  unpaid?: boolean;

  @ApiPropertyOptional({
    description: 'Unpaid online orders whose payment deadline is within the next 24 hours',
    enum: BOOL_STRINGS,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsIn([true, false])
  paymentExpiringSoon?: boolean;

  @ApiPropertyOptional({ description: 'true → guest orders only, false → account orders only', enum: BOOL_STRINGS })
  @IsOptional()
  @Transform(toBoolean)
  @IsIn([true, false])
  guest?: boolean;

  @ApiPropertyOptional({ description: 'ISO timestamp lower bound' })
  @IsOptional()
  @IsDateString()
  from?: Date;

  @ApiPropertyOptional({ description: 'ISO timestamp upper bound' })
  @IsOptional()
  @IsDateString()
  to?: Date;

  @ApiPropertyOptional({ description: 'Order number / receiver / phone / email fragment' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}
