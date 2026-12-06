import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { UserStatus } from '@prisma/client';

const STATUSES = Object.values(UserStatus) as [UserStatus, ...UserStatus[]];

export class UpdateCustomerStatusDto {
  @ApiProperty({ enum: STATUSES })
  @IsIn(STATUSES)
  status!: UserStatus;
}