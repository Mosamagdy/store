import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

const STATES = ['all', 'unread'] as const;

export class ListAdminNotificationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: STATES,
    default: 'all',
    description: '"unread" keeps only rows whose readAt is null',
  })
  @IsOptional()
  @IsIn(STATES)
  state?: (typeof STATES)[number];
}
