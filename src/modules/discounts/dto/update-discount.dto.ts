import { PartialType } from '@nestjs/swagger';
import { CreateDiscountDto } from './create-discount.dto.js';

/** PATCH-style update: every field of create is optional. */
export class UpdateDiscountDto extends PartialType(CreateDiscountDto) {}
