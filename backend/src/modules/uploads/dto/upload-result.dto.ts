import { ApiProperty } from '@nestjs/swagger';

export class UploadResultDto {
  @ApiProperty({ example: '/uploads/products/2026-04-9f2b...c3.webp' })
  url!: string;

  @ApiProperty({ description: 'Storage key (needed to delete the object)' })
  key!: string;

  @ApiProperty({ description: 'Stored size in bytes', example: 182_331 })
  bytes!: number;
}
