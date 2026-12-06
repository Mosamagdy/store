import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateCouponDto } from './create-coupon.dto.js';

/** Code is immutable after creation (redemptions/quote references depend on it). */
export class UpdateCouponDto extends PartialType(OmitType(CreateCouponDto, ['code'] as const)) {}
