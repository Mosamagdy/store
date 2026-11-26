import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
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
import { CatalogueCacheService } from '../catalogue/catalogue-cache.service.js';
import { CatalogVersionService } from '../realtime/catalog-version.service.js';

const RECOMMENDATIONS_TAKE = 8;

/** Public catalogue reads: list/filter/sort/search, detail, recommendations. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: ProductPricingResolver,
    private readonly catalogVersion: CatalogVersionService,
    private readonly catalogueCache: CatalogueCacheService,
  ) {}

  async list(query: ListProductsQueryDto, lang: Lang): Promise<Paginated<PublicProduct>> {
    const version = await this.catalogVersion.get();
    const cacheKey = this.catalogueCache.stableKey(['products.list', version, query, lang]);
    return this.catalogueCache.wrap(cacheKey, () => this.listUncached(query, lang));
  }

  private async listUncached(query: ListProductsQueryDto, lang: Lang): Promise<Paginated<PublicProduct>> {
    let where = this.buildWhere(query);
    const q = query.q?.trim();
    if (q) {
      // Prefer pg_trgm; if the similarity threshold hides an exact/contains hit
      // (common for unique SKU-like names), fall back to ILIKE contains.
      let ids = await this.searchProductIdsTrgm(q);
      if (ids.length === 0) {
        ids = await this.searchProductIdsContains(q);
      }
      if (ids.length === 0) {
        return buildPaginated([], 0, query.page, query.limit);
      }
      const { OR: _drop, ...rest } = where;
      where = { ...rest, id: { in: ids } };
    }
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

  /** Lightweight sync endpoint — version is the monotonic catalogue counter. */
  async getLatestCatalogSync(): Promise<{ version: number; lastModified: string | null; count: number }> {
    const live = whereActiveProduct({ status: 'LIVE' });
    const [latest, count, version] = await Promise.all([
      this.prisma.product.findFirst({
        where: live,
        orderBy: { updatedAt: 'desc' },
        select: { updatedAt: true },
      }),
      this.prisma.product.count({ where: live }),
      this.catalogVersion.get(),
    ]);

    const lastModified = latest?.updatedAt ? latest.updatedAt.toISOString() : null;
    return { version, lastModified, count };
  }

  /** Accepts a product id (uuid) or slug; only LIVE products are public. */
  async getBySlugOrId(ref: { id?: string; slug?: string }, lang: Lang): Promise<PublicProductDetails> {
    const version = await this.catalogVersion.get();
    const cacheKey = this.catalogueCache.stableKey(['products.detail', version, ref, lang]);
    return this.catalogueCache.wrap(cacheKey, () => this.getBySlugOrIdUncached(ref, lang));
  }

  private async getBySlugOrIdUncached(
    ref: { id?: string; slug?: string },
    lang: Lang,
  ): Promise<PublicProductDetails> {
    const identity = ref.id ? { id: ref.id } : { slug: ref.slug as string };
    const row = await this.prisma.product.findFirst({
      where: whereActiveProduct({
        ...identity,
        status: 'LIVE',
      }),
      include: PRODUCT_PUBLIC_INCLUDE,
    });
    if (row) {
      const prices = await this.pricing.attach([row], new Date());
      return toPublicProductDetails(row, prices.get(row.id), lang);
    }

    // Soft-deleted SKUs stay reserved — surface 410 so storefront/SEO treat the URL as gone.
    const removed = await this.prisma.product.findFirst({
      where: { ...identity, deletedAt: { not: null } },
      select: { id: true, slug: true },
    });
    if (removed) {
      throw new AppException({
        code: ErrorCodes.PRODUCT_GONE,
        message: 'Product no longer available',
        status: HttpStatus.GONE,
        details: { id: removed.id, slug: removed.slug },
      });
    }

    throw new NotFoundException('Product not found');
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
    return where;
  }

  /** Cursor-paginated LIVE slugs for sitemap / generateStaticParams. */
  async listSlugs(cursor?: string, limit = 200): Promise<{
    data: { slug: string; updatedAt: string }[];
    meta: { nextCursor: string | null };
  }> {
    const take = Math.min(Math.max(limit, 1), 500);
    const where = whereActiveProduct({ status: 'LIVE' });
    if (cursor) {
      const at = new Date(cursor);
      if (!Number.isNaN(at.getTime())) where.updatedAt = { lt: at };
    }
    const rows = await this.prisma.product.findMany({
      where,
      select: { slug: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
    });
    const hasMore = rows.length > take;
    const page = hasMore ? rows.slice(0, take) : rows;
    return {
      data: page.map((r) => ({
        slug: r.slug,
        updatedAt: r.updatedAt.toISOString(),
      })),
      meta: {
        nextCursor: hasMore ? page[page.length - 1]!.updatedAt.toISOString() : null,
      },
    };
  }

  private async searchProductIdsContains(q: string): Promise<string[]> {
    const fallback = await this.prisma.product.findMany({
      where: whereActiveProduct({
        status: 'LIVE',
        OR: [
          { nameEn: { contains: q, mode: 'insensitive' } },
          { nameAr: { contains: q } },
          { brand: { contains: q, mode: 'insensitive' } },
          { sku: { contains: q, mode: 'insensitive' } },
        ],
      }),
      select: { id: true },
      take: 200,
    });
    return fallback.map((r) => r.id);
  }

  private async searchProductIdsTrgm(q: string): Promise<string[]> {
    try {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT "id"::text AS id
        FROM "Product"
        WHERE "deletedAt" IS NULL
          AND "status" = 'LIVE'
          AND (
            "nameEn" % ${q}
            OR "nameAr" % ${q}
            OR COALESCE("brand", '') % ${q}
            OR "sku" % ${q}
          )
        ORDER BY GREATEST(
          similarity("nameEn", ${q}),
          similarity("nameAr", ${q}),
          similarity(COALESCE("brand", ''), ${q}),
          similarity("sku", ${q})
        ) DESC
        LIMIT 200
      `;
      return rows.map((r) => r.id);
    } catch {
      return this.searchProductIdsContains(q);
    }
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
