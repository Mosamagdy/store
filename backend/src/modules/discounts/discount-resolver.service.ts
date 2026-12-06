import { Injectable } from '@nestjs/common';
import { DiscountType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface BestDiscount {
  discountId: string;
  name: string;
  type: DiscountType;
  /** PERCENT: 0-100; FIXED: piastres off the unit price. */
  value: number;
}

/**
 * Resolves the single best *currently live* discount campaign per product.
 * "Best" = the larger resulting reduction for that product's base price.
 * Designed to answer for a whole page of products in ONE query (no N+1).
 */
@Injectable()
export class DiscountResolverService {
  constructor(private readonly prisma: PrismaService) {}

  async bestForProducts(
    priceByProduct: Map<string, number>,
    now: Date = new Date(),
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, BestDiscount>> {
    const productIds = [...priceByProduct.keys()];
    if (productIds.length === 0) return new Map();

    const client = tx ?? this.prisma;
    const rows = await client.discountProduct.findMany({
      where: {
        productId: { in: productIds },
        discount: {
          isActive: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
      },
      select: {
        productId: true,
        discount: { select: { id: true, name: true, type: true, value: true } },
      },
    });

    const best = new Map<string, BestDiscount>();
    const reduction = (d: BestDiscount, base: number): number =>
      d.type === DiscountType.PERCENT
        ? Math.round((base * d.value) / 100)
        : Math.min(d.value, base);

    for (const row of rows) {
      const base = priceByProduct.get(row.productId) ?? 0;
      if (base <= 0) continue;
      const candidate: BestDiscount = {
        discountId: row.discount.id,
        name: row.discount.name,
        type: row.discount.type,
        value: row.discount.value,
      };
      const existing = best.get(row.productId);
      if (!existing || reduction(candidate, base) > reduction(existing, base)) {
        best.set(row.productId, candidate);
      }
    }
    return best;
  }
}
