import { Injectable } from '@nestjs/common';
import { DiscountType, Prisma } from '@prisma/client';
import { DiscountResolverService } from '../discounts/discount-resolver.service.js';
import { applyPercentCents } from '../../common/utils/money.util.js';

export interface ProductPriceView {
  /** Catalog base price (integer piastres). */
  basePriceCents: number;
  /** Price after the best live product discount (== base when no discount). */
  effectivePriceCents: number;
  onSale: boolean;
  discount: { id: string; name: string; type: DiscountType; value: number } | null;
}

/**
 * Attaches current discount info to a PAGE of products with a single query
 * (via DiscountResolverService). Shared by the public list + detail so the
 * catalogue never runs an N+1 discount lookup. This is display-only; the
 * authoritative price always comes from PricingService at cart/checkout.
 */
@Injectable()
export class ProductPricingResolver {
  constructor(private readonly discounts: DiscountResolverService) {}

  async attach(
    products: { id: string; basePriceCents: number }[],
    now: Date = new Date(),
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, ProductPriceView>> {
    const priceByProduct = new Map(products.map((p) => [p.id, p.basePriceCents]));
    const best = await this.discounts.bestForProducts(priceByProduct, now, tx);

    const out = new Map<string, ProductPriceView>();
    for (const p of products) {
      const d = best.get(p.id);
      let effective = p.basePriceCents;
      if (d) {
        const reduction =
          d.type === DiscountType.PERCENT
            ? applyPercentCents(p.basePriceCents, d.value)
            : Math.min(d.value, p.basePriceCents);
        effective = Math.max(0, p.basePriceCents - reduction);
      }
      out.set(p.id, {
        basePriceCents: p.basePriceCents,
        effectivePriceCents: effective,
        onSale: !!d && effective < p.basePriceCents,
        discount: d ? { id: d.discountId, name: d.name, type: d.type, value: d.value } : null,
      });
    }
    return out;
  }
}
