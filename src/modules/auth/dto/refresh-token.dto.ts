import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @ApiPropertyOptional({
    description: 'Opaque refresh token (optional when sent via httpOnly cookie)',
  })
  @IsOptional()
  @IsString()
  @MinLength(16)
  refreshToken?: string;
}
