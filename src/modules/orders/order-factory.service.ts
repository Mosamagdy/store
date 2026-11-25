import { Injectable } from '@nestjs/common';
import { Prisma, OrderStatus, PaymentMethod } from '@prisma/client';
import { formatOrderNumber } from '../../common/utils/order-number.util.js';
import type { PricingResult } from '../pricing/pricing.types.js';
import type { ResolvedCustomer } from '../checkout/checkout-customer.service.js';

export interface CreateOrderInput {
  tx: Prisma.TransactionClient;
  pricing: PricingResult;
  customer: ResolvedCustomer;
  paymentMethod: PaymentMethod;
  notes?: string | null;
  idempotencyKey?: string | null;
  /** AWAITING_PAYMENT deadline for online orders (null for COD). */
  expiresAt?: Date | null;
}

/**
 * Builds the immutable Order + OrderItem snapshot from an already-computed
 * PricingResult. It NEVER recomputes money — every cent comes from `pricing`.
 * Runs inside the caller's transaction so stock, coupon and order commit together.
 */
@Injectable()
export class OrderFactoryService {
  async create(
    input: CreateOrderInput,
  ): Promise<{ id: string; orderNumber: string }> {
    const { tx, pricing, customer } = input;
    const orderNumber = await this.nextOrderNumber(tx);

    const items = await this.buildItems(tx, pricing);

    const order = await tx.order.create({
      data: {
        orderNumber,
        userId: customer.userId,
        isGuest: customer.isGuest,
        // Contact snapshot for every buyer (account email when signed in).
        guestEmail: customer.email,
        guestPhone: customer.guestPhone,

        status: OrderStatus.AWAITING_PAYMENT,
        paymentMethod: input.paymentMethod,

        subtotalCents: pricing.subtotalCents,
        discountTotalCents: pricing.discountTotalCents,
        shippingCents: pricing.shippingCents,
        totalCents: pricing.totalCents,
        currency: pricing.currency,

        couponId: pricing.coupon?.couponId ?? null,
        couponCode: pricing.coupon?.code ?? null,
        appliedOffers: this.toJson(pricing.appliedOffers),
        discountBreakdown: this.toJson(this.breakdown(pricing)),

        receiverName: customer.receiverName,
        receiverPhone: customer.receiverPhone,
        addressSnapshot:
          customer.addressSnapshot as unknown as Prisma.InputJsonValue,
        governorate: customer.governorate,
        notes: input.notes ?? null,

        idempotencyKey: input.idempotencyKey ?? null,
        expiresAt: input.expiresAt ?? null,

        items: { create: items },
        history: {
          create: {
            to: OrderStatus.AWAITING_PAYMENT,
            from: null,
            actorType: 'CUSTOMER',
            actorId: customer.userId,
            note: 'Order placed',
          },
        },
      },
      select: { id: true, orderNumber: true },
    });
    return order;
  }

  /**
   * Allocates the next display number (MAX+1, padded).
   *
   * Two orders placed at the same instant read the same MAX, so this is
   * optimistic, not serialized: the `orderNumber` unique index is the arbiter
   * and the caller (CheckoutService) retries the whole transaction on a
   * duplicate. That is deliberate. An earlier version took a transaction-scoped
   * advisory lock here, which turned every checkout into a critical section:
   * under 8 parallel orders the last one waited past Prisma's 5s interactive
   * transaction timeout and the request failed with a 500 instead of succeeding.
   *
   * MAX over the numeric suffix (not COUNT) is what makes the number monotonic
   * and safe if rows are ever removed: COUNT+1 would hand out a number that is
   * already taken as soon as one order disappears.
   */
  private async nextOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
    const rows = await tx.$queryRaw<{ next: number }[]>`
      SELECT COALESCE(
               MAX(CASE WHEN "orderNumber" ~ '^EX-[0-9]+$'
                        THEN substring("orderNumber" FROM 4)::int END),
               0
             ) + 1 AS next
      FROM "Order"
    `;
    return formatOrderNumber(rows[0].next);
  }

  private async buildItems(
    tx: Prisma.TransactionClient,
    pricing: PricingResult,
  ): Promise<Prisma.OrderItemUncheckedCreateWithoutOrderInput[]> {
    const rows: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] =
      pricing.lines.map((line) => ({
        productId: line.productId,
        nameEn: line.nameEn,
        nameAr: line.nameAr,
        sku: line.sku,
        unitPriceCents: line.baseUnitPriceCents,
        lineDiscountCents: line.productDiscountCents,
        finalUnitPriceCents: line.discountedUnitPriceCents,
        quantity: line.quantity,
        isGift: false,
        totalCents: line.discountedUnitPriceCents * line.quantity,
      }));

    if (pricing.gifts.length === 0) return rows;

    const giftIds = [...new Set(pricing.gifts.map((g) => g.productId))];
    const giftProducts = await tx.product.findMany({
      where: { id: { in: giftIds } },
      select: { id: true, sku: true },
    });
    const skuById = new Map(giftProducts.map((p) => [p.id, p.sku]));

    for (const gift of pricing.gifts) {
      rows.push({
        productId: gift.productId,
        nameEn: gift.nameEn,
        nameAr: gift.nameAr,
        sku: skuById.get(gift.productId) ?? 'GIFT',
        unitPriceCents: 0,
        lineDiscountCents: 0,
        finalUnitPriceCents: 0,
        quantity: gift.quantity,
        isGift: true,
        totalCents: 0,
      });
    }
    return rows;
  }

  private breakdown(pricing: PricingResult): Record<string, unknown> {
    return {
      productDiscountCents: pricing.productDiscountCents,
      offerDiscountCents: pricing.offerDiscountCents,
      couponDiscountCents: pricing.couponDiscountCents,
      lines: pricing.lines.map((l) => ({
        sku: l.sku,
        discountId: l.discountId,
        discountLabel: l.discountLabel,
        productDiscountCents: l.productDiscountCents,
      })),
    };
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    // `undefined` would drop the field; DbNull keeps a nullable Json column explicit.
    return (value ?? Prisma.DbNull) as Prisma.InputJsonValue;
  }
}
