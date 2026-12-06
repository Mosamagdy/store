import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PrismaClient,
  type Order,
  type Product,
} from '@prisma/client';

let sequence = 0;

export interface OrderItemSpec {
  product: Product;
  quantity?: number;
  /** Gift lines carry zero money but still consume stock in the real app. */
  isGift?: boolean;
}

export interface CreateOrderOptions {
  userId?: string;
  items: OrderItemSpec[];
  status?: OrderStatus;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  /** Total taken off the subtotal; the snapshot is stored, never recomputed. */
  discountCents?: number;
  shippingCents?: number;
  governorate?: string;
  expiresAt?: Date | null;
  idempotencyKey?: string;
  isGuest?: boolean;
  guestEmail?: string | null;
}

/**
 * Order fixtures are inserted directly because the point of most tests is the
 * state an order is *in*, not how it got there. Money fields are derived here
 * from the item specs using the same arithmetic as `PricingService`, so a
 * fixture can never contain a total that contradicts its own lines.
 *
 * Anything that must respect transitions or stock invariants (checkout, status
 * changes) has to go through the HTTP API instead of this factory.
 */
export async function createOrder(client: PrismaClient, options: CreateOrderOptions): Promise<Order> {
  const {
    userId,
    items,
    status = OrderStatus.AWAITING_PAYMENT,
    paymentMethod = PaymentMethod.COD,
    paymentStatus = PaymentStatus.PENDING,
    discountCents = 0,
    shippingCents = 1_000,
    governorate = 'cairo',
    expiresAt = null,
    idempotencyKey,
    isGuest = false,
    guestEmail = null,
  } = options;

  sequence += 1;
  const lines = items.map((item) => {
    const quantity = item.quantity ?? 1;
    const unit = item.product.basePriceCents;
    return {
      productId: item.product.id,
      nameAr: item.product.nameAr,
      nameEn: item.product.nameEn,
      sku: item.product.sku,
      unitPriceCents: unit,
      lineDiscountCents: 0,
      finalUnitPriceCents: item.isGift ? 0 : unit,
      quantity,
      isGift: item.isGift ?? false,
      totalCents: item.isGift ? 0 : unit * quantity,
    };
  });

  const subtotalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
  const totalCents = Math.max(subtotalCents - discountCents, 0) + shippingCents;

  return client.order.create({
    data: {
      orderNumber: `EX-${String(10_000 + sequence).padStart(5, '0')}`,
      userId,
      isGuest,
      guestEmail,
      status,
      paymentMethod,
      paymentStatus,
      subtotalCents,
      discountTotalCents: discountCents,
      shippingCents,
      totalCents,
      currency: 'EGP',
      receiverName: 'Fixture Receiver',
      receiverPhone: '+201000000000',
      governorate,
      addressSnapshot: { governorate, street: 'Fixture Street', building: '1' },
      expiresAt,
      idempotencyKey,
      items: { create: lines },
    },
  });
}
