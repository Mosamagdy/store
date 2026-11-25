import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Public tracking needs both factors so order numbers are not enumerable. */
export class TrackOrderDto {
  @ApiProperty({ example: 'EX-00042' })
  @IsString()
  @Matches(/^EX-\d{5,}$/i, { message: 'Invalid order number format' })
  @Length(8, 20)
  orderNumber!: string;

  @ApiProperty({ example: 'mostafa@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;
}
