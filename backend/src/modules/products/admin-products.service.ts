import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, ProductStatus, StockChangeType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import { slugify } from '../../common/utils/slug.util.js';
import { computeStockState } from '../inventory/stock-state.util.js';
import type { StockState } from '../inventory/stock-state.util.js';
import {
  lastMovementsByProduct,
  type StockLastMovement,
} from '../inventory/last-movement.query.js';
import { productIdsBelowOwnThreshold } from '../inventory/stock-state.query.js';
import {
  buildPaginated,
  type Paginated,
} from '../../common/dto/paginated-response.dto.js';
import { PRODUCT_PUBLIC_INCLUDE } from './mappers/product-public.mapper.js';
import { ProductImagesService } from './product-images.service.js';
import { DomainEventsService } from '../realtime/domain-events.service.js';
import { StockReservationService } from '../inventory/stock-reservation.service.js';
import { ReasonCodes } from '../inventory/constants/reason-codes.js';
import { whereActiveProduct } from './product-active.where.js';
import { toProductUpdatedPayload } from './product-updated.payload.js';
import type { CreateProductDto } from './dto/create-product.dto.js';
import type { UpdateProductDto } from './dto/update-product.dto.js';
import type { AdminListProductsQueryDto } from './dto/admin-list-products-query.dto.js';
import type { BulkAction } from './dto/bulk-products-action.dto.js';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';

const OPEN_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.AWAITING_PAYMENT,
  OrderStatus.PREPARING,
  OrderStatus.SHIPPING,
];

/** Columns the admin catalogue table renders. Everything else is detail-view data. */
const ADMIN_LIST_SELECT = {
  id: true,
  sku: true,
  slug: true,
  nameEn: true,
  nameAr: true,
  status: true,
  brand: true,
  currency: true,
  basePriceCents: true,
  compareAtPriceCents: true,
  totalStock: true,
  availableStock: true,
  reservedStock: true,
  lowStockThreshold: true,
  isFeatured: true,
  isPromo: true,
  perOrderLimit: true,
  soldCount: true,
  publishedAt: true,
  scheduledAt: true,
  createdAt: true,
  updatedAt: true,
  categoryId: true,
  category: { select: { slug: true, nameAr: true, nameEn: true } },
  images: {
    orderBy: { sortOrder: 'asc' },
    select: { id: true, url: true, alt: true, sortOrder: true, isPrimary: true },
  },
} satisfies Prisma.ProductSelect;

type AdminListSource = Prisma.ProductGetPayload<{ select: typeof ADMIN_LIST_SELECT }>;

/** One row of the admin catalogue table: the selected columns plus derived state. */
export type AdminListRow = AdminListSource & {
  stockState: StockState;
  lastMovement: StockLastMovement | null;
};

/** Catalogue-wide counts, aggregated in SQL over every row (not one page). */
export interface AdminProductStats {
  totalCount: number;
  liveCount: number;
  draftCount: number;
  scheduledCount: number;
  archivedCount: number;
  /** LIVE SKUs at or below their own `lowStockThreshold`, empties included. */
  alertCount: number;
  /** Integer piastres: SUM(availableStock x basePriceCents) over LIVE products. */
  marketValueCents: number;
}

@Injectable()
export class AdminProductsService {
  private readonly logger = new Logger(AdminProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly images: ProductImagesService,
    private readonly events: DomainEventsService,
    private readonly stock: StockReservationService,
  ) {}

  /**
   * Table view for the admin catalogue.
   *
   * Uses a `select`, not the public `include`: a page of the table does not need
   * `descriptionAr/En`, `ingredients`, `usageSteps`, `faqs` or `specs`, and those
   * JSON columns were the bulk of the payload. The form fetches the full record
   * by id when an admin opens it for editing.
   *
   * `lastMovement` is resolved for the whole page in one query. The old code
   * included `stockMoves: { select: { id: true }, take: 1 }`, which returned an
   * id and a date that nothing could render — which is exactly why the UI
   * fabricated "سجل معتمد".
   */
  async list(query: AdminListProductsQueryDto): Promise<Paginated<AdminListRow>> {
    const where = await this.buildWhere(query);
    const orderBy = query.sortBy
      ? [{ [query.sortBy]: query.order ?? 'desc' }]
      : [{ createdAt: 'desc' as const }];
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        select: ADMIN_LIST_SELECT,
        orderBy,
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    const movements = await lastMovementsByProduct(
      this.prisma,
      rows.map((r) => r.id),
    );

    return buildPaginated(
      rows.map((r) => ({
        ...r,
        stockState: computeStockState(
          r.status,
          r.availableStock,
          r.lowStockThreshold,
        ),
        lastMovement: movements.get(r.id) ?? null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  /**
   * Catalogue-wide KPIs for the products page header. Aggregated in SQL over the
   * whole table: the cards used to count whatever rows the browser had loaded, so
   * "إجمالي المستحضرات" reported the page size instead of the catalogue.
   */
  async stats(): Promise<AdminProductStats> {
    const [byStatus, alerts, value] = await this.prisma.$transaction([
      this.prisma.product.groupBy({
        by: ['status'],
        where: whereActiveProduct(),
        _count: { _all: true },
      }),
      // At or below each SKU's own threshold, empty shelves included — the same
      // rule the low-stock notification driver uses, never a constant ceiling.
      this.prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM "Product"
        WHERE "status" = 'LIVE'
          AND "deletedAt" IS NULL
          AND "availableStock" <= "lowStockThreshold"
      `,
      this.prisma.$queryRaw<{ cents: bigint }[]>`
        SELECT COALESCE(SUM("availableStock"::bigint * "basePriceCents"::bigint), 0)::bigint AS cents
        FROM "Product"
        WHERE "status" = 'LIVE' AND "deletedAt" IS NULL
      `,
    ]);

    const countOf = (status: ProductStatus): number =>
      byStatus.find((g) => g.status === status)?._count._all ?? 0;

    // groupBy above still counts soft-deleted rows; recount active only.
    const activeTotal = await this.prisma.product.count({
      where: whereActiveProduct(),
    });

    return {
      totalCount: activeTotal,
      liveCount: countOf(ProductStatus.LIVE),
      draftCount: countOf(ProductStatus.DRAFT),
      scheduledCount: countOf(ProductStatus.SCHEDULED),
      archivedCount: countOf(ProductStatus.ARCHIVED),
      alertCount: alerts[0]?.count ?? 0,
      // Piastres leave this layer as a plain number: BigInt must not reach JSON.
      marketValueCents: Number(value[0]?.cents ?? 0n),
    };
  }

  async getOne(id: string) {
    const product = await this.prisma.product.findFirst({
      where: whereActiveProduct({ id }),
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    if (!product) throw new NotFoundException('Product not found');
    return this.toAdmin(product);
  }

  async create(dto: CreateProductDto, adminId: string) {
    await this.assertCategoryExists(dto.categoryId);
    // SKU is a buyer-facing identity, not an auto-uniqued field like slug: a
    // clash must be an explicit 409 instead of surfacing the unique index as a
    // 500. The pre-check gives the readable message; the catch below covers the
    // window between check and insert (two admins submitting the same SKU).
    const sku = dto.sku.toUpperCase();
    const taken = await this.prisma.product.findUnique({
      where: { sku },
      select: { id: true },
    });
    if (taken)
      throw new ConflictException(`A product with SKU ${sku} already exists`);
    const slug = await this.ensureUniqueSlug(dto.slug ?? slugify(dto.nameEn));
    const initialAvailable = Math.max(0, dto.availableStock ?? 0);
    let created;
    try {
      created = await this.prisma.product.create({
        data: {
          sku,
          slug,
          nameEn: dto.nameEn,
          nameAr: dto.nameAr,
          descriptionEn: dto.descriptionEn ?? null,
          descriptionAr: dto.descriptionAr ?? null,
          categoryId: dto.categoryId,
          brand: dto.brand ?? null,
          basePriceCents: dto.basePriceCents,
          compareAtPriceCents: dto.compareAtPriceCents ?? null,
          currency: dto.currency ?? 'EGP',
          status: dto.status ?? ProductStatus.DRAFT,
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
          publishedAt: dto.status === ProductStatus.LIVE ? new Date() : null,
          totalStock: initialAvailable,
          availableStock: initialAvailable,
          reservedStock: 0,
          perOrderLimit: dto.perOrderLimit ?? null,
          weightGrams: dto.weightGrams ?? null,
          ageRange: dto.ageRange ?? null,
          lowStockThreshold: dto.lowStockThreshold ?? 5,
          isFeatured: dto.isFeatured ?? false,
          isPromo: dto.isPromo ?? false,
          ingredients: this.jsonOrNull(dto.details?.ingredients),
          usageSteps: this.jsonOrNull(dto.details?.usageSteps),
          faqs: this.jsonOrNull(dto.details?.faqs),
          specs: this.jsonOrNull(dto.details?.specs),
          images: dto.images?.length
            ? {
                create: dto.images.map((img, i) => ({
                  url: img.url,
                  alt: img.alt ?? null,
                  sortOrder: i,
                  isPrimary: img.isPrimary ?? i === 0,
                })),
              }
            : undefined,
        },
        include: PRODUCT_PUBLIC_INCLUDE,
      });

      if (initialAvailable > 0) {
        await this.prisma.stockMovement.create({
          data: {
            productId: created.id,
            type: StockChangeType.ADJUST,
            quantityDelta: initialAvailable,
            reasonCode: 'IMPORT_INITIAL',
            refType: 'Admin',
            refId: adminId,
            userId: adminId,
            stockAfter: initialAvailable,
          },
        });
      }
    } catch (err) {
      if (isUniqueViolation(err, ['sku'])) {
        throw new ConflictException(`A product with SKU ${sku} already exists`);
      }
      throw err;
    }
    await this.audit.log({
      entity: 'Product',
      entityId: created.id,
      action: 'CREATE',
      after: dto,
      userId: adminId,
    });
    await this.emitProductUpdated(created);
    return this.toAdmin(created);
  }

  async update(id: string, dto: UpdateProductDto, adminId: string) {
    const before = await this.getOne(id);
    if (dto.categoryId) await this.assertCategoryExists(dto.categoryId);
    const slug = dto.slug
      ? await this.ensureUniqueSlug(dto.slug, id)
      : undefined;

    // Stock is never written as an absolute availableStock here — if the form
    // still sends it, we lock the row and translate to a delta via StockReservationService.
    const targetAvailable =
      dto.availableStock !== undefined
        ? Math.max(0, dto.availableStock)
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (targetAvailable !== undefined) {
        const locked = await tx.$queryRaw<{ availableStock: number }[]>`
          SELECT "availableStock" FROM "Product"
          WHERE "id" = ${id}::uuid AND "deletedAt" IS NULL
          FOR UPDATE
        `;
        if (locked.length === 0) throw new NotFoundException('Product not found');
        const delta = targetAvailable - locked[0]!.availableStock;
        if (delta !== 0) {
          await this.stock.adjust(tx, id, delta, {
            userId: adminId,
            reasonCode:
              delta > 0
                ? ReasonCodes.ADMIN_ADJUST_IN
                : ReasonCodes.ADMIN_ADJUST_OUT,
          });
        }
      }

      const product = await tx.product.update({
        where: { id },
        data: {
          slug,
          nameEn: dto.nameEn,
          nameAr: dto.nameAr,
          descriptionEn: dto.descriptionEn,
          descriptionAr: dto.descriptionAr,
          categoryId: dto.categoryId,
          brand: dto.brand,
          basePriceCents: dto.basePriceCents,
          compareAtPriceCents: dto.compareAtPriceCents,
          currency: dto.currency,
          status: dto.status,
          scheduledAt:
            dto.status === ProductStatus.ARCHIVED
              ? null
              : dto.scheduledAt
                ? new Date(dto.scheduledAt)
                : undefined,
          publishedAt:
            dto.status === ProductStatus.ARCHIVED
              ? null
              : dto.status === ProductStatus.LIVE
                ? new Date()
                : undefined,
          perOrderLimit: dto.perOrderLimit,
          weightGrams: dto.weightGrams,
          ageRange: dto.ageRange,
          lowStockThreshold: dto.lowStockThreshold,
          isFeatured: dto.isFeatured,
          isPromo: dto.isPromo,
          ingredients:
            dto.details?.ingredients !== undefined
              ? this.jsonOrNull(dto.details.ingredients)
              : undefined,
          usageSteps:
            dto.details?.usageSteps !== undefined
              ? this.jsonOrNull(dto.details.usageSteps)
              : undefined,
          faqs:
            dto.details?.faqs !== undefined
              ? this.jsonOrNull(dto.details.faqs)
              : undefined,
          specs:
            dto.details?.specs !== undefined
              ? this.jsonOrNull(dto.details.specs)
              : undefined,
        },
        select: { id: true },
      });

      if (dto.images?.length) {
        await tx.productImage.deleteMany({ where: { productId: id } });
        await tx.productImage.createMany({
          data: dto.images.map((img, i) => ({
            productId: id,
            url: img.url,
            alt: img.alt ?? null,
            sortOrder: i,
            isPrimary: img.isPrimary ?? i === 0,
          })),
        });
      }
      return tx.product.findUniqueOrThrow({
        where: { id: product.id },
        include: PRODUCT_PUBLIC_INCLUDE,
      });
    });

    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: 'UPDATE',
      before,
      after: dto,
      userId: adminId,
    });
    await this.emitProductUpdated(updated);
    return this.toAdmin(updated);
  }

  /** Publishing sets publishedAt; guarded through the same field the reads use. */
  async setStatus(
    id: string,
    status: ProductStatus,
    adminId: string,
    scheduledAt?: string,
  ) {
    await this.getOne(id);
    const product = await this.prisma.product.update({
      where: { id },
      data: {
        status,
        publishedAt:
          status === ProductStatus.LIVE
            ? new Date()
            : status === ProductStatus.ARCHIVED
              ? null
              : undefined,
        scheduledAt:
          status === ProductStatus.ARCHIVED
            ? null
            : scheduledAt
              ? new Date(scheduledAt)
              : undefined,
      },
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: `STATUS:${status}`,
      userId: adminId,
    });
    await this.emitProductUpdated(product);
    return this.toAdmin(product);
  }

  /**
   * Soft-delete by default (SKU/slug stay reserved). Pass `purge: true` to hard
   * delete a DRAFT that has never been ordered or stock-moved.
   */
  async delete(id: string, adminId: string, opts: { purge?: boolean } = {}) {
    if (opts.purge) {
      return this.purgeHard(id, adminId);
    }

    const before = await this.getOne(id);

    if ((before.reservedStock ?? 0) > 0) {
      throw new AppException({
        code: ErrorCodes.PRODUCT_HAS_RESERVED_STOCK,
        message:
          'Product has reserved stock; archive instead or wait for open carts/orders to clear',
        status: HttpStatus.CONFLICT,
        details: { reservedStock: before.reservedStock },
      });
    }

    const openOrder = await this.prisma.orderItem.findFirst({
      where: {
        productId: id,
        order: { status: { in: OPEN_ORDER_STATUSES } },
      },
      select: { id: true, orderId: true },
    });
    if (openOrder) {
      throw new AppException({
        code: ErrorCodes.PRODUCT_HAS_OPEN_ORDERS,
        message:
          'Product appears on open orders (awaiting payment / preparing / shipping); archive instead',
        status: HttpStatus.CONFLICT,
        details: { orderId: openOrder.orderId },
      });
    }

    const imageUrls = (before.images ?? []).map((img) => img.url);

    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.deleteMany({ where: { productId: id } });
      await tx.wishlistItem.deleteMany({ where: { productId: id } });
      await tx.discountProduct.deleteMany({ where: { productId: id } });
      // Soft-hide reviews so soft-deleted SKUs never surface in public/admin lists.
      await tx.review.updateMany({
        where: { productId: id },
        data: { isPublished: false },
      });
      await tx.productImage.deleteMany({ where: { productId: id } });
      // OfferRule uses requiredProductId (not productId) — the pre-fix bug.
      await tx.offerRule.deleteMany({
        where: {
          OR: [{ requiredProductId: id }, { giftProductId: id }],
        },
      });
      await tx.product.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          status: ProductStatus.ARCHIVED,
          publishedAt: null,
          scheduledAt: null,
        },
      });
    });

    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: 'SOFT_DELETE',
      before,
      userId: adminId,
    });

    await this.events.publish('product.removed', {
      id,
      productId: id,
      slug: before.slug,
    });

    // Best-effort local upload GC after commit; never fail the delete (QA-0064).
    void this.cleanupImageUrls(imageUrls);

    return {
      success: true,
      softDeleted: true,
      message: 'Product archived and removed from catalogue',
    };
  }

  /** Hard delete — DRAFT only, no order lines, no stock movements. */
  private async purgeHard(id: string, adminId: string) {
    const before = await this.getOne(id);
    if (before.status !== ProductStatus.DRAFT) {
      throw new AppException({
        code: ErrorCodes.PRODUCT_PURGE_NOT_ALLOWED,
        message: 'Hard delete is only allowed for DRAFT products',
        status: HttpStatus.CONFLICT,
      });
    }
    const [orderCount, moveCount] = await Promise.all([
      this.prisma.orderItem.count({ where: { productId: id } }),
      this.prisma.stockMovement.count({ where: { productId: id } }),
    ]);
    if (orderCount > 0 || moveCount > 0) {
      throw new AppException({
        code: ErrorCodes.PRODUCT_PURGE_NOT_ALLOWED,
        message:
          'Hard delete refused: product has order history or stock movements',
        status: HttpStatus.CONFLICT,
        details: { orderCount, moveCount },
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.deleteMany({ where: { productId: id } });
      await tx.wishlistItem.deleteMany({ where: { productId: id } });
      await tx.review.deleteMany({ where: { productId: id } });
      await tx.productImage.deleteMany({ where: { productId: id } });
      await tx.discountProduct.deleteMany({ where: { productId: id } });
      await tx.offerRule.deleteMany({
        where: {
          OR: [{ requiredProductId: id }, { giftProductId: id }],
        },
      });
      await tx.product.delete({ where: { id } });
    });

    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: 'PURGE',
      before,
      userId: adminId,
    });
    await this.events.publish('product.removed', { id, slug: before.slug });

    return { success: true, purged: true, message: 'Product permanently deleted' };
  }

  /** Quickly set or replace the primary image for a product */
  async setQuickPrimaryImage(id: string, imageUrl: string, adminId: string) {
    await this.getOne(id);
    await this.prisma.$transaction(async (tx) => {
      // Set all existing images of this product to not primary
      await tx.productImage.updateMany({
        where: { productId: id },
        data: { isPrimary: false },
      });
      // Add the new image as primary with sortOrder 0
      await tx.productImage.create({
        data: {
          productId: id,
          url: imageUrl,
          alt: 'Product Image',
          isPrimary: true,
          sortOrder: 0,
        },
      });
    });

    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: 'IMAGE_UPDATE',
      after: { imageUrl },
      userId: adminId,
    });

    const product = await this.getOne(id);
    await this.emitProductUpdated(product);
    return product;
  }

  async setPromo(
    id: string,
    flags: { isPromo?: boolean; isFeatured?: boolean },
    adminId: string,
  ) {
    await this.getOne(id);
    const product = await this.prisma.product.update({
      where: { id },
      data: flags,
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    await this.audit.log({
      entity: 'Product',
      entityId: id,
      action: 'PROMO',
      after: flags,
      userId: adminId,
    });
    await this.emitProductUpdated(product);
    return this.toAdmin(product);
  }

  /** Clone a product as a new DRAFT (stock NOT copied — inventory owns stock). */
  async duplicate(id: string, adminId: string) {
    const src = await this.prisma.product.findUnique({
      where: { id },
      include: {
        images: {
          select: { url: true, alt: true, sortOrder: true, isPrimary: true },
        },
      },
    });
    if (!src) throw new NotFoundException('Product not found');
    const baseSku = `${src.sku}-COPY`;
    const sku = await this.ensureUniqueSku(baseSku);
    const slug = await this.ensureUniqueSlug(`${src.slug}-copy`);
    const copy = await this.prisma.product.create({
      data: {
        sku,
        slug,
        nameEn: `${src.nameEn} (copy)`,
        nameAr: src.nameAr,
        descriptionEn: src.descriptionEn,
        descriptionAr: src.descriptionAr,
        categoryId: src.categoryId,
        brand: src.brand,
        basePriceCents: src.basePriceCents,
        compareAtPriceCents: src.compareAtPriceCents,
        currency: src.currency,
        status: ProductStatus.DRAFT,
        perOrderLimit: src.perOrderLimit,
        weightGrams: src.weightGrams,
        ageRange: src.ageRange,
        lowStockThreshold: src.lowStockThreshold,
        ingredients: src.ingredients ?? Prisma.DbNull,
        usageSteps: src.usageSteps ?? Prisma.DbNull,
        faqs: src.faqs ?? Prisma.DbNull,
        specs: src.specs ?? Prisma.DbNull,
        images: {
          create: src.images.map((i) => ({ ...i, isPrimary: i.isPrimary })),
        },
      },
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    await this.audit.log({
      entity: 'Product',
      entityId: copy.id,
      action: 'DUPLICATE',
      before: { from: id },
      userId: adminId,
    });
    await this.emitProductUpdated(copy);
    return this.toAdmin(copy);
  }

  async bulk(ids: string[], action: BulkAction, adminId: string) {
    const data: Prisma.ProductUpdateManyMutationInput = {};
    switch (action) {
      case 'live':
        Object.assign(data, {
          status: ProductStatus.LIVE,
          publishedAt: new Date(),
        });
        break;
      case 'draft':
        Object.assign(data, { status: ProductStatus.DRAFT });
        break;
      case 'archive':
        Object.assign(data, { status: ProductStatus.ARCHIVED });
        break;
      case 'feature_on':
        Object.assign(data, { isFeatured: true });
        break;
      case 'feature_off':
        Object.assign(data, { isFeatured: false });
        break;
    }
    const result = await this.prisma.product.updateMany({
      where: whereActiveProduct({ id: { in: ids } }),
      data,
    });
    await this.audit.log({
      entity: 'Product',
      entityId: 'bulk',
      action: `BULK:${action}`,
      after: { ids, count: result.count },
      userId: adminId,
    });
    if (result.count > 0) {
      const rows = await this.prisma.product.findMany({
        where: whereActiveProduct({ id: { in: ids } }),
        select: {
          id: true,
          slug: true,
          basePriceCents: true,
          compareAtPriceCents: true,
          status: true,
          availableStock: true,
          lowStockThreshold: true,
        },
      });
      for (const row of rows) {
        await this.emitProductUpdated(row);
      }
    }
    return { affected: result.count };
  }

  async reorderImages(productId: string, imageIds: string[]) {
    const result = await this.images.reorder(productId, imageIds);
    await this.emitProductUpdated(await this.getOne(productId));
    return result;
  }

  async setPrimaryImage(productId: string, imageId: string) {
    const result = await this.images.setPrimary(productId, imageId);
    await this.emitProductUpdated(await this.getOne(productId));
    return result;
  }

  async removeImage(productId: string, imageId: string) {
    const result = await this.images.remove(productId, imageId);
    await this.emitProductUpdated(await this.getOne(productId));
    return result;
  }

  // ────────────────────────────── internals ──────────────────────────────

  private async buildWhere(
    query: AdminListProductsQueryDto,
  ): Promise<Prisma.ProductWhereInput> {
    const where: Prisma.ProductWhereInput = whereActiveProduct();
    if (query.status) where.status = query.status;
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { nameEn: { contains: q, mode: 'insensitive' } },
        { nameAr: { contains: q } },
        { sku: { contains: q, mode: 'insensitive' } },
        { brand: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (query.stockState === 'out') where.availableStock = { lte: 0 };
    if (query.stockState === 'in') where.availableStock = { gt: 0 };
    if (query.stockState === 'low') {
      // "Low" is relative to each product's own threshold, not a constant — and it
      // has to be decided in SQL so the page and meta.total stay truthful.
      where.id = { in: await productIdsBelowOwnThreshold(this.prisma) };
    }
    return where;
  }

  private toAdmin(
    p: Prisma.ProductGetPayload<{ include: typeof PRODUCT_PUBLIC_INCLUDE }> & {
      stockMoves?: unknown[];
    },
  ) {
    return {
      ...p,
      stockState: computeStockState(
        p.status,
        p.availableStock,
        p.lowStockThreshold,
      ),
    };
  }

  private async assertCategoryExists(categoryId: string): Promise<void> {
    const c = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!c) throw new BadRequestException('Category does not exist');
  }

  private async ensureUniqueSlug(
    base: string,
    excludeId?: string,
  ): Promise<string> {
    const slug = slugify(base) || 'product';
    const clash = await this.prisma.product.findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    if (!clash) return slug;
    let i = 2;
    while (
      await this.prisma.product.findFirst({
        where: { slug: `${slug}-${i}` },
        select: { id: true },
      })
    ) {
      i += 1;
      if (i > 1000)
        throw new ConflictException('Could not derive a unique slug');
    }
    return `${slug}-${i}`;
  }

  private async ensureUniqueSku(base: string): Promise<string> {
    let sku = base.toUpperCase().slice(0, 40);
    let i = 2;
    while (
      await this.prisma.product.findFirst({
        where: { sku },
        select: { id: true },
      })
    ) {
      sku = `${base}-${i}`.toUpperCase().slice(0, 40);
      i += 1;
      if (i > 1000)
        throw new ConflictException('Could not derive a unique SKU');
    }
    return sku;
  }

  private jsonOrNull(
    value: unknown,
  ): Prisma.InputJsonValue | typeof Prisma.DbNull {
    return value === undefined || value === null
      ? Prisma.DbNull
      : (value as Prisma.InputJsonValue);
  }

  /**
   * QA-0006/0027: fan out a minimal public product.updated payload after commit.
   * DomainEventsService bumps catalogVersion and revalidates storefront tags.
   */
  private async emitProductUpdated(product: {
    id: string;
    slug: string;
    basePriceCents: number;
    compareAtPriceCents?: number | null;
    status: ProductStatus;
    availableStock: number;
    lowStockThreshold: number;
  }): Promise<void> {
    await this.events.publish('product.updated', toProductUpdatedPayload(product));
  }

  /** Best-effort local `/uploads/...` file removal; remote CDNs are skipped. */
  private async cleanupImageUrls(urls: string[]): Promise<void> {
    for (const url of urls) {
      try {
        if (!url.includes('/uploads/')) continue;
        const key = url.replace(/^.*\/uploads\//, '').split('?')[0] ?? '';
        // Flat legacy keys or products|images|files/<file> — reject traversal.
        if (!key || key.includes('..') || key.startsWith('/')) continue;
        if (!/^[\w.-]+$/.test(key) && !/^(products|images|files)\/[\w.-]+$/.test(key)) {
          continue;
        }
        await unlink(join(process.cwd(), 'uploads', ...key.split('/'))).catch(() => undefined);
      } catch (err) {
        this.logger.warn(`Image cleanup failed for ${url}: ${String(err)}`);
      }
    }
  }
}

/**
 * True when Prisma rejected the write on a unique index, optionally narrowed to
 * the index covering `fields` (P2002's `meta.target` names the column(s)).
 */
function isUniqueViolation(err: unknown, fields?: string[]): boolean {
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) ||
    err.code !== 'P2002'
  )
    return false;
  if (!fields?.length) return true;
  const target = (err.meta as { target?: unknown } | undefined)?.target;
  if (target === undefined || target === null) return true;
  const names = (Array.isArray(target) ? target : [target])
    .flatMap((t) => (Array.isArray(t) ? t.map(String) : [String(t)]))
    .map((t) => t.toLowerCase());
  return names.some((t) => fields.map((f) => f.toLowerCase()).includes(t));
}
