import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

/**
 * Read filter for the append-only `AuditLog` table.
 *
 * `entity` is deliberately a free string rather than an enum: the writer accepts
 * any entity name (`Product`, `Order`, `Category`, `Offer`, `Payment`, …) and a
 * new caller must not turn a valid lookup into a 400 because the enum was never
 * extended. Prisma parameterises the value, so this is not an injection surface.
 */
export class ListAuditLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Entity type, e.g. Product', example: 'Product' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  entity?: string;

  @ApiPropertyOptional({ description: 'Restrict to one entity id' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entityId?: string;
}
