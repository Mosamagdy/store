import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StockChangeType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import {
  NotificationEvents,
} from '../notifications/events.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ReasonCodes } from './constants/reason-codes.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { StockReservationService } from './stock-reservation.service.js';
import { computeStockState, type StockState } from './stock-state.util.js';
import { productIdsWithState } from './stock-state.query.js';
import {
  lastMovementsByProduct,
  type StockLastMovement,
} from './last-movement.query.js';
import type { ListInventoryQueryDto } from './dto/list-inventory-query.dto.js';
import type { AdjustStockDto } from './dto/adjust-stock.dto.js';
import type { ListMovementsQueryDto } from './dto/list-movements-query.dto.js';
import {
  buildPaginated,
  type Paginated,
} from '../../common/dto/paginated-response.dto.js';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { DomainEventsService } from '../realtime/domain-events.service.js';
import { stockStatusFromAvailable } from '../realtime/stock-status.util.js';

/**
 * The newest ledger row for a SKU. There is no lot/batch table in this schema, so
 * the ledger is the only honest source for the "آخر حركة وتدقيق" column — the UI
 * must not present a derived lot code or an expiry date as fact.
 */
export type InventoryLastMovement = StockLastMovement;

export interface InventoryRow {
  id: string;
  sku: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  status: string;
  totalStock: number;
  availableStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  /** Integer piastres — the admin UI divides by 100. */
  basePriceCents: number;
  category: { slug: string; nameAr: string };
  stockState: StockState;
  lastMovement: InventoryLastMovement | null;
}

/** One row of the cross-catalogue stock ledger. */
export interface RecentMovementRow {
  id: string;
  at: string;
  type: StockChangeType;
  reasonCode: string;
  quantityDelta: number;
  stockAfter: number;
  product: { id: string; sku: string; nameAr: string };
}

/** Columns the admin list and the adjust response share. */
const INVENTORY_SELECT = {
  id: true,
  sku: true,
  slug: true,
  nameEn: true,
  nameAr: true,
  status: true,
  totalStock: true,
  availableStock: true,
  reservedStock: true,
  lowStockThreshold: true,
  basePriceCents: true,
  category: { select: { slug: true, nameAr: true } },
} satisfies Prisma.ProductSelect;

type InventorySource = Prisma.ProductGetPayload<{ select: typeof INVENTORY_SELECT }>;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly notifications: NotificationsService,
    private readonly stock: StockReservationService,
    private readonly events: DomainEventsService,
  ) {}

  async list(query: ListInventoryQueryDto): Promise<Paginated<InventoryRow>> {
    const where: Prisma.ProductWhereInput = { deletedAt: null };
    if (query.status) where.status = query.status;
    if (query.category) where.category = { slug: query.category };
    if (query.q) {
      where.OR = [
        { sku: { contains: query.q, mode: 'insensitive' } },
        { nameEn: { contains: query.q, mode: 'insensitive' } },
        { nameAr: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    if (query.state) {
      // Resolved in SQL, not after pagination, so `meta.total` counts the rows the
      // caller asked for and a page never silently drops matching products.
      where.id = { in: await productIdsWithState(this.prisma, query.state) };
    }

    // Ascending is only the useful default for "lowest stock first"; every other
    // view reads newest/heaviest-first.
    const direction =
      query.order ?? (query.state === 'LOW' ? 'asc' : 'desc');

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: { [query.sortBy ?? 'availableStock']: direction },
        skip: query.skip,
        take: query.limit,
        select: INVENTORY_SELECT,
      }),
      this.prisma.product.count({ where }),
    ]);

    // Resolved for the page as a whole: doing it per row would be one query per
    // product, and skipping it is what forced the UI to invent a movement text.
    const movements = await lastMovementsByProduct(
      this.prisma,
      rows.map((r) => r.id),
    );

    return buildPaginated(
      rows.map((r) => this.rowFrom(r, undefined, movements.get(r.id) ?? null)),
      total,
      query.page,
      query.limit,
    );
  }

  async summary(): Promise<{
    totalSkus: number;
    outOfStock: number;
    lowStock: number;
    reservedUnits: number;
    totalUnits: number;
    availableUnits: number;
    /** Integer piastres: SUM(totalStock × basePriceCents) over the LIVE catalogue. */
    stockValueCents: number;
  }> {
    // Counted in SQL: pulling every LIVE row into JS to filter it twice was the
    // slowest query behind the dashboard and grew with the catalogue.
    const [totalSkus, reserved, totals, out, low] = await this.prisma.$transaction([
      this.prisma.product.count({ where: { status: 'LIVE', deletedAt: null } }),
      this.prisma.product.aggregate({
        where: { status: 'LIVE', deletedAt: null },
        _sum: { reservedStock: true },
      }),
      this.prisma.$queryRaw<
        { units: number; available: number; valueCents: bigint }[]
      >`
        SELECT COALESCE(SUM("totalStock"), 0)::int      AS units,
               COALESCE(SUM("availableStock"), 0)::int  AS available,
               COALESCE(SUM("totalStock"::bigint * "basePriceCents"::bigint), 0)::bigint AS "valueCents"
        FROM "Product"
        WHERE "status" = 'LIVE' AND "deletedAt" IS NULL
      `,
      this.prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM "Product"
        WHERE "status" = 'LIVE' AND "deletedAt" IS NULL AND "availableStock" <= 0
      `,
      this.prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM "Product"
        WHERE "status" = 'LIVE' AND "deletedAt" IS NULL
          AND "availableStock" > 0
          AND "availableStock" <= "lowStockThreshold"
      `,
    ]);
    return {
      totalSkus,
      outOfStock: out[0]?.count ?? 0,
      lowStock: low[0]?.count ?? 0,
      reservedUnits: reserved._sum.reservedStock ?? 0,
      totalUnits: totals[0]?.units ?? 0,
      availableUnits: totals[0]?.available ?? 0,
      // BigInt only ever leaves this layer as a plain number: piastres cannot
      // exceed 2^53 in this catalogue, and the UI divides by 100.
      stockValueCents: Number(totals[0]?.valueCents ?? 0),
    };
  }

  /**
   * Admin stock adjustment. One of the only two allowed stock mutators. Applies a
   * signed delta to total + available atomically and writes a ledger row. dryRun
   * computes the resulting state without persisting.
   */
  async adjust(dto: AdjustStockDto, userId: string): Promise<InventoryRow> {
    if (dto.dryRun) {
      const product = await this.prisma.product.findFirst({
        where: { id: dto.productId, deletedAt: null },
        select: INVENTORY_SELECT,
      });
      if (!product) throw new NotFoundException('Product not found');
      const nextAvailable = product.availableStock + dto.delta;
      if (nextAvailable < 0) {
        throw new AppException({
          code: ErrorCodes.STOCK_ADJUSTMENT_NEGATIVE,
          message: `Adjustment would make stock negative (available ${product.availableStock}, delta ${dto.delta})`,
        });
      }
      return this.rowFrom(product, nextAvailable);
    }

    const reasonCode =
      dto.delta >= 0 ? ReasonCodes.ADMIN_ADJUST_IN : ReasonCodes.ADMIN_ADJUST_OUT;

    const row = await this.prisma.$transaction(async (tx) => {
      try {
        await this.stock.adjust(tx, dto.productId, dto.delta, {
          userId,
          reasonCode,
        });
      } catch (err) {
        const p = await tx.product.findFirst({
          where: { id: dto.productId, deletedAt: null },
          select: { id: true },
        });
        if (!p) throw new NotFoundException('Product not found');
        throw new AppException({
          code: ErrorCodes.STOCK_ADJUSTMENT_NEGATIVE,
          message: 'Adjustment rejected: would drive stock below zero',
          details: err instanceof Error ? err.message : undefined,
        });
      }
      return tx.product.findFirstOrThrow({
        where: { id: dto.productId, deletedAt: null },
        select: INVENTORY_SELECT,
      });
    });
    // The row just written to the ledger is, by definition, the newest movement.
    const result = this.rowFrom(row, row.availableStock, {
      at: new Date().toISOString(),
      reasonCode,
      quantityDelta: dto.delta,
      stockAfter: row.availableStock,
    });

    // A downward movement that lands the SKU at or below its own threshold is
    // exactly the alert the admin inbox is for. Dry runs never notify.
    if (
      dto.delta < 0 &&
      result.stockState !== 'SAFE' &&
      result.stockState !== 'DRAFT'
    ) {
      await this.notifications.emit(NotificationEvents.LOW_STOCK, {
        productId: result.id,
        sku: result.sku,
        productName: result.nameEn,
        availableStock: result.availableStock,
        lowStockThreshold: result.lowStockThreshold,
      });
      void this.events.publish('stock.low', {
        productId: result.id,
        sku: result.sku,
        availableStock: result.availableStock,
      });
    }

    const { stockStatus, stockLeft } = stockStatusFromAvailable(
      result.availableStock,
      result.lowStockThreshold,
    );
    void this.events.publish('stock.changed', {
      productId: result.id,
      stockStatus,
      stockLeft,
    });

    return result;
  }

  async movements(
    productId: string,
    query: ListMovementsQueryDto,
  ): Promise<Paginated<unknown>> {
    const exists = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('Product not found');
    const where = { productId };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return buildPaginated(items, total, query.page, query.limit);
  }

  /**
   * Recent ledger entries across the whole catalogue — the tamper-evident trail
   * behind the inventory page. `product` comes through one nested `select`, so a
   * page of ledger rows is still a single query.
   */
  async recentMovements(
    query: PaginationQueryDto,
  ): Promise<Paginated<RecentMovementRow>> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
        select: {
          id: true,
          createdAt: true,
          type: true,
          reasonCode: true,
          quantityDelta: true,
          stockAfter: true,
          product: { select: { id: true, sku: true, nameAr: true } },
        },
      }),
      this.prisma.stockMovement.count(),
    ]);

    return buildPaginated(
      rows.map((r) => ({
        id: r.id,
        at: r.createdAt.toISOString(),
        type: r.type,
        reasonCode: r.reasonCode,
        quantityDelta: r.quantityDelta,
        stockAfter: r.stockAfter,
        product: r.product,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  private rowFrom(
    p: InventorySource,
    availableOverride?: number,
    lastMovement: InventoryLastMovement | null = null,
  ): InventoryRow {
    const available = availableOverride ?? p.availableStock;
    return {
      id: p.id,
      sku: p.sku,
      slug: p.slug,
      nameEn: p.nameEn,
      nameAr: p.nameAr,
      status: p.status,
      totalStock: p.totalStock,
      availableStock: available,
      reservedStock: p.reservedStock,
      lowStockThreshold: p.lowStockThreshold,
      basePriceCents: p.basePriceCents,
      category: { slug: p.category.slug, nameAr: p.category.nameAr },
      stockState: computeStockState(p.status, available, p.lowStockThreshold),
      lastMovement,
    };
  }
}
