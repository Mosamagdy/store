import { IsArray, IsIn, IsUUID, ArrayMaxSize, ArrayMinSize } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

const ACTIONS = ['live', 'draft', 'archive', 'feature_on', 'feature_off'] as const;
export type BulkAction = (typeof ACTIONS)[number];

export class BulkProductsActionDto {
  @ApiProperty({ type: [String], description: 'Product ids (max 200 per call)' })
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  ids!: string[];

  @ApiProperty({ enum: ACTIONS })
  @IsIn(ACTIONS)
  action!: BulkAction;
}
