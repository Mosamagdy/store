import { IsArray, IsUUID, ArrayMaxSize } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ReorderImagesDto {
  @ApiProperty({ type: [String], description: 'All image ids in the desired display order' })
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayMaxSize(20)
  imageIds!: string[];
}
