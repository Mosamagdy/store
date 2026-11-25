import { OrderStatus, PaymentStatus } from '@prisma/client';
import type { PaymentMethod } from '@prisma/client';
import { localized, type Lang } from '../../common/utils/i18n.util.js';

export interface TrackedOrderItem {
  sku: string;
  name: string;
  quantity: number;
  isGift: boolean;
  totalCents: number;
}

export interface TrackedOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  cancelled: boolean;
  refunded: boolean;
  paymentPending: boolean;
  currentStage: TrackingStageKey;
  stages: TrackingStage[];
  receiver: { name: string; phone: string | null };
  carrier: string | null;
  trackingNumber: string | null;
  items: TrackedOrderItem[];
  totals: { subtotalCents: number; discountTotalCents: number; shippingCents: number; totalCents: number; currency: string };
  placedAt: Date;
  timeline: { status: OrderStatus; at: Date }[];
}

type TrackingStageKey = 'placed' | 'shipped' | 'delivered';

interface TrackingStage {
  key: TrackingStageKey;
  label: string;
  done: boolean;
  at: Date | null;
}

const STAGE_LABELS: Record<TrackingStageKey, { en: string; ar: string }> = {
  placed: { en: 'Order placed', ar: 'تم الطلب' },
  shipped: { en: 'Shipped', ar: 'تم الشحن' },
  delivered: { en: 'Delivered', ar: 'تم التسليم' },
};

/** Rank of each status along the happy path; -1 for terminal-but-unfinished. */
function stageRank(status: OrderStatus): number {
  switch (status) {
    case OrderStatus.AWAITING_PAYMENT:
    case OrderStatus.PREPARING:
      return 0;
    case OrderStatus.SHIPPING:
      return 1;
    case OrderStatus.DELIVERED:
    case OrderStatus.REFUNDED:
      return 2;
    case OrderStatus.CANCELLED:
      return -1;
    default:
      return 0;
  }
}

/**
 * Maps a full order (with items + history) into the stable 3-stage tracking
 * shape the customer UI consumes. Pure: no DB, no side effects.
 */
export function toTrackedOrder(
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    receiverName: string;
    receiverPhone: string | null;
    shippingCarrier: string | null;
    shippingTrackingNumber: string | null;
    shippedAt: Date | null;
    deliveredAt: Date | null;
    createdAt: Date;
    subtotalCents: number;
    discountTotalCents: number;
    shippingCents: number;
    totalCents: number;
    currency: string;
    items: { sku: string; nameEn: string; nameAr: string; quantity: number; isGift: boolean; totalCents: number }[];
    history: { to: OrderStatus; createdAt: Date }[];
  },
  lang: Lang = 'en',
): TrackedOrder {
  const rank = stageRank(order.status);
  const reached = (index: number): boolean => rank >= index && rank >= 0;

  const stages: TrackingStage[] = (Object.keys(STAGE_LABELS) as TrackingStageKey[]).map((key, index) => {
    const done = reached(index);
    return { key, label: STAGE_LABELS[key][lang], done, at: stageDate(order, key, done) };
  });

  const timeline = [...order.history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((h) => ({ status: h.to, at: h.createdAt }));

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    cancelled: order.status === OrderStatus.CANCELLED,
    refunded: order.status === OrderStatus.REFUNDED,
    paymentPending: order.paymentStatus === PaymentStatus.PENDING && order.status === OrderStatus.AWAITING_PAYMENT,
    currentStage: currentStageKey(order.status, rank),
    stages,
    receiver: { name: order.receiverName, phone: order.receiverPhone },
    carrier: order.shippingCarrier,
    trackingNumber: order.shippingTrackingNumber,
    items: order.items.map((i) => ({
      sku: i.sku,
      name: localized(i, lang),
      quantity: i.quantity,
      isGift: i.isGift,
      totalCents: i.totalCents,
    })),
    totals: {
      subtotalCents: order.subtotalCents,
      discountTotalCents: order.discountTotalCents,
      shippingCents: order.shippingCents,
      totalCents: order.totalCents,
      currency: order.currency,
    },
    placedAt: order.createdAt,
    timeline,
  };
}

function stageDate(
  order: { shippedAt: Date | null; deliveredAt: Date | null; createdAt: Date },
  key: TrackingStageKey,
  done: boolean,
): Date | null {
  if (!done) return null;
  if (key === 'delivered') return order.deliveredAt;
  if (key === 'shipped') return order.shippedAt;
  return order.createdAt;
}

function currentStageKey(status: OrderStatus, rank: number): TrackingStageKey {
  if (status === OrderStatus.CANCELLED) return 'placed';
  if (rank >= 2) return 'delivered';
  if (rank === 1) return 'shipped';
  return 'placed';
}
