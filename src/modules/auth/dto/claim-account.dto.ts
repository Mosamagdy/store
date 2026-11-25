import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

/** Guest who placed an order claims it by creating an account with the emailed token. */
export class ClaimAccountDto {
  @ApiProperty({ description: 'One-time claim token emailed to the guest after checkout' })
  @IsString()
  @MinLength(16)
  claimToken: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;
}
