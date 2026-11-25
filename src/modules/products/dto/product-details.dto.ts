import { Type } from 'class-transformer';
import {
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class IngredientDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class UsageStepDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(2000)
  body!: string;
}

export class FaqDto {
  @ApiPropertyOptional()
  @IsString()
  @MaxLength(300)
  q!: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(2000)
  a!: string;
}

/** Structured detail blocks stored as JSON on Product. */
export class ProductDetailsDto {
  @ApiPropertyOptional({ type: [IngredientDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngredientDto)
  ingredients?: IngredientDto[];

  @ApiPropertyOptional({ type: [UsageStepDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UsageStepDto)
  usageSteps?: UsageStepDto[];

  @ApiPropertyOptional({ type: [FaqDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FaqDto)
  faqs?: FaqDto[];

  @ApiPropertyOptional({ description: 'Free-form key/value specifications' })
  @IsOptional()
  @IsObject()
  specs?: Record<string, string>;
}
