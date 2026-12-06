import { IsBoolean, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class SetProductPromoDto {
  @ApiPropertyOptional({ description: 'Flag as promo (home carousel candidates)' })
  @IsOptional()
  @IsBoolean()
  isPromo?: boolean;

  @ApiPropertyOptional({ description: 'Flag as featured' })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}
