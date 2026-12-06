import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { HttpStatus } from '@nestjs/common';
import { isOrderNumber } from '../../common/utils/order-number.util.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import { CartService } from '../cart/cart.service.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { ListOrdersQueryDto } from './dto/list-orders-query.dto.js';
import type { AdminListOrdersQueryDto } from './dto/admin-list-orders-query.dto.js';
import type { UpdateOrderAddressDto } from './dto/update-order-address.dto.js';
import type { UpdateOrderShippingDto } from './dto/update-order-shipping.dto.js';
import type { UpdateOrderStatusDto } from './dto/update-order-status.dto.js';
import { OrderStatusService } from './order-status.service.js';
import { ShippingService } from '../shipping/shipping.service.js';
import { toTrackedOrder } from './order-tracking.mapper.js';
import { toOrderView } from './mappers/order-view.mapper.js';
import {
  buildPaginated,
  type Paginated,
} from '../../common/dto/paginated-response.dto.js';

const ORDER_DETAIL_INCLUDE = {
  items: true,
  payments: {
    select: { id: true, provider: true, status: true, amountCents: true },
  },
} as const satisfies Prisma.OrderInclude;

const ORDER_TRACK_INCLUDE = {
  items: true,
  history: { orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.OrderInclude;

/** Statuses whose snapshot may still be corrected by the buyer or an admin. */
const ADDRESS_EDITABLE: OrderStatus[] = [
  OrderStatus.AWAITING_PAYMENT,
  OrderStatus.PREPARING,
];

type OrderRow = Prisma.OrderGetPayload<{
  include: typeof ORDER_DETAIL_INCLUDE;
}>;

/**
 * Order queries and buyer/admin self-service actions. Status changes are never
 * performed here — they are delegated to OrderStatusService, the single
 * transition entry point.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly status: OrderStatusService,
    private readonly cart: CartService,
    private readonly shipping: ShippingService,
  ) {}

  // ─────────────────────────── customer ───────────────────────────

  async listMine(
    query: ListOrdersQueryDto,
    user: AuthenticatedUser,
    lang: Lang,
  ): Promise<Paginated<Record<string, unknown>>> {
    const where: Prisma.OrderWhereInput = { userId: user.id };
    if (query.status) where.status = query.status;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: ORDER_DETAIL_INCLUDE,
        orderBy: { createdAt: query.order ?? 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return buildPaginated(
      rows.map((r) => toOrderView(r, lang)),
      total,
      query.page,
      query.limit,
    );
  }

  async getMine(
    orderId: string,
    user: AuthenticatedUser,
    lang: Lang,
  ): Promise<Record<string, unknown>> {
    const order = await this.findOwned(orderId, user.id);
    return toOrderView(order, lang);
  }
  async trackMine(orderId: string, user: AuthenticatedUser, lang: Lang) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_TRACK_INCLUDE,
    });
    // QA-0065: wrong owner looks like missing — no existence oracle.
    if (!order || order.userId !== user.id) {
      throw new NotFoundException('Order not found');
    }
    return toTrackedOrder(order, lang);
  }

  /** Public tracking: the pair (order number, email) is the capability. */
  async trackByNumber(orderNumberOrId: string, email: string, lang: Lang) {
    const byNumber = isOrderNumber(orderNumberOrId);
    const order = await this.prisma.order.findFirst({
      where: byNumber
        ? {
            orderNumber: orderNumberOrId.toUpperCase(),
            guestEmail: email.trim().toLowerCase(),
          }
        : { id: orderNumberOrId, guestEmail: email.trim().toLowerCase() },
      include: ORDER_TRACK_INCLUDE,
    });
    if (!order)
      throw new NotFoundException(
        'Order not found for the given number and email',
      );
    return toTrackedOrder(order, lang);
  }

  /** Re-add every purchased (non-gift) line of a past order to the cart. */
  async reorder(
    orderId: string,
    user: AuthenticatedUser,
  ): Promise<{ added: string[]; skipped: string[] }> {
    const order = await this.findOwned(orderId, user.id);
    const added: string[] = [];
    const skipped: string[] = [];
    for (const item of order.items) {
      if (item.isGift || !item.productId) continue;
      try {
        await this.cart.addItem(
          { productId: item.productId, quantity: item.quantity },
          user,
        );
        added.push(item.sku);
      } catch {
        skipped.push(item.sku); // out of stock / delisted / over limit — cart rules decide
      }
    }
    if (added.length === 0 && skipped.length > 0) {
      throw new AppException({
        code: ErrorCodes.CART_ITEM_UNAVAILABLE,
        message: 'None of the items from this order are available right now',
        status: HttpStatus.CONFLICT,
      });
    }
    return { added, skipped };
  }

  /** Buyer may correct the delivery snapshot only while the parcel exists. */
  async updateMyAddress(
    orderId: string,
    dto: UpdateOrderAddressDto,
    user: AuthenticatedUser,
    lang: Lang,
  ): Promise<Record<string, unknown>> {
    const order = await this.findOwned(orderId, user.id);
    if (!ADDRESS_EDITABLE.includes(order.status)) {
      throw new AppException({
        code: ErrorCodes.CONFLICT,
        message:
          'The order is already on its way; contact support to change the address',
        status: HttpStatus.CONFLICT,
      });
    }
    return this.patchAddress(order.id, dto, lang);
  }

  async paymentStatus(orderId: string, user: AuthenticatedUser) {
    const order = await this.findOwned(orderId, user.id);
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      expiresAt: order.expiresAt,
      cancellable: order.status === OrderStatus.AWAITING_PAYMENT,
    };
  }

  /** Buyer-initiated cancellation, only while the order is unpaid/unprepared. */
  async cancelMine(orderId: string, user: AuthenticatedUser, lang: Lang) {
    const order = await this.findOwned(orderId, user.id);
    if (order.status !== OrderStatus.AWAITING_PAYMENT) {
      throw new AppException({
        code: ErrorCodes.INVALID_STATUS_TRANSITION,
        message: 'This order can no longer be cancelled; contact support',
        status: HttpStatus.CONFLICT,
      });
    }
    const updated = await this.status.transition(
      orderId,
      OrderStatus.CANCELLED,
      { type: 'CUSTOMER', id: user.id },
      { note: 'Cancelled by customer' },
    );
    return toOrderView(updated as unknown as OrderRow, lang);
  }

  // ─────────────────────────── admin ───────────────────────────
  async listForAdmin(
    query: AdminListOrdersQueryDto,
    lang: Lang,
  ): Promise<Paginated<Record<string, unknown>>> {
    const where = this.adminWhere(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: ORDER_DETAIL_INCLUDE,
        orderBy: { createdAt: query.order ?? 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return buildPaginated(
      rows.map((r) => toOrderView(r, lang)),
      total,
      query.page,
      query.limit,
    );
  }

  async getForAdmin(
    orderId: string,
    lang: Lang,
  ): Promise<Record<string, unknown>> {
    const order = await this.prisma.order.findUnique({
      // Accept both the row id and the printed EX-xxxxx number on admin screens.
      where: isOrderNumber(orderId)
        ? { orderNumber: orderId.toUpperCase() }
        : { id: orderId },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order) throw new NotFoundException('Order not found');
    return toOrderView(order, lang);
  }

  /** The ONLY way an admin changes status: straight into the state machine. */
  async updateStatus(
    orderId: string,
    dto: UpdateOrderStatusDto,
    adminId: string,
    lang: Lang,
    actorRole?: Role,
  ) {
    if (actorRole === Role.STAFF && dto.to === OrderStatus.REFUNDED) {
      throw new ForbiddenException('Staff cannot refund orders');
    }
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (dto.expectedFrom && dto.expectedFrom !== order.status) {
      throw new AppException({
        code: ErrorCodes.CONFLICT,
        message: 'Order status changed since it was loaded; refresh and retry',
        status: HttpStatus.CONFLICT,
      });
    }
    if (
      dto.to === OrderStatus.SHIPPING &&
      !order.shippingCarrier &&
      !dto.carrier
    ) {
      throw new BadRequestException(
        'A carrier is required before an order can ship',
      );
    }

    const patched =
      dto.carrier || dto.trackingNumber
        ? await this.prisma.order.update({
            where: { id: orderId },
            data: {
              shippingCarrier: dto.carrier ?? order.shippingCarrier,
              shippingTrackingNumber:
                dto.trackingNumber ?? order.shippingTrackingNumber,
            },
          })
        : order;

    const updated = await this.status.transition(
      patched.id,
      dto.to,
      { type: 'ADMIN', id: adminId },
      { note: dto.note, cancelReason: dto.cancelReason },
    );
    return toOrderView(updated as unknown as OrderRow, lang);
  }

  async updateShipping(
    orderId: string,
    dto: UpdateOrderShippingDto,
    lang: Lang,
  ) {
    await this.requireExists(orderId);
    const order = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        shippingCarrier: dto.carrier,
        shippingTrackingNumber: dto.trackingNumber ?? null,
      },
      include: ORDER_DETAIL_INCLUDE,
    });
    return toOrderView(order, lang);
  }

  async updateAddressByAdmin(
    orderId: string,
    dto: UpdateOrderAddressDto,
    lang: Lang,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!ADDRESS_EDITABLE.includes(order.status)) {
      throw new AppException({
        code: ErrorCodes.CONFLICT,
        message: 'Address can only be changed before the order ships',
        status: HttpStatus.CONFLICT,
      });
    }
    return this.patchAddress(orderId, dto, lang);
  }

  // ─────────────────────────── internals ───────────────────────────

  private async findOwned(orderId: string, userId: string): Promise<OrderRow> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_DETAIL_INCLUDE,
    });
    // QA-0065: uniform 404 for missing and foreign-owned orders.
    if (!order || order.userId !== userId) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  private async requireExists(orderId: string): Promise<void> {
    const exists = await this.prisma.order.count({ where: { id: orderId } });
    if (exists === 0) throw new NotFoundException('Order not found');
  }

  private async patchAddress(
    orderId: string,
    dto: UpdateOrderAddressDto,
    lang: Lang,
  ) {
    if (dto.governorateCode) {
      // A correction must stay inside the map the couriers serve. Checkout
      // resolves the zone through pricing; this route re-applies the very same
      // gate, because it rewrites the denormalised `governorate` the admin
      // filters and the shipping label are built from.
      await this.shipping.assertUsable(dto.governorateCode);
    }
    const current = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { addressSnapshot: true },
    });
    const snapshot = (current.addressSnapshot ?? {}) as Record<string, unknown>;
    const next: Record<string, unknown> = {
      ...snapshot,
      city: dto.city ?? snapshot.city,
      street: dto.street ?? snapshot.street,
      building: dto.building ?? snapshot.building,
      landmark: dto.landmark ?? snapshot.landmark,
    };
    if (dto.governorateCode) next.governorate = dto.governorateCode;
    const order = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        addressSnapshot: next as Prisma.InputJsonValue,
        ...(dto.governorateCode ? { governorate: dto.governorateCode } : {}),
        ...(dto.receiverName ? { receiverName: dto.receiverName } : {}),
        ...(dto.receiverPhone ? { receiverPhone: dto.receiverPhone } : {}),
      },
      include: ORDER_DETAIL_INCLUDE,
    });
    return toOrderView(order, lang);
  }

  private adminWhere(query: AdminListOrdersQueryDto): Prisma.OrderWhereInput {
    const where: Prisma.OrderWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    else if (query.unpaid) where.paymentStatus = { not: PaymentStatus.PAID };
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;
    if (query.paymentExpiringSoon) {
      const deadline = new Date(Date.now() + 24 * 60 * 60 * 1000);
      where.status = OrderStatus.AWAITING_PAYMENT;
      where.paymentStatus = { not: PaymentStatus.PAID };
      where.expiresAt = { lte: deadline, gt: new Date() };
    }
    if (query.governorate) where.governorate = query.governorate;
    if (query.guest !== undefined) where.isGuest = query.guest;
    if (query.from || query.to) {
      where.createdAt = {};
      if (query.from) where.createdAt.gte = query.from;
      if (query.to) where.createdAt.lte = query.to;
    }
    if (query.q) {
      const needle = query.q.trim();
      if (!needle) return where;
      where.OR = [
        { orderNumber: { contains: needle, mode: 'insensitive' } },
        { receiverName: { contains: needle, mode: 'insensitive' } },
        { receiverPhone: { contains: needle } },
        { guestEmail: { contains: needle, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  async bulkUpdateStatus(
    ids: string[],
    to: string,
    actor: AuthenticatedUser,
    lang: Lang,
    note?: string,
  ): Promise<{ updated: number; failed: number }> {
    let updated = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await this.updateStatus(
          id,
          { to: to as OrderStatus, note },
          actor.id,
          lang,
          actor.role,
        );
        updated += 1;
      } catch {
        failed += 1;
      }
    }
    return { updated, failed };
  }

  async streamAdminCsv(query: AdminListOrdersQueryDto, res: import('express').Response): Promise<void> {
    const where = this.adminWhere(query);
    const rows = await this.prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
      select: {
        orderNumber: true,
        status: true,
        paymentStatus: true,
        totalCents: true,
        currency: true,
        receiverName: true,
        receiverPhone: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    res.write('\uFEFForderNumber,status,paymentStatus,total,currency,receiver,phone,placedAt,expiresAt\n');
    for (const row of rows) {
      const line = [
        row.orderNumber,
        row.status,
        row.paymentStatus,
        (row.totalCents / 100).toFixed(2),
        row.currency,
        row.receiverName ?? '',
        row.receiverPhone ?? '',
        row.createdAt.toISOString(),
        row.expiresAt?.toISOString() ?? '',
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',');
      res.write(`${line}\n`);
    }
    res.end();
  }
}
