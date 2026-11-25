import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';

/**
 * Inclusive window bounds for the financial aggregates. Both are optional:
 * no `from` means "since the first order the store has", no `to` means "up to
 * now". The reports page used to ask for the 100 newest rows and cut the
 * period in the browser, which made every figure on it a sample.
 */
export class FinancialsQueryDto {
  @ApiPropertyOptional({ description: 'ISO timestamp lower bound (inclusive)' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO timestamp upper bound (inclusive)' })
  @IsOptional()
  @IsDateString()
  to?: string;
}
