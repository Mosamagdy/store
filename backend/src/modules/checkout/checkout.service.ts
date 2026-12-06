import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PaymentMethod } from '@prisma/client';
import { PrismaService, TX_TIMEOUTS } from '../../prisma/prisma.service.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import { PricingService } from '../pricing/pricing.service.js';
import type { PricingResult } from '../pricing/pricing.types.js';
import {
  StockReservationService,
  type StockLine,
} from '../inventory/stock-reservation.service.js';
import { CouponRedemptionService } from '../coupons/coupon-redemption.service.js';
import { computeIsFirstOrder } from '../coupons/first-order.util.js';
import { OfferUsageService } from '../offers/offer-usage.service.js';
import { CartService } from '../cart/cart.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { SettingKeys } from '../settings/settings.keys.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationEvents } from '../notifications/events.js';
import { AuditService } from '../audit/audit.service.js';
import { OrderFactoryService } from '../orders/order-factory.service.js';
import { toOrderView } from '../orders/mappers/order-view.mapper.js';
import { CheckoutLineResolverService } from './checkout-line-resolver.service.js';
import { CheckoutCustomerService } from './checkout-customer.service.js';
import { ClaimTokenService } from './claim-token.service.js';
import { DomainEventsService } from '../realtime/domain-events.service.js';
import { stockStatusFromAvailable } from '../realtime/stock-status.util.js';
import type { CheckoutPreviewDto } from './dto/checkout-preview.dto.js';
import type { PlaceOrderDto } from './dto/place-order.dto.js';
import {
  actorHashesEqual,
  computeIdempotencyActorHash,
} from './idempotency-actor.util.js';

/** Checkout reads the created order back through this narrow relation set. */
const ORDER_DETAIL_INCLUDE = {
  items: true,
  payments: {
    select: { id: true, provider: true, status: true, amountCents: true },
  },
} as const satisfies Prisma.OrderInclude;

type PlacedOrderRow = Prisma.OrderGetPayload<{
  include: typeof ORDER_DETAIL_INCLUDE;
}>;

export interface CheckoutPreviewResult {
  pricing: PricingResult;
  source: 'cart' | 'express';
  warnings: PricingResult['warnings'];
}

export interface PlacedOrderResult {
  order: Record<string, unknown>;
  /** Raw one-time token, only for guest orders. */
  claimToken?: string;
  /** Replay of a previous submission for the same Idempotency-Key. */
  replay: boolean;
}

/**
 * Orchestrates checkout. Preview computes server-side totals only (no writes);
 * place-order runs the single-transaction algorithm:
 *   pricing → create order snapshot → atomic stock reserve → coupon redeem →
 *   offer usage consume → clear cart → guest claim token → audit.
 * Any step failing rolls the whole thing back, so a rejected checkout can never
 * leave orphaned reservations, orders or redeemed coupons/offers.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly lines: CheckoutLineResolverService,
    private readonly customers: CheckoutCustomerService,
    private readonly claimTokens: ClaimTokenService,
    private readonly stock: StockReservationService,
    private readonly coupons: CouponRedemptionService,
    private readonly offerUsage: OfferUsageService,
    private readonly cart: CartService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly orderFactory: OrderFactoryService,
    private readonly events: DomainEventsService,
  ) {}

  async preview(
    dto: CheckoutPreviewDto,
    user?: AuthenticatedUser,
    cartToken?: string,
  ): Promise<CheckoutPreviewResult> {
    const resolved = await this.lines.resolve(
      dto.items,
      user,
      cartToken,
      dto.couponCode,
    );
    const customer = await this.customers.resolve(
      user,
      dto.shippingAddress,
      dto.customer,
      dto.addressId,
    );
    const isFirstOrder = await computeIsFirstOrder(this.prisma, {
      userId: customer.userId,
      guestEmail: customer.email,
      guestPhone: customer.guestPhone ?? customer.receiverPhone,
    });
    const pricing = await this.pricing.calculate(resolved.lines, {
      userId: customer.userId,
      guestEmail: customer.isGuest ? customer.email : null,
      guestPhone: customer.isGuest
        ? (customer.guestPhone ?? customer.receiverPhone)
        : null,
      isFirstOrder,
      couponCode: resolved.couponCode,
      governorateCode: customer.governorate,
    });
    return {
      pricing,
      source: dto.items?.length ? 'express' : 'cart',
      warnings: pricing.warnings,
    };
  }

  async place(
    dto: PlaceOrderDto,
    user?: AuthenticatedUser,
    cartToken?: string,
    headerIdempotencyKey?: string,
    lang: Lang = 'en',
  ): Promise<PlacedOrderResult> {
    const idempotencyKey = headerIdempotencyKey ?? dto.idempotencyKey ?? null;
    if (!idempotencyKey) {
      throw new AppException({
        code: ErrorCodes.BAD_REQUEST,
        message: 'Idempotency-Key is required',
        status: HttpStatus.BAD_REQUEST,
      });
    }

    const actorHash = computeIdempotencyActorHash(user?.id, cartToken);
    if (!actorHash) {
      throw new AppException({
        code: ErrorCodes.BAD_REQUEST,
        message: 'Caller identity required for checkout (sign in or send x-cart-token)',
        status: HttpStatus.BAD_REQUEST,
      });
    }

    const existing = await this.findByKey(idempotencyKey);
    if (existing) return this.replayResult(existing, user, cartToken, lang);

    const resolved = await this.lines.resolve(
      dto.items,
      user,
      cartToken,
      dto.couponCode,
    );
    const customer = await this.customers.resolve(
      user,
      dto.shippingAddress,
      dto.customer,
      dto.addressId,
    );
    const expiresAt =
      dto.paymentMethod === PaymentMethod.ONLINE
        ? await this.onlineExpiry()
        : null;

    // Order numbers are allocated optimistically (MAX+1 over the numeric suffix)
    // and the unique index arbitrates, so two simultaneous checkouts can compute
    // the same candidate. That collision is retried here — a bounded number of
    // times — instead of escaping as an INTERNAL error. Retrying re-runs the whole
    // transaction, which is safe because the insert happens before any stock,
    // coupon or cart write: a rejected attempt leaves nothing behind.
    let placed: { id: string; claimTokenRaw: string | null } | null = null;
    const allocationStartedAt = Date.now();
    for (let attempt = 1; placed === null; attempt += 1) {
      try {
        placed = await this.prisma.$transaction(
          async (tx) => {
            // 1) Server-authoritative money, recomputed inside the tx.
            const isFirstOrder = await computeIsFirstOrder(tx, {
              userId: customer.userId,
              guestEmail: customer.email,
              guestPhone: customer.guestPhone ?? customer.receiverPhone,
            });
            const pricing = await this.pricing.calculate(
              resolved.lines,
              {
                userId: customer.userId,
                guestEmail: customer.isGuest ? customer.email : null,
                guestPhone: customer.isGuest
                  ? (customer.guestPhone ?? customer.receiverPhone)
                  : null,
                isFirstOrder,
                couponCode: resolved.couponCode,
                governorateCode: customer.governorate,
                now: new Date(),
              },
              tx,
            );
            this.assertNotPurchasable(pricing);

            // 2) Immutable order + item snapshot.
            const order = await this.orderFactory.create({
              tx,
              pricing,
              customer,
              paymentMethod: dto.paymentMethod,
              notes: dto.notes ?? null,
              idempotencyKey,
              idempotencyActorHash: actorHash,
              expiresAt,
            });

            // 3) Lock coupon (if any) BEFORE stock so concurrent same-coupon
            //    checkouts share one lock order: Coupon → Product(s). Taking
            //    product locks first then Coupon caused PG 40P01 deadlocks
            //    under usageLimit races (R3-0003).
            if (pricing.coupon) {
              await this.coupons.lock(tx, pricing.coupon.couponId);
            }

            // 4) Atomic stock reservation (incl. gift units) — the only stock write.
            await this.stock.reserve(tx, this.reserveLines(pricing), {
              orderId: order.id,
              userId: customer.userId ?? undefined,
            });

            // 5) Coupon redemption, if one contributed to the price (locked limits).
            if (pricing.coupon) {
              await this.coupons.redeem(tx, {
                couponId: pricing.coupon.couponId,
                orderId: order.id,
                userId: customer.userId,
                guestEmail: customer.isGuest ? customer.email : null,
                guestPhone: customer.isGuest
                  ? (customer.guestPhone ?? customer.receiverPhone)
                  : null,
                amountCents: pricing.coupon.discountCents,
              });
            }

            // 6) Offer maxUses CAS consume for every applied offer.
            if (pricing.appliedOffers.length > 0) {
              await this.offerUsage.consume(tx, {
                orderId: order.id,
                offerIds: pricing.appliedOffers.map((o) => o.offerId),
              });
            }

            // 7) Empty the source cart inside the same tx.
            if (resolved.cartId)
              await this.cart.clearCheckedOutLines(tx, resolved.cartId);

            // 8) Guest claim token (order id exists by now; same tx keeps it linked).
            //    The raw value exists only here — it is returned once and never stored.
            let claimTokenRaw: string | null = null;
            if (customer.isGuest) {
              const claim = await this.claimTokens.issue(
                tx,
                order.id,
                customer.email,
              );
              claimTokenRaw = claim.token;
              await tx.order.update({
                where: { id: order.id },
                data: { claimTokenId: claim.tokenId },
              });
            }

            return { id: order.id, claimTokenRaw };
          },
          // Explicit budget: the 5 s default is written for a local database and
          // expires under concurrency against the hosted pooler (P2028).
          TX_TIMEOUTS,
        );
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError)) throw err;

        // A concurrent duplicate submission: the first order is the answer.
        if (err.code === 'P2002') {
          const raced = await this.findByKey(idempotencyKey);
          if (raced) return this.replayResult(raced, user, cartToken, lang);

          // Only a taken order number is worth another attempt. Every attempt
          // re-runs the whole transaction, so retries are bounded by time as
          // well as by count — otherwise a burst larger than the connection pool
          // could hold one request open for minutes. Anything else is a real
          // conflict, and neither may escape as an INTERNAL error.
          if (
            uniqueTarget(err).includes('orderNumber') &&
            attempt < ORDER_NUMBER_MAX_ATTEMPTS &&
            Date.now() - allocationStartedAt < ORDER_NUMBER_RETRY_BUDGET_MS
          ) {
            await sleep(backoffMs(attempt));
            continue;
          }
          if (uniqueTarget(err).includes('orderNumber')) {
            throw new AppException({
              code: ErrorCodes.SERVICE_BUSY,
              message: 'Order placement is busy, please retry',
              status: HttpStatus.SERVICE_UNAVAILABLE,
            });
          }
          throw new AppException({
            code: ErrorCodes.CONFLICT,
            message: 'Order could not be recorded, please retry',
            status: HttpStatus.CONFLICT,
          });
        }

        // P2028: the transaction ran out of its time budget and was rolled back.
        // Nothing was written, so asking the client to retry is both honest and
        // safe — and it beats an INTERNAL that blames the server for load.
        if (err.code === 'P2028') {
          throw new AppException({
            code: ErrorCodes.SERVICE_BUSY,
            message: 'Order placement is busy, please retry',
            status: HttpStatus.SERVICE_UNAVAILABLE,
          });
        }

        // PG 40P01 arrives as Prisma P2010 (raw query failed). Retry briefly
        // inside the same place-order loop; otherwise surface SERVICE_BUSY —
        // never INTERNAL (R3-0003).
        if (isPostgresDeadlock(err)) {
          if (
            attempt < ORDER_NUMBER_MAX_ATTEMPTS &&
            Date.now() - allocationStartedAt < ORDER_NUMBER_RETRY_BUDGET_MS
          ) {
            await sleep(backoffMs(attempt));
            continue;
          }
          throw new AppException({
            code: ErrorCodes.SERVICE_BUSY,
            message: 'Order placement is busy, please retry',
            status: HttpStatus.SERVICE_UNAVAILABLE,
          });
        }
        throw err;
      }
    }
    // The loop only finishes by assigning `placed`; this satisfies the compiler.
    if (placed === null) throw new Error('Order placement produced no result');

    const full = await this.prisma.order.findUnique({
      where: { id: placed.id },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!full) throw new NotFoundException('Order not found');

    await this.audit.log({
      entity: 'Order',
      entityId: full.id,
      action: 'CREATE',
      after: { orderNumber: full.orderNumber, totalCents: full.totalCents },
      userId: full.userId,
      actorType: 'CUSTOMER',
    });

    await this.notifications.emit(NotificationEvents.ORDER_PLACED, {
      orderId: full.id,
      orderNumber: full.orderNumber,
      userId: full.userId,
      email: full.guestEmail,
      phone: full.receiverPhone,
      totalCents: full.totalCents,
    });

    // After-commit realtime: never publish inside the transaction.
    void this.events.publish('order.created', {
      orderId: full.id,
      orderNumber: full.orderNumber,
      totalCents: full.totalCents,
    });
    const itemIds = [...new Set(full.items.map((i) => i.productId).filter(Boolean))] as string[];
    if (itemIds.length) {
      const products = await this.prisma.product.findMany({
        where: { id: { in: itemIds }, deletedAt: null },
        select: { id: true, availableStock: true, lowStockThreshold: true },
      });
      for (const p of products) {
        const { stockStatus, stockLeft } = stockStatusFromAvailable(
          p.availableStock,
          p.lowStockThreshold,
        );
        void this.events.publish('stock.changed', {
          productId: p.id,
          stockStatus,
          stockLeft,
        });
      }
    }

    const result: PlacedOrderResult = {
      order: toOrderView(full, lang),
      replay: false,
    };
    // The raw claim token only exists on the response of the placing request.
    if (placed.claimTokenRaw) result.claimToken = placed.claimTokenRaw;
    // ONLINE orders are not paid yet — and deliberately are not sent to the
    // gateway from here. Starting an intention is its own call
    // (`POST /payments/paymob/create`), so a gateway outage can never arrive
    // wrapped in a placed-order response, and a customer who changes their mind
    // about the payment method leaves no open attempt behind.
    return result;
  }

  private async findByKey(
    idempotencyKey: string | null,
  ): Promise<PlacedOrderRow | null> {
    if (!idempotencyKey) return null;
    return this.prisma.order.findUnique({
      where: { idempotencyKey },
      include: ORDER_DETAIL_INCLUDE,
    });
  }

  private replayResult(
    order: PlacedOrderRow,
    user?: AuthenticatedUser,
    cartToken?: string,
    lang: Lang = 'en',
  ): PlacedOrderResult {
    // An idempotency key is bound to the buyer who used it first: never leak
    // another customer's order by replaying a guessed/reused key. Guests are
    // matched by cart-token hash stored on the order (not by null userId).
    if (!this.callerMatchesOrder(order, user, cartToken)) {
      throw new AppException({
        code: ErrorCodes.IDEMPOTENCY_CONFLICT,
        message: 'Idempotency-Key already used',
        status: HttpStatus.CONFLICT,
      });
    }
    return { order: toOrderView(order, lang), replay: true };
  }

  private callerMatchesOrder(
    order: PlacedOrderRow,
    user?: AuthenticatedUser,
    cartToken?: string,
  ): boolean {
    const callerHash = computeIdempotencyActorHash(user?.id, cartToken);
    if (order.idempotencyActorHash) {
      return actorHashesEqual(order.idempotencyActorHash, callerHash);
    }
    // Pre-migration rows: authenticated buyers only; guest keys never replay.
    if (order.userId) return order.userId === user?.id;
    return false;
  }

  /** Purchasable lines + gift lines, merged per product, gifts reserved too. */
  private reserveLines(pricing: PricingResult): StockLine[] {
    const qty = new Map<string, { quantity: number; name: string }>();
    for (const line of pricing.lines) {
      qty.set(line.productId, {
        quantity: line.quantity,
        name: `${line.nameEn} (${line.sku})`,
      });
    }
    for (const gift of pricing.gifts) {
      const prev = qty.get(gift.productId);
      qty.set(gift.productId, {
        quantity: (prev?.quantity ?? 0) + gift.quantity,
        name: prev?.name ?? `${gift.nameEn} (gift)`,
      });
    }
    return [...qty].map(([productId, v]) => ({ productId, ...v }));
  }

  private assertNotPurchasable(pricing: PricingResult): void {
    const dead = pricing.lines.find((l) => !l.isLive);
    if (dead) {
      throw new AppException({
        code: ErrorCodes.CART_ITEM_UNAVAILABLE,
        message: `"${dead.nameEn}" is no longer available`,
        status: HttpStatus.CONFLICT,
      });
    }
  }

  private async onlineExpiry(): Promise<Date> {
    const minutes = await this.settings.number(
      SettingKeys.DEFAULT_ORDER_EXPIRY_MINUTES,
    );
    const windowMs = Math.max(1, minutes) * 60_000;
    return new Date(Date.now() + windowMs);
  }
}

/** Bounded attempts for optimistic order-number allocation (see OrderFactoryService). */
const ORDER_NUMBER_MAX_ATTEMPTS = 8;

/** Wall-clock ceiling for those attempts: one checkout must not become a queue. */
const ORDER_NUMBER_RETRY_BUDGET_MS = 10_000;

/** P2002 target, whichever shape Prisma reports it in (column list or constraint name). */
function uniqueTarget(err: Prisma.PrismaClientKnownRequestError): string {
  const target = (err.meta as { target?: string[] | string } | undefined)
    ?.target;
  return Array.isArray(target) ? target.join(',') : String(target ?? '');
}

/** PG deadlock (40P01) often arrives as Prisma P2010 on `$queryRaw`. */
function isPostgresDeadlock(err: Prisma.PrismaClientKnownRequestError): boolean {
  const meta = err.meta as { code?: string; message?: string } | undefined;
  if (meta?.code === '40P01') return true;
  if (err.code === 'P2034') return true; // write conflict / serialization
  return /deadlock detected/i.test(err.message);
}

/**
 * Jittered backoff between allocation attempts. A collision means another
 * checkout is finishing the same race, so the wait has to be on the scale of a
 * transaction (hundreds of milliseconds against a hosted database) — a
 * millisecond of delay would just re-enter the same race.
 */
function backoffMs(attempt: number): number {
  return attempt * 150 + Math.floor(Math.random() * 350);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
