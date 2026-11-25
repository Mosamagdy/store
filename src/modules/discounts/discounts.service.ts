import { Injectable, NotFoundException } from '@nestjs/common';
import { DiscountType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateDiscountDto } from './dto/create-discount.dto.js';
import type { UpdateDiscountDto } from './dto/update-discount.dto.js';

export interface DiscountPublic {
  id: string;
  name: string;
  type: DiscountType;
  value: number;
  startsAt: Date;
  endsAt: Date | null;
  productCount: number;
}

export interface DiscountedProductRow {
  productId: string;
  slug: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  basePriceCents: number;
  discountedPriceCents: number;
  savingCents: number;
  discountId: string;
  discountName: string;
  image: string | null;
}

const REDUCTION_CAP_ROWS = 500;

/**
 * Discount campaign management (admin) + public discount listings.
 * The pricing-relevant "best live discount per product" logic stays in
 * DiscountResolverService; this service only adds CRUD/display on top.
 */
@Injectable()
export class DiscountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listPublic(now: Date = new Date()): Promise<DiscountPublic[]> {
    const rows = await this.prisma.discount.findMany({
      where: liveWhere(now),
      include: { _count: { select: { products: true } } },
      orderBy: { startsAt: 'desc' },
    });
    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      value: d.value,
      startsAt: d.startsAt,
      endsAt: d.endsAt,
      productCount: d._count.products,
    }));
  }

  listAdmin() {
    return this.prisma.discount.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getOne(id: string) {
    const discount = await this.prisma.discount.findUnique({
      where: { id },
      include: { products: { select: { productId: true } } },
    });
    if (!discount) throw new NotFoundException('Discount not found');
    return { ...discount, productIds: discount.products.map((p) => p.productId) };
  }

  async create(dto: CreateDiscountDto, adminId: string) {
    const created = await this.prisma.$transaction(async (tx) => {
      const discount = await tx.discount.create({
        data: {
          name: dto.name,
          type: dto.type,
          value: dto.value,
          startsAt: new Date(dto.startsAt),
          endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
          isActive: dto.isActive ?? true,
        },
      });
      if (dto.productIds?.length) {
        await tx.discountProduct.createMany({
          data: dto.productIds.map((productId) => ({ discountId: discount.id, productId })),
          skipDuplicates: true,
        });
      }
      return discount;
    });
    await this.audit.log({ entity: 'Discount', entityId: created.id, action: 'CREATE', after: dto, userId: adminId });
    return this.getOne(created.id);
  }

  async update(id: string, dto: UpdateDiscountDto, adminId: string) {
    const existing = await this.getOne(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.discount.update({
        where: { id },
        data: {
          name: dto.name,
          type: dto.type,
          value: dto.value,
          startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
          endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
          isActive: dto.isActive,
        },
      });
      if (dto.productIds) {
        await tx.discountProduct.deleteMany({ where: { discountId: id } });
        await tx.discountProduct.createMany({
          data: dto.productIds.map((productId) => ({ discountId: id, productId })),
          skipDuplicates: true,
        });
      }
    });
    await this.audit.log({
      entity: 'Discount', entityId: id, action: 'UPDATE', before: existing, after: dto, userId: adminId,
    });
    return this.getOne(id);
  }

  async setProducts(id: string, productIds: string[], adminId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exists = await tx.discount.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw new NotFoundException('Discount not found');
      await tx.discountProduct.deleteMany({ where: { discountId: id } });
      if (productIds.length) {
        await tx.discountProduct.createMany({
          data: productIds.map((productId) => ({ discountId: id, productId })),
          skipDuplicates: true,
        });
      }
    });
    await this.audit.log({
      entity: 'Discount', entityId: id, action: 'SET_PRODUCTS', after: { productIds }, userId: adminId,
    });
    return this.getOne(id);
  }

  async deactivate(id: string, adminId: string) {
    await this.prisma.discount.update({ where: { id }, data: { isActive: false } });
    await this.audit.log({ entity: 'Discount', entityId: id, action: 'DEACTIVATE', userId: adminId });
    return { id, isActive: false };
  }

  /**
   * Public "on sale" listing: LIVE products with their best live discount,
   * priced with the exact PricingService unit rule. Cursor-free pagination
   * over a bounded candidate set (discount catalogues are small).
   */
  async discountedProducts(
    query: { skip: number; limit: number; discountId?: string },
    now: Date = new Date(),
  ): Promise<{ items: DiscountedProductRow[]; total: number }> {
    const pairs = await this.prisma.discountProduct.findMany({
      where: {
        ...(query.discountId ? { discountId: query.discountId } : {}),
        discount: liveWhere(now),
        product: { status: 'LIVE' },
      },
      include: {
        product: {
          select: {
            id: true, slug: true, sku: true, nameEn: true, nameAr: true,
            basePriceCents: true, status: true,
            images: { where: { isPrimary: true }, select: { url: true }, take: 1 },
          },
        },
        discount: { select: { id: true, name: true, type: true, value: true } },
      },
      take: REDUCTION_CAP_ROWS,
      orderBy: { product: { sku: 'asc' } },
    });

    // Best discount per product (same rule as DiscountResolverService).
    const best = new Map<string, (typeof pairs)[number]>();
    const reductionOf = (row: (typeof pairs)[number]): number =>
      row.discount.type === DiscountType.PERCENT
        ? Math.round((row.product.basePriceCents * row.discount.value) / 100)
        : Math.min(row.discount.value, row.product.basePriceCents);
    for (const row of pairs) {
      const current = best.get(row.productId);
      if (!current || reductionOf(row) > reductionOf(current)) best.set(row.productId, row);
    }

    const ranked = [...best.values()].sort((a, b) => reductionOf(b) - reductionOf(a));
    const slice = ranked.slice(query.skip, query.skip + query.limit);

    return {
      total: ranked.length,
      items: slice.map((row) => {
        const saving = reductionOf(row);
        return {
          productId: row.product.id,
          slug: row.product.slug,
          sku: row.product.sku,
          nameEn: row.product.nameEn,
          nameAr: row.product.nameAr,
          basePriceCents: row.product.basePriceCents,
          discountedPriceCents: Math.max(0, row.product.basePriceCents - saving),
          savingCents: saving,
          discountId: row.discount.id,
          discountName: row.discount.name,
          image: row.product.images[0]?.url ?? null,
        };
      }),
    };
  }
}

function liveWhere(now: Date): Prisma.DiscountWhereInput {
  return {
    isActive: true,
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gte: now } }],
  };
}
