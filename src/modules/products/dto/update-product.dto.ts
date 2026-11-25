import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateProductDto } from './create-product.dto.js';

/** sku is immutable (referenced by orders/ledger); updates go through this type. */
export class UpdateProductDto extends PartialType(OmitType(CreateProductDto, ['sku'] as const)) {}
