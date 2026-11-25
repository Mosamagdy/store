import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

/** Filters the public "discounted products" listing. */
export class ListDiscountProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Only products carrying this discount id' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Transform(({ value }) => (value === '' || value == null ? undefined : String(value)))
  discountId?: string;
}
