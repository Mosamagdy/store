import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { buildPaginated, type Paginated } from '../../common/dto/paginated-response.dto.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import { ProductPricingResolver } from './product-pricing.resolver.js';
import {
  PRODUCT_PUBLIC_INCLUDE,
  toPublicProduct,
  toPublicProductDetails,
  type ProductPublicRow,
  type PublicProduct,
  type PublicProductDetails,
} from './mappers/product-public.mapper.js';
import type { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import { whereActiveProduct } from './product-active.where.js';

const RECOMMENDATIONS_TAKE = 8;

/** Public catalogue reads: list/filter/sort/search, detail, recommendations. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: ProductPricingResolver,
  ) {}

  async list(query: ListProductsQueryDto, lang: Lang): Promise<Paginated<PublicProduct>> {
    const where = this.buildWhere(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: PRODUCT_PUBLIC_INCLUDE,
        orderBy: this.buildOrderBy(query),
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    const prices = await this.pricing.attach(rows, new Date());
    return buildPaginated(
      rows.map((r) => toPublicProduct(r, prices.get(r.id), lang)),
      total,
      query.page,
      query.limit,
    );
  }

  /** Lightweight sync endpoint to check latest updates timestamp across catalogue */
  async getLatestCatalogSync(): Promise<{ version: number; lastModified: string | null; count: number }> {
    const live = whereActiveProduct({ status: 'LIVE' });
    const [latest, count] = await Promise.all([
      this.prisma.product.findFirst({
        where: live,
        orderBy: { updatedAt: 'desc' },
        select: { updatedAt: true },
      }),
      this.prisma.product.count({ where: live }),
    ]);

    const lastModified = latest?.updatedAt ? latest.updatedAt.toISOString() : null;
    const version = latest?.updatedAt ? latest.updatedAt.getTime() : 0;
    return { version, lastModified, count };
  }

  /** Accepts a product id (uuid) or slug; only LIVE products are public. */
  async getBySlugOrId(ref: { id?: string; slug?: string }, lang: Lang): Promise<PublicProductDetails> {
    const row = await this.prisma.product.findFirst({
      where: whereActiveProduct({
        ...(ref.id ? { id: ref.id } : { slug: ref.slug }),
        status: 'LIVE',
      }),
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    if (!row) throw new NotFoundException('Product not found');
    const prices = await this.pricing.attach([row], new Date());
    return toPublicProductDetails(row, prices.get(row.id), lang);
  }

  /** Same-category live products, bestsellers first; falls back to featured. */
  async recommendations(id: string, lang: Lang): Promise<PublicProduct[]> {
    const source = await this.prisma.product.findFirst({
      where: whereActiveProduct({ id, status: 'LIVE' }),
      select: { categoryId: true },
    });
    if (!source) throw new NotFoundException('Product not found');

    const rows = await this.prisma.product.findMany({
      where: whereActiveProduct({
        status: 'LIVE',
        categoryId: source.categoryId,
        id: { not: id },
      }),
      include: PRODUCT_PUBLIC_INCLUDE,
      orderBy: [{ soldCount: 'desc' }, { ratingAvg: 'desc' }],
      take: RECOMMENDATIONS_TAKE,
    });

    let result: ProductPublicRow[] = rows;
    if (result.length < RECOMMENDATIONS_TAKE) {
      const extra = await this.prisma.product.findMany({
        where: whereActiveProduct({
          status: 'LIVE',
          isFeatured: true,
          id: { notIn: [id, ...result.map((r) => r.id)] },
        }),
        include: PRODUCT_PUBLIC_INCLUDE,
        orderBy: [{ soldCount: 'desc' }],
        take: RECOMMENDATIONS_TAKE - result.length,
      });
      result = [...result, ...extra];
    }

    const prices = await this.pricing.attach(result, new Date());
    return result.map((r) => toPublicProduct(r, prices.get(r.id), lang));
  }

  private buildWhere(query: ListProductsQueryDto): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = whereActiveProduct({ status: 'LIVE' });

    if (query.categoryId) {
      where.categoryId = query.categoryId;
    } else if (query.category) {
      where.category = { slug: query.category, isActive: true };
    }
    if (query.minPrice != null || query.maxPrice != null) {
      where.basePriceCents = {
        ...(query.minPrice != null ? { gte: query.minPrice } : {}),
        ...(query.maxPrice != null ? { lte: query.maxPrice } : {}),
      };
    }
    if (query.featured === 'true') where.isFeatured = true;
    if (query.promo === 'true') where.isPromo = true;
    if (query.inStock === 'true') where.availableStock = { gt: 0 };
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { nameEn: { contains: q, mode: 'insensitive' } },
        { nameAr: { contains: q } },
        { brand: { contains: q, mode: 'insensitive' } },
        { sku: { contains: q, mode: 'insensitive' } },
        { descriptionEn: { contains: q, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  private buildOrderBy(query: ListProductsQueryDto): Prisma.ProductOrderByWithRelationInput[] {
    switch (query.sort) {
      case 'price_asc':
        return [{ basePriceCents: 'asc' }];
      case 'price_desc':
        return [{ basePriceCents: 'desc' }];
      case 'rating':
        return [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }];
      case 'popular':
        return [{ soldCount: 'desc' }];
      case 'newest':
      default:
        return [{ publishedAt: 'desc' }, { createdAt: 'desc' }];
    }
  }
}
